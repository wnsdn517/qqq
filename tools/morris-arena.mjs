// Arena for the 머니 AI (node, no deps). Usage:
//   node tools/morris-arena.mjs [games=100] [ms=150] [opp=random|easy|old]
// NEW = the engine in web/morris.html, played at 'hard' with a per-move budget of `ms` (the page uses 2300 ms).
// opp: random | easy (the page's easy level) | old (the pre-change engine, kept verbatim below as OLD_SRC).
// Sides alternate each game. Rules as in the page: fewer than 3 pieces or no legal move loses, 100 plies
// without a capture is a draw, a third repetition is a draw. Prints W-D-L.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'morris.html'), 'utf8').replace(/\r\n/g, '\n');
const s = html.indexOf('function ENGINE() {'), e = html.indexOf('\n}\n', s) + 3;
if (s < 0) throw new Error('ENGINE not found in web/morris.html');
const NEW = new Function(`${html.slice(s, e)}\nreturn ENGINE();`)();

// ---- OLD engine: the pre-change web/morris.html engine, copied verbatim (for the regression match) ----
const OLD_SRC = String.raw`function ENGINE() {
  // 24 points: outer square 0-7, middle 8-15, inner 16-23 (clockwise from top-left); PX/PY = lattice position on 7x7
  const PX = [0,3,6,6,6,3,0,0, 1,3,5,5,5,3,1,1, 2,3,4,4,4,3,2,2];
  const PY = [0,0,0,3,6,6,6,3, 1,1,1,3,5,5,5,3, 2,2,2,3,4,4,4,3];
  const ADJ = [[1,7],[0,2,9],[1,3],[2,4,11],[3,5],[4,6,13],[5,7],[0,6,15],[9,15],[1,8,10,17],[9,11],[3,10,12,19],[11,13],[5,12,14,21],[13,15],[7,8,14,23],[17,23],[9,16,18],[17,19],[11,18,20],[19,21],[13,20,22],[21,23],[15,16,22]];
  const MILLS = [[0,1,2],[2,3,4],[4,5,6],[6,7,0],[8,9,10],[10,11,12],[12,13,14],[14,15,8],[16,17,18],[18,19,20],[20,21,22],[22,23,16],[1,9,17],[3,11,19],[5,13,21],[7,15,23]];
  const MP = Array.from({ length: 24 }, (_, i) => MILLS.filter(L => L.includes(i)));
  const DEG = ADJ.map(a => a.length);
  const WIN = 100000;

  // Zobrist keys: board, turn, phase (repetition key R) and board+turn+hand (transposition key T)
  let seed = 0x2f6b9d1;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const ZB1 = new Uint32Array(48), ZB2 = new Uint32Array(48);
  for (let i = 0; i < 48; i++) { ZB1[i] = rnd(); ZB2[i] = rnd(); }
  const ZT1 = rnd(), ZT2 = rnd(), ZPH = rnd();
  const ZH1 = new Uint32Array(20), ZH2 = new Uint32Array(20);
  for (let i = 0; i < 20; i++) { ZH1[i] = rnd(); ZH2[i] = rnd(); }
  let HR = 0, HT1 = 0, HT2 = 0;
  function hashOf(s) {
    let r = 0, t1 = 0, t2 = 0;
    for (let i = 0; i < 24; i++) { const v = s.b[i]; if (v) { const k = i * 2 + (v === 1 ? 0 : 1); r ^= ZB1[k]; t1 ^= ZB1[k]; t2 ^= ZB2[k]; } }
    if (s.turn === -1) { r ^= ZT1; t1 ^= ZT1; t2 ^= ZT2; }
    if (s.hand[0] === 0 && s.hand[1] === 0) r ^= ZPH;
    t1 ^= ZH1[s.hand[0]]; t2 ^= ZH2[s.hand[0]];
    t1 ^= ZH1[10 + s.hand[1]]; t2 ^= ZH2[10 + s.hand[1]];
    HR = r >>> 0; HT1 = t1 >>> 0; HT2 = t2 >>> 0;
  }

  // state: { b: Int8Array(24) (0 empty, 1 first side, -1 second side), hand: [n1, n2], turn, noCap }
  const start = () => ({ b: new Int8Array(24), hand: [9, 9], turn: 1, noCap: 0 });
  const copy = s => ({ b: Int8Array.from(s.b), hand: s.hand.slice(), turn: s.turn, noCap: s.noCap });
  const onBoard = (s, p) => { let n = 0; for (let i = 0; i < 24; i++) if (s.b[i] === p) n++; return n; };
  const total = (s, p) => s.hand[p === 1 ? 0 : 1] + onBoard(s, p);
  // move = [from or -1, to, removed or -1]; packed as an int for the search
  const code = (f, t, r) => ((f + 1) * 25 + t) * 25 + (r + 1);
  const decode = c => [Math.floor(c / 625) - 1, Math.floor(c / 25) % 25, c % 25 - 1];

  function inMill(b, i) { const v = b[i]; for (const L of MP[i]) if (b[L[0]] === v && b[L[1]] === v && b[L[2]] === v) return true; return false; }
  // mills completed by moving p from f (or -1 = placing) to empty t
  function millsAfter(b, p, f, t) {
    const of = f >= 0 ? b[f] : 0; if (f >= 0) b[f] = 0; b[t] = p;
    let n = 0; for (const L of MP[t]) if (b[L[0]] === p && b[L[1]] === p && b[L[2]] === p) n++;
    b[t] = 0; if (f >= 0) b[f] = of; return n;
  }
  // base moves [f, t, mills] for side p (no removal yet)
  function bases(s, p) {
    const b = s.b, out = [], pi = p === 1 ? 0 : 1;
    if (s.hand[pi] > 0) { for (let t = 0; t < 24; t++) if (!b[t]) out.push([-1, t, millsAfter(b, p, -1, t)]); }
    else {
      const fly = onBoard(s, p) === 3;
      for (let f = 0; f < 24; f++) if (b[f] === p) {
        if (fly) { for (let t = 0; t < 24; t++) if (!b[t]) out.push([f, t, millsAfter(b, p, f, t)]); }
        else for (const t of ADJ[f]) if (!b[t]) out.push([f, t, millsAfter(b, p, f, t)]);
      }
    }
    return out;
  }
  // opponent pieces that may be taken: not in a mill, unless all of them are
  function removable(b, q) {
    const all = [], free = [];
    for (let i = 0; i < 24; i++) if (b[i] === q) { all.push(i); if (!inMill(b, i)) free.push(i); }
    return free.length ? free : all;
  }
  // all legal moves for p as packed codes (removal expanded)
  function gen(s, p) {
    const out = [], bs = bases(s, p);
    let rem = null;
    for (const [f, t, k] of bs) {
      if (k === 0) { out.push(code(f, t, -1)); continue; }
      if (rem === null) rem = removable(s.b, -p);
      if (!rem.length) out.push(code(f, t, -1));
      else for (const r of rem) out.push(code(f, t, r));
    }
    return out;
  }
  function apply(s, c) {
    const f = Math.floor(c / 625) - 1, t = Math.floor(c / 25) % 25, r = c % 25 - 1, p = s.turn, pi = p === 1 ? 0 : 1;
    if (f >= 0) s.b[f] = 0; else s.hand[pi]--;
    s.b[t] = p;
    if (r >= 0) { s.b[r] = 0; s.noCap = 0; } else s.noCap++;
    s.turn = -p;
  }
  const US = [];   // undo stack for search: [f, t, r, p, noCap]
  function mk(s, c) {
    const f = Math.floor(c / 625) - 1, t = Math.floor(c / 25) % 25, r = c % 25 - 1;
    US.push([f, t, r, s.turn, s.noCap]); apply(s, c);
  }
  function unmk(s) {
    const [f, t, r, p, no] = US.pop(), pi = p === 1 ? 0 : 1;
    s.turn = p; s.noCap = no;
    if (r >= 0) s.b[r] = -p;
    s.b[t] = 0;
    if (f >= 0) s.b[f] = p; else s.hand[pi]++;
  }

  // static evaluation from p's view
  function evaluate(s, p) {
    const b = s.b, pi = p === 1 ? 0 : 1, hp = s.hand[pi], ho = s.hand[1 - pi];
    let op = 0, oo = 0;
    for (let i = 0; i < 24; i++) { if (b[i] === p) op++; else if (b[i] === -p) oo++; }
    const tp = op + hp, to = oo + ho;
    let v = (tp - to) * 1000;
    for (const L of MILLS) {
      let np = 0, no = 0;
      for (const i of L) { if (b[i] === p) np++; else if (b[i] === -p) no++; }
      if (np === 3) v += 60; else if (no === 3) v -= 60;
      else if (np === 2 && no === 0) v += 18; else if (no === 2 && np === 0) v -= 18;   // open mills
    }
    for (let i = 0; i < 24; i++) { if (b[i] === p) v += DEG[i] * 2; else if (b[i] === -p) v -= DEG[i] * 2; }
    const bp = bases(s, p), bo = bases(s, -p);
    let tpD = 0, toD = 0;    // mill-closing moves next turn; a double mill counts more
    for (const m of bp) if (m[2]) tpD += m[2] > 1 ? 3 : 1;
    for (const m of bo) if (m[2]) toD += m[2] > 1 ? 3 : 1;
    v += (tpD - toD) * 30;
    if (hp === 0 && ho === 0) {   // movement phase: blocked pieces, mobility, flying
      let blp = 0, blo = 0;
      for (let i = 0; i < 24; i++) if (b[i] && ADJ[i].every(j => b[j] !== 0)) { if (b[i] === p) blp++; else blo++; }
      v += (blo - blp) * 12;
      v += 3 * (Math.min(bp.length, 25) - Math.min(bo.length, 25));
      if (tp === 3) v += 40;
      if (to === 3) v -= 40;
    }
    return v;
  }

  let nodes = 0, deadline = 0, aborted = false;
  const seen = new Map();   // repetition key -> count (history + current path)
  const TB = 19, TM = (1 << TB) - 1;
  const ttC = new Uint32Array(1 << TB), ttM = new Int32Array(1 << TB), ttV = new Float32Array(1 << TB),
        ttD = new Int8Array(1 << TB), ttF = new Uint8Array(1 << TB), ttU = new Uint8Array(1 << TB);
  // captures first (a removal that breaks an opponent two-in-a-row first), then by mobility
  function order(s, ms, tt) {
    const b = s.b, p = s.turn;
    return ms.map(c => {
      if (c === tt) return [1e9, c];
      const t = Math.floor(c / 25) % 25, r = c % 25 - 1;
      let x = DEG[t];
      if (r >= 0) {
        x += 1000 + DEG[r] * 4;
        for (const L of MP[r]) { let no = 0, ne = 0; for (const i of L) { if (b[i] === -p) no++; else if (!b[i]) ne++; } if (no === 2 && ne === 1) x += 300; }
      }
      return [x, c];
    }).sort((x, y) => y[0] - x[0]).map(x => x[1]);
  }
  function child(s, c, dd, a, be, ply) {   // value for the side that plays c
    mk(s, c); hashOf(s);
    const r = HR, cnt = (seen.get(r) || 0) + 1; seen.set(r, cnt);
    const v = (s.noCap >= 100 || cnt >= 2) ? 0 : -negamax(s, dd, -be, -a, ply);   // draw by 50-move rule or repetition
    seen.set(r, cnt - 1); unmk(s);
    return v;
  }
  function negamax(s, d, a, be, ply) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    const p = s.turn;
    if (total(s, p) < 3) return -(WIN - ply);
    const ms = gen(s, p);
    if (!ms.length) return -(WIN - ply);
    if (d <= 0) return evaluate(s, p);
    hashOf(s);
    const k1 = HT1 & TM, k2 = HT2;
    let tt = -1;
    if (ttU[k1] && ttC[k1] === k2) {
      tt = ttM[k1];
      if (ttD[k1] >= d) { const v = ttV[k1], f = ttF[k1]; if (f === 0 || (f === 1 && v >= be) || (f === 2 && v <= a)) return v; }
    }
    const list = order(s, ms, tt);
    const a0 = a; let best = -Infinity, bm = list[0];
    for (const c of list) {
      const v = child(s, c, d - 1, a, be, ply + 1);
      if (aborted) return 0;
      if (v > best) { best = v; bm = c; if (v > a) { a = v; if (a >= be) break; } }
    }
    ttU[k1] = 1; ttC[k1] = k2; ttM[k1] = bm; ttD[k1] = d; ttV[k1] = best; ttF[k1] = best >= be ? 1 : best <= a0 ? 2 : 0;
    return best;
  }

  // ---- public API ----
  function legal(s) { return gen(s, s.turn).map(decode); }
  function step(s, m) {   // new state after a legal move, or null
    if (!Array.isArray(m) || m.length !== 3) return null;
    const c = code(m[0], m[1], m[2]);
    if (!gen(s, s.turn).includes(c)) return null;
    const n = copy(s); apply(n, c); return n;
  }
  function keyOf(s) { hashOf(s); return HR; }
  // null while the game goes on; else { winner, why } or { draw: true, why }; ks = repetition keys so far incl. this position
  function outcome(s, ks) {
    const p = s.turn;
    if (total(s, p) < 3) return { winner: -p, why: 'piece' };
    if (!gen(s, p).length) return { winner: -p, why: 'block' };
    if (s.noCap >= 100) return { draw: true, why: 'fifty' };
    const k = keyOf(s); let n = 0; for (const x of ks) if (x === k) n++;
    if (n >= 3) return { draw: true, why: 'rep' };
    return null;
  }
  function search(state, hist, opt) {
    const s = copy(state); nodes = 0; aborted = false; US.length = 0; seen.clear();
    for (const k of hist) seen.set(k, (seen.get(k) || 0) + 1);
    const t0 = Date.now();
    deadline = opt.noise ? Infinity : t0 + opt.time;
    const ms = gen(s, s.turn);
    if (!ms.length) return { move: null };
    if (ms.length === 1) return { move: decode(ms[0]), depth: 0, forced: true };
    if (opt.noise) {   // weak level: shallow search plus random noise
      let best = ms[0], bv = -Infinity;
      for (const c of ms) { const v = child(s, c, opt.maxDepth - 1, -Infinity, Infinity, 1) + (Math.random() * 2 - 1) * opt.noise; if (v > bv) { bv = v; best = c; } }
      return { move: decode(best), depth: opt.maxDepth, nodes };
    }
    let best = ms[0], bestV = -Infinity, depth = 0, order0 = ms;
    for (let d = 1; d <= opt.maxDepth; d++) {
      let cur = -1, curV = -Infinity;
      for (const c of order0) {
        const v = child(s, c, d - 1, curV, Infinity, 1);
        if (aborted) break;
        if (v > curV) { curV = v; cur = c; }
      }
      if (aborted) break;   // keep the last finished depth
      best = cur; bestV = curV; depth = d;
      order0 = [best, ...order0.filter(x => x !== best)];
      if (Math.abs(bestV) >= WIN - 500 || Date.now() > deadline) break;
    }
    return { move: decode(best), score: bestV, depth, nodes };
  }
  return { POS: PX.map((x, i) => [x, PY[i]]), ADJ, MILLS, start, copy, total, legal, step, outcome, keyOf, search };
}
`;
const OLD = new Function(`${OLD_SRC}\nreturn ENGINE();`)();

