// New engine's 'hard' vs an older janggi.html's 'hard' at equal thinking time (alternating sides and setups).
//   node tools/janggi-vs-old.mjs <old.html> [games=30] [timeScale=0.3] [level=hard]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { loadEngine } from './janggi-load.mjs';

const [oldFile, games = '30', scale = '0.3', level = 'hard'] = process.argv.slice(2);

function playGame(N, O, g, scale, level) {
  const nSide = g % 2 === 0 ? 1 : -1;   // new engine is 초 on even games
  const time = Math.max(20, Math.round(N.LEVELS[level].time * scale));
  let b = N.newBoard([0, 1, 2, 3][g % 4], [0, 1, 2, 3][(g >> 1) % 4]), side = 1, ply = 0, passes = 0;
  const keys = [N.key(b, side)];
  for (;;) {
    const oc = N.outcome(b, side, { ply, passes, bik: 'draw' });
    if (oc.over) return { g, nSide, reason: oc.reason, ply, a: oc.winner === 0 ? 0.5 : oc.winner === nSide ? 1 : 0 };
    const E = side === nSide ? N : O;
    const lv = { ...E.LEVELS[level], time, bik: 'draw', rep: keys };
    if (side !== nSide) lv.maxDepth = 9;   // the old file's own hard cap
    const r = E.search(b, side, lv);
    if (r.pass || r.move === N.PASS) passes++; else { passes = 0; b = N.apply(b, r.move); }
    side = -side; ply++; keys.push(N.key(b, side));
  }
}

if (isMainThread) {
  const n = +games, k = Math.min(n, Math.max(1, os.cpus().length - 2));
  const results = []; let next = 0, running = 0; const t0 = Date.now();
  await new Promise(done => {
    const spawn = () => {
      if (next >= n) { if (!running) done(); return; }
      const g = next++; running++;
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, level, oldFile } });
      w.on('message', r => { results.push(r); console.log(`game ${r.g + 1}: new as ${r.nSide === 1 ? '초' : '한'} -> ${r.a === 1 ? 'win' : r.a === 0 ? 'loss' : 'draw'} (${r.reason}, ${r.ply} plies)`); });
      w.on('exit', () => { running--; spawn(); });
      w.on('error', e => { console.error(e); running--; spawn(); });
    };
    for (let i = 0; i < k; i++) spawn();
  });
  const pts = results.reduce((s, r) => s + r.a, 0);
  const wins = results.filter(r => r.a === 1).length, draws = results.filter(r => r.a === 0.5).length;
  console.log(`new ${level} vs old ${level}: ${wins} wins, ${draws} draws, ${results.length - wins - draws} losses of ${results.length} = ${(pts / results.length * 100).toFixed(0)}% (timeScale ${scale}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  if (pts / results.length < 0.8) process.exitCode = 1;
} else {
  parentPort.postMessage(playGame(loadEngine(), loadEngine(workerData.oldFile), workerData.g, workerData.scale, workerData.level));
}
