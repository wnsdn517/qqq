// tq-code: compact Quoridor game record (ours). Much shorter than qf-code.
//   node tools/tq-code.mjs encode <moves...> [--end goal|resign|timeout|illegal|error|draw|adjudicated|open] [--loser 0|1]
//   node tools/tq-code.mjs decode <code>
//   node tools/tq-code.mjs from-qf <qf-code>          (qf-code record -> tq-code)
//   node tools/tq-code.mjs bench <games.jsonl> [N]     (size vs qf-code, round-trip check)
// How: every move is coded as its index among the LEGAL moves of the position, with an arithmetic coder whose
// probabilities come from a fixed rule model (pawn steps that shorten the path are likely, walls that lengthen the
// opponent's path / sit near the opponent / lean on other walls are likely; pawn vs wall odds depend on the race). Side to move is implicit. A game that
// ends at the goal needs no length and no winner. Optional per-ply streams (adaptive models): eval (P first player
// wins, 1/64 steps, per mover, null allowed), think time and search nodes (half-octave buckets, 0 = none), and a
// free UTF-8 meta string.
// Games the model finds strange (aimless walls, shuffling) are coded flat instead (pawn-or-wall, then uniform
// within), chosen when shorter (first bit), so a code is never much longer than qf-code. Base64url text, trailing zero bits dropped. Encoder and decoder run the same deterministic integer model.
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const COLS = 'abcdefghi';
export const ENDS = ['goal', 'open', 'resign', 'timeout', 'illegal', 'error', 'draw', 'adjudicated'];
// a code is decoded in time proportional to its length: longer records (or a crafted length) are refused
const MAX_PLIES = 1000, MAX_META = 4096;
const END_W = [40, 3, 3, 1, 1, 1, 1, 1];

// ---------- rules ----------
// cells r,c 0..8 (r=0 is row 1, first player's start; first player goes to r=8). wall slots r,c 0..7:
// h(r,c) blocks r<->r+1 at cols c,c+1; v(r,c) blocks c<->c+1 at rows r,r+1.
function newState(first = 0) { return { p: [[0, 4], [8, 4]], H: new Uint8Array(64), V: new Uint8Array(64), left: [10, 10], turn: first, prev1: null, prev2: null }; }
const goalRow = pl => (pl === 0 ? 8 : 0);
function blocked(s, r, c, dr, dc) {
  if (dr === 1) return r >= 8 || (c < 8 && s.H[r * 8 + c]) || (c > 0 && s.H[r * 8 + c - 1]);
  if (dr === -1) return r <= 0 || blocked(s, r - 1, c, 1, 0);
  if (dc === 1) return c >= 8 || (r < 8 && s.V[r * 8 + c]) || (r > 0 && s.V[(r - 1) * 8 + c]);
  return c <= 0 || blocked(s, r, c - 1, 0, 1);
}
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function distField(s, pl) { // BFS from goal row; 99 = unreachable
  const d = new Uint8Array(81).fill(99), q = new Uint8Array(81); let h = 0, t = 0; const g = goalRow(pl);
  for (let c = 0; c < 9; c++) { d[g * 9 + c] = 0; q[t++] = g * 9 + c; }
  while (h < t) { const i = q[h++], r = (i / 9) | 0, c = i % 9;
    for (const [dr, dc] of DIR4) if (!blocked(s, r, c, dr, dc)) { const j = i + dr * 9 + dc; if (d[j] === 99) { d[j] = d[i] + 1; q[t++] = j; } } }
  return d;
}
function pawnMoves(s) {
  const me = s.p[s.turn], op = s.p[1 - s.turn], out = [];
  for (const [dr, dc] of DIR4) {
    if (blocked(s, me[0], me[1], dr, dc)) continue;
    const r = me[0] + dr, c = me[1] + dc;
    if (r !== op[0] || c !== op[1]) { out.push([r, c]); continue; }
    if (!blocked(s, r, c, dr, dc)) { out.push([r + dr, c + dc]); continue; }
    for (const [er, ec] of DIR4) if ((er !== 0) !== (dr !== 0) && !blocked(s, r, c, er, ec)) out.push([r + er, c + ec]);
  }
  const seen = new Set(); return out.filter(([r, c]) => !seen.has(r * 9 + c) && seen.add(r * 9 + c)).sort((a, b) => a[0] * 9 + a[1] - b[0] * 9 - b[1]);
}
const wallFree = (s, r, c, o) => o === 0
  ? !s.H[r * 8 + c] && !(c > 0 && s.H[r * 8 + c - 1]) && !(c < 7 && s.H[r * 8 + c + 1]) && !s.V[r * 8 + c]
  : !s.V[r * 8 + c] && !(r > 0 && s.V[(r - 1) * 8 + c]) && !(r < 7 && s.V[(r + 1) * 8 + c]) && !s.H[r * 8 + c];
