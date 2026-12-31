// Dobble (dobble.html, 도블). No page and no clock in here. 55 cards with 8 pictures each; any two share exactly one. Everybody plays at the same time: while G.race is true any seat may act, and the first
// right answer in the common order counts (cards-table.js). A card is known by its place in the deck (0..54) until everybody sees it.
//   const G = Dobble.create({ n, mode }); mode 'tower' take the middle card onto your own, most cards win; 'well' lay your card on the middle one, first without cards wins; 'gift' give the middle card to somebody else, fewest win
// Moves: {k:'hit', c, y, to?} c the place of the middle card that was looked at (an answer to an older one is dropped), y the picture, to the seat that gets it (gift)
(function (root) {
'use strict';
// the projective plane of order 7: 57 cards with 8 of 57 pictures; as in the box two of them are left out
const P = 7, ALL = []; { const L = [[0, 1, 2, 3, 4, 5, 6, 7]]; for (let i = 0; i < P; i++) L.push([0, ...Array.from({ length: P }, (_, j) => 8 + P*i + j)]); for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) L.push([i + 1, ...Array.from({ length: P }, (_, k) => 8 + P*k + (i*k + j) % P)]); ALL.push(...L); }
const SIZE = 55, CARDS = ALL.slice(0, SIZE), same = (a, b) => CARDS[a].find(x => CARDS[b].includes(x)), MODES = ['tower', 'well', 'gift'];
function create(opts) {
  opts = { n: 3, mode: 'tower', level: 'normal', rand: Math.random, ...opts }; const n = opts.n, mode = opts.mode, SEATS = Array.from({ length: n }, (_, i) => i), each = Math.floor((SIZE - 1)/n);
  const S = { n, mode, hand: 0, beat: 0, mid: -1, top: 0, players: SEATS.map(() => ({ hole: [], folded: false, out: false, num: 0 })), result: null }; let face = {}, phase = 'over';
  const f = j => face[j], up = s => S.players[s].hole[0];
  function begin() { S.hand++; S.beat = 0; face = {}; S.result = null; S.players.forEach((p, i) => { p.folded = false; p.hole = [mode === 'well' ? i*each : i]; p.num = mode === 'well' ? each : 0; }); S.mid = mode === 'well' ? n*each : n; S.top = S.mid + 1; phase = 'show'; return [...SEATS.map(i => [up(i), 'open']), [S.mid, 'open']]; }
  const need = () => phase === 'show' ? [S.mid, ...S.players.flatMap(p => p.hole)].filter(j => f(j) === undefined) : [], left = () => mode === 'well' ? 0 : SIZE - S.top + (S.mid >= 0 ? 1 : 0);
  const has = (j, y) => j !== undefined && f(j) !== undefined && CARDS[f(j)].includes(y);
  const can = (s, a) => !!a && a.k === 'hit' && phase === 'race' && s >= 0 && s < n && a.c === S.mid && has(S.mid, a.y) && (mode === 'gift' ? Number.isInteger(a.to) && a.to >= 0 && a.to < n && a.to !== s && has(up(a.to), a.y) : has(up(s), a.y));
  function act(s, a) {
    if (!can(s, a)) return null; const p = S.players[mode === 'gift' ? a.to : s], ev = [{ k: 'hit', p: s, y: a.y, to: mode === 'gift' ? a.to : s, mid: S.mid, up: p.hole[0] }];
    if (mode === 'well') { S.mid = p.hole[0]; p.num--; p.hole = p.num ? [p.hole[0] + 1] : []; if (!p.num) return end(ev); } else { p.hole = [S.mid]; p.num++; if (S.top >= SIZE) { S.mid = -1; return end(ev); } S.mid = S.top++; }
    phase = 'show'; return ev;
  }
  function end(ev, extra) { phase = 'over'; G.done = true; const v = S.players.map(p => mode === 'tower' ? -p.num : p.num), best = Math.min(...v), ws = SEATS.filter(s => v[s] === best); S.result = { w: ws.length > 1 ? -1 : ws[0], ws, nums: S.players.map(p => p.num), places: v.map(x => 1 + v.filter(q => q < x).length), ...extra }; ev.push({ k: 'over', w: S.result.w }); return ev; }
  function step() { if (phase !== 'show' || need().length) return []; phase = 'race'; S.beat++; return [{ k: 'show', first: S.beat === 1 }]; }
  function gone(s) { if (phase === 'over') return []; if (n === 2 && s >= 0) { phase = 'over'; G.done = true; S.result = { w: 1 - s, ws: [1 - s], nums: S.players.map(p => p.num), places: SEATS.map(i => i === s ? 2 : 1), left: s }; return [{ k: 'over', w: 1 - s }]; } S.hand = Math.max(0, S.hand - 1); S.result = { w: -1, void: true, ws: [], nums: [], places: [] }; phase = 'over'; return [{ k: 'void', p: s }]; }
  // the computer sees at once what fits; what makes it easy or hard is how long it looks
  function ai(s) { if (phase !== 'race') return null; if (mode !== 'gift') return { k: 'hit', c: S.mid, y: same(f(S.mid), f(up(s))) }; const l = SEATS.filter(i => i !== s), to = l[opts.rand()*l.length | 0]; return { k: 'hit', c: S.mid, y: same(f(S.mid), f(up(to))), to }; }
  const LOOK = { easy: 4200, normal: 2700, hard: 1700 }, crowd = Math.pow(Math.max(1, n - 1), .28), delay = level => { const r = () => opts.rand() + opts.rand() + opts.rand() - 1.5; return Math.max(800, (LOOK[level] || LOOK.normal)*crowd*Math.exp(r()*.65)); };
  const G = { id: 'dobble', sit: true, quiet: true, n, mode, size: SIZE, parts: true, state: S, opts, begin, need, step, can, act, gone, ai, delay, claim: a => a?.k === 'hit', left, done: false, learn(j, c) { face[j] = c; }, face: f, up, get race() { return phase === 'race'; }, turn: -1, get phase() { return phase; }, get over() { return phase === 'over'; }, idle: ai,
    keep: () => ({ hand: S.hand }), restore(k) { S.hand = k.hand; phase = 'over'; } };
  return G;
}
root.Dobble = { create, CARDS, SIZE, MODES, same };
if (typeof module !== 'undefined') module.exports = root.Dobble;
})(typeof window !== 'undefined' ? window : globalThis);
