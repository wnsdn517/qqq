// Arena for the 아택스 AI (node, no deps). Usage:
//   node tools/ataxx-arena.mjs [games=100] [ms=150] [opp=random|easy|old]
// NEW = the engine in web/ataxx.html, played at 'hard' with a per-move budget of `ms` (the page uses 3800 ms).
// opp: random | easy (the page's easy level) | old (the pre-change engine, kept verbatim below as OLD_SRC).
// Sides alternate each game; a side with no move passes; the game ends when a side is wiped out, the board
// fills, or 200 plies pass (then the piece count decides). Prints W-D-L and the mean piece difference.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'ataxx.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/ataxx.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/ataxx.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  // squares 0..48 (row = s / 7, col = s % 7); moves are [from, to]
  const DIST = new Uint8Array(49 * 49);
  const NB1 = [], NB2 = [];   // Chebyshev distance 1 and exactly 2
  for (let s = 0; s < 49; s++) {
    const r = s / 7 | 0, c = s % 7, a = [], b2 = [];
    for (let rr = 0; rr < 7; rr++) for (let cc = 0; cc < 7; cc++) {
      const d = Math.max(Math.abs(rr - r), Math.abs(cc - c)), t = rr * 7 + cc;
      DIST[s * 49 + t] = d;
      if (d === 1) a.push(t); else if (d === 2) b2.push(t);
    }
    NB1.push(a); NB2.push(b2);
  }
  const stk = new Uint8Array(4096); let sp = 0;
  let nodes = 0, deadline = 0, aborted = false;

  function newBoard() { const b = new Int8Array(49); b[0] = b[48] = 1; b[6] = b[42] = -1; return b; }
  function kind(b, f, t, p) {   // 0 illegal, 1 clone, 2 jump
    if (!(f >= 0 && f < 49 && t >= 0 && t < 49) || b[f] !== p || b[t] !== 0) return 0;
    const d = DIST[f * 49 + t]; return d === 1 ? 1 : d === 2 ? 2 : 0;
  }
  // legal moves: one clone per destination (its source does not change the result), every jump
  function gen(b, p) {
    const out = [], seen = new Uint8Array(49);
    for (let f = 0; f < 49; f++) {
      if (b[f] !== p) continue;
      for (const t of NB1[f]) if (!b[t] && !seen[t]) { seen[t] = 1; out.push([f, t]); }
      for (const t of NB2[f]) if (!b[t]) out.push([f, t]);
    }
    return out;
  }
  function targets(b, f, p) {   // for the UI: clone and jump destinations of one piece
    const clone = [], jump = [];
    if (b[f] === p) { for (const t of NB1[f]) if (!b[t]) clone.push(t); for (const t of NB2[f]) if (!b[t]) jump.push(t); }
    return { clone, jump };
  }
  function flipsOf(b, t, p) { const out = []; for (const n of NB1[t]) if (b[n] === -p) out.push(n); return out; }
  function apply(b, f, t, p) {   // assumes a legal move; returns converted squares
    if (DIST[f * 49 + t] === 2) b[f] = 0;
    b[t] = p;
    const fl = flipsOf(b, t, p); for (const n of fl) b[n] = p;
    return fl;
  }
  function count(b, p) { let n = 0; for (let i = 0; i < 49; i++) if (b[i] === p) n++; return n; }
  function isOver(b) {
    let r = 0, k = 0, e = 0;
    for (let i = 0; i < 49; i++) { if (b[i] === 1) r++; else if (b[i] === -1) k++; else e++; }
    return !e || !r || !k;
  }
  function final(b, p) { const d = count(b, p) - count(b, -p); return d > 0 ? 1000 + d : d < 0 ? -1000 + d : 0; }
  function evaluate(b, p) { return (count(b, p) - count(b, -p)) + 0.1 * (gen(b, p).length - gen(b, -p).length); }

  function make(b, f, t, p) {   // in-place, returns number of converted pieces (for unmake)
    if (DIST[f * 49 + t] === 2) b[f] = 0;
    b[t] = p; let n = 0;
    for (const x of NB1[t]) if (b[x] === -p) { b[x] = p; stk[sp++] = x; n++; }
    return n;
  }
  function unmake(b, f, t, p, n) {
    for (let i = 0; i < n; i++) b[stk[--sp]] = -p;
    b[t] = 0; if (DIST[f * 49 + t] === 2) b[f] = p;
  }
  // move ordering: converted pieces + 1 for a clone, minus a penalty for a jump that leaves a hole among own pieces
  function order(b, ms, p) {
    const sc = ms.map(([f, t]) => {
      let v = 0; for (const x of NB1[t]) if (b[x] === -p) v++;
      if (DIST[f * 49 + t] === 1) return v + 1;
      let own = 0; for (const x of NB1[f]) if (b[x] === p) own++;
      return v - Math.max(0, own - 2) * 0.5;
    });
    const idx = sc.map((_, i) => i).sort((a, c) => sc[c] - sc[a]);
    const cp = idx.map(i => ms[i]);
    for (let i = 0; i < ms.length; i++) ms[i] = cp[i];
  }

  function negamax(b, p, depth, alpha, beta, passed) {
    if ((++nodes & 511) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    if (isOver(b)) return final(b, p);
    if (depth <= 0) return evaluate(b, p);
    const ms = gen(b, p);
    if (!ms.length) return passed ? final(b, p) : -negamax(b, -p, depth, -beta, -alpha, true);
    order(b, ms, p);
    let best = -1e9;
    for (const [f, t] of ms) {
      const n = make(b, f, t, p);
      const v = -negamax(b, -p, depth - 1, -beta, -alpha, false);
      unmake(b, f, t, p, n);
      if (aborted) return 0;
      if (v > best) { best = v; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    return best;
  }

  // ---------- strong search (normal / hard) ----------
  // Typed neighbour tables, incremental Zobrist hash and piece counts, make/unmake without allocation.
  const N1S = new Int16Array(50), N2S = new Int16Array(50), N1L = [], N2L = [];
  for (let s = 0; s < 49; s++) { N1S[s] = N1L.length; N2S[s] = N2L.length; for (const t of NB1[s]) N1L.push(t); for (const t of NB2[s]) N2L.push(t); }
  N1S[49] = N1L.length; N2S[49] = N2L.length;
  const N1F = Int8Array.from(N1L), N2F = Int8Array.from(N2L);
  let seed = 0x2545F491;
  const rnd32 = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const ZH = new Int32Array(98), ZL = new Int32Array(98);   // index s*2 + (p === 1 ? 0 : 1)
  for (let i = 0; i < 98; i++) { ZH[i] = rnd32(); ZL[i] = rnd32(); }
  const SIDEH = rnd32(), SIDEL = rnd32();
  const TBITS = 20, TSIZE = 1 << TBITS, TMASK = TSIZE - 1;
  const TK = new Int32Array(TSIZE), TL = new Int32Array(TSIZE), TV = new Int32Array(TSIZE), TM = new Int16Array(TSIZE), TD = new Int8Array(TSIZE), TF = new Int8Array(TSIZE);
  const WINV = 100000, MAXP = 64;
  const MB = [], MS = [];
  for (let i = 0; i < MAXP; i++) { MB.push(new Int16Array(256)); MS.push(new Int32Array(256)); }
  const HIST = new Int32Array(2 * 49 * 49), KIL = new Int16Array(MAXP);
  const PH = new Int32Array(MAXP + 2), PL = new Int32Array(MAXP + 2), PT = new Int8Array(MAXP + 2);  // search line: position keys and piece totals
  const SEEN = new Int32Array(49); let seenGen = 0;
  let zh = 0, zl = 0, cP = 0, cM = 0, repHits = 0, repN = 0, rootTotal = 0, SW = null;
  const REPH = new Int32Array(512), REPL = new Int32Array(512);
  const SWDEF = { safe: 20, gain: 70, front: 0 };

  function zx(s, p) { const i = s * 2 + (p === 1 ? 0 : 1); zh ^= ZH[i]; zl ^= ZL[i]; }
  function mk(b, f, t, p) {
    if (DIST[f * 49 + t] === 2) { b[f] = 0; zx(f, p); } else { if (p === 1) cP++; else cM++; }
    b[t] = p; zx(t, p);
    let n = 0; const e = N1S[t + 1];
    for (let i = N1S[t]; i < e; i++) { const x = N1F[i]; if (b[x] === -p) { b[x] = p; zx(x, -p); zx(x, p); stk[sp++] = x; n++; } }
    if (p === 1) { cP += n; cM -= n; } else { cM += n; cP -= n; }
    return n;
  }
  function umk(b, f, t, p, n) {
    for (let i = 0; i < n; i++) { const x = stk[--sp]; b[x] = -p; zx(x, p); zx(x, -p); }
    if (p === 1) { cP -= n; cM += n; } else { cM -= n; cP += n; }
    b[t] = 0; zx(t, p);
    if (DIST[f * 49 + t] === 2) { b[f] = p; zx(f, p); } else { if (p === 1) cP--; else cM--; }
  }
  // moves for p into MB[ply] (code f*64+t, one clone per destination); returns count
  function gen2(b, p, ply) {
    const M = MB[ply]; let n = 0; seenGen++;
    for (let f = 0; f < 49; f++) {
      if (b[f] !== p) continue;
      let e = N1S[f + 1];
      for (let i = N1S[f]; i < e; i++) { const t = N1F[i]; if (b[t] === 0 && SEEN[t] !== seenGen) { SEEN[t] = seenGen; M[n++] = f * 64 + t; } }
      e = N2S[f + 1];
      for (let i = N2S[f]; i < e; i++) { const t = N2F[i]; if (b[t] === 0) M[n++] = f * 64 + t; }
    }
    return n;
  }
  function canMove(b, p) {
    for (let f = 0; f < 49; f++) {
      if (b[f] !== p) continue;
      let e = N1S[f + 1]; for (let i = N1S[f]; i < e; i++) if (b[N1F[i]] === 0) return true;
      e = N2S[f + 1]; for (let i = N2S[f]; i < e; i++) if (b[N2F[i]] === 0) return true;
    }
    return false;
  }
  function finalV(p, ply) { const d = p === 1 ? cP - cM : cM - cP; return d > 0 ? WINV - ply + d : d < 0 ? -WINV + ply + d : 0; }
  // static evaluation for p to move (integers, 100 = one piece): material, pieces that can never be
  // flipped again (no empty neighbour), and the best immediate gain the side to move has (its tempo)
  function eval3(b, p) {
    let safeP = 0, safeO = 0, gainP = 0, gainO = 0;
    for (let s = 0; s < 49; s++) {
      const v = b[s], e1 = N1S[s + 1];
      if (v !== 0) {
        let open = false;
        for (let i = N1S[s]; i < e1; i++) if (b[N1F[i]] === 0) { open = true; break; }
        if (!open) { if (v === p) safeP++; else safeO++; }
        continue;
      }
      let a = 0, o = 0;
      for (let i = N1S[s]; i < e1; i++) { const x = b[N1F[i]]; if (x === p) a++; else if (x === -p) o++; }
      // gain for p landing here, in half pieces: o flips, plus the new piece for a clone, minus a little for a jump's hole
      if (SW.front && a > 0) {   // the opponent's best landing (it moves after our reply): our pieces it would flip
        let g = 2 * a + (o > 0 ? 2 : -1), ok = o > 0;
        if (!ok) { const e2 = N2S[s + 1]; for (let i = N2S[s]; i < e2; i++) if (b[N2F[i]] === -p) { ok = true; break; } }
        if (ok && g > gainO) gainO = g;
      }
      if (o === 0) continue;
      let g = 2 * o + 2;
      if (a === 0) {
        g = 2 * o - 1; let jp = false; const e2 = N2S[s + 1];
        for (let i = N2S[s]; i < e2; i++) if (b[N2F[i]] === p) { jp = true; break; }
        if (!jp) continue;
      }
      if (g > gainP) gainP = g;
    }
    const mat = p === 1 ? cP - cM : cM - cP;
    return 100 * mat + SW.safe * (safeP - safeO) + ((SW.gain * gainP) >> 1) - ((SW.front * gainO) >> 1);
  }
  function isRep(ply, kh, kl) {
    // the piece total never falls (a clone adds one, jumps, flips and passes keep it), so only positions
    // with the same total can repeat: walk the line back while the total is unchanged
    const tot = cP + cM;
    for (let i = ply - 1; i >= 0 && PT[i] === tot; i--) if (PH[i] === kh && PL[i] === kl) return true;
    if (tot !== rootTotal) return false;
    for (let i = 0; i < repN; i++) if (REPH[i] === kh && REPL[i] === kl) return true;
    return false;
  }
  function nm3(b, p, depth, alpha, beta, ply, passed) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) aborted = true;
    if (aborted) return 0;
    if (cP === 0 || cM === 0 || cP + cM === 49) return finalV(p, ply);
    const kh = p === 1 ? zh : zh ^ SIDEH, kl = p === 1 ? zl : zl ^ SIDEL;
    if (ply > 0 && isRep(ply, kh, kl)) { repHits++; return 0; }
    PH[ply] = kh; PL[ply] = kl; PT[ply] = cP + cM;
    if (depth <= 0 || ply >= MAXP - 2) return eval3(b, p);
    const ti = kl & TMASK, a0 = alpha;
    let ttMove = -1;
    if (TK[ti] === kh && TL[ti] === kl) {
      ttMove = TM[ti];
      if (TD[ti] >= depth) {
        const v = TV[ti], fl = TF[ti];
        if (fl === 0) return v;
        if (fl === 1 && v >= beta) return v;
        if (fl === 2 && v <= alpha) return v;
      }
    }
    const n = gen2(b, p, ply);
    if (!n) {   // page rule: a side with no move ends the game and the empty squares go to the other side
      if (!canMove(b, -p)) return finalV(p, ply);
      const e = 49 - cP - cM, mat = (p === 1 ? cP - cM : cM - cP) - e;
      return mat > 0 ? WINV - ply + mat : mat < 0 ? -WINV + ply + mat : 0;
    }
    const M = MB[ply], S = MS[ply], hb = p === 1 ? 0 : 2401, kil = KIL[ply];
    for (let i = 0; i < n; i++) {
      const m = M[i], f = m >> 6, t = m & 63;
      let fl = 0; const e = N1S[t + 1];
      for (let j = N1S[t]; j < e; j++) if (b[N1F[j]] === -p) fl++;
      let sc;
      if (m === ttMove) sc = 1 << 29;
      else {
        if (DIST[f * 49 + t] === 1) sc = (fl * 2 + 2) << 16;
        else { let own = 0; const e1 = N1S[f + 1]; for (let j = N1S[f]; j < e1; j++) if (b[N1F[j]] === p) own++; sc = (fl * 2 - (own > 2 ? own - 2 : 0) + 8) << 15; }
        if (m === kil) sc += 1 << 20;
        sc += HIST[hb + f * 49 + t] > 32767 ? 32767 : HIST[hb + f * 49 + t];
      }
      S[i] = sc;
    }
    const rep0 = repHits;
    let best = -Infinity, bestM = M[0];
    for (let i = 0; i < n; i++) {
      let bi = i; for (let j = i + 1; j < n; j++) if (S[j] > S[bi]) bi = j;
      const m = M[bi]; M[bi] = M[i]; M[i] = m; const ts = S[bi]; S[bi] = S[i]; S[i] = ts;
      const f = m >> 6, t = m & 63;
      let red = 0;
      if (i > 0 && (SW.jp || SW.lmr)) {
        const jump = DIST[f * 49 + t] === 2;
        let fl = 0; const e = N1S[t + 1];
        for (let j = N1S[t]; j < e; j++) if (b[N1F[j]] === -p) fl++;
        // a jump that takes nothing right before the horizon is (almost) never the best move
        if (SW.jp && jump && fl === 0 && depth <= SW.jp) continue;
        // late moves that take little are searched one ply shallower first
        if (SW.lmr && depth >= 3 && i >= SW.lmr && (jump || fl === 0)) red = 1;
      }
      const fn = mk(b, f, t, p);
      let v;
      if (i === 0) v = -nm3(b, -p, depth - 1, -beta, -alpha, ply + 1, false);
      else {
        v = -nm3(b, -p, depth - 1 - red, -alpha - 1, -alpha, ply + 1, false);
        if (!aborted && red && v > alpha) v = -nm3(b, -p, depth - 1, -alpha - 1, -alpha, ply + 1, false);
        if (!aborted && v > alpha && v < beta) v = -nm3(b, -p, depth - 1, -beta, -alpha, ply + 1, false);
      }
      umk(b, f, t, p, fn);
      if (aborted) return 0;
      if (v > best) {
        best = v; bestM = m;
        if (v > alpha) {
          alpha = v;
          if (alpha >= beta) { KIL[ply] = m; HIST[hb + f * 49 + t] += depth * depth; break; }
        }
      }
    }
    if (repHits === rep0) {
      TK[ti] = kh; TL[ti] = kl; TV[ti] = best; TM[ti] = bestM; TD[ti] = depth;
      TF[ti] = best <= a0 ? 2 : best >= beta ? 1 : 0;
    }
    return best;
  }
  function parseKey(k) {   // page key: 49 chars x/o/. then side x/o
    zh = 0; zl = 0; let tot = 0;
    for (let s = 0; s < 49; s++) { const c = k[s]; if (c === 'x') { zx(s, 1); tot++; } else if (c === 'o') { zx(s, -1); tot++; } }
    if (k[49] === 'o') { zh ^= SIDEH; zl ^= SIDEL; }
    return tot;
  }
  function searchStrong(b, p, opt, ms) {
    SW = Object.assign({}, SWDEF, opt.ev || {});
    // game history (positions with the same piece total as now are the only ones that can recur)
    repN = 0; repHits = 0;
    let tot0 = 0; for (let s = 0; s < 49; s++) if (b[s]) tot0++;
    if (opt.history) for (const k of opt.history) {
      if (typeof k !== 'string' || k.length < 50) continue;
      if (parseKey(k) !== tot0 || repN >= 512) continue;
      REPH[repN] = zh; REPL[repN] = zl; repN++;
    }
    zh = 0; zl = 0; cP = 0; cM = 0; rootTotal = tot0;
    for (let s = 0; s < 49; s++) { if (b[s] === 1) { zx(s, 1); cP++; } else if (b[s] === -1) { zx(s, -1); cM++; } }
    HIST.fill(0); KIL.fill(-1); TK.fill(0); TL.fill(0);
    const rh = p === 1 ? zh : zh ^ SIDEH, rl = p === 1 ? zl : zl ^ SIDEL;
    PH[0] = rh; PL[0] = rl; PT[0] = tot0;
    const n = ms.length, codes = ms.map(([f, t]) => f * 64 + t);
    const pre = codes.map(m => { const f = m >> 6, t = m & 63; let fl = 0; for (const x of NB1[t]) if (b[x] === -p) fl++; return DIST[f * 49 + t] === 1 ? fl * 2 + 2 : fl * 2; });
    let order = codes.map((m, i) => i).sort((x, y) => pre[y] - pre[x]).map(i => codes[i]);
    let best = order[0], bestV = 0, done = 0;
    const maxD = Math.min(opt.maxDepth || 60, 60);
    for (let d = 1; d <= maxD; d++) {
      let alpha = -Infinity, cur = -1, curV = -Infinity;
      for (let i = 0; i < n; i++) {
        const m = order[i], f = m >> 6, t = m & 63;
        const fn = mk(b, f, t, p);
        let v;
        if (i === 0) v = -nm3(b, -p, d - 1, -Infinity, Infinity, 1, false);
        else {
          v = -nm3(b, -p, d - 1, -alpha - 1, -alpha, 1, false);
          if (!aborted && v > alpha) v = -nm3(b, -p, d - 1, -Infinity, -alpha, 1, false);
        }
        umk(b, f, t, p, fn);
        if (aborted) break;
        if (v > curV) { curV = v; cur = m; if (v > alpha) alpha = v; }
      }
      if (cur !== -1 && (!aborted || cur !== order[0])) { best = cur; bestV = curV; }
      if (aborted) break;
      done = d;
      order = [cur, ...order.filter(x => x !== cur)];
      if (Math.abs(bestV) >= WINV - 1000) break;
      if (Date.now() > deadline) break;
    }
    return { move: [best >> 6, best & 63], score: bestV, depth: done, nodes };
  }

  function search(arr, p, opt) {
    const b = Int8Array.from(arr); nodes = 0; aborted = false; sp = 0;
    const t0 = Date.now(); deadline = t0 + opt.time;
    const ms = gen(b, p);
    if (!ms.length) return { move: null, depth: 0 };
    if (ms.length === 1) return { move: ms[0], depth: 0, forced: true };
    if (!opt.noise) return searchStrong(b, p, opt, ms);
    order(b, ms, p);
    if (opt.noise) {   // weak level: shallow look plus random noise
      let best = ms[0], bestV = -1e9;
      for (const [f, t] of ms) {
        const n = make(b, f, t, p);
        const v = -negamax(b, -p, opt.maxDepth - 1, -1e9, 1e9, false) + (Math.random() * 2 - 1) * opt.noise;
        unmake(b, f, t, p, n);
        if (v > bestV) { bestV = v; best = [f, t]; }
      }
      return { move: best, depth: opt.maxDepth, nodes };
    }
    // iterative deepening; a search cut off by the clock keeps the last finished depth
    let best = ms[0], bestV = -1e9, done = 0;
    for (let d = 1; d <= opt.maxDepth; d++) {
      let alpha = -1e9, cur = null, curV = -1e9;
      for (const [f, t] of ms) {
        const n = make(b, f, t, p);
        const v = -negamax(b, -p, d - 1, -1e9, -alpha, false);
        unmake(b, f, t, p, n);
        if (aborted) break;
        if (v > curV) { curV = v; cur = [f, t]; if (v > alpha) alpha = v; }
      }
      if (aborted) break;
      best = cur; bestV = curV; done = d;
      const i = ms.findIndex(m => m[0] === cur[0] && m[1] === cur[1]);
      ms.unshift(ms.splice(i, 1)[0]);
      if (Math.abs(bestV) >= 1000) break;   // forced result found
    }
    return { move: best, score: bestV, depth: done, nodes };
  }
  return { newBoard, gen, kind, apply, targets, count, isOver, search };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '150', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, ev: { jp: 1, lmr: 4 } };
