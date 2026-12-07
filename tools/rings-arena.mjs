// Triple Rings solver and arena: node tools/rings-arena.mjs [solve|mirror|arena] [games]
// Loads the engine block of web/rings.html, so the numbers describe the shipped AI.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'rings.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx0 = {}; vm.createContext(ctx0);
vm.runInContext(src + '\nthis.RingsEngine = RingsEngine;', ctx0);
const E = ctx0.RingsEngine();
const mode = process.argv[2] || 'solve';

const pc = E.pc;
const CELL_REFL = c => 8 - c;                       // point reflection through the centre (rot 180)
const mirrorSlot = s => CELL_REFL((s / 3) | 0) * 3 + (s % 3);   // same size, reflected cell

// ---- full solve of the rules (first player = P0 to move on the empty board) ----
function solveFull() {
  const t0 = Date.now();
  const r = E.solveExact(0, 0, 0);
  return { value: r.v, nodes: r.nodes, ms: Date.now() - t0, firstMove: r.s };
}

// ---- mirror test: P1 must answer every P0 ring with the point-reflected ring of the same size ----
// Restricted game, P0 to move. If the mirror slot is not free, P1 has no mirror answer: scored as a P0 win.
// Returns the value for P0 in {-1,0,1} and the number of P0 first moves that already break the mirror.
function solveMirror() {
  const tt = new Map();
  let breaks = 0, nodes = 0;
  const rec = (mine, theirs) => {
    nodes++;
    if (9 - pc(mine) === 0) return 0;
    const moves = E.legalMask(mine, theirs);
    for (const s of moves) if (E.winPat(mine | (1 << s)) >= 0) return 1;
    const key = E.canon(mine, theirs);
    if (tt.has(key)) return tt.get(key);
    let best = -2;
    for (const s of moves) {
      const nm = mine | (1 << s);
      const r = mirrorSlot(s);
      if ((nm | theirs) >> r & 1) { best = Math.max(best, 1); continue; }   // mirror slot not free: counted as P0 win
      const nt = theirs | (1 << r);
      if (E.winPat(nt) >= 0) { best = Math.max(best, -1); continue; }
      const v = rec(nm, nt);
      if (v > best) best = v;
      if (best === 1) break;
    }
    tt.set(key, best);
    return best;
  };
  const value = rec(0, 0);
  // P0 openings that avoid the centre (where a mirror reply is impossible)
  let nonCentre = -2;
  for (const s of E.legalMask(0, 0)) {
    if (mirrorSlot(s) === s) continue;
    const v = rec(1 << s, 1 << mirrorSlot(s));
    nonCentre = Math.max(nonCentre, v);
  }
  for (const s of E.legalMask(0, 0)) if ((mirrorSlot(s) === s)) breaks++;
  return { value, nonCentreValue: nonCentre, breaks, nodes, states: tt.size };
}

// ---- arena: play two AI levels against each other ----
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function playGame(lv0, lv1, seed, time) {
  const st = E.newGame(), rand = rng(seed);
  const lv = [lv0, lv1];
  let plies = 0;
  while (!st.over && plies < 60) {
    const p = st.turn;
    const r = E.choose(st.own, p, lv[p], { time, rand });
    if (r.s < 0) break;
    E.play(st, r.s);
    plies++;
  }
  return st.winner;
}
function arena(a, b, games, time) {
  let aWins = 0, bWins = 0, draws = 0, firstSeatWins = 0, secondSeatWins = 0;
  for (let g = 0; g < games; g++) {
    const swap = g % 2 === 1;                  // alternate seats
    const p0 = swap ? b : a, p1 = swap ? a : b;
    const winner = playGame(p0, p1, 1000 + g, time);
    if (winner < 0) { draws++; continue; }
    if ((winner === 0 ? p0 : p1) === a) aWins++; else bWins++;
    if (winner === 0) firstSeatWins++; else secondSeatWins++;
  }
  return { a, b, games, aWins, bWins, draws, firstSeatWins, secondSeatWins };
}

if (mode === 'solve') {
  console.log(JSON.stringify(solveFull()));
} else if (mode === 'mirror') {
  console.log(JSON.stringify(solveMirror()));
} else if (mode === 'arena') {
  const games = +(process.argv[3] || 20), time = +(process.argv[4] || 800);
  const pairs = [['hard', 'easy'], ['hard', 'normal'], ['hard', 'hard']];
  for (const [a, b] of pairs) console.log(JSON.stringify(arena(a, b, games, time)));
}
