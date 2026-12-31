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
// Somebody who comes (back) while the computer plays the seat takes it over at once (G.sit): the cards of that seat stay with the host, who tells them to that person alone ('sit', 'see').
// At every turn each browser tells the host a sum of what lies on its table; where one differs the hand is dealt anew.
// The host may step out too (R.pause -> what the room needs to open again, room({ back })): the others wait for BACK
(function (root) {
'use strict';
const MP = root.MPoker || (typeof require === 'function' ? require('./mpoker.js') : null), LIMIT = 30000, GRACE = 45000, QUIET = 8000, KEYS = 25000, MIX = 45000, HOLD = 40000, STAY = 20000, ENOUGH = 90000, HEIR = 7000, BEAT = 3000, EYES = 100;      // QUIET: no sign of life, the line counts as broken; GRACE: how long it may stay so; KEYS: how long a card may stay shut while the line of whoever has the key stands
const wait = ms => new Promise(ok => setTimeout(ok, ms)), copy = x => JSON.parse(JSON.stringify(x));

// the cards when nobody else is there
function alone(size, tell, was, groups) { const d = was ? was.slice() : Array.from({ length: size }, (_, i) => i), r = new Uint32Array(1), at = n => { root.crypto.getRandomValues(r); return r[0] % n; }; if (!was) { let a = 0; for (const k of groups || [size]) { for (let i = k - 1; i > 0; i--) { const j = at(i + 1); [d[a + i], d[a + j]] = [d[a + j], d[a + i]]; } a += k; } } return { order: d, ready: Promise.resolve(), deal(j, who) { if (who === 'open') tell.open(j, d[j]); else tell.mine(j, d[j]); }, show(j) { tell.open(j, d[j]); }, lacks: () => [], audit() { } }; }

function create(o) {
  const ui = o.ui, T = { me: o.me || 0, seats: o.seats, G: null, limit: 0, stopped: false };
  let G = T.G = o.rules(o.opts), deck = null, owner = {}, mine = {}, open = {}, asked = new Set(), acts = [], busy = false, dealing = 0, again = false, hand = 0, told = '', since = 0, turnNo = 0, left = null;
  const has = s => o.has ? o.has(s) : true;      // the seats whose cards this browser holds: mine and, for the host, the computer's
  root.CardAI?.warm(); T.know = j => open[j] ?? (owner[j] === T.me ? mine[j] : undefined); const seen = j => open[j] ?? mine[j];
  const tell = { mine(j, c) { mine[j] = c; if (owner[j] !== undefined) o.mine?.(j, c, owner[j]); if (owner[j] === T.me) ui.learn?.(j); if (!asked.has(j) || !has(owner[j])) pump(); else { deck.show(j); } pump(); }, open(j, c) { open[j] = c; o.opened?.(j, c); pump(); } }; T.opened = (j, c) => { tell.open(j, c); };

  // cards drawn from the pile while the hand goes on (G.drawn() -> [[place, seat]], once each; a game without it deals only at the beginning)
  const draw = () => { for (const [j, who] of G.drawn?.() || []) { owner[j] = who; deck.deal(j, o.party ? o.party(who) : who); } };
  // a hand begins: d a deck that is ready, k what is carried over from the last one
  // the clock of a look starts with the frame that shows the card, not with the moment it was worked out
  const drawn = key => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (told === key) { T.at = performance.now(); o.seen?.(G.state.beat); } }); else o.seen?.(G.state.beat); };
  T.deal = async (d, k) => { const my = ++hand; dealing = 1; if (k) G.restore(k); T.kept = G.keep();      // nobody plays before the cards lie there
    T.k = 0; owner = {}; mine = {}; open = {}; asked = new Set(); acts = acts.filter(x => x.h === undefined || x.h >= my); told = ''; deck = T.deck = d || alone(G.size, tell, null, G.groups); if (!o.send && deck.order) { T.log = { deck: deck.order, keep: T.kept, acts: acts.map(x => [x.p, x.a]) }; o.kept?.(); } d?.hook?.(tell); T.hand = my; const plan = G.begin(); since = performance.now(); for (const [j, who] of plan) if (who !== 'open') owner[j] = who; await deck.ready; if (my !== hand || T.stopped) return; ui.busy?.(false); for (const [j, who] of plan) { if (who === 'open') asked.add(j); deck.deal(j, who === 'open' ? 'open' : o.party ? o.party(who) : who); } dealing = 2; await ui.deal(plan); if (my !== hand) return; dealing = 0; pump(); };
  function ask(js) { for (const j of js) { if (open[j] !== undefined) { G.learn(j, open[j]); continue; } if (asked.has(j)) continue; asked.add(j); if (owner[j] === undefined) deck.deal(j, 'open'); else if (has(owner[j]) && mine[j] !== undefined) deck.show(j); } for (const j of js) if (open[j] !== undefined) G.learn(j, open[j]); }
  // somebody has gone for good. It stands in line with the moves, so every table does it at the same place: at a turn, or where a card needs the key that is gone
  function parting() {
    const x = acts[0]; if (x?.gone === undefined) return null; if (G.over) { acts.shift(); x.then?.(); return []; }
    const need = G.need(), stuck = need.some(j => open[j] === undefined && (owner[j] === x.gone || deck.lacks(j).some(q => (o.seatOf ? o.seatOf(q) : q) === x.gone))); if (G.turn < 0 && !G.race && !(need.length && (stuck || x.gone < 0 || performance.now() - x.at > 6000))) return null;
    acts.shift(); T.k++; const ev = G.gone(x.gone); if (G.over) x.then?.(); told = ''; return ev;
  }
  // only what lies on the table: what a browser keeps for itself (how somebody plays, what was shown) is not the same for one who came later
  const OWN = new Set(['moves', 'ups', 'log', 'last', 'style', 'shown', 'lack', 'score', 'money', 'place', 'result']), sum = () => { const t = JSON.stringify([G.turn, G.phase, G.state], (k, v) => OWN.has(k) ? undefined : v); let h = 5381; for (let i = 0; i < t.length; i++) h = h*33 + t.charCodeAt(i) | 0; return h; };
  async function pump() {
    if (busy || dealing) { again = true; return; } busy = true;
    try {
      do {
        again = false; if (T.stopped || dealing) return; const my = hand;
        if (G.over) { if (told !== 'over') { told = 'over'; if (o.audit !== 'end' || G.done) deck.audit(); ui.over(G.done); o.after?.(G.done); } break; }
        const bye = parting(); if (bye) { if (bye.length) await ui.play(bye); if (my === hand) { again = true; continue; } break; }
        const need = G.need(); if (need.length) { ask(need); for (const j of need) if (open[j] === undefined && o.cut?.(owner[j])) deck.D?.reveal?.(o.party ? o.party(owner[j]) : owner[j], j); if (G.need().length) { if (told !== 'need' + need) { told = 'need' + need; since = performance.now(); } if (!again) break; continue; } }
        const s = G.turn; let ev;
        if (G.race) {      // everybody at once: the first answer that is right counts, in the order all tables have in common
          while (acts.length && !ev && acts[0].gone === undefined) { const x = acts.shift(); T.k++; ev = G.act(x.p, x.a); if (ev) o.acted?.(x.p, x.a); }
          if (!ev) { if (acts.length) { again = true; continue; } const key = hand + ':race' + G.state.beat + '/' + turnNo; if (told !== key) { told = key; since = performance.now(); T.until = 0; T.at = since; ui.turn(-1); drawn(key); o.sum?.(T.k, sum()); rush(key); } if (!again) break; continue; }
        } else if (s >= 0) {
          let a = null; while (acts.length && !a && acts[0].gone === undefined) { const x = acts.shift(); if (x.p === s) a = x.a; T.k++; } if (!a && acts.length) { again = true; continue; }
          if (!a) { const key = hand + ':' + G.turn + G.phase + (T.n = (T.n || 0)) + '/' + turnNo; if (told !== key) { told = key; since = performance.now(); T.until = o.limit ? Date.now() + o.limit : 0; ui.turn(s); o.sum?.(T.k, sum()); if (o.absent?.(s)) { const h = hand; wait(o.absent(s)).then(() => { if (told === key && h === hand && !T.stopped) T.push(s, !o.alone?.(s) && G.away?.(s) || { k: 'fold' }); }); } else if (s !== T.me && (o.plays ? o.plays(s) : has(s))) think(s, key); } if (!again) break; continue; }
          ev = G.act(s, a); if (!ev) { again = true; continue; } T.n = (T.n || 0) + 1; o.acted?.(s, a);
        } else ev = G.step();
        draw(); const next = G.race !== undefined && G.need(), t0 = performance.now(); if (next?.length) ask(next);      // where all play at once the keys for the next card travel while the last one is still being shown
        since = performance.now(); if (ev.length) await ui.play(ev); else ui.state?.(); if (next?.length) T.early = performance.now() - t0; since = performance.now(); if (my === hand) again = true; else break;
      } while (again);
    } finally { busy = false; } if (again && !dealing) pump();
  }
  // where all play at once: every seat of the computer looks for as long as its level does, and so do the seats of those who have left
  function rush(key) { const l = G.state.players.map((_, i) => i).filter(i => i !== T.me && (o.plays ? o.plays(i) : has(i)) || o.absent?.(i)); for (const i of l) { const r = G.rush ? G.rush(i, o.level?.(i), !!o.absent?.(i)) : { ms: G.delay(o.level?.(i), l.length) }; if (r) wait(r.ms).then(() => { const a = told === key && !T.stopped && G.race && (r.a || G.ai(i)); if (a) T.push(i, a); }); } }
  // the computer's move, a little at a time; never at once
  async function think(s, key) {
    const t0 = performance.now(), least = (ui.pace?.(s) ?? 700); await wait(30); while (G.sees && !G.sees(s, seen)) { if (told !== key || T.stopped) return; await wait(30); } if (G.can(s, { k: 'end' }) && G.state.players.every((p, i) => p.done || p.folded || i !== T.me && (o.plays ? o.plays(i) : has(i)))) { await wait(900); if (told === key && !T.stopped) T.push(s, { k: 'end' }); return; }      // everybody who is somebody has a place: the computers need not play it out
    let a = await root.CardAI?.move(G, s, seen, o.level?.(s)); if (told !== key || T.stopped) return; if (a) { /* the engine has answered; without it the rules' own plain player does */ } else if (G.think) { const it = G.think(s, seen, o.level?.(s)); let x = it.next(), t = performance.now(); while (!x.done) { if (performance.now() - t > 11) { await wait(0); t = performance.now(); if (told !== key) return; } x = it.next(); } a = x.value; } else a = G.ai(s, seen);
    await wait(Math.max(0, least - performance.now() + t0)); if (told === key && !T.stopped) T.push(s, a);
  }
  T.push = (s, a) => { if (o.send) o.send(s, a); else { T.log?.acts.push([s, a]); o.kept?.(); acts.push({ p: s, a }); pump(); } };
  // a hand left behind: the same cards, and what was played is played again
  T.resume = x => { acts = x.acts.map(([p, a]) => ({ p, a })); return T.deal(alone(G.size, tell, x.deck), x.keep); };
  // the shuffling came to nothing: back to before this hand
  T.redo = () => { hand++; dealing = 0; acts = []; told = ''; G.restore(T.kept); }; Object.defineProperty(T, 'mixing', { get: () => dealing === 1 });
  T.got = (s, a, h) => { if (busy && s !== T.me && G.claim?.(a)) ui.slow?.(s); acts.push({ p: s, a, h }); pump(); };
  T.act = a => { if (G.turn !== T.me && !G.race || !G.can(T.me, a)) return false; T.push(T.me, a); return true; };
  T.idle = () => { if (G.turn === T.me) T.push(T.me, G.idle(T.me, seen)); };
  T.gone = (p, then) => { if (G.over && !acts.length) return then?.(); const x = { gone: p, then, at: performance.now(), h: hand }, h = hand; acts.push(x); pump(); setTimeout(() => { if (h !== hand || T.stopped || !acts.includes(x)) return; if (dealing === 1) { hand++; dealing = 0; ui.busy?.(false); x.h = hand; } pump(); }, 6100); };
  // the seat changes hands between the computer and a person: whoever was thinking stops; the cards of a seat that lie open to this browser
  T.retake = () => { turnNo++; told = ''; pump(); }; T.cards = p => Object.fromEntries(Object.entries(mine).filter(([j]) => owner[j] === p));
  // into a hand that is under way: what was played is played again at once, the cards I may see are told by the host
  T.follow = (x, d) => { acts = x.acts.map(a => a.k === 'gone' ? { gone: a.p, at: performance.now() } : { p: a.p, a: a.a }); return T.deal(d || { ready: Promise.resolve(), deal() { }, show() { }, lacks: () => [], audit() { }, hook(t) { for (const j in x.mine) t.mine(+j, x.mine[j]); for (const j in x.open) t.open(+j, x.open[j]); } }, x.keep); }; T.see = (j, c) => tell.mine(j, c);
  T.lacking = () => { const l = new Set(); if (deck?.D) for (const j of [...Object.keys(owner), ...G.need().filter(j => open[j] === undefined)]) for (const q of deck.lacks(+j)) l.add(q); return [...l]; };      // the parties whose key is missing for a card that has been dealt
  // host: what the table is waiting for, how long, and for whom
  T.waits = () => { const ms = performance.now() - since; if (G.over || T.stopped) return null; if (dealing === 1) return { ms, who: [], mix: true }; const need = G.need(); if (need.length) return { ms, who: need.flatMap(j => open[j] !== undefined ? [] : owner[j] !== undefined && !has(owner[j]) ? [owner[j]] : deck.lacks(j).map(q => o.seatOf ? o.seatOf(q) : q)), need: true }; return G.turn >= 0 && G.turn !== T.me && !(o.plays ? o.plays(G.turn) : has(G.turn)) ? { ms, who: [G.turn] } : null; };
  Object.defineProperty(T, 'behind', { get: () => acts.length > 0 });      // more has been played already than is shown here
  T.next = () => { if (G.over && !G.done) return T.deal(null); }; T.begin = () => T.deal(null); T.rest = () => { since = performance.now(); }; T.stop = () => { T.stopped = true; hand++; }; T.poke = pump;
  return T;
}

