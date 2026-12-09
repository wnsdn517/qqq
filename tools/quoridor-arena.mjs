// Strength check for the quoridor AI: the new MCTS 'hard' (web/quoridor.html) against the
// previous 'hard' (tools/quoridor-prev-ai.mjs, a frozen copy of the alpha-beta AI), alternating sides.
//   node tools/quoridor-arena.mjs [games=20] [timeScale=1] [newLevel=hard] [file]
// timeScale multiplies both sides' thinking time (1 = the in-game times). Games run in parallel worker threads.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import os from 'node:os';
import { loadQuoridor } from './quoridor-load.mjs';
import { aiModule as oldAiModule } from './quoridor-prev-ai.mjs';

const NEW = { easy: { time: 250, depth: 2 }, normal: { time: 600, depth: 6 }, hard: { time: 3500, depth: 30 } };
const WALLS_IN_HAND = [0, 25, 48, 68, 85, 99, 110, 118, 124, 128, 130];
// the page's current search options (SEARCH + the level's); optsJson overrides
const NEW_OPTS = { wallTable: [0, 28, 54, 78, 100, 119, 136, 151, 164, 175, 184], lmr: true, traps: true, even: true, keepTT: true };
// the previous hard, as the page ran it (without the ponder on the player's time, which the arena cannot reproduce)
const OLD = { hard: { time: 3500, depth: 30, opts: { even: true, keepTT: true, wallTable: WALLS_IN_HAND } } };

const sameMove = (a, b) => a.type === b.type && (a.type === 'step'
  ? a.pos.r === b.pos.r && a.pos.c === b.pos.c : a.r === b.r && a.c === b.c && a.o === b.o);

function playGame(g, scale, newLevel, file, newOpts) {
  const E = loadQuoridor(file);
  const oldScope = {}; oldAiModule(oldScope);
  const oldLv = OLD.hard, newLv = NEW[newLevel];
  const newSeat = g % 2 === 0 ? 0 : 1;            // even games: the new AI moves first
  let s = E.newState(), plies = 0, illegalSeat = null;
  const oldHist = [], newHist = [], tNew = [], tOld = [];
  const OPEN = +(process.env.OPEN || 0); let seed = (g >> 1) * 2654435761 + 12345;
  const rnd = n => { seed = (seed * 1103515245 + 12345) >>> 0; return seed % n; };
  while (E.winner(s) === null && plies < 400) {
    const seat = s.turn, isNew = seat === newSeat;
    if (plies < OPEN) {
      const lm = E.legalMoves(s).filter(m => m.type === 'step');
      const mv0 = lm[rnd(lm.length)]; E.applyMove(s, mv0); plies++;
      oldHist.push(oldScope.positionKey(s)); newHist.push(E.AI.positionKey(s)); continue;
    }
    const t0 = Date.now();
    const mv = isNew
      ? E.AI.aiChooseMove(E.cloneState(s), Math.max(20, newLv.time * scale), newLv.depth, newHist.slice(), { ...NEW_OPTS, ...newOpts })
      : oldScope.aiChooseMove(E.cloneState(s), Math.max(20, oldLv.time * scale), oldLv.depth, oldHist.slice(), oldLv.opts);
    (isNew ? tNew : tOld).push(Date.now() - t0);
    if (!mv || !E.legalMoves(s).some(m => sameMove(m, mv))) { illegalSeat = seat; break; }
    E.applyMove(s, mv); plies++;
    oldHist.push(oldScope.positionKey(s)); newHist.push(E.AI.positionKey(s));
  }
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
  const w = illegalSeat !== null ? 1 - illegalSeat : E.winner(s);
  const a = w === null ? 0.5 : w === newSeat ? 1 : 0;   // 1 new AI wins, 0.5 draw (ply cap), 0 loss
  return { g, newSeat, a, plies, illegalSeat, avgNewMs: avg(tNew), avgOldMs: avg(tOld), walls: [0, 1].map(p => 10 - s.wallsLeft[p]) };
}

if (isMainThread) {
  const [games = '20', scale = '1', newLevel = 'hard', file, optsJson = '{}'] = process.argv.slice(2);
  const newOpts = JSON.parse(optsJson);
  const n = +games, k = Math.min(n, Math.max(1, os.cpus().length - 1));
  const results = []; let next = 0, running = 0;
  const t0 = Date.now();
  await new Promise(done => {
    const spawn = () => {
      if (next >= n) { if (!running) done(); return; }
      const g = next++; running++;
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, newLevel, file, newOpts } });
      w.on('message', r => {
        results.push(r);
        const who = r.newSeat === 0 ? 'first' : 'second';
        console.log(`game ${r.g + 1} (new AI ${who}): ${r.a === 1 ? 'new wins' : r.a === 0 ? 'old wins' : 'draw'} | ${r.plies} plies | walls ${r.walls.join('/')} | ms/move new ${r.avgNewMs} old ${r.avgOldMs}${r.illegalSeat !== null ? ' | ILLEGAL MOVE by seat ' + r.illegalSeat : ''}`);
      });
      w.on('error', e => { console.error('worker error', e); });
      w.on('exit', () => { running--; spawn(); });
    };
    for (let i = 0; i < k; i++) spawn();
  });
  const wins = results.filter(r => r.a === 1).length, losses = results.filter(r => r.a === 0).length, draws = results.filter(r => r.a === 0.5).length;
  const pts = results.reduce((s, r) => s + r.a, 0);
  const sum = key => results.reduce((s, r) => s + r[key], 0) / Math.max(1, results.length);
  console.log(`\nnew ${newLevel} vs previous hard: ${results.length} games, ${wins}W ${losses}L ${draws}D, score ${(100 * pts / results.length).toFixed(0)}%`);
  console.log(`as first mover: ${results.filter(r => r.newSeat === 0 && r.a === 1).length}W of ${results.filter(r => r.newSeat === 0).length}; as second: ${results.filter(r => r.newSeat === 1 && r.a === 1).length}W of ${results.filter(r => r.newSeat === 1).length}`);
  console.log(`avg plies ${sum('plies').toFixed(1)}, illegal moves ${results.filter(r => r.illegalSeat !== null).length}, time ${((Date.now() - t0) / 60000).toFixed(1)} min`);
} else {
  const { g, scale, newLevel, file, newOpts } = workerData;
  parentPort.postMessage(playGame(g, scale, newLevel, file, newOpts));
}
