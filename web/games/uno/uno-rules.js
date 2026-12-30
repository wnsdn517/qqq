// Uno (uno.html, 우노). No page and no clock in here. As in gostop-rules.js a card is known by its place in the deck (0..107), and the game is told what lies there (the card id)
// only once everybody may see it, so every player's copy runs the same way.
//   const G = Uno.create({ n, level, rounds, stack }); G.begin() -> plan [[place, seat | 'open']]; G.need(), G.step(), G.turn, G.can(seat, a), G.act(seat, a), G.gone(seat), G.keep(), G.restore(k), G.drawn()
// Moves: {k:'play', j, c?, uno?} (c 0-3 the colour named with a wild; uno: true when calling), {k:'draw'}, {k:'pass'} (after a draw, or with an empty pile), {k:'fold'} (on turn)
// Card ids: colour k (0 red, 1 yellow, 2 green, 3 blue) = ids k*25 .. k*25+24: 0 once, 1-9 twice, skip, reverse, +2 twice each. Wilds 100-103, wild +4 104-107. colour 4 = wild / any colour.
(function (root) {
'use strict';
const SIZE = 108, SEATS_MAX = 6;
const colour = id => id >= 100 ? 4 : id/25 | 0;
const value = id => { if (id >= 100) return id < 104 ? 13 : 14; const o = id % 25; return o === 0 ? 0 : o <= 9 ? o : o <= 18 ? o - 9 : o <= 20 ? 10 : o <= 22 ? 11 : 12; };   // 10 skip, 11 reverse, 12 +2, 13 wild, 14 +4
const wild = v => v >= 13, pts = id => { const v = value(id); return v <= 9 ? v : v <= 12 ? 20 : 50; }, bit = c => c < 4 ? 1 << c : 0;
// may card id go on top of top, when the colour now is col (4 = any); pen: cards owed, penK the card that owes them (12 or 14)
function fits(id, top, col, pen, penK, stack) {
  const v = value(id);
  if (pen > 0) return !!stack && v === penK;      // answer +2 with +2, +4 with +4, nothing else
  return wild(v) || col === 4 || colour(id) === col || v === value(top);
}
function create(opts) {
  opts = { n: 3, level: 'normal', rounds: 1, stack: 1, places: 0, rand: Math.random, ...opts };
  const n = opts.n, stack = !!opts.stack, SEATS = Array.from({ length: n }, (_, i) => i);
  const S = { n, order: [], hand: 0, first: 0, dir: 1, col: 4, pen: 0, penK: 0, drew: -1, passes: 0, lack: SEATS.map(() => 0), disc: [], top: 0, won: -2, stack,
    players: SEATS.map(() => ({ hole: [], folded: false, out: false, allIn: false, score: 0 })), result: null };
  let face = {}, phase = 'over', turn = -1, T = null, DR = [];
  const f = j => face[j], folded = s => S.players[s].folded || S.players[s].done, placing = !!opts.places && n > 2, live = () => SEATS.filter(s => !folded(s)), left = () => SIZE - S.top, hole = s => S.players[s].hole, topId = () => f(S.disc[S.disc.length - 1]);
  // the next seat that is still in (k steps on); with fewer than two seats in nobody moves on
  const nxt = (s, k = 1) => { if (live().length < 2) return s; for (let t = 0; t < k; t++) do s = (s + S.dir + n) % n; while (folded(s)); return s; };
  const sumOf = s => hole(s).reduce((a, j) => f(j) === undefined ? a : a + pts(f(j)), 0);
  // the pile is never shuffled again: cards come from the next places; what is left when the pile runs out is given
  function take(s, k) { let m = 0; for (; m < k && left() > 0; m++) { const j = S.top++; hole(s).push(j); DR.push([j, s]); } return m; }
  // every pass in a row with an empty pile (nobody can play) ends the round: the smallest hand wins
  const after = ev => { if (S.passes >= live().length && left() === 0) { S.won = -1; phase = 'end'; turn = -1; } return ev; };

  function begin() {
    S.hand++; face = {}; S.col = 4; S.pen = 0; S.penK = 0; S.drew = -1; S.passes = 0; S.lack = SEATS.map(() => 0); S.disc = []; S.result = null; S.top = 0; S.won = -2; T = null; DR = []; S.dir = 1; S.order = []; S.players.forEach(p => { p.done = false; });      // order: with places, who is through already, the first first
    while (folded(S.first) && live().length > 1) S.first = (S.first + 1) % n;
    S.players.forEach(p => { p.hole = []; p.out = false; p.allIn = false; });
    const order = []; for (let k = 0; k < n; k++) { const s = (S.first + k) % n; if (!folded(s)) order.push(s); }
    const plan = []; let j = 0; for (let r = 0; r < 7; r++) for (const s of order) { hole(s).push(j); plan.push([j++, s]); }
    plan.push([j, 'open']); S.disc = [j]; S.top = j + 1; phase = 'lay'; turn = -1; return plan;
  }
  const need = () => {
    if (phase === 'lay') return S.disc.filter(j => f(j) === undefined);
    if (phase === 'step') return T && f(T.j) === undefined ? [T.j] : [];
    if (phase === 'end') return live().flatMap(hole).filter(j => f(j) === undefined);      // the hands still in play are shown at the end
    return [];
  };
  const drawn = () => DR.splice(0);
  function can(s, a) {
    if (!a || s !== turn || phase !== 'play') return false; if (a.k === 'end') return placing && S.order.length > 0;
    const h = hole(s);
    if (a.k === 'fold') return true;
    if (a.k === 'draw') return S.pen > 0 || S.drew < 0 && left() > 0;
    if (a.k === 'pass') return S.drew >= 0 || S.pen === 0 && left() === 0;
    if (a.k !== 'play' || !h.includes(a.j)) return false;
    if (S.drew >= 0 && a.j !== S.drew) return false;      // after a draw only that card may go, or pass
    if (S.pen > 0 && !stack) return false;
    if (a.c !== undefined && !(Number.isInteger(a.c) && a.c >= 0 && a.c <= 3)) return false;
    const id = f(a.j);
    if (id !== undefined && (!fits(id, topId(), S.col, S.pen, S.penK, stack) || wild(value(id)) && a.c === undefined)) return false;      // faces known here only; else step() checks
    return true;
  }
  function act(s, a) {
    if (!can(s, a)) return null;
    if (a.k === 'play') { T = { s, j: a.j, c: a.c, uno: !!a.uno }; turn = -1; phase = 'step'; return [{ k: 'play', p: s, j: a.j, c: a.c, uno: !!a.uno }]; }
    if (a.k === 'fold') return fold(s); if (a.k === 'end') { S.won = S.order[0]; phase = 'end'; turn = -1; return [{ k: 'enough' }]; }      // only computers are left: the places go by the cards they hold
    if (a.k === 'draw') {
      if (S.pen > 0) { const p = S.pen, m = take(s, p); S.pen = 0; S.penK = 0; S.passes = m ? 0 : S.passes + 1; turn = nxt(s); return after([{ k: 'draw', p: s, n: m, pen: p }]); }
      const m = take(s, 1); S.passes = 0; if (m) { S.drew = hole(s)[hole(s).length - 1]; S.lack[s] |= bit(S.col); }      // drew instead of playing: probably no card of this colour
      return [{ k: 'draw', p: s, n: m }];
    }
    S.passes++; S.drew = -1; turn = nxt(s);
    return after([{ k: 'pass', p: s }]);
  }
  function fold(s) {      // the cards are put away and never shown; with one seat left the round ends, that seat wins
    S.players[s].folded = true; S.players[s].hole = []; S.pen = 0; S.penK = 0; S.drew = -1;
    if (live().length === 1) { const w = S.order[0] ?? live()[0]; finish(w, 0, { left: s }); return [{ k: 'fold', p: s }, { k: 'over', w }]; }
    turn = nxt(s); S.passes = 0; return [{ k: 'fold', p: s }];
  }
  // a card the seat played is public now: it fits, or the seat draws two and loses the turn (never throws, never stuck)
  function resolve() {
    const { s, j, c, uno } = T, id = f(j), h = hole(s), v = value(id); T = null; phase = 'play';
    if (!fits(id, topId(), S.col, S.pen, S.penK, stack) || wild(v) && !(c >= 0 && c <= 3)) { const m = take(s, 2); S.drew = -1; S.passes = 0; turn = nxt(s); return [{ k: 'bad', p: s, n: m }]; }
    h.splice(h.indexOf(j), 1); S.disc.push(j); S.passes = 0; S.drew = -1; S.lack[s] = 0; S.col = wild(v) ? c : colour(id);
    const ev = [{ k: 'put', p: s, j, col: S.col, v }]; let steps = 1;
    if (v === 10) { steps = 2; ev.push({ k: 'skip', p: s }); }
    else if (v === 11) { if (live().length === 2) { steps = 2; ev.push({ k: 'skip', p: s }); } else { S.dir = -S.dir; ev.push({ k: 'rev', p: s }); } }      // two players: reverse is a skip
    else if (v === 12) { S.pen += 2; S.penK = 12; ev.push({ k: 'pen', p: s, n: S.pen }); }
    else if (v === 14) { S.pen += 4; S.penK = 14; ev.push({ k: 'pen', p: s, n: S.pen }); }
    if (h.length === 0 && placing && live().length > 2) { turn = nxt(s, steps); S.players[s].done = true; S.order.push(s); ev.push({ k: 'place', p: s, place: S.order.length }); return ev; }      // the others play on
    if (h.length === 0) { S.won = S.order[0] ?? s; phase = 'end'; turn = -1; return ev; }      // last card: the others' hands are shown
    if (h.length === 1) { if (uno) ev.push({ k: 'call', p: s }); else { const m = take(s, 2); ev.push({ k: 'forgot', p: s, n: m }); } }
    turn = nxt(s, steps); return ev;
  }
  // the round is over: whoever is rid of all cards has won; there are no points, only the cards the others are left with
  function finish(w, extra) {
    const gains = SEATS.map(s => s === w ? 1 : 0), hands = SEATS.map(s => S.players[s].folded ? null : S.players[s].hole.length); if (w >= 0) S.players[w].score++;
    if (placing && w >= 0) { const l = [...S.order, ...live().sort((a, b) => hole(a).length - hole(b).length || a - b)]; extra = { ...extra, places: SEATS.map(s => l.indexOf(s) + 1) }; }
    S.result = { w, points: gains, hands, ...extra }; phase = 'over'; turn = -1; T = null; if (w >= 0) S.first = w; G.done = S.hand >= opts.rounds; return S.result;
  }
  function step() {
    if (phase === 'over' || need().length) return [];
    if (phase === 'lay') { const j = S.disc[0]; S.col = colour(f(j)); let t = S.first; while (folded(t)) t = (t + 1) % n; turn = t; phase = 'play'; return [{ k: 'laid', j }]; }
    if (phase === 'step') return resolve();
    if (phase === 'end') {
      if (S.won >= 0) { finish(S.won); return [{ k: 'over', w: S.won }]; }
      if (S.order.length) { finish(S.order[0]); return [{ k: 'over', w: S.result.w }]; }
      const sums = live().map(s => S.players[s].hole.length), best = Math.min(...sums), ws = live().filter((s, i) => sums[i] === best);
      finish(ws.length === 1 ? ws[0] : -1, { out: true }); return [{ k: 'over', w: S.result.w }];
    }
    return [];
  }
  const away = () => S.pen > 0 || S.drew < 0 && left() > 0 ? { k: 'draw' } : { k: 'pass' };      // for somebody who has left and may come back
  function gone(s) { if (phase === 'over') return []; if (phase === 'end' && s >= 0) { if (folded(s) || hole(s).every(j => f(j) !== undefined)) return []; S.players[s].folded = true; return [{ k: 'fold', p: s }]; } if (s >= 0 && !folded(s) && live().length === 2) return fold(s);      // the one who stays has won
    if (S.order.length) { finish(S.order[0]); return [{ k: 'over', w: S.result.w }]; }      // somebody has won already: that stands
    S.hand = Math.max(0, S.hand - 1); S.result = { w: -1, void: true, points: SEATS.map(() => 0), hands: [] }; phase = 'over'; turn = -1; T = null; G.done = S.hand >= opts.rounds; return [{ k: 'void', p: s }]; }
  // what one seat may play: plays of the hand (a wild in each colour), a draw, a pass
  function options(s, know) {
    if (phase !== 'play' || s !== turn) return [];
    const h = hole(s), out = [], top = topId(), uno = h.length === 2, plays = j => {
      const id = know(j), v = value(id); if (!(S.pen > 0 ? fits(id, top, S.col, S.pen, S.penK, stack) : fits(id, top, S.col, 0, 0, stack))) return;
      if (wild(v)) for (let c = 0; c < 4; c++) out.push({ k: 'play', j, c, uno }); else out.push({ k: 'play', j, uno });
    };
    if (S.drew >= 0) { plays(S.drew); out.push({ k: 'pass' }); return out; }
    if (S.pen > 0) { out.push({ k: 'draw' }); for (const j of h) plays(j); return out; }
    for (const j of h) plays(j); if (left() > 0) out.push({ k: 'draw' }); else out.push({ k: 'pass' }); return out;
  }
  // a plain player for the computer's fallback: easy takes the first sensible card and sometimes forgets to call uno
  function ai(s, know, level = opts.level) {
    const ms = options(s, know); if (!ms.length) return null;
    const cnt = []; for (const j of hole(s)) { const c = colour(know(j)); if (c < 4) cnt[c] = (cnt[c] || 0) + 1; }
    const sc = m => { if (m.k === 'draw') return 1; if (m.k === 'pass') return 0; const id = know(m.j), v = value(id); let x = 10; if (wild(v)) x -= 6; else x += .8*(cnt[colour(id)] || 0); if (v === 10 || v === 11 || v === 12) x += 2.5; if (S.pen > 0) x += 8; return x; };
    if (level === 'easy') { const p = ms.find(m => m.k === 'play' && !wild(value(know(m.j)))) || ms.find(m => m.k === 'play') || ms[0]; const a = { ...p }; if (a.k === 'play' && a.uno && opts.rand() < .3) delete a.uno; return a; }
    let best = null, top = -1e9; for (const m of ms) { const v = sc(m) + (level === 'normal' ? opts.rand()*2 : 0); if (v > top) { top = v; best = m; } }
    return best;
  }
  const G = { id: 'uno', sit: true, n, size: SIZE, parts: true, state: S, opts, begin, need, step, can, act, gone, away, drawn, options, ai, done: false, learn(j, c) { face[j] = c; }, face: j => f(j), left, colour, value,
    get turn() { return phase === 'play' ? turn : -1; }, get phase() { return phase; }, get over() { return phase === 'over'; },
    idle: (s, know) => ai(s, know, 'easy'),
    keep: () => ({ hand: S.hand, first: S.first, score: S.players.map(p => p.score), out: S.players.map(p => p.folded) }),
    restore(k) { S.hand = k.hand; S.first = k.first; S.players.forEach((p, i) => { p.score = k.score?.[i] || 0; p.folded = !!k.out?.[i]; }); phase = 'over'; turn = -1; G.done = S.hand >= opts.rounds; } };
  return G;
}
// the engine of wasm/uno-ai (src/lib.rs) plays hard and normal: the position it may see, and the answer back as a move
if (root.CardAI) root.CardAI.add('uno', {
  file: 'uno-ai.wasm.js', name: 'UNO_AI_WASM',
  job(G, s, know, level) {
    if (level === 'easy') return { only: G.ai(s, know, 'easy') };
    const S = G.state, h = S.players[s].hole, top = G.face(S.disc[S.disc.length - 1]);
    const pos = [s, S.n, S.dir, S.col, S.pen, S.penK, S.stack ? 1 : 0, S.drew >= 0 ? know(S.drew) : -1, top, G.left(), h.length, ...h.map(know),
      ...S.players.flatMap((p, o) => [p.hole.length, p.folded || p.done ? 1 : 0, S.lack[o]]), S.disc.length, ...S.disc.map(j => G.face(j))];
    const take = nums => {
      const code = nums[0];
      if (code === 200) return { k: 'draw' }; if (code === 201) return { k: 'pass' };
      const j = h.find(p => know(p) === code); if (j === undefined) return null;
      const m = { k: 'play', j, uno: h.length === 2 }; if (G.value(code) >= 13) m.c = nums[1]; return m;
    };
    return { pos, more: 1e6, ms: level === 'hard' ? 900 : 400, take };
  },
});
const api = { create, colour, value, pts, fits, SEATS_MAX };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Uno = api;
})(typeof window !== 'undefined' ? window : globalThis);