// does wall (r,c,o) cut the step a->b (adjacent cells)?
function cuts(r, c, o, a, b) {
  const ar = (a / 9) | 0, ac = a % 9, br = (b / 9) | 0, bc = b % 9;
  if (o === 0) return ac === bc && Math.min(ar, br) === r && (ac === c || ac === c + 1);
  return ar === br && Math.min(ac, bc) === c && (ar === r || ar === r + 1);
}
function pathOf(s, pl, d) { // one shortest path (cell list) following the distance field
  let i = s.p[pl][0] * 9 + s.p[pl][1]; const path = [i];
  while (d[i] > 0 && d[i] < 99) { const r = (i / 9) | 0, c = i % 9;
    for (const [dr, dc] of DIR4) if (!blocked(s, r, c, dr, dc) && d[i + dr * 9 + dc] === d[i] - 1) { i += dr * 9 + dc; break; }
    path.push(i); }
  return path;
}
const pathCut = (path, r, c, o) => { for (let k = 1; k < path.length; k++) if (cuts(r, c, o, path[k - 1], path[k])) return true; return false; };

// ---------- model: legal moves with integer weights ----------
// Log-linear model: a move's weight is 2^(q/16) with q = OFF + sum of integer table terms (1/16-bit units),
// fitted on league games and baked as integers so that every decoder gets the same numbers.
// Pawn terms: step class (0 closer / 1 same / 2 farther) x race (opp dist - my dist, -3..3), my walls left,
// class x opponent walls left, class x "same direction as my last step". Wall terms: gain x opp proximity, own loss,
// my proximity, extension/touch/nearby walls, near the last walls of each side, race, orientation, my walls left.
// A goal-reaching step gets GOAL_W.
export let OFF = 130, TAB = [[1,3,11,13,6,9,9,6,3,-14,-7,-2,-2,1,4,-3,-4,-6,-5,-5,-1],[0,9,7,5,1,-1,-3,-3,-1,3,0],[17,13,15,6,-14,-13,4,8,6,-3,-18,-5],[24,28,-8,-7,-13,-7],[24,-11,-21,-19,-16,8,-22,-34,-34,-41,18,-6,-15,-17,-20,32,2,-7,-7,-9,47,12,4,4,0,51,29,20,6,2],[23,2,-12,-29],[5,0,-9,-13],[-12,-17,0,-11,0,22,0,0],[-18,-3,-4,9],[-11,-3,7,0,0,-1,-9],[-14,15,-29,12],[0,-9,-7,-5,-1,1,3,3,1,-3,0],[-14,0,-26,0,-12,2,3,6,4,10,3,6],[-12,6,-8,-3],[1,9,-9,3,-15,8,-20,7],[-30,1,-13,6,0,20]]; // fitted on 3000 league games: 2.23 bits/ply held out
const T_PCR = 0, T_PWL = 1, T_POW = 2, T_PDIR = 3, T_WGO = 4, T_WL = 5, T_WDM = 6, T_WT = 7, T_WLAST = 8, T_WRACE = 9, T_WORI = 10, T_WWL = 11,
  T_WCONN = 12, T_WOWN = 13, T_WFACE = 14, T_WDEF = 15;
const QMAX = 16 * 13, EXP2 = Array.from({ length: QMAX + 1 }, (_, i) => Math.round(2 ** (i / 16)));
const GOAL_W = 1 << 18;
const weightOf = f => { let q = OFF; for (const [t, i] of f) q += TAB[t][i]; return EXP2[Math.max(0, Math.min(QMAX, q))]; };
const cheb = (a, r, c) => a && a.wall ? Math.max(Math.abs(a.wall[0] - r), Math.abs(a.wall[1] - c)) : 99;

