// Shared AI runtime for the game pages: one search and one worker host, so every game's AI
// thinks the same way (and never freezes the page).
//
// 1) The engine. A page writes its AI as a function engine(K) that returns named functions:
//      function engine(K) {
//        const G = { moves, play, undo, eval, over, hash, lock };   // the game, see below
//        return { choose(state, opts) { const r = K.search(K.root(state), G, opts); return r.move; } };
//      }
//    K.search(s, G, opts) -> {move, score, depth, nodes}: iterative deepening negamax with alpha-beta,
//    principal variation search, a transposition table that lives across moves (so the reading of the
//    previous move and of the player's thinking time is reused), killer moves, history ordering and
//    optional late move reductions and quiescence search. G, the game, for the side to move in s:
//      moves(s, ply)   -> array of moves (integers >= 0), good moves first if cheap to tell
//      play(s, m)      -> anything undo needs (s is changed in place)
//      undo(s, m, u)
//      eval(s)         -> score for the side to move (keep it well under K.WIN / 2)
//      over(s)         -> null while the game goes on; else +1 / 0 / -1 for the side to move (won / draw / lost)
//      hash(s), lock(s)-> two 32-bit integers that identify the position (side to move included);
//                         without them there is no transposition table
//      noisy(s, ply)   -> optional: moves for the quiescence search (captures), at depth 0
//    opts: {time (ms), maxDepth, noise (random spread added to root scores, easy levels), lmr, tt:false}
//
// 2) The host, on the page: const ai = AIKit.host(engine);
//      ai.ask('choose', state, opts).then(move => ...)   // runs in a worker; null if cancelled
//      ai.cancel()                                        // drop the answer of the question in flight
//      ai.ponder('choose', state, opts[, ms])             // same arguments as ask: think on it until the next ask
//    A worker that does not answer in time + 6 s is replaced; with no workers at all the engine runs on
//    the page itself. Arguments and answers must be plain data (structured clone).
(function (root) {
  'use strict';

  // ---------- the search (runs inside the worker) ----------
  function kitCore() {
    const WIN = 1e7, MAXPLY = 96;
    // transposition table: two slots per bucket, keyed by (hash, lock); entries from earlier moves
    // stay until something deeper or newer needs the slot
    const BITS = 18, N = 1 << BITS;
    const T = { h: new Int32Array(N), l: new Int32Array(N), s: new Float64Array(N), m: new Int32Array(N), d: new Int8Array(N), f: new Uint8Array(N), g: new Uint16Array(N), gen: 1 };
    function ttClear() { T.d.fill(0); T.g.fill(0); T.gen = 1; }
    function probe(h, l) {
      const i = (h & (N - 1)) & ~1;
      if (T.d[i] && T.h[i] === h && T.l[i] === l) return i;
      if (T.d[i + 1] && T.h[i + 1] === h && T.l[i + 1] === l) return i + 1;
      return -1;
    }
    function store(h, l, d, sc, fl, m) {
      const i = (h & (N - 1)) & ~1;
      let j;
      if (T.d[i] && T.h[i] === h && T.l[i] === l) j = i;
      else if (T.d[i + 1] && T.h[i + 1] === h && T.l[i + 1] === l) j = i + 1;
      else {
        const v = x => !T.d[x] ? -1e9 : (T.g[x] === T.gen ? 1000 : 0) + T.d[x];
        j = v(i) <= v(i + 1) ? i : i + 1;
      }
      if (T.d[j] && T.g[j] === T.gen && T.h[j] === h && T.l[j] === l && T.d[j] > d + 1) return;
      T.h[j] = h; T.l[j] = l; T.s[j] = sc; T.m[j] = m; T.d[j] = Math.min(d + 1, 127); T.f[j] = fl; T.g[j] = T.gen;
    }
    // mate scores are stored relative to the node, so a transposition at another ply reads them right
    const toTT = (v, ply) => v > WIN / 2 ? v + ply : v < -WIN / 2 ? v - ply : v;
    const fromTT = (v, ply) => v > WIN / 2 ? v - ply : v < -WIN / 2 ? v + ply : v;

    let lastGame = null;
    function search(s, G, opts) {
      opts = opts || {};
      const t0 = Date.now(), deadline = t0 + (opts.time == null ? 1000 : opts.time);
      const maxDepth = Math.min(opts.maxDepth || 64, MAXPLY - 8);
      const useTT = opts.tt !== false && typeof G.hash === 'function';
      if (G !== lastGame) { ttClear(); lastGame = G; }
      if (!opts.ponder && ++T.gen > 65000) ttClear();
      const killers = new Int32Array(MAXPLY * 2).fill(-1);
      const hist = new Map();
      let nodes = 0, aborted = false;
      const timeUp = () => { if ((++nodes & 1023) === 0 && Date.now() > deadline) aborted = true; return aborted; };

      function order(ms, ply, ttm) {
        if (ms.length < 2) return ms;
        const k0 = killers[ply * 2], k1 = killers[ply * 2 + 1];
        const sc = new Float64Array(ms.length);
        for (let i = 0; i < ms.length; i++) {
          const m = ms[i];
          sc[i] = m === ttm ? 1e9 : m === k0 ? 1e8 : m === k1 ? 9e7 : (hist.get(m) || 0) - i * 1e-6;
        }
        const ix = Array.from(ms.keys()).sort((a, b) => sc[b] - sc[a]);
        return ix.map(i => ms[i]);
      }
      function quiesce(alpha, beta, ply) {
        const o = G.over(s);
        if (o !== null) return o > 0 ? WIN - ply : o < 0 ? -WIN + ply : 0;
        let best = G.eval(s);
        if (best >= beta || ply >= MAXPLY - 2) return best;
        if (best > alpha) alpha = best;
        const ms = G.noisy(s, ply);
        for (const m of ms) {
          const u = G.play(s, m);
          const v = -quiesce(-beta, -alpha, ply + 1);
          G.undo(s, m, u);
          if (aborted) return 0;
          if (v > best) { best = v; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
        }
        return best;
      }
      function negamax(depth, alpha, beta, ply) {
        if (timeUp()) return 0;
        const o = G.over(s);
        if (o !== null) return o > 0 ? WIN - ply : o < 0 ? -WIN + ply : 0;
        if (depth <= 0 || ply >= MAXPLY - 2) return G.noisy ? quiesce(alpha, beta, ply) : G.eval(s);
        const alpha0 = alpha;
        let h = 0, l = 0, ttm = -1;
        if (useTT) {
          h = G.hash(s) | 0; l = G.lock(s) | 0;
          const e = probe(h, l);
          if (e >= 0) {
            ttm = T.m[e];
            if (T.d[e] - 1 >= depth) {
              const v = fromTT(T.s[e], ply), f = T.f[e];
              if (f === 0 || (f === 1 && v >= beta) || (f === 2 && v <= alpha)) return v;
            }
          }
        }
        const ms = order(G.moves(s, ply), ply, ttm);
        if (!ms.length) return G.eval(s);
        let best = -Infinity, bestM = ms[0];
        for (let i = 0; i < ms.length; i++) {
          const m = ms[i];
          const u = G.play(s, m);
          let v;
          if (i === 0) v = -negamax(depth - 1, -beta, -alpha, ply + 1);
          else {
            const r = opts.lmr && depth >= 3 && i >= 4 && m !== killers[ply * 2] && m !== killers[ply * 2 + 1] ? (i >= 12 && depth >= 5 ? 2 : 1) : 0;
            v = -negamax(depth - 1 - r, -alpha - 1e-9, -alpha, ply + 1);
            if (!aborted && r && v > alpha) v = -negamax(depth - 1, -alpha - 1e-9, -alpha, ply + 1);
            if (!aborted && v > alpha && v < beta) v = -negamax(depth - 1, -beta, -alpha, ply + 1);
          }
          G.undo(s, m, u);
          if (aborted) return 0;
          if (v > best) { best = v; bestM = m; }
          if (v > alpha) alpha = v;
          if (alpha >= beta) {
            if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
            hist.set(m, (hist.get(m) || 0) + depth * depth);
            break;
          }
        }
        if (useTT) store(h, l, depth, toTT(best, ply), best <= alpha0 ? 2 : best >= beta ? 1 : 0, bestM);
        return best;
      }

      // root: every move scored, so the easy levels can pick with noise and the order improves each pass
      let rootMoves = G.moves(s, 0);
      if (!rootMoves.length) return { move: null, score: -WIN, depth: 0, nodes: 0 };
      if (rootMoves.length === 1 && !opts.noise && !opts.full) return { move: rootMoves[0], score: 0, depth: 0, nodes: 0 };
      if (useTT) { const e = probe(G.hash(s) | 0, G.lock(s) | 0); if (e >= 0) rootMoves = order(rootMoves, 0, T.m[e]); }
      let bestMove = rootMoves[0], bestScore = -Infinity, reached = 0;
      let scores = new Float64Array(rootMoves.length).fill(-Infinity);
      for (let d = 1; d <= maxDepth; d++) {
        let alpha = -Infinity, cur = -1, curV = -Infinity;
        const sc = new Float64Array(rootMoves.length).fill(-Infinity);
        for (let i = 0; i < rootMoves.length; i++) {
          const m = rootMoves[i];
          const u = G.play(s, m);
          let v;
          // with noise every root move needs a real score, so no null windows then
          if (i === 0 || opts.noise) v = -negamax(d - 1, -Infinity, opts.noise ? Infinity : -alpha, 1);
          else {
            v = -negamax(d - 1, -alpha - 1e-9, -alpha, 1);
            if (!aborted && v > alpha) v = -negamax(d - 1, -Infinity, -alpha, 1);
          }
          G.undo(s, m, u);
          if (aborted) break;
          sc[i] = v;
          if (v > curV) { curV = v; cur = i; }
          if (v > alpha) alpha = v;
        }
        if (aborted && cur < 0) break;
        if (aborted) { if (cur === 0 || curV > bestScore) { bestMove = rootMoves[cur]; bestScore = curV; } break; }
        reached = d; bestMove = rootMoves[cur]; bestScore = curV; scores = sc;
        // best first, the rest by this pass's scores
        const ix = Array.from(rootMoves.keys()).sort((a, b) => sc[b] - sc[a]);
        rootMoves = ix.map(i => rootMoves[i]); scores = Float64Array.from(ix.map(i => sc[i]));
        if (useTT) store(G.hash(s) | 0, G.lock(s) | 0, d, bestScore, 0, bestMove);
        if (Math.abs(bestScore) > WIN / 2 || Date.now() > deadline) break;
        // a pass that will not finish is still worth starting: its first move is the most likely best
        if (Date.now() - t0 > (deadline - t0) * 0.6 && !opts.ponder) break;
      }
      if (opts.noise && reached) {
        let bi = 0, bv = -Infinity;
        for (let i = 0; i < rootMoves.length; i++) {
          if (scores[i] === -Infinity) continue;
          const v = scores[i] + (Math.random() * 2 - 1) * opts.noise;
          if (v > bv) { bv = v; bi = i; }
        }
        bestMove = rootMoves[bi]; bestScore = scores[bi];
      }
      return { move: bestMove, score: bestScore, depth: reached, nodes };
    }

    // Zobrist keys: K.zobrist(n) gives two tables of n random 32-bit integers
    let seed = 0x2545f491;
    const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
    function zobrist(n) { const a = new Int32Array(n), b = new Int32Array(n); for (let i = 0; i < n; i++) { a[i] = rnd(); b[i] = rnd(); } return [a, b]; }

    return { search, zobrist, WIN, clear: ttClear };
  }

  // ---------- the worker side: engine functions answered by id, pondering in short slices ----------
  function workerMain(engineFn, coreFn) {
    const K = coreFn();
    const E = engineFn(K);
    let ponder = null;
    const slice = () => {
      const p = ponder; if (!p) return;
      if (Date.now() > p.until) { ponder = null; return; }
      // the same call as ask(), with the options argument turned into a short pondering slice
      const args = p.args.map(a => a && typeof a === 'object' && typeof a.time === 'number' ? Object.assign({}, a, { time: 120, ponder: true, noise: 0 }) : a);
      try { E[p.fn](...args); } catch { ponder = null; return; }
      setTimeout(slice, 0);
    };
    self.onmessage = e => {
      const d = e.data;
      if (d.ponder !== undefined) { ponder = d.ponder ? Object.assign({ until: Date.now() + (d.ponder.ms || 120000) }, d.ponder) : null; if (ponder) setTimeout(slice, 0); return; }
      ponder = null;
      let r = null, err = null;
      try { r = E[d.fn](...d.args); } catch (x) { err = String(x && x.stack || x); }
      self.postMessage({ id: d.id, r, err });
    };
  }

  // ---------- the page side ----------
  function host(engineFn) {
    let url = null, w = null, busy = null, seq = 0, local = null;
    const queue = [];
    try { url = URL.createObjectURL(new Blob(['(' + workerMain + ')(' + engineFn + ',' + kitCore + ');'], { type: 'text/javascript' })); } catch { url = null; }
    function spawn() {
      w = null;
      if (!url || typeof Worker === 'undefined') return;
      try {
        const x = new Worker(url);
        x.onmessage = e => {
          const b = busy; if (!b || e.data.id !== b.id) return;
          clearTimeout(b.timer); busy = null;
          if (e.data.err) console.error('AI:', e.data.err);
          b.resolve(b.dropped ? null : e.data.r);
          pump();
        };
        x.onerror = () => { if (w === x) restart(); };
        w = x;
      } catch { w = null; }
    }
    function restart() {
      if (w) try { w.terminate(); } catch {}
      spawn();
      const b = busy; busy = null;
      if (b) { clearTimeout(b.timer); queue.unshift(b); }
      pump();
    }
    function runLocal(b) {
      if (!local) local = engineFn(kitCore());
      setTimeout(() => { let r = null; try { r = local[b.fn](...b.args); } catch (x) { console.error('AI:', x); } busy = null; b.resolve(b.dropped ? null : r); pump(); }, 30);
    }
    function pump() {
      if (busy || !queue.length) return;
      const b = queue.shift();
      if (b.dropped) { b.resolve(null); return pump(); }
      busy = b;
      if (!w) spawn();
      if (!w) return runLocal(b);
      const o = b.args.find(a => a && typeof a === 'object' && typeof a.time === 'number');   // the options, wherever they are
      const t = (o && o.time) || 3000;
      b.timer = setTimeout(() => { if (busy === b) { b.tries = (b.tries || 0) + 1; if (b.tries > 1) { if (w) try { w.terminate(); } catch {} w = null; url = null; queue.unshift(b); busy = null; return pump(); } restart(); } }, t + 6000);
      try { w.postMessage({ id: b.id, fn: b.fn, args: b.args }); } catch { restart(); }
    }
    // a hidden tab stops thinking on the player's time (phones: battery)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden && w) try { w.postMessage({ ponder: null }); } catch {} });
    return {
      ask(fn, ...args) { return new Promise(resolve => { queue.push({ id: ++seq, fn, args, resolve }); pump(); }); },
      cancel() { for (const b of queue) b.dropped = true; if (busy) busy.dropped = true; },
      // ponder(fn, ...args[, ms]): the same arguments as ask(); a trailing number is how long (default 2 min)
      ponder(fn, ...args) {
        const ms = typeof args[args.length - 1] === 'number' && args.length > 1 && args[args.length - 2] && typeof args[args.length - 2].time === 'number' ? args.pop() : 120000;
        if (w && !busy && !queue.length) try { w.postMessage({ ponder: { fn, args, ms } }); } catch {}
      },
      stopPonder() { if (w) try { w.postMessage({ ponder: null }); } catch {} },
    };
  }

  // A WebAssembly engine shipped as base64 in <name>.wasm.js next to this file (the site deploy copies .js,
  // not .wasm): resolves to a compiled WebAssembly.Module, which can be posted to workers, or null.
  const KIT_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  const wasmCache = {};
  function wasm(name, globalName) {
    if (wasmCache[name]) return wasmCache[name];
    return (wasmCache[name] = new Promise(resolve => {
      if (typeof WebAssembly !== 'object' || typeof document === 'undefined') return resolve(null);
      const done = () => {
        try {
          const b = atob(self[globalName] || ''), bytes = new Uint8Array(b.length);
          for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
          WebAssembly.compile(bytes).then(resolve, () => resolve(null));
        } catch { resolve(null); }
      };
      if (self[globalName]) return done();
      const sc = document.createElement('script');
      sc.src = new URL(name + '.wasm.js', KIT_SRC || location.href).href;
      sc.onload = done; sc.onerror = () => resolve(null);
      document.head.appendChild(sc);
    }));
  }

  root.AIKit = { host, core: kitCore, wasm };
})(typeof self !== 'undefined' ? self : this);
