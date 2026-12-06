// Arena for the 코난 AI (node, no deps). Usage:
//   node tools/konane-arena.mjs [games=100] [ms=150] [opp=random|easy|old]
// NEW = the engine in web/konane.html, played at 'hard' with a per-move budget of `ms` (the page uses 1600 ms).
// opp: random | easy (the page's easy level) | old (the pre-change engine, kept verbatim below as OLD_SRC).
// Sides alternate each game. The player who cannot move loses; 300 plies is a draw. Prints W-D-L.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'konane.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/konane.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/konane.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  const SQ = []; for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) SQ.push((r + 1) * 10 + c + 1);
  const D = [1, -1, 10, -10];
  const WIN = 100000, INF = 1e9;
  const OPEN = [81, 18, 54, 45];   // a1, h8 (black corners), d4, e5 (black centre)
  // Zobrist hashing (two 32-bit halves) and a fixed-size transposition table
  let seed = 0x2545f491;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const ZB1 = new Uint32Array(100), ZB2 = new Uint32Array(100), ZW1 = new Uint32Array(100), ZW2 = new Uint32Array(100);
  for (const s of SQ) { ZB1[s] = rnd(); ZB2[s] = rnd(); ZW1[s] = rnd(); ZW2[s] = rnd(); }
  const SIDE1 = rnd(), SIDE2 = rnd();
  let h1 = 0, h2 = 0;
  function hsq(s, v) { if (v === 1) { h1 ^= ZB1[s]; h2 ^= ZB2[s]; } else if (v === -1) { h1 ^= ZW1[s]; h2 ^= ZW2[s]; } }
  function put(b, s, v) { hsq(s, b[s]); b[s] = v; hsq(s, v); }
  function hashOf(b) { h1 = 0; h2 = 0; for (const s of SQ) hsq(s, b[s]); }
  const TT_BITS = 19, TT_MASK = (1 << TT_BITS) - 1;
  const ttKey = new Uint32Array(1 << TT_BITS), ttVal = new Int32Array(1 << TT_BITS), ttDepth = new Int8Array(1 << TT_BITS),
        ttFlag = new Uint8Array(1 << TT_BITS), ttMove = new Uint16Array(1 << TT_BITS);
  const cap = new Int8Array(256); let csp = 0;   // captured squares, stacked by make/unmake
  let nodes = 0, deadline = 0, aborted = false;

  function newBoard() {
    const b = new Int8Array(100).fill(3);
    for (const s of SQ) { const r = Math.floor(s / 10) - 1, c = s % 10 - 1, rank = 8 - r; b[s] = (c + rank - 1) % 2 === 0 ? 1 : -1; }
    return b;
  }
  function empties(b) { let n = 0; for (const s of SQ) if (b[s] === 0) n++; return n; }
  // landing squares for the stone of colour p on s (every length of a straight run of jumps)
  function targets(b, s, p) {
    const out = [];
    for (let i = 0; i < 4; i++) { const d = D[i]; let x = s; while (b[x + d] === -p && b[x + 2 * d] === 0) { x += 2 * d; out.push(x); } }
    return out;
  }
  // legal move codes for side p (empties 0: black opening, 1: white opening, else jumps)
  function moves(b, p) {
    const e = empties(b), out = [];
    if (e === 0) { if (p === 1) for (const s of OPEN) out.push(s * 100); return out; }
    if (e === 1) {
      if (p !== -1) return out;
      let h = 0; for (const s of SQ) if (b[s] === 0) { h = s; break; }
      for (const d of D) if (b[h + d] === -1) out.push((h + d) * 100);
      return out;
    }
    for (const s of SQ) if (b[s] === p) for (const t of targets(b, s, p)) out.push(s * 100 + t);
    return out;
  }
  function make(b, c, p) {
    const from = Math.floor(c / 100), to = c % 100;
    put(b, from, 0);
    if (!to) return 0;
    const d = (to - from) % 10 === 0 ? (to > from ? 10 : -10) : (to > from ? 1 : -1);
    let x = from, n = 0;
    while (x !== to) { x += d; cap[csp++] = x; put(b, x, 0); x += d; n++; }
    put(b, to, p);
    return n;
  }
  function unmake(b, c, p, n) {
    const from = Math.floor(c / 100), to = c % 100;
    if (to) { put(b, to, 0); for (let i = 0; i < n; i++) put(b, cap[--csp], -p); }
    put(b, from, p);
  }
  // mobility difference (moves and movable stones) from p's point of view
  function evaluate(b, p) {
    let mp = 0, mo = 0, sp = 0, so = 0;
    for (const s of SQ) {
      const v = b[s]; if (!v) continue;
      let k = 0;
      for (let i = 0; i < 4; i++) { const d = D[i]; let x = s; while (b[x + d] === -v && b[x + 2 * d] === 0) { x += 2 * d; k++; } }
      if (v === p) { mp += k; if (k) sp++; } else { mo += k; if (k) so++; }
    }
    return 10 * (mp - mo) + 4 * (sp - so);
  }
  function negamax(b, p, depth, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    let ms = moves(b, p);
    if (!ms.length) return -WIN + ply;          // cannot move: loses (no passing in Konane)
    if (depth <= 0) return evaluate(b, p);
    const a0 = alpha;
    const k1 = (p === 1 ? h1 : h1 ^ SIDE1) & TT_MASK, k2 = (p === 1 ? h2 : h2 ^ SIDE2) >>> 0;
    let tt = 0;
    if (ttKey[k1] === k2) {
      tt = ttMove[k1];
      if (ttDepth[k1] >= depth) {
        const v = ttVal[k1], f = ttFlag[k1];
        if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v;
      }
    }
    if (depth >= 3 && ms.length > 1) {   // fewest opponent replies first
      const sc = ms.map(c => { const n = make(b, c, p); const o = moves(b, -p).length; unmake(b, c, p, n); return o; });
      ms = ms.map((c, i) => [sc[i], c]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    }
    if (tt) { const at = ms.indexOf(tt); if (at > 0) { ms.splice(at, 1); ms.unshift(tt); } }
    let best = -INF, bestMove = ms[0];
    for (const c of ms) {
      const n = make(b, c, p);
      const v = -negamax(b, -p, depth - 1, -beta, -alpha, ply + 1);
      unmake(b, c, p, n);
      if (aborted) return 0;
      if (v > best) { best = v; bestMove = c; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    ttKey[k1] = k2; ttVal[k1] = best; ttDepth[k1] = depth; ttMove[k1] = bestMove;
    ttFlag[k1] = best >= beta ? 1 : best <= a0 ? 2 : 0;
    return best;
  }
  // exact win/loss solver: own table of proven results (1 win, 2 loss for the side to move)
  const W_BITS = 20, W_MASK = (1 << W_BITS) - 1, wK = new Uint32Array(1 << W_BITS), wV = new Uint8Array(1 << W_BITS);
  function solveWL(b, p) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return false; }
    const k1 = (p === 1 ? h1 : h1 ^ SIDE1) & W_MASK, k2 = (p === 1 ? h2 : h2 ^ SIDE2) >>> 0;
    if (wK[k1] === k2 && wV[k1]) return wV[k1] === 1;
    let ms = moves(b, p), win = false;
    if (ms.length > 1) {   // fewest opponent replies first; a move leaving none wins at once
      const sc = new Array(ms.length);
      for (let i = 0; i < ms.length; i++) { const n = make(b, ms[i], p); sc[i] = moves(b, -p).length; unmake(b, ms[i], p, n); if (!sc[i]) { win = true; break; } }
      if (!win) ms = ms.map((c, i) => [sc[i], c]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    }
    if (!win) for (const c of ms) {
      const n = make(b, c, p); const w = !solveWL(b, -p); unmake(b, c, p, n);
      if (aborted) return false;
      if (w) { win = true; break; }
    }
    wK[k1] = k2; wV[k1] = win ? 1 : 2;
    return win;
  }
  const toArr = c => { const f = Math.floor(c / 100), t = c % 100; return t ? [f, t] : [f]; };

  // opt: { time, maxDepth, noise?, exact?, exactTime? }  exact = max stones on board for a full (win/loss) solve
  function search(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false; csp = 0; hashOf(b);
    const ms0 = moves(b, p);
    if (!ms0.length) return { move: null };
    if (ms0.length === 1) return { move: toArr(ms0[0]), depth: 0, forced: true };
    const t0 = Date.now();
    const pieces = 64 - empties(b); let lost = false;
    if (opt.exact && pieces <= opt.exact) {
      deadline = t0 + opt.exactTime;
      if (opt.wl) {   // win/loss only: play a proven win; a proven loss falls back to the search (longest resistance)
        const ord = ms0.map(c => { const n = make(b, c, p); const o = moves(b, -p).length; unmake(b, c, p, n); return [o, c]; }).sort((x, y) => x[0] - y[0]);
        let win = 0, ok = true;
        for (const [, c] of ord) {
          const n = make(b, c, p); const w = !solveWL(b, -p); unmake(b, c, p, n);
          if (aborted) { ok = false; break; }
          if (w) { win = c; break; }
        }
        if (win) return { move: toArr(win), score: WIN - 1, exact: true, nodes };
        if (ok) lost = true;
      } else {
      let best = ms0[0], bestV = -INF, alpha = -INF, ok = true;
      for (const c of ms0) {
        const n = make(b, c, p); const v = -negamax(b, -p, 99, -INF, -alpha, 1); unmake(b, c, p, n);
        if (aborted) { ok = false; break; }
        if (v > bestV) { bestV = v; best = c; if (v > alpha) alpha = v; }
      }
      if (ok) return { move: toArr(best), score: bestV, exact: true, nodes };
      }
      aborted = false; csp = 0;
    }
    deadline = Date.now() + opt.time;
    let best = ms0[0], bestV = 0, depthDone = 0, ms = ms0.slice();
    for (let d = 1; d <= opt.maxDepth; d++) {
      let alpha = -INF, cur = -1, curV = 0, curSc = -INF;
      for (const c of ms) {
        const n = make(b, c, p);
        const v = -negamax(b, -p, d - 1, -INF, opt.noise ? INF : -alpha, 1);
        unmake(b, c, p, n);
        if (aborted) break;
        const sc = v + (opt.noise ? (Math.random() * 2 - 1) * opt.noise : 0);
        if (sc > curSc) { curSc = sc; curV = v; cur = c; }
        if (!opt.noise && v > alpha) alpha = v;
      }
      if (aborted) break;
      best = cur; bestV = curV; depthDone = d;
      ms = [cur, ...ms.filter(c => c !== cur)];
      if (Math.abs(bestV) >= WIN - 1000) break;
    }
    return lost ? { move: toArr(best), score: -WIN + 1, exact: true, nodes } : { move: toArr(best), score: bestV, depth: depthDone, nodes };
  }
  return {
    SQ, newBoard, empties, targets, toArr, search,
    moves: (b, p) => moves(b, p),
    make: (b, c, p) => { const n = make(b, c, p); csp -= n; },   // applies a move for the game (no undo stack kept)
  };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '150', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, maxDepth: 40, exact: 30, exactTime: BUDGET * 3, wl: 1 };
const EASY = { time: 300, maxDepth: 2, noise: 40 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

function choose(who, b, p) {
  if (who.kind === 'random') { const ms = NEW.moves(b, p); return ms[Math.random() * ms.length | 0]; }
  const r = who.E.search(Array.from(b), p, who.opt);
  return r.move == null ? null : (Array.isArray(r.move) ? r.move[0] * 100 + r.move[1] : r.move);
}
// returns +1 if black (moves first) wins, -1 if white wins, 0 on a 300-ply draw
function game(black, white) {
  const b = NEW.newBoard(); let p = 1, plies = 0;
  while (plies < 300) {
    const ms = NEW.moves(b, p);
    if (!ms.length) return -p;   // side to move is stuck and loses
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
console.log(`konane NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${(100 * w / N).toFixed(1)}%), ${((Date.now() - t0) / 1000).toFixed(0)}s`);
