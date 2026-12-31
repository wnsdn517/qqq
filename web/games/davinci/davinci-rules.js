// The Da Vinci code on the card table: black and white tiles 0 to 11 and a joker of each colour. No page and no clock in here (as uno-rules.js): a tile is known by its place j in the shuffled deck, G.learn(j, id) tells
// what it is once everybody may see it. The deck is shuffled in two halves (G.groups), so the colour of every place is known to all: that is what the backs show. id = colour*K + number, number 12 a joker (K = 13, without jokers 12).
//   Moves: { k:'start', js } the first tiles, taken from the middle   { k:'sort', js } how they stand (jokers anywhere)   { k:'draw', j }   { k:'guess', j, v }   { k:'yes' } { k:'no' } the owner's answer
//   { k:'put', at } where the drawn tile goes, open after a wrong guess   { k:'stop', at } the same, hidden, after a right one   { k:'open', j } one of one's own, when there was nothing to draw   { k:'skip' } { k:'end' } { k:'fold' }
// Only the owner knows a hidden tile, so only the owner can answer. Who lied, or stood the tiles in a wrong order, is found out at the end, when everything is shown, and cannot win.
(function (root) {
'use strict';
const JOKER = 12;
function create(opts = {}) {
  opts = { n: 2, joker: 1, level: 'normal', rand: Math.random, ...opts }; const n = opts.n, K = opts.joker ? 13 : 12, SIZE = K*2, FIRST = n > 3 ? 3 : 4, SEATS = Array.from({ length: n }, (_, i) => i), colour = j => j < K ? 0 : 1, num = id => id % K, key = id => num(id)*2 + (id < K ? 0 : 1);
  const S = { n, hand: 0, first: 0, pool: [], drawn: -1, hits: 0, ask: null, open: [], no: [], said: [], order: [], liars: [], players: SEATS.map(() => ({ hole: [], folded: false, done: false, score: 0 })), result: null }; let face = {}, phase = 'over', turn = -1, DR = [], last = null;
  const f = j => face[j], P = s => S.players[s], up = j => S.open.includes(j), hidden = s => P(s).hole.filter(j => !up(j)), live = () => SEATS.filter(s => !P(s).folded && !P(s).done), owner = j => SEATS.find(s => P(s).hole.includes(j)), nxt = s => { if (!live().length) return s; do s = (s + 1) % n; while (P(s).folded || P(s).done); return s; };
  const plain = l => l.filter(id => num(id) !== JOKER), inOrder = l => plain(l).every((id, i, a) => !i || key(a[i - 1]) < key(id));
  function begin() { S.hand++; face = {}; S.pool = Array.from({ length: SIZE }, (_, j) => j); S.drawn = -1; S.hits = 0; S.ask = null; S.open = []; S.no = []; S.said = []; S.order = []; S.liars = []; S.result = null; S.players.forEach(p => { p.hole = []; p.done = false; }); phase = 'start'; turn = S.first; return []; }
  const need = () => (phase === 'hit' ? [S.ask.j] : phase === 'miss' ? [S.drawn] : phase === 'opened' ? [last] : phase === 'show' ? live().flatMap(hidden) : []).filter(j => f(j) === undefined), drawn = () => DR.splice(0);
  function can(s, a) {
    if (!a || s !== turn) return false; const p = P(s), mine = (l, of) => Array.isArray(l) && new Set(l).size === l.length && l.every(j => of.includes(j)); if (a.k === 'fold') return true; if (a.k === 'end') return S.order.length > 0 && live().length > 1;
    if (a.k === 'skip') return phase === 'draw' || phase === 'guess' && S.drawn < 0;
    if (a.k === 'start') return phase === 'start' && a.js?.length === FIRST && mine(a.js, S.pool); if (a.k === 'sort') return phase === 'sort' && a.js?.length === p.hole.length && mine(a.js, p.hole);
    if (a.k === 'draw') return phase === 'draw' && S.pool.includes(a.j);
    if (a.k === 'guess') { const q = owner(a.j); return phase === 'guess' && q !== undefined && q !== s && !P(q).folded && !up(a.j) && Number.isInteger(a.v) && a.v >= 0 && a.v < K; }
    if (a.k === 'yes' || a.k === 'no') return phase === 'answer'; const at = Number.isInteger(a.at) && a.at >= 0 && a.at <= p.hole.length;
    if (a.k === 'put') return phase === 'put' && at; if (a.k === 'stop') return phase === 'guess' && S.hits > 0 && (S.drawn < 0 || at); if (a.k === 'open') return phase === 'lose' && hidden(s).includes(a.j); return false;
  }
  const turnTo = s => { S.hits = 0; S.ask = null; turn = s; phase = S.pool.length ? 'draw' : 'guess'; };
  const pass = s => { if (live().length < 2) { phase = 'show'; turn = -1; } else turnTo(nxt(s)); };
  function act(s, a) {
    if (!can(s, a)) return null; const p = P(s);
    if (a.k === 'fold') return fold(s); if (a.k === 'end') { phase = 'show'; turn = -1; return [{ k: 'enough' }]; } if (a.k === 'skip') { pass(s); return [{ k: 'skip', p: s }]; }
    if (a.k === 'start') { p.hole = a.js.slice(); S.pool = S.pool.filter(j => !a.js.includes(j)); for (const j of a.js) DR.push([j, s]); phase = 'sort'; return [{ k: 'start', p: s, js: a.js.slice() }]; }
    if (a.k === 'sort') { p.hole = a.js.slice(); const t = nxt(s); if (t === S.first) { turnTo(t); } else { phase = 'start'; turn = t; } return [{ k: 'sort', p: s }]; }
    if (a.k === 'draw') { S.pool = S.pool.filter(j => j !== a.j); S.drawn = a.j; DR.push([a.j, s]); phase = 'guess'; return [{ k: 'draw', p: s, j: a.j }]; }
    if (a.k === 'guess') { const q = owner(a.j); S.ask = { s, q, j: a.j, v: a.v }; const own = hidden(s).concat(S.drawn >= 0 ? [S.drawn] : []); S.said.push([colour(a.j), a.v, own]); phase = 'answer'; turn = q; return [{ k: 'guess', p: s, q, j: a.j, v: a.v }]; }
    if (a.k === 'yes') { phase = 'hit'; turn = -1; return [{ k: 'yes', p: s }]; }
    if (a.k === 'no') { const g = S.ask; S.no.push([g.j, g.v]); if (S.drawn >= 0) { phase = 'miss'; turn = -1; } else { phase = 'lose'; turn = g.s; } return [{ k: 'no', p: g.s, q: g.q, j: g.j, v: g.v }]; }
    if (a.k === 'put') { const j = S.drawn; S.drawn = -1; p.hole.splice(a.at, 0, j); S.open.push(j); pass(s); return [{ k: 'put', p: s, j, open: true }]; }
    if (a.k === 'stop') { const j = S.drawn; S.drawn = -1; if (j >= 0) p.hole.splice(a.at, 0, j); pass(s); return [{ k: 'put', p: s, j, open: false }]; }
    last = a.j; phase = 'opened'; turn = -1; return [];
  }
  function out(q, ev) { if (!P(q).done && !hidden(q).length) { P(q).done = true; S.order.push(q); ev.push({ k: 'out', p: q }); } }
  function fold(s) {      // the tiles of one who has gone stay where they are, dark
    const on = turn, was = phase, asked = S.ask; P(s).folded = true; if (S.drawn >= 0 && (on === s && was !== 'answer' || asked?.s === s)) S.drawn = -1; const ev = [{ k: 'fold', p: s }]; if (live().length < 2) { phase = 'show'; turn = -1; return ev; }
    if (was === 'show') { phase = 'show'; turn = -1; } else if (was === 'hit' && asked.q === s) { phase = 'guess'; turn = asked.s; S.hits++; S.ask = null; }
    else if (was === 'answer' && on === s) { phase = 'guess'; turn = asked.s; S.ask = null; S.said.pop(); } else if (was === 'start' || was === 'sort') { if (on === s) { const t = nxt(s), at = x => (x - S.first + n) % n; if (at(t) <= at(s)) turnTo(t); else { phase = 'start'; turn = t; } } } else if (on === s || asked?.s === s) turnTo(nxt(s)); return ev;
  }
  function step() {
    if (phase === 'over' || need().length) return []; const ev = [];
    if (phase === 'hit') { const g = S.ask; S.open.push(g.j); S.hits++; ev.push({ k: 'hit', p: g.s, q: g.q, j: g.j }); out(g.q, ev); S.ask = null; if (live().length < 2) { phase = 'show'; turn = -1; } else { phase = 'guess'; turn = g.s; } return ev; }
    if (phase === 'miss') { phase = 'put'; turn = S.ask.s; return [{ k: 'wrong', p: turn, j: S.drawn }]; }
    if (phase === 'opened') { const s = turn >= 0 ? turn : S.ask.s; S.open.push(last); ev.push({ k: 'opened', p: s, j: last }); out(s, ev); pass(s); return ev; }
    if (phase === 'show') { finish(); return [{ k: 'over', w: S.result.w }]; }
    return [];
  }
  function finish() {
    const rest = live().sort((a, b) => hidden(b).length - hidden(a).length || a - b); S.liars = SEATS.filter(s => !P(s).folded && (S.no.some(([j, v]) => P(s).hole.includes(j) && f(j) !== undefined && num(f(j)) === v) || !inOrder(P(s).hole.map(f).filter(x => x !== undefined))));
    const rank = [...rest.filter(s => !S.liars.includes(s)), ...S.order.slice().reverse().filter(s => !S.liars.includes(s)), ...S.liars], places = SEATS.map(s => { const i = rank.indexOf(s); return i < 0 ? 0 : i + 1; }); S.result = { w: rank[0] ?? -1, places, left: SEATS.map(s => P(s).folded ? 0 : hidden(s).length) }; S.players.forEach((p, i) => { p.score = S.result.w === i ? 1 : 0; }); phase = 'over'; turn = -1; S.first = (S.first + 1) % n; G.done = true;
  }
  function gone(s) { if (phase === 'over') return []; if (s >= 0 && !P(s).folded && (live().length === 2 || need().some(j => owner(j) === s || j === S.drawn && S.ask?.s === s))) return fold(s); S.hand = Math.max(0, S.hand - 1); S.result = { w: -1, void: true, places: SEATS.map(() => 0) }; phase = 'over'; turn = -1; G.done = false; return [{ k: 'void', p: s }]; }
  // ----- where a tile belongs in a row, and the row of a first hand -----
  const slot = (s, id, know) => { if (num(id) === JOKER) return -1; const l = P(s).hole; let at = l.length; for (let i = l.length - 1; i >= 0; i--) { const x = know(l[i]); if (num(x) === JOKER) continue; if (key(x) > key(id)) at = i; } return at; };      // before the first that is larger; a joker beside it stays where it is
  const row = (js, know, r = opts.rand) => { const l = js.filter(j => num(know(j)) !== JOKER).sort((a, b) => key(know(a)) - key(know(b))); for (const j of js) if (num(know(j)) === JOKER) l.splice(Math.floor(r()*(l.length + 1)), 0, j); return l; };
  const sees = (s, know) => { const p = P(s); return p.hole.every(j => know(j) !== undefined) && (S.drawn < 0 || turn !== s || phase === 'answer' || know(S.drawn) !== undefined); };
  // ----- the computer: which hands are possible at all? What is hidden is changed about at random, tile against tile of a colour, and wherever everything fits (the order of the rows, what was answered with no) it is counted.
  // Whoever asks for a tile does not hold it: that is believed too, but not blindly.
  function* odds(s, know, level) {
    const r = opts.rand, rows = SEATS.filter(q => q !== s && !P(q).folded && !P(q).done && P(q).hole.length).map(q => P(q).hole), kn = j => f(j) ?? know(j), slots = [], at = new Map(); rows.forEach((l, i) => l.forEach(j => { if (kn(j) === undefined) { at.set(j, slots.length); slots.push({ j, r: i, c: colour(j) }); } })); const count = slots.map(() => new Float64Array(13)); if (!slots.length) return null;
    const used = new Set(); for (let j = 0; j < SIZE; j++) { const x = kn(j); if (x !== undefined) used.add(x); } const N = slots.length, ids = [[], []]; for (let id = 0; id < SIZE; id++) if (!used.has(id)) ids[id < K ? 0 : 1].push(id); const val = [], pool = [[], []];
    for (const c of [0, 1]) { const mine = slots.map((x, i) => i).filter(i => slots[i].c === c); ids[c].forEach((id, i) => { const k = i < mine.length ? mine[i] : slots.length + pool[0].length + pool[1].length; if (i >= mine.length) pool[c].push(k); val[k] = id; }); }
    const by = [[], []]; slots.forEach((x, i) => by[x.c].push(i)); for (const c of [0, 1]) by[c].all = by[c].concat(pool[c]);
    const not = slots.map(() => 0), soft = slots.map(() => 0); if (level !== 'easy') for (const [j, v] of S.no) if (at.has(j)) not[at.get(j)] |= 1 << v; if (level === 'hard') for (const [c, v, own] of S.said) for (const j of own) if (at.has(j) && slots[at.get(j)].c === c) soft[at.get(j)] |= 1 << v;
    const energy = i => { if (i >= N) return 0; return (not[i] >> num(val[i]) & 1) + .9*(soft[i] >> num(val[i]) & 1); }, wrong = q => { let e = 0, p = -1; for (const j of rows[q]) { const i = at.get(j), id = i === undefined ? kn(j) : val[i]; if (num(id) === JOKER) continue; const x = key(id); if (x <= p) e++; p = x; } return e; };
    const bad = i => i < N && (not[i] >> num(val[i]) & 1), steps = level === 'easy' ? 6000 : 36000; let total = 0, E = rows.map((_, q) => wrong(q));
    for (let t = 0; t < steps; t++) {
      const l = by[r()*2 | 0]; if (l.length && l.all.length > 1) { const a = l[r()*l.length | 0], b = l.all[r()*l.all.length | 0]; if (a !== b) { const ra = slots[a].r, rb = b < N ? slots[b].r : -1, e0 = energy(a) + energy(b) + E[ra] + (rb >= 0 && rb !== ra ? E[rb] : 0); [val[a], val[b]] = [val[b], val[a]]; const na = wrong(ra), nb = rb >= 0 && rb !== ra ? wrong(rb) : 0, d = energy(a) + energy(b) + na + nb - e0; if (d <= 0 || r() < Math.exp(-2.6*d)) { E[ra] = na; if (rb >= 0) E[rb] = rb === ra ? na : nb; } else [val[a], val[b]] = [val[b], val[a]]; } }
      if (t > steps*.08 && !E.some(x => x)) { let good = true; for (let i = 0; i < N && good; i++) if (bad(i)) good = false; if (good) { total++; for (let i = 0; i < N; i++) count[i][num(val[i])]++; } } if (t % 3000 === 2999) yield;
    }
    return { slots, count, total };
  }
  // the same question answered exactly, for the strongest player: every way to stand what is hidden is counted. The numbers are gone through from small to large; each goes to the next free place of a row, or lies in the pile
  function* exact(s, know, of) {      // of: only the row of this seat, as everybody sees it
    const kn = j => f(j) ?? know(j), rows = SEATS.filter(q => (of === undefined ? q !== s : q === of) && !P(q).folded && !P(q).done && P(q).hole.length).map(q => P(q).hole), slots = [], at = new Map(); rows.forEach(l => l.forEach(j => { if (kn(j) === undefined) { at.set(j, slots.length); slots.push({ j, c: colour(j) }); } })); const N = slots.length; if (!N) return null;
    const used = new Set(); for (let j = 0; j < SIZE; j++) { const x = kn(j); if (x !== undefined) used.add(x); }
    // w: how well a number fits a place. A no rules it out; who asked for it while holding this tile hardly has it
    const w = slots.map(() => new Float64Array(13).fill(1)); for (const [c, v, own] of S.said) for (const j of own) if (at.has(j) && slots[at.get(j)].c === c) w[at.get(j)][v] = .06; for (const [j, v] of S.no) if (at.has(j)) w[at.get(j)][v] = 0;
    const count = slots.map(() => new Float64Array(13)); let total = 0; const jo = [0, 1].map(c => { const id = c*K + JOKER; return K < 13 || used.has(id) ? [-1] : [-1, ...slots.flatMap((x, i) => x.c === c && w[i][JOKER] ? [i] : [])]; }), M = 24;
    for (const a of jo[0]) for (const b of jo[1]) {
      const lead = (a < 0 ? 1 : w[a][JOKER])*(b < 0 ? 1 : w[b][JOKER]), R = rows.map(l => l.filter(j => at.has(j) ? at.get(j) !== a && at.get(j) !== b : num(kn(j)) !== JOKER).map(j => at.has(j) ? { i: at.get(j) } : { k: key(kn(j)) })), mul = []; let states = 1; for (const l of R) { mul.push(states); states *= l.length + 1; }
      const F = [new Float64Array(states)], pos = (x, r) => Math.floor(x/mul[r]) % (R[r].length + 1), moves = []; F[0][0] = 1;
      const place = new Map(); R.forEach((l, r) => l.forEach((t, p) => { if (t.k !== undefined) place.set(t.k, [r, p]); }));
      for (let k = 0; k < M; k++) { const c = k & 1, v = k >> 1, id = c*K + v, from = F[k], to = new Float64Array(states), mv = []; const fix = place.get(k); for (let x = 0; x < states; x++) { const y = from[x]; if (!y) continue; if (fix) { if (pos(x, fix[0]) === fix[1]) { to[x + mul[fix[0]]] += y; mv.push(x, x + mul[fix[0]], -1, 1); } continue; } to[x] += y; mv.push(x, x, -1, 1); if (used.has(id)) continue; for (let r = 0; r < R.length; r++) { const t = R[r][pos(x, r)]; if (!t || t.i === undefined || slots[t.i].c !== c) continue; const g = w[t.i][v]; if (g) { to[x + mul[r]] += y*g; mv.push(x, x + mul[r], t.i, g); } } } F.push(to); moves.push(mv); }
      const all = F[M][states - 1]*lead; if (!all) continue; total += all; if (a >= 0) count[a][JOKER] += all; if (b >= 0) count[b][JOKER] += all; let B = new Float64Array(states); B[states - 1] = lead;
      for (let k = M - 1; k >= 0; k--) { const C = new Float64Array(states), mv = moves[k], from = F[k], v = k >> 1; for (let q = 0; q < mv.length; q += 4) { const g = B[mv[q + 1]]*mv[q + 3]; if (!g) continue; C[mv[q]] += g; if (mv[q + 2] >= 0) count[mv[q + 2]][v] += g*from[mv[q]]; } B = C; }
      yield;
    }
    return total ? { slots, count, total } : null;
  }
  function* think(s, told, level = opts.level) {
    const own = j => P(s).hole.includes(j) || j === S.drawn && turn === s, know = j => f(j) ?? (own(j) ? told(j) : undefined);      // one browser may hold the tiles of several seats: a player looks at its own only
    const r = opts.rand, p = P(s), pick = l => l[Math.floor(r()*l.length)];
    if (phase === 'start') { const l = S.pool.slice(), js = []; while (js.length < FIRST) js.push(l.splice(Math.floor(r()*l.length), 1)[0]); return { k: 'start', js }; } if (phase === 'sort') return { k: 'sort', js: row(p.hole, know) };
    if (phase === 'answer') return { k: num(know(S.ask.j)) === S.ask.v ? 'yes' : 'no' }; const at = () => { if (S.drawn < 0) return undefined; const i = slot(s, know(S.drawn), know); return i < 0 ? Math.floor(r()*(p.hole.length + 1)) : i; };
    const clever = level === 'hard', bare = function* () { const e = yield* exact(s, () => undefined, s), m = new Map(); e?.slots.forEach((x, i) => m.set(x.j, e.count[i][num(know(x.j))]/e.total)); return m; };
    if (phase === 'draw') { if (clever) { /* of the colour the others hide more of: what I draw, they do not have */ const c = [0, 1].map(c => SEATS.filter(q => q !== s && !P(q).folded).flatMap(hidden).filter(j => colour(j) === c).length), l = S.pool.filter(j => colour(j) === (c[0] === c[1] ? 2 : c[0] > c[1] ? 0 : 1)); if (l.length) return { k: 'draw', j: pick(l) }; } return { k: 'draw', j: pick(S.pool) }; } if (phase === 'put') return { k: 'put', at: at() };
    if (phase === 'lose' && clever) { /* the one the others could name most surely anyway */ const m = yield* bare(); return { k: 'open', j: hidden(s).sort((a, b) => (m.get(b) || 0) - (m.get(a) || 0))[0] }; } if (phase === 'lose') { const l = hidden(s), gap = j => { const i = p.hole.indexOf(j), a = p.hole.slice(0, i).reverse().find(up), b = p.hole.slice(i + 1).find(up); return (b === undefined || num(f(b)) === JOKER ? 24 : key(f(b))) - (a === undefined || num(f(a)) === JOKER ? 0 : key(f(a))); }; return { k: 'open', j: level === 'easy' ? pick(l) : l.sort((a, b) => gap(a) - gap(b))[0] }; }
    const o = level === 'hard' && (yield* exact(s, know)) || (yield* odds(s, know, level)), all = []; if (!o) return { k: 'skip' }; o.slots.forEach((x, i) => { for (let v = 0; v < K; v++) all.push({ j: x.j, v, p: o.total ? o.count[i][v]/o.total : 1/K }); }); for (const x of all) x.w = x.p + r()*(level === 'easy' ? .16 : level === 'normal' ? .04 : .004); all.sort((a, b) => b.w - a.w); const b = all[0];
    if (S.hits && b.p < (opts.stop?.[s] ?? { easy: .75, normal: .55, hard: .5 }[level])) return { k: 'stop', at: at() }; return { k: 'guess', j: b.j, v: b.v };
  }
  const ai = (s, know, level) => { const it = think(s, know, level); let x; do x = it.next(); while (!x.done); return x.value; };
  const G = { id: 'davinci', sit: true, n, size: SIZE, groups: [K, K], K, first: FIRST, parts: true, state: S, opts, begin, need, step, can, act, gone, drawn, ai, think, sees, slot, row, hidden, up, owner, colour, num, done: false, learn(j, c) { face[j] = c; }, face: f,
    away: s => phase === 'draw' || phase === 'guess' && S.drawn < 0 ? { k: 'skip' } : null,      // for somebody who has left and may come back; what only the owner can answer cannot wait
    get turn() { return ['start', 'sort', 'draw', 'guess', 'answer', 'put', 'lose'].includes(phase) ? turn : -1; }, get phase() { return phase; }, get over() { return phase === 'over'; }, get quiet() { return phase === 'answer' || phase === 'put' || phase === 'sort'; },      // quiet: the browser of the seat does it by itself
    idle: (s, know) => phase === 'guess' && S.hits ? ai(s, know, 'easy').k === 'stop' ? ai(s, know, 'easy') : { k: 'stop', at: S.drawn < 0 ? undefined : Math.max(0, slot(s, know(S.drawn), know)) } : ai(s, know, 'normal'),
    keep: () => ({ hand: S.hand, first: S.first, score: S.players.map(p => p.score) }), restore(k) { S.hand = k.hand; S.first = k.first; S.players.forEach((p, i) => { p.score = k.score?.[i] || 0; p.folded = false; p.done = false; p.hole = []; }); phase = 'over'; turn = -1; } };
  return G;
}
const api = { create, JOKER }; if (typeof module === 'object' && module.exports) module.exports = api; else root.Davinci = api;
})(typeof window !== 'undefined' ? window : globalThis);
