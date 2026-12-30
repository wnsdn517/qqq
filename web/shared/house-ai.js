/* The computer for house rules: the engine of wasm/house-ai in a worker, and a second one that judges. It knows every rule of reversi-house.js and quoridor-house.js.
   HouseAI.reversi(h, level, seed) / HouseAI.quoridor(h, level, seed) -> the code of a move, or -1; HouseAI.judge(game, h, look) -> { x: log-odds of the first side (Quoridor: of seat 0 of two), best, sure } or null */
(function () {
  'use strict';
  // Reversi: ms, moves ahead, how much it misjudges (hundredths of a stone). Quoridor: ms (0: only the number of looks counts), looks, how freely it picks among good moves
  const LEVELS = { reversi: { easy: [300, 1, 900], normal: [400, 2, 420], skilled: [700, 4, 90], hard: [1500, 60, 0] }, quoridor: { easy: [0, 24, 1], normal: [0, 500, .2], hard: [1600, 60000, 0] } }, LOOK = { reversi: [[60, 4, 0], [120, 6, 0], [260, 9, 0], [700, 40, 0]], quoridor: [[0, 150, 0], [0, 400, 0], [0, 1000, 0], [0, 2500, 0]] };
  const BRAIN = `let W = null; onmessage = e => { const d = e.data; if (d.wasm) { try { W = new WebAssembly.Instance(d.wasm, { env: { now: () => performance.now() } }).exports; } catch { } return; }
    let m = -1, v = 0; try { new Uint16Array(W.memory.buffer, W.board(), d.pos.length).set(d.pos); m = W[d.game](...d.how, d.seed); v = W.score(); if (m === 999) m = -1; } catch { } postMessage({ id: d.id, m, v }); };`;
  const SRC = document.currentScript.src, wait = new Map(); let code = null, seq = 0; const workers = {};
  const load = () => code ||= new Promise((ok, bad) => { const s = document.createElement('script'); s.src = new URL('house-ai.wasm.js', SRC).href; s.onerror = bad; s.onload = () => WebAssembly.compile(Uint8Array.from(atob(self.HOUSE_AI_WASM), c => c.charCodeAt(0))).then(ok, bad); document.head.appendChild(s); }).catch(() => { code = null; return null; });
  async function run(who, game, pos, how, seed) {
    const wasm = await load(); if (!wasm) return null; let w = workers[who]; if (!w) { w = workers[who] = new Worker(URL.createObjectURL(new Blob([BRAIN], { type: 'text/javascript' }))); w.onmessage = e => { wait.get(e.data.id)?.(e.data); wait.delete(e.data.id); }; w.onerror = () => { delete workers[who]; for (const f of wait.values()) f(null); wait.clear(); }; w.postMessage({ wasm }); }
    const id = ++seq; return new Promise(ok => { wait.set(id, ok); w.postMessage({ id, game, pos, how, seed }); });
  }
  const read = {
    reversi: h => [h.n, +h.least, h.turn, ...Array.from(h.b, v => v === 1 ? 1 : v === -1 ? 2 : v === 2 ? 3 : 0)],
    quoridor(h, barred = back(h)) { const o = h.opt, p = [h.n, h.np, ['across', 'corner', 'exit', 'round'].indexOf(o.race), +o.wrap, o.acts, +o.recycle, h.turn, h.acts], four = f => [0, 1, 2, 3].map(q => q < h.np ? +f(q) : 0); p.push(...four(q => h.pawns[q][0]*h.n + h.pawns[q][1]), ...four(q => h.left[q]), ...four(q => h.far[q]), h.walls.length); for (const w of h.walls) p.push((w.o === 'H' ? 200 : 400) + w.r*(h.n - 1) + w.c, w.p); p.push(barred.length); for (const m of barred) p.push(Math.floor(m/1000), m % 1000); return p; },
  };
  // a move that brings back a position of this game (its list of positions does not grow) is never made, so that a game against it comes to an end
  const again = (h, k) => { const t = QuoridorHouse.next(h, k); return !t || t.over === 9 || t.over === null && t.seen.size === h.seen.size; }, back = h => QuoridorHouse.steps(h).filter(k => again(h, k));
  self.HouseAI = {
    LEVELS, read, warm: load,
    async reversi(h, level, seed = 1) { const r = await run('play', 'reversi', read.reversi(h), LEVELS.reversi[level] || LEVELS.reversi.normal, seed); return r ? r.m : -1; },
    async quoridor(h, level, seed = 1) { const no = back(h); for (let i = 0; i < 4; i++) { const r = await run('play', 'quoridor', read.quoridor(h, no), LEVELS.quoridor[level] || LEVELS.quoridor.normal, seed + i); if (!r || r.m < 0) return -1; if (r.m < 1000 || !again(h, r.m)) return r.m; no.push(r.m); } return -1; },
    async judge(game, h, k = 2) { if (h.over !== null) return { x: h.over === 0 ? 5 : h.over === 1 ? -5 : 0, best: null, sure: true }; const r = await run('judge', game, read[game](h, []), LOOK[game][k] || LOOK[game][3], 1); if (!r || r.m < 0) return null; const sure = game === 'reversi' && Math.abs(r.v) > 90000, me = h.turn ? -1 : 1, q = Math.max(.02, Math.min(.98, r.v)); return { x: me*(game === 'reversi' ? sure ? Math.sign(r.v)*4 : Math.max(-3.5, Math.min(3.5, r.v/420)) : Math.log(q/(1 - q))*2), best: r.m, sure }; },
  };
})();