// messages that arrive in order and only once, over a line that may break
function Pipe(on) {
  const P = { raw: null, got: 0 }; let n = 0, out = [];
  P.send = m => { out.push({ i: ++n, m, t: Date.now() }); if (P.raw) P.raw.send({ i: n, m, g: P.got }); }; P.quiet = m => P.raw?.send({ q: m, g: P.got }); P.trim = g => { while (out.length && out[0].i <= g) out.shift(); };
  P.take = w => { if (!w || typeof w !== 'object') return; if (Number.isInteger(w.g)) P.trim(w.g); if (w.q) return on(w.q); if (w.i !== P.got + 1 || !w.m) return; P.got++; on(w.m); }; P.again = (raw, g) => { P.raw = raw; P.trim(g); for (const x of out) { x.t = Date.now(); raw.send({ i: x.i, m: x.m, g: P.got }); } };
  P.heal = () => { if (P.raw && out.length && Date.now() - out[0].t > 8000) P.again(P.raw, 0); }; return P;      // what was never answered got lost: once more
}

const clean = s => String(s || '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 16), rnd = () => Array.from(root.crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

const print = async s => Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
function room(o) {
  const ui = o.ui, host = o.host, tok = o.tok || rnd(), R = { host, me: host ? o.back?.home || 0 : -1, home: o.back?.home || 0, code: o.code, gen: o.gen || 0, room: null, table: null, tok, closed: false }, timers = [], GR = o.grace || GRACE, QT = Math.max(Math.min(QUIET, GR), BEAT*2.5), LIM = o.limit || LIMIT;
  let net = null, inn = [], kinds = [], decks = new Map(), early = new Map(), n = 0, up = null, lastUp = Date.now(), dialing = false, mixed = null, quits = new Set(), parts = new Set(), heirs = [], passed = false, sees = false, probes = 0, redial = null, keepBack = o.back?.keep || null, book = null, quitAt = [], count = 0, sent = null, held = false, far = new Set(), sums = new Map(), odd = 0, dealt = '', cutOff = [], lackAt = {}, out = false, asking = false, ahead = null;      // R.home: the seat of the host (whoever takes a room over stays where they sit). From EYES on: people who only look on.
  // cutOff: whose keys were put together from the pieces the others keep; out: my own net is down (host). inn: the people in this hand; kinds: who plays each seat in it; book: what was put in order in this hand; far: seats a person plays though their cards lie with the host
  const every = (ms, f) => { const t = setInterval(f, ms); timers.push(t); }, later = (ms, f) => { const t = setTimeout(f, ms); timers.push(t); return t; }, humans = () => R.room.seats.map((s, i) => s.k === 'human' && (i === R.home || pipes[i]?.raw) ? i : -1).filter(i => i >= 0);
  const pipes = [], toks = [], off = [];      // host: the line to each guest, whose it is (a hash: whoever takes the room over must know them again, but not be able to pass for them), since when it is broken
  const lostChips = i => !!R.table?.G.state.players?.[i]?.out;      // no stake left: looks on, and has no key to the cards
  const all = (m, but) => { for (let i = 0; i < pipes.length; i++) if (i !== but && pipes[i]) pipes[i].send(m); };

  // ----- the hidden deck of one hand -----
  function deckFor(tag, ps, was) {      // was: what this browser kept of it
    if (decks.has(tag)) return decks.get(tag); if (!ps.includes(R.me)) { const d = { ready: Promise.resolve(), done: true, deal() { }, show() { }, lacks: () => [], audit() { } }; decks.set(tag, d); return d; } const size = R.table.G.size; let tell = null; const kept = [], say = (f, ...a) => { if (tell) tell[f](...a); else kept.push([f, a]); };
    if (ps.length === 1) { const d = alone(size, { mine: (j, c) => say('mine', j, c), open: (j, c) => say('open', j, c) }, was?.order, R.table.G.groups); d.hook = t => { tell = t; kept.splice(0).forEach(([f, a]) => t[f](...a)); }; decks.set(tag, d); return d; }
    let ok, d = null; const me = ps.indexOf(R.me), D = MP.table({ me, n: ps.length, size, groups: R.table.G.groups, saved: was?.D, yield: typeof window !== 'undefined' ? true : undefined, allow: () => false, send: (m, to) => { m = copy(m); if (host && to !== undefined && d) d.at = ps[to]; const dests = to === undefined ? ps.filter(s => s !== R.me) : [ps[to]]; if (host) for (const s of dests) pipes[s]?.send({ t: 'mp', tag, from: R.home, m }); else up.send({ t: 'mp', tag, to: to === undefined ? -1 : ps[to], m }); } });
    d = { D, ps, at: -1, ready: new Promise(r => { ok = r; }), deal: (j, who) => D.deal(j, who), show: j => D.show(j), lacks: j => D.lacks(j), audit: () => D.audit(), hook(t) { tell = t; if (was) { for (const [j, c] of D.hand) t.mine(j, c); for (const [j, c] of D.shown) t.open(j, c); } kept.splice(0).forEach(([f, a]) => t[f](...a)); } }; if (was) { ok(); d.done = true; }
    D.onReady = () => ok(); D.onCard = (j, c) => say('mine', j, c); D.onShow = (j, c) => say('open', j, c); D.onCheat = why => { if (!d.dead && !R.closed) { R.why = why; ui.cheat?.(why); } }; const show = d.show; d.show = j => { const c = D.hand.get(j); if (show(j)) say('open', j, c); };
    decks.set(tag, d); const q = early.get(tag); early.delete(tag); if (me === 0 && !was) D.start(); if (q) for (const [from, m] of q) hear(tag, from, m); return d;
  }
  function hear(tag, from, m) { const d = decks.get(tag); if (!d) { if (early.size > 8 && !early.has(tag)) return; const q = early.get(tag) || []; if (q.length < 2000) q.push([from, m]); early.set(tag, q); return; } if (d.dead || !d.ps) return; const p = d.ps.indexOf(from); if (p >= 0) d.D.on(p, m); }

  // ----- what the host has put in order, the same for everybody -----
  function apply(x) {
    if (R.closed) return;
    if (x.k === 'deal') {
      count = 0; sent = null; far.clear(); sums.clear(); dealt = x.tag; book = { deal: x, acts: [], open: {} }; kinds = x.kinds; inn = x.ps; R.room.seats = x.seats; R.room.phase = 'play'; const inIt = inn.includes(R.me); quits.clear(); parts.clear(); cutOff = []; sees = !inIt && (R.me >= EYES || x.keep?.ps?.[R.me]?.[1] === 1); if (!R.table) make(); R.table.seats = x.seats; ui.room?.(R.room); if (!inIt && !sees) { ui.watch?.(); return; }
      const d = deckFor(x.tag, inn); if (!d.done) ui.busy?.(true); lackAt = {}; d.ready.then(() => { d.done = true; if (R.table?.G.parts) d.D?.guard(d.ps.map((_, i) => i)); }); for (const [t, y] of decks) if (y !== d && t !== x.next && !y.keep) { if (o.audit !== 'end') y.dead = true; } R.table.deal(d, x.keep); return;
    }
    if (x.k === 'mix') { if (x.ps.includes(R.me) && R.table) { const d = deckFor(x.tag, x.ps); d.ready.then(() => { d.done = true; }); } return; }
    if (x.k === 'open') return (sees || far.has(R.me)) && R.table?.opened(x.j, x.c); if (x.k === 'quit') { quits.add(x.p); if (x.p === R.me) sent = null; quitAt[x.p] = Date.now(); if (x.cut) { cutOff.push(x.p); parts.add(x.p); hand()?.D?.recover(inn.indexOf(x.p)); R.table?.poke(); } ui.left?.(x.p); if (host && (R.table?.G.turn === x.p || R.table?.G.race)) R.table.retake(); return; } if (x.k === 'here') { quits.delete(x.p); ui.left?.(-1); return; } if (x.k === 'back') return resume(x);
    if (x.k === 'view') { book = null; dealt = x.deal.tag; far.clear(); quits = new Set(x.quits); sees = true; kinds = x.deal.kinds; inn = x.deal.ps; R.room.phase = 'play'; if (!R.table) make(); R.table.seats = R.room.seats; ui.sit?.(); R.table.follow({ ...x, keep: x.deal.keep }); return; }      // only to look on: what lies open, and nothing else
    if (x.k === 'sit') { book = null; dealt = x.deal.tag; far.clear(); far.add(R.me); sees = false; kinds = x.deal.kinds; inn = x.deal.ps; R.room.phase = 'play'; if (!R.table) make(); R.table.seats = R.room.seats; ui.sit?.(); R.table.follow({ ...x, keep: x.deal.keep }); return; }
    if (x.k === 'see') return far.has(R.me) && R.table?.see(x.j, x.c);
    const mine = sees || inn.includes(R.me) || far.has(R.me); if (book && (x.k === 'act' || x.k === 'gone')) book.acts.push(x);
    if (x.k === 'act') { judge(x); if (Array.isArray(x.v)) ui.times?.(x.v.slice(0, 8)); } if (x.k === 'act' || x.k === 'gone') count++;
    if (x.k === 'act') return mine && R.table?.got(x.p, x.a); if (x.k === 'gone') { const d = decks.get(x.tag), dead = () => { if (d) d.dead = true; }; if (x.redo || !mine) dead(); if (mine) { ui.left?.(x.p); x.redo ? R.table?.redo() : R.table?.gone(x.p, dead); } }
  }
  // ----- back into the hand I was in: the same cards, and what was played meanwhile -----
  // what this browser keeps of the hand under way (its keys are of no use to anybody else)
  R.saved = () => { const t = R.table, d = t?.deck; if (!t || t.G.over || t.mixing || !d || !dealt || !inn.includes(R.me) || quits.has(R.me)) return null; const D = d.D?.save(); return D || d.order ? { tag: dealt, ps: inn.slice(), acts: book?.acts, D, order: d.D ? undefined : d.order } : null; };
  function resume(x) { try { back(x); } finally { for (const p of x.cuts || []) { parts.add(p); hand()?.D?.recover?.(inn.indexOf(p)); } } }
  function back(x) {
    const d = decks.get(x.deal.tag), t = R.table; quits = new Set(x.quits);
    if (t && d && t.deck === d && dealt === x.deal.tag) { const seen = count; for (const a of x.acts.slice(seen)) apply(a); if (sent && sent.n === x.acts.length) up.send({ t: 'act', a: sent.a }); d.D?.again(); d.D?.tell(); return; }      // only the host was away
    const h = o.hold; if (h?.tag !== x.deal.tag) return; dealt = x.deal.tag; book = { deal: x.deal, acts: x.acts.slice(), open: {} }; far.clear(); sees = false; kinds = x.deal.kinds; inn = x.deal.ps; R.room.phase = 'play'; count = x.acts.length; if (!R.table) make(); R.table.seats = R.room.seats; const e = deckFor(dealt, inn, h); o.hold = null; ahead = h.acts?.length > x.acts.length ? h : null; e.D?.again(); e.D?.tell(); ui.sit?.(); R.table.follow({ acts: x.acts, keep: x.deal.keep }, e);
  }
  // host: the room is open again and the hand goes on where it was; who sat in it is waited for as if their line were broken
  function revive(h) {
    n = h.n; book = h.book; dealt = book.deal.tag; kinds = book.deal.kinds; inn = book.deal.ps; h.quits.forEach(i => { quits.add(i); quitAt[i] = 0; }); h.parts.forEach(i => parts.add(i)); cutOff = h.cuts || []; keepBack = null; make(); for (const i of inn) if (i !== R.home && !quits.has(i)) { pipes[i] = Pipe(() => { }); pipes[i].blank = true; off[i] = Date.now() + (h.gone === undefined ? 0 : i === h.gone ? Math.min(STAY, GR) - GR : Math.min(STAY, GR)); }      // gone: the host that has been waited for already
    const d = deckFor(dealt, inn, h.deck); ui.sit?.(); R.table.follow({ acts: book.acts.slice(), keep: book.deal.keep }, d); if (h.mine) order({ k: 'act', p: R.home, a: h.mine });
  }
  // host: the sums of all tables for the same turn have to be the same
  function agree(i, k, x) { if (!R.table || R.table.G.over) return; let m = sums.get(k); if (!m) { if (sums.size > 400) return; sums.set(k, m = {}); } m[i] = x; if (m[R.home] === undefined || R.table.k < k) return; for (const s in m) if (m[s] !== m[R.home] && !m.told) { m.told = 1; R.odd = ++odd; const tag = [...decks].find(([, d]) => d === R.table.deck)?.[0]; if (odd < 4) order({ k: 'gone', p: -1, tag }); return; } }
  const hand = () => R.table?.deck;
  // host: where all play at once the line must not decide who was first. The way to each guest and back is measured here (no clock of a guest is asked, there is nothing to set back). A card that nobody has seen yet
  // opens for the host too only when the keys of all guests have come, so a guest is behind only by the slowest line of the others, never by more than the own (and by all of the own when the keys came while the last card was still being shown: t.early, how long that took); a card that is known already is seen by the host at once.
  // That much is taken off, no more than LAG, and the first claim is held for as long as an earlier one may still be on its way
  // What is compared in the end is how long each has looked: a guest says how long that was from the moment the card stood on its own screen (a slow phone shows it later). That is believed as far as it agrees with what
  // is measured here: on an even line LIE and no more in the guest's favour, on an uneven one as much more as that line is seen to waver. The first claim is held as long as the wavering may delay an earlier one, no longer
  // than until everybody has claimed
  const LAG = 300, LIE = 50, WAVE = 160, sway = i => { const l = pipes[i]?.trips; if (!(l?.length > 2)) return 40; const q = l.slice().sort((a, b) => a - b); return Math.min(WAVE, q.at(-1) - q[0]); }, trip = i => { const l = pipes[i]?.trips; return l?.length ? Math.min(LAG, l.slice().sort((a, b) => a - b)[l.length >> 1]) : 0; }; let claims = [];
  // A guest says when the card stands on its screen (look): from then on its own time runs, not from an estimate. Such a word may come later than the line explains, by SLOW and no more, on the first card of a hand, where
  // the keys take their time, by FIRST. Who has not seen the card yet is waited for, UNSEEN at the longest
  const SLOW = 120, FIRST = 2500, UNSEEN = 600; let first = {};
  function put(p, a, ms) {
    const t = R.table, G = t?.G; if (!G?.race || !G.claim || !claims.length && !G.claim(a)) return order({ k: 'act', p, a }); if (first.h !== dealt) first = { h: dealt, b: G.state.beat }; const beat = G.state.beat, slow = beat === first.b, now = () => performance.now(), on = inn.filter(i => i !== R.home && !quits.has(i) && pipes[i]?.raw);
    const line = i => G.known ? trip(i) : trip(i) + Math.max(t.early || 0, ...on.filter(k => k !== i).map(trip)) - Math.max(t.early || 0, ...on.map(trip)), looks = i => { const l = pipes[i]?.look; return l?.h === dealt && l.b === beat ? l : null; }, late = i => !on.includes(i) ? 0 : looks(i) ? Math.min(looks(i).at - t.at, line(i) + (slow ? FIRST : SLOW)) : line(i);
    const seen = now() - late(p); claims.push({ p, a, t: Number.isFinite(ms) && ms >= 0 && on.includes(p) && a.c === G.state[G.id === 'dobble' ? 'mid' : 'beat'] ? Math.max(t.at + ms, seen - LIE - sway(p)) : p === R.home && Number.isFinite(ms) ? t.at + Math.max(0, ms) : seen }); if (claims.length > 1) return claims.check();
    // whoever sits here, the computers too, may still be quicker as long as the clock here has not come to the look that was claimed; the others by their lines later
    const mine = claims, since = now(), out = () => { const l = claims.sort((x, y) => x.t - y.t); claims = []; if (!R.closed && R.table === t) l.forEach((x, i) => order({ k: 'act', p: x.p, a: x.a, ...(i ? null : { v: [...l.map(y => [y.p, y.t - t.at]), ...[...G.due || []].filter(([k, d]) => d.c === l[0].a.c && d.ms > l[0].t - t.at && !l.some(y => y.p === k)).map(([k, d]) => [k, d.ms])].map(([k, ms]) => [k, Math.round(ms)]) }) })); };
    claims.check = () => { if (claims !== mine) return; const left = Math.min(...claims.map(x => x.t)) - now(), end = since + (slow ? FIRST : UNSEEN) - now(), w = Math.max(left, ...on.filter(i => pipes[i]?.raw && !quits.has(i) && !claims.some(x => x.p === i)).map(i => !looks(i) && (slow || pipes[i].look?.h === dealt && pipes[i].look.b >= beat - 1) ? end : Math.min(end, left + late(i) + 25 + sway(i)))); if (w > .5) later(w, mine.check); else out(); };
    claims.check();
  }
  const order = x => { all({ t: 'x', x: copy(x) }); apply(copy(x)); };
  // everybody watches over the order: with the first claim the host says who answered after how many ms, and each table compares it with what it knows. Told are plain facts: how often I was quicker and yet came
  // second (or the host kept the times to itself), and whose answers come quicker than anybody's can
  // how long I looked before I pressed: until the finger came down, not until this page got round to it
  const looked = () => { const now = performance.now(), at = R.table.at, s = ui.stamp?.() ?? now; return Math.max(0, (s >= at && s <= now && now - s < 250 ? s : now) - at); };
  const TOL = 90, QUICK = 180, watch = { n: 0, bad: 0, ms: {}, told: new Set() }; let press = null;
  function judge(x) {
    const G = R.table?.G; if (!G?.claim?.(x.a)) return; const me = press?.n === count && press.tag === dealt ? press.ms : null, v = Array.isArray(x.v) ? x.v : null, w = v?.[0]; if (!v && me === null) return;
    const say = (key, ...a) => { if (!watch.told.has(key)) { watch.told.add(key); ui.unfair?.(...a); } };
    if (!host && me !== null) { press = null; watch.n++; if (!v || w[0] !== R.me && me + TOL < w[1]) watch.bad++; if (watch.bad >= 4 && watch.bad*2 >= watch.n) say('late', 'late', R.home, watch.bad); }
    if (w && w[0] !== R.me && kinds[w[0]] === 'human' && Number.isFinite(w[1])) { const l = watch.ms[w[0]] ||= []; l.push(w[1]); if (l.length > 12) l.shift(); const m = l.slice().sort((a, b) => a - b)[l.length >> 1]; if (l.length >= 7 && m < QUICK) say('q' + w[0], 'quick', w[0], Math.max(0, m)); }
  }
  function make() {
    // I came back into a hand that is behind what I saw of it: my own moves are made again as they were, the cards have been drawn for them
    const own = Object.create(ui); own.turn = s => { ui.turn(s); const t = R.table, w = s === R.me && ahead?.tag === dealt && ahead.acts[t.k]; if (w?.p === s && w.a) setTimeout(() => { if (R.table === t) t.act(w.a); }, 0); };
    R.table = create({ cut: s => s !== undefined && cutOff.includes(s) && quits.has(s), rules: o.rules, opts: R.room.opts, seats: R.room.seats, me: R.me, limit: LIM, audit: o.audit, ui: own, level: o.level, has: s => s === R.me || host && kinds[s] === 'ai', party: s => Math.max(0, inn.indexOf(inn.includes(s) ? s : R.home)), seatOf: q => inn[q], absent: s => host && quits.has(s) && (R.table.G.sit && !cutOff.includes(s) ? Math.max(500, Math.min(STAY, GR) - Date.now() + (quitAt[s] || 0)) : 500), alone: s => R.table.G.state.players?.filter((p, i) => !p.folded && !quits.has(i)).length < 2 && Date.now() - (quitAt[s] || 0) > Math.min(ENOUGH, GR*2), plays: s => host && kinds[s] === 'ai' && !far.has(s), mine: (j, c, s) => { if (host && far.has(s)) pipes[s]?.send({ t: 'x', x: { k: 'see', j, c } }); }, seen: b => { if (!host && inn.includes(R.me)) up.quiet({ t: 'look', h: dealt, b }); }, sum: (k, x) => host ? agree(R.home, k, x) : up.quiet({ t: 'sum', h: dealt, k, x }),
      opened: (j, c) => { if (book) book.open[j] = c; if (host) { for (const i of far) pipes[i]?.send({ t: 'x', x: { k: 'open', j, c } }); for (let i = EYES; i < pipes.length; i++) pipes[i]?.send({ t: 'x', x: { k: 'open', j, c } }); } if (host && inn.length < humans().length) for (const i of humans()) if (i !== R.home && !inn.includes(i) && lostChips(i)) pipes[i].send({ t: 'x', x: { k: 'open', j, c } }); },
      // folded: my keys to the pile are of no use to me, and the others need not wait for my line. Not where one browser alone would then hold them all
      acted: (s, a) => { if (host || s !== R.me || a.k !== 'fold' || !R.table.G.parts) return; const P = R.table.G.state.players, left = new Set(P.flatMap((p, i) => p.out || p.folded ? [] : [inn.includes(i) ? i : 0])); if (left.size > 1) hand()?.D?.part(); },
      send: (p, a) => host ? put(p, a, R.table.G.claim?.(a) ? looked() : undefined) : sent?.n === count && sent.tag === dealt && !(R.table.G.claim?.(a) && !R.table.G.claim(sent.a)) ? 0 : (sent = { n: count, a, tag: dealt }, press = R.table.G.claim?.(a) ? { n: count, tag: dealt, ms: looked() } : press, up.send({ t: 'act', a, ...(R.table.G.claim?.(a) ? { ms: Math.round(looked()*10)/10 } : null) })),      // once only: what I have done may have been heard though no answer came
      after: done => { if (host && !done) later(R.table.G.state.result?.void ? Math.min(1500, o.pause ?? 5200) : o.pause ?? 5200, R.next); if (done) { R.room.phase = 'done'; host ? spread() : ui.room?.(R.room); } } });
    R.table.limit = LIM; if (keepBack) { R.table.G.restore(keepBack); keepBack = null; }
  }
  // host: the next hand, with whoever is here now
  R.next = () => {
    if (!host || R.closed || R.room.phase !== 'play' || !R.table.G.over || R.table.G.done) return; seatEyes(false); const ps = humans().filter(i => i === R.home || !lostChips(i)), key = ps.join('.'), here = humans(), seats = R.room.seats.map((s, i) => ({ k: here.includes(i) ? 'human' : 'ai', name: s.name })), tag = mixed?.key === key ? mixed.tag : `${++n}:${key}`; mixed = null;
    const K = R.table.G.keep(); order({ k: 'deal', tag, ps, kinds: seats.map(s => s.k), seats, keep: K }); R.room.seats.forEach((s, i) => { if (toks[i]) R.room.seats[i].tok = 1; });
    if (ps.length > 1) { mixed = { key, tag: `${++n}:${key}` }; const m = mixed; R.table.G.done || later(600, () => { if (mixed === m) order({ k: 'mix', tag: m.tag, ps }); }); }      // the cards of the hand after this are shuffled while this one is played
  };
  // a new game does not begin over the head of somebody whose line is just being mended: it waits for them, though not for ever
  let holding = false; const missing = () => pipes.map((p, i) => i < EYES && p && !p.raw && !p.blank && off[i] && Date.now() - off[i] < 25000 ? i : -1).filter(i => i >= 0);
  function gather(go) { if (holding) return true; if (!missing().length) return false; holding = true; const t0 = Date.now(); ui.waiting?.(missing()); const look = () => { if (R.closed) return; if (missing().length && Date.now() - t0 < Math.min(12000, GR)) return later(200, look); ui.waiting?.([]); go(); holding = false; }; later(200, look); return true; }
  R.more = () => up?.send({ t: 'more' });      // a guest would like another game
  R.start = kept => { if (!host || R.room.phase !== 'lobby' || kept !== true && gather(() => R.start(true))) return; seatEyes(true); R.room.phase = 'play'; R.room.seats.forEach((s, i) => { if (s.k === 'open') R.room.seats[i] = { k: 'ai', name: aiName(i) }; }); make(); R.table.G.done = false; R.next(); };
  R.rematch = kept => { if (!host || R.room.phase !== 'done' || kept !== true && gather(() => R.rematch(true))) return; R.room.phase = 'lobby'; R.table.stop(); R.table = null; decks.forEach(d => { d.dead = true; }); decks.clear(); all({ t: 'again' }); ui.again?.(); R.start(true); };
  // whoever looks on gets a seat as soon as a new hand is dealt: an empty one, or one of the computer; before a new game the table grows as well
  function seatEyes(grow) {
    let some = false; const S = R.room.seats; for (let e = EYES; e < pipes.length; e++) {
      const p = pipes[e]; if (!p?.raw) continue; let i = S.findIndex((s, k) => k !== R.home && s.k === 'open'); if (i < 0) i = S.findIndex((s, k) => k !== R.home && s.k === 'ai' && !toks[k] && !lostChips(k)); if (i < 0 && grow && S.length < (o.most?.() || 0)) { i = S.length; S.push({ k: 'open', name: '' }); Object.assign(R.room.opts, o.grow?.(S.length, R.room.opts)); } if (i < 0) break;
      pipes[i] = p; p.at = i; pipes[e] = null; toks[i] = toks[e]; toks[e] = ''; off[i] = 0; S[i] = { k: 'human', name: p.name }; mixed = null; some = true; p.send({ t: 'seat', i });
    } if (some) spread();
  }
  const aiName = i => o.names?.[i] || 'AI ' + i;
  const spread = () => { all({ t: 'room', room: copy(R.room), h: toks.slice(0, R.room.seats.length) }); ui.room?.(R.room); };
  R.setCount = c => { if (!host || R.room.phase !== 'lobby') return; const S = R.room.seats; while (S.length > c && S[S.length - 1].k !== 'human') S.pop(); while (S.length < c) S.push({ k: 'open', name: '' }); spread(); }; R.setOpts = x => { if (host && R.room.phase === 'lobby') { Object.assign(R.room.opts, x); spread(); } };

  // ----- lines -----
  function lost(i) { if (i >= EYES) { const r = pipes[i]?.raw; pipes[i] = null; toks[i] = ''; off[i] = 0; r?.close?.(); return; }      // host: guest i stays away: the computer takes the seat from the next hand on
    let cut = false; const was = inn.includes(i) && !quits.has(i) && !R.table?.G.over && R.room.phase === 'play', redo = was && R.table.mixing, on = was && !redo && R.table.G.parts && (parts.has(i) || (cut = !!hand()?.D?.guarded?.(inn.indexOf(i)))) && !(R.table.G.sit && R.table.G.phase === 'end'); pipes[i]?.raw?.close?.(); if (pipes[i]) pipes[i].raw = null; off[i] = 0; pipes[i] = null; mixed = null; const sat = far.delete(i);
    if (R.room.phase === 'lobby') { toks[i] = ''; R.room.seats[i] = { k: 'open', name: '' }; return spread(); } R.room.seats[i] = { k: 'ai', name: R.room.seats[i].name }; if (on) order({ k: 'quit', p: i, cut }); else if (was) { const tag = [...decks].find(([, d]) => d.ps?.includes(i) && d.ps.join() === inn.join() && !d.dead)?.[0]; order({ k: 'gone', p: i, tag, redo }); quits.add(i); } spread(); if (sat) R.table?.retake(); if (redo) R.next();
  }
  function onHost(i, m) {
    if (i >= EYES) { if (m.t === 'bye') lost(i); else if (m.t === 'hey') pipes[i]?.quiet({ t: 'ping' }); return; }
    if (m.t === 'look') { if (R.table && m.h === dealt && pipes[i] && inn.includes(i) && !(pipes[i].look?.h === dealt && pipes[i].look.b >= m.b)) { pipes[i].look = { h: dealt, b: m.b, at: performance.now() }; claims.check?.(); } return; }
    if (m.t === 'sum') { if (R.table && m.h === dealt && Number.isInteger(m.k) && Number.isInteger(m.x) && (inn.includes(i) || far.has(i))) agree(i, m.k, m.x); return; }
    if (m.t === 'act') { if (R.table && (inn.includes(i) && !quits.has(i) || far.has(i)) && m.a && typeof m.a.k === 'string' && m.a.k !== 'end' && m.a.k !== 'rest' && JSON.stringify(m.a).length < 1200) put(i, m.a, m.ms); return; }
    if (m.t === 'mp') { if (typeof m.tag !== 'string' || m.tag.length > 40 || !m.m) return; if (Number.isInteger(m.to) && m.to >= 0 && decks.has(m.tag)) decks.get(m.tag).at = m.to; if (m.m.k === 'part' && R.table?.deck && decks.get(m.tag) === R.table.deck) parts.add(i); if (m.to === -1 || m.to === R.home) hear(m.tag, i, m.m); for (let s = 0; s < pipes.length; s++) if (s !== i && pipes[s] && (m.to === -1 || m.to === s)) pipes[s].send({ t: 'mp', tag: m.tag, from: i, m: m.m }); return; }
    if (m.t === 'pong') { const p = pipes[i]; if (p?.pt) { (p.trips ||= []).push(performance.now() - p.pt); if (p.trips.length > 11) p.trips.shift(); p.pt = 0; if (p.trips.length < 8) later(90, () => { if (!R.closed && pipes[i] === p && !p.pt) { p.pt = performance.now(); p.quiet({ t: 'ping' }); } }); } return; }
    if (m.t === 'more') return R.room.phase === 'done' ? ui.more?.(i) : undefined; if (m.t === 'hey') return pipes[i]?.quiet({ t: 'ping' }); if (m.t === 'live') return shown(i, m.x, true); if (m.t === 'bye') {      // its place is kept for it; where the hand cannot do without its keys, it is waited for a little
      const t = R.table; if (R.room.phase === 'play' && t && !t.G.over && !t.mixing && !t.G.parts && inn.includes(i) && !quits.has(i) && pipes[i]) { const r = pipes[i].raw; pipes[i].raw = null; off[i] = Date.now() - GR + Math.min(STAY, GR); r?.close?.(); return; } return lost(i); }
  }
  // what somebody is just trying out in their turn: only to look at, no part of the game. It may get lost, and nothing depends on it
  let livened = [];
  function shown(p, x, relay) { if (!R.table || R.table.G.over || !Number.isInteger(p) || p === R.me || !x || typeof x !== 'object' || JSON.stringify(x).length > 1500) return; if (relay) { const t = Date.now(); if (t - (livened[p] || 0) < 40 || !inn.includes(p) && !far.has(p)) return; livened[p] = t; for (let s = 0; s < pipes.length; s++) if (s !== p) pipes[s]?.quiet({ t: 'live', p, x }); } ui.peek?.(p, x); }
  R.live = x => { if (host) { for (let s = 0; s < pipes.length; s++) pipes[s]?.quiet({ t: 'live', p: R.home, x }); } else up?.quiet({ t: 'live', x }); };
  function guest(m) {
    if (m.t === 'live') return shown(m.p, m.x);
    if (m.t === 'room') { R.room = m.room; if (Array.isArray(m.h)) heirs = m.h; return ui.room?.(R.room); } if (m.t === 'seat') { R.me = m.i; sees = false; if (R.table) R.table.me = m.i; return; } if (m.t === 'x') return apply(m.x); if (m.t === 'mp') return hear(m.tag, m.from, m.m); if (m.t === 'again') { R.table?.stop(); R.table = null; decks.forEach(d => { d.dead = true; }); decks.clear(); return ui.again?.(); } if (m.t === 'pass' || m.t === 'hold') { passed = true; held = m.t === 'hold'; const r = up.raw; up.raw = null; r?.close(); return redial(); } if (m.t === 'bye' || m.t === 'kick') return end(m.t);
  }
  function end(why) { if (R.closed) return; R.closed = true; timers.forEach(t => { clearInterval(t); clearTimeout(t); }); R.table?.stop(); setTimeout(() => { try { net?.close(); } catch { } }, 300); if (why) ui.gone?.(why); }
  // a guest who goes gives the others its keys, so that the hand can be played on; all-in it shows its cards too
  R.leave = () => { if (host) all({ t: 'bye' }); else { const G = R.table?.G, d = hand(); if (d?.D && G.parts && !G.over && inn.includes(R.me)) { const p = G.state.players[R.me]; if (p.allIn && !p.folded) p.hole.forEach(j => d.show(j)); d.D.part(); } up?.send({ t: 'bye' }); } end(''); };
  // the host goes and the others stay: the next of them opens the room (R.heir), true if there is anybody
  R.pass = () => { if (!host || R.room.phase !== 'play' || R.closed || !R.others) return false; all({ t: 'pass' }); end(''); return true; };
  // the host goes for a while: whoever stays waits, and the same hand goes on when it is back. Too long, and the next of them opens the room
  R.step = () => { const t = R.table, mid = t && !t.G.over && !t.mixing && (t.G.sit || !t.G.parts), others = R.others; if (others && !mid) { R.pass(); return null; } if (others) all({ t: 'hold' }); return { ...R.pause(), others }; };
  Object.defineProperty(R, 'others', { get: () => pipes.some((p, i) => i < EYES && p?.raw) });
  // the room as whoever takes it over opens it: everybody stays where they sit. The hand under way goes on where all of it belongs to people (the cards of a computer were known to the old host alone); else it is dealt anew
  R.heir = () => {
    const t = R.table, G = t.G, k = R.me, K = copy(G.over ? G.keep() : t.mixing ? t.kept : G.without?.(R.home) || t.kept), deck = G.sit && !G.over && !t.mixing && book?.deal.tag === dealt && kinds.every(x => x === 'human') ? R.saved() : null;
    if (deck) inn.forEach((i, p) => { if (hand()?.D?.parted?.(p)) parts.add(i); }); const seats = copy(R.room.seats); if (!deck) seats[R.home].k = 'ai'; return { home: k, room: { ...copy(R.room), phase: 'play', seats }, toks: Array.from({ length: seats.length }, (_, i) => heirs[i] || ''), keep: K, hand: deck ? copy({ deck, book, n: (parseInt(dealt) || 0) + 2, quits: [...quits], parts: [...parts], cuts: cutOff, gone: R.home, mine: sent && sent.n === count ? sent.a : undefined }) : null };
  };
  // the host steps out: what the room needs to open again where it was. A hand under way is dealt anew, and the host's stake stays with the others
  R.snap = () => { const t = R.table, G = t?.G, deck = host && book && book.deal.tag === dealt ? R.saved() : null; return { hand: deck ? copy({ deck, book, n, quits: [...quits], parts: [...parts], cuts: cutOff }) : null, home: R.home, code: o.code, gen: R.gen, toks: toks.slice(0, R.room.seats.length), room: copy(R.room), keep: !t ? null : G.over ? G.keep() : t.mixing ? t.kept : G.without?.(R.home) || t.kept }; };
  R.pause = () => { const s = R.snap(); end(''); return s; };
  R.kick = i => { pipes[i]?.send({ t: 'kick' }); toks[i] = ''; later(150, () => lost(i)); };

  let away = '', gone = []; const absent = l => { gone = l; const k = l.join(); if (k !== away) { away = k; ui.away?.(l); } };
  if (host) {
    print(tok).then(h => { toks[R.home] = h; if (R.room) all({ t: 'room', room: copy(R.room), h: toks.slice(0, R.room.seats.length) }); });
    if (o.back?.hand) { R.room = o.back.room; o.back.toks.forEach((t, i) => { if (i !== R.home) toks[i] = t; }); later(0, () => revive(o.back.hand)); }
    else if (o.back) { R.room = o.back.room; o.back.toks.forEach((t, i) => { if (i !== R.home) toks[i] = t; }); const were = R.room.seats.map((s, i) => i !== R.home && s.k === 'human' ? i : -1).filter(i => i >= 0); R.room.seats[R.home].k = 'human'; for (const i of were) R.room.seats[i] = R.room.phase === 'lobby' ? { k: 'open', name: '' } : { k: 'ai', name: R.room.seats[i].name };
      if (R.room.phase === 'play') { make(); const t0 = Date.now(), look = () => { if (R.closed) return; if (were.every(i => pipes[i]?.raw) || Date.now() - t0 > (o.gather || 14000)) R.next(); else later(300, look); }; later(300, look); } }
    else R.room = { opts: { ...o.opts }, phase: 'lobby', seats: Array.from({ length: o.count }, (_, i) => i ? { k: 'open', name: '' } : { k: 'human', name: clean(o.name) || '손님' }) };
    R.open = x => { net = x; net.onLink = link => {
      if (R.closed) return link.close(); let i = -1, win = 0, cnt = 0, hi = false, pp = null; link.onclose = () => { if (pp) i = pp.at; if (i >= 0 && pipes[i]?.raw === link) { pipes[i].raw = null; off[i] = Date.now(); } };
      link.onmsg = w => {
        const now = Date.now(); if (now - win > 1000) { win = now; cnt = 0; } if (++cnt > 900 || R.closed) return link.close(); if (pp) i = pp.at; if (i >= 0) { if (pipes[i]?.raw === link) { off[i] = 0; pipes[i].seen = now; pipes[i].take(w); } return; }
        const m = w?.hello; if (!m || typeof m.tok !== 'string' || !/^[0-9a-f]{24}$/.test(m.tok)) return link.close(); if (!hi) { hi = true; print(m.tok).then(h => { if (!R.closed) admit(m, h, Date.now()); }); }
      };
      // the computer gives the seat up at once
      const sitIn = i => { const t = R.table; if (i >= EYES || R.room.phase !== 'play' || !t?.G.sit || t.G.over || t.mixing || !book || kinds[i] !== 'ai' || inn.includes(i) || far.has(i)) return; if (R.room.seats[i].k !== 'human') { R.room.seats[i] = { k: 'human', name: pipes[i].name || R.room.seats[i].name }; spread(); } far.add(i); pipes[i].send({ t: 'x', x: copy({ k: 'sit', deal: book.deal, acts: book.acts, open: book.open, mine: t.cards(i) }) }); t.retake(); };
      const admit = (m, h, now) => {
        const S = R.room.seats, name = clean(m.name) || '손님'; i = toks.findIndex((t, k) => k !== R.home && t === h); const known = i >= 0;
        const t0 = R.table, able = i >= 0 && R.room.phase === 'play' && t0 && !t0.G.over && !t0.mixing && book && inn.includes(i) && typeof m.have === 'string' && m.have === dealt;
        if (i >= 0 && pipes[i] && !pipes[i].blank && m.got > 0) { pp = pipes[i]; const old = pipes[i].raw; pipes[i].raw = null; if (old && old !== link) old.close(); link.send({ hi: { seat: i, home: R.home, got: pipes[i].got, gen: R.gen } }); pipes[i].seen = now; off[i] = 0; pipes[i].again(link, m.got); return sitIn(i); }      // the line was only broken
        if (able) {      // back in the hand it was in, with its own cards
          const p = inn.indexOf(i), old = pipes[i]?.raw; if (pipes[i]) pipes[i].raw = null; if (old && old !== link) old.close(); const q = pp = pipes[i] = Pipe(x => onHost(q.at, x)); q.at = i; q.name = name; pipes[i].raw = link; pipes[i].seen = now; off[i] = 0; S[i] = { k: 'human', name }; mixed = null; link.send({ hi: { seat: i, home: R.home, got: 0, new: 1, gen: R.gen, back: dealt } }); spread(); order({ k: 'here', p: i });
          pipes[i].send({ t: 'x', x: copy({ k: 'back', deal: book.deal, acts: book.acts, quits: [...quits], cuts: cutOff }) }); const D = hand()?.D; D?.again(p); D?.tell(p); t0.retake(); return;
        }
        if (i >= 0 && pipes[i]) { lost(i); toks[i] = h; } if (i < 0 && R.room.phase === 'lobby') { i = S.findIndex((s, k) => k !== R.home && s.k === 'open'); if (i < 0) i = S.findIndex((s, k) => k !== R.home && s.k === 'ai' && !toks[k]); }
        if (i >= EYES || i < 0 && R.room.phase !== 'lobby') {      // a stranger in a game under way looks on until a new hand is dealt
          if (i < 0) { i = EYES; while (pipes[i] && i < EYES + 8) i++; if (i === EYES + 8) { i = -1; link.send({ full: 1 }); return; } } toks[i] = h; const q = pp = pipes[i] = Pipe(x => onHost(q.at, x)); q.at = i; q.name = name; q.raw = link; q.seen = now; off[i] = 0; link.send({ hi: { seat: i, home: R.home, got: 0, new: 1, gen: R.gen } }); q.send({ t: 'room', room: copy(R.room), h: [] });
          if (R.room.phase === 'play' && t0 && !t0.G.over && book?.deal.tag === dealt) q.send({ t: 'x', x: copy({ k: 'view', deal: book.deal, acts: book.acts, open: book.open, quits: [...quits] }) }); return;
        }
        const out = R.table?.G.state.players?.[i]?.out; if (i < 0 || out && !known) { link.send({ q: { t: 'kick' } }); i = -1; link.send({ full: 1 }); return; }
        toks[i] = h; const q = pp = pipes[i] = Pipe(x => onHost(q.at, x)); q.at = i; q.name = name; pipes[i].raw = link; pipes[i].seen = now; off[i] = 0; S[i] = { k: 'human', name }; mixed = null; link.send({ hi: { seat: i, home: R.home, got: 0, new: 1, gen: R.gen } }); spread(); sitIn(i);
      }; }; };
    // a card on the table still waits for the key of somebody: while their line is broken the others put it together; where that does not work either, new cards
    const keysGone = now => { const t = R.table; if (!t || t.G.over || t.mixing || !inn.includes(R.home) || out) { lackAt = {}; return; } const l = new Set(t.lacking().map(q => inn[q])); for (const i of inn) { if (!l.has(i)) { delete lackAt[i]; continue; } lackAt[i] ||= now; const ms = now - Math.max(lackAt[i], quitAt[i] && quits.has(i) ? quitAt[i] : 0); if (ms < Math.min(STAY, GR)) continue; if (quits.has(i)) { lackAt = {}; return order({ k: 'gone', p: -1, tag: dealt }); } if (pipes[i] && !pipes[i].raw && hand()?.D?.guarded?.(inn.indexOf(i))) return lost(i); } };
    // nobody answers any more: is it my own net? As long as it is, nobody else is missing, and nobody loses their seat
    const myself = now => { const l = []; pipes.forEach((p, i) => { if (p) l.push(i); }); if (out) { for (const i of l) if (off[i]) off[i] = now; R.table?.rest(); probes = 0; } if (!o.alive || asking || !l.length && !out || pipes.some(p => p?.raw)) { if (pipes.some(p => p?.raw)) out = false; return; } asking = true; o.alive().then(yes => { asking = false; if (R.closed) return; if (out && yes) { net?.renew?.(); const t = Date.now(); for (const i of l) if (off[i]) off[i] = t; } if (out !== !yes) { out = !yes; ui.line?.(yes); } }, () => { asking = false; }); };
    let beat = Date.now(); every(BEAT, () => {
      myself(Date.now()); const now = Date.now(), slept = now - beat > BEAT*2.2; beat = now; if (slept) { for (let i = 0; i < pipes.length; i++) if (pipes[i]) { pipes[i].seen = now; if (off[i]) off[i] = now; } R.table?.rest(); }      // it was this browser that slept, not theirs
      for (let i = 0; i < pipes.length; i++) { const p = pipes[i]; if (!p) continue; if (p.raw && now - p.seen > QT) { const r = p.raw; p.raw = null; off[i] = now; r.close(); } p.pt = performance.now(); p.quiet({ t: 'ping' }); p.heal(); if (!p.raw && off[i] && now - off[i] >= (R.room.phase === 'lobby' ? Math.min(GR, 15000) : R.room.phase === 'done' ? GR*4 : GR)) lost(i); } keysGone(now); { const G = R.table?.G, s = G?.turn; if (s >= 0 && G.sit && !out && !G.over && !R.table.mixing && !quits.has(s) && pipes[s] && !pipes[s].raw && off[s] && now - off[s] >= Math.min(STAY, GR) && G.away?.(s) && hand()?.D?.guarded?.(inn.indexOf(s))) lost(s); }      // its turn can be passed over: the others need not wait the whole time, and it may still come back

      const l = []; for (let i = 0; i < Math.min(EYES, pipes.length); i++) if (pipes[i] && !pipes[i].raw) l.push(i); if (R.room.phase === 'play' && R.table && !out && !pipes.some(p => p?.raw)) { if (slept) probes = 0; if (o.probe && toks.some((t, i) => i !== R.home && i < EYES && t) && ++probes < 14 && (probes % 2 || o.back && R.gen > 0 && probes > 4)) o.probe(probes % 2 ? R.gen + 1 : R.gen - 1).then(yes => { if (yes && !R.closed) end('moved'); }, () => { }); } else probes = 0;      // everybody is away: perhaps it was I, and the room has gone on without me. Or I opened it anew though only my own line was broken: then the old one is still there, and I go back (later than the old host would come to me)
      if (l.join() !== away) for (let i = 0; i < pipes.length; i++) pipes[i]?.quiet({ t: 'away', l }); absent(l);
      const w = R.table?.waits(); if (!w) return; if (w.need && R.table.G.sit && R.table.G.phase === 'end' && w.ms > 1200) { const i = w.who.find(i => quits.has(i)); if (i !== undefined) return order({ k: 'gone', p: i, tag: dealt }); }      // the hand is over, and somebody who left did not show what they held: it goes on without them
      if (w.need && R.table.G.sit) { const i = w.who.find(i => quits.has(i)); if (i !== undefined && Math.min(w.ms, Date.now() - (quitAt[i] || 0)) > Math.min(STAY, GR)) return order({ k: 'gone', p: i, tag: dealt }); }      // a card only they could show
      if (w.mix) { const at = [...decks.values()].findLast(d => !d.dead && !d.done && d.ps?.join() === inn.join())?.at; if (w.ms > MIX && at >= 0 && pipes[at]) lost(at); return; } if (w.need ? w.ms > Math.min(GR, KEYS) : w.ms > LIM + 8000) for (const i of new Set(w.who)) if (i >= 0 && pipes[i]?.raw && !quits.has(i)) { lost(i); break; }      // where the line is broken, GRACE decides
    });
  } else {
    up = Pipe(guest); R.open = x => { net = x; net.onLink = link => {
      lastUp = Date.now(); link.onclose = () => { if (up.raw === link) { up.raw = null; redial(); } };
      link.onmsg = w => { lastUp = Date.now(); if (w?.full) return end('full'); if (w?.hi) { if (Number.isInteger(w.hi.home)) R.home = w.hi.home; if (R.ok && w.hi.new && w.hi.back && w.hi.back === dealt && w.hi.seat === R.me && R.table) { up.raw = null; up = Pipe(guest); for (const [t, d] of decks) if (t !== dealt) { d.dead = true; decks.delete(t); } early.clear(); } else if (R.ok && w.hi.new) { up.raw = null; up = Pipe(guest); decks.forEach(d => { d.dead = true; }); decks.clear(); early.clear(); inn = []; if (w.hi.seat !== R.me) { R.table?.stop(); R.table = null; } if (R.table) { R.me = w.hi.seat; ui.watch?.(); } } R.me = w.hi.seat; R.ok = true; dialing = false;      // new: the host counts from the beginning again
         passed = held = false; if (Number.isInteger(w.hi.gen)) R.gen = w.hi.gen; up.again(link, w.hi.got); return ui.line?.(true); } if (w?.q?.t === 'away') return absent((Array.isArray(w.q.l) ? w.q.l : []).filter(i => i !== R.me)); if (w?.q?.t === 'ping') { up.trim(w.g); link.send({ q: { t: 'pong' }, g: up.got }); return; } up.take(w); };
      link.send({ hello: { tok, name: o.name, got: up.got, have: (R.table && !R.table.G.over && inn.includes(R.me) && dealt || o.hold?.tag) || undefined } });
    }; };
    let calls = 0; redial = async () => { if (R.closed) return; if (!R.ok) return end('fail'); const my = ++calls; dialing = true; ui.line?.(false); const H = o.heirAfter ?? HEIR; let none = false, t0 = Date.now(), off = false;
      while (!R.closed && my === calls && Date.now() - t0 < (o.wait || 120000)) {
        // my own net is down: that is not the host's fault, and the time does not count
        if (o.alive && !await o.alive().catch(() => true)) { off = true; await wait(Math.min(1500, BEAT)); t0 = Date.now(); continue; } if (off) { off = false; none = false; } if (R.closed || my !== calls) return;
        try { net?.close(); } catch { }
        // nobody there: whoever sits next to the host opens the room anew; if that one cannot either, the one after. The address can be had only once, so there is never more than one
        const line = R.room.phase === 'play' && R.table && !R.table.G.done ? R.room.seats.map((s, i) => i !== R.home && s.k === 'human' && (i === R.me || !gone.includes(i)) ? i : -1).filter(i => i >= 0) : [], rank = line.indexOf(R.me);
        // two at the table, and the host does not come back: whoever stayed has won
        if (held && Date.now() - t0 >= (o.heirHold ?? HOLD) && R.room.seats.length === 2 && R.table && !R.table.G.over && !R.table.mixing) { calls++; dialing = false; held = false; R.room.phase = 'done'; R.lone = true; ui.line?.(true); ui.left?.(R.home); const G = R.table.G; R.table.gone(R.home, () => { G.done = true; }); return; }
        if (o.claim && rank >= 0 && Date.now() - t0 >= (passed && !held ? 0 : held || R.table.G.sit && !R.table.G.over && !R.table.mixing ? Math.max(o.heirHold ?? HOLD, o.heirAfter ?? 0) : none ? H : 3*H) + rank*H*.8) { let ok = false; try { ok = await o.claim(R.gen + 1, R.heir()); } catch { } if (ok) return end(''); if (R.closed || my !== calls) return; }
        let x = null; try { x = await o.dial(R.gen); if (R.closed || my !== calls) { x?.close(); return; } R.open(x); } catch { } const t1 = Date.now(); while (Date.now() - t1 < (o.retry || 9000) && !up.raw && !x?.failed && !R.closed && my === calls) await wait(Math.min(100, o.retry || 100));
        if (up.raw) return; none = x?.failed === 'nohost'; await wait(Math.min(900, o.retry || 900));
      } if (!up.raw && my === calls) end('lost'); };
    // the network has changed, or the page is seen again: ask at once instead of waiting for the silence to grow long
    R.wake = () => { if (R.closed || !R.ok || R.lone) return; if (!up.raw) return void redial(); const raw = up.raw, t = Date.now(); up.quiet({ t: 'hey' }); later(1800, () => { if (up.raw === raw && lastUp < t) { up.raw = null; raw.close(); redial(); } }); };
    let beat = Date.now(); every(BEAT, () => { const now = Date.now(); if (now - beat > BEAT*2.2) lastUp = Math.max(lastUp, now - QT + BEAT + 500); beat = now; up.heal(); if (up.raw && now - lastUp > QT) { const r = up.raw; up.raw = null; r.close(); redial(); } });
    every(1000, () => { const t = R.table; if (t && !R.closed && t.until && t.G.turn === R.me && Date.now() > t.until) { t.until = Date.now() + 5000; ui.late?.() || t.idle(); } });
  }
  if (host) R.wake = fresh => fresh ? net?.renew?.() : net?.peer?.reconnect?.();
  if (host) every(1000, () => { const t = R.table; if (t && t.until && t.G.turn === R.me && Date.now() > t.until) { t.until = Date.now() + 5000; ui.late?.() || t.idle(); } });
  return R;
}
const api = { create, room, rnd, LIMIT, EYES };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CardsTable = api;
})(typeof window !== 'undefined' ? window : globalThis);
