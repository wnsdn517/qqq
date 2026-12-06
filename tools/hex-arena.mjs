// Strength check for the hex AI, DOM-free, no deps.
//   node tools/hex-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random] [file=web/hex.html]
// A/B: random | easy | normal | hard | hard-old (the previous hard engine + level, kept verbatim below).
// timeScale shrinks each level's thinking time (1 = real in-game times). Games alternate who moves first.
// Each game runs in its own worker thread.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [games = '100', scale = '0.2', la = 'hard', lb = 'random', file = 'web/hex.html'] = process.argv.slice(2);

// ---- NEW engine + levels, extracted from the page (same block the page runs in its worker) ----
const html = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const e0 = html.indexOf('function ENGINE() {'), e1 = html.indexOf('// ---------- app ----------');
if (e0 < 0 || e1 < 0) throw new Error('engine block not found in ' + file);
const NEW_ENGINE = () => new Function(`${html.slice(e0, e1)}\nreturn ENGINE();`)();
const l0 = html.indexOf('const LEVELS = '), l1 = html.indexOf('const LEVEL_NAME');
const NEW_LEVELS = new Function(`${html.slice(l0, l1)}\nreturn LEVELS;`)();

function OLD_ENGINE() {
  const N = 11, NN = 121, K = 1000, EXPL = 0.5;
  const DIRS = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0]];
  const NB = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const L = [];
    for (const [dr, dc] of DIRS) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nr < N && nc >= 0 && nc < N) L.push(nr * N + nc); }
    NB.push(Int16Array.from(L));
  }
  const TOP = [], LEFT = [];
  for (let i = 0; i < N; i++) { TOP.push(i); LEFT.push(i * N); }
  const Q = new Int16Array(NN), PAR = new Int16Array(NN), SEEN = new Uint8Array(NN), DD = new Int16Array(NN);
  const DQ = new Int16Array(2048); let DH = 0, DS = 0;
  const AMW = new Float32Array(2 * NN), AMN = new Float32Array(2 * NN);
  const PB = new Int8Array(NN), SB = new Int8Array(NN), EL = new Int16Array(NN);
  const PATH = new Array(NN + 2);

  // red (1) joins the top row to the bottom row; blue (-1) joins the left column to the right column
  function link(b, p) {
    SEEN.fill(0);
    const src = p === 1 ? TOP : LEFT;
    let h = 0, t = 0;
    for (let i = 0; i < N; i++) { const s = src[i]; if (b[s] === p) { SEEN[s] = 1; PAR[s] = -1; Q[t++] = s; } }
    while (h < t) {
      const u = Q[h++];
      if (p === 1 ? u >= 110 : u % N === N - 1) return u;
      const nb = NB[u];
      for (let i = 0; i < nb.length; i++) { const v = nb[i]; if (!SEEN[v] && b[v] === p) { SEEN[v] = 1; PAR[v] = u; Q[t++] = v; } }
    }
    return -1;
  }
  function chainOf(b, p) {
    const e = link(b, p); if (e < 0) return null;
    const out = []; for (let u = e; u >= 0; u = PAR[u]) out.push(u);
    return out;
  }
  function pushBack(v) { DQ[(DH + DS) & 2047] = v; DS++; }
  function pushFront(v) { DH = (DH - 1) & 2047; DQ[DH] = v; DS++; }
  // remaining distance: own cells cost 0, empty 1, opponent blocked (0-1 BFS)
  function dist(b, p) {
    DD.fill(99); DH = 0; DS = 0;
    const src = p === 1 ? TOP : LEFT;
    for (let i = 0; i < N; i++) {
      const s = src[i]; if (b[s] === -p) continue;
      const w = b[s] === p ? 0 : 1;
      if (w < DD[s]) { DD[s] = w; if (w === 0) pushFront(s); else pushBack(s); }
    }
    while (DS > 0) {
      const u = DQ[DH]; DH = (DH + 1) & 2047; DS--;
      const du = DD[u], nb = NB[u];
      for (let i = 0; i < nb.length; i++) {
        const v = nb[i]; if (b[v] === -p) continue;
        const w = b[v] === p ? 0 : 1;
        if (du + w < DD[v]) { DD[v] = du + w; if (w === 0) pushFront(v); else pushBack(v); }
      }
    }
    let best = 99;
    for (let i = 0; i < N; i++) { const t = p === 1 ? 110 + i : i * N + N - 1; if (DD[t] < best) best = DD[t]; }
    return best;
  }
  // hex distance from the centre cell (5,5)
  function cdist(s) { const a = ((s / N) | 0) - 5, b = (s % N) - 5; return (Math.abs(a) + Math.abs(b) + Math.abs(a + b)) / 2; }
  // first red move on an empty board: second line from an edge (never central)
  function opening() {
    const cand = [];
    for (let r = 1; r <= 9; r++) for (let c = 1; c <= 9; c++) if (r === 1 || r === 9 || c === 1 || c === 9) cand.push(r * N + c);
    return cand[(Math.random() * cand.length) | 0];
  }
  // a move that connects p immediately, or -1
  function tactical(b, p) {
    for (let s = 0; s < NN; s++) if (b[s] === 0) { b[s] = p; const w = link(b, p) >= 0; b[s] = 0; if (w) return s; }
    return -1;
  }
  function expand(node) {
    const kids = [], tm = node.tm;
    for (let s = 0; s < NN; s++) if (PB[s] === 0) kids.push({ m: s, who: tm, tm: -tm, n: 0, w: 0, kids: null });
    node.kids = kids;
  }
  // UCT mixed with RAVE/AMAF: value = (1-beta)*UCT + beta*AMAF, beta = sqrt(K/(3n+K))
  function select(node) {
    const pi = node.tm === 1 ? 0 : NN, lnN = Math.log(node.n + 1);
    let best = null, bv = -Infinity;
    for (const k of node.kids) {
      const ai = pi + k.m, an = AMN[ai];
      const av = an > 0 ? AMW[ai] / an : 0.5;
      let v;
      if (k.n === 0) v = av;
      else {
        const beta = Math.sqrt(K / (3 * k.n + K));
        v = (1 - beta) * (k.w / k.n + EXPL * Math.sqrt(lnN / k.n)) + beta * av;
      }
      if (v > bv) { bv = v; best = k; }
    }
    return best;
  }
  function search(arr, p, opt) {
    const b = Int8Array.from(arr), t0 = Date.now();
    let filled = 0; for (let s = 0; s < NN; s++) if (b[s] !== 0) filled++;
    if (filled === 0) return { move: opening(), note: '첫 수', sims: 0 };
    let m = tactical(b, p);
    if (m >= 0) return { move: m, note: '한 수로 연결', sims: 0 };
    m = tactical(b, -p);
    if (m >= 0) return { move: m, note: '상대 연결 차단', sims: 0 };
    AMW.fill(0); AMN.fill(0);
    const root = { m: -1, who: 0, tm: p, n: 0, w: 0, kids: null };
    const deadline = t0 + opt.time;
    let sims = 0;
    do {
      sims++;
      PB.set(b);
      let node = root, depth = 0;
      PATH[depth++] = root;
      for (;;) {
        if (node.kids === null) {
          if (node.n === 0 && node !== root) break;
          expand(node);
        }
        if (node.kids.length === 0) break;
        const kid = select(node);
        PB[kid.m] = kid.who;
        PATH[depth++] = kid;
        node = kid;
      }
      // random playout: fill every empty cell alternately, then one BFS decides (a full Hex board has exactly one winner)
      SB.set(PB);
      let ne = 0;
      for (let s = 0; s < NN; s++) if (SB[s] === 0) EL[ne++] = s;
      for (let i = ne - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0, t = EL[i]; EL[i] = EL[j]; EL[j] = t; }
      const col = node.tm;
      let c = col;
      for (let i = 0; i < ne; i++) { SB[EL[i]] = c; c = -c; }
      const w = link(SB, 1) >= 0 ? 1 : -1;
      for (let i = 0; i < depth; i++) {
        const nd = PATH[i]; nd.n++; if (nd.who === w) nd.w++;
        if (i > 0) { const ai = (nd.who === 1 ? 0 : NN) + nd.m; AMN[ai]++; if (nd.who === w) AMW[ai]++; }
      }
      c = col;
      for (let i = 0; i < ne; i++) { const ai = (c === 1 ? 0 : NN) + EL[i]; AMN[ai]++; if (c === w) AMW[ai]++; c = -c; }
    } while (Date.now() < deadline);
    const kids = root.kids || [];
    if (!kids.length) return { move: b.indexOf(0), note: '', sims };
    let pick;
    if (opt.pick) {
      const top = kids.slice().sort((x, y) => y.n - x.n).slice(0, Math.min(opt.pick, kids.length));
      pick = top[(Math.random() * top.length) | 0];
    } else {
      pick = kids[0];
      for (const k of kids) if (k.n > pick.n) pick = k;
    }
    return { move: pick.m, winRate: pick.n ? pick.w / pick.n : 0.5, sims, ms: Date.now() - t0 };
  }
  return { cdist, chainOf, dist, search };
}