export function legalWeighted(s) {
  const me = s.turn, op = 1 - me, dm = distField(s, me), dop = distField(s, op);
  const my = s.p[me], cur = dm[my[0] * 9 + my[1]], out = [];
  const race = Math.max(-3, Math.min(3, dop[s.p[op][0] * 9 + s.p[op][1]] - cur)) + 3, owl = Math.min(3, s.left[op]);
  const lastStep = s.prev2 && s.prev2.pawn ? [s.prev2.pawn[0] - s.prev2.from[0], s.prev2.pawn[1] - s.prev2.from[1]] : null;
  for (const [r, c] of pawnMoves(s)) {
    const d = dm[r * 9 + c];
    const k = r === goalRow(me) ? 3 : d < cur ? 0 : d === cur ? 1 : 2;
    if (k === 3) { out.push({ m: COLS[c] + (r + 1), w: GOAL_W, pawn: [r, c], f: [] }); continue; }
    const same = lastStep && Math.sign(r - my[0]) === Math.sign(lastStep[0]) && Math.sign(c - my[1]) === Math.sign(lastStep[1]) ? 1 : 0;
    const f = [[T_PCR, k * 7 + race], [T_PWL, s.left[me]], [T_POW, k * 4 + owl], [T_PDIR, k * 2 + same]];
    out.push({ m: COLS[c] + (r + 1), w: weightOf(f), pawn: [r, c], f });
  }
  if (s.left[me] > 0) {
    const pm = pathOf(s, me, dm), po = pathOf(s, op, dop), opp = s.p[op], oD = dop[opp[0] * 9 + opp[1]];
    // lattice points (i = row boundary 0..9, j = col boundary 0..9) covered by walls, with owner bits
    const occ = new Uint8Array(100);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const h = s.H[r * 8 + c], v = s.V[r * 8 + c];
      if (h) for (let j = c; j <= c + 2; j++) occ[(r + 1) * 10 + j] |= h;
      if (v) for (let i = r; i <= r + 2; i++) occ[i * 10 + c + 1] |= v;
    }
    const cand = [], lossAt = new Int8Array(128).fill(-1); // slot o*64+r*8+c -> my path loss if a wall went there
    for (let o = 0; o < 2; o++) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (!wallFree(s, r, c, o)) continue;
      let gain = 0, loss = 0;
      const A = o ? s.V : s.H; A[r * 8 + c] = 1;
      if (pathCut(po, r, c, o)) { const d = distField(s, op)[opp[0] * 9 + opp[1]]; if (d >= 99) { A[r * 8 + c] = 0; continue; } gain = d - oD; }
      if (pathCut(pm, r, c, o)) { const d = distField(s, me)[my[0] * 9 + my[1]]; if (d >= 99) { A[r * 8 + c] = 0; continue; } loss = d - cur; }
      A[r * 8 + c] = 0;
      lossAt[o * 64 + r * 8 + c] = loss; cand.push([r, c, o, gain, loss]);
    }
    const L = (o, r, c) => (r < 0 || r > 7 || c < 0 || c > 7 ? -1 : lossAt[o * 64 + r * 8 + c]);
    const has = (A, r, c) => r >= 0 && r <= 7 && c >= 0 && c <= 7 && A[r * 8 + c];
    for (const [r, c, o, gain, loss] of cand) {
      const px = (p, cap) => Math.min(cap, (Math.max(Math.abs(2 * p[0] - 2 * r - 1), Math.abs(2 * p[1] - 2 * c - 1)) - 1) >> 1);
      let touch = 0, adj = 0;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr, cc = c + dc; if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
        if (s.H[rr * 8 + cc] || s.V[rr * 8 + cc]) { adj = 1; if (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) touch = 1; }
      }
      const ext = o === 0 ? has(s.H, r, c - 2) || has(s.H, r, c + 2) : has(s.V, r - 2, c) || has(s.V, r + 2, c);
      const lo = cheb(s.prev1, r, c) <= 2 ? 1 : 0, lm = cheb(s.prev2, r, c) <= 2 ? 1 : 0;
      // connection: end points touching a wall or the edge, middle point touched, any end at the edge
      const P = o === 0 ? [[r + 1, c], [r + 1, c + 1], [r + 1, c + 2]] : [[r, c + 1], [r + 1, c + 1], [r + 2, c + 1]];
      const edge = (i, j) => (o === 0 ? j === 0 || j === 9 : i === 0 || i === 9);
      let ends = 0, own = 0, isEdge = 0;
      for (const k of [0, 2]) { const [i, j] = P[k], m = occ[i * 10 + j]; if (m || edge(i, j)) ends++; if (edge(i, j)) isEdge = 1; own |= m; }
      const mid = occ[P[1][0] * 10 + P[1][1]]; own |= mid;
      const ownIdx = (own & (me + 1) ? 1 : 0) + (own & (op + 1) ? 2 : 0);
      // facing: a parallel wall one or two cells across (a corridor)
      let f1 = 0, f2 = 0;
      for (const d of [-1, 1]) for (const e of [-1, 0, 1]) {
        if (o === 0) { if (has(s.H, r + d, c + e)) f1 = 1; if (has(s.H, r + 2 * d, c + e)) f2 = 1; }
        else { if (has(s.V, r + e, c + d)) f1 = 1; if (has(s.V, r + e, c + 2 * d)) f2 = 1; }
      }
      // defence: this wall makes slots illegal that would have lengthened my path
      const blocked = o === 0 ? [L(0, r, c - 1), L(0, r, c + 1), L(1, r, c)] : [L(1, r - 1, c), L(1, r + 1, c), L(0, r, c)];
      const dl = Math.max(...blocked), def = dl >= 4 ? 2 : dl >= 2 ? 1 : 0;
      const f = [[T_WGO, Math.min(gain, 5) * 5 + px(opp, 4)], [T_WL, Math.min(loss, 3)], [T_WDM, px(my, 3)], [T_WT, (ext ? 4 : 0) + touch * 2 + adj],
        [T_WLAST, lo * 2 + lm], [T_WRACE, race], [T_WORI, o * 2 + (gain > 0 ? 1 : 0)], [T_WWL, s.left[me]],
        [T_WCONN, (ends * 2 + (mid ? 1 : 0)) * 2 + isEdge], [T_WOWN, ownIdx], [T_WFACE, (f1 * 2 + f2) * 2 + (gain > 0 ? 1 : 0)], [T_WDEF, def * 2 + (gain > 0 ? 1 : 0)]];
      out.push({ m: COLS[c] + (r + 1) + (o ? 'v' : 'h'), w: weightOf(f), wall: [r, c, o], f });
    }
  }
  return out;
}
export function apply(s, mv) {
  const rec = mv.pawn ? { pawn: mv.pawn, from: s.p[s.turn] } : { wall: mv.wall };
  if (mv.pawn) s.p[s.turn] = mv.pawn; else { (mv.wall[2] ? s.V : s.H)[mv.wall[0] * 8 + mv.wall[1]] = s.turn + 1; s.left[s.turn]--; }
  s.prev2 = s.prev1; s.prev1 = rec; s.turn ^= 1;
}
const atGoal = s => s.p[0][0] === 8 || s.p[1][0] === 0;

