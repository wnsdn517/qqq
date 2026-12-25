// The strong Amazons player: a transformer that taught itself the game, and its search (WebAssembly in amazons-net.wasm.js).
// On the page:   const net = AmazonsNet();  net.think(board, player, { ms, min, max, luck }) -> { move, worth, looks, ms }, null when it
//                cannot think here, or { closed: true } once the sides are walled off and the count is clear: it never learned to fill up its land
//                board: 100 squares, 0 empty, 1 / -1 queens, 2 a stone; player 1 or -1; move: from * 10000 + to * 100 + arrow;
//                worth: -1..1 for the player; { max: 1 } is a glance: only the worth, even while it thinks. net.stop() gives up on every think({ drop: true }): { dropped: true }.
// The same file is the worker: one that searches, and helpers of its own that judge positions, one on each core that is free.
(function (root) {
  'use strict';
  const ASK = 101, TOLD = 12 + 8 * 32;
  if (typeof document !== 'undefined') {
    const url = new URL('amazons-net.js', document.currentScript.src).href;
    root.AmazonsNet = function () {
      let w = null, seq = 0; const wait = new Map();
      const fail = () => { try { w?.terminate(); } catch { } w = null; for (const q of wait.values()) { clearTimeout(q.t); q.ok(null); } wait.clear(); };
      const open = () => { try { w = new Worker(url); } catch { w = null; return; } w.onerror = fail; w.onmessage = e => { const q = wait.get(e.data.id); if (q) { wait.delete(e.data.id); clearTimeout(q.t); q.ok(e.data.r); } }; };
      return {
        // the first call also loads the net (about 2 MB)
        think(b, p, o = {}) { if (!w) open(); if (!w) return Promise.resolve(null); const id = ++seq; return new Promise(ok => { wait.set(id, { ok, drop: !!o.drop, t: setTimeout(fail, (o.ms || 1000) * 2 + 20000) }); w.postMessage({ id, b: Array.from(b), p, o }); }); },
        stop() { for (const [id, q] of wait) if (q.drop) { wait.delete(id); clearTimeout(q.t); q.ok({ dropped: true }); w?.postMessage({ stop: id }); } },
      };
    };
    return;
  }

  // ---------- both kinds of worker ----------
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  let X = null, at = 0; const mem = () => new Uint8Array(X.memory.buffer);
  const start = async (mod, net) => { X = (await WebAssembly.instantiate(mod, {})).exports; const p = X.room(net.length); mem().set(net, p); if (!X.load(p, net.length)) throw Error('net'); at = X.buffer(); };
  const judge = q => { mem().set(q, at); const r = X.judge(); return r === 1 ? mem().slice(at, at + TOLD) : r; };      // 0: no turn left, 2: walled off

  // ---------- a helper: a position in, its answer out ----------
  const helper = () => { let ready; onmessage = async e => { const d = e.data; if (d.mod) { ready = start(d.mod, d.net); return; } await ready; postMessage({ i: d.i, a: judge(d.q) }); }; };
  if (root.name === 'helper') return helper();

  // ---------- the one that searches ----------
  importScripts('amazons-net.wasm.js');
  const team = [], dropped = new Set(); let pace = 0, now = 0;      // pace: looks a millisecond, all helpers together; now: the question it is on
  const ready = (async () => {
    const mod = await WebAssembly.compile(bytes(root.AMAZONS_NET_WASM)), net = bytes(root.AMAZONS_NET); root.AMAZONS_NET_WASM = root.AMAZONS_NET = null; await start(mod, net);
    const n = Math.min(4, (navigator.hardwareConcurrency || 2) - 1);
    if (n > 1) try { for (let i = 0; i < n; i++) { const w = new Worker(root.location.href, { name: 'helper' }); w.postMessage({ mod, net }); team.push(w); } } catch { team.length = 0; }
    const q = new Uint8Array(ASK), t = Date.now(); [30, 3, 6, 39].forEach(k => q[k] = 1); [60, 93, 96, 69].forEach(k => q[k] = 2); judge(q); const once = Math.max(1, Date.now() - t); pace = Math.max(1, team.length * .6) / once;
  })();
  const search = over => new Promise((ok, no) => {     // hands positions to idle helpers until the search has what it wants
    const idle = team.slice(), end = Date.now() + over; let out = 0, looks = 0, late = false;
    const feed = () => {
      if (dropped.has(now)) late = true; while (idle.length && !late) { const i = X.ask(); if (i < 0) break; const w = idle.pop(); out++; w.postMessage({ i, q: mem().slice(at, at + ASK) }); }
      if (!out) { if (late || X.over()) ok(looks); else no(Error('stuck')); }
    };
    for (const w of team) { w.onerror = no; w.onmessage = e => { mem().set(e.data.a, at); X.give(e.data.i); out--; looks++; idle.push(w); if (Date.now() > end) late = true; feed(); }; }
    if (team.length) return feed();
    for (let i; !late && (i = X.ask()) >= 0;) { X.judge(); X.give(i); looks++; late = Date.now() > end; }
    ok(looks);
  });
  const pack = (b, p) => { const q = new Uint8Array(ASK); for (let k = 0; k < 100; k++) q[k] = b[k] === 2 ? 3 : b[k] === 1 ? 1 : b[k] === -1 ? 2 : 0; q[100] = p === 1 ? 0 : 1; return q; };
  const glance = ({ b, p }) => { const a = judge(pack(b, p)); return a === 2 ? { closed: true } : a ? { worth: new DataView(a.buffer).getFloat32(4, true), looks: 1 } : { move: -1 }; };
  async function think({ id, b, p, o }) {
    await ready; if (dropped.delete(id)) return null; now = id; const q = pack(b, p), t = Date.now(), ms = o.ms || 1000;
    const a = judge(q); if (a === 2) return { closed: true }; if (!a) return { move: -1 };
    const looks = Math.round(Math.max(o.min || 1, Math.min(o.max || 1600, pace * ms)));
    mem().set(q, at); mem().set(a, at + ASK); X.start(looks, looks <= 64 ? 8 : 16, looks <= 64 ? 1 : .5, o.luck || 0, Math.random() * 2 ** 32 >>> 0);
    const from = Date.now(), n = await search(ms * 1.4 + 200), took = Math.max(1, Date.now() - from); if (dropped.delete(id)) return null; if (n > 7) pace = pace * .4 + n / took * .6;
    X.answer(); const v = new DataView(X.memory.buffer, at, 12); return { move: v.getUint32(0, true), worth: v.getFloat32(4, true), seen: v.getUint32(8, true), looks: n, ms: Date.now() - t };
  }
  let chain = Promise.resolve();
  onmessage = e => { const d = e.data; if (d.stop) { dropped.add(d.stop); return; }
    if (d.o.max === 1) { ready.then(() => glance(d)).then(r => postMessage({ id: d.id, r }), () => postMessage({ id: d.id, r: null })); return; }      // does not wait for a search that is on
    chain = chain.then(() => think(d)).then(r => postMessage({ id: d.id, r }), () => postMessage({ id: d.id, r: null })); };
})(self);
