// Arena for the 리버시 AI (node, no deps). Usage:
//   node tools/reversi-arena.mjs [games=100] [ms=120] [opp=random|easy|old]
// NEW = the engine in web/reversi.html, played at 'hard' with a per-move budget of `ms` (the page uses 2500 ms).
// opp: random | easy (the page's easy level) | old (the pre-change hard engine, kept verbatim below as OLD_SRC).
// Sides alternate each game. Prints W-D-L and the mean disc difference from NEW's side.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'reversi.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/reversi.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/reversi.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  const D = [-11, -10, -9, -1, 1, 9, 10, 11];
  const SQ = []; for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) SQ.push((r + 1) * 10 + c + 1);
  const W0 = [100,-20,10,5,5,10,-20,100, -20,-50,-2,-2,-2,-2,-50,-20, 10,-2,-1,-1,-1,-1,-2,10, 5,-2,-1,-1,-1,-1,-2,5,
              5,-2,-1,-1,-1,-1,-2,5, 10,-2,-1,-1,-1,-1,-2,10, -20,-50,-2,-2,-2,-2,-50,-20, 100,-20,10,5,5,10,-20,100];
  const W = new Int16Array(100); SQ.forEach((s, i) => W[s] = W0[i]);
  // X and C squares only hurt while their corner is empty
  const CORNER = new Int8Array(100);
  [[11, [12, 21, 22]], [18, [17, 28, 27]], [81, [71, 82, 72]], [88, [78, 87, 77]]].forEach(([c, xs]) => xs.forEach(x => CORNER[x] = c));
  const ORDER = SQ.slice().sort((a, b) => W[b] - W[a]);
  const stk = new Int16Array(8192); let sp = 0;
  // Zobrist hashing (two 32-bit halves) + a fixed-size transposition table
  let seed = 0x9e3779b9; const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const ZB1 = new Uint32Array(100), ZB2 = new Uint32Array(100), ZF1 = new Uint32Array(100), ZF2 = new Uint32Array(100), ZW1 = new Uint32Array(100), ZW2 = new Uint32Array(100);
  for (const s of SQ) { ZB1[s] = rnd(); ZB2[s] = rnd(); ZW1[s] = rnd(); ZW2[s] = rnd(); ZF1[s] = ZB1[s] ^ ZW1[s]; ZF2[s] = ZB2[s] ^ ZW2[s]; }
  const SIDE1 = rnd(), SIDE2 = rnd();
  let h1 = 0, h2 = 0;
  const TT_BITS = 19, TT_MASK = (1 << TT_BITS) - 1;
  const ttKey = new Uint32Array(1 << TT_BITS), ttVal = new Float32Array(1 << TT_BITS), ttDepth = new Int8Array(1 << TT_BITS),
        ttFlag = new Uint8Array(1 << TT_BITS), ttMove = new Uint8Array(1 << TT_BITS);
  function hashOf(b) { h1 = 0; h2 = 0; for (const s of SQ) { if (b[s] === 1) { h1 ^= ZB1[s]; h2 ^= ZB2[s]; } else if (b[s] === -1) { h1 ^= ZW1[s]; h2 ^= ZW2[s]; } } }

  function newBoard() { const b = new Int8Array(100).fill(3); for (const s of SQ) b[s] = 0; b[44] = b[55] = -1; b[45] = b[54] = 1; return b; }
  function run(b, s, p, d) { let x = s + d, n = 0; while (b[x] === -p) { x += d; n++; } return n && b[x] === p ? n : 0; }
  function legal(b, s, p) { if (b[s] !== 0) return false; for (let i = 0; i < 8; i++) if (run(b, s, p, D[i])) return true; return false; }
  // Bitboards (two 32-bit halves per colour), kept in step with the mailbox by
  // make/unmake, so move generation and mobility are a few dozen word ops.
  const BIT = new Int8Array(100).fill(-1); SQ.forEach((s, i) => BIT[s] = i);
  let BH = 0, BL = 0, WH = 0, WL = 0, mh = 0, ml = 0;
  function toggle(p, s) { const i = BIT[s]; if (p === 1) { if (i < 32) BL ^= 1 << i; else BH ^= 1 << (i - 32); } else { if (i < 32) WL ^= 1 << i; else WH ^= 1 << (i - 32); } }
  function loadBits(b) { BH = BL = WH = WL = 0; for (const s of SQ) if (b[s] === 1 || b[s] === -1) toggle(b[s], s); }
  // one direction of dumb7fill; k > 0 shifts toward higher bits
  function dirMoves(ph, pl, oh, ol, eh, el, k, mask) {
    const moh = oh & mask, mol = ol & mask; let th, tl, xh, xl;
    if (k > 0) {
      th = ((ph << k) | (pl >>> (32 - k))) & moh; tl = (pl << k) & mol;
      for (let r = 0; r < 5; r++) { xh = ((th << k) | (tl >>> (32 - k))) & moh; xl = (tl << k) & mol; th |= xh; tl |= xl; }
      mh |= ((th << k) | (tl >>> (32 - k))) & eh; ml |= (tl << k) & el;
    } else {
      k = -k;
      tl = ((pl >>> k) | (ph << (32 - k))) & mol; th = (ph >>> k) & moh;
      for (let r = 0; r < 5; r++) { xl = ((tl >>> k) | (th << (32 - k))) & mol; xh = (th >>> k) & moh; th |= xh; tl |= xl; }
      ml |= ((tl >>> k) | (th << (32 - k))) & el; mh |= (th >>> k) & eh;
    }
  }
  const IN = 0x7e7e7e7e | 0, ALL = -1;
  function moveBits(p) {
    const ph = p === 1 ? BH : WH, pl = p === 1 ? BL : WL, oh = p === 1 ? WH : BH, ol = p === 1 ? WL : BL;
    const eh = ~(ph | oh), el = ~(pl | ol); mh = 0; ml = 0;
    dirMoves(ph, pl, oh, ol, eh, el, 1, IN); dirMoves(ph, pl, oh, ol, eh, el, -1, IN);
    dirMoves(ph, pl, oh, ol, eh, el, 8, ALL); dirMoves(ph, pl, oh, ol, eh, el, -8, ALL);
    dirMoves(ph, pl, oh, ol, eh, el, 9, IN); dirMoves(ph, pl, oh, ol, eh, el, -9, IN);
    dirMoves(ph, pl, oh, ol, eh, el, 7, IN); dirMoves(ph, pl, oh, ol, eh, el, -7, IN);
  }
  function pop(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
  function moves(b, p) {
    moveBits(p); const m = [];
    if (mh | ml) for (const s of ORDER) { const i = BIT[s]; if (i < 32 ? (ml >>> i) & 1 : (mh >>> (i - 32)) & 1) m.push(s); }
    return m;
  }
  function mob(b, p) { moveBits(p); return pop(ml) + pop(mh); }
  function count(b, p) { let n = 0; for (const s of SQ) if (b[s] === p) n++; return n; }
  function flipsOf(b, s, p) { const f = []; if (b[s] !== 0) return f; for (const d of D) { const n = run(b, s, p, d); for (let i = 1; i <= n; i++) f.push(s + d * i); } return f; }
  function make(b, s, p) {
    const st = sp;
    for (let i = 0; i < 8; i++) { const d = D[i], n = run(b, s, p, d); let x = s + d; for (let k = 0; k < n; k++) { b[x] = p; toggle(1, x); toggle(-1, x); h1 ^= ZF1[x]; h2 ^= ZF2[x]; stk[sp++] = x; x += d; } }
    b[s] = p; toggle(p, s); if (p === 1) { h1 ^= ZB1[s]; h2 ^= ZB2[s]; } else { h1 ^= ZW1[s]; h2 ^= ZW2[s]; }
    return sp - st;
  }
  function unmake(b, s, p, n) {
    for (let i = 0; i < n; i++) { const x = stk[--sp]; b[x] = -p; toggle(1, x); toggle(-1, x); h1 ^= ZF1[x]; h2 ^= ZF2[x]; }
    b[s] = 0; toggle(p, s); if (p === 1) { h1 ^= ZB1[s]; h2 ^= ZB2[s]; } else { h1 ^= ZW1[s]; h2 ^= ZW2[s]; }
  }

  function evaluate(b, p) {
    let pos = 0, mine = 0, theirs = 0, empties = 0, front = 0;
    for (const s of SQ) {
      const v = b[s]; if (v === 0) { empties++; continue; }
      let w = W[s]; const c = CORNER[s]; if (c && b[c] !== 0) w = 4;
      let f = 0; for (let i = 0; i < 8; i++) if (b[s + D[i]] === 0) { f = 1; break; }
      if (v === p) { pos += w; mine++; front -= f; } else { pos -= w; theirs++; front += f; }
    }
    const m1 = mob(b, p), m2 = mob(b, -p);
    const mb = 100 * (m1 - m2) / (m1 + m2 + 2);
    if (empties <= 14) return pos + mb * .6 + (mine - theirs) * 3 + front * 2;
    return pos + mb * 1.3 + front * 3.5;
  }
  function final(b, p) { const d = count(b, p) - count(b, -p); return d > 0 ? 10000 + d : d < 0 ? -10000 + d : 0; }

  let nodes = 0, deadline = 0, aborted = false;
  function negamax(b, p, depth, alpha, beta, passed) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    if (depth <= 0) return evaluate(b, p);
    const k1 = p === 1 ? h1 : h1 ^ SIDE1, k2 = p === 1 ? h2 : h2 ^ SIDE2, ti = k1 & TT_MASK;
    let ttBest = 0;
    if (ttKey[ti] === k2) {
      ttBest = ttMove[ti];
      if (ttDepth[ti] >= depth) {
        const v = ttVal[ti], f = ttFlag[ti];
        if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v;
      }
    }
    const ms = moves(b, p);
    if (!ms.length) return passed ? final(b, p) : -negamax(b, -p, depth - 1, -beta, -alpha, true);
    if (ttBest) { const at = ms.indexOf(ttBest); if (at > 0) { ms[at] = ms[0]; ms[0] = ttBest; } }
    const a0 = alpha; let best = -1e9, bestMove = ms[0], first = true;
    for (const s of ms) {
      const n = make(b, s, p);
      let v;
      if (first) v = -negamax(b, -p, depth - 1, -beta, -alpha, false);
      else {   // principal variation search: prove the rest are worse with a null window
        v = -negamax(b, -p, depth - 1, -alpha - 1, -alpha, false);
        if (v > alpha && v < beta && !aborted) v = -negamax(b, -p, depth - 1, -beta, -alpha, false);
      }
      unmake(b, s, p, n); first = false;
      if (aborted) return 0;
      if (v > best) { best = v; bestMove = s; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    ttKey[ti] = k2; ttVal[ti] = best; ttDepth[ti] = depth; ttMove[ti] = bestMove;
    ttFlag[ti] = best >= beta ? 1 : best <= a0 ? 2 : 0;
    return best;
  }
  // exact disc-difference solve for the endgame
  function solve(b, p, alpha, beta, passed, empties) {
    if ((++nodes & 4095) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    let ms = moves(b, p);
    if (!ms.length) { if (passed || !empties) return count(b, p) - count(b, -p); return -solve(b, -p, -beta, -alpha, true, empties); }
    if (empties > 6 && ms.length > 1) {   // fastest-first: leave the opponent the fewest replies
      const sc = ms.map(s => { const n = make(b, s, p); const m = mob(b, -p); unmake(b, s, p, n); return m * 128 - W[s]; });
      ms = ms.map((s, i) => [sc[i], s]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    }
    let best = -65;
    for (const s of ms) {
      const n = make(b, s, p); const v = -solve(b, -p, -beta, -alpha, false, empties - 1); unmake(b, s, p, n);
      if (aborted) return 0;
      if (v > best) { best = v; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    return best;
  }

  function search(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false; sp = 0; hashOf(b); loadBits(b);
    const t0 = Date.now(); deadline = t0 + opt.time;
    let ms = moves(b, p);
    if (!ms.length) return { move: -1 };
    if (ms.length === 1) return { move: ms[0], depth: 0, forced: true };
    let empties = 0; for (const s of SQ) if (!b[s]) empties++;
    if (opt.exact && empties <= opt.exact) {
      deadline = t0 + opt.exactTime;
      let best = ms[0], bestV = -65, alpha = -65;
      for (const s of ms) {
        const n = make(b, s, p); const v = -solve(b, -p, -65, -alpha, false, empties - 1); unmake(b, s, p, n);
        if (aborted) break;
        if (v > bestV) { bestV = v; best = s; alpha = v; }
      }
      if (!aborted) return { move: best, score: bestV, exact: true, depth: empties, nodes };
      aborted = false; sp = 0; deadline = Date.now() + opt.time;
    }
    if (opt.noise) {   // weak level: shallow look, noisy pick
      let best = ms[0], bestV = -1e9;
      for (const s of ms) {
        const n = make(b, s, p); const v = -negamax(b, -p, opt.maxDepth - 1, -1e9, 1e9, false) + (Math.random() * 2 - 1) * opt.noise; unmake(b, s, p, n);
        if (v > bestV) { bestV = v; best = s; }
      }
      return { move: best, depth: opt.maxDepth, nodes };
    }
    let best = ms[0], bestV = 0, depthDone = 0;
    for (let d = 1; d <= Math.min(opt.maxDepth, empties); d++) {
      let alpha = -1e9, cur = -1, curV = -1e9;
      for (const s of ms) {
        const n = make(b, s, p); const v = -negamax(b, -p, d - 1, -1e9, -alpha, false); unmake(b, s, p, n);
        if (aborted) break;
        if (v > curV) { curV = v; cur = s; if (v > alpha) alpha = v; }
      }
      if (aborted) { if (cur === best && curV > bestV) bestV = curV; break; }
      best = cur; bestV = curV; depthDone = d;
      ms = [best, ...ms.filter(x => x !== best)];
      if (Math.abs(bestV) >= 9000 || Date.now() - t0 > opt.time * .4) break;
    }
    return { move: best, score: bestV, depth: depthDone, nodes };
  }
  return { SQ, newBoard, moves: (b, p) => { loadBits(b); return moves(b, p); }, legal, count, flipsOf, make: (b, s, p) => { const n = make(b, s, p); sp -= n; }, search };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '120', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, maxDepth: 30, exact: 14, exactTime: BUDGET * 3 };
const EASY = { time: 300, maxDepth: 2, noise: 35 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

// legal moves are rule-based and identical in every engine version, so NEW's move generator is used for all
function choose(who, b, p) {
  if (who.kind === 'random') { const ms = NEW.moves(b, p); return ms[Math.random() * ms.length | 0]; }
  return who.E.search(Array.from(b), p, who.opt).move;
}
function game(black, white) {   // returns disc difference black - white
  const b = NEW.newBoard(); let p = 1, passes = 0;
  for (;;) {
    if (!NEW.moves(b, p).length) { if (++passes === 2) break; p = -p; continue; }
    passes = 0;
    const s = choose(p === 1 ? black : white, b, p);
    NEW.make(b, s, p); p = -p;
  }
  return NEW.count(b, 1) - NEW.count(b, -1);
}

let w = 0, d = 0, l = 0, sum = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const newIsBlack = i % 2 === 0;
  const diff = newIsBlack ? game(NEWSIDE, OTHER) : -game(OTHER, NEWSIDE);
  sum += diff;
  if (diff > 0) w++; else if (diff === 0) d++; else l++;
}
const pct = (100 * w / N).toFixed(1);
console.log(`reversi NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${pct}%), mean disc diff ${(sum / N).toFixed(1)}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