const OLD_LEVELS = { easy: { time: 300, pick: 5 }, normal: { time: 1000 }, hard: { time: 2500 } };

// one game; red (1) joins the top and bottom rows, blue (-1) the left and right columns. No swap rule.
// Board index = row * 11 + col, 121 cells.
function playGame(g, A, B, scale) {
  const aRed = g % 2 === 0;
  const sides = { 1: aRed ? A : B, [-1]: aRed ? B : A };
  const E = A.eng, NN = 121, b = new Int8Array(NN);
  let p = 1, ply = 0, winner = 0, reason = '', illegal = 0;
  for (;;) {
    if (ply >= NN) { reason = 'full'; break; }
    const pl = sides[p];
    let mv;
    if (pl.name === 'random') { const l = []; for (let s = 0; s < NN; s++) if (!b[s]) l.push(s); mv = l[Math.floor(Math.random() * l.length)]; }
    else {
      const opt = { ...pl.levels[pl.level] };
      if (opt.time) opt.time = Math.max(20, Math.round(opt.time * scale));
      mv = pl.eng.search(Int8Array.from(b), p, opt).move;
    }
    if (!Number.isInteger(mv) || mv < 0 || mv >= NN || b[mv]) { illegal++; winner = -p; reason = 'illegal'; break; }
    b[mv] = p; ply++;
    if (E.chainOf(b, p)) { winner = p; reason = 'link'; break; }
    p = -p;
  }
  const aSide = aRed ? 1 : -1;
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
