// Arena for the 조각 영토 AI (node, no deps). Usage:
//   node tools/shards-arena.mjs [newLevel=hard] [oldLevel=hard] [games=40] [ms=300]
// NEW = the engine in web/shards.html (loaded like tools/test-shards.mjs). OLD = the previous AI (2-ply,
// synchronous, 800 ms cap) kept verbatim below as OLD_ENGINE. Players alternate who moves first.
// Each side gets `ms` per move (passed as the search budget). Win = strictly more points.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'shards.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /<script>\n(\/\/ ---------- engine \+ AI[\s\S]*?)\n<\/script>/.exec(html);
if (!m) throw new Error('engine block not found in web/shards.html');
const NEW = new Function(`${m[1]}\nreturn ENGINE();`)();

// ---- OLD engine: previous web/shards.html engine + AI, copied verbatim (only the function name changed) ----
function OLD_ENGINE() {
  const N = 12, NN = N * N;
  const START = [3 * N + 3, 8 * N + 8];                  // P1 must cover (3,3) first, P2 must cover (8,8) first
  const DEFS = [                                          // one set per player: 9 shapes + 3 duplicates = 12 pieces
    { name: '점', cells: [[0, 0]] },
    { name: '두 칸', cells: [[0, 0], [0, 1]] },
    { name: '일자 3', cells: [[0, 0], [0, 1], [0, 2]] },
    { name: '꺾음 3', cells: [[0, 0], [1, 0], [1, 1]] },
    { name: '일자 4', cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { name: '네모', cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { name: '티', cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    { name: '지그재그', cells: [[0, 0], [0, 1], [1, 1], [1, 2]] },
    { name: '엘', cells: [[0, 0], [1, 0], [2, 0], [2, 1]] },
    { name: '네모 2', cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { name: '꺾음 3 2', cells: [[0, 0], [1, 0], [1, 1]] },
    { name: '일자 3 2', cells: [[0, 0], [0, 1], [0, 2]] },
  ];
  const norm = cells => {
    const mr = Math.min(...cells.map(c => c[0])), mc = Math.min(...cells.map(c => c[1]));
    return cells.map(([r, c]) => [r - mr, c - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  };
  // rot: quarter turns; mir: mirror first (across the vertical axis)
  const xf = (cells, rot, mir) => {
    let out = cells.map(([r, c]) => [r, mir ? -c : c]);
    for (let k = 0; k < rot; k++) out = out.map(([r, c]) => [c, -r]);
    return norm(out);
  };
  const ORIENTS = DEFS.map(d => {
    const seen = new Map();
    for (let mir = 0; mir < 2; mir++) for (let rot = 0; rot < 4; rot++) {
      const x = xf(d.cells, rot, mir), k = JSON.stringify(x);
      if (!seen.has(k)) seen.set(k, x);
    }
    return [...seen.values()];
  });
  const ORI_IDX = ORIENTS.map(os => new Map(os.map((x, i) => [JSON.stringify(x), i])));
  const orientIndex = (pi, rot, mir) => ORI_IDX[pi].get(JSON.stringify(xf(DEFS[pi].cells, rot, mir)));
  const DIMS = ORIENTS.map(os => os.map(cs => ({ h: Math.max(...cs.map(c => c[0])) + 1, w: Math.max(...cs.map(c => c[1])) + 1 })));
  // the piece is centred on the chosen cell (pointer or keyboard cursor)
  const anchorFor = (pi, o, r, c) => { const d = DIMS[pi][o]; return { r: r - ((d.h / 2) | 0), c: c - ((d.w / 2) | 0) }; };
  const NBR = Array.from({ length: NN }, (_, i) => {
    const y = (i / N) | 0, x = i % N, a = [];
    if (y > 0) a.push(i - N); if (y < N - 1) a.push(i + N); if (x > 0) a.push(i - 1); if (x < N - 1) a.push(i + 1);
    return a;
  });

  const newGame = () => ({
    owner: new Int8Array(NN).fill(-1), used: [new Uint8Array(12), new Uint8Array(12)],
    placed: [0, 0], left: [12, 12], turn: 0, passes: 0, over: false, moves: [], score: null,
  });
  const clone = st => ({ ...st, owner: st.owner.slice(), used: st.used.map(u => u.slice()), placed: st.placed.slice(), left: st.left.slice(), moves: st.moves.slice() });

  // may side p put piece pi (orientation o) with its box at (r, c)?
  function fits(st, p, pi, o, r, c) {
    if (st.used[p][pi]) return false;
    let touch = false, start = false;
    for (const [dr, dc] of ORIENTS[pi][o]) {
      const y = r + dr, x = c + dc;
      if (y < 0 || x < 0 || y >= N || x >= N) return false;
      const i = y * N + x;
      if (st.owner[i] !== -1) return false;
      if (i === START[p]) start = true;
      for (const j of NBR[i]) if (st.owner[j] === p) touch = true;
    }
    return st.placed[p] === 0 ? start : touch;
  }
  // all legal placements for p (first: stop at the first one found)
  function moves(st, p, first) {
    const out = [];
    for (let pi = 0; pi < 12; pi++) {
      if (st.used[p][pi]) continue;
      for (let o = 0; o < ORIENTS[pi].length; o++) {
        const d = DIMS[pi][o];
        for (let r = 0; r + d.h <= N; r++) for (let c = 0; c + d.w <= N; c++) {
          if (fits(st, p, pi, o, r, c)) { out.push({ p, pi, o, r, c }); if (first) return out; }
        }
      }
    }
    return out;
  }
  // territory: empty regions (4-connected) that touch pieces of exactly one player belong to that player
  function analyze(owner) {
    const s = [0, 0], tint = new Int8Array(NN).fill(-1), seen = new Uint8Array(NN);
    for (let i = 0; i < NN; i++) if (owner[i] >= 0) s[owner[i]]++;
    for (let i = 0; i < NN; i++) {
      if (owner[i] !== -1 || seen[i]) continue;
      const region = [i]; seen[i] = 1; let a = false, b = false;
      for (let k = 0; k < region.length; k++) for (const j of NBR[region[k]]) {
        if (owner[j] === -1) { if (!seen[j]) { seen[j] = 1; region.push(j); } }
        else if (owner[j] === 0) a = true; else b = true;
      }
      if (a !== b) { const w = a ? 0 : 1; s[w] += region.length; for (const k of region) tint[k] = w; }
    }
    return { s, tint };
  }
  const score = st => analyze(st.owner).s;
  // empty cells next to p's pieces (a cheap mobility proxy)
  function frontier(owner, p) {
    let n = 0;
    for (let i = 0; i < NN; i++) if (owner[i] === -1) { for (const j of NBR[i]) if (owner[j] === p) { n++; break; } }
    return n;
  }
  // apply a placement or a pass for the side to move; returns false when it is not legal
  function apply(st, e) {
    if (st.over) return false;
    if (e.pass) {
      if (e.p !== st.turn) return false;
      st.moves.push({ p: e.p, pass: true }); st.passes++;
    } else {
      if (e.p !== st.turn || !fits(st, e.p, e.pi, e.o, e.r, e.c)) return false;
      for (const [dr, dc] of ORIENTS[e.pi][e.o]) st.owner[(e.r + dr) * N + e.c + dc] = e.p;
      st.used[e.p][e.pi] = 1; st.placed[e.p]++; st.left[e.p]--; st.passes = 0;
      st.moves.push({ p: e.p, pi: e.pi, o: e.o, r: e.r, c: e.c });
    }
    st.turn ^= 1;
    if (st.passes >= 2 || (st.left[0] === 0 && st.left[1] === 0)) { st.over = true; st.score = score(st); }
    return true;
  }
  // forced passes: while the side to move has no legal placement it passes; returns how many passes were recorded
  function advance(st) {
    let n = 0;
    while (!st.over && !moves(st, st.turn, true).length) { apply(st, { p: st.turn, pass: true }); n++; }
    return n;
  }
  const frontierDiff = (s, p) => frontier(s.owner, p) - frontier(s.owner, 1 - p);
  const valueFor = (s, p) => { const sc = analyze(s.owner).s; return sc[p] - sc[1 - p] + 0.15 * frontierDiff(s, p); };
  // easy: a random placement of the biggest piece that can still be placed
  // normal: greedy one-ply on score difference + mobility (frontier) difference
  // hard: two-ply search (my move, every reply) with the greedy order first, capped by budget ms
  function aiPick(st, level, o) {
    o = o || {};
    const p = st.turn, rnd = o.rnd || Math.random;
    const all = moves(st, p, false);
    if (!all.length) return null;
    if (level === 'easy') {
      let big = 0;
      for (const m of all) big = Math.max(big, ORIENTS[m.pi][m.o].length);
      const pool = all.filter(m => ORIENTS[m.pi][m.o].length === big);
      return pool[Math.floor(rnd() * pool.length)];
    }
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    const ranked = all.map(m => { const s = clone(st); apply(s, m); advance(s); return { m, v: valueFor(s, p) }; })
      .sort((a, b) => b.v - a.v);
    if (level !== 'hard') return ranked[0].m;
    const budget = o.budget ?? 800, t0 = Date.now();
    let best = ranked[0].m, bestV = -Infinity;
    for (const { m } of ranked) {
      const s1 = clone(st); apply(s1, m); advance(s1);
      let v;
      if (s1.over || s1.turn === p) v = valueFor(s1, p);
      else {
        const replies = moves(s1, 1 - p, false);
        if (!replies.length) v = valueFor(s1, p);
        else {
          v = Infinity; let late = false;
          for (const r of replies) {
            if (Date.now() - t0 > budget) { late = true; break; }
            const s2 = clone(s1); apply(s2, r); advance(s2);
            v = Math.min(v, valueFor(s2, p));
          }
          if (late) break;
        }
      }
      if (v > bestV) { bestV = v; best = m; }
      if (Date.now() - t0 > budget) break;
    }
    return best;
  }
  return { N, START, DEFS, ORIENTS, DIMS, xf, orientIndex, anchorFor, newGame, clone, fits, moves, apply, advance, analyze, score, frontier, aiPick };
}
const OLD = OLD_ENGINE();

const [newLevel = 'hard', oldLevel = 'hard', gamesArg = '40', msArg = '300'] = process.argv.slice(2);
const GAMES = Number(gamesArg), MS = Number(msArg);
const SIDES = { new: { E: NEW, level: newLevel }, old: { E: OLD, level: oldLevel } };

// one game: player 0 / 1 are the two sides; `newFirst` picks which side moves first
function playGame(newFirst) {
  const who = newFirst ? ['new', 'old'] : ['old', 'new'];
  const st = NEW.newGame();
  let guard = 0, worst = 0, sum = 0, cnt = 0;
  while (!st.over) {
    if (++guard > 200) throw new Error('game did not end');
    const sd = SIDES[who[st.turn]];
    const t0 = Date.now();
    const mv = sd.E.aiPick(st, sd.level, { budget: MS });
    const dt = Date.now() - t0;
    if (who[st.turn] === 'new') { worst = Math.max(worst, dt); sum += dt; cnt++; }
    if (!mv || !NEW.fits(st, mv.p, mv.pi, mv.o, mv.r, mv.c)) throw new Error('illegal AI move');
    NEW.apply(st, mv);
    NEW.advance(st);
  }
  const ns = st.score[newFirst ? 0 : 1], os = st.score[newFirst ? 1 : 0];
  return { ns, os, worst, avg: cnt ? sum / cnt : 0 };
}

let w = 0, d = 0, l = 0, worstAll = 0, sumAll = 0, nAll = 0;
const t0 = Date.now();
for (let g = 0; g < GAMES; g++) {
  const r = playGame(g % 2 === 0);
  if (r.ns > r.os) w++; else if (r.ns === r.os) d++; else l++;
  worstAll = Math.max(worstAll, r.worst); sumAll += r.avg; nAll++;
  console.log(`game ${g + 1}: new ${r.ns} : old ${r.os} (${g % 2 === 0 ? 'new first' : 'old first'})`);
}
const pct = (w / GAMES * 100).toFixed(1);
console.log(`NEW ${newLevel} vs OLD ${oldLevel}, ${GAMES} games, ${MS} ms/move: W ${w} D ${d} L ${l} -> win ${pct}%`);
console.log(`NEW avg ${(sumAll / nAll).toFixed(0)} ms/move (worst ${worstAll} ms), total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
