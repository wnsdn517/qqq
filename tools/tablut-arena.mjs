// Tablut AI arena (node, no deps). Plays A against B, alternating sides, in parallel workers.
//   node tools/tablut-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random]
// A/B spec: "<level>" or "<level>@<html file>" (default web/tablut.html). Levels: easy, normal, hard (the page's
// LEVELS budgets) or "random" (uniform legal move). timeScale shrinks the timed searches (1 = in-game times).
// The previous engine is tools/baseline/tablut-old.html. Rules as in the page: 200-move draw, 3-fold repetition draw.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine } from './tablut-load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = { easy: { time: 300, maxDepth: 1, noise: 60 }, normal: { time: 1000, maxDepth: 40 }, hard: { time: 3000, maxDepth: 40 } };
const [games = '100', scale = '0.2', sa = 'hard', sb = 'random'] = process.argv.slice(2);
const parse = s => {   // 'hard', 'hard@file', or 'hard[w=a,b,...]' (weight vector override, for tuning)
  const m = /^(\w+)(?:\[w=([\d.,]+)\])?(?:@(.+))?$/.exec(s);
  if (!m) throw new Error('bad spec ' + s);
  return { level: m[1], w: m[2] ? m[2].split(',').map(Number) : undefined, file: m[3] ? path.join(root, m[3]) : undefined };
};

function playGame(g, specA, specB, scale) {
  const aSide = g % 2 === 0 ? 1 : 2;             // 1 = attackers (move first), 2 = defenders
  const engs = { A: loadEngine(specA.file), B: loadEngine(specB.file) };
  const who = s => (s === aSide ? 'A' : 'B');
  const spec = s => (who(s) === 'A' ? specA : specB);
  const { ATT } = engs.A;
  let b = engs.A.newBoard(), side = ATT, moves = [], keys = [];
  for (;;) {
    const E = engs[who(side)], sp = spec(side);
    const legal = E.legal(b, side);
    if (!legal.length) return { g, aSide, a: side === aSide ? 0 : 1, reason: 'no moves', ply: moves.length };
    let mv;
    if (sp.level === 'random') mv = legal[Math.floor(Math.random() * legal.length)];
    else {
      const o = { ...LEVELS[sp.level] };
      if (o.time) o.time = Math.max(20, Math.round(o.time * scale));
      o.history = keys.slice();
      if (sp.w) o.w = sp.w;
      const r = E.search(b, side, o);
      mv = r.move && legal.some(m => m[0] === r.move[0] && m[1] === r.move[1]) ? r.move : legal[0];
    }
    const t = mv[1];
    E.applyMove(b, mv, side);
    moves.push(mv);
    const w = E.winnerAfter(b, side, t);
    if (w) return { g, aSide, a: w === aSide ? 1 : 0, reason: w === ATT ? 'king-captured' : 'king-escaped', ply: moves.length };
    side = 3 - side;
    const k = E.key(b, side); keys.push(k);
    if (keys.filter(x => x === k).length >= 3) return { g, aSide, a: 0.5, reason: 'repetition', ply: moves.length };
    if (moves.length >= 200) return { g, aSide, a: 0.5, reason: 'move limit', ply: moves.length };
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
