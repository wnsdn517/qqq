// Breakthrough AI arena (node, no deps). Plays A against B, alternating colours, in parallel workers.
//   node tools/breakthrough-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random]
// A/B spec: "<level>" or "<level>@<html file>" (default file web/breakthrough.html). Levels: easy, normal, hard
// (the same budgets as the page's LEVELS), or "random" (uniform legal move). timeScale shrinks every timed
// search so the run finishes quickly (1 = the real in-game times). "current hard" is tools/baseline/breakthrough-old.html.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine } from './breakthrough-load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = { easy: { time: 300, maxDepth: 2, noise: 60 }, normal: { time: 800, maxDepth: 30 }, hard: { time: 2500, maxDepth: 30 } };
const MAX_PLIES = 200;
const [games = '100', scale = '0.2', sa = 'hard', sb = 'random'] = process.argv.slice(2);

const parse = s => { const [level, file] = s.split('@'); return { level, file: file ? path.join(root, file) : undefined }; };

function playGame(g, specA, specB, scale) {
  const aSide = g % 2 === 0 ? 1 : -1;          // even game: A is white (moves first)
  const engs = { A: loadEngine(specA.file), B: loadEngine(specB.file) };
  const side2 = s => (s === aSide ? 'A' : 'B');
  const lvOf = s => { const sp = side2(s) === 'A' ? specA : specB; return sp.level; };
  let b = engs.A.newBoard(), side = 1, ply = 0;
  for (;;) {
    if (ply >= MAX_PLIES) return { g, aSide, a: 0.5, reason: 'ply cap', ply };
    const who = side2(side), lvl = lvOf(side);
    const E = engs[who];
    const legal = E.legal(b, side);
    if (!legal.length) return { g, aSide, a: side === aSide ? 0 : 1, reason: 'no moves', ply };
    let m;
    if (lvl === "random") { const [f, t] = legal[Math.floor(Math.random() * legal.length)]; m = (f << 6) | t; }
    else {
      const o = { ...LEVELS[lvl] }; if (o.time) o.time = Math.max(20, Math.round(o.time * scale));
      const r = E.search(b, side, o);
      if (!r.move) return { g, aSide, a: side === aSide ? 0 : 1, reason: 'no moves', ply };
      m = (r.move[0] << 6) | r.move[1];
    }
    const cap = E.apply(b, m);
    if (E.won(b, m, side, cap)) return { g, aSide, a: side === aSide ? 1 : 0, reason: 'win', ply: ply + 1 };
    side = -side; ply++;
  }
}

if (isMainThread) {
  const n = +games, k = Math.min(n, Math.max(1, os.cpus().length - 1));
  const results = []; let next = 0, running = 0;
  const t0 = Date.now();
  await new Promise(done => {
    const spawn = () => {
      if (next >= n) { if (!running) done(); return; }
      const g = next++; running++;
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, sa, sb } });
      w.on('message', r => { results.push(r); });
      w.on('exit', () => { running--; spawn(); });
      w.on('error', e => { console.error(e); running--; spawn(); });
    };
    for (let i = 0; i < k; i++) spawn();
  });
  if (process.env.VERBOSE) for (const r of results) console.log(JSON.stringify(r));
  const pts = results.reduce((s, r) => s + r.a, 0);
  const wins = results.filter(r => r.a === 1).length, draws = results.filter(r => r.a === 0.5).length;
  console.log(`${sa} vs ${sb}: ${wins} wins, ${draws} draws, ${results.length - wins - draws} losses of ${results.length} = ${(pts / results.length * 100).toFixed(0)}% (timeScale ${scale}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
} else {
  parentPort.postMessage(playGame(workerData.g, parse(workerData.sa), parse(workerData.sb), workerData.scale));
}
