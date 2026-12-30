/* The computer for Quoridor with three or four players (the usual rules of the box): the engine of wasm/quoridor-many-ai in a worker. Every seat plays for itself.
   ask(h, level, seed) takes a state of quoridor-house.js and answers with the code of a move, or -1. */
(function () {
  'use strict';
  const LEVELS = { easy: [0, 30, 1], normal: [0, 600, .2], hard: [1500, 60000, 0] };      // ms (0: only the number of looks counts), looks, how freely it picks among good moves
  const BRAIN = `let W = null; onmessage = e => { const d = e.data; if (d.wasm) { try { W = new WebAssembly.Instance(d.wasm, { env: { now: () => performance.now() } }).exports; } catch { } return; }
    let m = -1; try { new Uint8Array(W.memory.buffer, W.board(), d.pos.length).set(d.pos); W.init(d.seed); m = W.search(...d.how); if (m === 999) m = -1; } catch { } postMessage({ id: d.id, m }); };`;
  const SRC = document.currentScript.src, wait = new Map(); let ready = null, seq = 0;
  const load = () => ready ||= new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = new URL('quoridor-many-ai.wasm.js', SRC).href; s.onerror = bad; document.head.appendChild(s);
    s.onload = () => WebAssembly.compile(Uint8Array.from(atob(self.QUORIDOR_MANY_AI_WASM), c => c.charCodeAt(0))).then(wasm => {
      const w = new Worker(URL.createObjectURL(new Blob([BRAIN], { type: 'text/javascript' }))); w.onmessage = e => { wait.get(e.data.id)?.(e.data.m); wait.delete(e.data.id); };
      w.onerror = () => { ready = null; for (const f of wait.values()) f(-1); wait.clear(); }; w.postMessage({ wasm }); ok(w);
    }).catch(bad);
  }).catch(() => { ready = null; return null; });
  const code = w => (w.o === 'H' ? 0 : 200) + w.r*8 + w.c;      // from 200 on
  // only the usual rules: other sizes, races and the like are not known to it
  const knows = o => !!o && o.np > 2 && o.n === 9 && o.race === 'across' && !o.wrap && o.acts === 1 && !o.recycle && o.col < 0;
  // steps that lead back to a position of this game (its list of positions does not grow): never taken, so that a game against it comes to an end
  const back = h => QuoridorHouse.steps(h).filter(k => { const t = QuoridorHouse.next(h, k); return t.over === 9 || t.over === null && t.seen.size === h.seen.size; });
  const read = h => { const p = [h.np, h.turn]; for (let i = 0; i < 4; i++) p.push(h.pawns[i] ? h.pawns[i][0]*9 + h.pawns[i][1] : 0); for (let i = 0; i < 4; i++) p.push(h.left[i] || 0); p.push(h.walls.length); for (const w of h.walls) p.push(code(w) & 255, code(w) >> 8); const no = back(h); p.push(no.length, ...no); return p; };
  self.QuoridorMany = { knows, read, LEVELS, warm: load, async ask(h, level, seed = 1) { const w = await load(); if (!w) return -1; const id = ++seq; return new Promise(ok => { wait.set(id, ok); w.postMessage({ id, pos: read(h), how: LEVELS[level] || LEVELS.normal, seed }); }); } };
})();
