// Head-to-head matches, colors alternating, varied random openings.
//   node arena.js <a> <b> <games> [msPerMove=500] [threads=8]
// <a>/<b> are .onnx paths or "ab" for the web alpha-beta AI.
// Prints A's score; exits after all games.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const C = require('./common.js');

function opening(R, seed, plies){
  const rng = C.makeRng(seed), s = R.newState(), moves = [];
  for(let i = 0; i < plies; i++){
    let mv;
    if(rng.rnd() < 0.3 && s.wallsLeft[s.turn] > 0){ const ws = R.legalWallMoves(s, s.turn); const w = ws[Math.floor(rng.rnd() * ws.length)]; mv = {type: 'wall', ...w}; }
    else { const ps = R.legalPawnMoves(s, s.turn); mv = {type: 'step', pos: ps[Math.floor(rng.rnd() * ps.length)]}; }
    moves.push(mv); R.applyMove(s, mv);
  }
  return moves;
}

async function player(R, spec, ms){
  if(spec === 'ab') return {choose: async (s, hist) => R.E.aiChooseMove(s, ms, 30, hist.slice())};
  const ort = require('onnxruntime-node');
  const S = C.createSearch(R, await C.onnxEval(ort, spec, 1));
  return {choose: async s => (await S.search(s, {sims: 1e9, timeMs: ms, batch: 8})).mv};
}

if(isMainThread){
  const [a, b, games = '20', ms = '500', threads = '8'] = process.argv.slice(2);
  const N = +games, T = Math.min(+threads, N);
  let done = 0, scoreA = 0, alive = T; const lines = [];
  for(let k = 0; k < T; k++){
    const ids = []; for(let g = k; g < N; g += T) ids.push(g);
    const w = new Worker(__filename, {workerData: {a, b, ids, ms: +ms}});
    w.on('message', m => {
      done++; scoreA += m.scoreA;
      lines.push(m);
      console.log(`g${m.g} A=${m.aSeat === 0 ? 'p0' : 'p1'} winner ${m.winner} plies ${m.plies}  [${done}/${N}] A ${scoreA}/${done}`);
    });
    w.on('error', e => { console.error(e); process.exitCode = 1; });
    w.on('exit', () => { if(--alive === 0) console.log(`RESULT A ${scoreA}/${N} = ${(100 * scoreA / N).toFixed(1)}%`); });
  }
} else {
  (async () => {
    const R = C.loadEngine();
    const A = await player(R, workerData.a, workerData.ms), B = await player(R, workerData.b, workerData.ms);
    for(const g of workerData.ids){
      const aSeat = g % 2, s = R.newState(), hist = [];
      for(const mv of opening(R, 7000 + (g >> 1), 4)){ hist.push(R.E.positionKey(s)); R.applyMove(s, mv); }
      let n = 0;
      while(R.winner(s) === null && n < 200){
        const mv = await (s.turn === aSeat ? A : B).choose(s, hist);
        if(!mv) break;
        hist.push(R.E.positionKey(s)); R.applyMove(s, mv); n++;
      }
      const w = R.winner(s);
      parentPort.postMessage({g, aSeat, winner: w, plies: n, scoreA: w === null ? 0.5 : w === aSeat ? 1 : 0});
    }
  })();
}
