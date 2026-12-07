// Strength check for the Tower Climb AI (web/tower.html engine), DOM-free, no deps.
//   node tools/tower-arena.mjs [games=100] [timeScale=1] [A=hard] [B=easy] [file=web/tower.html]
// Levels: easy | normal | hard (same options as the page; hard's think time is scaled by timeScale, 1 = in-game 1000 ms).
// Each matchup alternates seats (A moves first in half the games). Draws happen only at the ply cap (400).
// A vs B with A = B prints the first-player (seat) balance. Games run in parallel worker threads.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (isMainThread) {
  const [games = '100', scale = '1', A = 'hard', B = 'easy', file = 'web/tower.html', fileB = ''] = process.argv.slice(2);
  const N = +games, S = +scale;
  const threads = Math.max(1, Math.min(N, os.cpus().length - 1 || 1));
  const jobs = [];
  for (let t = 0; t < threads; t++) jobs.push({ idx: [] });
  for (let g = 0; g < N; g++) jobs[g % threads].idx.push(g);
  const t0 = Date.now();
  const results = await Promise.all(jobs.map(job => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { file, fileB, A, B, S, idx: job.idx } });
    w.on('message', resolve);
    w.on('error', reject);
  })));
  const rows = results.flat().sort((a, b) => a.g - b.g);
  let aw = 0, bw = 0, dr = 0, plies = 0, stuck = 0, p0w = 0, p0n = 0;
  for (const r of rows) {
    plies += r.plies;
    if (r.reason === 'stuck') stuck++;
    if (r.result === 'draw') { dr++; continue; }
    if (r.result === 'A') aw++;
    else if (r.result === 'B') bw++;
    if (r.result === 'P0' || r.result === 'P1') { p0n++; if (r.result === 'P0') p0w++; }
  }
  const score = (aw + dr / 2) / rows.length;
  const pct = x => (100 * x).toFixed(1) + '%';
  if (A === B) {
    const p0 = p0w / p0n;
    console.log(`${A} vs ${A}: ${rows.length} games (${S}x think time), ${dr} draws (ply cap), average ${(plies / rows.length).toFixed(1)} plies, ${stuck} games ended by no legal move`);
    console.log(`seat balance: first player won ${pct(p0)} of ${p0n} decided games, second player ${pct(1 - p0)}`);
  } else {
    console.log(`${A} vs ${B}: ${rows.length} games (${S}x think time), ${aw} ${A} wins, ${bw} ${B} wins, ${dr} draws (ply cap)`);
    console.log(`score for ${A}: ${pct(score)} (draws count half), average ${(plies / rows.length).toFixed(1)} plies, ${stuck} games ended by no legal move`);
  }
  const target = B === 'easy' ? 0.95 : B === 'normal' ? 0.75 : null;
  if (target !== null && A !== B) console.log(`target ${A} vs ${B} >= ${pct(target)}: ${score >= target ? 'PASS' : 'FAIL'}`);
  console.log(`wall time ${((Date.now() - t0) / 1000).toFixed(1)} s on ${threads} threads`);
} else {
  const { file, fileB, A, B, S, idx } = workerData;
  const load = f => {
    const html = readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
    const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(src + '\nthis.TOWER = TOWER;', ctx);
    return ctx.TOWER;
  };
  const T = load(file), TB = fileB ? load(fileB) : T;   // fileB: side B plays with this engine file (same state format)
  const engOf = name => (name === B && fileB ? TB : T);
  const OPT = {
    easy: { place: 'easy', turn: { kind: 'easy' } },
    normal: { place: 'normal', turn: { kind: 'ab', depth: 3 } },
    hard: { place: 'hard', turn: { kind: 'id', time: Math.round(1000 * S), maxDepth: 12 } },
    hard2: { place: 'hard', turn: { kind: 'id', time: Math.round(1000 * S), maxDepth: 12 } },
  };
  const MAX_PLIES = 400;

  function rngOf(seed) { let r = seed >>> 0; return () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; }; }

  // one game: seat 0 (player 0, moves first) is A when `aFirst`
  function game(g) {
    const aFirst = g % 2 === 0;
    const side = p => (p === 0) === aFirst ? A : B;   // who plays player p
    const rng = rngOf(g * 2654435761 + 12345);
    let s = T.newState();
    while (s.phase === 'place') {
      const who = OPT[side(s.turn)];
      s = T.place(s, T.placeAI(s, { kind: who.place, rng }));
    }
    let plies = 0;
    while (!s.over && plies < MAX_PLIES) {
      const list = T.turns(s);
      if (!list.length) { s = T.settle(s); break; }
      const who = OPT[side(s.turn)];
      const opt = who.turn.kind === 'easy' ? { ...who.turn, rng } : who.turn;
      const r = engOf(side(s.turn)).search(s, opt);
      if (!r.mv) break;
      s = T.settle(T.apply(s, r.mv));
      plies++;
    }
    // result: 'draw' | 'A' | 'B' (different levels) | 'P0' | 'P1' (same level: seat that won)
    let result = 'draw', reason = 'cap';
    if (s.over) {
      reason = s.reason;
      result = A === B ? 'P' + s.winner : side(s.winner) === A ? 'A' : 'B';
    }
    return { g, result, reason, plies, aFirst };
  }
  const out = [];
  for (const g of idx) out.push(game(g));
  parentPort.postMessage(out);
}
