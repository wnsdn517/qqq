// Strength check for the domineering AI, DOM-free, no deps.
//   node tools/domineering-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random] [file=web/domineering.html]
// A/B: random | easy | normal | hard | hard-old (the previous hard engine + level, kept verbatim below).
// timeScale shrinks each level's thinking time (1 = real in-game times). Games alternate who moves first.
// Each game runs in its own worker thread.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [games = '100', scale = '0.2', la = 'hard', lb = 'random', file = 'web/domineering.html'] = process.argv.slice(2);

// ---- NEW engine + levels, extracted from the page (same block the page runs in its worker) ----
const html = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const e0 = html.indexOf('function ENGINE() {'), e1 = html.indexOf('// ---------- app ----------');
if (e0 < 0 || e1 < 0) throw new Error('engine block not found in ' + file);
const NEW_ENGINE = () => new Function(`${html.slice(e0, e1)}\nreturn ENGINE();`)();
const l0 = html.indexOf('const LEVELS = '), l1 = html.indexOf('const LEVEL_NAME');
const NEW_LEVELS = new Function(`${html.slice(l0, l1)}\nreturn LEVELS;`)();

// ---- OLD engine + levels: the previous page engine, copied verbatim (function renamed) ----
function OLD_ENGINE() {
  const MATE = 10000, INF = 1e9;
  // Placement ids: 0..55 vertical (player 1: cells a and a+8), 56..111 horizontal (player -1: cells a and a+1).
  // PLO/PHI = the two cells as a 64-bit mask (lo/hi 32 bits). NLO/NHI = the cells beside the domino across its
  // own axis: the opponent can only block the placement by covering one of them, so when all of them are filled
  // the placement is "safe" (can never be blocked).
  const PA = new Int8Array(112), PB = new Int8Array(112), PLO = new Int32Array(112), PHI = new Int32Array(112),
        NLO = new Int32Array(112), NHI = new Int32Array(112);
  const bitLo = s => (s < 32 ? 1 << s : 0), bitHi = s => (s >= 32 ? 1 << (s - 32) : 0);
  function addP(id, a, b, nb) {
    PA[id] = a; PB[id] = b; PLO[id] = bitLo(a) | bitLo(b); PHI[id] = bitHi(a) | bitHi(b);
    let lo = 0, hi = 0; for (const x of nb) { lo |= bitLo(x); hi |= bitHi(x); }
    NLO[id] = lo; NHI[id] = hi;
  }
  function nbOf(a, b, vert) {
    const out = [];
    for (const s of [a, b]) {
      const r = s >> 3, c = s & 7;
      if (vert) { if (c > 0) out.push(s - 1); if (c < 7) out.push(s + 1); }
      else { if (r > 0) out.push(s - 8); if (r < 7) out.push(s + 8); }
    }
    return out;
  }
  let pid = 0;
  for (let a = 0; a < 56; a++) addP(pid++, a, a + 8, nbOf(a, a + 8, true));
  for (let a = 0; a < 64; a++) if ((a & 7) !== 7) addP(pid++, a, a + 1, nbOf(a, a + 1, false));

  // Zobrist hashing (two 32-bit halves) and transposition tables
  let seed = 0x2545f491;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const ZV1 = new Int32Array(64), ZV2 = new Int32Array(64), ZH1 = new Int32Array(64), ZH2 = new Int32Array(64);
  for (let s = 0; s < 64; s++) { ZV1[s] = rnd(); ZV2[s] = rnd(); ZH1[s] = rnd(); ZH2[s] = rnd(); }
  const TT_BITS = 20, TT_MASK = (1 << TT_BITS) - 1;
  const tK1 = new Int32Array(1 << TT_BITS), tK2 = new Int32Array(1 << TT_BITS), tVal = new Int16Array(1 << TT_BITS),
        tDep = new Int8Array(1 << TT_BITS), tFlag = new Uint8Array(1 << TT_BITS), tMove = new Int16Array(1 << TT_BITS);
  const wK1 = new Int32Array(1 << TT_BITS), wK2 = new Int32Array(1 << TT_BITS), wV = new Uint8Array(1 << TT_BITS);  // exact win/loss table

  // search state: occupancy bits and hash, changed only by flip() (its own inverse)
  let occLo = 0, occHi = 0, h1 = 0, h2 = 0;
  const MV = new Int16Array(56 * 64), KY = new Int16Array(56 * 64);   // move stack, one slot of 56 per ply
  function flip(i, p) {
    occLo ^= PLO[i]; occHi ^= PHI[i];
    const a = PA[i], c = PB[i];
    if (p === 1) { h1 ^= ZV1[a] ^ ZV1[c]; h2 ^= ZV2[a] ^ ZV2[c]; } else { h1 ^= ZH1[a] ^ ZH1[c]; h2 ^= ZH2[a] ^ ZH2[c]; }
  }
  function load(arr) {
    occLo = 0; occHi = 0; h1 = 0; h2 = 0;
    for (let s = 0; s < 64; s++) {
      const v = arr[s]; if (!v) continue;
      if (s < 32) occLo |= 1 << s; else occHi |= 1 << (s - 32);
      if (v === 1) { h1 ^= ZV1[s]; h2 ^= ZV2[s]; } else { h1 ^= ZH1[s]; h2 ^= ZH2[s]; }
    }
  }
  function gen(p, ply) {   // legal placement ids for p into the slot of this ply
    const base = p === 1 ? 0 : 56, o = ply * 56; let n = 0;
    for (let i = base; i < base + 56; i++) if (!((occLo & PLO[i]) | (occHi & PHI[i]))) MV[o + n++] = i;
    return n;
  }
  function count(p) {
    const base = p === 1 ? 0 : 56; let n = 0;
    for (let i = base; i < base + 56; i++) if (!((occLo & PLO[i]) | (occHi & PHI[i]))) n++;
    return n;
  }
  // Bit-parallel evaluation (same numbers as counting placements one by one):
  // a vertical placement a is free when cells a and a+8 are empty; it is safe when the
  // cells beside a and a+8 are all filled or off the board. Horizontal is the same with rows.
  const C0 = [0, 0], C7 = [0, 0], R0 = [0, 0], R7 = [0, 0];
  for (let s = 0; s < 64; s++) {
    const t = s < 32 ? 0 : 1, bit = s < 32 ? 1 << s : 1 << (s - 32);
    if ((s & 7) === 0) C0[t] |= bit; if ((s & 7) === 7) C7[t] |= bit;
    if (s < 8) R0[t] |= bit; if (s >= 56) R7[t] |= bit;
  }
  const pc = x => { x = x - ((x >>> 1) & 0x55555555); x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
  function evaluate(p) {
    const oL = occLo, oH = occHi, eL = ~oL, eH = ~oH;
    // free placements
    const vL = eL & ((eL >>> 8) | (eH << 24)), vH = eH & (eH >>> 8);
    const hL = eL & ((eL >>> 1) | (eH << 31)) & ~C7[0], hH = eH & (eH >>> 1) & ~C7[1];
    // cells whose left / right neighbour is blocked (filled or off-board)
    const lbL = C0[0] | (oL << 1), lbH = C0[1] | ((oH << 1) | (oL >>> 31));
    const rbL = C7[0] | ((oL >>> 1) | (oH << 31)), rbH = C7[1] | (oH >>> 1);
    const ubL = R0[0] | (oL << 8), ubH = R0[1] | ((oH << 8) | (oL >>> 24));
    const dbL = R7[0] | ((oL >>> 8) | (oH << 24)), dbH = R7[1] | (oH >>> 8);
    // shift the blocked masks by one step so that bit a looks at cell a+8 (vertical) or a+1 (horizontal)
    const vsL = vL & lbL & rbL & ((lbL >>> 8) | (lbH << 24)) & ((rbL >>> 8) | (rbH << 24));
    const vsH = vH & lbH & rbH & (lbH >>> 8) & (rbH >>> 8);
    const hsL = hL & ubL & dbL & ((ubL >>> 1) | (ubH << 31)) & ((dbL >>> 1) | (dbH << 31));
    const hsH = hH & ubH & dbH & (ubH >>> 1) & (dbH >>> 1);
    const cv = pc(vL) + pc(vH), ch = pc(hL) + pc(hH), sv = pc(vsL) + pc(vsH), sh = pc(hsL) + pc(hsH);
    return p === 1 ? 10 * ((sv - sh) + (cv - ch)) : 10 * ((sh - sv) + (ch - cv));
  }
  // orders MV[o..o+n) by KY ascending (insertion sort, n <= 56)
  function orderSlot(o, n) {
    for (let i = 1; i < n; i++) {
      const k = KY[o + i], id = MV[o + i]; let j = i - 1;
      while (j >= 0 && KY[o + j] > k) { KY[o + j + 1] = KY[o + j]; MV[o + j + 1] = MV[o + j]; j--; }
      KY[o + j + 1] = k; MV[o + j + 1] = id;
    }
  }
  // key = opponent replies after the move (fewest first)
  function keysByReplies(p, o, n) {
    for (let i = 0; i < n; i++) { const id = MV[o + i]; flip(id, p); KY[o + i] = count(-p); flip(id, p); }
  }

  let nodes = 0, deadline = 0, aborted = false;
  function negamax(p, depth, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    const n = gen(p, ply);
    if (!n) return -MATE + ply;                  // no place left: side to move loses
    if (depth <= 0) return evaluate(p);
    const o = ply * 56;
    const ti = h1 & TT_MASK; let tm = -1;
    if (tDep[ti] && tK1[ti] === h1 && tK2[ti] === h2) {
      tm = tMove[ti];
      if (tDep[ti] >= depth) {
        const v = tVal[ti], f = tFlag[ti];
        if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v;
      }
    }
    if (tm >= 0) for (let i = 0; i < n; i++) if (MV[o + i] === tm) { MV[o + i] = MV[o]; MV[o] = tm; break; }
    const a0 = alpha; let best = -INF, bestId = -1;
    for (let i = 0; i < n; i++) {
      const id = MV[o + i];
      flip(id, p);
      let v;
      if (i === 0) v = -negamax(-p, depth - 1, -beta, -alpha, ply + 1);
      else {   // principal variation search: a null window first
        v = -negamax(-p, depth - 1, -alpha - 1, -alpha, ply + 1);
        if (v > alpha && v < beta && !aborted) v = -negamax(-p, depth - 1, -beta, -alpha, ply + 1);
      }
      flip(id, p);
      if (aborted) return 0;
      if (v > best) { best = v; bestId = id; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    tK1[ti] = h1; tK2[ti] = h2; tVal[ti] = best; tDep[ti] = depth; tMove[ti] = bestId;
    tFlag[ti] = best >= beta ? 1 : best <= a0 ? 2 : 0;
    return best;
  }
  // exact endgame: true if the side to move can force a win (this game has no draws)
  // Move-count bounds that decide a position without search. For the vertical player (1):
  // U = most moves it could still make (each column's empty runs, floor(len/2), ignoring the opponent);
  // L = moves nobody can take away (runs of empty cells whose left and right neighbours are filled or
  // off the board: the horizontal player can never use them). Horizontal (-1) is the same on rows.
  // Side to move p wins if L(p) > U(-p), loses if L(-p) >= U(p).
  const emptyAt = s => !(s < 32 ? (occLo >>> s) & 1 : (occHi >>> (s - 32)) & 1);
  let bU1 = 0, bL1 = 0, bU2 = 0, bL2 = 0;
  function bounds() {
    bU1 = bL1 = bU2 = bL2 = 0;
    for (let c = 0; c < 8; c++) {   // columns: vertical player
      let run = 0, srun = 0;
      for (let r = 0; r < 8; r++) {
        const s = r * 8 + c;
        if (emptyAt(s)) {
          run++;
          const side = (c === 0 || !emptyAt(s - 1)) && (c === 7 || !emptyAt(s + 1));
          if (side) srun++; else { bL1 += srun >> 1; srun = 0; }
        } else { bU1 += run >> 1; run = 0; bL1 += srun >> 1; srun = 0; }
      }
      bU1 += run >> 1; bL1 += srun >> 1;
    }
    for (let r = 0; r < 8; r++) {   // rows: horizontal player
      let run = 0, srun = 0;
      for (let c = 0; c < 8; c++) {
        const s = r * 8 + c;
        if (emptyAt(s)) {
          run++;
          const side = (r === 0 || !emptyAt(s - 8)) && (r === 7 || !emptyAt(s + 8));
          if (side) srun++; else { bL2 += srun >> 1; srun = 0; }
        } else { bU2 += run >> 1; run = 0; bL2 += srun >> 1; srun = 0; }
      }
      bU2 += run >> 1; bL2 += srun >> 1;
    }
  }
  function solveWL(p, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return false; }
    if (BOUNDS) {
      bounds();
      const Lp = p === 1 ? bL1 : bL2, Up = p === 1 ? bU1 : bU2, Lo = p === 1 ? bL2 : bL1, Uo = p === 1 ? bU2 : bU1;
      if (Lp > Uo) return true;
      if (Lo >= Up) return false;
    }

    const n = gen(p, ply);
    if (!n) return false;
    const ti = h1 & TT_MASK;
    if (wV[ti] && wK1[ti] === h1 && wK2[ti] === h2) return wV[ti] === 1;
    const o = ply * 56;
    if (n > 1) { keysByReplies(p, o, n); orderSlot(o, n); }
    let win = false;
    for (let i = 0; i < n; i++) {
      const id = MV[o + i];
      flip(id, p); const lost = !solveWL(-p, ply + 1); flip(id, p);
      if (aborted) return false;
      if (lost) { win = true; break; }
    }
    wK1[ti] = h1; wK2[ti] = h2; wV[ti] = win ? 1 : 2;
    return win;
  }
  function orderIds(p, ids) {
    const keys = ids.map(id => { flip(id, p); const c = count(-p); flip(id, p); return c; });
    return ids.map((_, i) => i).sort((x, y) => keys[x] - keys[y]).map(i => ids[i]);
  }

  let BOUNDS = false;
  function search(arr, p, opt) {
    load(arr); nodes = 0; aborted = false; BOUNDS = !!opt.bounds; wV.fill(0);
    let empties = 0; for (let s = 0; s < 64; s++) if (!arr[s]) empties++;
    const t0 = Date.now(); deadline = t0 + opt.time;
    const n0 = gen(p, 0);
    if (!n0) return { move: null };
    const root = Array.from(MV.subarray(0, n0));
    const pairOf = id => [PA[id], PB[id]];
    if (n0 === 1) return { move: pairOf(root[0]), depth: 0, forced: true };
    if (opt.exact && empties <= opt.exact) {
      deadline = t0 + opt.exactTime;
      const order = orderIds(p, root);
      let win = -1;
      for (const id of order) {
        flip(id, p); const lost = !solveWL(-p, 1); flip(id, p);
        if (aborted) break;
        if (lost) { win = id; break; }
      }
      if (!aborted) { const pick = win >= 0 ? win : order[0]; return { move: pairOf(pick), exact: true, win: win >= 0, depth: empties, nodes }; }
      aborted = false;   // time is up: fall back to the normal search with the rest of the budget
    }
    deadline = t0 + opt.time;
    if (opt.noise) {   // weak level: shallow look plus random noise
      let best = root[0], bestV = -INF;
      for (const id of root) {
        flip(id, p); const v = -negamax(-p, opt.maxDepth - 1, -INF, INF, 1); flip(id, p);
        const s = v + (Math.random() * 2 - 1) * opt.noise;
        if (s > bestV) { bestV = s; best = id; }
      }
      return { move: pairOf(best), depth: opt.maxDepth, nodes };
    }
    // iterative deepening; a half-finished depth is thrown away
    let best = root[0], bestV = 0, done = 0, order = root;
    const maxD = Math.min(opt.maxDepth, empties);
    for (let d = 1; d <= maxD; d++) {
      let alpha = -INF, cur = -1, curV = -INF;
      for (const id of order) {
        flip(id, p); const v = -negamax(-p, d - 1, -INF, -alpha, 1); flip(id, p);
        if (aborted) break;
        if (v > curV) { curV = v; cur = id; if (v > alpha) alpha = v; }
      }
      if (aborted || cur < 0) break;
      best = cur; bestV = curV; done = d;
      order = [cur, ...order.filter(x => x !== cur)];
      if (Math.abs(bestV) >= MATE - 500) break;   // forced result found
    }
    return { move: pairOf(best), score: bestV, depth: done, nodes };
  }
  return {
    newBoard: () => new Int8Array(64),
    legal(bd, p, x, y) {
      if (x < 0 || y > 63 || x >= y) return false;
      if (p === 1 ? y !== x + 8 : (y !== x + 1 || (x & 7) === 7)) return false;
      return !bd[x] && !bd[y];
    },
    moves(bd, p) {
      const base = p === 1 ? 0 : 56, out = [];
      for (let i = base; i < base + 56; i++) { const x = PA[i], y = PB[i]; if (!bd[x] && !bd[y]) out.push([x, y]); }
      return out;
    },
    count(bd, p) {
      const base = p === 1 ? 0 : 56; let n = 0;
      for (let i = base; i < base + 56; i++) { if (!bd[PA[i]] && !bd[PB[i]]) n++; }
      return n;
    },
    place: (bd, x, y, p) => { bd[x] = p; bd[y] = p; },
    search,
  };
}

const OLD_LEVELS = {
  easy:   { time: 300,  maxDepth: 2, noise: 25 },
  normal: { time: 800,  maxDepth: 8, exact: 14, exactTime: 300 },
  // move-count bounds settle most endgames without search (same verdicts on 60 test positions, 10x faster),
  // so the exact solve starts at 48 empty cells instead of 30
  hard:   { time: 2500, maxDepth: 30, exact: 48, exactTime: 2500, bounds: 1 },
};

// one game; vertical (player 1, first) vs horizontal (-1). Board index = row * 8 + col, 64 cells.
function playGame(g, A, B, scale) {
  const aFirst = g % 2 === 0;
  const sides = { 1: aFirst ? A : B, [-1]: aFirst ? B : A };
  const E = A.eng, b = new Int8Array(64);
  let p = 1, ply = 0, winner = 0, reason = '', illegal = 0;
  for (;;) {
    const list = E.moves(b, p);
    if (!list.length) { winner = -p; reason = 'stuck'; break; }   // no placement left = loss
    const pl = sides[p];
    let mv;
    if (pl.name === 'random') mv = list[Math.floor(Math.random() * list.length)];
    else {
      const opt = { ...pl.levels[pl.level] };
      for (const k of ['time', 'exactTime']) if (opt[k]) opt[k] = Math.max(20, Math.round(opt[k] * scale));
      mv = pl.eng.search(Int8Array.from(b), p, opt).move;
    }
    if (!mv || !E.legal(b, p, mv[0], mv[1])) { illegal++; winner = -p; reason = 'illegal'; break; }
    E.place(b, mv[0], mv[1], p); ply++;
    p = -p;
  }
  const aSide = aFirst ? 1 : -1;
  const a = winner === 0 ? 0.5 : winner === aSide ? 1 : 0;
  return { g, aSide, a, reason, ply, illegal };
}

function makePlayer(name) {
  if (name === 'random') return { name, eng: NEW_ENGINE(), levels: NEW_LEVELS, level: 'random' };
  if (name === 'hard-old') return { name, eng: OLD_ENGINE(), levels: OLD_LEVELS, level: 'hard' };
  return { name, eng: NEW_ENGINE(), levels: NEW_LEVELS, level: name };
}

if (isMainThread) {
  const n = +games, k = Math.min(n, Math.max(1, os.cpus().length - 1));
  const results = []; let next = 0, running = 0;
  await new Promise(done => {
    const spawn = () => {
      if (next >= n) { if (!running) done(); return; }
      const g = next++; running++;
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, la, lb, file } });
      w.on('message', r => results.push(r));
      w.on('exit', () => { running--; spawn(); });
      w.on('error', e => { console.error(e); running--; spawn(); });
    };
    for (let i = 0; i < k; i++) spawn();
  });
  const wins = results.filter(r => r.a === 1).length, draws = results.filter(r => r.a === 0.5).length;
  const losses = results.length - wins - draws;
  const illegal = results.reduce((s, r) => s + r.illegal, 0);
  const avgPly = (results.reduce((s, r) => s + r.ply, 0) / results.length).toFixed(1);
  console.log(`${la} vs ${lb}: ${games} games (scale ${scale}) -> W ${wins} / D ${draws} / L ${losses}  win% ${(100 * wins / results.length).toFixed(1)}  score% ${(100 * (wins + draws / 2) / results.length).toFixed(1)}  avg plies ${avgPly}  illegal ${illegal}`);
} else {
  const { g, scale: sc, la: A, lb: B } = workerData;
  parentPort.postMessage(playGame(g, makePlayer(A), makePlayer(B), sc));
}
