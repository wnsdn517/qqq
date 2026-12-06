// Strength check for the amazons AI, DOM-free, no deps.
//   node tools/amazons-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random] [file=web/amazons.html]
// A/B: random | easy | normal | hard | hard-old (the previous hard engine + level, kept verbatim below).
// timeScale shrinks each level's thinking time (1 = real in-game times). Games alternate who moves first.
// Each game runs in its own worker thread.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [games = '100', scale = '0.2', la = 'hard', lb = 'random', file = 'web/amazons.html'] = process.argv.slice(2);

// ---- NEW engine + levels, extracted from the page (same block the page runs in its worker) ----
const html = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const e0 = html.indexOf('function ENGINE() {'), e1 = html.indexOf('// ---------- app ----------');
if (e0 < 0 || e1 < 0) throw new Error('engine block not found in ' + file);
const NEW_ENGINE = () => new Function(`${html.slice(e0, e1)}\nreturn ENGINE();`)();
const l0 = html.indexOf('const LEVELS = '), l1 = html.indexOf('const LEVEL_NAME');
const NEW_LEVELS = new Function(`${html.slice(l0, l1)}\nreturn LEVELS;`)();

function OLD_ENGINE() {
  const DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  // RAY[s][k]: squares from s in direction k up to the board edge (s excluded)
  const RAY = [];
  for (let s = 0; s < 100; s++) RAY.push(DIRS.map(([df, dr]) => {
    const out = []; let f = s % 10 + df, r = Math.floor(s / 10) + dr;
    while (f >= 0 && f < 10 && r >= 0 && r < 10) { out.push(r * 10 + f); f += df; r += dr; }
    return out;
  }));
  const UNSEEN = 127;
  const DW = [new Int8Array(100), new Int8Array(100)], Q = new Int8Array(100);
  const TOPN = 30;
  let nodes = 0, deadline = 0, aborted = false;

  function newBoard() {
    const b = new Int8Array(100);
    for (const s of [30, 3, 6, 39]) b[s] = 1;      // white: a4 d1 g1 j4
    for (const s of [60, 93, 96, 69]) b[s] = -1;   // black: a7 d10 g10 j7
    return b;
  }
  // squares reachable by one queen move from s (s is never on its own rays)
  function reach(b, s) {
    const out = [];
    for (const ray of RAY[s]) for (const x of ray) { if (b[x] !== 0) break; out.push(x); }
    return out;
  }
  // move code: from*10000 + to*100 + arrow (always > 0)
  function gen(b, p) {
    const out = [];
    for (let s = 0; s < 100; s++) {
      if (b[s] !== p) continue;
      b[s] = 0;
      for (const d of reach(b, s)) for (const a of reach(b, d)) out.push(s * 10000 + d * 100 + a);
      b[s] = p;
    }
    return out;
  }
  // number of queen destinations for side p (every destination has at least one arrow square)
  function mob(b, p) { let n = 0; for (let s = 0; s < 100; s++) if (b[s] === p) n += reach(b, s).length; return n; }
  function hasMove(b, p) { for (let s = 0; s < 100; s++) if (b[s] === p && reach(b, s).length) return true; return false; }
  function isLegal(b, p, m) {
    const s = Math.floor(m / 10000), d = Math.floor(m / 100) % 100, a = m % 100;
    if (!(s >= 0 && s < 100) || b[s] !== p || b[d] !== 0) return false;
    b[s] = 0;
    const ok = b[a] === 0 && reach(b, s).includes(d) && reach(b, d).includes(a);
    b[s] = p;
    return ok;
  }
  function applyM(b, m, p) {
    const s = Math.floor(m / 10000), d = Math.floor(m / 100) % 100, a = m % 100;
    b[s] = 0; b[d] = p; b[a] = 2;
  }
  function undoM(b, m, p) {
    const s = Math.floor(m / 10000), d = Math.floor(m / 100) % 100, a = m % 100;
    b[a] = 0; b[d] = 0; b[s] = p;
  }

  // multi-source BFS in queen moves over empty squares (other side's amazons and arrows block)
  function bfs(b, p, dw) {
    dw.fill(UNSEEN);
    let h = 0, t = 0;
    for (let s = 0; s < 100; s++) if (b[s] === p) { dw[s] = 0; Q[t++] = s; }
    while (h < t) {
      const s = Q[h++], nd = dw[s] + 1;
      for (const ray of RAY[s]) for (const x of ray) {
        if (b[x] !== 0) break;
        if (dw[x] === UNSEEN) { dw[x] = nd; Q[t++] = x; }
      }
    }
  }
  // static evaluation from side p's point of view
  function evaluate(b, p) {
    const m1 = mob(b, p);
    if (!m1) return -1e6;
    const m2 = mob(b, -p);
    const A = DW[0], B = DW[1];
    bfs(b, p, A); bfs(b, -p, B);
    let terr = 0, empty = 0;
    for (let s = 0; s < 100; s++) {
      if (b[s] !== 0) continue;
      empty++;
      const a = A[s], o = B[s];
      if (a < o) terr += 1;
      else if (o < a) terr -= 1;
      else if (a !== UNSEEN) terr += 0.2;     // tie: side to move gets the square
    }
    return terr + (empty > 60 ? 0.1 * (m1 - m2) : 0);
  }
  function scoreAfter(b, m, p) { applyM(b, m, p); const v = -evaluate(b, -p); undoM(b, m, p); return v; }
  function timeUp() { if ((++nodes & 63) === 0 && Date.now() > deadline) aborted = true; return aborted; }

  // ---------- strong search (normal / hard) ----------
  // Flat ray / king-step tables so the inner loops never allocate.
  const RS = new Int16Array(800), RL = new Int8Array(800), RFL = [];
  for (let s = 0; s < 100; s++) for (let k = 0; k < 8; k++) { RS[s * 8 + k] = RFL.length; RL[s * 8 + k] = RAY[s][k].length; for (const x of RAY[s][k]) RFL.push(x); }
  const RF = Int8Array.from(RFL);
  const KS = new Int16Array(101), KFL = [];
  for (let s = 0; s < 100; s++) { KS[s] = KFL.length; for (let k = 0; k < 8; k++) if (RAY[s][k].length) KFL.push(RAY[s][k][0]); }
  KS[100] = KFL.length;
  const KF = Int8Array.from(KFL);
  const QA = new Int8Array(100), QB = new Int8Array(100), KA = new Int8Array(100), KB = new Int8Array(100);
  const P2 = new Float64Array(128); for (let d = 0; d < 128; d++) P2[d] = d >= UNSEEN ? 0 : Math.pow(2, -d);
  const MT = new Float64Array(100); for (let m = 0; m < 100; m++) MT[m] = -8 / (m + 1);
  const WIN = 1e6, HALF = 5e5, MAXPLY = 24, BUF = 2048;
  const MV = [], SC = [], QM = new Int32Array(1024), QS = new Float64Array(1024), IX = new Int32Array(BUF), TMPM = new Int32Array(BUF), TMPS = new Float64Array(BUF);
  for (let i = 0; i < MAXPLY; i++) { MV.push(new Int32Array(BUF)); SC.push(new Float64Array(BUF)); }
  let W = null, evals = 0;
  const WDEF = { tie: 0.2, c1: 0.4, c2: 0.4, t2: 0.3, m0: 0.3, m1: 0.7, ph: 40, qn: 10, wn: 12, rn: 30 };

  function bfsQ(b, side, D) {
    D.fill(UNSEEN); let h = 0, t = 0;
    for (let s = 0; s < 100; s++) if (b[s] === side) { D[s] = 0; Q[t++] = s; }
    while (h < t) {
      const s = Q[h++], nd = D[s] + 1, base = s * 8;
      for (let k = 0; k < 8; k++) {
        const st = RS[base + k], e = st + RL[base + k];
        for (let i = st; i < e; i++) { const x = RF[i]; if (b[x] !== 0) break; if (D[x] > nd) { D[x] = nd; Q[t++] = x; } }
      }
    }
  }
  function bfsK(b, side, D) {
    D.fill(UNSEEN); let h = 0, t = 0;
    for (let s = 0; s < 100; s++) if (b[s] === side) { D[s] = 0; Q[t++] = s; }
    while (h < t) {
      const s = Q[h++], nd = D[s] + 1, e = KS[s + 1];
      for (let i = KS[s]; i < e; i++) { const x = KF[i]; if (b[x] === 0 && D[x] > nd) { D[x] = nd; Q[t++] = x; } }
    }
  }
  // Evaluation from the view of p (p to move): queen- and king-distance territory and closeness
  // (Lieberum-style t1/t2/c1/c2 blended by the game phase w) plus a per-amazon mobility penalty.
  function eval2(b, p) {
    if ((++evals & 31) === 0 && Date.now() > deadline) aborted = true;
    let mobs = 0, anyP = false;
    for (let s = 0; s < 100; s++) {
      const v = b[s]; if (v !== 1 && v !== -1) continue;
      let m = 0; const base = s * 8;
      for (let k = 0; k < 8; k++) {
        const st = RS[base + k], e = st + RL[base + k];
        for (let i = st; i < e; i++) { if (b[RF[i]] !== 0) break; m++; }
      }
      if (v === p) { if (m) anyP = true; mobs += MT[m]; } else mobs -= MT[m];
    }
    if (!anyP) return -WIN;
    bfsQ(b, p, QA); bfsQ(b, -p, QB); bfsK(b, p, KA); bfsK(b, -p, KB);
    let t1 = 0, t2 = 0, c1 = 0, c2 = 0, w = 0;
    const tie = W.tie;
    for (let s = 0; s < 100; s++) {
      if (b[s] !== 0) continue;
      const a = QA[s], o = QB[s];
      if (a === UNSEEN && o === UNSEEN) continue;
      if (a < o) t1 += 1; else if (o < a) t1 -= 1; else t1 += tie;
      if (a !== UNSEEN && o !== UNSEEN) w += P2[a > o ? a - o : o - a];
      c1 += P2[a] - P2[o];
      const ka = KA[s], ko = KB[s];
      if (ka < ko) t2 += 1; else if (ko < ka) t2 -= 1; else t2 += tie;
      const d = (ko - ka) / 6; c2 += d > 1 ? 1 : d < -1 ? -1 : d;
    }
    const ph = w >= W.ph ? 1 : w / W.ph;
    return t1 + ph * (W.c1 * 2 * c1 + W.c2 * c2 + W.t2 * t2) + (W.m0 + ph * W.m1) * mobs;
  }
  // sort the first n entries of (M, S) by score, best first
  function sortMS(M, S, n) {
    for (let i = 0; i < n; i++) IX[i] = i;
    const ix = IX.subarray(0, n).sort((x, y) => S[y] - S[x]);
    for (let i = 0; i < n; i++) { TMPM[i] = M[ix[i]]; TMPS[i] = S[ix[i]]; }
    for (let i = 0; i < n; i++) { M[i] = TMPM[i]; S[i] = TMPS[i]; }
  }
  // Selective move list for p at this ply: rank every queen step by the evaluation without the arrow,
  // keep the best W.qn steps, then score every arrow of those. Fills MV[ply]/SC[ply] (scores from p's view),
  // sorted best first; returns the count. Stops early once a score reaches beta (fail-soft).
  function selGen(b, p, ply, beta, hint) {
    let nq = 0;
    for (let s = 0; s < 100; s++) {
      if (b[s] !== p) continue;
      b[s] = 0;
      const base = s * 8;
      for (let k = 0; k < 8; k++) {
        const st = RS[base + k], e = st + RL[base + k];
        for (let i = st; i < e; i++) {
          const d = RF[i]; if (b[d] !== 0) break;
          b[d] = p; QS[nq] = -eval2(b, -p); b[d] = 0; QM[nq++] = s * 100 + d;
        }
      }
      b[s] = p;
      if (aborted) return 0;
    }
    if (!nq) return 0;
    if (hint > 0) { const hq = Math.floor(hint / 100); for (let i = 0; i < nq; i++) if (QM[i] === hq) QS[i] += 1e4; }
    sortMS(QM, QS, nq);
    const M = MV[ply], S = SC[ply], lim = Math.min(nq, W.qn);
    let n = 0;
    for (let j = 0; j < lim; j++) {
      const s = Math.floor(QM[j] / 100), d = QM[j] % 100;
      b[s] = 0; b[d] = p;
      const base = d * 8;
      let cut = false;
      for (let k = 0; k < 8 && !cut; k++) {
        const st = RS[base + k], e = st + RL[base + k];
        for (let i = st; i < e; i++) {
          const a = RF[i]; if (b[a] !== 0) break;
          b[a] = 2; const v = -eval2(b, -p); b[a] = 0;
          M[n] = s * 10000 + d * 100 + a; S[n++] = v;
          if (v >= beta) { cut = true; break; }
        }
      }
      b[d] = 0; b[s] = p;
      if (aborted) return 0;
      if (cut) break;
    }
    sortMS(M, S, n);
    return n;
  }
  // killer per ply: best reply found at this ply (used as an ordering hint for its queen step)
  const KILL = new Int32Array(MAXPLY);
  function nm(b, p, depth, alpha, beta, ply) {
    if (depth <= 0) return eval2(b, p);
    if (depth === 1 || ply >= MAXPLY - 1) {
      const n = selGen(b, p, ply, beta, KILL[ply]);
      if (aborted) return 0;
      return n ? SC[ply][0] : -WIN;
    }
    const n = selGen(b, p, ply, Infinity, KILL[ply]);
    if (aborted) return 0;
    if (!n) return -WIN;
    const M = MV[ply], S = SC[ply];
    if (S[0] >= HALF) return S[0];
    const lim = Math.min(n, W.wn);
    let best = -Infinity;
    for (let i = 0; i < lim; i++) {
      const m = M[i];
      applyM(b, m, p);
      let v;
      if (i === 0) v = -nm(b, -p, depth - 1, -beta, -alpha, ply + 1);
      else {
        v = -nm(b, -p, depth - 1, -alpha - 1e-6, -alpha, ply + 1);
        if (!aborted && v > alpha && v < beta) v = -nm(b, -p, depth - 1, -beta, -v, ply + 1);
      }
      undoM(b, m, p);
      if (aborted) return 0;
      if (v > HALF) v--; else if (v < -HALF) v++;
      if (v > best) { best = v; if (v > alpha) { alpha = v; KILL[ply] = m; if (alpha >= beta) break; } }
    }
    return best;
  }
  function searchStrong(b, p, opt, ms) {
    W = Object.assign({}, WDEF, opt.ev || {});
    evals = 0; KILL.fill(0);
    const n0 = ms.length, sc = new Float64Array(n0);
    for (let i = 0; i < n0; i++) { applyM(b, ms[i], p); sc[i] = -eval2(b, -p); undoM(b, ms[i], p); }
    let order = Array.from(ms.keys()).sort((x, y) => sc[y] - sc[x]).map(i => ms[i]);
    let best = order[0], bestV = Math.max(...sc), done = 1;
    if (bestV >= HALF) return { move: best, score: bestV, depth: 1, nodes: evals };
    aborted = false;
    const maxD = opt.maxDepth || MAXPLY - 2;
    for (let d = 2; d <= maxD; d++) {
      let cur = -1, curV = -Infinity, alpha = -Infinity;
      const lim = Math.min(order.length, W.rn);
      for (let i = 0; i < lim; i++) {
        const m = order[i];
        applyM(b, m, p);
        let v;
        if (i === 0) v = -nm(b, -p, d - 1, -Infinity, Infinity, 1);
        else {
          v = -nm(b, -p, d - 1, -alpha - 1e-6, -alpha, 1);
          if (!aborted && v > alpha) v = -nm(b, -p, d - 1, -Infinity, -v, 1);
        }
        undoM(b, m, p);
        if (aborted) break;
        if (v > HALF) v--; else if (v < -HALF) v++;
        if (v > curV) { curV = v; cur = m; if (v > alpha) alpha = v; }
      }
      if (cur !== -1 && (!aborted || cur !== order[0])) { best = cur; bestV = curV; }
      if (aborted) break;
      done = d;
      order = [cur, ...order.filter(x => x !== cur)];
      if (Math.abs(bestV) >= HALF) break;
      if (Date.now() > deadline) break;
    }
    return { move: best, score: bestV, depth: done, nodes: evals };
  }

  function orderTop(b, p, ms) {
    const sc = new Array(ms.length);
    for (let i = 0; i < ms.length; i++) { if (timeUp()) return null; sc[i] = scoreAfter(b, ms[i], p); }
    const idx = ms.map((_, i) => i).sort((x, y) => sc[y] - sc[x]);
    return idx.slice(0, TOPN).map(i => ms[i]);
  }
  // fail-soft negamax; a node at depth 1 scans every move (the top-N cut cannot change its result)
  function negamax(b, p, depth, alpha, beta) {
    if (timeUp()) return 0;
    if (depth <= 0) return evaluate(b, p);
    const ms = gen(b, p);
    if (!ms.length) return -1e6;
    let best = -1e9;
    if (depth === 1) {
      for (const m of ms) {
        if (timeUp()) return 0;
        applyM(b, m, p); const v = -evaluate(b, -p); undoM(b, m, p);
        if (v > best) { best = v; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
      }
      return best;
    }
    const cand = orderTop(b, p, ms);
    if (!cand) return 0;
    for (const m of cand) {
      applyM(b, m, p); const v = -negamax(b, -p, depth - 1, -beta, -alpha); undoM(b, m, p);
      if (aborted) return 0;
      if (v > best) { best = v; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    return best;
  }

  function search(arr, p, opt) {
    const b = Int8Array.from(arr);
    const t0 = Date.now(); deadline = t0 + opt.time; nodes = 0; aborted = false;
    const ms = gen(b, p);
    if (!ms.length) return { move: -1 };
    if (ms.length === 1) return { move: ms[0], depth: 0 };
    if (!opt.noise && opt.maxDepth !== 1) return searchStrong(b, p, opt, ms);
    const sc = ms.map(m => scoreAfter(b, m, p));
    const idx = ms.map((_, i) => i).sort((x, y) => sc[y] - sc[x]);
    if (opt.noise) {   // weak: one-ply evaluation plus noise
      let bi = idx[0], bv = -1e9;
      for (let i = 0; i < ms.length; i++) { const v = sc[i] + (Math.random() * 2 - 1) * opt.noise; if (v > bv) { bv = v; bi = i; } }
      return { move: ms[bi], score: sc[bi], depth: 1 };
    }
    if (!opt.maxDepth || opt.maxDepth < 2) return { move: ms[idx[0]], score: sc[idx[0]], depth: 1 };
    // iterative deepening, root and inner nodes limited to the top TOPN moves
    let order = idx.map(i => ms[i]);
    let best = order[0], bestV = sc[idx[0]], done = 1;
    for (let d = 2; d <= opt.maxDepth; d++) {
      let cur = -1, curV = -1e9, alpha = -1e9;
      for (const m of order.slice(0, TOPN)) {
        applyM(b, m, p); const v = -negamax(b, -p, d - 1, -1e9, -alpha); undoM(b, m, p);
        if (aborted) break;
        if (v > curV) { curV = v; cur = m; if (v > alpha) alpha = v; }
      }
      if (aborted) break;
      best = cur; bestV = curV; done = d;
      order = [cur, ...order.filter(x => x !== cur)];
      if (Math.abs(bestV) >= 9e5) break;
    }
    return { move: best, score: bestV, depth: done, nodes };
  }
  return { newBoard, gen, reach, mob, hasMove, isLegal, apply: applyM, search };
}

const OLD_LEVELS = {
  easy:   { time: 300,  noise: 3 },
  normal: { time: 1100, ev: { rn: 20, wn: 10, qn: 8 } },
  hard:   { time: 3800 },
};

// one game; white (1) moves first. Board index = row * 10 + col (100 squares). A turn = move + arrow (one code).
function playGame(g, A, B, scale) {
  const aWhite = g % 2 === 0;
  const sides = { 1: aWhite ? A : B, [-1]: aWhite ? B : A };
  const E = A.eng, b = E.newBoard();
  let p = 1, ply = 0, winner = 0, reason = '', illegal = 0;
  for (;;) {
    const list = E.gen(b, p);
    if (!list.length) { winner = -p; reason = 'stuck'; break; }   // no legal move = loss
    const pl = sides[p];
    let mv;
    if (pl.name === 'random') mv = list[Math.floor(Math.random() * list.length)];
    else {
      const opt = { ...pl.levels[pl.level] };
      if (opt.time) opt.time = Math.max(20, Math.round(opt.time * scale));
      mv = pl.eng.search(Int8Array.from(b), p, opt).move;
    }
    if (!E.isLegal(b, p, mv)) { illegal++; winner = -p; reason = 'illegal'; break; }
    E.apply(b, mv, p); ply++;
    p = -p;
  }
  const aSide = aWhite ? 1 : -1;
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