// ---------- arithmetic coder (32-bit, bitwise) ----------
const TOP = 2 ** 32, HALF = 2 ** 31, Q1 = 2 ** 30, Q3 = 3 * Q1;
function encoder() {
  let lo = 0, hi = TOP - 1, pend = 0; const bits = [];
  const out = b => { bits.push(b); for (; pend > 0; pend--) bits.push(1 - b); };
  return {
    put(cl, ch, tot) { const rg = hi - lo + 1; hi = lo + Math.floor(rg * ch / tot) - 1; lo = lo + Math.floor(rg * cl / tot);
      for (;;) { if (hi < HALF) out(0); else if (lo >= HALF) { out(1); lo -= HALF; hi -= HALF; }
        else if (lo >= Q1 && hi < Q3) { pend++; lo -= Q1; hi -= Q1; } else break;
        lo = 2 * lo; hi = 2 * hi + 1; } },
    finish() { pend++; out(lo < Q1 ? 0 : 1); while (bits.length && bits[bits.length - 1] === 0) bits.pop(); return bits; },
  };
}
function decoder(bits) {
  let lo = 0, hi = TOP - 1, v = 0, k = 0; const nb = () => (k < bits.length ? bits[k++] : (k++, 0));
  for (let i = 0; i < 32; i++) v = 2 * v + nb();
  return {
    get(tot) { const rg = hi - lo + 1; return Math.floor(((v - lo + 1) * tot - 1) / rg); },
    take(cl, ch, tot) { const rg = hi - lo + 1; hi = lo + Math.floor(rg * ch / tot) - 1; lo = lo + Math.floor(rg * cl / tot);
      for (;;) { if (hi < HALF) {} else if (lo >= HALF) { lo -= HALF; hi -= HALF; v -= HALF; }
        else if (lo >= Q1 && hi < Q3) { lo -= Q1; hi -= Q1; v -= Q1; } else break;
        lo = 2 * lo; hi = 2 * hi + 1; v = 2 * v + nb(); } },
  };
}
// symbol coding with a weight list
function putW(E, ws, i) { let cl = 0, t = 0; for (let k = 0; k < ws.length; k++) { if (k === i) cl = t; t += ws[k]; } E.put(cl, cl + ws[i], t); }
function getW(D, ws) { let t = 0; for (const w of ws) t += w; const x = D.get(t); let cl = 0;
  for (let k = 0; k < ws.length; k++) { if (x < cl + ws[k]) { D.take(cl, cl + ws[k], t); return k; } cl += ws[k]; } throw new Error('bad code'); }