const [GAMES = '100', MS = '150', OPP = 'random'] = process.argv.slice(2);
const N = +GAMES, BUDGET = +MS;
const HARD = { time: BUDGET, maxDepth: 40 };
const EASY = { time: 300, maxDepth: 2, noise: 400 };
const opponents = { random: null, easy: { E: NEW, opt: EASY }, old: { E: OLD, opt: HARD } };
if (!(OPP in opponents)) throw new Error('opp must be random|easy|old');
const NEWSIDE = { E: NEW, opt: HARD };
const OTHER = opponents[OPP] ?? { kind: 'random' };

function choose(who, st, keys) {
  if (who.kind === 'random') { const L = NEW.legal(st); return L[Math.random() * L.length | 0]; }
  return who.E.search(who.E.copy(st), keys, who.opt).move;
}
// returns +1 if the first mover wins, -1 if it loses, 0 for a draw
function game(first, second) {
  let st = NEW.start(); const keys = [NEW.keyOf(st)];
  for (let plies = 0; plies < 400; plies++) {
    const out = NEW.outcome(st, keys);
    if (out) return out.draw ? 0 : (out.winner === 1 ? 1 : -1);
    const m = choose(st.turn === 1 ? first : second, st, keys);
    const nx = NEW.step(st, m);
    if (!nx) throw new Error('illegal move from search: ' + JSON.stringify(m));
    st = nx; keys.push(NEW.keyOf(st));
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
console.log(`morris NEW(hard,${BUDGET}ms) vs ${OPP}: ${w}W ${d}D ${l}L of ${N} (win ${(100 * w / N).toFixed(1)}%), ${((Date.now() - t0) / 1000).toFixed(0)}s`);
