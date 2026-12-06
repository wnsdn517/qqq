// Strength check for the 육목 (connect6) AI, DOM-free, no deps.
//   node tools/connect6-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random] [file=web/connect6.html]
// A/B: random | easy | normal | hard | hard-old (the previous hard engine + level, kept verbatim below).
// timeScale shrinks each level's thinking time (1 = real in-game times). Games alternate who moves first.
// Each game runs in its own worker thread.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [games = '100', scale = '0.2', la = 'hard', lb = 'random', file = 'web/connect6.html'] = process.argv.slice(2);

// ---- NEW engine + levels, extracted from the page (same block the page runs in its worker) ----
const html = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const e0 = html.indexOf('function ENGINE() {'), e1 = html.indexOf('// ---------- app ----------');
if (e0 < 0 || e1 < 0) throw new Error('engine block not found in ' + file);
const NEW_ENGINE = () => new Function(`${html.slice(e0, e1)}\nreturn ENGINE();`)();
const l0 = html.indexOf('const LEVELS = '), l1 = html.indexOf('const LEVEL_NAME');
const NEW_LEVELS = new Function(`${html.slice(l0, l1)}\nreturn LEVELS;`)();

// ---- OLD engine + levels: the previous page engine, copied verbatim (function renamed) ----
function OLD_ENGINE() {
  const N = 19, NN = 361, CENTER = 180;
  const VAL = [0, 1, 8, 60, 1000, 1000, 100000];
  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
  // every run of 6 consecutive points on a line
  const WIN = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dr, dc] of DIRS) {
    const er = r + dr * 5, ec = c + dc * 5;
    if (er < 0 || er >= N || ec < 0 || ec >= N) continue;
    const w = []; for (let k = 0; k < 6; k++) w.push((r + dr * k) * N + c + dc * k);
    WIN.push(w);
  }
  const NW = WIN.length;
  const PW = Array.from({ length: NN }, () => []);
  WIN.forEach((w, i) => w.forEach(s => PW[s].push(i)));
  // flat copies for the search
  const WS = new Int16Array(NW * 6); WIN.forEach((w, i) => w.forEach((s, k) => { WS[i * 6 + k] = s; }));
  const PWO = new Int32Array(NN + 1); for (let s = 0; s < NN; s++) PWO[s + 1] = PWO[s] + PW[s].length;
  const PWL = new Int16Array(PWO[NN]); for (let s = 0; s < NN; s++) PW[s].forEach((w, k) => { PWL[PWO[s] + k] = w; });
  // points within distance 2 (candidate neighbourhood)
  const NHO = new Int32Array(NN + 1), NHT = [];
  for (let s = 0; s < NN; s++) {
    const r = (s / N) | 0, c = s % N;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const rr = r + dr, cc = c + dc;
      if ((dr || dc) && rr >= 0 && rr < N && cc >= 0 && cc < N) NHT.push(rr * N + cc);
    }
    NHO[s + 1] = NHT.length;
  }
  const NHL = Int16Array.from(NHT);
  // per-window stone counts (index 0 = black cnt, 1 = white cnt), kept in step with the search board
  const cntB = new Int8Array(NW), cntW = new Int8Array(NW);
  const arr = p => (p === 1 ? cntB : cntW);
  let board = new Int8Array(NN), deadline = 0;
  // search state: live-window value sums per colour and the neighbourhood stone count
  let WV = [0, 1, 7, 34, 160, 170, 0], OF = 0.9, DW = 0.85;
  const NBR = new Int16Array(NN);
  let sumB = 0, sumW = 0;
  // Zobrist keys (two independent 32-bit hashes) for the transposition table
  const ZK = new Int32Array(NN * 2), ZC = new Int32Array(NN * 2);
  let seed = 0x2545F491;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  for (let i = 0; i < NN * 2; i++) { ZK[i] = rnd(); ZC[i] = rnd(); }
  let h1 = 0, h2 = 0;

  function contrib(i) {
    const b = cntB[i], w = cntW[i];
    if (b && !w) sumB += WV[b]; else if (w && !b) sumW += WV[w];
  }
  function uncontrib(i) {
    const b = cntB[i], w = cntW[i];
    if (b && !w) sumB -= WV[b]; else if (w && !b) sumW -= WV[w];
  }
  function load(b) {
    board = new Int8Array(NN); cntB.fill(0); cntW.fill(0); NBR.fill(0); sumB = sumW = 0; h1 = h2 = 0;
    for (let s = 0; s < NN; s++) if (b[s]) put(s, b[s]);
  }
  function put(s, p) {
    board[s] = p; const a = arr(p), z = s * 2 + (p === 1 ? 0 : 1); h1 ^= ZK[z]; h2 ^= ZC[z];
    for (let k = PWO[s], e = PWO[s + 1]; k < e; k++) { const i = PWL[k]; uncontrib(i); a[i]++; contrib(i); }
    for (let k = NHO[s], e = NHO[s + 1]; k < e; k++) NBR[NHL[k]]++;
  }
  function take(s) {
    const a = arr(board[s]), z = s * 2 + (board[s] === 1 ? 0 : 1); h1 ^= ZK[z]; h2 ^= ZC[z];
    for (let k = PWO[s], e = PWO[s + 1]; k < e; k++) { const i = PWL[k]; uncontrib(i); a[i]--; contrib(i); }
    board[s] = 0;
    for (let k = NHO[s], e = NHO[s + 1]; k < e; k++) NBR[NHL[k]]--;
  }

  function newBoard() { return new Int8Array(NN); }
  function empties(b) { let n = 0; for (let s = 0; s < NN; s++) if (!b[s]) n++; return n; }
  function count(b, p) { let n = 0; for (let s = 0; s < NN; s++) if (b[s] === p) n++; return n; }

  // 6+ in a row through s (just placed by p): returns the run's end points or null
  function win(b, s, p) {
    const r = (s / N) | 0, c = s % N;
    for (const [dr, dc] of DIRS) {
      let ar = r, ac = c, br = r, bc = c, n = 1;
      for (;;) { const nr = ar - dr, nc = ac - dc; if (nr < 0 || nr >= N || nc < 0 || nc >= N || b[nr * N + nc] !== p) break; ar = nr; ac = nc; n++; }
      for (;;) { const nr = br + dr, nc = bc + dc; if (nr < 0 || nr >= N || nc < 0 || nc >= N || b[nr * N + nc] !== p) break; br = nr; bc = nc; n++; }
      if (n >= 6) return { a: ar * N + ac, b: br * N + bc };
    }
    return null;
  }

  // ---- 쉬움 (unchanged greedy player) ----
  function side(mine, opp, s) { let v = 0; for (const i of PW[s]) if (opp[i] === 0) v += VAL[mine[i] + 1] - VAL[mine[i]]; return v; }
  function single(p, s) { return side(arr(p), arr(-p), s) + 0.8 * side(arr(-p), arr(p), s); }
  function cands() {
    const seen = new Uint8Array(NN), out = [];
    let any = false;
    for (let s = 0; s < NN; s++) if (board[s]) {
      any = true; const r = (s / N) | 0, c = s % N;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        const t = rr * N + cc;
        if (!board[t] && !seen[t]) { seen[t] = 1; out.push(t); }
      }
    }
    if (!any) out.push(CENTER);
    return out;
  }
  function ranked(p, list) { return list.map(s => [single(p, s), s]).sort((x, y) => y[0] - x[0]); }
  function greedy(p, need) {
    const out = [];
    for (let k = 0; k < need; k++) {
      const rk = ranked(p, cands()); if (!rk.length) break;
      const noisy = rk.map(([v, s]) => [v * (0.4 + 0.6 * Math.random()), s]).sort((x, y) => y[0] - x[0]);
      const pick = noisy[Math.floor(Math.random() * Math.min(6, noisy.length))][1];
      put(pick, p); out.push(pick);
    }
    for (let i = out.length - 1; i >= 0; i--) take(out[i]);
    return out;
  }

  // ---- threat-space alpha-beta (보통 / 어려움) ----
  const WINV = 10000000;
  let nodes = 0, aborted = false;
  function timeUp() {
    if (aborted) return true;
    if ((++nodes & 63) === 0 && Date.now() > deadline) aborted = true;
    return aborted;
  }
  // a live window for p that p fills this turn (`need` stones), as its empty points, or null
  function winNow(p, need) {
    const m = arr(p), o = arr(-p);
    for (let i = 0; i < NW; i++) if (!o[i] && m[i] >= 6 - need) {
      const out = []; for (let k = 0; k < 6; k++) { const s = WS[i * 6 + k]; if (!board[s]) out.push(s); }
      return out;
    }
    return null;
  }
  // threat windows of q (live, >= 4 stones): how many stones the opponent needs to stop them all (0..3, 3 = cannot)
  const TW = new Int32Array(NW), TL = new Int16Array(NN), TMARK = new Uint8Array(NN);
  let ntw = 0, ntl = 0;
  function collectThreats(q) {
    const m = arr(q), o = arr(-q); ntw = 0;
    for (let i = 0; i < NW; i++) if (m[i] >= 4 && !o[i]) TW[ntw++] = i;
    gatherEmpties();
  }
  // threats created by stones at a, b only (q had no threat windows before)
  function collectThreatsAt(q, a, b) {
    const m = arr(q), o = arr(-q); ntw = 0;
    for (let k = PWO[a], e = PWO[a + 1]; k < e; k++) { const i = PWL[k]; if (m[i] >= 4 && !o[i]) TW[ntw++] = i; }
    if (b >= 0) for (let k = PWO[b], e = PWO[b + 1]; k < e; k++) {
      const i = PWL[k]; if (m[i] >= 4 && !o[i]) { let dup = false; for (let j = 0; j < ntw; j++) if (TW[j] === i) { dup = true; break; } if (!dup) TW[ntw++] = i; }
    }
    gatherEmpties();
  }
  function gatherEmpties() {
    ntl = 0;
    for (let j = 0; j < ntw; j++) for (let k = 0; k < 6; k++) { const s = WS[TW[j] * 6 + k]; if (!board[s] && !TMARK[s]) { TMARK[s] = 1; TL[ntl++] = s; } }
    for (let j = 0; j < ntl; j++) TMARK[TL[j]] = 0;
  }
  function inWin(s, i) { const o = i * 6; for (let k = 0; k < 6; k++) if (WS[o + k] === s) return true; return false; }
  function coversAll(s, t) { for (let j = 0; j < ntw; j++) if (!inWin(s, TW[j]) && (t < 0 || !inWin(t, TW[j]))) return false; return true; }
  function coverCount() {
    if (!ntw) return 0;
    for (let j = 0; j < ntl; j++) if (coversAll(TL[j], -1)) return 1;
    for (let j = 0; j < ntl; j++) for (let k = j + 1; k < ntl; k++) if (coversAll(TL[j], TL[k])) return 2;
    return 3;
  }
  // after collectThreats: single blocking points and blocking pairs
  function coverSingles() { const out = []; for (let j = 0; j < ntl; j++) if (coversAll(TL[j], -1)) out.push(TL[j]); return out; }
  function coverPairs() {
    const out = [];
    for (let j = 0; j < ntl; j++) for (let k = j + 1; k < ntl; k++) if (coversAll(TL[j], TL[k])) out.push(TL[j], TL[k]);
    return out;
  }
  function hasFour(q) { const m = arr(q), o = arr(-q); for (let i = 0; i < NW; i++) if (m[i] >= 4 && !o[i]) return true; return false; }
  // move-ordering value of point s for p: own window growth + opponent windows broken
  function pointVal(p, s) {
    const m = arr(p), o = arr(-p); let v = 0;
    for (let k = PWO[s], e = PWO[s + 1]; k < e; k++) {
      const i = PWL[k], a = m[i], b = o[i];
      if (!b) v += WV[a + 1] - WV[a]; else if (!a) v += DW * WV[b];
    }
    return v;
  }
  function evalFor(p) { return p === 1 ? sumB - OF * sumW : sumW - OF * sumB; }
  const CL = new Int16Array(NN), CV = new Float64Array(NN);
  // the k best candidate points for p (empty, near stones), excluding x
  function topPoints(p, k, x) {
    let n = 0;
    for (let s = 0; s < NN; s++) if (!board[s] && NBR[s] && s !== x) { CL[n] = s; CV[n] = pointVal(p, s); n++; }
    if (!n) { for (let s = 0; s < NN; s++) if (!board[s] && s !== x) return [s]; return []; }
    const out = [];
    for (let t = 0; t < k && t < n; t++) {
      let bi = t; for (let j = t + 1; j < n; j++) if (CV[j] > CV[bi]) bi = j;
      const ts = CL[t], tv = CV[t]; CL[t] = CL[bi]; CV[t] = CV[bi]; CL[bi] = ts; CV[bi] = tv;
      out.push(CL[t]);
    }
    return out;
  }
  // points sharing a window with s (same line, distance <= 5)
  const LNO = new Int32Array(NN + 1), LNT = [];
  for (let s = 0; s < NN; s++) {
    const r = (s / N) | 0, c = s % N;
    for (const [dr, dc] of DIRS) for (let k = -5; k <= 5; k++) {
      const rr = r + dr * k, cc = c + dc * k;
      if (k && rr >= 0 && rr < N && cc >= 0 && cc < N) LNT.push(rr * N + cc);
    }
    LNO[s + 1] = LNT.length;
  }
  const LNL = Int16Array.from(LNT), BV = new Float64Array(NN), AV = new Float64Array(NN), AM = new Uint8Array(NN), GL = new Int16Array(NN);
  // ordered list of pairs [a0,b0,a1,b1,...] for p: firsts (or the top k1 points), seconds re-ranked after the first
  function genPairs(p, firsts, k2, m, k1) {
    let n = 0;
    for (let s = 0; s < NN; s++) if (!board[s] && NBR[s]) { GL[n++] = s; BV[s] = pointVal(p, s); }
    if (!n) { for (let s = 0; s < NN; s++) if (!board[s]) GL[n++] = s; for (let j = 0; j < n; j++) BV[GL[j]] = 0; }
    if (!firsts) {
      firsts = [];
      for (let t = 0; t < k1 && t < n; t++) {
        let bi = t; for (let j = t + 1; j < n; j++) if (BV[GL[j]] > BV[GL[bi]]) bi = j;
        const x = GL[t]; GL[t] = GL[bi]; GL[bi] = x; firsts.push(GL[t]);
      }
    }
    const seen = new Set(), list = [], pick = [], pv = [];
    for (const a of firsts) {
      put(a, p);
      for (let k = LNO[a], e = LNO[a + 1]; k < e; k++) { const t = LNL[k]; if (!board[t]) { AM[t] = 1; AV[t] = pointVal(p, t); } }
      // top k2 seconds
      pick.length = 0; pv.length = 0;
      for (let j = 0; j < n; j++) {
        const t = GL[j]; if (t === a) continue;
        const v = AM[t] ? AV[t] : BV[t];
        if (pick.length < k2) { pick.push(t); pv.push(v); }
        else { let mi = 0; for (let q = 1; q < k2; q++) if (pv[q] < pv[mi]) mi = q; if (v > pv[mi]) { pick[mi] = t; pv[mi] = v; } }
      }
      for (let k = LNO[a], e = LNO[a + 1]; k < e; k++) AM[LNL[k]] = 0;
      for (const b of pick) {
        const key = a < b ? a * NN + b : b * NN + a;
        if (seen.has(key)) continue; seen.add(key);
        put(b, p); list.push([evalFor(p), a, b]); take(b);
      }
      take(a);
    }
    list.sort((x, y) => y[0] - x[0]);
    const out = []; for (let i = 0; i < list.length && i < m; i++) out.push(list[i][1], list[i][2]);
    return out;
  }
  // pairs for p that create at least two threats (opponent must spend both stones); returns [a,b,threats,...]
  // (p has no threat window now). Cheap bound first: windows with 3 stones through a or b, plus 2-stone windows holding both.
  const FA = new Int16Array(NN), FM = new Uint8Array(NN), T3 = new Int8Array(NN), SH = new Int8Array(NN), DONE = new Uint8Array(NN), TCH = new Int16Array(NN * 4);
  const A3 = new Int16Array(NN), BM = new Uint8Array(NN);
  // cover count of the threats p would have after stones at a and b (p has no threat window now), without moving
  function pairThreats(p, a, b) {
    const m = arr(p), o = arr(-p); ntw = 0;
    for (let k = PWO[a], e = PWO[a + 1]; k < e; k++) { const i = PWL[k]; if (!o[i] && m[i] + 1 + (inWin(b, i) ? 1 : 0) >= 4) TW[ntw++] = i; }
    for (let k = PWO[b], e = PWO[b + 1]; k < e; k++) { const i = PWL[k]; if (!o[i] && m[i] >= 3 && !inWin(a, i)) TW[ntw++] = i; }
    if (ntw < 2) return ntw;
    board[a] = p; board[b] = p;
    gatherEmpties();
    const c = coverCount();
    board[a] = 0; board[b] = 0;
    return c;
  }
  function forcingPairs(p, minC) {
    const m = arr(p), o = arr(-p);
    let na = 0, n3 = 0;
    for (let i = 0; i < NW; i++) if (!o[i] && m[i] >= 2) {
      const three = m[i] >= 3;
      for (let k = 0; k < 6; k++) { const s = WS[i * 6 + k]; if (!board[s]) { if (!FM[s]) { FM[s] = 1; FA[na++] = s; } if (three) { if (!T3[s]) A3[n3++] = s; T3[s]++; } } }
    }
    const out = [];
    for (let x = 0; x < na; x++) {
      const a = FA[x];
      let nt = 0;
      for (let k = PWO[a], e = PWO[a + 1]; k < e; k++) {
        const i = PWL[k]; if (o[i] || m[i] !== 2) continue;
        for (let q = 0; q < 6; q++) { const s = WS[i * 6 + q]; if (!board[s] && s !== a) { if (!SH[s]) TCH[nt++] = s; SH[s]++; } }
      }
      if (T3[a] || nt) {
        // partners: points with a 3-window, and points sharing a 2-window with a
        let nb = 0;
        for (let j = 0; j < n3; j++) { const b = A3[j]; if (!BM[b]) { BM[b] = 1; TCH[NN + nb++] = b; } }
        for (let j = 0; j < nt; j++) { const b = TCH[j]; if (!BM[b]) { BM[b] = 1; TCH[NN + nb++] = b; } }
        for (let j = 0; j < nb; j++) {
          const b = TCH[NN + j]; BM[b] = 0;
          if (b === a || DONE[b] || T3[a] + T3[b] + SH[b] < minC) continue;
          const c = pairThreats(p, a, b);
          if (c >= minC) out.push(a, b, c);
        }
      }
      for (let j = 0; j < nt; j++) SH[TCH[j]] = 0;
      DONE[a] = 1;
    }
    for (let j = 0; j < na; j++) { const s = FA[j]; FM[s] = 0; T3[s] = 0; DONE[s] = 0; }
    return out;
  }
  // victory by continuous forcing: p to move, neither side has a threat window. Returns the first pair or null.
  function vcf(p, d) {
    if (d <= 0 || timeUp()) return null;
    const vi = (h1 ^ (p === 1 ? 0 : SIDE)) & (VSZ - 1);
    if (VK[vi] === h2 && VR[vi]) {
      if (VR[vi] === 2 && VD[vi] <= d) return [VA[vi], VB[vi]];
      if (VR[vi] === 1 && VD[vi] >= d) return null;
    }
    const r = vcfRun(p, d);
    if (!aborted) { VK[vi] = h2; VD[vi] = d; VR[vi] = r ? 2 : 1; if (r) { VA[vi] = r[0]; VB[vi] = r[1]; } }
    return r;
  }
  function vcfRun(p, d) {
    const F = forcingPairs(p, d <= 1 ? 3 : 2);
    for (let i = 0; i < F.length; i += 3) if (F[i + 2] >= 3) return [F[i], F[i + 1]];
    if (d <= 1) return null;
    for (let i = 0; i < F.length; i += 3) {
      const a = F[i], b = F[i + 1];
      put(a, p); put(b, p);
      collectThreatsAt(p, a, b);
      const D = coverPairs();
      let ok = D.length > 0;
      for (let j = 0; ok && j < D.length; j += 2) {
        put(D[j], -p); put(D[j + 1], -p);
        if (hasFour(-p) || !vcf(p, d - 1)) ok = false;
        take(D[j + 1]); take(D[j]);
      }
      take(b); take(a);
      if (aborted) return null;
      if (ok) return [a, b];
    }
    return null;
  }
  const TSZ = 1 << 20, VSZ = 1 << 18, SIDE = 0x5bd1e995 | 0;
  let TK = null, TV, TD, TF, TA, TB, VK, VD, VR, VA, VB;
  function allocTT() {
    TK = new Int32Array(TSZ); TV = new Float32Array(TSZ); TD = new Int8Array(TSZ); TF = new Uint8Array(TSZ); TA = new Int16Array(TSZ); TB = new Int16Array(TSZ);
    VK = new Int32Array(VSZ); VD = new Int8Array(VSZ); VR = new Uint8Array(VSZ); VA = new Int16Array(VSZ); VB = new Int16Array(VSZ);
  }
  let K1 = 10, K2 = 8, KM = 16, QV = 1, QV1 = 3, MAXPLY = 14, QK2 = 2, QKM = 3;
  // negamax over whole turns (2 stones); p to move, value for p
  function negamax(p, depth, alpha, beta, ply) {
    if (timeUp()) return 0;
    if (winNow(p, 2)) return WINV - ply;
    collectThreats(-p);
    const tc = coverCount();
    if (tc >= 3) return -(WINV - ply - 1);
    const ti = (h1 ^ (p === 1 ? 0 : SIDE)) & (TSZ - 1), hk2 = h2;
    const ttHit = TK[ti] === hk2;
    if (ttHit && TD[ti] >= depth && depth > 0) {
      const v = TV[ti], f = TF[ti];
      if (f === 0) return v;
      if (f === 1 && v >= beta) return v;
      if (f === 2 && v <= alpha) return v;
    }
    let moves;
    if (tc === 0) {
      // right after the root move, look deeper for the opponent's forcing win
      if (ply === 1 && QV1 && vcf(p, QV1)) return WINV - ply - 2;
      if (depth <= 0 || ply >= MAXPLY) {
        if (ply !== 1 && QV && vcf(p, QV)) return WINV - ply - 2;
        return evalFor(p);
      }
      moves = genPairs(p, null, K2, KM, K1);
    } else if (tc === 2) {
      const P = coverPairs(); const L = [];
      for (let i = 0; i < P.length; i += 2) { put(P[i], p); put(P[i + 1], p); L.push([evalFor(p), P[i], P[i + 1]]); take(P[i + 1]); take(P[i]); }
      L.sort((x, y) => y[0] - x[0]); moves = []; for (const x of L) moves.push(x[1], x[2]);
    } else {
      if (ply >= MAXPLY + 4) return evalFor(p) - 500;
      moves = genPairs(p, coverSingles(), depth <= 0 ? QK2 : K2, depth <= 0 ? QKM : KM);
    }
    if (!moves.length) return evalFor(p);
    if (ttHit && TA[ti] !== TB[ti] && !board[TA[ti]] && !board[TB[ti]]) {
      const x = TA[ti], y = TB[ti];
      for (let i = 0; i < moves.length; i += 2) if ((moves[i] === x && moves[i + 1] === y) || (moves[i] === y && moves[i + 1] === x)) {
        moves[i] = moves[0]; moves[i + 1] = moves[1]; moves[0] = x; moves[1] = y; break;
      }
    }
    const nd = depth - (tc === 0 ? 2 : tc === 1 ? 1 : 0), alpha0 = alpha;
    let best = -Infinity, ba = moves[0], bb = moves[1];
    for (let i = 0; i < moves.length; i += 2) {
      const a = moves[i], b = moves[i + 1];
      put(a, p); put(b, p);
      const v = -negamax(-p, nd, -beta, -alpha, ply + 1);
      take(b); take(a);
      if (aborted) return 0;
      if (v > best) { best = v; ba = a; bb = b; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    TK[ti] = hk2; TV[ti] = best; TD[ti] = depth; TF[ti] = best <= alpha0 ? 2 : best >= beta ? 1 : 0; TA[ti] = ba; TB[ti] = bb;
    return best;
  }
  // DEFEND fallback when the opponent has more threats than we can stop: cover as many windows as possible
  function partial(p, need) {
    const out = [];
    for (let k = 0; k < need; k++) {
      collectThreats(-p); if (!ntw) break;
      let bs = -1, bc = -1;
      for (let j = 0; j < ntl; j++) { let c = 0; for (let t = 0; t < ntw; t++) if (inWin(TL[j], TW[t])) c++; if (c > bc) { bc = c; bs = TL[j]; } }
      if (bs < 0) break;
      put(bs, p); out.push(bs);
    }
    for (let i = out.length - 1; i >= 0; i--) take(out[i]);
    return out;
  }
  // guarantee legal, distinct, empty points (last resort fill)
  function sanitize(list, need) {
    const out = [];
    for (const s of list || []) if (Number.isInteger(s) && s >= 0 && s < NN && !board[s] && !out.includes(s) && out.length < need) out.push(s);
    for (let s = 0; s < NN && out.length < need; s++) if (!board[s] && !out.includes(s)) out.push(s);
    return out;
  }
  function think(p, need, opt) {
    const wm = winNow(p, need);
    if (wm) return { moves: wm, why: 'win' };
    collectThreats(-p);
    const tc = coverCount();
    if (need === 1) {
      let n = 0; for (let s = 0; s < NN; s++) if (board[s]) n++;
      if (!n) return { moves: [CENTER], why: '' };
      if (tc) return { moves: coverSingles().slice(0, 1).concat(partial(p, 1)).slice(0, 1), why: 'defend' };
      return { moves: topPoints(p, 1, -1), why: '' };
    }
    if (tc >= 3) return { moves: partial(p, 2), why: 'defend' };
    K1 = opt.k1 || 10; K2 = opt.k2 || 8; KM = opt.km || 16; QV = opt.qv ?? 1; QV1 = opt.qv1 ?? 3; QK2 = opt.qk2 || 2; QKM = opt.qkm || 3; MAXPLY = 12;
    let root;
    if (tc === 0) {
      const v = vcf(p, opt.vcf || 3);
      if (v) return { moves: v, why: 'look' };
      root = genPairs(p, null, K2 + 2, KM + 8, K1 + 2);
    } else if (tc === 2) root = coverPairs();
    else root = genPairs(p, coverSingles(), K2 + 2, KM + 8);
    if (root.length <= 2) return { moves: root, why: tc ? 'defend' : '' };
    let bestA = root[0], bestB = root[1], depthDone = 0, score = 0;
    const order = []; for (let i = 0; i < root.length; i += 2) order.push([root[i], root[i + 1], 0]);
    for (let d = 1; d <= (opt.depth || 3); d++) {
      let alpha = -Infinity, ba = -1, bb = -1;
      for (const mv of order) {
        put(mv[0], p); put(mv[1], p);
        const v = -negamax(-p, 2 * d - (tc === 0 ? 2 : tc === 1 ? 1 : 0), -Infinity, -alpha, 1);
        take(mv[1]); take(mv[0]);
        if (aborted) break;
        mv[2] = v;
        if (v > alpha) { alpha = v; ba = mv[0]; bb = mv[1]; }
      }
      if (ba >= 0) { bestA = ba; bestB = bb; score = alpha; }
      if (aborted) break;
      depthDone = d;
      order.sort((x, y) => y[2] - x[2]);
      if (alpha >= WINV - 100 || alpha <= -(WINV - 100)) break;
    }
    return { moves: [bestA, bestB], why: tc ? 'defend' : 'look', depth: depthDone, score };
  }
  function search(src, p, opt) {
    if (opt.wv) WV = opt.wv; if (opt.of) OF = opt.of; if (opt.dw) DW = opt.dw;
    load(src);
    const t0 = Date.now(); deadline = t0 + (opt.time || 2500);
    nodes = 0; aborted = false;
    const need = opt.need || 2;
    let r;
    if (opt.greedy) r = { moves: greedy(p, need), why: '' };
    else if (!TK) { allocTT(); r = think(p, need, opt); }
    else r = think(p, need, opt);
    return { moves: sanitize(r.moves, need), why: r.why, depth: r.depth || 0, score: r.score, nodes, ms: Date.now() - t0 };
  }
  return { newBoard, empties, count, win, search };
}

const OLD_LEVELS = {
  easy:   { time: 300,  greedy: true },
  normal: { time: 1000 },
  hard:   { time: 3500 },
};

// one game; turn 1 is a single stone for black, every later turn is two stones (need)
function playGame(g, A, B, scale) {
  const aBlack = g % 2 === 0;
  const sides = { 1: aBlack ? A : B, [-1]: aBlack ? B : A };
  const E = A.eng, NN = 361;
  const board = new Int8Array(NN);
  let p = 1, need = 1, ply = 0, winner = 0, reason = '', illegal = 0, done = false;
  while (!done) {
    const pl = sides[p];
    let moves;
    if (pl.name === 'random') {
      const list = []; for (let s = 0; s < NN; s++) if (!board[s]) list.push(s);
      if (!list.length) break;
      moves = []; for (let k = 0; k < need && list.length; k++) moves.push(list.splice(Math.floor(Math.random() * list.length), 1)[0]);
    } else {
      const opt = { ...pl.levels[pl.level], need };
      if (opt.time) opt.time = Math.max(20, Math.round(opt.time * scale));
      moves = pl.eng.search(Int8Array.from(board), p, opt).moves;
    }
    for (const s of moves.slice(0, need)) {
      if (!Number.isInteger(s) || s < 0 || s >= NN || board[s]) { illegal++; winner = -p; reason = 'illegal'; done = true; break; }
      board[s] = p; ply++;
      if (E.win(board, s, p)) { winner = p; reason = 'six'; done = true; break; }
    }
    if (done) break;
    if (!E.empties(board)) { reason = 'full'; break; }
    p = -p; need = 2;
  }
  const aSide = aBlack ? 1 : -1;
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
