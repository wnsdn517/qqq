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
  const inv = k => pow(k, Q - 2n, Q);                       // inverse exponent in the group of order q (q prime)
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
  const api = { deck, P, Q, pow, inv, shuffle };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MPoker = api;
})(typeof window !== 'undefined' ? window : globalThis);