const putBit = (E, b, p1 = 1, p0 = 1) => putW(E, [p0, p1], b ? 1 : 0), getBit = (D, p1 = 1, p0 = 1) => getW(D, [p0, p1]) === 1;
function putNum(E, n) { const b = (n + 1).toString(2); for (let i = 1; i < b.length; i++) putBit(E, 1); putBit(E, 0); for (let i = 1; i < b.length; i++) putBit(E, +b[i]); }
function getNum(D) { let k = 0; while (getBit(D)) k++; let v = 1; for (let i = 0; i < k; i++) v = 2 * v + (getBit(D) ? 1 : 0); return v - 1; }
function adaptive(n) { const f = new Array(n).fill(1); return { f, up(i) { f[i] += 24; if (f.reduce((a, b) => a + b) > 60000) for (let k = 0; k < n; k++) f[k] = (f[k] + 1) >> 1; } }; }
const zig = x => (x >= 0 ? 2 * x : -2 * x - 1), unzig = z => (z & 1 ? -(z + 1) / 2 : z / 2);
const lg = x => (x > 0 ? Math.min(31, Math.round(Math.log2(x) * 2)) : 0); // half-octave buckets
const unlg = b => (b > 0 ? Math.round(2 ** (b / 2)) : 0);

// ---------- game <-> code ----------
// game: { moves:[...], end:'goal'|..., loser:0|1|null, evals?:[P(first wins) per ply], ms?:[...], nodes?:[...], meta?:string }
// flat: pawn steps and walls get half the odds each, uniform inside the group (about qf-code's cost, a bit less)
const weights = (L, flat) => { if (!flat) return L.map(x => x.w); const np = L.filter(x => x.pawn).length, nw = L.length - np; return L.map(x => (x.pawn ? nw || 1 : np)); };
export function encode(game) { // the shorter of model coding and flat coding
  if (game.moves.length > MAX_PLIES) throw new Error(`record longer than ${MAX_PLIES} plies`);
  if (game.meta && new TextEncoder().encode(game.meta).length > MAX_META) throw new Error('note too long');
  const a = encodeWith(game, false), b = encodeWith(game, true);
  return b.length < a.length ? b : a;
}
function encodeWith(game, flat) {
  const E = encoder(), end = game.end ?? 'goal', ei = ENDS.indexOf(end);
  if (ei < 0) throw new Error('unknown end ' + end);
  const has = [game.evals, game.ms, game.nodes].map(a => Array.isArray(a) && a.length === game.moves.length);
  const meta = game.meta ? new TextEncoder().encode(game.meta) : null;
  putBit(E, flat, 1, 255); // 0: model coding; 1: flat coding
  putBit(E, game.first === 1, 1, 255); // who moves first: 0 = seat 0 (the default), 1 = seat 1
  putW(E, END_W, ei);
  for (const h of has) putBit(E, h, 1, 7);
  putBit(E, !!meta, 1, 7);
  if (end !== 'goal') { putNum(E, game.moves.length); if (end !== 'open' && end !== 'draw') putBit(E, game.loser === 1); }
  const s = newState(game.first === 1 ? 1 : 0), mEv = adaptive(130), mMs = adaptive(64), mNd = adaptive(64), pe = [32, 32];
  game.moves.forEach((m, k) => {
    const L = legalWeighted(s), i = L.findIndex(x => x.m === m);
    if (i < 0) throw new Error(`illegal move ${m} at ply ${k + 1}`);
    putW(E, weights(L, flat), i); apply(s, L[i]);
    if (has[0]) { const e = game.evals[k]; if (typeof e !== 'number') { putW(E, mEv.f, 129); mEv.up(129); }
      else { const q = Math.max(0, Math.min(64, Math.round(e * 64))), z = zig(q - pe[k & 1]); putW(E, mEv.f, z); mEv.up(z); pe[k & 1] = q; } }
    if (has[1]) { const b = lg(game.ms[k]); putW(E, mMs.f, b); mMs.up(b); }
    if (has[2]) { const b = lg(game.nodes[k]); putW(E, mNd.f, b); mNd.up(b); }
  });
  if (end === 'goal' && !atGoal(s)) throw new Error('end=goal but no pawn at goal');
  if (meta) { putNum(E, meta.length); for (const b of meta) putW(E, new Array(256).fill(1), b); }
  const bits = E.finish(); while (bits.length % 6) bits.push(0);
  let out = ''; for (let i = 0; i < bits.length; i += 6) out += B64[bits.slice(i, i + 6).reduce((a, b) => 2 * a + b, 0)];
  return out.replace(/A+$/, '') || 'A';
}
export function decode(code) {
  const bits = []; for (const ch of code.trim()) { const v = B64.indexOf(ch); if (v < 0) throw new Error('bad char ' + ch); for (let b = 5; b >= 0; b--) bits.push((v >> b) & 1); }
  const D = decoder(bits);
  const flat = getBit(D, 1, 255);
  const first = getBit(D, 1, 255) ? 1 : 0;
  const end = ENDS[getW(D, END_W)], has = [getBit(D, 1, 7), getBit(D, 1, 7), getBit(D, 1, 7)], hasMeta = getBit(D, 1, 7);
  let n = Infinity, loser = null;
  if (end !== 'goal') { n = getNum(D); if (n > MAX_PLIES) throw new Error(`record longer than ${MAX_PLIES} plies`); if (end !== 'open' && end !== 'draw') loser = getBit(D) ? 1 : 0; }
  const s = newState(first), g = { moves: [], end, loser, first }, mEv = adaptive(130), mMs = adaptive(64), mNd = adaptive(64), pe = [32, 32];
  if (has[0]) g.evals = []; if (has[1]) g.ms = []; if (has[2]) g.nodes = [];
  while (g.moves.length < Math.min(n, MAX_PLIES) && !(end === 'goal' && atGoal(s))) {
    if (atGoal(s)) throw new Error('moves after a pawn reached its goal');
    const L = legalWeighted(s), i = getW(D, weights(L, flat)); g.moves.push(L[i].m); apply(s, L[i]);
    if (has[0]) { const z = getW(D, mEv.f), k = g.moves.length - 1; mEv.up(z); if (z === 129) g.evals.push(null); else { pe[k & 1] += unzig(z); g.evals.push(pe[k & 1] / 64); } }
    if (has[1]) { const b = getW(D, mMs.f); mMs.up(b); g.ms.push(unlg(b)); }
    if (has[2]) { const b = getW(D, mNd.f); mNd.up(b); g.nodes.push(unlg(b)); }
  }
  if (end === 'goal' ? !atGoal(s) : g.moves.length !== n) throw new Error('record does not end as its code says');
  if (end === 'goal') g.loser = s.p[0][0] === 8 ? 1 : 0;
  if (hasMeta) { const len = getNum(D); if (len > MAX_META) throw new Error('note too long'); const b = new Uint8Array(len); for (let i = 0; i < len; i++) b[i] = getW(D, new Array(256).fill(1)); g.meta = new TextDecoder().decode(b); }
  return g;
}

