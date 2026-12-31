// Lobo 77 (robo77.html, 로보 77). No page and no clock in here. As in uno-rules.js a card is known by its place in the deck (0..55), and the game is told what lies there (the card id)
// only once everybody may see it, so every player's copy runs the same way. One hand of the table = one round; the chips go on from round to round until one player is left.
//   const G = Robo77.create({ n }); G.begin() -> plan [[place, seat]]; G.need(), G.step(), G.turn, G.can(seat, a), G.act(seat, a), G.gone(seat), G.keep(), G.restore(k), G.drawn()
// Moves: {k:'play', j}, {k:'fold'} (leaves the round, costs a chip), {k:'rest'} (somebody who has left is passed over; only the host may say so, cards-table.js)
// Card ids: 0-23 = 2..9 three times each, 24-31 = 10, 32-37 = 11 22 33 44 55 66, 38 = 76, 39-42 = 0, 43-46 = -10, 47-50 = x2 (the next one lays two), 51-55 = the other way round.
(function (root) {
'use strict';
const SIZE = 56, HAND = 5, CHIPS = 3, TOP = 77, TWO = 'two', REV = 'rev';
const kind = id => id < 24 ? 2 + (id/3 | 0) : id < 32 ? 10 : id < 38 ? 11*(id - 31) : id === 38 ? 76 : id < 43 ? 0 : id < 47 ? -10 : id < 51 ? TWO : REV, add = id => { const k = kind(id); return typeof k === 'number' ? k : 0; };
const twin = t => t > 0 && t < TOP && t % 11 === 0, reaches = (t, id) => add(id) !== 0 && twin(t + add(id));      // a total is reached by adding or taking away; one that is only said again costs nothing
function create(opts) {
  opts = { n: 4, level: 'hard', rand: Math.random, ...opts };
  const n = opts.n, SEATS = Array.from({ length: n }, (_, i) => i);
  const S = { n, hand: 0, first: 0, dir: 1, total: 0, owe: 1, laid: 0, disc: [], top: 0, players: SEATS.map(() => ({ hole: [], folded: false, out: false, chips: CHIPS, place: 0 })), result: null };
  let face = {}, phase = 'over', turn = -1, T = null, DR = [];
  const f = j => face[j], hole = s => S.players[s].hole, live = () => SEATS.filter(s => !S.players[s].folded), left = () => SIZE - S.top;
  // the next seat that is in and holds a card (none: the same)
  const nxt = s => { let t = s; for (let i = 0; i < n; i++) { t = (t + S.dir + n) % n; if (!S.players[t].folded && hole(t).length) return t; } return -1; };
  function begin() {
    S.hand++; face = {}; S.dir = 1; S.total = 0; S.owe = 1; S.laid = 0; S.disc = []; S.result = null; T = null; DR = [];
    S.players.forEach(p => { p.hole = []; p.folded = p.out; }); while (S.players[S.first].out) S.first = (S.first + 1) % n;
    const order = []; for (let k = 0; k < n; k++) { const s = (S.first + k) % n; if (!S.players[s].out) order.push(s); }
    const plan = []; let j = 0; for (let r = 0; r < HAND; r++) for (const s of order) { hole(s).push(j); plan.push([j++, s]); }
    S.top = j; phase = 'play'; turn = S.first; return plan;
  }
  const need = () => phase === 'step' && T && f(T.j) === undefined ? [T.j] : [], drawn = () => DR.splice(0);
  // of two cards the first may not be another x2, unless there is nothing else
  const barred = id => S.owe - S.laid > 1 && kind(id) === TWO;
  function can(s, a) {
    if (!a || s !== turn || phase !== 'play') return false; if (a.k === 'fold' || a.k === 'rest') return true; if (a.k !== 'play' || !hole(s).includes(a.j)) return false;
    const id = f(a.j); return id === undefined || !barred(id) || hole(s).every(j => f(j) !== undefined && barred(f(j)));      // faces that are known here only; else step() looks
  }
  function act(s, a) { if (!can(s, a)) return null; if (a.k === 'fold') return fold(s); if (a.k === 'rest') { S.owe = 1; S.laid = 0; turn = nxt(s); return [{ k: 'rest', p: s }]; } T = { s, j: a.j }; turn = -1; phase = 'step'; return [{ k: 'play', p: s, j: a.j }]; }
  // one chip less; with none left somebody swims, and the next loss is the end
  function pay(s, ev) { const p = S.players[s]; if (p.chips > 0) { p.chips--; ev.push({ k: 'chip', p: s, n: p.chips }); return false; } p.place = S.players.filter(q => !q.place).length; p.folded = true; p.hole = []; ev.push({ k: 'dead', p: s, place: p.place }); return true; }
  function end(ev, extra) {
    const inn = SEATS.filter(s => !S.players[s].place); S.players.forEach(p => { p.out = p.place > 0; }); phase = 'over'; turn = -1; T = null; let w = -1; if (inn.length === 1) { w = inn[0]; S.players[w].place = 1; G.done = true; }
    let t = S.first; do t = (t + 1) % n; while (S.players[t].out && t !== S.first); S.first = t; S.result = { w, chips: S.players.map(p => p.chips), places: S.players.map(p => p.place), ...extra }; ev.push({ k: 'over', w }); return ev;
  }
  const alive = () => SEATS.filter(s => !S.players[s].place).length;
  function fold(s) { const ev = [{ k: 'fold', p: s }]; pay(s, ev); S.players[s].folded = true; hole(s).length = 0; if (alive() < 2 || live().length < 2) return end(ev, { left: s }); S.owe = 1; S.laid = 0; turn = nxt(s); return turn < 0 ? end(ev, { dry: true }) : ev; }
  function resolve() {
    const { s, j } = T, id = f(j), h = hole(s), k = kind(id); T = null; phase = 'play';
    if (barred(id) && h.some(x => f(x) === undefined || !barred(f(x)))) { turn = s; return [{ k: 'bad', p: s, j }]; }      // everybody has seen it now, and it stays where it was: another one
    h.splice(h.indexOf(j), 1); S.disc.push(j); S.total += add(id); S.laid++; const ev = [{ k: 'put', p: s, j, id, total: S.total }]; if (k === REV) { S.dir = -S.dir; ev.push({ k: 'rev', p: s }); }
    if (S.total >= TOP) { ev.push({ k: 'bust', p: s, total: S.total }); pay(s, ev); return end(ev, { bust: s, total: S.total }); }
    if (reaches(S.total - add(id), id)) { ev.push({ k: 'twin', p: s, total: S.total }); if (pay(s, ev)) { if (alive() < 2 || live().length < 2) return end(ev, {}); S.laid = S.owe; } }
    if (S.laid < S.owe && h.length) { turn = s; ev.push({ k: 'more', p: s }); return ev; }
    let m = 0; if (!S.players[s].folded) for (; m < S.laid && left() > 0; m++) { h.push(S.top); DR.push([S.top++, s]); } if (m) ev.push({ k: 'draw', p: s, n: m });
    S.owe = k === TWO ? 2 : 1; S.laid = 0; turn = nxt(s); if (k === TWO) ev.push({ k: 'two', p: s, to: turn }); if (turn < 0) return end(ev, { dry: true }); return ev;      // nobody holds a card any more: a new round, and nobody pays
  }
  const step = () => phase !== 'step' || need().length ? [] : resolve();
  function gone(s) {
    if (phase === 'over') return []; if (s >= 0 && !S.players[s].place && alive() === 2) { const ev = [{ k: 'fold', p: s }]; S.players[s].place = 2; S.players[s].folded = true; S.players[s].hole = []; return end(ev, { left: s }); }      // the one who stays has won
    S.hand = Math.max(0, S.hand - 1); S.players.forEach(p => { p.out = p.place > 0; }); S.result = { w: -1, void: true, chips: S.players.map(p => p.chips), places: [] }; phase = 'over'; turn = -1; T = null; return [{ k: 'void', p: s }];
  }
  const away = () => ({ k: 'rest' });      // somebody who has left and may come back loses nothing, and nobody waits; from the next round on the computer plays the seat
  function options(s, know) { if (phase !== 'play' || s !== turn) return []; const h = hole(s), l = h.filter(j => know(j) === undefined || !barred(know(j))); return (l.length ? l : h).map(j => ({ k: 'play', j })); }
  // ----- the computer: it knows its own cards and what lies open, deals the rest at random many times and plays each round to its end -----
  // how good it is to lay a card, at a glance: never pay if it can be helped, big cards while there is room, the cards that save are kept
  function glance(total, id, two) { const k = kind(id), t = total + add(id); if (t >= TOP) return -100; let v = 0; if (add(id) && twin(t)) v -= 40; if (k === TWO || k === REV || k === 0) v += total > 60 ? 6 : total > 44 ? 1 : -4; else if (k === -10) v += total > 66 ? 8 : -6; else v += Math.min(k, 40)*.12 + (t > 55 && t < TOP ? 2 : 0); if (two && t > 60) v -= 5; return v; }
  function ai(s, know) {
    const ms = options(s, know); if (ms.length < 2) return ms[0] || { k: 'fold' }; const seen = new Set([...S.disc, ...hole(s)].map(j => know(j) ?? f(j))), rest = []; for (let c = 0; c < SIZE; c++) if (!seen.has(c)) rest.push(c);
    const cands = [], had = new Set(); for (const m of ms) { const id = know(m.j), k = String(kind(id)); if (!had.has(k)) { had.add(k); cands.push({ m, id, v: 0 }); } } if (cands.length < 2) return cands[0].m;
    const R = opts.rand, rounds = opts.level === 'easy' ? 6 : 220, chips = S.players.map(p => p.chips), cost = SEATS.map(i => chips[i] < 1 ? 2.2 : chips[i] < 2 ? 1.35 : 1), others = Math.max(1, live().length - 1);
    for (let r = 0; r < rounds; r++) {
      for (let i = rest.length - 1; i > 0; i--) { const q = R()*(i + 1) | 0, x = rest[i]; rest[i] = rest[q]; rest[q] = x; }
      for (const c of cands) {
        let at = 0; const H = SEATS.map(i => S.players[i].folded ? null : i === s ? hole(i).map(know) : hole(i).map(j => f(j) ?? rest[at++])); let total = S.total, dir = S.dir, owe = S.owe, laid = S.laid, who = s, pick = c.id, pile = left(), v = 0;
        for (let g = 0; g < 60; g++) {
          const h = H[who]; if (pick === null) { let b = -1e9; const two = owe - laid > 1; for (const id of h) { if (two && kind(id) === TWO && h.some(x => kind(x) !== TWO)) continue; const q = glance(total, id, two) + R()*1.5; if (q > b) { b = q; pick = id; } } }
          const k = kind(pick), a = add(pick); h.splice(h.indexOf(pick), 1); total += a; laid++; if (k === REV) dir = -dir; const pays = total >= TOP || a !== 0 && twin(total); if (pays) v += who === s ? -cost[s] : cost[who]/others; pick = null; if (total >= TOP) break;
          if (laid < owe && h.length) continue; for (let q = 0; q < laid && pile > 0 && at < rest.length; q++, pile--) h.push(rest[at++]); owe = k === TWO ? 2 : 1; laid = 0; let t = who, ok = false; for (let q = 0; q < n; q++) { t = (t + dir + n) % n; if (H[t]?.length) { ok = true; break; } } if (!ok) break; who = t;
        }
        c.v += v;
      }
    }
    cands.sort((a, b) => b.v - a.v); return cands[0].m;
  }
  const G = { id: 'robo77', sit: true, n, size: SIZE, parts: true, state: S, opts, begin, need, step, can, act, gone, away, drawn, options, ai, done: false, learn(j, c) { face[j] = c; }, face: f, left, kind,
    get turn() { return phase === 'play' ? turn : -1; }, get phase() { return phase; }, get over() { return phase === 'over'; }, idle: ai,
    keep: () => ({ hand: S.hand, first: S.first, chips: S.players.map(p => p.chips), place: S.players.map(p => p.place) }),
    restore(k) { S.hand = k.hand; S.first = k.first; S.players.forEach((p, i) => { p.chips = k.chips[i]; p.place = k.place[i]; p.out = p.folded = p.place > 0; }); phase = 'over'; turn = -1; G.done = alive() < 2; } };
  return G;
}
root.Robo77 = { create, kind, add, twin, reaches, SIZE, HAND, CHIPS, TOP, TWO, REV };
if (typeof module !== 'undefined') module.exports = root.Robo77;
})(typeof window !== 'undefined' ? window : globalThis);
