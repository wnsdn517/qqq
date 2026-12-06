// Arena for the 만칼라 AI (node, no deps). Usage:
//   node tools/mancala-arena.mjs [games=100] [ms=150] [opp=random|easy|old]
// NEW = the engine in web/mancala.html, played at 'hard' with a per-move budget of `ms` (the page uses 2500 ms).
// opp: random | easy (the page's easy level) | old (the pre-change engine, kept verbatim below as OLD_SRC).
// Sides alternate each game. Win = more seeds in your store at the end (sweeps included). Prints W-D-L and the mean store diff.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'mancala.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/mancala.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/mancala.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  const P1 = [0, 1, 2, 3, 4, 5], PN = [7, 8, 9, 10, 11, 12];
  const pitsOf = p => (p === 1 ? P1 : PN);
  const stOf = p => (p === 1 ? 6 : 13);
  const ownerOf = s => (s <= 5 ? 1 : (s >= 7 && s <= 12) ? -1 : 0);
  // deterministic Zobrist keys for the transposition table
  let rs = 0x2545f491;
  const rnd = () => { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return rs | 0; };
  const Z1 = new Int32Array(14 * 49), Z2 = new Int32Array(14 * 49);
  for (let i = 0; i < 14 * 49; i++) { Z1[i] = rnd(); Z2[i] = rnd(); }
  const ZS1 = rnd(), ZS2 = rnd();
  const TT = new Map();
  let nodes = 0, deadline = 0, aborted = false;

  function newBoard() { const b = new Int8Array(14); for (const q of P1) b[q] = 4; for (const q of PN) b[q] = 4; return b; }
  function legal(b, s, p) { return ownerOf(s) === p && b[s] > 0; }
  function moves(b, p) { const m = []; for (const q of pitsOf(p)) if (b[q] > 0) m.push(q); return m; }
  function pitSum(b, p) { let n = 0; for (const q of pitsOf(p)) n += b[q]; return n; }
  // mutates b; returns what happened (steps = drop positions in order)
  function sow(b, s, p) {
    let n = b[s], pos = s; b[s] = 0;
    const own = stOf(p), other = stOf(-p), steps = [];
    while (n-- > 0) { pos = (pos + 1) % 14; if (pos === other) pos = (pos + 1) % 14; b[pos]++; steps.push(pos); }
    let extra = pos === own, cap = null;
    if (!extra && ownerOf(pos) === p && b[pos] === 1 && b[12 - pos] > 0) {
      const opp = 12 - pos, gain = b[opp] + 1;
      b[own] += gain; cap = { pit: pos, opp, gain }; b[pos] = 0; b[opp] = 0;
    }
    let over = false, sweep = null;
    if (!pitSum(b, 1) || !pitSum(b, -1)) {
      over = true; extra = false; sweep = [];
      for (const side of [1, -1]) for (const q of pitsOf(side)) if (b[q]) {
        const st = stOf(side), n2 = b[q];
        b[st] += n2; b[q] = 0; sweep.push({ pit: q, n: n2, st });
      }
    }
    return { steps, extra, cap, over, sweep };
  }
  function evaluate(b, p) { return (b[stOf(p)] - b[stOf(-p)]) + 0.25 * (pitSum(b, p) - pitSum(b, -p)); }
  function hashOf(b, p) {
    let h1 = 0, h2 = 0;
    for (let i = 0; i < 14; i++) { const v = b[i]; if (v) { h1 ^= Z1[i * 49 + v]; h2 ^= Z2[i * 49 + v]; } }
    if (p === -1) { h1 ^= ZS1; h2 ^= ZS2; }
    return (h1 >>> 11) * 4294967296 + (h2 >>> 0);
  }
  // children of a node, ordered: hint, then extra-turn / game-ending moves, then captures, then the rest
  function orderKids(b, p, ms, hint) {
    const kids = [];
    for (const s of ms) {
      const nb = b.slice(), info = sow(nb, s, p);
      const k = s === hint ? -1 : (info.over || info.extra) ? 0 : info.cap ? 1 : 2;
      kids.push({ s, nb, info, k });
    }
    return kids.sort((x, y) => x.k - y.k);
  }
  // value from p's point of view. depth = plies still to search below this node
  function negamax(b, p, depth, alpha, beta) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    const ms = moves(b, p);
    if (!ms.length) return (b[stOf(p)] - b[stOf(-p)]) * 100;
    if (depth <= 0) return evaluate(b, p);
    const key = hashOf(b, p);
    const ent = TT.get(key); let hint = -1;
    if (ent) {
      if (ent.d >= depth && (ent.f === 0 || (ent.f === 1 && ent.v >= beta) || (ent.f === 2 && ent.v <= alpha))) return ent.v;
      hint = ent.m;
    }
    const kids = orderKids(b, p, ms, hint);
    const a0 = alpha; let best = -Infinity, bestM = -1;
    for (const k of kids) {
      const v = k.info.over ? (k.nb[stOf(p)] - k.nb[stOf(-p)]) * 100
        : k.info.extra ? negamax(k.nb, p, depth - 1, alpha, beta)
        : -negamax(k.nb, -p, depth - 1, -beta, -alpha);
      if (aborted) return 0;
      if (v > best) { best = v; bestM = k.s; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    if (TT.size > 400000) TT.clear();
    TT.set(key, { d: depth, v: best, f: best <= a0 ? 2 : best >= beta ? 1 : 0, m: bestM });
    return best;
  }
  // value of playing pit s (uses one ply of depth); extra turn keeps the same side to move
  function childValue(b, p, s, depth, alpha, beta) {
    const nb = b.slice(), info = sow(nb, s, p);
    if (info.over) return (nb[stOf(p)] - nb[stOf(-p)]) * 100;
    if (info.extra) return negamax(nb, p, depth - 1, alpha, beta);
    return -negamax(nb, -p, depth - 1, -beta, -alpha);
  }
  function search(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false;
    const t0 = Date.now(); deadline = t0 + opt.time;
    const ms = moves(b, p);
    if (!ms.length) return { move: -1 };
    if (ms.length === 1) return { move: ms[0], forced: true, depth: 0, nodes: 0 };
    if (TT.size > 300000) TT.clear();
    if (opt.noise) {   // weak level: fixed shallow look plus noise
      let best = ms[0], bestV = -Infinity;
      for (const s of ms) {
        const v = childValue(b, p, s, opt.maxDepth, -Infinity, Infinity) + (Math.random() * 2 - 1) * opt.noise;
        if (v > bestV) { bestV = v; best = s; }
      }
      return { move: best, depth: opt.maxDepth, nodes };
    }
    let order = orderKids(b, p, ms, -1).map(k => k.s);
    let best = order[0], bestV = -Infinity, done = 0;
    for (let d = 1; d <= opt.maxDepth; d++) {   // iterative deepening; aborted iterations are discarded
      let alpha = -Infinity, cur = -1, curV = -Infinity;
      for (const s of order) {
        const v = childValue(b, p, s, d, alpha, Infinity);
        if (aborted) break;
        if (v > curV) { curV = v; cur = s; }
        if (v > alpha) alpha = v;
      }
      if (aborted) break;
      best = cur; bestV = curV; done = d;
      order = [cur, ...order.filter(x => x !== cur)];
    }
    return { move: best, score: bestV, depth: done, nodes };
  }
  return { ST: stOf, newBoard, moves, legal, sow, search };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '150', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, maxDepth: 40 };
const EASY = { time: 300, maxDepth: 2, noise: 2 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

function choose(who, b, p) {
  if (who.kind === 'random') { const ms = NEW.moves(b, p); return ms[Math.random() * ms.length | 0]; }
  return who.E.search(Array.from(b), p, who.opt).move;
}
function game(one, two) {   // returns store difference (player 1 minus player -1)
  const b = new Int8Array(14); for (const q of [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12]) b[q] = 4;
  let p = 1;
  for (let guard = 0; guard < 2000; guard++) {
    const ms = NEW.moves(b, p);
    if (!ms.length) break;
    const s = choose(p === 1 ? one : two, b, p);
    const info = NEW.sow(b, s, p);
    if (info.over) break;
    if (!info.extra) p = -p;
  }
  return b[6] - b[13];
}

let w = 0, d = 0, l = 0, sum = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const newIsFirst = i % 2 === 0;
  const diff = newIsFirst ? game(NEWSIDE, OTHER) : -game(OTHER, NEWSIDE);
  sum += diff;
  if (diff > 0) w++; else if (diff === 0) d++; else l++;
}
console.log(`mancala NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${(100 * w / N).toFixed(1)}%), mean store diff ${(sum / N).toFixed(1)}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
