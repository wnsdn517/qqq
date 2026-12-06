// Lines of Action AI arena (node, no deps). Plays A against B, alternating colours, in parallel workers.
//   node tools/loa-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random]
// A/B spec: "<level>" or "<level>@<html file>" (default file web/loa.html). Levels: easy, normal, hard (the page's
// LEVELS budgets), or "random" (uniform legal move). Extra weights for experiments: "hard[w=30,25,12,3,8,2,15]".
// timeScale shrinks every timed search (1 = real in-game times). The previous engine is tools/baseline/loa-old.html.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine } from './loa-load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = { easy: { time: 0, maxDepth: 1, noise: 120 }, normal: { time: 1000, maxDepth: 40 }, hard: { time: 3000, maxDepth: 40 } };
const MAX_PLIES = 240;
const [games = '100', scale = '0.2', sa = 'hard', sb = 'random'] = process.argv.slice(2);

const parse = s => {
  const m = /^(\w+)(?:\[w=([\d.,]+)\])?(?:@(.+))?$/.exec(s);
  if (!m) throw new Error('bad spec ' + s);
  return { level: m[1], w: m[2] ? m[2].split(',').map(Number) : undefined, file: m[3] ? path.join(root, m[3]) : undefined };
};

function playGame(g, specA, specB, scale) {
  const aSide = g % 2 === 0 ? 1 : -1;          // even game: A is black (-1)... see below
  const engs = { A: loadEngine(specA.file), B: loadEngine(specB.file) };
  const who = s => (s === aSide ? 'A' : 'B');
  const spec = s => (who(s) === 'A' ? specA : specB);
  let b = engs.A.newBoard(), side = 1, ply = 0;   // engine side 1 moves first (black in the page's naming)
  for (;;) {
    if (ply >= MAX_PLIES) return { g, aSide, a: 0.5, reason: 'ply cap', ply };
    const E = engs[who(side)], sp = spec(side);
    const legal = E.moves(b, side);
    if (!legal.length) return { g, aSide, a: side === aSide ? 0 : 1, reason: 'no moves', ply };
    let mv;
    if (sp.level === 'random') mv = legal[Math.floor(Math.random() * legal.length)];
    else {
      const o = { ...LEVELS[sp.level] };
      if (o.time) o.time = Math.max(20, Math.round(o.time * scale));
      if (sp.w) o.w = sp.w;
      const r = E.search(b, side, o);
      mv = r.move;
    }
    b = E.make(b, mv, side);
    if (E.isConn(b, side)) return { g, aSide, a: side === aSide ? 1 : 0, reason: 'connected', ply: ply + 1 };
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
      w.on('error', e => { console.error(String(e).slice(0, 300)); running--; spawn(); });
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
