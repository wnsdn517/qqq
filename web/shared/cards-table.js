// A table of cards for one player and the computer, or for several people in a room (holdem.html, gostop.html). The rules (holdem-rules.js, gostop-rules.js) know nothing of either.
//
//   const T = CardsTable.create({ rules(opts) -> G, opts, seats: [{ k: 'me' | 'ai' | 'human', name }], me, level, ui })   alone with the computer; T.begin()
//   const R = CardsTable.room({ id, host, code, name, opts, count, rules, ui, net })                                 a room; R.start() by the host, R.leave()
//   T.act(a): my move. T.know(j): the card at place j of the deck if I may see it. T.G: the rules' copy here
//   ui: { deal(plan), play(events) -> promise, turn(seat), learn(j), room(room), over(done), gone(why), cheat(), busy(on) }
//
// In a room everybody runs the same rules. The host only puts the moves in order ('x', numbered); the cards are dealt by mpoker.js among the people, so a card in somebody's hand is never in another
// browser. The computer's seats belong to the host's browser. A message that did not arrive is sent again when the line comes back (Pipe), so a short break is not noticed; whoever stays away
// for GRACE takes the keys along: that hand ends without a winner (while the cards are still being shuffled they are simply shuffled again), and the computer plays the seat until its owner is back.
// The host may step out too (R.pause -> what the room needs to open again, room({ back })): the others wait for BACK
(function (root) {
'use strict';
const MP = root.MPoker || (typeof require === 'function' ? require('./mpoker.js') : null), LIMIT = 30000, GRACE = 25000, QUIET = 9000, MIX = 45000, BEAT = 3000;      // QUIET: no sign of life, the line counts as broken; GRACE: how long it may stay so
const wait = ms => new Promise(ok => setTimeout(ok, ms)), copy = x => JSON.parse(JSON.stringify(x));

// the cards when nobody else is there
function alone(size, tell, was) { const d = was ? was.slice() : Array.from({ length: size }, (_, i) => i), r = new Uint32Array(1), at = n => { root.crypto.getRandomValues(r); return r[0] % n; }; if (!was) for (let i = size - 1; i > 0; i--) { const j = at(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return { order: d, ready: Promise.resolve(), deal(j, who) { if (who === 'open') tell.open(j, d[j]); else tell.mine(j, d[j]); }, show(j) { tell.open(j, d[j]); }, lacks: () => [], audit() { } }; }

function create(o) {
  const ui = o.ui, T = { me: o.me || 0, seats: o.seats, G: null, limit: 0, stopped: false };
  let G = T.G = o.rules(o.opts), deck = null, owner = {}, mine = {}, open = {}, asked = new Set(), acts = [], busy = false, dealing = 0, again = false, hand = 0, told = '', since = 0;
  const has = s => o.has ? o.has(s) : true;      // the seats whose cards this browser holds: mine and, for the host, the computer's
  root.CardAI?.warm(); T.know = j => open[j] ?? (owner[j] === T.me ? mine[j] : undefined); const seen = j => open[j] ?? mine[j];
  const tell = { mine(j, c) { mine[j] = c; if (owner[j] === T.me) ui.learn?.(j); if (!asked.has(j) || !has(owner[j])) pump(); else { deck.show(j); } pump(); }, open(j, c) { open[j] = c; pump(); } };

  // a hand begins: d a deck that is ready, k what is carried over from the last one
  T.deal = async (d, k) => { const my = ++hand; dealing = 1; if (k) G.restore(k); T.kept = G.keep();      // nobody plays before the cards lie there
    owner = {}; mine = {}; open = {}; asked = new Set(); acts = acts.filter(x => x.h === undefined || x.h >= my); told = ''; deck = d || alone(G.size, tell); if (!o.send && deck.order) { T.log = { deck: deck.order, keep: T.kept, acts: acts.map(x => [x.p, x.a]) }; o.kept?.(); } d?.hook?.(tell); T.hand = my; const plan = G.begin(); since = performance.now(); for (const [j, who] of plan) if (who !== 'open') owner[j] = who; await deck.ready; if (my !== hand || T.stopped) return; ui.busy?.(false); for (const [j, who] of plan) { if (who === 'open') asked.add(j); deck.deal(j, who === 'open' ? 'open' : o.party ? o.party(who) : who); } dealing = 2; await ui.deal(plan); if (my !== hand) return; dealing = 0; pump(); };
  function ask(js) { for (const j of js) { if (open[j] !== undefined) { G.learn(j, open[j]); continue; } if (asked.has(j)) continue; asked.add(j); if (owner[j] === undefined) deck.deal(j, 'open'); else if (has(owner[j]) && mine[j] !== undefined) deck.show(j); } for (const j of js) if (open[j] !== undefined) G.learn(j, open[j]); }
  async function pump() {
    if (busy || dealing) { again = true; return; } busy = true;
    try {
      do {
        again = false; if (T.stopped || dealing) return; const my = hand;
        if (G.over) { if (told !== 'over') { told = 'over'; if (o.audit !== 'end' || G.done) deck.audit(); ui.over(G.done); o.after?.(G.done); } break; }
        const need = G.need(); if (need.length) { ask(need); if (G.need().length) { if (told !== 'need' + need) { told = 'need' + need; since = performance.now(); } if (!again) break; continue; } }
        const s = G.turn; let ev;
        if (s >= 0) {
          let a = null; while (acts.length && !a) { const x = acts.shift(); if (x.p === s) a = x.a; }
          if (!a) { const key = hand + ':' + G.turn + G.phase + (T.n = (T.n || 0)); if (told !== key) { told = key; since = performance.now(); T.until = o.limit ? Date.now() + o.limit : 0; ui.turn(s); if (has(s) && s !== T.me) think(s, key); } if (!again) break; continue; }
          ev = G.act(s, a); if (!ev) { again = true; continue; } T.n = (T.n || 0) + 1;
        } else ev = G.step();
        if (ev.length) await ui.play(ev); else ui.state?.(); if (my === hand) again = true; else break;
      } while (again);
    } finally { busy = false; } if (again && !dealing) pump();
  }
  // the computer's move, a little at a time; never at once
  async function think(s, key) {
    const t0 = performance.now(), least = (ui.pace?.(s) ?? 700); await wait(30); let a = await root.CardAI?.move(G, s, seen, o.level?.(s)); if (told !== key || T.stopped) return; if (a) { /* the engine has answered; without it the rules' own plain player does */ } else if (G.think) { const it = G.think(s, seen, o.level?.(s)); let x = it.next(), t = performance.now(); while (!x.done) { if (performance.now() - t > 11) { await wait(0); t = performance.now(); if (told !== key) return; } x = it.next(); } a = x.value; } else a = G.ai(s, seen);
    await wait(Math.max(0, least - performance.now() + t0)); if (told === key && !T.stopped) T.push(s, a);
  }
  T.push = (s, a) => { if (o.send) o.send(s, a); else { T.log?.acts.push([s, a]); o.kept?.(); acts.push({ p: s, a }); pump(); } };
  // a hand left behind: the same cards, and what was played is played again
  T.resume = x => { acts = x.acts.map(([p, a]) => ({ p, a })); return T.deal(alone(G.size, tell, x.deck), x.keep); };
  // the shuffling came to nothing: back to before this hand
  T.redo = () => { hand++; dealing = 0; acts = []; told = ''; G.restore(T.kept); }; Object.defineProperty(T, 'mixing', { get: () => dealing === 1 });
  T.got = (s, a, h) => { acts.push({ p: s, a, h }); pump(); };
  T.act = a => { if (G.turn !== T.me || !G.can(T.me, a)) return false; T.push(T.me, a); return true; };
  T.idle = () => { if (G.turn === T.me) T.push(T.me, G.idle(T.me, seen)); };
  T.gone = async p => { if (G.over) return; while (busy || dealing === 2) await wait(30); if (G.over) return; const ev = G.gone(p); told = ''; if (dealing) { hand++; dealing = 0; ui.busy?.(false); } await ui.play(ev); pump(); };
  // host: what the table is waiting for, how long, and for whom
  T.waits = () => { const ms = performance.now() - since; if (G.over || T.stopped) return null; if (dealing === 1) return { ms, who: [], mix: true }; const need = G.need(); if (need.length) return { ms, who: need.flatMap(j => open[j] !== undefined ? [] : owner[j] !== undefined && !has(owner[j]) ? [owner[j]] : deck.lacks(j).map(q => o.seatOf ? o.seatOf(q) : q)), need: true }; return G.turn >= 0 && !has(G.turn) ? { ms, who: [G.turn] } : null; };
  T.next = () => { if (G.over && !G.done) return T.deal(null); }; T.begin = () => T.deal(null); T.rest = () => { since = performance.now(); }; T.stop = () => { T.stopped = true; hand++; }; T.poke = pump;
  return T;
}

// messages that arrive in order and only once, over a line that may break
function Pipe(on) {
  const P = { raw: null, got: 0 }; let n = 0, out = [];
  P.send = m => { out.push({ i: ++n, m }); if (P.raw) P.raw.send({ i: n, m, g: P.got }); }; P.quiet = m => P.raw?.send({ q: m, g: P.got }); P.trim = g => { while (out.length && out[0].i <= g) out.shift(); };
  P.take = w => { if (!w || typeof w !== 'object') return; if (Number.isInteger(w.g)) P.trim(w.g); if (w.q) return on(w.q); if (w.i !== P.got + 1 || !w.m) return; P.got++; on(w.m); }; P.again = (raw, g) => { P.raw = raw; P.trim(g); for (const x of out) raw.send({ ...x, g: P.got }); }; return P;
}

const clean = s => String(s || '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 16), rnd = () => Array.from(root.crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

function room(o) {
  const ui = o.ui, host = o.host, tok = o.tok || rnd(), R = { host, me: host ? 0 : -1, code: o.code, room: null, table: null, tok, closed: false }, timers = [], GR = o.grace || GRACE, QT = Math.min(QUIET, GR), LIM = o.limit || LIMIT;
  let net = null, inn = [], kinds = [], decks = new Map(), early = new Map(), n = 0, up = null, lastUp = Date.now(), dialing = false, mixed = null, keepBack = o.back?.keep || null;      // inn: the people in this hand; kinds: who plays each seat in it
  const every = (ms, f) => { const t = setInterval(f, ms); timers.push(t); }, later = (ms, f) => { const t = setTimeout(f, ms); timers.push(t); return t; }, humans = () => R.room.seats.map((s, i) => s.k === 'human' && (i === 0 || pipes[i]?.raw) ? i : -1).filter(i => i >= 0);
  const pipes = [], toks = [], off = [];      // host: the line to each guest, whose it is, since when it is broken
  const all = (m, but) => { for (let i = 1; i < pipes.length; i++) if (i !== but && pipes[i]) pipes[i].send(m); };

  // ----- the hidden deck of one hand -----
  function deckFor(tag, ps) {
    if (decks.has(tag)) return decks.get(tag); const size = R.table.G.size; let tell = null; const kept = [], say = (f, ...a) => { if (tell) tell[f](...a); else kept.push([f, a]); };
    if (ps.length === 1) { const d = alone(size, { mine: (j, c) => say('mine', j, c), open: (j, c) => say('open', j, c) }); d.hook = t => { tell = t; kept.splice(0).forEach(([f, a]) => t[f](...a)); }; decks.set(tag, d); return d; }
    let ok, d = null; const me = ps.indexOf(R.me), D = MP.table({ me, n: ps.length, size, yield: typeof window !== 'undefined' ? true : undefined, allow: () => false, send: (m, to) => { m = copy(m); if (host && to !== undefined && d) d.at = ps[to]; const dests = to === undefined ? ps.filter(s => s !== R.me) : [ps[to]]; if (host) for (const s of dests) pipes[s]?.send({ t: 'mp', tag, from: 0, m }); else up.send({ t: 'mp', tag, to: to === undefined ? -1 : ps[to], m }); } });
    d = { D, ps, at: 0, ready: new Promise(r => { ok = r; }), deal: (j, who) => D.deal(j, who), show: j => D.show(j), lacks: j => D.lacks(j), audit: () => D.audit(), hook(t) { tell = t; kept.splice(0).forEach(([f, a]) => t[f](...a)); } };
    D.onReady = () => ok(); D.onCard = (j, c) => say('mine', j, c); D.onShow = (j, c) => say('open', j, c); D.onCheat = why => { if (!d.dead && !R.closed) { R.why = why; ui.cheat?.(why); } }; const show = d.show; d.show = j => { const c = D.hand.get(j); if (show(j)) say('open', j, c); };
    decks.set(tag, d); const q = early.get(tag); early.delete(tag); if (me === 0) D.start(); if (q) for (const [from, m] of q) hear(tag, from, m); return d;
  }
  function hear(tag, from, m) { const d = decks.get(tag); if (!d) { if (early.size > 8 && !early.has(tag)) return; const q = early.get(tag) || []; if (q.length < 2000) q.push([from, m]); early.set(tag, q); return; } if (d.dead || !d.ps) return; const p = d.ps.indexOf(from); if (p >= 0) d.D.on(p, m); }

  // ----- what the host has put in order, the same for everybody -----
  function apply(x) {
    if (R.closed) return;
    if (x.k === 'deal') {
      kinds = x.kinds; inn = x.ps; R.room.seats = x.seats; R.room.phase = 'play'; const inIt = inn.includes(R.me); if (!R.table) make(); R.table.seats = x.seats; ui.room?.(R.room); if (!inIt) { ui.watch?.(); return; }
      const d = deckFor(x.tag, inn); if (!d.done) ui.busy?.(true); d.ready.then(() => { d.done = true; }); for (const [t, y] of decks) if (y !== d && t !== x.next && !y.keep) { if (o.audit !== 'end') y.dead = true; } R.table.deal(d, x.keep); return;
    }
    if (x.k === 'mix') { if (x.ps.includes(R.me) && R.table) { const d = deckFor(x.tag, x.ps); d.ready.then(() => { d.done = true; }); } return; }
    if (x.k === 'act') return inn.includes(R.me) && R.table?.got(x.p, x.a); if (x.k === 'gone') { const d = decks.get(x.tag); if (d) d.dead = true; if (inn.includes(R.me)) { ui.left?.(x.p); x.redo ? R.table?.redo() : R.table?.gone(x.p); } }
  }
  const order = x => { all({ t: 'x', x: copy(x) }); apply(copy(x)); };
  function make() {
    R.table = create({ rules: o.rules, opts: R.room.opts, seats: R.room.seats, me: R.me, limit: LIM, audit: o.audit, ui, level: o.level, has: s => s === R.me || host && kinds[s] === 'ai', party: s => Math.max(0, inn.indexOf(s)), seatOf: q => inn[q], send: (p, a) => host ? order({ k: 'act', p, a }) : up.send({ t: 'act', a }), after: done => { if (host && !done) later(o.pause ?? 5200, R.next); if (done) { R.room.phase = 'done'; ui.room?.(R.room); } } });
    R.table.limit = LIM; if (keepBack) { R.table.G.restore(keepBack); keepBack = null; }
  }
  // host: the next hand, with whoever is here now
  R.next = () => {
    if (!host || R.closed || R.room.phase !== 'play' || !R.table.G.over || R.table.G.done) return; const ps = humans(), key = ps.join('.'), seats = R.room.seats.map((s, i) => ({ k: ps.includes(i) ? 'human' : 'ai', name: s.name })), tag = mixed?.key === key ? mixed.tag : `${++n}:${key}`; mixed = null;
    const K = R.table.G.keep(); order({ k: 'deal', tag, ps, kinds: seats.map(s => s.k), seats, keep: K.hand ? K : null }); R.room.seats.forEach((s, i) => { if (toks[i]) R.room.seats[i].tok = 1; });
    if (ps.length > 1) { mixed = { key, tag: `${++n}:${key}` }; const m = mixed; R.table.G.done || later(600, () => { if (mixed === m) order({ k: 'mix', tag: m.tag, ps }); }); }      // the cards of the hand after this are shuffled while this one is played
  };
  R.start = () => { if (!host || R.room.phase !== 'lobby') return; R.room.phase = 'play'; R.room.seats.forEach((s, i) => { if (s.k === 'open') R.room.seats[i] = { k: 'ai', name: aiName(i) }; }); make(); R.table.G.done = false; R.next(); };
  R.rematch = () => { if (!host || R.room.phase !== 'done') return; R.room.phase = 'lobby'; R.table.stop(); R.table = null; decks.forEach(d => { d.dead = true; }); decks.clear(); all({ t: 'again' }); ui.again?.(); R.start(); };
  const aiName = i => o.names?.[i] || 'AI ' + i;
  const spread = () => { all({ t: 'room', room: copy(R.room) }); ui.room?.(R.room); };
  R.setCount = c => { if (!host || R.room.phase !== 'lobby') return; const S = R.room.seats; while (S.length > c && S[S.length - 1].k !== 'human') S.pop(); while (S.length < c) S.push({ k: 'open', name: '' }); spread(); }; R.setOpts = x => { if (host && R.room.phase === 'lobby') { Object.assign(R.room.opts, x); spread(); } };

  // ----- lines -----
  function lost(i) {      // host: guest i stays away: the computer takes the seat from the next hand on
    const was = inn.includes(i) && !R.table?.G.over && R.room.phase === 'play', redo = was && R.table.mixing; pipes[i]?.raw?.close?.(); if (pipes[i]) pipes[i].raw = null; off[i] = 0; pipes[i] = null; mixed = null;
    if (R.room.phase === 'lobby') { toks[i] = ''; R.room.seats[i] = { k: 'open', name: '' }; return spread(); } R.room.seats[i] = { k: 'ai', name: R.room.seats[i].name }; if (was) { const tag = [...decks].find(([, d]) => d.ps?.includes(i) && d.ps.join() === inn.join() && !d.dead)?.[0]; order({ k: 'gone', p: i, tag, redo }); inn = inn.filter(x => x !== i); } spread(); if (redo) R.next();
  }
  function onHost(i, m) {
    if (m.t === 'act') { if (R.table && inn.includes(i) && m.a && typeof m.a.k === 'string' && JSON.stringify(m.a).length < 300) order({ k: 'act', p: i, a: m.a }); return; }
    if (m.t === 'mp') { if (typeof m.tag !== 'string' || m.tag.length > 40 || !m.m) return; if (Number.isInteger(m.to) && m.to >= 0 && decks.has(m.tag)) decks.get(m.tag).at = m.to; if (m.to === -1 || m.to === 0) hear(m.tag, i, m.m); for (let s = 1; s < pipes.length; s++) if (s !== i && pipes[s] && (m.to === -1 || m.to === s)) pipes[s].send({ t: 'mp', tag: m.tag, from: i, m: m.m }); return; }
    if (m.t === 'bye') return lost(i);      // its place is kept for it
  }
  function guest(m) {
    if (m.t === 'room') { R.room = m.room; return ui.room?.(R.room); } if (m.t === 'x') return apply(m.x); if (m.t === 'mp') return hear(m.tag, m.from, m.m); if (m.t === 'again') { R.table?.stop(); R.table = null; decks.forEach(d => { d.dead = true; }); decks.clear(); return ui.again?.(); } if (m.t === 'bye' || m.t === 'kick') return end(m.t);
  }
  function end(why) { if (R.closed) return; R.closed = true; timers.forEach(t => { clearInterval(t); clearTimeout(t); }); R.table?.stop(); setTimeout(() => { try { net?.close(); } catch { } }, 300); if (why) ui.gone?.(why); }
  R.leave = () => { if (host) all({ t: 'bye' }); else up?.send({ t: 'bye' }); end(''); };
  // the host steps out: what the room needs to open again where it was. A hand under way is dealt anew, and the host's stake stays with the others
  R.snap = () => { const t = R.table, G = t?.G; return { code: o.code, toks: toks.slice(), room: copy(R.room), keep: !t ? null : G.over ? G.keep() : t.mixing ? t.kept : G.without?.(0) || t.kept }; };
  R.pause = () => { const s = R.snap(); end(''); return s; };
  R.kick = i => { pipes[i]?.send({ t: 'kick' }); toks[i] = ''; later(150, () => lost(i)); };

  let away = ''; const absent = l => { const k = l.join(); if (k !== away) { away = k; ui.away?.(l); } };
  if (host) {
    if (o.back) { R.room = o.back.room; o.back.toks.forEach((t, i) => { toks[i] = t; }); const were = R.room.seats.map((s, i) => i && s.k === 'human' ? i : 0).filter(Boolean); for (const i of were) R.room.seats[i] = R.room.phase === 'lobby' ? { k: 'open', name: '' } : { k: 'ai', name: R.room.seats[i].name };
      if (R.room.phase === 'play') { make(); const t0 = Date.now(), look = () => { if (R.closed) return; if (were.every(i => pipes[i]?.raw) || Date.now() - t0 > (o.gather || 14000)) R.next(); else later(300, look); }; later(300, look); } }
    else R.room = { opts: { ...o.opts }, phase: 'lobby', seats: Array.from({ length: o.count }, (_, i) => i ? { k: 'open', name: '' } : { k: 'human', name: clean(o.name) || '손님' }) };
    R.open = x => { net = x; net.onLink = link => {
      let i = -1, win = 0, cnt = 0; link.onclose = () => { if (i > 0 && pipes[i]?.raw === link) { pipes[i].raw = null; off[i] = Date.now(); if (R.room.phase === 'lobby') lost(i); } };
      link.onmsg = w => {
        const now = Date.now(); if (now - win > 1000) { win = now; cnt = 0; } if (++cnt > 900 || R.closed) return link.close(); if (i > 0) { if (pipes[i]?.raw === link) { off[i] = 0; pipes[i].seen = now; pipes[i].take(w); } return; }
        const m = w?.hello; if (!m || typeof m.tok !== 'string' || !/^[0-9a-f]{24}$/.test(m.tok)) return link.close(); const S = R.room.seats, name = clean(m.name) || '손님'; i = toks.findIndex(t => t === m.tok);
        if (i > 0 && pipes[i] && m.got > 0) { const old = pipes[i].raw; pipes[i].raw = null; if (old && old !== link) old.close(); link.send({ hi: { seat: i, got: pipes[i].got } }); pipes[i].seen = now; off[i] = 0; return pipes[i].again(link, m.got); }      // the line was only broken
        if (i > 0 && pipes[i]) { const keep = m.tok; lost(i); toks[i] = keep; } if (i < 1) { i = S.findIndex((s, k) => k && s.k === 'open'); if (i < 0) i = S.findIndex((s, k) => k && s.k === 'ai' && !toks[k]); if (i < 0) i = R.room.phase === 'play' ? S.findIndex((s, k) => k && s.k === 'ai') : -1; }
        const out = R.table?.G.state.players?.[i]?.out; if (i < 1 || R.room.phase === 'done' || out) { link.send({ q: { t: 'kick' } }); i = -1; link.send({ full: 1 }); return; }
        toks[i] = m.tok; const at = i; pipes[i] = Pipe(x => onHost(at, x)); pipes[i].raw = link; pipes[i].seen = now; off[i] = 0; S[i] = { k: 'human', name }; mixed = null; link.send({ hi: { seat: i, got: 0, new: 1 } }); spread();
      }; }; };
    let beat = Date.now(); every(BEAT, () => {
      const now = Date.now(), slept = now - beat > BEAT*2.2; beat = now; if (slept) { for (let i = 1; i < pipes.length; i++) if (pipes[i]) { pipes[i].seen = now; if (off[i]) off[i] = now; } R.table?.rest(); }      // it was this browser that slept, not theirs
      for (let i = 1; i < pipes.length; i++) { const p = pipes[i]; if (!p) continue; if (p.raw && now - p.seen > QT) { const r = p.raw; p.raw = null; off[i] = now; r.close(); } p.quiet({ t: 'ping' }); if (!p.raw && off[i] && now - off[i] >= GR) lost(i); }
      const l = []; for (let i = 1; i < pipes.length; i++) if (pipes[i] && !pipes[i].raw) l.push(i); if (l.join() !== away) for (let i = 1; i < pipes.length; i++) pipes[i]?.quiet({ t: 'away', l }); absent(l);
      const w = R.table?.waits(); if (!w) return; if (w.mix) { const at = [...decks.values()].findLast(d => !d.dead && !d.done && d.ps?.join() === inn.join())?.at; if (w.ms > MIX && at > 0 && pipes[at]) lost(at); return; } if (w.need ? w.ms > GR : w.ms > LIM + 8000) for (const i of new Set(w.who)) if (i > 0 && pipes[i]?.raw) { lost(i); break; }      // where the line is broken, GRACE decides
    });
  } else {
    up = Pipe(guest); R.open = x => { net = x; net.onLink = link => {
      lastUp = Date.now(); link.onclose = () => { if (up.raw === link) { up.raw = null; redial(); } };
      link.onmsg = w => { lastUp = Date.now(); if (w?.full) return end('full'); if (w?.hi) { if (R.ok && w.hi.new) { up.raw = null; up = Pipe(guest); decks.forEach(d => { d.dead = true; }); decks.clear(); early.clear(); inn = []; if (w.hi.seat !== R.me) { R.table?.stop(); R.table = null; } if (R.table) { R.me = w.hi.seat; ui.watch?.(); } } R.me = w.hi.seat; R.ok = true; dialing = false;      // new: the host counts from the beginning again
         up.again(link, w.hi.got); return ui.line?.(true); } if (w?.q?.t === 'away') return absent((Array.isArray(w.q.l) ? w.q.l : []).filter(i => i !== R.me)); if (w?.q?.t === 'ping') { up.trim(w.g); link.send({ q: { t: 'pong' }, g: up.got }); return; } up.take(w); };
      link.send({ hello: { tok, name: o.name, got: up.got } });
    }; };
    let calls = 0; async function redial() { if (R.closed) return; if (!R.ok) return end('fail'); const my = ++calls; dialing = true; ui.line?.(false); const t0 = Date.now(); while (!R.closed && my === calls && Date.now() - t0 < (o.wait || 120000)) { try { net?.close(); } catch { } try { R.open(await o.dial()); } catch { } await wait(o.retry || 4000); if (up.raw) return; } if (!up.raw && my === calls) end('lost'); }
    let beat = Date.now(); every(BEAT, () => { const now = Date.now(); if (now - beat > BEAT*2.2) lastUp = Math.max(lastUp, now - QT + BEAT + 500); beat = now; if (up.raw && now - lastUp > QT) { const r = up.raw; up.raw = null; r.close(); redial(); } });
    every(1000, () => { const t = R.table; if (t && !R.closed && t.until && t.G.turn === R.me && Date.now() > t.until) { t.until = Date.now() + 5000; t.idle(); } });
  }
  if (host) every(1000, () => { const t = R.table; if (t && t.until && t.G.turn === 0 && Date.now() > t.until) { t.until = Date.now() + 5000; t.idle(); } });
  return R;
}
const api = { create, room, rnd, LIMIT };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CardsTable = api;
})(typeof window !== 'undefined' ? window : globalThis);
