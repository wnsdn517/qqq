// AI strength check: plays 'hard' against 'easy' (alternating sides) in parallel worker threads.
//   node tools/janggi-arena.mjs [games=20] [timeScale=0.2] [A=hard] [B=easy] [html]
// timeScale shrinks every level's thinking time so the run finishes quickly (1 = the real in-game times).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { loadEngine } from './janggi-load.mjs';

const [games = '20', scale = '0.2', la = 'hard', lb = 'easy', file] = process.argv.slice(2);

function playGame(E, g, chA, chB, scale, levelA, levelB) {
  // game g: even -> A is 초 (moves first), odd -> A is 한
  const aSide = g % 2 === 0 ? 1 : -1;
  const lv = side => { const o = { ...E.LEVELS[side === aSide ? levelA : levelB] }; o.time = Math.max(20, Math.round(o.time * scale)); return o; };
  let b = E.newBoard(chA[g % chA.length], chB[(g >> 1) % chB.length]), side = 1, ply = 0, passes = 0;
  const keys = [E.key(b, side)];
  for (;;) {
    const oc = E.outcome(b, side, { ply, passes, bik: 'draw' });
    if (oc.over) return { g, aSide, winner: oc.winner, reason: oc.reason, ply, a: oc.winner === 0 ? 0.5 : oc.winner === aSide ? 1 : 0 };
    const r = E.search(b, side, { ...lv(side), bik: 'draw', rep: keys });
    if (r.pass || r.move === E.PASS) passes++; else { passes = 0; b = E.apply(b, r.move); }
    side = -side; ply++; keys.push(E.key(b, side));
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
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, la, lb, file } });
      w.on('message', r => { results.push(r); console.log(`game ${r.g + 1}: ${la} as ${r.aSide === 1 ? '초' : '한'} -> ${r.a === 1 ? 'win' : r.a === 0 ? 'loss' : 'draw'} (${r.reason}, ${r.ply} plies)`); });
      w.on('exit', () => { running--; spawn(); });
      w.on('error', e => { console.error(e); running--; spawn(); });
    };
    for (let i = 0; i < k; i++) spawn();
  });
  const pts = results.reduce((s, r) => s + r.a, 0);
  const wins = results.filter(r => r.a === 1).length, draws = results.filter(r => r.a === 0.5).length;
  console.log(`${la} vs ${la === lb ? 'itself' : lb}: ${wins} wins, ${draws} draws, ${results.length - wins - draws} losses of ${results.length} = ${(pts / results.length * 100).toFixed(0)}% (timeScale ${scale}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  if (pts / results.length < 0.8) process.exitCode = 1;
} else {
  const E = loadEngine(workerData.file);
  parentPort.postMessage(playGame(E, workerData.g, [0, 1, 2, 3], [0, 1, 2, 3], workerData.scale, workerData.la, workerData.lb));
}
