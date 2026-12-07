// Sword Cards AI arena (node, no deps). Plays A against B, alternating seats, in parallel workers.
//   node tools/swordcards-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=easy]
// A/B spec: "<level>" or "<level>@<html file>" (default web/swordcards.html). Levels: easy, normal, hard
// (the same budgets as the page's LEVELS; timeScale shrinks the timed search only).
// Game g uses card set seed 1000 + g (reproducible); the first mover follows the spare card's stamp.
// Prints A's score and the first mover's win rate (first mover = the side the deal makes move first).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine } from './swordcards-load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = { easy: { noise: 120 }, normal: { depth: 3 }, hard: { time: 1000, maxDepth: 30 } };
const MAX_PLIES = 300;
const [games = '100', scale = '0.2', sa = 'hard', sb = 'easy'] = process.argv.slice(2);

const parse = s => { const [level, file] = s.split('@'); return { level, file: file ? path.join(root, file) : undefined }; };

function playGame(g, specA, specB, scale) {
  const aSide = g % 2 === 0 ? 1 : -1;                  // even game: A plays side 1 (blue)
  const E = loadEngine(specA.file), F = loadEngine(specB.file);
  let st = E.deal(1000 + g), how = '';
  const firstMover = st.t;
  for (let ply = 0; ; ply++) {
    if (st.w) return { g, a: st.w === aSide ? 1 : 0, firstWon: st.w === firstMover, reason: how, ply };
    if (ply >= MAX_PLIES) return { g, a: 0.5, firstWon: null, reason: 'ply cap', ply };
    const isA = st.t === aSide, EN = isA ? E : F, spec = isA ? specA : specB;
    const o = { ...LEVELS[spec.level] };
    if (o.time) o.time = Math.max(20, Math.round(o.time * scale));
    const r = EN.search(st, o);
    if (r.move == null) return { g, a: st.t === aSide ? 0 : 1, firstWon: null, reason: 'no move', ply };
    const [, f, t] = EN.dec(r.move);
    if (f >= 0 && Math.abs(st.b[t]) === 2) how = 'capture';
    else if (f >= 0 && Math.abs(st.b[f]) === 2 && t === EN.enemyTemple(st.t)) how = 'temple';
    st = EN.apply(st, r.move);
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
  const pts = results.reduce((s, r) => s + r.a, 0);
  const wins = results.filter(r => r.a === 1).length, draws = results.filter(r => r.a === 0.5).length;
  const decided = results.filter(r => r.firstWon !== null);
  const firstWins = decided.filter(r => r.firstWon).length;
  const cap = results.filter(r => r.reason === 'ply cap').length;
  const byWhy = {}; for (const r of results) byWhy[r.reason] = (byWhy[r.reason] || 0) + 1;
  console.log('end reasons: ' + JSON.stringify(byWhy));
  console.log(`${sa} vs ${sb}: ${wins} wins, ${draws} draws, ${results.length - wins - draws} losses of ${results.length} = ${(pts / results.length * 100).toFixed(1)}% (timeScale ${scale}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  console.log(`first mover won ${firstWins} of ${decided.length} decided games = ${(firstWins / Math.max(1, decided.length) * 100).toFixed(1)}%; ply cap hits ${cap}`);
  if (process.env.VERBOSE) for (const r of results.sort((x, y) => x.g - y.g)) console.log(JSON.stringify(r));
} else {
  parentPort.postMessage(playGame(workerData.g, parse(workerData.sa), parse(workerData.sb), workerData.scale));
}
