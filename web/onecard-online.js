// 원카드 online: the page's own engine (OneCardGame) runs as a replica on every client. Cards nobody may see are tokens (id >= 1000);
// a real face reaches a client only through the mental-poker deck (mpoker.js / ctable.js), so another seat's hand never exists here.
//   token id = 1000 * (deck round + 1) + position;  real cards are 0..53.
// Seats are rotated so that "me" is always local seat 0 (the page draws seat 0 at the bottom).
// What the others cannot check live (e.g. "you had a card you could play but drew") is not enforced while playing; every card is revealed
// at the end by the audit, which is also what proves the deck was fair.
(function (root) {
  'use strict';
  const TOK = 1000;
  const tokOf = (t, j) => TOK * (t + 1) + j, roundOf = id => Math.floor(id / TOK) - 1, posOf = id => id % TOK;

  function game(Engine, ui) {
    return {
      id: 'onecard', name: '원카드', min: 2, max: 5,
      create(env) {
        const me = env.me, n = env.n;
        const local = g => (g - me + n) % n, glob = l => (l + me) % n;
        const B = Engine(Math.random), S = B.state;
        const mine = env.isHost ? [me, ...env.aiSeats] : [me];       // parties this browser plays (global seats)
        const decks = [];                                             // round -> { D: {of}, size }
        const known = new Map();                                      // token -> real card (public or mine)
        const waiters = new Map();                                    // token -> [resolve]
        const myTok = new Map();                                      // seat -> Map(card -> token) for cards I hold
        let applied2 = 0;
        const queue = []; let busy = false, over = false, gen = 0, round = 0, openNext = -1, perHand = 0, starting = true;
        const C = { B, S, env, local, glob, get over() { return over; } };
        const say = t => ui && ui.note && ui.note(t);
        const cheat = why => { C.cheat = why; if (ui && ui.cheat) ui.cheat(why); };

        function learn(tok, card) {
          if (known.has(tok)) return;
          known.set(tok, card); B.resolve(tok, card);
          const w = waiters.get(tok); if (w) { waiters.delete(tok); w.forEach(f => f(card)); }
        }
        // the face of a token: known, or it arrives with the owner's reveal. A reveal that never comes ends the game instead of freezing it.
        const faceOf = tok => known.has(tok) ? Promise.resolve(known.get(tok)) : new Promise((ok, bad) => {
          const w = waiters.get(tok) || []; w.push(ok); waiters.set(tok, w);
          setTimeout(() => { if (!known.has(tok)) bad(new Error('no reveal')); }, 20000);
        });
        const cardOfTok = tok => { if (known.has(tok)) return known.get(tok); for (const m of myTok.values()) for (const [c, t] of m) if (t === tok) return c; return undefined; };
        const holds = (l, tok) => S.hands[l].includes(tok) || (cardOfTok(tok) !== undefined && S.hands[l].includes(cardOfTok(tok)));
        const resolved = l => S.hands[l].every(id => id < TOK);

        // ----- shared decks -----
        async function openDeck(r, cards) {
          const size = cards.length;
          const dk = await env.mp('d' + r, size, { cards });
          decks[r] = { D: dk, size };
          for (const seat of mine) {
            const P = dk.of(seat);
            P.onCard = (j, c) => {
              const tok = tokOf(r, j);
              (myTok.get(seat) || myTok.set(seat, new Map()).get(seat)).set(c, tok);
              if (seat === me) learn(tok, c); else B.resolve(tok, c);   // an AI seat's hand is known to this browser only
              if (S.elim.includes(local(seat))) showAllOf(seat);
              if (ui && ui.render) ui.render();
              kick();
            };
            if (seat === me) P.onShow = (j, c) => {
              const tok = tokOf(r, j);
              if (r === 0 && S.phase === 'setup' && j === openNext) { known.set(tok, c); onOpened(r, j, c); }   // an opener leaves the deck, it is never dealt
              else learn(tok, c);
              if (ui && ui.render) ui.render(); kick();
            };
          }
          return dk;
        }
        const partyOf = (seat, tok) => decks[roundOf(tok)].D.of(seat);
        function requestCards(seat, toks) { for (const t of toks) partyOf(seat, t).draw(posOf(t)); }
        function showAllOf(seat) {                                    // eliminated: the whole hand goes public
          for (const [card, tok] of (myTok.get(seat) || [])) { const P = partyOf(seat, tok); if (P.hand.has(posOf(tok))) P.show(posOf(tok)); }
        }

        // ----- start: deal, then open until a plain card is up -----
        C.start = async function () {
          const cards = Array.from({ length: env.opts.joker === false ? 52 : 54 }, (_, i) => i);
          await openDeck(0, cards);
          const toks = cards.map((_, j) => tokOf(0, j));
          perHand = B.startOnline(n, { ...env.opts }, 'normal', toks, glob);
          S.turn = local(0);
          if (ui && ui.begin) ui.begin(C);
          for (const seat of mine) requestCards(seat, S.hands[local(seat)].slice());
          openNext = n * perHand;
          if (env.isHost) decks[0].D.of(0).open(openNext);
        };
        function onOpened(r, j, c) {
          if (S.phase !== 'setup' || r !== 0 || j !== openNext) return;
          B.burn(tokOf(0, j));
          if (B.isPlain(c)) { B.setTop(c); starting = false; if (ui && ui.top) ui.top(c); kick(); }
          else { openNext++; say('특수 카드는 건너뛰어요'); if (env.isHost) decks[0].D.of(0).open(openNext); }
        }

        // ----- recycling the discards through a fresh shared deck -----
        async function ensureDeck(need) {
          if (S.deck.length >= need) return;
          while (S.disc.some(id => id >= TOK)) await new Promise(ok => setTimeout(ok, 30));      // eliminated hands are being revealed
          if (!S.disc.length) return;
          const cards = S.disc.slice().sort((a, b) => a - b); S.disc = [];
          say('카드를 다시 섞는 중…');
          round++; const r = round;
          await openDeck(r, cards);
          const toks = cards.map((_, j) => tokOf(r, j)).reverse();
          S.deck = toks.concat(S.deck);
          if (ui && ui.render) ui.render();
        }

        // ----- actions -----
        const snap = () => S.hands.map(h => new Set(h));
        function requestFresh(before) {                                // ask for the tokens that just landed in a hand of a seat I play
          for (const seat of mine) { const l = local(seat); const fresh = S.hands[l].filter(id => id >= TOK && !before[l].has(id)); if (fresh.length) requestCards(seat, fresh); }
        }
        async function process(a, from) {
          if (over) return;
          const l = local(from);
          let ev = [];
          if (a.k === 'play') {
            if (S.phase !== 'play' || S.turn !== l) return cheat('play out of turn');
            if (!Number.isInteger(a.r) || !Number.isInteger(a.j) || a.r < 0 || a.r > round + 1 || a.j < 0 || a.j >= TOK || !(a.suit === null || a.suit === undefined || (Number.isInteger(a.suit) && a.suit >= 0 && a.suit < 4))) return cheat('malformed play');
            const tok = tokOf(a.r, a.j);
            if (!holds(l, tok)) return cheat('played a card it does not hold');
            let card; try { card = await faceOf(tok); } catch { return cheat('a card was never revealed'); }
            if (!S.hands[l].includes(card)) return cheat('played a card it does not hold');
            try { ev = B.play(l, card, a.suit); } catch { return cheat('illegal play'); }
          } else if (a.k === 'draw') {
            if (S.phase !== 'play' || S.turn !== l) return cheat('draw out of turn');
            await ensureDeck(S.pending || 1);
            const before = snap();
            try { ev = B.draw(l); } catch { return cheat('illegal draw'); }
            requestFresh(before);
            if (ev.some(e => e.k === 'elim') && mine.includes(from)) showAllOf(from);
          } else if (a.k === 'call') { if (B.callUno(l)) ev = [{ k: 'call', p: l }]; }
          else if (a.k === 'catch') {
            await ensureDeck(1);
            const before = snap();
            ev = B.catchUno(l);
            requestFresh(before);
            for (const e of ev) if (e.k === 'elim' && mine.includes(glob(e.p))) showAllOf(glob(e.p));
          } else return;
          if (ui && ui.events) ui.events(ev);
          if (C.trace) C.trace(applied2++, a, from, S.deck.join(), glob(S.turn), S.hands.map((h, l) => glob(l) + ':' + h.length).sort().join(), S.disc.length, S.pending);
          if (S.phase === 'over') finish();
        }
        async function pump() {
          if (busy) return; busy = true;
          try { while (queue.length) { const [a, from] = queue[0]; await process(a, from); queue.shift(); } } finally { busy = false; }
          if (ui && ui.render) ui.render();
          schedule();
        }
        function kick() { if (!busy && queue.length) pump(); else schedule(); }
        C.count = 0;
        C.onAction = (a, from) => { C.count++; queue.push([a, from]); pump(); };
        C.onDrop = seat => { say(`${env.seats[seat].name}님이 나갔어요`); over = true; if (ui && ui.dropped) ui.dropped(seat); };
        function finish() {
          if (over) return; over = true;
          if (ui && ui.over) ui.over(S.ranks.map(glob));
          env.finish({ ranks: S.ranks.map(glob) });
        }

        // ----- my moves (called by the page) -----
        C.dbg = () => ({ busy, q: queue.length, hand0: S.hands[0].map(id => id >= TOK ? 'T' + id : id).join(','), uno: S.uno, pend: S.pending, waiting: [...waiters.keys()].join(','), legal: B.legalCards(0), toks: B.legalCards(0).map(c => (myTok.get(me) || new Map()).get(c)), mt: [...(myTok.get(me) || new Map())].map(([c, t]) => c + ':' + t).join(' '), act: C.canAct(), top: S.top, suit: S.suit, rank: S.rank });
        C.canAct = () => !over && S.phase === 'play' && S.turn === 0 && !busy && !queue.length && resolved(0);
        C.play = (card, suit) => {
          const tok = (myTok.get(me) || new Map()).get(card); if (tok === undefined || !C.canAct() || !B.legal(0, card)) return false;
          const P = partyOf(me, tok); if (!P.show(posOf(tok))) return false;
          env.act({ k: 'play', r: roundOf(tok), j: posOf(tok), suit: Number.isInteger(suit) ? suit : null }); return true;
        };
        C.draw = () => { if (!C.canAct()) return false; if (!S.pending && B.legalCards(0).length) return false; env.act({ k: 'draw' }); return true; };
        C.call = () => { if (S.uno !== 0) return false; env.act({ k: 'call' }); return true; };
        C.catchOne = () => { if (S.phase !== 'play' || S.uno <= 0 || !S.active[0]) return false; env.act({ k: 'catch' }); return true; };

        // ----- AI seats (host only) -----
        let aiTimer = 0, aiFor = -1, callFor = -1;
        function schedule() {
          if (!env.isHost || over || S.phase !== 'play' || busy || queue.length) return;
          if (S.uno >= 0 && env.aiSeats.includes(glob(S.uno)) && callFor !== applied()) {                       // an AI seat with one card left says 원카드
            callFor = applied(); const u = S.uno;
            setTimeout(() => { if (!over && S.uno === u && Math.random() < 0.93) env.act({ k: 'call' }, glob(u)); }, env.fast ? 0 : 300 + Math.random() * 700);
          }
          const l = S.turn, g = glob(l);
          if (!env.aiSeats.includes(g)) return;
          const key = applied() + ':' + l; if (aiFor === key) return; aiFor = key;
          clearTimeout(aiTimer);
          aiTimer = setTimeout(() => aiMove(g, l, key), env.fast ? 0 : 850 + Math.random() * 500);
        }
        const applied = () => C.count;
        function aiMove(g, l, key) {
          if (over || aiFor !== key || S.turn !== l || S.phase !== 'play') return;
          if (!resolved(l)) { aiFor = -1; return; }                 // cards still travelling: kick() retries
          if (S.uno >= 0 && S.uno !== l) {
            for (let i = 0; i < S.n; i++) {
              const q = (l + i) % S.n;
              if (env.aiSeats.includes(glob(q)) && q !== S.uno && S.active[q] && Math.random() < 0.7) { env.act({ k: 'catch' }, glob(q)); return; }
            }
          }
          const c = B.aiChoose(l);
          if (c) {
            const tok = (myTok.get(g) || new Map()).get(c.id);
            if (tok === undefined) return;
            partyOf(g, tok).show(posOf(tok));
            env.act({ k: 'play', r: roundOf(tok), j: posOf(tok), suit: c.suit }, g);
          } else env.act({ k: 'draw' }, g);
        }
        return C;
      },
    };
  }
  const api = { game, tokOf };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.OneCardOnline = api;
})(typeof window !== 'undefined' ? window : globalThis);
