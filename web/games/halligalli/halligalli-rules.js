// Halli Galli (halligalli.html, 할리갈리). No page and no clock in here. 56 cards: four fruits, one to five of them on a card. In turn everybody turns up the top card of their pile; as soon as exactly five of
// one fruit lie open, whoever rings the bell first takes all open cards. A wrong ring costs one card to every other player. Out of cards when it is your turn: out. When only two of more are left, the next ring ends it.
// While G.race is true anybody may ring and the seat G.state.cur may turn a card (cards-table.js); the first to come in the common order counts. A card is known by its place in the deck (0..55).
// Moves: {k:'flip', c} {k:'bell', c}   c: the beat that was looked at. A ring that meets a card turned up at the same moment is judged by what its player saw, unless it is the one who turned that card.
(function (root) {
'use strict';
const SIZE = 56, KINDS = [[1, 5], [2, 3], [3, 3], [4, 2], [5, 1]], CARDS = []; for (let f = 0; f < 4; f++) for (const [c, k] of KINDS) for (let i = 0; i < k; i++) CARDS.push({ f, c });
function create(opts) {
  opts = { n: 3, rand: Math.random, ...opts }; const n = opts.n, SEATS = Array.from({ length: n }, (_, i) => i);
  const S = { n, hand: 0, beat: 0, cur: 0, last: false, players: SEATS.map(() => ({ deck: [], open: [], hole: [], out: false, folded: false, place: 0 })), result: null }; let face = {}, phase = 'over', before = false, turned = false, known = false, turner = -1;
  const f = j => face[j], live = () => SEATS.filter(i => !S.players[i].out), size = p => p.deck.length + p.open.length;
  function sums() { const v = [0, 0, 0, 0]; for (const p of S.players) if (p.open.length) { const c = CARDS[f(p.open[p.open.length - 1])]; if (c) v[c.f] += c.c; } return v; }
  const five = () => sums().indexOf(5);
  function begin() { S.hand++; S.beat = 0; S.last = false; S.result = null; S.cur = (S.hand - 1) % n; face = {}; before = turned = false; S.players.forEach((p, i) => Object.assign(p, { deck: [], open: [], hole: [], out: false, folded: false, place: 0 })); for (let j = 0; j < SIZE; j++) S.players[j % n].deck.push(j); phase = 'race'; return []; }
  const need = () => phase === 'show' ? [S.players[S.cur].open.at(-1)].filter(j => f(j) === undefined) : [];
  const can = (s, a) => !!a && phase === 'race' && s >= 0 && s < n && !S.players[s].out && (a.k === 'flip' ? s === S.cur && a.c === S.beat && S.players[s].deck.length > 0 : a.k === 'bell' && (a.c === S.beat || turned && !(s === turner && before) && a.c === S.beat - 1));
  // whose turn comes: who has nothing left to turn up is out, the open cards stay
  function next(from, ev) { for (let k = 0, i = from; k < n; k++, i = (i + 1) % n) { const p = S.players[i]; if (p.out) continue; if (p.deck.length) { S.cur = i; break; } p.out = true; p.place = live().length + 1; ev.push({ k: 'out', p: i, place: p.place }); } if (live().length < 2) return end(ev); if (n > 2 && live().length === 2 && !S.last) { S.last = true; ev.push({ k: 'last' }); } return ev; }
  function end(ev, extra) { phase = 'over'; G.done = true; const l = live(), v = l.map(i => size(S.players[i])); l.forEach((i, k) => { S.players[i].place = 1 + v.filter(x => x > v[k]).length; }); const ws = SEATS.filter(i => S.players[i].place === 1); S.result = { w: ws.length > 1 ? -1 : ws[0], ws, nums: S.players.map(p => p.out ? 0 : size(p)), places: S.players.map(p => p.place), ...extra }; ev.push({ k: 'over', w: S.result.w }); return ev; }
  function take(s) { const l = []; for (let k = 0; k < n; k++) { const p = S.players[(s + k) % n]; l.push(...p.open); p.open = []; } S.players[s].deck.push(...l); return l; }
  function act(s, a) {
    if (!can(s, a)) return null; const me = S.players[s];
    if (a.k === 'flip') { before = five() >= 0; turner = s; me.open.push(me.deck.shift()); known = f(me.open.at(-1)) !== undefined; phase = 'show'; return [{ k: 'flip', p: s, j: me.open.at(-1) }]; }
    const old = a.c === S.beat - 1, fr = five(), good = old ? before : fr >= 0; S.beat++; turned = false; const ev = [{ k: 'bell', p: s, good, f: fr, blind: old && !before && fr >= 0 }];
    if (good) { const at = S.players.map(p => p.open.slice()), l = take(s); ev.push({ k: 'take', p: s, l, at }); if (S.last) return end(ev); return next(s, ev); }
    if (S.last) { const o = live().find(i => i !== s), at = S.players.map(p => p.open.slice()), l = take(o); ev.push({ k: 'take', p: o, l, at }); return end(ev); }
    const to = []; for (let k = 1; k < n && me.deck.length; k++) { const i = (s + k) % n; if (!S.players[i].out) { S.players[i].deck.push(me.deck.shift()); to.push(i); } } ev.push({ k: 'pay', p: s, to }); return next(S.cur, ev);
  }
  function step() { if (phase !== 'show' || need().length) return []; phase = 'race'; S.beat++; turned = true; const p = S.cur, ev = [{ k: 'up', p, j: S.players[p].open.at(-1) }]; return next((p + 1) % n, ev); }
  function gone(s) { if (phase === 'over') return []; if (n === 2 && s >= 0) { S.players[s].out = true; S.players[s].place = 2; return end([], { left: s }); } S.hand = Math.max(0, S.hand - 1); S.result = { w: -1, void: true, ws: [], nums: [], places: [] }; phase = 'over'; return [{ k: 'void', p: s }]; }
  // the computer plays as a person does: five on one card is seen at once, and each further card the five is spread over takes it a little longer; a tenth of a second more or less; three times in a hundred it does not
  // notice at all, and now and then it is taken in by a four or a six. due: when each of them would strike, so that those who come second can be seen too
  const LOOK = { easy: [860, 130, .030], normal: [540, 85, .012], hard: [310, 55, .002] }, MISS = .03, due = new Map();
  const spread = v => Math.min(...v.map((x, k) => x === 5 ? S.players.filter(p => !p.out && p.open.length && f(p.open.at(-1)) !== undefined && CARDS[f(p.open.at(-1))].f === k).length : 9));
  function rush(s, level, absent) { if (phase !== 'race' || S.players[s].out) return null; const r = opts.rand, [ms, more, slip] = LOOK[level] || LOOK.normal, mine = s === S.cur && { ms: ({ easy: 420, normal: 260, hard: 140 }[level] + r()*220)*Math.max(.62, 1 - S.players.reduce((x, p) => x + p.open.length, 0)*.022) || 600, a: { k: 'flip', c: S.beat } }; if (absent) return mine ? { ...mine, ms: 450 } : null; const v = sums(), five = v.includes(5), t = Math.max(220, ms + more*(five ? spread(v) - 1 : 2) + (r()*2 - 1)*100); due.delete(s); if (five ? r() >= MISS : v.some(x => x === 4 || x === 6) && r() < slip) { due.set(s, { c: S.beat, ms: t }); return { ms: t, a: { k: 'bell', c: S.beat } }; } return mine ? v.includes(5) ? { ...mine, ms: 1500 + r()*500 } : mine : null; }
  const ai = s => s === S.cur && phase === 'race' ? { k: 'flip', c: S.beat } : null;
  const G = { id: 'halligalli', sit: true, quiet: true, n, size: SIZE, parts: true, state: S, opts, begin, need, step, can, act, gone, ai, idle: ai, rush, claim: a => a?.k === 'bell', sums, five, total: i => size(S.players[i]), done: false, learn(j, c) { face[j] = c; }, face: f, get covered() { return turned && before && five() < 0; }, due, get fresh() { return turned && !before && five() >= 0; }, get known() { return known; }, get race() { return phase === 'race'; }, turn: -1, get phase() { return phase; }, get over() { return phase === 'over'; }, keep: () => ({ hand: S.hand }), restore(k) { S.hand = k.hand; phase = 'over'; } };
  return G;
}
root.HalliGalli = { create, CARDS, SIZE };
if (typeof module !== 'undefined') module.exports = root.HalliGalli;
})(typeof window !== 'undefined' ? window : globalThis);