const EASY = { time: 1000, maxDepth: 1, noise: 2 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

// legal moves are rule-based and identical in every engine version, so NEW's generator is used for all
function choose(who, b, p) {
  if (who.kind === 'random') { const ms = NEW.gen(b, p); return ms[Math.random() * ms.length | 0]; }
  const r = who.E.search(Array.from(b), p, who.opt);
  return r.move;
}
function game(red, blue) {   // returns piece difference red - blue
  const b = NEW.newBoard(); let p = 1, passes = 0, plies = 0;
  while (!NEW.isOver(b) && plies < 200) {
    const ms = NEW.gen(b, p);
    if (!ms.length) { if (++passes === 2) break; p = -p; continue; }
    passes = 0;
    const [f, t] = choose(p === 1 ? red : blue, b, p);
    NEW.apply(b, f, t, p); p = -p; plies++;
  }
  return NEW.count(b, 1) - NEW.count(b, -1);
}

let w = 0, d = 0, l = 0, sum = 0;
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const newIsRed = i % 2 === 0;
  const diff = newIsRed ? game(NEWSIDE, OTHER) : -game(OTHER, NEWSIDE);
  sum += diff;
  if (diff > 0) w++; else if (diff === 0) d++; else l++;
}
console.log(`ataxx NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${(100 * w / N).toFixed(1)}%), mean piece diff ${(sum / N).toFixed(1)}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
