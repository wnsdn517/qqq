// Mental poker for two players without a trusted server (SRA commutative encryption over a safe prime).
//
// Goal: a card that sits in the other player's hand, or face-down in the pile, is NEVER present in clear in this
// browser's memory, so no devtools trick can show it. Only keys cross the wire, and a key is handed over only for
// a card the peer is entitled to see.
//
// Cards are numbers 0..n-1 (the page maps them to faces). Values are encoded as squares so every value lies in the
// prime-order subgroup (order q), where x -> x^k is a permutation for every k in [2, q-1] with inverse k^-1 mod q.
//
// Setup (4 messages), A = host, B = guest:
//   s1 A->B  x_i = m_i^a            (A's one key, shuffled by A)
//   s2 B->A  y_j = x_j^b            (B's one key, shuffled by B: A can no longer follow a card)
//   s3 A->B  w_j = (y_j^(1/a))^a_j  (A strips a, locks every position with its own key a_j)
//   s4 B->A  u_j = (w_j^(1/b))^b_j  (B strips b, locks every position with b_j) -> u_j = m^(a_j * b_j), the final deck
// Draw position j to A:  A asks, B (if j is the next undealt card) sends b_j, A computes m = u_j^(1/b_j)^(1/a_j).
// Show position j:       the owner sends its key, the other side strips both keys and learns m (public card).
// Audit at the end:      both send all their keys; each side decrypts the whole deck and checks that it is exactly
//                        {0..n-1} - a deck stuffed or duplicated during the shuffle is caught here.
// A client that skips a protocol step is stuck, not winning; a wrong key makes the decoded value invalid -> cheat.
(function (root) {
  'use strict';
  // RFC 3526 group 5 (1536-bit MODP) - a safe prime p = 2q + 1
  const P = BigInt('0x' + [
    'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DD',
    'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED',
    'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F',
    '83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA237327FFFFFFFFFFFFFFFF'].join(''));
  const Q = (P - 1n) / 2n;
  const cr = root.crypto || (typeof require === 'function' ? require('node:crypto').webcrypto : null);

  const mod = (a, m) => { const r = a % m; return r < 0n ? r + m : r; };
  function pow(b, e, m) { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
  function inv(k) {                                          // inverse exponent mod q (q prime): extended Euclid, far cheaper than a modexp
    let a = mod(k, Q), b = Q, x0 = 1n, x1 = 0n;
    if (a === 0n) return 0n;
    while (b) { const t = a / b; [a, b] = [b, a - t * b]; [x0, x1] = [x1, x0 - t * x1]; }
    return mod(x0, Q);
  }
  function rnd(maxExclusive) {                              // uniform in [0, maxExclusive)
    const bytes = Math.ceil(maxExclusive.toString(16).length / 2) + 8, b = new Uint8Array(bytes);
    cr.getRandomValues(b); let x = 0n; for (const v of b) x = (x << 8n) | BigInt(v);
    return x % maxExclusive;
  }
  const key = () => 2n + rnd(Q - 3n);                       // [2, q-2]
  const hex = x => x.toString(16);
  const unhex = h => { if (typeof h !== 'string' || !/^[0-9a-f]{1,400}$/.test(h)) throw new Error('bad number'); return BigInt('0x' + h); };
  function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Number(rnd(BigInt(i + 1))); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  const enc = i => { const v = BigInt(i + 2); return v * v % P; };

  // deck({role:'A'|'B', n, send(msg), cards: optional array of card ids to deal (default 0..n-1), allow(j, who)})
  // callbacks set on the returned object: onReady(), onCard(j, card) (a card dealt to me), onShow(j, card, by), onAudit(ok, why), onCheat(why)
  function deck(opt) {
    const role = opt.role, other = role === 'A' ? 'B' : 'A', n = opt.n, send = opt.send;
    const ids = opt.cards || Array.from({ length: n }, (_, i) => i);
    if (ids.length !== n) throw new Error('n and cards disagree');
    const table = new Map(ids.map((c, i) => [enc(c).toString(16), c]));      // decode: only valid cards decode
    const D = { role, n, ready: false, owner: new Array(n).fill('pile'), top: 0, hand: new Map(), shown: new Map() };
    let k1 = null, kj = null, u = null, step = role === 'A' ? 0 : 1, peerAudit = null, myAudit = false, cheated = false;
    const cheat = why => { if (cheated) return; cheated = true; D.cheat = why; D.onCheat && D.onCheat(why); };
    const decode = v => table.has(hex(v)) ? table.get(hex(v)) : null;
    const decrypt = (c, ks) => { let v = c; for (const k of ks) v = pow(v, inv(k), P); return v; };

    D.start = () => {                                       // A only
      if (role !== 'A' || step !== 0) return;
      k1 = key(); step = 2;
      send({ k: 's1', x: shuffle(ids.map(c => pow(enc(c), k1, P))).map(hex) });
    };
    D.on = m => {
      if (cheated || !m || typeof m !== 'object') return;
      try { handle(m); } catch (e) { cheat('bad message: ' + e.message); }
    };
    function lockedList(arr) { if (!Array.isArray(arr) || arr.length !== n) throw new Error('bad deck'); return arr.map(unhex); }
    function handle(m) {
      if (m.k === 's1' && role === 'B' && step === 1) {
        const x = lockedList(m.x); k1 = key();
        send({ k: 's2', y: shuffle(x.map(v => pow(v, k1, P))).map(hex) }); step = 3;
      } else if (m.k === 's2' && role === 'A' && step === 2) {
        const y = lockedList(m.y); kj = Array.from({ length: n }, key);
        const ainv = inv(k1);
        send({ k: 's3', w: y.map((v, j) => pow(pow(v, ainv, P), kj[j], P)).map(hex) }); step = 4;
      } else if (m.k === 's3' && role === 'B' && step === 3) {
        const w = lockedList(m.w); kj = Array.from({ length: n }, key);
        const binv = inv(k1);
        u = w.map((v, j) => pow(pow(v, binv, P), kj[j], P));
        send({ k: 's4', u: u.map(hex) }); step = 5; D.ready = true; D.onReady && D.onReady();
      } else if (m.k === 's4' && role === 'A' && step === 4) {
        u = lockedList(m.u); step = 5; D.ready = true; D.onReady && D.onReady();
      } else if (!D.ready) { return cheat('out-of-order setup message'); }
      else if (m.k === 'need') {                            // the peer wants to draw position j: only the next undealt card, and only if the game allows it
        const j = m.j, who = other;
        if (!Number.isInteger(j) || j !== D.top || D.owner[j] !== 'pile') return cheat('draw of a card that is not next');
        if (opt.allow && !opt.allow(j, who)) return cheat('draw not allowed by the rules');
        D.owner[j] = who; D.top++;
        send({ k: 'key', j, v: hex(kj[j]) });
      } else if (m.k === 'key') {                           // the key for a card I asked for
        const j = m.j;
        if (!D.asked || D.asked.j !== j) return cheat('unexpected key');
        const c = decode(decrypt(u[j], [unhex(m.v), kj[j]]));
        D.asked = null;
        if (c === null) return cheat('peer sent a wrong key');
        D.owner[j] = role; D.top = j + 1; D.hand.set(j, c); D.onCard && D.onCard(j, c);
      } else if (m.k === 'show') {                          // the peer turns one of its cards face up
        const j = m.j;
        if (!Number.isInteger(j) || D.owner[j] !== other) return cheat('showed a card it does not hold');
        const c = decode(decrypt(u[j], [unhex(m.v), kj[j]]));
        if (c === null) return cheat('shown card is not a real card');
        D.owner[j] = 'table'; D.shown.set(j, c); D.onShow && D.onShow(j, c, other);
      } else if (m.k === 'audit') {
        if (!Array.isArray(m.keys) || m.keys.length !== n) return cheat('bad audit');
        peerAudit = m.keys.map(unhex); finishAudit();
      }
    }
    // ask the peer for the next card in the pile; the card arrives through onCard
    D.draw = () => {
      if (!D.ready || D.asked || D.top >= n) return false;
      const j = D.top; D.asked = { j }; send({ k: 'need', j }); return true;
    };
    // turn one of my cards face up (play it): sends my key for that position
    D.show = j => {
      if (!D.hand.has(j) || D.owner[j] !== role) return false;
      D.owner[j] = 'table'; D.shown.set(j, D.hand.get(j)); D.hand.delete(j);
      send({ k: 'show', j, v: hex(kj[j]) }); return true;
    };
    // end of game: give the peer all my keys so it can check the deck; call on both sides
    D.audit = () => { if (myAudit || !D.ready) return; myAudit = true; send({ k: 'audit', keys: kj.map(hex) }); finishAudit(); };
    function finishAudit() {
      if (!myAudit || !peerAudit) return;
      const seen = new Set(); let why = '';
      for (let j = 0; j < n && !why; j++) {
        const c = decode(decrypt(u[j], [kj[j], peerAudit[j]]));
        if (c === null) why = 'card ' + j + ' is not a real card';
        else if (seen.has(c)) why = 'card ' + c + ' appears twice'; else seen.add(c);
        const known = D.shown.get(j); if (!why && known !== undefined && known !== c) why = 'shown card differs from the deck';
      }
      D.audited = true; D.auditOk = !why;
      if (why) cheat('audit: ' + why);
      D.onAudit && D.onAudit(!why, why);
    }
    return D;
  }
  // ---- n parties (2..N), same idea as deck(): nobody can see a card that is not theirs or public ----
  // table({me, n, size, send(msg, to?), cards?, allow(j, who), allowGive(j, from, to)}) - party ids are 0..n-1, one object per party. An AI seat is
  // just one more party whose object lives in the host's browser: its hand is visible only to whoever runs it.
  // send() must reach every other party (or only `to`); on(from, msg) is fed with the transport-verified sender id.
  //   r1  ring 0 -> 1 -> .. -> n-1: everyone locks every card with one key and shuffles
  //   r2  ring n-1 -> .. -> 0:       everyone strips that key and locks every position with its own position key
  //   deck  party 0 broadcasts the final deck u_j = m^(prod of all position keys)
  // Requests (draw j for p / open j for everybody) are numbered by the position j and applied strictly in position order on every
  // party, however the messages arrive. draw j: every other party broadcasts its key for j; p adds its own and reads the card.
  // open j: everyone broadcasts a key, everyone reads it. show j: the owner broadcasts its key (the rest already heard the others).
  // give j to q: public notice + the owner's key to q alone. audit: everyone sends all position keys; everybody checks the deck is exactly the card set.
  function table(opt) {
    const me = opt.me, n = opt.n, size = opt.size, send = opt.send;
    if (n < 2 || !Number.isInteger(me) || me < 0 || me >= n) throw new Error('bad party');
    const ids = opt.cards || Array.from({ length: size }, (_, i) => i);
    if (ids.length !== size) throw new Error('size and cards disagree');
    const dec = new Map(ids.map((c, i) => [enc(c).toString(16), c]));
    const D = { me, n, size, ready: false, owner: new Array(size).fill('pile'), top: 0, hand: new Map(), shown: new Map() };
    let k1 = null, kj = null, u = null, cheated = false, myAudit = false, busy = false;
    const heard = Array.from({ length: size }, () => new Map());      // position -> party -> key
    const audits = new Map(), reqs = new Map(), asked = new Set(), xf = new Map(), gk = new Map(), ext = new Map();
    let deferred = [];
    const cheat = why => { if (cheated) return; cheated = true; D.cheat = why; D.onCheat && D.onCheat(why); };
    const decode = v => dec.has(hex(v)) ? dec.get(hex(v)) : null;
    const list = a => { if (!Array.isArray(a) || a.length !== size) throw new Error('bad deck'); return a.map(unhex); };
    const posOk = j => Number.isInteger(j) && j >= 0 && j < size;
    const read = (j, extra) => {                                      // decode position j once every other party's key is known
      let v = u[j];
      for (let q = 0; q < n; q++) { const k = q === me ? kj[j] : (extra && extra.has(q) ? extra.get(q) : heard[j].get(q)); if (k === undefined) return undefined; v = pow(v, inv(k), P); }
      return decode(v);
    };
    const keysOf = j => { const o = {}; const e = ext.get(j); if (e) for (const [q, k] of e) o[q] = hex(k); return o; };
    D.nextPos = () => { let j = D.top; while (reqs.has(j)) j++; return j; };
    // The heavy setup steps (54 big modexps per step) would freeze the page for seconds. With opt.yield they run in small slices
    // between timer ticks, the page stays responsive and shows D.onBusy; messages that arrive meanwhile wait in `inbox`.
    let busyS = false; const inbox = [];
    function pmap(arr, f, cont) {
      if (!opt.yield) return cont(arr.map(f));
      const out = new Array(arr.length); let i = 0;
      const step = () => {
        try { const end = Math.min(arr.length, i + 3); for (; i < end; i++) out[i] = f(arr[i], i); } catch (e) { return cheat('bad message: ' + e.message); }
        if (i < arr.length) { setTimeout(step, 0); if (D.onProgress) D.onProgress(i, arr.length); } else cont(out);
      };
      step();
    }
    function work(fn) {                                               // one asynchronous setup step: fn(done)
      busyS = true; if (D.onBusy) D.onBusy(true);
      fn(() => { busyS = false; if (D.onBusy) D.onBusy(false); const q = inbox.splice(0); for (const [f2, m2] of q) D.on(f2, m2); });
    }
    D.start = () => {                                                 // party 0 only
      if (me !== 0 || k1) return;
      k1 = key();
      work(done => pmap(ids, c => pow(enc(c), k1, P), x => { send({ k: 'r1', x: shuffle(x).map(hex) }, 1); done(); }));
    };
    D.on = (from, m) => {
      if (cheated || !m || typeof m !== 'object' || !Number.isInteger(from) || from < 0 || from >= n || from === me) return;
      if (busyS) { if (inbox.length < 4096) inbox.push([from, m]); return; }
      try { handle(from, m); } catch (e) { cheat('bad message: ' + e.message); }
    };
    function setup(from, m) {
      if (m.k === 'r1') {
        if (from !== me - 1 || me === 0 || k1) return cheat('r1 from the wrong party');
        k1 = key(); const xs = list(m.x);
        return work(done => pmap(xs, v => pow(v, k1, P), arr => {
          const x = shuffle(arr);
          if (me < n - 1) { send({ k: 'r1', x: x.map(hex) }, me + 1); return done(); }
          kj = Array.from({ length: size }, key);                     // the last party turns the ring around: strip k1, lock every position
          const ik = inv(k1);
          pmap(x, (v, j) => pow(pow(v, ik, P), kj[j], P), w => { send({ k: 'r2', w: w.map(hex) }, me - 1); done(); });
        }));
      }
      if (m.k === 'r2') {
        if (from !== me + 1 || me === n - 1 || kj) return cheat('r2 from the wrong party');
        kj = Array.from({ length: size }, key);
        const ik1 = inv(k1), ws = list(m.w);
        return work(done => pmap(ws, (v, j) => pow(pow(v, ik1, P), kj[j], P), w => {
          if (me > 0) { send({ k: 'r2', w: w.map(hex) }, me - 1); return done(); }
          u = w; D.ready = true; send({ k: 'deck', u: u.map(hex) });
          done(); if (D.onReady) D.onReady();
        }));
      }
      if (m.k === 'deck') {
        if (from !== 0 || u) return cheat('bad deck message');
        u = list(m.u); D.ready = true; return D.onReady && D.onReady();
      }
    }
    function handle(from, m) {
      if (m.k === 'r1' || m.k === 'r2' || m.k === 'deck') return setup(from, m);
      if (!D.ready) return cheat('out-of-order setup message');
      switch (m.k) {
        case 'need': case 'open': {
          const j = m.j;
          if (!posOk(j) || j < D.top || j >= D.top + 256 || reqs.has(j)) return cheat('bad draw request');
          reqs.set(j, { kind: m.k, from }); return drain();
        }
        case 'key': case 'show': case 'xfer': {
          if (!posOk(m.j)) return cheat('bad position');
          if (!ready(from, m)) { if (deferred.length > 4096) return cheat('too many pending messages'); deferred.push([from, m]); return; }
          return apply(from, m);
        }
        case 'give': {
          if (!posOk(m.j)) return cheat('bad give');
          gk.set(m.j, { from, v: unhex(m.v), ks: m.ks }); return tryGive(m.j);
        }
        case 'audit': {
          if (!Array.isArray(m.keys) || m.keys.length !== size || audits.has(from)) return cheat('bad audit');
          audits.set(from, m.keys.map(unhex)); return finish();
        }
      }
    }
    // a message about position j can only be judged once every earlier request has been applied (and, for a transfer, the chain before it)
    function ready(from, m) {
      if (m.j >= D.top) return false;
      return m.k === 'key' ? true : D.owner[m.j] === from;
    }
    function retry() {
      let again = true;
      while (again && !cheated) {
        again = false;
        const keep = [];
        for (const [f, m] of deferred) { if (ready(f, m)) { apply(f, m); again = true; } else keep.push([f, m]); }
        deferred = keep;
      }
    }
    function apply(from, m) {
      const j = m.j;
      if (m.k === 'key') {
        if (D.owner[j] === from || D.owner[j] === 'pile' || D.owner[j] === 'table') return cheat('unexpected key');
        if (heard[j].has(from)) return cheat('key sent twice');
        heard[j].set(from, unhex(m.v));
        if (D.owner[j] === 'open' && heard[j].size === n) return finishOpen(j);
        if (D.owner[j] === me && asked.has(j) && heard[j].size === n - 1) {
          asked.delete(j);
          const c = read(j);
          if (c === null) return cheat('a wrong key was sent');
          D.hand.set(j, c); return D.onCard && D.onCard(j, c, 'deck');
        }
        return;
      }
      if (m.k === 'show') {                                           // `from` turns one of its cards face up
        if (from === me) return;
        const c = read(j, withKeys(m, from));
        if (c === undefined) return cheat('missing keys for a shown card');
        if (c === null) return cheat('shown card is not a real card');
        D.owner[j] = 'table'; D.shown.set(j, c); return D.onShow && D.onShow(j, c, from);
      }
      if (m.k === 'xfer') {                                           // `from` hands its card j to party `to` (the key goes to `to` alone)
        const to = m.to;
        if (!Number.isInteger(to) || to < 0 || to >= n || to === from) return cheat('bad transfer');
        if (opt.allowGive && !opt.allowGive(j, from, to)) return cheat('transfer not allowed by the rules');
        D.owner[j] = to;
        if (to === me) { xf.set(j, true); tryGive(j); }
      }
    }
    // keys of earlier holders of a transferred card travel with it: { party: hex }
    function withKeys(m, from) {
      const e = new Map(); const ks = m.ks && typeof m.ks === 'object' ? m.ks : {};
      for (const q of Object.keys(ks)) { const p = +q; if (Number.isInteger(p) && p >= 0 && p < n) e.set(p, unhex(ks[q])); }
      if (from !== undefined) e.set(from, unhex(m.v)); else if (m.from !== undefined) e.set(m.from, unhex(m.v));
      return e;
    }
    function drain() {
      if (busy) return; busy = true;
      try {
        while (!cheated && reqs.has(D.top)) {
          const j = D.top, r = reqs.get(j); reqs.delete(j);
          if (opt.allow && !opt.allow(j, r.kind === 'open' ? 'open' : r.from)) { cheat('request not allowed by the rules'); break; }
          D.top++;
          if (r.kind === 'open') {
            D.owner[j] = 'open'; heard[j].set(me, kj[j]); send({ k: 'key', j, v: hex(kj[j]) });
            if (heard[j].size === n) finishOpen(j);
          } else {
            D.owner[j] = r.from;
            if (r.from !== me) { heard[j].set(me, kj[j]); send({ k: 'key', j, v: hex(kj[j]) }); }
          }
          retry();
        }
      } finally { busy = false; }
    }
    function finishOpen(j) {
      const c = read(j);
      if (c === null) return cheat('a wrong key was sent');
      D.owner[j] = 'table'; D.shown.set(j, c); D.onShow && D.onShow(j, c, 'deck');
    }
    function tryGive(j) {
      const g = gk.get(j); if (!xf.get(j) || !g) return;
      xf.delete(j); gk.delete(j);
      const ex = withKeys({ v: hex(g.v), ks: g.ks }, g.from); ext.set(j, ex);
      const c = read(j, ex);
      if (c === null || c === undefined) return cheat('a wrong key was sent');
      D.hand.set(j, c); D.onCard && D.onCard(j, c, g.from);
    }
    // ask for card j (default: the next free one); it arrives through onCard
    D.draw = j => {
      if (!D.ready || cheated) return false;
      if (j === undefined) j = D.nextPos();
      if (!posOk(j) || j < D.top || reqs.has(j)) return false;
      asked.add(j); reqs.set(j, { kind: 'need', from: me }); send({ k: 'need', j }); drain(); return true;
    };
    // turn card j face up for everybody (flop, starter card): every party answers with its key; arrives through onShow(j, c, 'deck')
    D.open = j => {
      if (!D.ready || cheated) return false;
      if (j === undefined) j = D.nextPos();
      if (!posOk(j) || j < D.top || reqs.has(j)) return false;
      reqs.set(j, { kind: 'open', from: me }); send({ k: 'open', j }); drain(); return true;
    };
    D.show = j => {
      if (!D.hand.has(j) || D.owner[j] !== me) return false;
      D.owner[j] = 'table'; D.shown.set(j, D.hand.get(j)); D.hand.delete(j);
      send({ k: 'show', j, v: hex(kj[j]), ks: keysOf(j) }); return true;
    };
    // hand my card j to party `to` (pass 3 cards in Hearts, a pick in Old Maid): only `to` gets the key
    D.give = (j, to) => {
      if (!D.hand.has(j) || D.owner[j] !== me || to === me || !(to >= 0 && to < n)) return false;
      D.hand.delete(j); D.owner[j] = to;
      send({ k: 'xfer', j, to }); send({ k: 'give', j, v: hex(kj[j]), ks: keysOf(j) }, to); return true;
    };
    D.audit = () => { if (myAudit || !D.ready) return; myAudit = true; audits.set(me, kj.slice()); send({ k: 'audit', keys: kj.map(hex) }); finish(); };
    // the whole deck once the audit is over (position -> card), for replaying a finished game
    function finish() {
      if (!myAudit || audits.size < n) return;
      if (deferred.length) return cheat('messages that never made sense: ' + deferred.length);
      const seen = new Set(); let why = ''; const order = [];
      for (let j = 0; j < size && !why; j++) {
        let v = u[j]; for (let q = 0; q < n; q++) v = pow(v, inv(audits.get(q)[j]), P);
        const c = decode(v); order.push(c);
        if (c === null) why = 'card ' + j + ' is not a real card'; else if (seen.has(c)) why = 'card ' + c + ' appears twice'; else seen.add(c);
        const known = D.shown.get(j); if (!why && known !== undefined && known !== c) why = 'shown card differs from the deck';
      }
      D.audited = true; D.auditOk = !why; if (!why) D.order = order;
      if (why) cheat('audit: ' + why);
      D.onAudit && D.onAudit(!why, why);
    }
    return D;
  }
  const api = { deck, table, P, Q, pow, inv, shuffle };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MPoker = api;
})(typeof window !== 'undefined' ? window : globalThis);
