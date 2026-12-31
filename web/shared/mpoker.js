// Mental poker for two players without a trusted server (locks that can be taken off in any order, on curve25519).
//
// Goal: a card that sits in the other player's hand, or face-down in the pile, is NEVER present in clear in this
// browser's memory, so no devtools trick can show it. Only keys cross the wire, and a key is handed over only for
// a card the peer is entitled to see.
//
// Cards are numbers 0..n-1 (the page maps them to faces), each a point of the curve; m^a below stands for card m under lock a, w^(1/a) for the lock taken off.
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
  // The lock: points of curve25519, of which only x is kept. Locking with k is x(P) -> x(k*P); locks can be put on and taken off in any order. Before, a card was a square modulo a prime:
  // slower by far, and card 4 was the square of card 2, so whoever shuffled second could tell such pairs apart. Between the points used here nobody knows a relation.
  const F = (1n << 255n) - 19n, Q = (1n << 252n) + 27742317777372353535851937790883648493n, P = F;      // Q: how many points there are (a prime)
  // wasm/card-lock, 0.5 ms a lock; without WebAssembly the same in plain numbers
  const LOCK = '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EEKAgIAQfCIRQhqHIAApA7gKfCISQoCAgAh8IhNCGYcgACkDwAp8IhRCgICAEHwiFUIahyAAKQPICnwiFkKAgIAIfCIXQhmHQhN+IAIgBEKAgIBgg318IgJCgICAEHwiBEIahyAHIAlCgICAcIN9fCIHQoCAgAh8IglCGYcgCiALQoCAgGCDfXwiCkKAgIAQfCILQhqHIAYgCEKAgIBwg318IgZCgICACHwiCEIZhyAMIA1CgICAYIN9fCIMQoCAgBB8Ig1CGocgASAOQoCAgHCDfXwiAUKAgIAIfCIOQhmHIBAgEUKAgIBgg318IhBCgICAEHwiEUIahyASIBNCgICAcIN9fCISQoCAgAh8IhNCGYcgFCAVQoCAgGCDfXwiFEKAgIAQfCIVQhqHIBYgF0KAgIBwg318IhYgFkKAgIAIfCIWQoCAgHCDfSAUIBVCgICAYIN9IBIgE0KAgIBwg30gECARQoCAgGCDfSABIA5CgICAcIN9IAwgDUKAgIBgg30gBiAIQoCAgHCDfSAKIAtCgICAYIN9IAcgCUKAgIBwg30gAiAEQoCAgGCDfSAWQhmHQhN+fELt//8ffCICQhqHfEL///8PfCIEQhmHfEL///8ffCIHQhqHfEL///8PfCIJQhmHfEL///8ffCIKQhqHfEL///8PfCILQhmHfEL///8ffCIGQhqHfEL///8PfCIIQhmHfEL///8ffCIMQhqHfEL///8PfCINQhmHQhN+IAJC////H4N8IgJCGocgBEL///8Pg3wiBEIZhyAHQv///x+DfCIHQhqHIAlC////D4N8IglCGYcgCkL///8fg3wiCkIahyALQv///w+DfCILQhmHIAZC////H4N8IgZCGocgCEL///8Pg3wiCEIZhyAMQv///x+DfCIMQhqHIA1C////D4N8Ig1CGYdCE34gAkL///8fg3wiAkIahyAEQv///w+DfCIBQhmHIAdC////H4N8Ig5CGocgCUL///8Pg3wiEEIZhyAKQv///x+DfCIJQhqHIAtC////D4N8IgpCGYcgBkL///8fg3wiB0IahyAIQv///w+DfCILQhmHIAxC////H4N8IgRCGoggDXxC////D4MiBiAEQv///x+DIgQgC0L///8PgyIIIAdC////H4MiByAKQv///w+DIgwgCUL///8fgyIJIBBC////D4MiDSAOQv///x+DIgogAUL///8PgyIBIAJC////H4MiC0KTgIBgfCICQhqHfEKBgIBwfCIOQhmHfEKBgIBgfCIQQhqHfEKBgIBwfCIRQhmHfEKBgIBgfCISQhqHfEKBgIBwfCITQhmHfEKBgIBgfCIUQhqHfEKBgIBwfCIVQhmHfEKBgIBgfCIWQhqHfEKBgIBwfEKAgIAQWg0AIAJC////H4MhCyAOQv///w+DIQEgEEL///8fgyEKIBFC////D4MhDSASQv///x+DIQkgE0L///8PgyEMIBRC////H4MhByAVQv///w+DIQggFkL///8fgyEEQgAhBgtCACECIABCADcD+AggAEIANwPwCCAAQgA3A+gIIABCADcD4AhBACEDA0AgAEHgCGogA0EDdkEfcWoiBSALIAJCAXyIp0EBcSADQQZxIkBBAXJ0IAsgAoinQQFxIEB0IAUtAABycjoAACADQQJqIQMgAkICfCICQhpSDQALQRohA0IAIQICQANAIABB4AhqIANBA3ZBH3FqIgUgASACiKdBAXEgA0EGcSJAdCAFLQAAcjoAACACQhhRDQEgBSABIAJCAXyIp0EBcSBAQQFydCAFLQAAcjoAACACQgJ8IQIgA0ECaiEDDAALC0IAIQJBNCEDA0AgAEHgCGogA0F/aiIFQQN2QR9xaiJAIAogAoinQQFxIAVBB3F0IEAtAAByOgAAIABB4AhqIANBA3ZBH3FqIgUgCiACQgF8iKdBAXEgA0EHcXQgBS0AAHI6AAAgA0ECaiEDIAJCAnwiAkIaUg0AC0IAIQJBzgAhAwNAIABB4AhqIANBf2oiBUEDdkEfcWoiQCANIAKIp0EBcSAFQQdxdCBALQAAcjoAAAJAIAJCGFINAEHmACEDQgAhAgNAIABB4AhqIANBA3ZBH3FqIgUgCSACQgF8iKdBAXEgA0EGcSJAQQFydCAJIAKIp0EBcSBAdCAFLQAAcnI6AAAgA0ECaiEDIAJCAnwiAkIaUg0AC0GAASEDQgAhAgNAIABB4AhqIANBA3ZBH3FqIgUgDCACiKdBAXEgA0EGcSJAdCAFLQAAcjoAAAJAIAJCGFINAEIAIQJBmgEhAwNAIABB4AhqIANBf2oiBUEDdkEfcWoiQCAHIAKIp0EBcSAFQQdxdCBALQAAcjoAACAAQeAIaiADQQN2QR9xaiIFIAcgAkIBfIinQQFxIANBB3F0IAUtAAByOgAAIANBAmohAyACQgJ8IgJCGlINAAtCACECQbQBIQMDQCAAQeAIaiADQX9qIgVBA3ZBH3FqIkAgCCACiKdBAXEgBUEHcXQgQC0AAHI6AAACQCACQhhSDQBBzAEhA0IAIQIDQCAAQeAIaiADQQN2QR9xaiIFIAQgAkIBfIinQQFxIANBBnEiQEEBcnQgBCACiKdBAXEgQHQgBS0AAHJyOgAAIANBAmohAyACQgJ8IgJCGlINAAtB5gEhA0IAIQICQANAIABB4AhqIANBA3ZBH3FqIgUgBiACiKdBAXEgA0EGcSJAdCAFLQAAcjoAACACQhhRDQEgBSAGIAJCAXyIp0EBcSBAQQFydCAFLQAAcjoAACACQgJ8IQIgA0ECaiEDDAALC0EAIAApA/gINwDYgIGAAEEAIAApA/AINwDQgIGAAEEAIAApA+gINwDIgIGAAEEAIAApA+AINwDAgIGAACAAQdAKaiSAgICAAA8LIABB4AhqIANBA3ZBH3FqIgUgCCACQgF8iKdBAXEgA0EHcXQgBS0AAHI6AAAgAkICfCECIANBAmohAwwACwsgBSAMIAJCAXyIp0EBcSBAQQFydCAFLQAAcjoAACACQgJ8IQIgA0ECaiEDDAALCyAAQeAIaiADQQN2QR9xaiIFIA0gAkIBfIinQQFxIANBB3F0IAUtAAByOgAAIAJCAnwhAiADQQJqIQMMAAsL';
  const cr = root.crypto || (typeof require === 'function' ? require('node:crypto').webcrypto : null);

  const mod = (a, m) => { const r = a % m; return r < 0n ? r + m : r; };
  function mpow(b, e, m) { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
  let W = null; try { const raw = atob(LOCK); W = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(raw, c => c.charCodeAt(0)))).exports; } catch { W = null; }
  const put = (m, at, v) => { for (let i = 0; i < 4; i++) m.setBigUint64(at + i*8, BigInt.asUintN(64, v >> BigInt(64*i)), true); };
  function slow(x, k) {
    let x2 = 1n, z2 = 0n, x3 = x, z3 = 1n, last = 0n;
    for (let t = 254n; t >= 0n; t--) {
      const bit = k >> t & 1n; if (bit !== last) { [x2, x3] = [x3, x2]; [z2, z3] = [z3, z2]; } last = bit;
      const a = x2 + z2, aa = a*a % F, b = x2 - z2, bb = b*b % F, e = aa - bb, da = (x3 - z3)*a % F, cb = (x3 + z3)*b % F;
      x3 = (da + cb) ** 2n % F; z3 = x*((da - cb) ** 2n % F) % F; x2 = aa*bb % F; z2 = e*(aa + 121665n*e) % F;
    }
    if (last) { [x2, x3] = [x3, x2]; [z2, z3] = [z3, z2]; } return mod(x2*mpow(z2, F - 2n, F), F);
  }
  function pow(x, k) {
    if (!W) return slow(x, k); const m = new DataView(W.memory.buffer, W.io(), 96); put(m, 0, k); put(m, 32, x); W.lock();
    let r = 0n; for (let i = 3; i >= 0; i--) r = r << 64n | m.getBigUint64(64 + i*8, true); return r;
  }
  function inv(k) {                                          // the key that takes lock k off again: 1/k mod Q (extended Euclid)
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
  const unhex = h => { if (typeof h !== 'string' || !/^[0-9a-f]{1,64}$/.test(h)) throw new Error('bad number'); const v = BigInt('0x' + h); if (v >= F || !v) throw new Error('bad number'); return v; };
  function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Number(rnd(BigInt(i + 1))); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  // the point of card i: the first x from a plain number on that lies on the curve, times 8 (then it is one of the Q points)
  const points = new Map();
  function enc(i) {
    if (points.has(i)) return points.get(i); for (let x = BigInt(i + 1) << 32n; ; x++) if (mpow((x*x % F*x + 486662n*x*x + x) % F, (F - 1n)/2n, F) === 1n) { const p = pow(x, 8n); points.set(i, p); return p; }
  }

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
    // groups: [40, 30, ...]: several decks in one, each shuffled in itself. A place of a block holds a card of the same block; that nobody mixed them is seen in the audit
    const blocks = opt.groups || null, block = j => { let b = 0; while (j >= blocks[b]) j -= blocks[b++]; return b; }; if (blocks && blocks.reduce((a, b) => a + b, 0) !== size) throw new Error('groups and size disagree');
    const stir = arr => { if (!blocks) return shuffle(arr); let at = 0; return blocks.flatMap(k => shuffle(arr.slice(at, at += k))); };
    const dec = new Map(ids.map((c, i) => [enc(c).toString(16), c]));
    const D = { me, n, size, ready: false, owner: new Array(size).fill('pile'), top: 0, hand: new Map(), shown: new Map() };
    let k1 = null, kj = null, u = null, cheated = false, myAudit = false, busy = false;
    const heard = Array.from({ length: size }, () => new Map());      // position -> party -> key
    const audits = new Map(), reqs = new Map(), asked = new Set(), xf = new Map(), gk = new Map(), ext = new Map();
    let deferred = [], parted = false; const partsOf = new Set();
    // Somebody may vanish without a word, and with them their keys. So each party of three or more cuts every one of its keys into pieces, one for each of the others: all of them together make the key, any fewer say nothing.
    // The pieces travel locked (a common secret of the two, as everything passes the host). When the table says that somebody is gone (recover), the others lay their pieces for what still lies in the pile together. After that the
    // ones left cut theirs anew among themselves. Two alone keep no pieces: one of them would hold the whole key.
    let group = null, dh = null, cuts = new Map(); const pubs = new Map(), pieces = new Map(), laid = new Map(), epoch = () => group.join('.'), pad = (q, from, to, j) => mod(pow(enc(j + (from < to ? 0 : size)), pow(pubs.get(q), dh, P), P), Q);
    const slowly = (count, f, done) => { let i = 0; const step = () => { const end = opt.yield ? Math.min(count, i + 4) : count; try { for (; i < end; i++) f(i); } catch { return; } if (i < count) setTimeout(step, 0); else done(); }; step(); };
    D.guard = set => {
      if (!D.ready || cheated || parted) return; cuts = new Map(); group = set.length > 2 && set.includes(me) ? set.slice().sort((a, b) => a - b) : null; if (!group) return;
      dh ||= key(); if (!pubs.has(me)) pubs.set(me, pow(enc(0), dh, P)); send({ k: 'pub', v: hex(pubs.get(me)) }); cut();
    };
    function cut() {
      if (!group || cuts.size || !group.every(q => pubs.has(q))) return; const e = epoch(), others = group.filter(q => q !== me), all = others.map(() => new Array(size)), secrets = others.map(q => pow(pubs.get(q), dh, P)); cuts.set(-1, 1);
      slowly(size, j => { let rest = kj[j]; others.forEach((q, i) => { const v = i < others.length - 1 ? rnd(Q) : rest; rest = mod(rest - v, Q); all[i][j] = hex(mod(v + mod(pow(enc(j + (me < q ? 0 : size)), secrets[i], P), Q), Q)); }); }, () => { if (!group || epoch() !== e) return; cuts = new Map(others.map((q, i) => [q, all[i]])); for (const [q, c] of cuts) send({ k: 'sh', e, c }, q); });
    }
    const scalar = h => { if (typeof h !== 'string' || !/^[0-9a-f]{1,64}$/.test(h)) throw new Error('bad number'); return mod(BigInt('0x' + h), Q); };
    D.guarded = p => !!group && group.includes(p) && p !== me && pieces.get(p)?.e === epoch();
    D.recover = p => {
      if (!group || !group.includes(p) || p === me || cheated) return; const e = epoch(), h = pieces.get(p), left = group.filter(q => q !== p);
      if (h?.e === e && !partsOf.has(p)) { const js = [], keys = {}; for (let j = 0; j < size; j++) if (D.owner[j] !== p && D.owner[j] !== 'table') js.push(j); slowly(js.length, i => { const j = js[i]; keys[j] = hex(mod(scalar(h.c[j]) - pad(p, p, me, j), Q)); }, () => { const m = { k: 'res', p, e, keys }; (D.said ||= []).push(m); send(m); lay(me, m); }); }
      D.guard(left);
    };
    // a card of somebody who is gone that by the rules lies open already (it was played, and the line broke before it was turned up): the same pieces, for this one card
    D.reveal = (p, j) => {
      const e = D.said?.find(m => m.k === 'res' && m.p === p)?.e, h = pieces.get(p); if (!e || h?.e !== e || D.owner[j] !== p || D.said.some(m => m.k === 'one' && m.j === j)) return;
      const m = { k: 'one', p, e, j, v: hex(mod(scalar(h.c[j]) - pad(p, p, me, j), Q)) }; D.said.push(m); send(m); one(me, m);
    };
    function one(from, m) {
      const at = 'j' + m.j + ':' + m.p + ':' + m.e, need = String(m.e).split('.').map(Number).filter(q => q !== m.p); if (!need.includes(from) || !posOk(m.j) || D.owner[m.j] !== m.p && D.owner[m.j] !== 'pile') return; let x = laid.get(at); if (!x) { if (laid.size > 64) return; laid.set(at, x = new Map()); } x.set(from, scalar(m.v));
      if (!x.has(me) || !need.every(q => x.has(q))) return; laid.delete(at); let v = 0n; for (const k of x.values()) v += k; const y = { k: 'show', j: m.j, v: hex(mod(v, Q)) }; shows.set(m.j, { j: m.j, v: y.v }); if (ready(m.p, y)) { apply(m.p, y); retry(); } else late(m.p, y);
    }
    function lay(from, m) {
      const at = m.p + ':' + m.e, set = String(m.e).split('.').map(Number); if (!set.includes(from) || from === m.p || partsOf.has(m.p) || !m.keys || typeof m.keys !== 'object') return; let x = laid.get(at); if (!x) { if (laid.size > 16) return; laid.set(at, x = new Map()); } x.set(from, m.keys);
      const need = set.filter(q => q !== m.p); if (!x.has(me) || !need.every(q => x.has(q))) return; laid.delete(at); partsOf.add(m.p);
      for (const j of Object.keys(m.keys)) { if (!posOk(+j) || heard[j].has(m.p) || !need.every(q => x.get(q)[j])) continue; let v = 0n; for (const q of need) v += scalar(x.get(q)[j]); const y = { k: 'key', j: +j, v: hex(mod(v, Q)) }; if (D.owner[j] === 'table') continue; if (ready(m.p, y)) apply(m.p, y); else late(m.p, y); if (cheated) return; } retry();
    }
    const shows = new Map();      // what I have turned up, for somebody who was away
    const late = (from, x) => { if (!deferred.some(([f, y]) => f === from && y.k === x.k && y.j === x.j && y.v === x.v)) deferred.push([from, x]); };
    const cheat = why => { if (cheated) return; cheated = true; D.cheat = why; D.onCheat && D.onCheat(why); };
    const decode = v => dec.has(hex(v)) ? dec.get(hex(v)) : null;
    const list = a => { if (!Array.isArray(a) || a.length !== size || new Set(a).size !== size) throw new Error('bad deck'); return a.map(unhex); };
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
        try { const end = typeof document !== 'undefined' && document.hidden ? arr.length : Math.min(arr.length, i + 3);      // a hidden page gets its timers once a second
          for (; i < end; i++) out[i] = f(arr[i], i); } catch (e) { return cheat('bad message: ' + e.message); }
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
      work(done => pmap(ids, c => pow(enc(c), k1, P), x => { send({ k: 'r1', x: stir(x).map(hex) }, 1); done(); }));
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
          const x = stir(arr);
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
          if (!ready(from, m)) { if (deferred.length > 4096) return cheat('too many pending messages'); late(from, m); return; }
          return apply(from, m);
        }
        case 'part': {                                                // `from` goes, or has nothing more to win: its keys for all that still lies in the pile
          if (partsOf.has(from) || !m.keys || typeof m.keys !== 'object') return; partsOf.add(from);
          for (const j of Object.keys(m.keys)) { const x = { k: 'key', j: +j, v: m.keys[j] }; if (!posOk(x.j)) return cheat('bad position'); if (ready(from, x)) apply(from, x); else deferred.push([from, x]); } return;
        }
        // somebody was away: whoever is asked says again what it has said about the cards already dealt ('again' -> 'keys')
        case 'again': if (group) { send({ k: 'pub', v: hex(pubs.get(me)) }, from); if (cuts.has(from)) send({ k: 'sh', e: epoch(), c: cuts.get(from) }, from); for (const x of D.said || []) send(x, from); } return D.tell(from);
        case 'pub': { if (pubs.has(from) && pubs.get(from) !== unhex(m.v)) return; pubs.set(from, unhex(m.v)); return cut(); }
        case 'sh': if (Array.isArray(m.c) && m.c.length === size && typeof m.e === 'string' && m.e.length < 40) pieces.set(from, { e: m.e, c: m.c }); return;
        case 'one': if (Number.isInteger(m.p) && m.p !== me && typeof m.e === 'string') one(from, m); return;
        case 'res': if (Number.isInteger(m.p) && m.p >= 0 && m.p < n && m.p !== me && typeof m.e === 'string') lay(from, m); return;
        case 'keys': {
          if (!m.keys || typeof m.keys !== 'object' || !Array.isArray(m.shows)) return; if (m.part) partsOf.add(from);
          for (const x of [...Object.keys(m.keys).map(j => ({ k: 'key', j: +j, v: m.keys[j] })), ...m.shows.slice(0, size).map(x => ({ k: 'show', j: x?.j, v: x?.v, ks: x?.ks }))]) { if (!posOk(x.j)) return cheat('bad position'); if (known(from, x)) continue; if (ready(from, x)) apply(from, x); else late(from, x); if (cheated) return; } return retry();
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
    const known = (from, m) => m.k === 'key' ? heard[m.j].get(from) === unhex(m.v) : m.k === 'show' && D.shown.has(m.j) && read(m.j, withKeys(m, from)) === D.shown.get(m.j);      // said once more
    function ready(from, m) {
      if (D.owner[m.j] === 'pile') return false; if (known(from, m)) return true;
      if (m.k === 'show' && D.owner[m.j] === from) for (let q = 0; q < n; q++) if (q !== me && q !== from && !heard[m.j].has(q) && !m.ks?.[q]) return false;      // a key is still on its way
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
      const j = m.j; if (known(from, m)) return;
      if (m.k === 'key') {
        if (D.owner[j] === from && partsOf.has(from)) return;      // it left all its keys behind, and the card was drawn for it later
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
    // A game whose rules say which place of the deck goes to whom asks nobody: every party hands out its key for place j when its own copy of the game has come that far.
    // who: a party, or 'open' for a card that everybody sees. What the others send earlier waits (ready)
    D.deal = (j, who) => {
      if (!D.ready || cheated || !posOk(j) || D.owner[j] !== 'pile') return false;
      D.owner[j] = who; D.top = Math.max(D.top, j + 1); if (who === me) asked.add(j); else { heard[j].set(me, kj[j]); if (!parted) send({ k: 'key', j, v: hex(kj[j]) }); }
      if (who === 'open' && heard[j].size === n) finishOpen(j); retry(); return true;
    };
    // the others can play on without me: they get my keys for every card that nobody has yet, never those for cards already held
    D.part = () => { if (!D.ready || cheated || parted) return; parted = true; const keys = {}; for (let j = 0; j < size; j++) if (D.owner[j] === 'pile') keys[j] = hex(kj[j]); send({ k: 'part', keys }); }; D.parted = q => partsOf.has(q);
    // the parties whose key for place j has not come yet
    D.tell = to => { if (!D.ready || cheated) return; const keys = {}; for (let j = 0; j < size; j++) if (D.owner[j] === 'pile' ? parted : heard[j].has(me)) keys[j] = hex(kj[j]); send({ k: 'keys', keys, shows: [...shows.values()], part: parted }, to); };
    D.again = to => { if (D.ready && !cheated) { send({ k: 'again' }, to); if (group) { send({ k: 'pub', v: hex(pubs.get(me)) }, to); cut(); for (const [q, c] of cuts) if (q >= 0 && (to === undefined || to === q)) send({ k: 'sh', e: epoch(), c }, q); } } };
    // everything this party knows of the hand, for its own browser alone: with it the same hand goes on after the page was closed
    D.save = () => D.ready && !cheated ? { me, n, size, kj: kj.map(hex), u: u.map(hex), owner: D.owner.slice(), top: D.top, heard: heard.map(h => [...h].map(([q, k]) => [q, hex(k)])), hand: [...D.hand], shown: [...D.shown], shows: [...shows.values()], parted, parts: [...partsOf], esc: group ? { group, dh: hex(dh), pubs: [...pubs].map(([q, v]) => [q, hex(v)]), pieces: [...pieces], cuts: [...cuts].filter(x => x[0] >= 0), said: D.said } : undefined } : null;
    if (opt.saved) { const s = opt.saved; if (s.me !== me || s.n !== n || s.size !== size) throw new Error('another hand'); kj = s.kj.map(unhex); u = s.u.map(unhex); k1 = 1n; D.owner = s.owner.slice(); D.top = s.top; s.heard.forEach((h, j) => h.forEach(([q, k]) => heard[j].set(q, unhex(k)))); s.hand.forEach(([j, c]) => D.hand.set(j, c)); s.shown.forEach(([j, c]) => D.shown.set(j, c)); s.shows.forEach(x => shows.set(x.j, x)); parted = s.parted; s.parts.forEach(q => partsOf.add(q)); D.owner.forEach((w, j) => { if (w === me && !D.hand.has(j)) asked.add(j); }); D.ready = true; if (s.esc) { group = s.esc.group; dh = unhex(s.esc.dh); s.esc.pubs.forEach(([q, v]) => pubs.set(q, unhex(v))); s.esc.pieces.forEach(([q, x]) => pieces.set(q, x)); cuts = new Map(s.esc.cuts); D.said = s.esc.said; } }
    D.lacks = j => D.owner[j] === 'table' ? [] : Array.from({ length: n }, (_, q) => q).filter(q => q !== me && q !== D.owner[j] && !heard[j].has(q));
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
      const m = { k: 'show', j, v: hex(kj[j]), ks: keysOf(j) }; shows.set(j, { j, v: m.v, ks: m.ks }); send(m); return true;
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
      retry(); deferred = deferred.filter(([, m]) => !(m.k === 'show' && D.shown.has(m.j)));      // a card that lies open already, said once more by whoever came back
      deferred = deferred.filter(([f, m]) => !(m.k === 'key' && audits.get(f)?.[m.j] === unhex(m.v)));      // keys for cards that were never dealt, from somebody who had left them behind
      if (deferred.length) return cheat('messages that never made sense: ' + deferred.length);
      const seen = new Set(); let why = ''; const order = [];
      for (let j = 0; j < size && !why; j++) {
        let v = u[j]; for (let q = 0; q < n; q++) v = pow(v, inv(audits.get(q)[j]), P);
        const c = decode(v); order.push(c);
        if (c === null) why = 'card ' + j + ' is not a real card'; else if (seen.has(c)) why = 'card ' + c + ' appears twice'; else seen.add(c);
        if (!why && blocks && block(ids.indexOf(c)) !== block(j)) why = 'card ' + c + ' comes from another pile';
        const known = D.shown.get(j); if (!why && known !== undefined && known !== c) why = 'shown card differs from the deck';
      }
      D.audited = true; D.auditOk = !why; if (!why) D.order = order;
      if (why) cheat('audit: ' + why);
      D.onAudit && D.onAudit(!why, why);
    }
    return D;
  }
  const api = { deck, table, P, Q, pow, inv, enc, shuffle };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MPoker = api;
})(typeof window !== 'undefined' ? window : globalThis);
