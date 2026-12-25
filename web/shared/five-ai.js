// The engine of 오목 and 펜테 (wasm/five-ai) in workers of its own: FiveAI.open() -> a worker whose
// deep({b, caps, p, rule: 'free' | 'renju' | 'pente'}, o) answers {move, score, depth, nodes}; o: {ms} or {nodes, depth, spread, fours}
// (any move at most `spread` behind the best, by chance; fours: how many fours in a row it follows). A score of 200 is about 73 in 100 games.
(function () {
  const SRC = `() => {
    let W = null; const RULES = { free: 0, renju: 1, pente: 2 };
    return {
      useWasm(m) { try { W = new WebAssembly.Instance(m, { env: { now: () => performance.now() } }).exports; W.init(20); } catch { W = null; } return !!W; },
      deep(s, o) {
        if (!W) return null; const m = new Uint8Array(W.memory.buffer, W.board(), 366); m.fill(0); s.b.forEach((v, i) => { m[i] = v ? v > 0 ? 1 : 2 : 0; }); if (s.caps) m.set(s.caps, 361); m[363] = s.p > 0 ? 0 : 1; m[364] = RULES[s.rule];
        const score = o.spread ? W.loose(o.nodes, o.depth, o.spread, o.fours, Math.floor(Math.random()*4e9)) : W.search(o.ms || 0, o.nodes || 0, o.depth || 60);
        return { move: W.result_move(), score, depth: W.result_depth(), nodes: W.result_nodes() };
      },
    };
  }`;
  const ready = AIKit.wasm('five-ai', 'FIVE_AI_WASM');
  // without WebAssembly: the point that makes or stops the longest row; can: the points allowed
  function plain(s, can) {
    const n = Math.sqrt(s.b.length), run = (k, c, y, x) => { let l = 0; for (const d of [1, -1]) { let r = (k/n | 0) + d*y, q = k % n + d*x; while (r >= 0 && r < n && q >= 0 && q < n && s.b[r*n + q] === c) { l++; r += d*y; q += d*x; } } return Math.min(l, 4); };
    let best = -1, at = null; for (const k of can) { let v = Math.random() - Math.hypot((k/n | 0) - n/2, k % n - n/2)/n; for (const [y, x] of [[0, 1], [1, 0], [1, 1], [1, -1]]) v += 6**run(k, s.p, y, x)*1.5 + 6**run(k, -s.p, y, x); if (v > best) { best = v; at = k; } } return at;
  }
  window.FiveAI = {
    ready, open: () => Stage.worker(SRC, ready),
    async ask(ai, s, o, can) { await ready; const r = await ai.ask((o.ms || 3000) + 5000, 'deep', s, o); return r && can.includes(r.move) ? r.move : plain(s, can); },
    async judge(eye, s, k) { if (!await ready) return null; const r = await eye.ask(5000, 'deep', s, { ms: k > 1 ? 320 : 70 }); if (!r || r.move < 0) return null; const sure = Math.abs(r.score) > 29000; return { x: s.p*(sure ? Math.sign(r.score)*6 : r.score/200), best: r.move, sure }; },
  };
})();
