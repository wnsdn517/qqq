// Strength check for the quoridor AI: the new MCTS 'hard' (web/quoridor.html) against the
// previous 'hard' (tools/quoridor-prev-ai.mjs, a frozen copy of the alpha-beta AI), alternating sides.
//   node tools/quoridor-arena.mjs [games=20] [timeScale=1] [newLevel=hard] [file]
// timeScale multiplies both sides' thinking time (1 = the in-game times). Games run in parallel worker threads.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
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

// BASE=titanium: the opponent is titanium-engine (github.com/titaniummachine1/titanium-engine,
// GPL, not shipped) over its stdio protocol, one process per game, one thread, no pondering.
// TITANIUM=path to the binary (default ../ext/titanium-bin/titanium-v19.exe, the v19 release), TITANIUM_ARGS its arguments.
// Its notation: files a-i, ranks 1-9 from the first mover's side; walls 'e3h'/'e3v' (anchor
// = our r+1). Our seat 0 (row 0) moves first = its rank 1.
const COLS = 'abcdefghi';
const toTi = m => m.type === 'step' ? COLS[m.pos.c] + (m.pos.r + 1) : COLS[m.c] + (m.r + 1) + m.o.toLowerCase();
const fromTi = t => t.length === 2 ? { type: 'step', pos: { r: +t[1] - 1, c: COLS.indexOf(t[0]) } }
  : { type: 'wall', r: +t[1] - 1, c: COLS.indexOf(t[0]), o: t[2].toUpperCase() };
function titanium() {
  const exe = process.env.TITANIUM || new URL('../../ext/titanium-bin/titanium-v19.exe', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  // v19: `session --engine titanium-v17` is the path that keeps to `go SEC` (its `uci` ignores the time)
  const args = (process.env.TITANIUM_ARGS || 'session --engine titanium-v17 --threads 1').split(' ');
  const p = spawn(exe, args, { env: { ...process.env, TITANIUM_PONDERING: '0' }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '', waiter = null;
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (waiter && line.startsWith('bestmove')) { const w = waiter; waiter = null; w(line.split(/\s+/)[1]); }
    }
  });
  return {
    choose: (moves, ms) => new Promise(res => { waiter = res; p.stdin.write(`position ${moves.map(toTi).join(' ')}\ngo ${(ms / 1000).toFixed(3)}\n`); }),
    quit: () => { try { p.stdin.write('quit\n'); } catch {} setTimeout(() => p.kill(), 500); },
  };
}

// BASE=sugi: the opponent is Kanta Sugiyama's AlphaZero-style AI (github.com/sugiyama2718/Quoridor,
// uci_engine.py, not shipped) in its own Python env; SUGI=repo dir (default ../ext/sugiyama),
// SUGI_NODES=search nodes per move (default 1000), SUGI_PY=its python (default .venv/Scripts/python.exe). Same notation as titanium. The engine does not
// play its own bestmove, so every ply (its own included) goes in through `makemove`.
function sugi() {
  const dir = process.env.SUGI || new URL('../../ext/sugiyama/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const p = spawn(process.env.SUGI_PY || dir + '.venv/Scripts/python.exe', ['-u', 'uci_engine.py'], { cwd: dir, env: { ...process.env, TF_CPP_MIN_LOG_LEVEL: '3' }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '', waiter = null, sent = 0;
  const wait = prefix => new Promise(res => { waiter = [prefix, res]; });
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (waiter && line.startsWith(waiter[0])) { const w = waiter[1]; waiter = null; w(line.split(/\s+/)[1]); }
    }
  });
  const ready = (async () => {
    const r = wait('info ready');
    p.stdin.write(`uci\nsetoption name search_nodes value ${process.env.SUGI_NODES || 1000}\nnewgame\n`);
    await r;
  })();
  return {
    choose: async moves => {
      await ready;
      const news = moves.slice(sent).map(toTi); sent = moves.length;
      const r = wait('bestmove');
      p.stdin.write((news.length ? `makemove ${news.join(' ')}\n` : '') + 'go\n');
      return r;
    },
    quit: () => { try { p.stdin.write('quit\n'); } catch {} setTimeout(() => p.kill(), 2000); },
  };
}

