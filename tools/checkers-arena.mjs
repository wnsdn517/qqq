// Arena for the 체커 AI (node, no deps). Usage:
//   node tools/checkers-arena.mjs [games=100] [ms=150] [opp=random|easy|old]
// NEW = the engine in web/checkers.html, played at 'hard' with a per-move budget of `ms` (the page uses 2500 ms).
// opp: random | easy (the page's easy level) | old (the pre-change engine, kept verbatim below as OLD_SRC).
// Sides alternate each game. Rules as in the page: no legal turn loses, 80 plies without a capture or a man move
// is a draw, a third repetition is a draw. Prints W-D-L.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'checkers.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/checkers.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/checkers.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  const DR = [-1, -1, 1, 1], DC = [-1, 1, -1, 1];
  const SQ = []; for (let s = 0; s < 64; s++) if (((s >> 3) + (s & 7)) & 1) SQ.push(s);   // dark squares only
  const NB = new Int8Array(256).fill(-1), JP = new Int8Array(256).fill(-1);
  for (let s = 0; s < 64; s++) for (let d = 0; d < 4; d++) {
    const r = s >> 3, c = s & 7, r1 = r + DR[d], c1 = c + DC[d], r2 = r + 2 * DR[d], c2 = c + 2 * DC[d];
    if (r1 >= 0 && r1 < 8 && c1 >= 0 && c1 < 8) NB[s * 4 + d] = r1 * 8 + c1;
    if (r2 >= 0 && r2 < 8 && c2 >= 0 && c2 < 8) JP[s * 4 + d] = r2 * 8 + c2;
  }
  // Zobrist keys (two 32-bit halves folded into one 52-bit number)
  let seed = 0x2545f491;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const Z1 = new Uint32Array(256), Z2 = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { Z1[i] = rnd(); Z2[i] = rnd(); }
  const ZS1 = rnd(), ZS2 = rnd();
  const kindOf = v => v === 1 ? 0 : v === 2 ? 1 : v === -1 ? 2 : 3;
  function key(b, p) {
    let h1 = p === 1 ? 0 : ZS1, h2 = p === 1 ? 0 : ZS2;
    for (const s of SQ) { const v = b[s]; if (v) { const i = s * 4 + kindOf(v); h1 ^= Z1[i]; h2 ^= Z2[i]; } }
    return (h1 >>> 0) * 1048576 + ((h2 >>> 0) >>> 12);
  }
  function newBoard() { const b = new Int8Array(64); for (const s of SQ) { const r = s >> 3; if (r < 3) b[s] = 1; else if (r > 4) b[s] = -1; } return b; }
  function count(b, p) { let n = 0; for (const s of SQ) if (b[s] && b[s] * p > 0) n++; return n; }

  // Capture search: every complete capture sequence of one piece. A jump must be continued
  // while possible (choice of route only); a man that reaches the far row is crowned and the turn ends.
  function capDfs(w, s, king, path, out, p) {
    let found = false; const mover = w[s];
    for (let d = 0; d < 4; d++) {
      if (!king && ((p === 1) !== (DR[d] > 0))) continue;   // men capture forward only
      const mid = NB[s * 4 + d], land = JP[s * 4 + d];
      if (mid < 0 || land < 0) continue;
      if (w[mid] === 0 || w[mid] * p > 0 || w[land] !== 0) continue;
      found = true;
      const nw = Int8Array.from(w); nw[s] = 0; nw[mid] = 0;
      const np2 = path.concat(land);
      if (!king && (land >> 3) === (p === 1 ? 7 : 0)) { nw[land] = 2 * p; out.push({ path: np2, b: nw, cap: true, man: true }); }
      else { nw[land] = mover; if (!capDfs(nw, land, king, np2, out, p)) out.push({ path: np2, b: nw, cap: true, man: Math.abs(mover) === 1 }); }
    }
    return found;
  }
  // All legal turns for side p. Captures are mandatory: if any exist, only captures are returned.
  function gen(b, p) {
    const caps = [];
    for (const s of SQ) { const v = b[s]; if (v && v * p > 0) capDfs(b, s, Math.abs(v) === 2, [s], caps, p); }
    if (caps.length) return { list: caps, cap: true };
    const list = [];
    for (const s of SQ) {
      const v = b[s]; if (!v || v * p < 0) continue;
      const king = Math.abs(v) === 2;
      for (let d = 0; d < 4; d++) {
        if (!king && ((p === 1) !== (DR[d] > 0))) continue;
        const to = NB[s * 4 + d]; if (to < 0 || b[to] !== 0) continue;
        const nw = Int8Array.from(b); nw[s] = 0;
        nw[to] = (!king && (to >> 3) === (p === 1 ? 7 : 0)) ? 2 * p : v;
        list.push({ path: [s, to], b: nw, cap: false, man: !king });
      }
    }
    return { list, cap: false };
  }
  function moves(b, p) { return gen(b, p).list.map(x => x.path); }
  function applyMove(b, p, path) {
    for (const x of gen(b, p).list) if (x.path.length === path.length && x.path.every((v, i) => v === path[i])) return x;
    return null;
  }
  // static evaluation from side p's view: material (king 150, man 100), advancement, back-row guard, centre, mobility
  function evaluate(b, p) {
    let sc = 0;
    for (const s of SQ) {
      const v = b[s]; if (!v) continue;
      const side = v > 0 ? 1 : -1, king = Math.abs(v) === 2, r = s >> 3, c = s & 7;
      let x = king ? 150 : 100;
      if (!king) { const adv = side === 1 ? r : 7 - r; x += adv * 4; if (adv === 0) x += 6; }
      if (r >= 2 && r <= 5 && c >= 2 && c <= 5) x += 4;
      let mob = 0;
      for (let d = 0; d < 4; d++) {
        if (!king && ((side === 1) !== (DR[d] > 0))) continue;
        const to = NB[s * 4 + d]; if (to >= 0 && b[to] === 0) mob++;
      }
      x += mob * 2;
      sc += side === p ? x : -x;
    }
    return sc;
  }
  // game end: side to move has no legal turn (it loses), 40 moves each without capture or man move (80 plies),
  // or the same position for the third time (rep = keys of every position so far, current one last)
  function outcome(b, p, np, rep) {
    if (!gen(b, p).list.length) return { over: true, winner: -p, reason: 'nomoves' };
    if (np >= 80) return { over: true, winner: 0, reason: 'noprogress' };
    const k = key(b, p); let n = 0; for (const x of rep) if (x === k) n++;
    if (n >= 3) return { over: true, winner: 0, reason: 'repeat' };
    return { over: false, winner: 0, reason: '' };
  }

  let nodes = 0, deadline = 0, aborted = false, stk = [], repCnt = new Map();
  const MATE = 10000, INF = 1e9, MAXQ = 10, TT_BITS = 19, TT_MASK = (1 << TT_BITS) - 1;
  const ttKey = new Float64Array(1 << TT_BITS), ttVal = new Float32Array(1 << TT_BITS), ttDepth = new Int8Array(1 << TT_BITS),
        ttFlag = new Uint8Array(1 << TT_BITS), ttHint = new Int16Array(1 << TT_BITS);
  function moveScore(x, p, hint) {
    const f = x.path[0], t = x.path[x.path.length - 1];
    let sc = 0;
    if (x.cap) sc += 1000 + 10 * x.path.length;
    if (hint === f * 64 + t) sc += 5000;
    if (!x.cap && x.man && (t >> 3) === (p === 1 ? 7 : 0)) sc += 500;   // promotion
    sc -= Math.abs((t & 7) - 3.5) + Math.abs((t >> 3) - 3.5);          // centre first
    return sc;
  }
  // negamax with alpha-beta, transposition table, quiescence on captures (q = capture plies left)
  function negamax(b, p, depth, alpha, beta, np, ply, q) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) aborted = true;
    if (aborted) return 0;
    if (np >= 80) return 0;
    const k = key(b, p);
    if ((repCnt.get(k) || 0) >= 2 || stk.indexOf(k) >= 0) return 0;   // repetition = draw
    const g = gen(b, p), ml = g.list;
    if (!ml.length) return -MATE + ply;
    if (depth <= 0 && (!g.cap || q <= 0)) return evaluate(b, p);
    const ti = Number(k) & TT_MASK;
    let hint = -1;
    if (depth > 0 && ttKey[ti] === k) {
      hint = ttHint[ti];
      if (ttDepth[ti] >= depth) { const v = ttVal[ti], f = ttFlag[ti]; if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v; }
    }
    const order = ml.map((x, i) => i).sort((i, j) => moveScore(ml[j], p, hint) - moveScore(ml[i], p, hint));
    stk.push(k);
    const a0 = alpha; let best = -INF, bi = order[0];
    for (const i of order) {
      const x = ml[i], cnp = x.cap || x.man ? 0 : np + 1;
      const v = depth > 0 ? -negamax(x.b, -p, depth - 1, -beta, -alpha, cnp, ply + 1, q)
                          : -negamax(x.b, -p, 0, -beta, -alpha, cnp, ply + 1, q - 1);
      if (aborted) { stk.pop(); return 0; }
      if (v > best) { best = v; bi = i; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    stk.pop();
    if (depth > 0) {
      ttKey[ti] = k; ttDepth[ti] = depth; ttVal[ti] = best; ttFlag[ti] = best >= beta ? 1 : best <= a0 ? 2 : 0;
      const x = ml[bi]; ttHint[ti] = x.path[0] * 64 + x.path[x.path.length - 1];
    }
    return best;
  }
  // iterative deepening over the root turns; opt: { time, maxDepth, noise?, rep: keys so far, np: plies since capture/man move }
  function search(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false;
    const t0 = Date.now(); deadline = t0 + opt.time;
    repCnt = new Map(); for (const k of opt.rep || []) repCnt.set(k, (repCnt.get(k) || 0) + 1);
    const root = gen(b, p).list;
    if (!root.length) return { move: -1 };
    if (root.length === 1) return { move: root[0].path, forced: true, depth: 0 };
    const rootNp = opt.np | 0, rootKey = key(b, p);
    let items = root.map(x => ({ x, s: 0 })), fin = null, depthDone = 0;
    for (let d = 1; d <= opt.maxDepth; d++) {
      stk = [rootKey];
      let alpha = -INF;
      for (const it of items) {
        const x = it.x, cnp = x.cap || x.man ? 0 : rootNp + 1;
        const v = opt.noise ? -negamax(x.b, -p, d - 1, -INF, INF, cnp, 1, MAXQ)
                            : -negamax(x.b, -p, d - 1, -INF, -alpha, cnp, 1, MAXQ);
        if (aborted) break;
        it.s = v; if (v > alpha) alpha = v;
      }
      if (aborted) break;
      items = items.map(it => ({ x: it.x, s: it.s })).sort((a, c) => c.s - a.s);
      fin = items; depthDone = d;
      if (Math.abs(items[0].s) >= MATE - 500 || Date.now() - t0 > opt.time * 0.5) break;
    }
    if (!fin) return { move: root[0].path, depth: 0, nodes };
    let pick = fin[0];
    if (opt.noise) { let pv = -INF; for (const it of fin) { const v = it.s + (Math.random() * 2 - 1) * opt.noise; if (v > pv) { pv = v; pick = it; } } }
    return { move: pick.x.path, score: fin[0].s, depth: depthDone, nodes };
  }
  // ---- fast search (bitboards over the 32 dark squares, make/unmake without copies) ----
  // P1 = pieces of side 1, P2 = side -1, KG = kings (either side); bit i = SQ[i]
  const NI = new Int8Array(128).fill(-1), JI = new Int8Array(128).fill(-1), IDX = new Int8Array(64).fill(-1);
  SQ.forEach((s, i) => IDX[s] = i);
  SQ.forEach((s, i) => { for (let d = 0; d < 4; d++) { const n = NB[s * 4 + d], j = JP[s * 4 + d]; NI[i * 4 + d] = n >= 0 ? IDX[n] : -1; JI[i * 4 + d] = j >= 0 ? IDX[j] : -1; } });
  const ROW = new Int8Array(32); SQ.forEach((s, i) => ROW[i] = s >> 3);
  const CEN = new Int8Array(32); SQ.forEach((s, i) => { const r = s >> 3, c = s & 7; CEN[i] = r >= 2 && r <= 5 && c >= 2 && c <= 5 ? 1 : 0; });
  let P1 = 0, P2 = 0, KG = 0;
  const MAXPLY = 128, MAXM = 96;
  const MF = new Int8Array(MAXPLY * MAXM), MT = new Int8Array(MAXPLY * MAXM), MC = new Int32Array(MAXPLY * MAXM), MP = new Int8Array(MAXPLY * MAXM), MS = new Int32Array(MAXPLY * MAXM);
  const SV = new Int32Array(MAXPLY * 3);
  let gn = 0, gb = 0;
  function capF(i, king, p, cap, occ, opp, from, ply) {
    let found = false;
    for (let d = 0; d < 4; d++) {
      if (!king && ((p === 1) !== (d >= 2))) continue;
      const mid = NI[i * 4 + d], land = JI[i * 4 + d];
      if (mid < 0 || land < 0) continue;
      const mb = 1 << mid, lb = 1 << land;
      if (!(opp & mb) || (cap & mb) || (occ & lb)) continue;
      found = true;
      const nc = cap | mb, nocc = (occ & ~mb) | 0;
      if (!king && ROW[land] === (p === 1 ? 7 : 0)) { push(from, land, nc, 1); continue; }
      if (!capF(land, king, p, nc, nocc, opp, from, ply)) push(from, land, nc, 0);
    }
    return found;
  }
  function push(f, t, c, pr) { const k = gb + gn; if (gn < MAXM) { MF[k] = f; MT[k] = t; MC[k] = c; MP[k] = pr; gn++; } }
  // generates into the ply's slot; returns count (captures only when any exist)
  function genF(p, ply) {
    gb = ply * MAXM; gn = 0;
    const own = p === 1 ? P1 : P2, opp = p === 1 ? P2 : P1, occ = (P1 | P2);
    for (let x = own; x; x &= x - 1) { const i = 31 - Math.clz32(x & -x), king = (KG >>> i) & 1; capF(i, !!king, p, 0, (occ & ~(1 << i)) | 0, opp, i, ply); }
    if (gn) return -gn;   // negative = captures
    for (let x = own; x; x &= x - 1) {
      const i = 31 - Math.clz32(x & -x), king = (KG >>> i) & 1;
      for (let d = 0; d < 4; d++) {
        if (!king && ((p === 1) !== (d >= 2))) continue;
        const t = NI[i * 4 + d]; if (t < 0 || (occ >>> t) & 1) continue;
        push(i, t, 0, !king && ROW[t] === (p === 1 ? 7 : 0) ? 1 : 0);
      }
    }
    return gn;
  }
  function mkF(p, k, ply) {
    SV[ply * 3] = P1; SV[ply * 3 + 1] = P2; SV[ply * 3 + 2] = KG;
    const f = MF[k], t = MT[k], c = MC[k], fb = 1 << f, tb = 1 << t, wasK = (KG & fb) !== 0;
    if (p === 1) { P1 = (P1 & ~fb) | tb; P2 &= ~c; } else { P2 = (P2 & ~fb) | tb; P1 &= ~c; }
    KG &= ~(fb | c); if (wasK || MP[k]) KG |= tb;
  }
  function umkF(ply) { P1 = SV[ply * 3]; P2 = SV[ply * 3 + 1]; KG = SV[ply * 3 + 2]; }
  const hashF = p => { let a = Math.imul(P1 ^ Math.imul(P2, 0x9E3779B1), 0x85EBCA77) ^ Math.imul(KG + (p === 1 ? 0 : 0x5bd1e995), 0xC2B2AE3D); a ^= a >>> 15; return a | 0; };
  const hash2F = p => { let a = Math.imul(P2 ^ Math.imul(KG, 0x27D4EB2F), 0x165667B1) ^ Math.imul(P1 + (p === 1 ? 7 : 13), 0xD3A2646B); a ^= a >>> 13; return a | 0; };
  // the page's position key (to compare with the game's history)
  function oldKey(p) {
    let h1 = p === 1 ? 0 : ZS1, h2 = p === 1 ? 0 : ZS2;
    for (let x = P1 | P2; x; x &= x - 1) { const i = 31 - Math.clz32(x & -x), s = SQ[i], v = (P1 >>> i) & 1 ? ((KG >>> i) & 1 ? 2 : 1) : ((KG >>> i) & 1 ? -2 : -1); const z = s * 4 + kindOf(v); h1 ^= Z1[z]; h2 ^= Z2[z]; }
    return (h1 >>> 0) * 1048576 + ((h2 >>> 0) >>> 12);
  }
  function evalF(p) {
    let sc = 0;
    const occ = P1 | P2;
    for (let x = occ; x; x &= x - 1) {
      const i = 31 - Math.clz32(x & -x), side = (P1 >>> i) & 1 ? 1 : -1, king = (KG >>> i) & 1;
      let v = king ? 150 : 100;
      if (!king) { const adv = side === 1 ? ROW[i] : 7 - ROW[i]; v += adv * 4; if (adv === 0) v += 6; }
      v += CEN[i] * 4;
      let mob = 0;
      for (let d = 0; d < 4; d++) { if (!king && ((side === 1) !== (d >= 2))) continue; const t = NI[i * 4 + d]; if (t >= 0 && !((occ >>> t) & 1)) mob++; }
      v += mob * 2;
      sc += side === p ? v : -v;
    }
    // endgame: the side ahead wants pieces off and its kings close to the enemy
    const n1 = popc(P1), n2 = popc(P2), me = p === 1 ? n1 : n2, op = p === 1 ? n2 : n1;
    if (me + op <= 8 && me !== op) sc += (me > op ? 1 : -1) * (24 - 3 * (me + op));
    return sc;
  }
  function popc(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
  const FT_BITS = 20, FT_MASK = (1 << FT_BITS) - 1;
  const ftK = new Int32Array(1 << FT_BITS), ftV = new Int16Array(1 << FT_BITS), ftD = new Int8Array(1 << FT_BITS), ftF = new Uint8Array(1 << FT_BITS), ftM = new Int16Array(1 << FT_BITS);
  const HISTF = new Int32Array(2 * 32 * 32), KILF = new Int16Array(MAXPLY);
  const LINE = new Float64Array(MAXPLY + 2);
  let hist0 = null;
  function nmF(p, depth, alpha, beta, np, ply) {
    if ((++nodes & 2047) === 0 && Date.now() > deadline) aborted = true;
    if (aborted) return 0;
    if (np >= 80) return 0;
    if (np > 0 && ply > 0) {   // only king moves since the last irreversible move: repetitions are possible
      const ok = oldKey(p);
      for (let j = ply - 2; j >= Math.max(0, ply - np); j -= 2) if (LINE[j] === ok) return 0;
      if ((hist0.get(ok) || 0) >= 2) return 0;   // same rule as the page: third time = draw
      LINE[ply] = ok;
    } else LINE[ply] = -1;
    let n = genF(p, ply);
    const caps = n < 0; if (caps) n = -n;
    if (!n) return -MATE + ply;
    if (depth <= 0 && !caps) return evalF(p);
    if (ply >= MAXPLY - 2) return evalF(p);
    const h1 = hashF(p), h2 = hash2F(p), ti = h1 & FT_MASK;
    let tm = -1;
    if (ftK[ti] === h2) {
      tm = ftM[ti];
      if (ftD[ti] >= depth && depth > 0) { const v = ftV[ti], fl = ftF[ti]; if (fl === 0 || (fl === 1 && v >= beta) || (fl === 2 && v <= alpha)) return v; }
    }
    const base = ply * MAXM, hb = p === 1 ? 0 : 1024;
    for (let i = 0; i < n; i++) {
      const k = base + i, f = MF[k], t = MT[k], code = f * 32 + t;
      let s = 0;
      if (code === tm) s = 1 << 28;
      else if (caps) s = (popc(MC[k]) << 20) + (MP[k] << 19);
      else { if (MP[k]) s += 1 << 22; if (code === KILF[ply]) s += 1 << 21; s += Math.min(HISTF[hb + code], (1 << 20) - 1); }
      MS[k] = s;
    }
    const a0 = alpha; let best = -INF, bestCode = -1;
    for (let i = 0; i < n; i++) {
      let bi = i; for (let j = i + 1; j < n; j++) if (MS[base + j] > MS[base + bi]) bi = j;
      if (bi !== i) { const a = base + i, b2 = base + bi; let t;
        t = MF[a]; MF[a] = MF[b2]; MF[b2] = t; t = MT[a]; MT[a] = MT[b2]; MT[b2] = t; t = MC[a]; MC[a] = MC[b2]; MC[b2] = t; t = MP[a]; MP[a] = MP[b2]; MP[b2] = t; t = MS[a]; MS[a] = MS[b2]; MS[b2] = t; }
      const k = base + i, code = MF[k] * 32 + MT[k];
      const irrev = caps || !((KG >>> MF[k]) & 1);
      mkF(p, k, ply);
      const nd = depth > 0 ? depth - 1 : 0, cnp = irrev ? 0 : np + 1;
      let v;
      if (i === 0) v = -nmF(-p, nd, -beta, -alpha, cnp, ply + 1);
      else {
        v = -nmF(-p, nd, -alpha - 1, -alpha, cnp, ply + 1);
        if (!aborted && v > alpha && v < beta) v = -nmF(-p, nd, -beta, -alpha, cnp, ply + 1);
      }
      umkF(ply);
      if (aborted) return 0;
      if (v > best) { best = v; bestCode = code; if (v > alpha) { alpha = v; if (alpha >= beta) { if (!caps) { KILF[ply] = code; HISTF[hb + code] += depth * depth; } break; } } }
    }
    if (depth > 0 && Math.abs(best) < MATE - 500) { ftK[ti] = h2; ftV[ti] = best; ftD[ti] = depth; ftM[ti] = bestCode; ftF[ti] = best >= beta ? 1 : best <= a0 ? 2 : 0; }
    return best;
  }
  function loadF(b) { P1 = P2 = KG = 0; SQ.forEach((s, i) => { const v = b[s]; if (v > 0) P1 |= 1 << i; else if (v < 0) P2 |= 1 << i; if (v === 2 || v === -2) KG |= 1 << i; }); }
  function searchFast(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false;
    const t0 = Date.now(); deadline = t0 + opt.time;
    hist0 = new Map(); for (const k of opt.rep || []) hist0.set(k, (hist0.get(k) || 0) + 1);
    const root = gen(b, p).list;
    if (!root.length) return { move: -1 };
    if (root.length === 1) return { move: root[0].path, forced: true, depth: 0 };
    const rootNp = opt.np | 0;
    HISTF.fill(0); KILF.fill(-1); ftK.fill(0);
    let items = root.map(x => ({ x, s: 0 })), fin = null, depthDone = 0;
    for (let d = 1; d <= opt.maxDepth; d++) {
      let alpha = -INF, first = true;
      for (const it of items) {
        const x = it.x, cnp = x.cap || x.man ? 0 : rootNp + 1;
        loadF(x.b); LINE[0] = key(b, p);
        let v;
        if (first) v = -nmF(-p, d - 1, -INF, INF, cnp, 1);
        else { v = -nmF(-p, d - 1, -alpha - 1, -alpha, cnp, 1); if (!aborted && v > alpha) { loadF(x.b); v = -nmF(-p, d - 1, -INF, -alpha, cnp, 1); } }
        if (aborted) break;
        it.s = first || v > alpha ? v : alpha - 1; if (v > alpha) alpha = v; first = false;
      }
      if (aborted) break;
      items = items.slice().sort((a, c) => c.s - a.s);
      fin = items; depthDone = d;
      if (Math.abs(items[0].s) >= MATE - 500 || Date.now() - t0 > opt.time * 0.5) break;
    }
    if (!fin) return { move: root[0].path, depth: 0, nodes };
    return { move: fin[0].x.path, score: fin[0].s, depth: depthDone, nodes };
  }

  return { newBoard, gen, moves, applyMove, key, outcome, count, evaluate, search: (a, p, o) => o.fast ? searchFast(a, p, o) : search(a, p, o) };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '150', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, maxDepth: 30, fast: 1 };
const EASY = { time: 300, maxDepth: 2, noise: 90 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

function choose(who, b, p, rep, np) {
  if (who.kind === 'random') { const L = NEW.gen(b, p).list; return L[Math.random() * L.length | 0].path; }
  const r = who.E.search(Array.from(b), p, { ...who.opt, rep, np });
  return r.move;
}
// returns +1 if the first mover (black, 1) wins, -1 if it loses, 0 for a draw
function game(first, second) {
  let b = NEW.newBoard(); let p = 1, np = 0; const rep = [];
  for (let plies = 0; plies < 400; plies++) {
    const out = NEW.outcome(b, p, np, rep);
    if (out.over) return out.winner === 0 ? 0 : out.winner;
    rep.push(NEW.key(b, p));
    const path = choose(p === 1 ? first : second, b, p, rep, np);
    const x = NEW.gen(b, p).list.find(y => y.path.length === path.length && y.path.every((v, i) => v === path[i]));
    const man = Math.abs(b[path[0]]) === 1;
    np = (x.path.length > 2 || man) ? 0 : np + 1;
    b = Int8Array.from(x.b); p = -p;
  }
  return 0;
}

let w = 0, d = 0, l = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const newIsFirst = i % 2 === 0;
  const r = newIsFirst ? game(NEWSIDE, OTHER) : -game(OTHER, NEWSIDE);
  if (r > 0) w++; else if (r === 0) d++; else l++;
}
console.log(`checkers NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${(100 * w / N).toFixed(1)}%), ${((Date.now() - t0) / 1000).toFixed(0)}s`);
