// Multi-seat online tables (2-6 seats) for card and dice games. Empty seats are played by the AI of the host's browser.
//
// Topology: a star. Guests connect to the host, the host stamps who sent what and relays. Two things travel over it:
//   - game actions: a guest sends {t:'act', a}; the host numbers it (one total order for everybody) and broadcasts {t:'a', s, from, a}.
//     Every client, the host included, applies an action only when it comes back numbered, so all replicas see the same sequence.
//   - mental-poker messages {t:'mp', tag, from, to?, m}: they carry the hidden cards (see mpoker.js). The host only relays them; a card in
//     another seat's hand never exists in clear in this browser, so there is nothing to find in devtools. The one exception is an AI seat:
//     its party lives in the host's browser, so the host can see the AI's hand (the room says so).
//
// A game provides   game = { id, name, min, max, create(env) -> controller }
// env:  n, me, seats, opts, isHost, aiSeats (seats played here), act(a, seat?), mp(tag, size, cfg?) -> Promise<{ of(seat) }>,
//       finish(result) (game over: audits every deck), rand(), say(text)
// controller:  start(), onAction(a, from, seq), onDrop(seat)
// Table API (page / UI):  Table.host(game, net, opts) / Table.join(game, net, opts) -> t with
//       t.room (state), t.onRoom(fn), t.setSeat(i, 'ai'|'open'), t.kick(i), t.start(), t.leave()
(function (root) {
  'use strict';
  const MP = root.MPoker || (typeof require === 'function' ? require('./mpoker.js') : null);
  const later = fn => Promise.resolve().then(fn);

  function Table(game, net, isHost, cfg) {
    cfg = cfg || {};
    const T = { isHost, game, room: null, me: isHost ? 0 : -1, code: cfg.code || '', log: [] };
    const subs = [];
    const links = new Map();            // host: seat -> link { send, close }
    let up = null;                      // guest: link to the host
    let ctrl = null, env = null, seq = 0, applied = 0, ended = false;
    const tabs = new Map();             // tag -> { size, parties: Map(seat -> table), ready: Promise }
    const early = new Map();            // tag -> [ [from, m] ] messages for a deck this client has not created yet
    const pendingA = new Map();         // seq -> action (guests apply in order)
    const pendingMp = [];
    let nonce = 0; const sent = new Set();      // guest: the actions I really sent (a host cannot pass off an action as mine)

    const emit = () => subs.forEach(f => { try { f(T.room); } catch { } });
    T.onRoom = f => { subs.push(f); if (T.room) f(T.room); };
    const localSeats = () => T.room ? T.room.seats.map((s, i) => (s.k === 'ai' || i === T.me) ? i : -1).filter(i => i >= 0).filter(i => isHost || i === T.me) : [];
    const guestSeats = () => T.room.seats.map((s, i) => s.k === 'human' && i !== 0 ? i : -1).filter(i => i >= 0);

    // ---------- room (host owns it) ----------
    if (isHost) {
      T.room = { game: game.id, n: Math.max(game.min, Math.min(game.max, cfg.n || game.max)), seats: [], opts: cfg.opts || {}, phase: 'lobby' };
      for (let i = 0; i < T.room.n; i++) T.room.seats.push(i === 0 ? { k: 'human', name: cfg.name || '나' } : { k: 'ai', name: aiName(i) });
    }
    function aiName(i) { return ['민수', '지은', '현우', '서연', '도윤', '하은'][i % 6] + ' (AI)'; }
    const bcastRoom = () => { for (const [, l] of links) l.send({ t: 'room', room: T.room }); emit(); };
    T.setSeat = (i, kind) => {                     // host: turn a seat into an AI or leave it open for a guest
      if (!isHost || T.room.phase !== 'lobby' || i < 1 || i >= T.room.n || T.room.seats[i].k === 'human') return;
      T.room.seats[i] = kind === 'open' ? { k: 'open', name: '' } : { k: 'ai', name: aiName(i) }; bcastRoom();
    };
    T.setCount = n => {                            // host: number of seats (humans keep their place)
      if (!isHost || T.room.phase !== 'lobby') return;
      n = Math.max(game.min, Math.min(game.max, n));
      while (T.room.seats.length > n) { if (T.room.seats[T.room.seats.length - 1].k === 'human') break; T.room.seats.pop(); }
      while (T.room.seats.length < n) T.room.seats.push({ k: 'ai', name: aiName(T.room.seats.length) });
      T.room.n = T.room.seats.length; bcastRoom();
    };
    T.setOpts = o => { if (isHost && T.room.phase === 'lobby') { T.room.opts = Object.assign({}, T.room.opts, o); bcastRoom(); } };
    T.kick = i => { const l = links.get(i); if (l) { l.send({ t: 'kick' }); dropSeat(i); } };
    function dropSeat(i) {
      const l = links.get(i); links.delete(i); if (l) try { l.close(); } catch { }
      if (!T.room || T.room.seats[i].k !== 'human') return;
      if (T.room.phase === 'lobby') { T.room.seats[i] = { k: 'ai', name: aiName(i) }; bcastRoom(); }
      else { for (const [, x] of links) x.send({ t: 'drop', seat: i }); onDrop(i); }
    }
    function onDrop(i) { if (ctrl && ctrl.onDrop) ctrl.onDrop(i); else stop('seat-left'); }
    T.start = () => {
      if (!isHost || T.room.phase !== 'lobby') return false;
      T.room.phase = 'play';
      const msg = { t: 'start', room: T.room };
      for (const [, l] of links) l.send(msg);
      begin(); return true;
    };
    T.leave = () => {
      if (isHost) { for (const [, l] of links) { try { l.send({ t: 'bye' }); l.close(); } catch { } } links.clear(); }
      else if (up) { try { up.send({ t: 'bye' }); up.close(); } catch { } }
      try { net.close && net.close(); } catch { }
      stop('left');
    };
    function stop(why) { ended = true; ctrl = null; T.stopped = why; if (T.onStop) T.onStop(why); emit(); }

    // ---------- game start ----------
    function begin() {
      seq = 0; applied = 0; ended = false; pendingA.clear(); tabs.clear();
      const r = T.room, me = T.me;
      env = {
        n: r.n, me, seats: r.seats, opts: r.opts, isHost,
        aiSeats: isHost ? r.seats.map((s, i) => s.k === 'ai' ? i : -1).filter(i => i >= 0) : [],
        act: (a, seat) => sendAct(a, seat === undefined ? me : seat),
        mp: (tag, size, c) => makeDeck(tag, size, c || {}),
        finish: result => finishAll(result),
        rand: Math.random, fast: !!cfg.fast, say: t => T.onSay && T.onSay(t),
      };
      ctrl = game.create(env);
      later(() => ctrl.start());
    }

    // ---------- actions ----------
    function sendAct(a, seat) {
      if (isHost) {
        if (seat !== 0 && !env.aiSeats.includes(seat)) return;       // the host acts for itself and for its AI seats only
        stamp(seat, a);
      } else if (up) { a = Object.assign({}, a, { _n: ++nonce }); sent.add(nonce); up.send({ t: 'act', a }); }
    }
    function stamp(seat, a) {                                          // host: number an action and send it to everybody, itself included
      const s = ++seq, m = { t: 'a', s, from: seat, a };
      for (const [, l] of links) l.send(m);
      deliver(s, seat, a);
    }
    function deliver(s, from, a) {
      if (!Number.isInteger(s) || s <= applied || s > applied + 512 || !Number.isInteger(from) || from < 0 || from >= env.n) return;
      if (!isHost && from === me0() && !(a && sent.has(a._n))) return flag('the host sent an action in my name');
      pendingA.set(s, [from, a]);
      while (pendingA.has(applied + 1)) {
        const [f, x] = pendingA.get(applied + 1); pendingA.delete(applied + 1); applied++;
        if (ctrl) try { ctrl.onAction(x, f, applied); } catch (e) { T.error = e; if (T.onError) T.onError(e); }
      }
    }

    const me0 = () => T.me;
    function flag(why) { T.cheat = { tag: '', seat: -1, why }; if (T.onCheat) T.onCheat('', -1, why); }
    // ---------- hidden decks ----------
    function makeDeck(tag, size, c) {
      if (tabs.has(tag)) return tabs.get(tag).ready;
      const rec = { size, parties: new Map() };
      const n = env.n, mine = isHost ? [0, ...env.aiSeats] : [env.me];
      let resolve; rec.ready = new Promise(ok => { resolve = ok; });
      let need = mine.length, done = 0;
      for (const seat of mine) {
        const D = MP.table({
          me: seat, n, size, cards: c.cards, yield: typeof window !== 'undefined' ? true : undefined,
          send: (m, to) => route(tag, seat, m, to),
          allow: c.allow ? (j, who) => c.allow(j, who) : undefined,
          allowGive: c.allowGive,
        });
        D.onCheat = why => { T.cheat = { tag, seat, why }; if (T.onCheat) T.onCheat(tag, seat, why); };
        D.onBusy = b => { if (T.onBusy) T.onBusy(b, tag, seat); };
        D.onAudit = (okk, why) => { if (T.onAudit) T.onAudit(tag, seat, okk, why); };
        D.onReady = () => { if (++done === need) resolve({ of: s => rec.parties.get(s), tag, size }); };
        rec.parties.set(seat, D);
      }
      tabs.set(tag, rec);
      const q = early.get(tag); if (q) { early.delete(tag); for (const [from, to, m] of q) inbound(tag, from, to, m); }
      if (rec.parties.has(0)) rec.parties.get(0).start();
      return rec.ready;
    }
    // a message from local party `from` (one of mine) to everyone else or to `to`
    function route(tag, from, m, to) {
      m = JSON.parse(JSON.stringify(m));
      const rec = tabs.get(tag);
      const dests = to === undefined ? Array.from({ length: env.n }, (_, i) => i).filter(i => i !== from) : [to];
      for (const d of dests) {
        if (rec.parties.has(d)) { later(() => rec.parties.get(d).on(from, m)); continue; }   // another seat of this browser
        if (isHost) { const l = links.get(d); if (l) l.send({ t: 'mp', tag, from, to: d, m }); }
      }
      if (!isHost && up) up.send({ t: 'mp', tag, to, m });
    }
    function inbound(tag, from, to, m) {
      const rec = tabs.get(tag);
      if (!rec) { if (early.size >= 32 && !early.has(tag)) return; const q = early.get(tag) || []; if (q.length < 4096) q.push([from, to, m]); early.set(tag, q); return; }
      for (const [seat, D] of rec.parties) { if (to !== undefined && to !== seat) continue; if (seat !== from) D.on(from, m); }
    }
    function finishAll(result) {
      if (T.finished) return; T.finished = result || true;
      for (const [, rec] of tabs) for (const [, D] of rec.parties) D.audit();
    }
    T.audited = () => [...tabs.values()].every(r => [...r.parties.values()].every(D => D.audited));
    T.auditOk = () => [...tabs.values()].every(r => [...r.parties.values()].every(D => D.auditOk));

    // ---------- links ----------
    if (isHost) {
      net.onLink = (link) => {                                      // a guest connected
        let seat = -1;
        let win = 0, cnt = 0;
        link.onmsg = msg => {
          if (!msg || typeof msg !== 'object') return;
          const now = Date.now(); if (now - win > 1000) { win = now; cnt = 0; }
          if (++cnt > 600) { try { link.send({ t: 'kick' }); } catch { } return seat >= 0 ? dropSeat(seat) : link.close(); }      // flooding
          if (seat < 0) {
            if (msg.t !== 'hello') return;
            if (T.room.phase !== 'lobby') { link.send({ t: 'busy' }); return link.close(); }
            seat = T.room.seats.findIndex(s => s.k === 'open');
            if (seat < 0) seat = T.room.seats.findIndex((s, i) => i > 0 && s.k === 'ai');       // an AI seat makes room for a person
            if (seat < 0) { link.send({ t: 'full' }); return link.close(); }
            T.room.seats[seat] = { k: 'human', name: String(msg.name || '손님').replace(/[ -<>&"']/g, '').slice(0, 16) || '손님' };
            links.set(seat, link);
            link.send({ t: 'welcome', seat, room: T.room }); return bcastRoom();
          }
          if (msg.t === 'act') {
            const a = msg.a;
            if (ended || T.room.phase !== 'play' || !a || typeof a !== 'object' || typeof a.k !== 'string' || JSON.stringify(a).length > 400) return;
            return stamp(seat, a);
          }
          if (msg.t === 'mp') {
            const rec = tabs.get(msg.tag), from = seat, to = msg.to;
            if (typeof msg.tag !== 'string' || msg.tag.length > 16) return;
            if (!rec) { if (early.size < 32 || early.has(msg.tag)) { const q = early.get(msg.tag) || []; if (q.length < 4096) q.push([from, to, msg.m]); early.set(msg.tag, q); } }
            else inbound(msg.tag, from, to, msg.m);
            // relay to the other guests
            for (const [s, l] of links) if (s !== from && (to === undefined || to === s)) l.send({ t: 'mp', tag: msg.tag, from, to, m: msg.m });
            return;
          }
          if (msg.t === 'bye') return dropSeat(seat);
        };
        link.onclose = () => { if (seat >= 0 && links.get(seat) === link) dropSeat(seat); };
      };
    } else {
      net.onLink = link => {                                        // connected to the host
        up = link;
        link.onmsg = msg => {
          if (!msg || typeof msg !== 'object') return;
          switch (msg.t) {
            case 'welcome': T.me = msg.seat; T.room = msg.room; return emit();
            case 'room': T.room = msg.room; return emit();
            case 'start': T.room = msg.room; return begin();
            case 'a': return ended ? 0 : deliver(msg.s, msg.from, msg.a);
            case 'mp': return inbound(msg.tag, msg.from, msg.to, msg.m);
            case 'drop': return onDrop(msg.seat);
            case 'kick': case 'bye': case 'full': case 'busy': return stop(msg.t);
          }
        };
        link.onclose = () => { if (!ended) stop('host-lost'); };
        link.send({ t: 'hello', name: cfg.name || '손님' });
      };
    }
    return T;
  }

  // ---------- in-memory network (tests) ----------
  const hubs = new Map();
  const MemNet = {
    host(code) { const net = { onLink: null, close() { hubs.delete(code); } }; hubs.set(code, net); return net; },
    join(code) {
      const hostNet = hubs.get(code), net = { onLink: null, close() { } };
      later(() => {
        if (!hostNet) return; const a = { onmsg: null, onclose: null }, b = { onmsg: null, onclose: null };      // a = guest side, b = host side
        const mk = (self, other) => ({
          send: m => { m = JSON.parse(JSON.stringify(m)); later(() => other.onmsg && other.onmsg(m)); },
          close: () => later(() => { other.onclose && other.onclose(); }),
          set onmsg(f) { self.onmsg = f; }, get onmsg() { return self.onmsg; }, set onclose(f) { self.onclose = f; }, get onclose() { return self.onclose; },
        });
        const gl = mk(a, b), hl = mk(b, a);
        hostNet.onLink(hl); net.onLink(gl);
      });
      return net;
    },
  };
  // ---------- real network: PeerJS data channels, star around the host ----------
  const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js?cors', PEERJS_SRI = 'sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';   // run only if it is the known file (as in online.js)
  const ICE = [
    { urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ];
  const SRC = root.document?.currentScript?.src;
  function loadPeer() {
    const put = (src, sri) => new Promise((ok, bad) => { const s = document.createElement('script'); if (sri) { s.crossOrigin = 'anonymous'; s.integrity = sri; } s.src = src; s.onload = ok; s.onerror = () => bad(new Error('peerjs')); document.head.appendChild(s); });
    return Promise.all([root.LinkPeer || put(new URL('link.js', SRC).href), root.Peer || put(PEERJS_URL, PEERJS_SRI).catch(() => 0)]);      // link.js: browser to browser, or through the site's server
  }
  const wrap = conn => {
    const l = { onmsg: null, onclose: null, send: m => { try { if (conn.open) conn.send(m); } catch { } }, close: () => { try { conn.close(); } catch { } } };
    conn.on('data', d => l.onmsg && l.onmsg(d)); conn.on('close', () => l.onclose && l.onclose()); conn.on('error', () => { if (!conn.open) l.onclose && l.onclose(); });      // an error that leaves the line open is none
    return l;
  };
  const PREFIX = 'qqq-t1-';
  const PeerNet = {
    // host: resolves with the net once the code is registered at the broker (rejects when the code is taken)
    async host(gameId, code, onState) {
      await loadPeer();
      const net = { onLink: null, peer: null, shut: false, close() { net.shut = true; try { net.peer.destroy(); } catch { } } };      // shut: closing tells of a lost broker too, and must not call it again
      await new Promise((ok, bad) => {
        const peer = net.peer = new root.LinkPeer(PREFIX + gameId + '-' + code, { config: { iceServers: ICE } });
        peer.on('open', () => { net.up = true; ok(); }); setTimeout(() => { if (!net.up) { net.close(); bad(new Error('timeout')); } }, 12000); peer.on('error', e => { if (e && e.type === 'unavailable-id') bad(new Error('taken')); else if (!peer.open && !peer.disconnected && !net.up) { net.close(); bad(e); } else if (onState) onState(e); });
        peer.on('connection', conn => { conn.on('open', () => net.onLink && net.onLink(wrap(conn))); });
        peer.on('disconnected', () => { clearTimeout(net.t); net.t = setTimeout(() => { if (!net.shut) try { peer.reconnect(); } catch { } }, 1200); }); net.renew = () => peer.renew?.();
      });
      return net;
    },
    // guest: net.onLink fires when the host answered; onFail(reason) otherwise
    // code: one, or several of which the first that answers is taken (a room whose host has changed)
    async join(gameId, code, onFail) {
      await loadPeer();
      const codes = [].concat(code), net = { onLink: null, peer: null, failed: '', close() { try { net.peer.destroy(); } catch { } } }; const all = []; let won = null, none = 0; const fail = why => { if (won) return; net.failed = why; onFail && onFail(why); };
      const peer = net.peer = new root.LinkPeer(undefined, { config: { iceServers: ICE } });
      const t = setTimeout(() => fail('timeout'), 15000);
      peer.on('open', () => { for (const c of codes) { const conn = peer.connect(PREFIX + gameId + '-' + c, { reliable: true }); all.push(conn); conn.on('open', () => { if (won) return conn.close(); won = conn; clearTimeout(t); for (const x of all) if (x !== conn) x.close(); net.onLink && net.onLink(wrap(conn)); }); } });
      peer.on('error', e => { if (e && e.type === 'peer-unavailable') { if (++none >= codes.length) { clearTimeout(t); fail('nohost'); } } else fail('error'); });
      return net;
    },
  };
  const api = { Table, MemNet, PeerNet, host: (g, net, cfg) => Table(g, net, true, cfg), join: (g, net, cfg) => Table(g, net, false, cfg) };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.CTable = api;
})(typeof window !== 'undefined' ? window : globalThis);
