// Splendor on the card table: its rules and numbers; the pictures and texts are our own. No page and no clock in here (as uno-rules.js): a card is known by its place j in the shuffled deck,
// G.learn(j, id) tells what lies there once everybody may see it, G.face(j) is that face.
// The deck is shuffled in blocks (G.groups): places 0..39 the first row, 40..69 the second, 70..89 the third, 90..99 the nobles. Ids lie in the same blocks.
//   Moves: { k:'take', g:[colours], back:[colours] }   { k:'keep', j } a card of the display, or { k:'keep', t } the top of a pile, unseen; back as above   { k:'buy', j, v? }   { k:'pass' }   { k:'fold' }
//   back: what is put back when more than ten would be held; v: which noble, when several would come. Colours 0..4, 5 is gold, which stands for any.
(function (root) {
'use strict';
const GROUPS = [40, 30, 20, 10], AT = [0, 40, 70, 90], SIZE = 100, GOAL = 15, HOLD = 10, GOLD = 5, WORTH = 3;
// the cards of the game, by row and by colour (white, blue, green, red, black): the points, then what is asked for in that order of colours
const ROWS = [
  [['0:01111', '0:01211', '0:02201', '0:31001', '0:00021', '0:02002', '0:03000', '1:00400'], ['0:10111', '0:10121', '0:10220', '0:01310', '0:10002', '0:00202', '0:00003', '1:00040'], ['0:11011', '0:11012', '0:01022', '0:13100', '0:21000', '0:02020', '0:00030', '1:00004'], ['0:11101', '0:21101', '0:20102', '0:10013', '0:02100', '0:20020', '0:30000', '1:40000'], ['0:11110', '0:12110', '0:22010', '0:00131', '0:00210', '0:20200', '0:00300', '1:04000']],
  [['1:00322', '1:23030', '2:00142', '2:00053', '2:00050', '3:60000'], ['1:02230', '1:02303', '2:53000', '2:20014', '2:05000', '3:06000'], ['1:30230', '1:23002', '2:42001', '2:05300', '2:00500', '3:00600'], ['1:20023', '1:03023', '2:14200', '2:30005', '2:00005', '3:00060'], ['1:32200', '1:30302', '2:01420', '2:00530', '2:50000', '3:00006']],
  [['3:03353', '4:00007', '4:30036', '5:30007'], ['3:30335', '4:70000', '4:63003', '5:73000'], ['3:53033', '4:07000', '4:36300', '5:07300'], ['3:35303', '4:00700', '4:03630', '5:00730'], ['3:33530', '4:00070', '4:00363', '5:00073']],
];
const NOBLES = ['00440', '00044', '04400', '40004', '44000', '33003', '30033', '03330', '33300', '00333'];      // they come to whoever has these cards
const CARDS = [...ROWS.flatMap((row, t) => row.flatMap((l, c) => l.map(x => ({ t, c, cost: [...x.slice(2)].map(Number), pts: +x[0] })))), ...NOBLES.map(x => ({ t: 3, c: -1, cost: [...x].map(Number), pts: WORTH }))];
const tierOf = j => j < 40 ? 0 : j < 70 ? 1 : j < 90 ? 2 : 3, sum = a => a.reduce((x, y) => x + y, 0);
// what a player gives for a card: stones first, gold for what is missing; null when it is too dear
function price(p, id) { const pay = [0, 0, 0, 0, 0, 0]; let short = 0; CARDS[id].cost.forEach((n, c) => { const due = Math.max(0, n - p.bonus[c]); pay[c] = Math.min(p.tok[c], due); short += due - pay[c]; }); pay[GOLD] = short; return short > p.tok[GOLD] ? null : pay; }

function create(opts = {}) {
  opts = { n: 3, level: 'normal', rand: Math.random, ...opts }; const n = opts.n, SEATS = Array.from({ length: n }, (_, i) => i), PILE = [0, 0, 4, 5, 7][n] || 7;
  const S = { n, hand: 0, first: 0, bank: [], show: [], top: [], guests: [], final: false, players: SEATS.map(() => ({ hole: [], tok: [0, 0, 0, 0, 0, 0], bonus: [0, 0, 0, 0, 0], cards: [], guests: [], pts: 0, folded: false, out: false, score: 0 })), result: null };
  let face = {}, phase = 'over', turn = -1, act0 = null, DR = [];
  const f = j => face[j], P = s => S.players[s], live = () => SEATS.filter(s => !P(s).folded), left = t => AT[t] + GROUPS[t] - S.top[t], shown = () => S.show.flat().filter(j => j !== null);
  const nxt = s => { if (live().length < 2) return s; do s = (s + 1) % n; while (P(s).folded); return s; };
  const fill = (t, i) => { S.show[t][i] = left(t) > 0 ? S.top[t]++ : null; };
  function begin() {
    S.hand++; face = {}; S.bank = [PILE, PILE, PILE, PILE, PILE, 5]; S.top = AT.slice(0, 3); S.show = [[], [], []]; S.final = false; S.result = null; act0 = null; DR = [];
    S.players.forEach(p => Object.assign(p, { hole: [], tok: [0, 0, 0, 0, 0, 0], bonus: [0, 0, 0, 0, 0], cards: [], guests: [], pts: 0 }));
    for (let t = 0; t < 3; t++) for (let i = 0; i < 4; i++) fill(t, i); S.guests = Array.from({ length: n + 1 }, (_, i) => AT[3] + i);
    phase = 'lay'; turn = -1; return [...S.guests, ...S.show.flat()].map(j => [j, 'open']);
  }
  const need = () => phase === 'lay' || phase === 'step' ? [...S.guests, ...shown(), ...(act0 ? [act0.j] : [])].filter(j => f(j) === undefined) : [];
  const drawn = () => DR.splice(0);
  const comes = s => S.guests.filter(j => f(j) !== undefined && CARDS[f(j)].cost.every((n, c) => P(s).bonus[c] >= n));
  const backOk = (p, add, back) => { const h = p.tok.map((x, c) => x + add[c]), over = Math.max(0, sum(h) - HOLD); if (!Array.isArray(back) || back.length !== over) return false; for (const c of back) { if (!Number.isInteger(c) || c < 0 || c > 5 || --h[c] < 0) return false; } return true; };
  const gain = g => { const a = [0, 0, 0, 0, 0, 0]; for (const c of g) a[c]++; return a; };
  function can(s, a) {
    if (!a || s !== turn || phase !== 'play') return false; const p = P(s), back = a.back || [];
    if (a.k === 'fold' || a.k === 'pass') return true;
    if (a.k === 'take') { const g = a.g; if (!Array.isArray(g) || !g.length || g.length > 3 || !g.every(c => Number.isInteger(c) && c >= 0 && c < 5 && S.bank[c] > 0)) return false; const d = new Set(g).size, have = S.bank.slice(0, 5).filter(x => x > 0).length; if (!(g.length === 2 && d === 1 && S.bank[g[0]] >= 4) && !(d === g.length && d === Math.min(3, have))) return false; return backOk(p, gain(g), back); }
    if (a.k === 'keep') { if (p.hole.length > 2) return false; if (a.j !== undefined ? !shown().includes(a.j) : !(Number.isInteger(a.t) && a.t >= 0 && a.t < 3 && left(a.t) > 0)) return false; return backOk(p, gain(S.bank[GOLD] ? [GOLD] : []), back); }
    if (a.k === 'buy') { if (!shown().includes(a.j) && !p.hole.includes(a.j)) return false; const id = f(a.j); return id === undefined || !!price(p, id); }      // a card nobody but its owner has seen is checked in step()
    return false;
  }
  const put = (p, add, back) => { add.forEach((x, c) => { p.tok[c] += x; S.bank[c] -= x; }); for (const c of back) { p.tok[c]--; S.bank[c]++; } };
  const off = j => { for (let t = 0; t < 3; t++) { const i = S.show[t].indexOf(j); if (i >= 0) { fill(t, i); return true; } } return false; };
  function act(s, a) {
    if (!can(s, a)) return null; const p = P(s), back = (a.back || []).slice();
    if (a.k === 'fold') return fold(s); if (a.k === 'pass') { pass(s); return [{ k: 'pass', p: s }]; }
    if (a.k === 'take') { put(p, gain(a.g), back); pass(s); return [{ k: 'take', p: s, g: a.g.slice(), back }]; }
    if (a.k === 'keep') { const gold = S.bank[GOLD] > 0 ? 1 : 0; put(p, gain(gold ? [GOLD] : []), back); let j = a.j; if (j === undefined) { j = S.top[a.t]++; DR.push([j, s]); } else off(j); p.hole.push(j); pass(s); return [{ k: 'keep', p: s, j, open: a.j !== undefined, gold, back }]; }
    act0 = { s, j: a.j, v: a.v }; phase = 'step'; turn = -1; return [];
  }
  let then = null; const pass = s => { then = s; phase = 'step'; turn = -1; };      // whose turn is over: the next one begins when the new cards lie open
  function fold(s) { P(s).folded = true; if (live().length === 1) { finish(); return [{ k: 'fold', p: s }, { k: 'over', w: S.result.w }]; } S.bank = S.bank.map((x, c) => x + P(s).tok[c]); P(s).tok = [0, 0, 0, 0, 0, 0]; pass(s); return [{ k: 'fold', p: s }]; }
  function buy() {
    const { s, j, v } = act0, p = P(s), id = f(j), pay = price(p, id); act0 = null; pass(s); if (!pay) return [{ k: 'bad', p: s, j }];
    pay.forEach((x, c) => { p.tok[c] -= x; S.bank[c] += x; }); const at = shown().includes(j); if (at) off(j); else p.hole = p.hole.filter(x => x !== j); p.cards.push(j); p.bonus[CARDS[id].c]++; p.pts += CARDS[id].pts; const ev = [{ k: 'buy', p: s, j, pay, open: at }];
    const l = comes(s); if (l.length) { const w = l.includes(v) ? v : l[0]; S.guests = S.guests.filter(x => x !== w); p.guests.push(w); p.pts += WORTH; ev.push({ k: 'guest', p: s, j: w }); }
    if (p.pts >= GOAL && !S.final) { S.final = true; ev.push({ k: 'final', p: s }); } return ev;
  }
  // most points; as many: the one with fewer cards; that too the same: they share it
  function finish() { const l = live().sort((a, b) => P(b).pts - P(a).pts || P(a).cards.length - P(b).cards.length || a - b), same = l.length > 1 && P(l[0]).pts === P(l[1]).pts && P(l[0]).cards.length === P(l[1]).cards.length; S.players.forEach(p => { p.score = p.pts; }); S.result = { w: same ? -1 : l[0], points: SEATS.map(s => P(s).pts), order: l }; phase = 'over'; turn = -1; S.first = (S.first + 1) % n; G.done = true; }
  function step() {
    if (phase === 'over' || need().length) return [];
    if (phase === 'lay') { let t = S.first; while (P(t).folded) t = (t + 1) % n; phase = 'play'; turn = t; return [{ k: 'laid' }]; }
    if (phase === 'step') { if (act0) return buy(); const s = then, t = nxt(s), at = x => (x - S.first + n) % n; then = null; if (S.final && at(t) <= at(s)) { finish(); return [{ k: 'over', w: S.result.w }]; } phase = 'play'; turn = t; }      // everybody has had as many turns
    return [];
  }
  function gone(s) { if (phase === 'over') return []; if (s >= 0 && !P(s).folded && live().length === 2) return fold(s); S.hand = Math.max(0, S.hand - 1); S.result = { w: -1, void: true, points: SEATS.map(() => 0) }; phase = 'over'; turn = -1; act0 = null; G.done = false; return [{ k: 'void', p: s }]; }
  // what is put back when there are too many: first what no card within reach asks for
  function spare(s, add, know = f) { const p = P(s), h = p.tok.map((x, c) => x + add[c]), out = [], ids = [...shown(), ...p.hole].map(know).filter(x => x !== undefined), want = [0, 1, 2, 3, 4].map(c => ids.reduce((t, id) => t + Math.max(0, CARDS[id].cost[c] - p.bonus[c])*(1 + CARDS[id].pts), 0)); while (sum(h) > HOLD) { let b = -1, v = -1e9; for (let c = 0; c < 5; c++) if (h[c]) { const x = h[c]*12 - want[c]; if (x > v) { v = x; b = c; } } if (b < 0) b = GOLD; h[b]--; out.push(b); } return out; }
  // a plain player, where the engine cannot run: buys the best it can, else goes for the nearest good card
  function ai(s, know, level = opts.level) {
    const p = P(s), ids = [...shown(), ...p.hole].map(j => [j, know(j)]).filter(x => x[1] !== undefined), r = () => opts.rand()*(level === 'easy' ? 3 : .6), can1 = ids.filter(([, id]) => price(p, id)).map(([j, id]) => [j, CARDS[id].pts*3 + 1 - sum(price(p, id))*.2 + r()]).sort((a, b) => b[1] - a[1]); if (can1.length && (can1[0][1] > 0 || sum(p.tok) > 6)) return { k: 'buy', j: can1[0][0] };
    const goal = ids.map(([j, id]) => { const miss = CARDS[id].cost.map((n, c) => Math.max(0, n - p.bonus[c] - p.tok[c])); return [j, miss, CARDS[id].pts*2.2 + 2 - sum(miss) + r()]; }).sort((a, b) => b[2] - a[2])[0], miss = goal ? goal[1] : [0, 0, 0, 0, 0], g = [0, 1, 2, 3, 4].filter(c => S.bank[c] > 0).sort((a, b) => miss[b] - miss[a] || S.bank[b] - S.bank[a]).slice(0, 3);
    if (g.length) return { k: 'take', g, back: spare(s, gain(g), know) }; if (p.hole.length < 3 && goal && !p.hole.includes(goal[0])) return { k: 'keep', j: goal[0], back: spare(s, gain(S.bank[GOLD] ? [GOLD] : []), know) }; return can1.length ? { k: 'buy', j: can1[0][0] } : { k: 'pass' };
  }
  const G = { id: 'splendor', sit: true, n, size: SIZE, groups: GROUPS, parts: true, state: S, opts, begin, need, step, can, act, gone, drawn, ai, spare, comes, left, done: false, away: () => ({ k: 'pass' }), learn(j, c) { face[j] = c; }, face: f, price: (s, id) => price(P(s), id),
    get turn() { return phase === 'play' ? turn : -1; }, get phase() { return phase; }, get over() { return phase === 'over'; }, idle: (s, know) => ai(s, know, 'normal'),
    keep: () => ({ hand: S.hand, first: S.first, score: S.players.map(p => p.score) }), restore(k) { S.hand = k.hand; S.first = k.first; S.players.forEach((p, i) => { p.score = k.score?.[i] || 0; p.folded = false; }); phase = 'over'; turn = -1; } };
  return G;
}
// the engine of wasm/splendor-ai: the position as this seat may see it, and the answer back as a move
if (root.CardAI) root.CardAI.add('splendor', {
  file: 'splendor-ai.wasm.js', name: 'SPLENDOR_AI_WASM',
  job(G, s, know, level) {
    const S = G.state, L = { easy: [0, 12, 60], normal: [1, 60, 500], hard: [2, 1e6, 1100] }[level] || [1, 500, 900], id = j => j === null ? -1 : G.face(j) ?? know(j) ?? -2 - tierOf(j), own = i => j => i === s ? id(j) : G.face(j) ?? -2 - tierOf(j);
    const pos = [L[0], S.n, s, S.first, S.final ? 1 : 0, ...S.bank, G.left(0), G.left(1), G.left(2), ...S.show.flat().map(id), S.guests.length, ...S.guests.map(id), ...S.players.flatMap((p, i) => [...p.tok, ...p.bonus, p.pts, p.cards.length, p.folded ? 1 : 0, p.hole.length, ...p.hole.map(own(i))])], all = S.players.flatMap(p => [...p.cards, ...p.guests]).map(j => G.face(j)); pos.push(all.length, ...all);
    const at = x => { for (const j of [...S.show.flat(), ...S.players[s].hole]) if (j !== null && id(j) === x) return j; };
    const take = r => { if (!r || r.length < 5) return null; const [k, a, b, c, m] = r, back = r.slice(5, 5 + m); return k === 1 ? { k: 'take', g: [a, b, c].filter(x => x >= 0), back } : k === 2 ? { k: 'buy', j: at(a) } : k === 3 ? { k: 'keep', j: at(a), back } : k === 4 ? { k: 'keep', t: a, back } : { k: 'pass' }; };
    return { pos, more: L[1], ms: L[2], take };
  },
});
const api = { create, CARDS, GROUPS, SIZE, GOAL, HOLD, GOLD, tierOf, price };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Splendor = api;
})(typeof window !== 'undefined' ? window : globalThis);