async function playGame(g, scale, newLevel, file, newOpts) {
  const E = loadQuoridor(file);
  // NN=weights.json: the new side evaluates with that learned net (JS search); NNK scales its output
  if (process.env.NN) newOpts = { ...newOpts, nn: { ...JSON.parse(readFileSync(process.env.NN, 'utf8')), k: +(process.env.NNK || 40), add: process.env.NNADD === '1', late: +(process.env.NNLATE || 0) } };
  if (process.env.CNN) newOpts = { ...newOpts, cnn: JSON.parse(readFileSync(process.env.CNN, 'utf8')) };   // convolutional net (with MCTS)
  if (process.env.JAIL) newOpts = { ...newOpts, jail: JSON.parse(process.env.JAIL) };
  if (process.env.MCTS) newOpts = { ...newOpts, mcts: JSON.parse(process.env.MCTS) };
  if (process.env.BOOK) newOpts = { ...newOpts, book: JSON.parse(readFileSync(process.env.BOOK, 'utf8')) };   // opening book (qlearn book.py)
  if (process.env.WEBTRAP === '1') newOpts = { ...newOpts, trap: { d: 11, n: 30000 } };   // the wall trap search checks the move, as on the page (hard)
  if (process.env.POL) newOpts = { ...newOpts, pol: JSON.parse(process.env.POL) };
  // WASM=1: the new side runs the WebAssembly search, as the page does (options it lacks fall back to JS)
  const wasmMod = process.env.WASM === '1' ? new WebAssembly.Module(Buffer.from(readFileSync(new URL('../web/quoridor-ai.wasm.js', import.meta.url), 'utf8').match(/QUORIDOR_AI_WASM='([^']*)'/)[1], 'base64')) : null;
  if (wasmMod) E.AI.useWasm(wasmMod);
  const ti = process.env.BASE === 'titanium' ? titanium() : process.env.BASE === 'sugi' ? sugi() : null, played = [];
  // NEWENG=titanium|sugi: the new side is that external engine too (engine-vs-engine matches)
  const ne = process.env.NEWENG === 'titanium' ? titanium() : process.env.NEWENG === 'sugi' ? sugi() : null;
  // BASE=cur: the opponent is the current AI (same file, a separate instance, NEW_OPTS + BASEOPTS)
  // at the new side's time, instead of the frozen previous hard
  const cur = process.env.BASE === 'cur';
  const oldScope = {}; if (ti) oldScope.positionKey = E.AI.positionKey; else if (cur) { const C = loadQuoridor(file).AI; const bw = process.env.BASEWASM; if (bw && bw !== '0' && bw !== '1') C.useWasm(new WebAssembly.Module(Buffer.from(readFileSync(bw, 'utf8').match(/QUORIDOR_AI_WASM='([^']*)'/)[1], 'base64'))); else if (wasmMod && bw !== '0') C.useWasm(wasmMod); oldScope.aiChooseMove = C.aiChooseMove; oldScope.positionKey = E.AI.positionKey; } else oldAiModule(oldScope);
  const oldLv = cur ? { ...NEW[newLevel], opts: { ...NEW_OPTS, ...JSON.parse(process.env.BASEOPTS || '{}') } } : OLD.hard, newLv = NEW[newLevel];
  let outNew = -1, outOld = -1;   // ply at which each side played its last wall
  // SECOND=f: the new AI moves second in a share f of the games (spread evenly, golden-ratio order); default alternate
  const SECONDF = process.env.SECOND === undefined ? null : +process.env.SECOND;
  const newSeat = SECONDF === null ? (g % 2 === 0 ? 0 : 1) : (((g + 1) * 0.6180339887) % 1 < SECONDF ? 1 : 0);
  let s = E.newState(), plies = 0, illegalSeat = null;
  const oldHist = [], newHist = [], tNew = [], tOld = [];
  // the page passes the AI's pawn trail (cells it stepped off, last 3: see pawnTrail); TRAIL=0 leaves it out
  const newTrail = [], noteTrail = (seat, m) => { if (seat === newSeat && m.type === 'step') newTrail.push(s.pawns[seat].r * 9 + s.pawns[seat].c); };
  // OPEN: random pawn plies first (both seats of a pair get the same line); OSEED (the loop passes its generation) varies
  // the lines between runs, which otherwise replay the same OPEN lines every time; steps back toward the own home row
  // are left out (they only waste a tempo). With SECOND the seats of a pair need not differ: both games of a pair
  // could then be the same line from the same seat, which two deterministic engines replay move for move (the
  // gen46 Sigma league had one game 3 times), so there every game gets its own line
  const OPEN = +(process.env.OPEN || 0); let seed = (Math.imul(SECONDF === null ? g >> 1 : g, 2654435761) + 12345 + Math.imul(+process.env.OSEED || 0, 40503)) >>> 0;
  const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) % n; };
  // PREFIX="e2 e8 e3 e7;e2 d9": fixed opening lines (both seats of a pair get the same one), played before the OPEN
  // random plies; game pair k takes line k mod the number of lines
  const PRE = (process.env.PREFIX || '').split(';').map(x => x.trim().split(/\s+/).filter(Boolean)).filter(a => a.length);
  const pre = PRE.length ? PRE[(g >> 1) % PRE.length] : [];
  while (E.winner(s) === null && plies < 400) {
    const seat = s.turn, isNew = seat === newSeat;
    if (plies < pre.length) {
      const mv0 = E.legalMoves(s).find(m => sameMove(m, fromTi(pre[plies])));
      if (!mv0) { illegalSeat = seat; break; }
      noteTrail(seat, mv0); E.applyMove(s, mv0); played.push(mv0); plies++;
      oldHist.push(oldScope.positionKey(s)); newHist.push(E.AI.positionKey(s)); continue;
    }
    if (plies < pre.length + OPEN) {
      const back = m => seat === 0 ? m.pos.r < s.pawns[0].r : m.pos.r > s.pawns[1].r;
      const st0 = E.legalMoves(s).filter(m => m.type === 'step'), fw = st0.filter(m => !back(m)), lm = fw.length ? fw : st0;
      const mv0 = lm[rnd(lm.length)]; noteTrail(seat, mv0); E.applyMove(s, mv0); played.push(mv0); plies++;
      oldHist.push(oldScope.positionKey(s)); newHist.push(E.AI.positionKey(s)); continue;
    }
    const t0 = Date.now();
    const mv = isNew && ne ? await ne.choose(played, Math.max(20, newLv.time * scale)).then(t => t && t.length >= 2 && t !== '(none)' ? fromTi(t) : null)
      : isNew
      ? E.AI.aiChooseMove(E.cloneState(s), Math.max(20, newLv.time * scale * (+process.env.NEWSCALE || 1)), newLv.depth, newHist.slice(), { ...NEW_OPTS, ...(process.env.TRAIL === '0' ? {} : { trail: newTrail.slice(-3) }), ...newOpts })
      : ti ? await ti.choose(played, Math.max(20, oldLv.time * scale)).then(t => t && t.length >= 2 && t !== '(none)' ? fromTi(t) : null)
      : oldScope.aiChooseMove(E.cloneState(s), Math.max(20, oldLv.time * scale), oldLv.depth, oldHist.slice(), oldLv.opts);
    (isNew ? tNew : tOld).push(Date.now() - t0);
    if (!mv || !E.legalMoves(s).some(m => sameMove(m, mv))) { illegalSeat = seat; break; }
    noteTrail(seat, mv); E.applyMove(s, mv); played.push(mv); plies++;
    if (mv.type === 'wall' && s.wallsLeft[seat] === 0) { if (isNew) outNew = plies; else outOld = plies; }
    oldHist.push(oldScope.positionKey(s)); newHist.push(E.AI.positionKey(s));
  }
  if (ti) ti.quit();
  if (ne) ne.quit();
  const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0;
  const w = illegalSeat !== null ? 1 - illegalSeat : E.winner(s);
  const a = w === null ? 0.5 : w === newSeat ? 1 : 0;   // 1 new AI wins, 0.5 draw (ply cap), 0 loss
  return { g, newSeat, a, plies, illegalSeat, avgNewMs: avg(tNew), avgOldMs: avg(tOld), walls: [0, 1].map(p => 10 - s.wallsLeft[p]), outNew, outOld, moves: played.map(toTi).join(' ') };
}

if (isMainThread) {
  const [games = '20', scale = '1', newLevel = 'hard', file, optsJson = '{}'] = process.argv.slice(2);
  const newOpts = JSON.parse(optsJson);
  const n = +games, k = Math.min(n, +(process.env.PAR || 0) || Math.max(1, os.cpus().length - 1));
  const results = []; let next = 0, running = 0;
  const t0 = Date.now();
  await new Promise(done => {
    const spawn = () => {
      if (next >= n) { if (!running) done(); return; }
      const g = next++; running++;
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, newLevel, file, newOpts } });
      w.on('message', r => {
        results.push(r);
        // RECORD=file: append one line per game: <new seat> <result for new: 1/0/0.5> <moves...>
        if (process.env.RECORD) appendFileSync(process.env.RECORD, `${r.newSeat} ${r.a} ${r.moves}
`);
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
  // wall exhaustion: games where the new AI ran out of walls first (while the other still had some)
  const first = results.filter(r => r.outNew >= 0 && (r.outOld < 0 || r.outNew < r.outOld));
  console.log(`new ran out of walls first: ${first.length} games, scored ${first.length ? (100 * first.reduce((s, r) => s + r.a, 0) / first.length).toFixed(0) : '-'}% in them`);
  console.log(`avg plies ${sum('plies').toFixed(1)}, illegal moves ${results.filter(r => r.illegalSeat !== null).length}, time ${((Date.now() - t0) / 60000).toFixed(1)} min`);
} else {
  const { g, scale, newLevel, file, newOpts } = workerData;
  parentPort.postMessage(await playGame(g, scale, newLevel, file, newOpts));
}