// ---------- CLI ----------
const qfBits = moves => 12 + moves.reduce((a, m) => a + (/[hv]$/.test(m) ? 8 : 4), 0);
const LEAGUE_END = r => (/^goal/.test(r) ? 'goal' : /time/.test(r) ? 'timeout' : /illegal/.test(r) ? 'illegal' : /fail|error|crash/.test(r) ? 'error'
  : /resign/.test(r) ? 'resign' : /draw|cap/.test(r) ? 'draw' : /adjud/.test(r) ? 'adjudicated' : 'open');
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = k => { const i = rest.indexOf(k); return i < 0 ? undefined : rest.splice(i, 2)[1]; };
  if (cmd === 'encode') {
    const end = opt('--end'), loser = opt('--loser');
    console.log(encode({ moves: rest.join(' ').split(/\s+/).filter(Boolean), end: end ?? 'goal', loser: loser == null ? null : +loser }));
  } else if (cmd === 'decode') console.log(JSON.stringify(decode(rest[0])));
  else if (cmd === 'from-qf') {
    const { decode: qf } = await import('./qf-code.mjs'); const d = qf(rest[0]);
    if (!d.moves) throw new Error('qf-code holds no move record');
    let moves = d.moves; if (d.board && d.board.pawns.join() === 'e2,e9' && d.board.moveNumber <= 2) moves = ['e2', ...moves];
    const s = newState(); for (const m of moves) { const L = legalWeighted(s); apply(s, L.find(x => x.m === m)); }
    const code = encode({ moves, end: atGoal(s) ? 'goal' : 'open' });
    console.log(code, `(${code.length} chars vs qf ${rest[0].length})`);
  } else if (cmd === 'bench') {
    const lines = fs.readFileSync(rest[0], 'utf8').split('\n'), N = +(rest[1] ?? 2000);
    let n = 0, ours = 0, qf = 0, rich = 0, nrich = 0, plies = 0, bad = 0;
    for (const line of lines) {
      if (n >= N) break; let g; try { g = JSON.parse(line); } catch { continue; }
      const moves = (g.moves || '').split(' ').filter(Boolean); if (moves.length < 2) continue;
      const end = LEAGUE_END(g.reason || ''), game = { moves, end, loser: g.winner == null ? null : 1 - g.winner };
      try {
        const c = encode(game), back = decode(c);
        if (back.moves.join(' ') !== moves.join(' ')) { bad++; continue; }
        ours += c.length; qf += Math.ceil(qfBits(moves) / 6); plies += moves.length; n++;
        const ev = typeof g.evals === 'string' ? JSON.parse(g.evals) : g.evals, st = typeof g.stats === 'string' ? JSON.parse(g.stats) : g.stats;
        if (Array.isArray(ev) && ev.length === moves.length && true && Array.isArray(st) && st.length === moves.length) {
          const full = encode({ ...game, evals: ev, ms: st.map(x => x?.ms ?? 0), nodes: st.map(x => x?.n ?? 0) });
          const b2 = decode(full); if (b2.moves.join(' ') !== moves.join(' ')) bad++; else { rich += full.length; nrich++; }
        }
      } catch (e) { bad++; }
    }
    console.log(`games ${n}  plies/game ${(plies / n).toFixed(1)}  tq ${(ours / n).toFixed(1)} chars  qf ${(qf / n).toFixed(1)} chars  ratio ${(qf / ours).toFixed(2)}x  bits/ply ${(ours * 6 / plies).toFixed(2)}  failures ${bad}` + (nrich ? `  | with eval+time+nodes: ${(rich / nrich).toFixed(1)} chars (${nrich} games)` : ""));
  } else if (cmd === 'web') {
    // web/tq-code.js: this same model as a plain browser script (window.TqCode); regenerate after every change here
    const src = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('const B64 ='), src.indexOf('// ---------- CLI ----------')).replace(/^export /gm, '');
    const out = `// GENERATED by \`node tools/tq-code.mjs web\` from tools/tq-code.mjs. Do not edit by hand.\n` +
      `// tq-code for the game page: window.TqCode = { encode, decode, newState, ENDS }.\n(() => {\n${body}\nwindow.TqCode = { encode, decode, newState, ENDS };\n})();\n`;
    fs.writeFileSync(new URL('../web/tq-code.js', import.meta.url), out);
    console.log('wrote web/tq-code.js', out.length, 'bytes');
  } else console.log('usage: node tools/tq-code.mjs encode <moves...> [--end E --loser 0|1] | decode <code> | from-qf <qf> | bench <games.jsonl> [N] | web');
}

export { newState };
export function setModel(off, tab) { OFF = off; TAB = tab; }
