// Arena for the 클로버 AI (node, no deps). Usage:
//   node tools/clobber-arena.mjs [games=100] [ms=150] [opp=random|easy|old]
// NEW = the engine in web/clobber.html, played at 'hard' with a per-move budget of `ms` (the page uses 2300 ms).
// opp: random | easy (the page's easy level) | old (the pre-change engine, kept verbatim below as OLD_SRC).
// Sides alternate each game. The player who cannot move loses. Prints W-D-L.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'clobber.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/clobber.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/clobber.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  const R = 6, C = 5, N = 30, WIN = 100000, INF = 1e9;
  const NB = [];
  for (let s = 0; s < N; s++) {
    const r = Math.floor(s / C), c = s % C, a = [];
    if (r > 0) a.push(s - C); if (r < R - 1) a.push(s + C); if (c > 0) a.push(s - 1); if (c < C - 1) a.push(s + 1);
    NB.push(a);
  }
  // transposition table keyed by the exact position (black and white bit masks), so no hash collisions can change a result
  const TT_BITS = 20, TT_MASK = (1 << TT_BITS) - 1;
  const ttB = new Int32Array(1 << TT_BITS), ttW = new Int32Array(1 << TT_BITS), ttVal = new Int32Array(1 << TT_BITS),
        ttDepth = new Int8Array(1 << TT_BITS), ttFlag = new Uint8Array(1 << TT_BITS), ttMove = new Int16Array(1 << TT_BITS),
        ttUsed = new Uint8Array(1 << TT_BITS);
  let nodes = 0, deadline = 0, aborted = false;

  function newBoard() {
    const b = new Int8Array(N);
    for (let s = 0; s < N; s++) { const r = Math.floor(s / C), c = s % C; b[s] = (r + c) % 2 === 0 ? 1 : -1; }
    return b;
  }
  function targets(b, s, p) { const out = []; for (const t of NB[s]) if (b[t] === -p) out.push(t); return out; }
  function moves(b, p) {
    const out = [];
    for (let s = 0; s < N; s++) if (b[s] === p) for (const t of NB[s]) if (b[t] === -p) out.push(s * 32 + t);
    return out;
  }
  function count(b) { let n = 0; for (let s = 0; s < N; s++) if (b[s]) n++; return n; }
  function make(b, c, p) { b[c >> 5] = 0; b[c & 31] = p; }
  function unmake(b, c, p) { b[c & 31] = -p; b[c >> 5] = p; }
  // mobility difference from p's point of view: captures available to each side
  function evaluate(b, p) {
    let mp = 0, mo = 0;
    for (let s = 0; s < N; s++) {
      const v = b[s]; if (!v) continue;
      let k = 0; for (const t of NB[s]) if (b[t] === -v) k++;
      if (v === p) mp += k; else mo += k;
    }
    return 10 * (mp - mo);
  }
  function keyOf(b) {
    let B = 0, W = 0;
    for (let s = 0; s < N; s++) { if (b[s] === 1) B |= 1 << s; else if (b[s] === -1) W |= 1 << s; }
    return [B, W];
  }
  function slot(B, W) { let h = Math.imul(B, 0x9e3779b1) ^ Math.imul(W + 0x7f4a7c15, 0x85ebca77); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return (h ^ (h >>> 13)) & TT_MASK; }

  function negamax(b, p, depth, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    let ms = moves(b, p);
    if (!ms.length) return -WIN + ply;          // cannot move: loses
    if (depth <= 0) return evaluate(b, p);
    const [B, W] = keyOf(b), k = slot(B, W);
    let tm = -1;
    if (ttUsed[k] && ttB[k] === B && ttW[k] === W) {
      tm = ttMove[k];
      if (ttDepth[k] >= depth) {
        const v = ttVal[k], f = ttFlag[k];
        if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v;
      }
    }
    const a0 = alpha;
    if (depth >= 3 && ms.length > 1) {          // fewest opponent replies first
      const sc = ms.map(c => { make(b, c, p); const o = moves(b, -p).length; unmake(b, c, p); return o; });
      ms = ms.map((c, i) => [sc[i], c]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    }
    if (tm >= 0) { const at = ms.indexOf(tm); if (at > 0) { ms.splice(at, 1); ms.unshift(tm); } }
    let best = -INF, bestMove = ms[0];
    for (const c of ms) {
      make(b, c, p);
      const v = -negamax(b, -p, depth - 1, -beta, -alpha, ply + 1);
      unmake(b, c, p);
      if (aborted) return 0;
      if (v > best) { best = v; bestMove = c; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    ttUsed[k] = 1; ttB[k] = B; ttW[k] = W; ttVal[k] = best; ttDepth[k] = depth; ttMove[k] = bestMove;
    ttFlag[k] = best >= beta ? 1 : best <= a0 ? 2 : 0;
    return best;
  }

  // opt: { time, maxDepth, noise?, exact?, exactTime? }  exact = max stones on the board for a full win/loss solve
  function search(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false;
    const ms0 = moves(b, p);
    if (!ms0.length) return { move: null };
    const pair = c => [c >> 5, c & 31];
    if (ms0.length === 1) return { move: pair(ms0[0]), depth: 0, forced: true };
    const t0 = Date.now();
    if (opt.exact && count(b) <= opt.exact) {
      deadline = t0 + opt.exactTime;
      let best = ms0[0], bestV = -INF, alpha = -INF, ok = true;
      for (const c of ms0) {
        make(b, c, p); const v = -negamax(b, -p, 99, -INF, -alpha, 1); unmake(b, c, p);
        if (aborted) { ok = false; break; }
        if (v > bestV) { bestV = v; best = c; if (v > alpha) alpha = v; }
      }
      if (ok) return { move: pair(best), score: bestV, exact: true, nodes };
      aborted = false;
    }
    deadline = Date.now() + opt.time;
    if (opt.noise) {   // weak level: shallow look plus random noise
      let best = ms0[0], bestS = -INF, bestV = 0;
      for (const c of ms0) {
        make(b, c, p); const v = -negamax(b, -p, opt.maxDepth - 1, -INF, INF, 1); unmake(b, c, p);
        const s = v + (Math.random() * 2 - 1) * opt.noise;
        if (s > bestS) { bestS = s; best = c; bestV = v; }
      }
      return { move: pair(best), score: bestV, depth: opt.maxDepth, nodes };
    }
    let best = ms0[0], bestV = 0, depthDone = 0, ms = ms0.slice();
    for (let d = 1; d <= opt.maxDepth; d++) {
      let alpha = -INF, cur = -1, curV = -INF;
      for (const c of ms) {
        make(b, c, p); const v = -negamax(b, -p, d - 1, -INF, -alpha, 1); unmake(b, c, p);
        if (aborted) break;
        if (v > curV) { curV = v; cur = c; }
        if (v > alpha) alpha = v;
      }
      if (aborted || cur < 0) break;   // a half-finished depth is thrown away
      best = cur; bestV = curV; depthDone = d;
      ms = [cur, ...ms.filter(c => c !== cur)];
      if (Math.abs(bestV) >= WIN - 1000) break;
    }
    return { move: pair(best), score: bestV, depth: depthDone, nodes };
  }
  return {
    R, C, N, newBoard, targets, moves, count: (b) => count(b), make: (b, c, p) => make(b, c, p), search,
  };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '150', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, maxDepth: 40 };
const EASY = { time: 300, maxDepth: 2, noise: 400 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

function choose(who, b, p) {
  if (who.kind === 'random') { const ms = NEW.moves(b, p); return ms[Math.random() * ms.length | 0]; }
  const r = who.E.search(Array.from(b), p, who.opt);
  return r.move == null ? null : (Array.isArray(r.move) ? r.move[0] * 32 + r.move[1] : r.move);
}
// returns +1 if black (moves first) wins, -1 if white wins, 0 on a 300-ply draw
function game(black, white) {
  const b = NEW.newBoard(); let p = 1, plies = 0;
  while (plies < 300) {
    const ms = NEW.moves(b, p);
    if (!ms.length) return -p;
    const c = choose(p === 1 ? black : white, b, p);
    NEW.make(b, c, p); p = -p; plies++;
  }
  return 0;
}

let w = 0, d = 0, l = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const newIsBlack = i % 2 === 0;
  const r = newIsBlack ? game(NEWSIDE, OTHER) : -game(OTHER, NEWSIDE);
  if (r > 0) w++; else if (r === 0) d++; else l++;
}
console.log(`clobber NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${(100 * w / N).toFixed(1)}%), ${((Date.now() - t0) / 1000).toFixed(0)}s`);
