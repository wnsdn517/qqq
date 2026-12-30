/* The computer at the card table: the engine of wasm/card-ai in a worker. It is given what its seat can see and nothing else.
   CardAI.move(G, seat, know, level) -> a move of holdem-rules.js or gostop-rules.js, or null where the engine cannot run (then the plain one of the rules plays) */
(function (root) {
  'use strict';
  // poker, hundredths: how far bets are believed, misjudging, picking freely among near answers, leaning to a call. hwatu: deals played out, ms at most, misjudging where none is
  const LEVELS = { holdem: { easy: [150, 0, 42, 6, 14], normal: [500, 40, 14, 4, 3], hard: [3000, 100, 0, 1, 0] }, gostop: { easy: [0, 0, 16], normal: [900, 500, 0], hard: [12000, 900, 0] } };
  const TUNE = [82, 22, 5, 95, 7, 80], STYLES = [[50, 0], [55, -100], [80, 100], [25, 90], [68, 60]];
  const pad = (a, f) => [0, 1, 2, 3].flatMap(i => a[i] === undefined ? f(null) : f(i));
  const read = {
    holdem(G, s, know, level, tune = TUNE) {
      const S = G.state, L = G.legal(s), st = STYLES[S.players[s].style] || STYLES[0], lv = LEVELS.holdem[level] || LEVELS.holdem.normal, k = level === 'hard' ? .4 : 1;
      return [G.n, s, S.button, S.bb, S.curBet, L.raise ? L.raise.min : 0, L.raise ? L.raise.max : 0, ...lv, Math.round(50 + (st[0] - 50)*k), Math.round(st[1]*k), ...tune, ...S.players[s].hole.map(know), S.board.length, ...S.board.map(G.face), ...S.players.flatMap(p => [p.chips, p.bet, p.total, p.out || p.folded ? 1 : 0, Math.round(100*(p.ups + 4)/(p.moves + 14))]), S.log.length, ...S.log.flat()];
    },
    gostop(G, s, know, moves) {
      const S = G.state, T = G.now, f = G.face, mine = j => S.hands[s].includes(j) ? know(j) : f(j), code = a => ({ pass: 48, four: 49, go: 50, stop: 51 })[a.k] ?? (a.k === 'pick' ? f(a.j) : know(a.j)), list = a => [a.length, ...a], pick = G.phase === 'pick', month = c => c >> 2;
      return [S.n, +S.min, S.goal, S.carry, s, pick ? G.flipped < 0 ? 1 : 2 : G.phase === 'go' ? 3 : 0, S.top, ...Array.from({ length: 48 }, (_, j) => mine(j) ?? -1), ...pad(S.hands, i => i === null ? [0, 0, 0, 0, 0, 0, 0] : [...list(S.hands[i]), ...list(S.got[i].map(f)), S.go[i], S.last[i], S.twice[i], S.free[i], S.ssa[i]]),
        ...Array.from({ length: 12 }, (_, m) => S.piles[m] ? [...list(S.piles[m].js.map(f)), S.piles[m].by] : [0, -1]).flat(), ...(pick ? [T.a.k === 'play' ? f(T.a.j) : 48, T.a.bomb ? 1 : 0, T.met ?? 9, T.month ?? 99, T.by ?? -1, ...list((T.hand || []).map(f))] : [48, 0, 9, 99, -1, 0]), ...list(moves.map(code))];
    },
  };
  // in the worker, and in tools/card-ai.test.mjs
  function solve(W, d, clock) { new Int32Array(W.memory.buffer, W.view(), d.pos.length).set(d.pos); if (d.game === 'holdem') return W.poker(d.seed); const [deals, ms, noise] = d.how; W.hwatu(d.seed); if (!deals) return W.quick(noise); const t0 = clock(); for (let i = 0; i < deals && clock() - t0 < ms; i += 30) W.more(30); return W.pick(); }
  const job = {
    holdem: (G, s, know, level, seed, tune) => ({ d: { game: 'holdem', pos: read.holdem(G, s, know, level, tune), seed }, take: r => { const L = G.legal(s); return r < 0 ? L.canCheck ? { k: 'check' } : { k: 'fold' } : r > 0 && L.raise ? { k: 'raise', to: Math.max(L.raise.min, Math.min(L.raise.max, r)) } : L.canCheck ? { k: 'check' } : { k: 'call' }; } }),
    gostop: (G, s, know, level, seed) => { const ms = G.moves(s, know); return { only: ms.length < 2 ? ms[0] : null, d: { game: 'gostop', pos: read.gostop(G, s, know, ms), how: LEVELS.gostop[level] || LEVELS.gostop.normal, seed }, take: r => ms[r] ?? null }; },
  };
  /* An engine of its own for a game (uno-ai, rummikub-ai): CardAI.add(id, { file, name, job(G, seat, know, level) -> { pos, more, ms, take } | { only } })
     file: the script beside this one that sets self[name] to the wasm in base64. The wasm: view() where pos is written, start(seed), more(k) as often as there is time for (more: how often at most, ms: how long at most),
     pick() -> how many numbers it has written to view(): the answer, given to take(numbers) -> a move */
  const own = {}, add = (id, x) => { own[id] = { ...x, wasm: null, w: null }; };
  function ponder(W, d, clock) { new Int32Array(W.memory.buffer, W.view(), d.pos.length).set(d.pos); W.start(d.seed); const t0 = clock(); for (let i = 0; i < d.more && clock() - t0 < d.ms; i++) W.more(1); const n = W.pick(); return n < 0 ? null : Array.from(new Int32Array(W.memory.buffer, W.view(), n)); }
  const api = { add, own, ponder, LEVELS, TUNE, read, solve, job }; if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  const SRC = document.currentScript.src, wait = new Map(), BRAIN = `const solve = ${solve}; let W = null; onmessage = e => { const d = e.data; if (d.wasm) { W = new WebAssembly.Instance(d.wasm, {}).exports; return; } let r = null; try { r = solve(W, d, () => performance.now()); } catch { } postMessage({ id: d.id, r }); };`;
  let code = null, w = null, seq = 0;
  const load = () => code ||= new Promise((ok, bad) => { const s = document.createElement('script'); s.src = new URL('card-ai.wasm.js', SRC).href; s.onerror = bad; s.onload = () => WebAssembly.compile(Uint8Array.from(atob(self.CARD_AI_WASM), c => c.charCodeAt(0))).then(ok, bad); document.head.appendChild(s); }).catch(() => { code = null; return null; });
  async function begin(x) {
    x.wasm ||= new Promise((ok, bad) => { const s = document.createElement('script'); s.src = new URL(x.file, SRC).href; s.onerror = bad; s.onload = () => WebAssembly.compile(Uint8Array.from(atob(self[x.name]), c => c.charCodeAt(0))).then(ok, bad); document.head.appendChild(s); }).catch(() => { x.wasm = null; return null; });
    const wasm = await x.wasm; if (!wasm || x.w) return x.w; const w = x.w = new Worker(URL.createObjectURL(new Blob([`const ponder = ${ponder}; let W = null; onmessage = e => { const d = e.data; if (d.wasm) { W = new WebAssembly.Instance(d.wasm, {}).exports; return; } let r = null; try { r = ponder(W, d, () => performance.now()); } catch { } postMessage({ id: d.id, r }); };`], { type: 'text/javascript' })));
    w.onmessage = e => { wait.get(e.data.id)?.(e.data.r); wait.delete(e.data.id); }; w.onerror = () => { x.w = null; for (const f of wait.values()) f(null); wait.clear(); }; w.postMessage({ wasm }); return w;
  }
  const ask = (w, d) => { const id = ++seq; return new Promise(ok => { wait.set(id, ok); setTimeout(() => { if (wait.delete(id)) { w.terminate(); w.onerror(); ok(null); } }, 6000); w.postMessage({ id, ...d }); }); };
  async function start() { const wasm = await load(); if (!wasm || w) return w; w = new Worker(URL.createObjectURL(new Blob([BRAIN], { type: 'text/javascript' }))); w.onmessage = e => { wait.get(e.data.id)?.(e.data.r); wait.delete(e.data.id); }; w.onerror = () => { w = null; for (const f of wait.values()) f(null); wait.clear(); }; w.postMessage({ wasm }); return w; }
  api.warm = () => { const l = Object.values(own); return l.length ? Promise.all(l.map(begin)) : start(); };
  api.move = async (G, s, know, level) => {
    if (own[G.id]) try { const x = own[G.id], j = x.job(G, s, know, level); if (!j) return null; if (j.only) return j.only; const w = await begin(x); if (!w) return null; const r = await ask(w, { pos: j.pos, more: j.more, ms: j.ms, seed: Math.random()*2 ** 32 >>> 0 }), a = r && j.take(r); return a && G.can(s, a) ? a : null; } catch { return null; }
    try { const j = job[G.id]?.(G, s, know, level, Math.random()*2 ** 32 >>> 0); if (!j) return null; if (j.only) return j.only; if (!await start()) return null; const r = await ask(w, j.d); const a = r === null ? null : j.take(r); return a && G.can(s, a) ? a : null; } catch { return null; }
  };
  root.CardAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
