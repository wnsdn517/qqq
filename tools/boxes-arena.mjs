// Dots and Boxes AI arena (node, no deps). Plays A against B, alternating first player, in parallel workers.
//   node tools/boxes-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random]
// A/B spec: "<level>" or "<level>@<html file>" (default web/boxes.html). Levels: easy, normal, hard (the page's
// LEVELS budgets) or "random" (uniform undrawn line). A box taken gives another move. Win = more boxes.
// The previous engine is tools/baseline/boxes-old.html.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine } from './boxes-load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = { easy: { kind: 'easy', time: 150 }, normal: { kind: 'normal', time: 1000 }, hard: { kind: 'hard', time: 3400, wl: 1 } };
const [games = '100', scale = '0.2', sa = 'hard', sb = 'random'] = process.argv.slice(2);
const parse = s => { const [level, file] = s.split('@'); return { level, file: file ? path.join(root, file) : undefined }; };

function playGame(g, specA, specB, scale) {
  const aSide = g % 2 === 0 ? 1 : -1;
  const engs = { A: loadEngine(specA.file), B: loadEngine(specB.file) };
  const who = s => (s === aSide ? 'A' : 'B');
  const spec = s => (who(s) === 'A' ? specA : specB);
  let b = engs.A.newBoard(), p = 1, moves = 0;
  for (;;) {
    const E = engs[who(p)], sp = spec(p);
    const left = E.undrawn(b);
    if (!left.length) break;
    let l;
    if (sp.level === 'random') l = left[Math.floor(Math.random() * left.length)];
    else {
      const o = { ...LEVELS[sp.level] };
      if (o.time) o.time = Math.max(20, Math.round(o.time * scale));
      const r = E.search(b, p, o);
      l = r.move;
      if (typeof l !== 'number' || l < 0 || b[l]) l = left[0];
    }
    const got = E.make(b, l, p);
    moves++;
    if (!got.length) p = -p;
  }
  const scoreA = engs.A.score(b, aSide), n = engs.A.undrawn(b).length;
  return { g, aSide, a: scoreA > 0 ? 1 : scoreA < 0 ? 0 : 0.5, reason: `boxes ${scoreA >= 0 ? '+' : ''}${scoreA}`, ply: moves };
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
