// Strength check for the four-in-a-row (fourrow) AI, DOM-free, no deps.
//   node tools/fourrow-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random] [file=web/fourrow.html]
// A/B: random | easy | normal | hard | hard-old (the previous hard engine + level, kept verbatim below).
// timeScale shrinks each level's thinking time (1 = real in-game times). Games alternate who moves first.
// Each game runs in its own worker thread.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [games = '100', scale = '0.2', la = 'hard', lb = 'random', file = 'web/fourrow.html'] = process.argv.slice(2);

// ---- NEW engine + levels, extracted from the page (same block the page runs in its worker) ----
const html = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const e0 = html.indexOf('function ENGINE() {'), e1 = html.indexOf('// ---------- app ----------');
if (e0 < 0 || e1 < 0) throw new Error('engine block not found in ' + file);
const NEW_ENGINE = () => new Function(`${html.slice(e0, e1)}\nreturn ENGINE();`)();
const l0 = html.indexOf('const LEVELS = '), l1 = html.indexOf('const LEVEL_NAME');
const NEW_LEVELS = new Function(`${html.slice(l0, l1)}\nreturn LEVELS;`)();

// ---- OLD engine + levels: the previous page engine, copied verbatim (function renamed) ----
function OLD_ENGINE() {
  const WIN = 1000000, INF = 2000000000, CELLS = 42;
  const ORDER = [3, 2, 4, 1, 5, 0, 6];     // centre columns first
  const VAL = [0, 2, 16, 120];              // weight of a window (4 cells in a line) holding 1, 2 or 3 stones of one side and no enemy stone
  const id = (c, r) => c * 7 + r;
  const WL = [], WH = [];                   // the 69 windows as masks
  function addWin(cells) { let lo = 0, hi = 0; for (const i of cells) { if (i < 32) lo |= 1 << i; else hi |= 1 << (i - 32); } WL.push(lo); WH.push(hi); }
  for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) addWin([0, 1, 2, 3].map(k => id(c + k, r)));       // horizontal
  for (let c = 0; c < 7; c++) for (let r = 0; r < 3; r++) addWin([0, 1, 2, 3].map(k => id(c, r + k)));       // vertical
  for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) addWin([0, 1, 2, 3].map(k => id(c + k, r + k)));   // rising diagonal
  for (let c = 0; c < 4; c++) for (let r = 3; r < 6; r++) addWin([0, 1, 2, 3].map(k => id(c + k, r - k)));   // falling diagonal
  let C3L = 0, C3H = 0; for (let r = 0; r < 6; r++) { const i = id(3, r); if (i < 32) C3L |= 1 << i; else C3H |= 1 << (i - 32); }

  function pc(x) { x = x - ((x >>> 1) & 0x55555555); x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
  // side k: 0 = first player (1), 1 = second player (-1)
  const lo = [0, 0], hi = [0, 0], h = new Int8Array(7);   // h: stones in each column
  let stones = 0;
  const kOf = p => (p === 1 ? 0 : 1);
  function place(c, p) { const i = c * 7 + h[c]++, k = kOf(p); if (i < 32) lo[k] |= 1 << i; else hi[k] |= 1 << (i - 32); stones++; }
  function unplace(c, p) { const i = c * 7 + --h[c], k = kOf(p); if (i < 32) lo[k] &= ~(1 << i); else hi[k] &= ~(1 << (i - 32)); stones--; }
  // four in a row through the mask (L, H) in step d: x & x>>d keeps cells with a neighbour, twice gives four
  function line(L, H, d) {
    const sl = (L >>> d) | (H << (32 - d)), sh = H >>> d;
    const ml = L & sl, mh = H & sh;
    const e = 2 * d;
    const tl = (ml >>> e) | (mh << (32 - e)), th = mh >>> e;
    return ((ml & tl) | (mh & th)) !== 0;
  }
  const won = (L, H) => line(L, H, 1) || line(L, H, 7) || line(L, H, 6) || line(L, H, 8);
  const winsAt = (c, p) => {
    const i = c * 7 + h[c], k = kOf(p);
    return won(lo[k] | (i < 32 ? 1 << i : 0), hi[k] | (i >= 32 ? 1 << (i - 32) : 0));
  };
  // score from p's point of view: open windows of each side, plus a bonus for the centre column
  function evaluate(p) {
    const k = kOf(p), o = 1 - k;
    const pl = lo[k], ph = hi[k], ol = lo[o], oh = hi[o];
    let s = 0;
    for (let w = 0; w < WL.length; w++) {
      const cm = pc(pl & WL[w]) + pc(ph & WH[w]), co = pc(ol & WL[w]) + pc(oh & WH[w]);
      if (co === 0) s += VAL[cm]; else if (cm === 0) s -= VAL[co];
    }
    s += 6 * (pc(pl & C3L) + pc(ph & C3H) - pc(ol & C3L) - pc(oh & C3H));
    return s;
  }
  // transposition table keyed by the exact position (both masks), so a collision cannot change a result
  const TT_BITS = 20, TT_MASK = (1 << TT_BITS) - 1;
  const tA0 = new Int32Array(1 << TT_BITS), tA1 = new Int32Array(1 << TT_BITS), tB0 = new Int32Array(1 << TT_BITS), tB1 = new Int32Array(1 << TT_BITS),
        tVal = new Int32Array(1 << TT_BITS), tDep = new Int8Array(1 << TT_BITS), tFlag = new Uint8Array(1 << TT_BITS),
        tMove = new Int8Array(1 << TT_BITS), tUsed = new Uint8Array(1 << TT_BITS);
  function slotOf() {
    let x = Math.imul(lo[0], 0x9e3779b1) ^ Math.imul(hi[0] + 0x632be5ab, 0x85ebca77) ^ Math.imul(lo[1] + 0x1b873593, 0xc2b2ae35) ^ Math.imul(hi[1] ^ 0x27d4eb2f, 0x165667b1);
    x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 13;
    return x & TT_MASK;
  }
  let nodes = 0, deadline = 0, aborted = false;

  function negamax(p, depth, alpha, beta, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    for (const c of ORDER) if (h[c] < 6 && winsAt(c, p)) return WIN - ply;          // win now
    let threat = -1, nThreat = 0;
    for (const c of ORDER) if (h[c] < 6 && winsAt(c, -p)) { nThreat++; threat = c; }   // the opponent wins next move here
    if (nThreat >= 2) return -(WIN - ply - 1);       // two open threats cannot both be blocked
    if (stones === CELLS) return 0;                  // full board: draw
    if (depth <= 0) return evaluate(p);
    const s = slotOf(), A0 = lo[0], A1 = hi[0], B0 = lo[1], B1 = hi[1];
    let tm = -1;
    if (tUsed[s] && tA0[s] === A0 && tA1[s] === A1 && tB0[s] === B0 && tB1[s] === B1) {
      tm = tMove[s];
      if (tDep[s] >= depth) {
        const v = tVal[s], f = tFlag[s];
        if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v;
      }
    }
    const a0 = alpha;
    let list = nThreat === 1 ? [threat] : ORDER.filter(c => h[c] < 6);   // a single threat must be blocked
    if (tm >= 0 && list.includes(tm)) list = [tm, ...list.filter(c => c !== tm)];
    let best = -INF, bestC = list[0];
    for (const c of list) {
      place(c, p);
      const v = -negamax(-p, depth - 1, -beta, -alpha, ply + 1);
      unplace(c, p);
      if (aborted) return 0;
      if (v > best) { best = v; bestC = c; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    tUsed[s] = 1; tA0[s] = A0; tA1[s] = A1; tB0[s] = B0; tB1[s] = B1; tVal[s] = best; tDep[s] = depth; tMove[s] = bestC;
    tFlag[s] = best >= beta ? 1 : best <= a0 ? 2 : 0;
    return best;
  }
  // puts the UI board (index c*6 + r) into the masks
  function load(arr) {
    lo[0] = lo[1] = hi[0] = hi[1] = 0; h.fill(0); stones = 0;
    for (let c = 0; c < 7; c++) for (let r = 0; r < 6; r++) {
      const v = arr[c * 6 + r]; if (!v) break;
      const i = c * 7 + r, k = kOf(v);
      if (i < 32) lo[k] |= 1 << i; else hi[k] |= 1 << (i - 32);
      h[c] = r + 1; stones++;
    }
  }
  // opt: { time, maxDepth, noise?, exact?, exactTime? }  exact = max empty cells for a full win/draw/loss solve
  function search(arr, p, opt) {
    load(arr); nodes = 0; aborted = false;
    const legal = ORDER.filter(c => h[c] < 6);
    if (!legal.length) return { move: null };
    for (const c of legal) if (winsAt(c, p)) return { move: [c], score: WIN, depth: 1, win: true, exact: true };
    if (legal.length === 1) return { move: [legal[0]], depth: 0, forced: true };
    const empties = CELLS - stones;
    const t0 = Date.now();
    if (opt.exact && empties <= opt.exact) {
      deadline = t0 + opt.exactTime;
      let best = legal[0], bestV = -INF, alpha = -INF;
      for (const c of legal) {
        place(c, p); const v = -negamax(-p, 99, -INF, -alpha, 1); unplace(c, p);
        if (aborted) break;
        if (v > bestV) { bestV = v; best = c; if (v > alpha) alpha = v; }
      }
      if (!aborted) return { move: [best], score: bestV, exact: true, win: bestV > 0, nodes };
      aborted = false;
    }
    deadline = Date.now() + opt.time;
    if (opt.noise) {   // weak level: shallow look plus random noise
      let best = legal[0], bestS = -INF, bestV = 0;
      for (const c of legal) {
        place(c, p); const v = -negamax(-p, opt.maxDepth - 1, -INF, INF, 1); unplace(c, p);
        const s = v + (Math.random() * 2 - 1) * opt.noise;
        if (s > bestS) { bestS = s; best = c; bestV = v; }
      }
      return { move: [best], score: bestV, depth: opt.maxDepth, nodes };
    }
    let ms = legal, best = legal[0], bestV = 0, done = 0;
    const maxD = Math.min(opt.maxDepth, empties);
    for (let d = 1; d <= maxD; d++) {
      let alpha = -INF, cur = -1, curV = -INF;
      for (const c of ms) {
        place(c, p); const v = -negamax(-p, d - 1, -INF, -alpha, 1); unplace(c, p);
        if (aborted) break;
        if (v > curV) { curV = v; cur = c; }
        if (v > alpha) alpha = v;
      }
      if (aborted || cur < 0) break;   // a half-finished depth is thrown away
      best = cur; bestV = curV; done = d;
      ms = [cur, ...ms.filter(x => x !== cur)];
      if (Math.abs(bestV) >= WIN - 1000) break;
    }
    return { move: [best], score: bestV, depth: done, nodes };
  }
  return { CELLS, search, ORDER };
}

const OLD_LEVELS = {
  easy:   { time: 300,  maxDepth: 3, noise: 60 },
  normal: { time: 700,  maxDepth: 12, exact: 14, exactTime: 300 },
  hard:   { time: 1500, maxDepth: 42, exact: 24, exactTime: 900 },
};

// one game; yellow (1) moves first. Board index = col * 6 + row, as the page UI uses
function playGame(g, A, B, scale) {
  const aFirst = g % 2 === 0;
  const sides = { 1: aFirst ? A : B, [-1]: aFirst ? B : A };
  const R = 6, C = 7, b = new Int8Array(C * R);
  const fourAt = (c, r, q) => {
    for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      let n = 1;
      for (const s of [1, -1]) {
        let x = c + dc * s, y = r + dr * s;
        while (x >= 0 && x < C && y >= 0 && y < R && b[x * R + y] === q) { n++; x += dc * s; y += dr * s; }
      }
      if (n >= 4) return true;
    }
    return false;
  };
  let p = 1, ply = 0, winner = 0, reason = '', illegal = 0;
  for (;;) {
    const cols = []; for (let c = 0; c < C; c++) if (!b[c * R + R - 1]) cols.push(c);
    if (!cols.length) { reason = 'full'; break; }
    const pl = sides[p];
    let col;
    if (pl.name === 'random') col = cols[Math.floor(Math.random() * cols.length)];
    else {
      const opt = { ...pl.levels[pl.level] };
      for (const k of ['time', 'exactTime']) if (opt[k]) opt[k] = Math.max(20, Math.round(opt[k] * scale));
      const r = pl.eng.search(Int8Array.from(b), p, opt);
      col = r.move ? r.move[0] : -1;
    }
    if (!cols.includes(col)) { illegal++; winner = -p; reason = 'illegal'; break; }
    let r = 0; while (b[col * R + r]) r++;
    b[col * R + r] = p; ply++;
    if (fourAt(col, r, p)) { winner = p; reason = 'four'; break; }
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
