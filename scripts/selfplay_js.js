// Self-play data from the web engine (web/quoridor.html), in the same JSONL
// record format the Rust `qqq selfplay` writes, so python/train.py and the
// Kaggle notebook can train on it unchanged:
//   {"state": {pawns, h_wall, v_wall, turn, walls_left}, "policy": [209], "value": v}
// policy = one-hot on the move the search chose; value = from the mover's
// view, a blend of the final result and the search's own evaluation (less
// noisy than the bare result on small datasets). Every record is also
// written mirrored left-right, which is an exact symmetry of the game.
//
// Usage: node scripts/selfplay_js.js <games> <out.jsonl> [msPerMove=120] [threads=6] [seed=1]
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const HTML = path.resolve(__dirname, '..', 'web', 'quoridor.html');

function loadEngine(){
  const html = fs.readFileSync(HTML, 'utf8');
  const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if(i < 0 || j < 0) throw new Error('missing ' + a); return html.slice(i, j); };
  const rules = cut('  // ---------- rules engine', '  // ---------- AI:');
  const ai = cut('  function aiModule', '  const AI = {}; aiModule(AI);');
  return new Function(`const BOARD=9,WALL=8;const DIRS=[[0,1],[0,-1],[1,0],[-1,0]];
${rules}
${ai}
const E={}; aiModule(E);
return {E, newState, cloneState, winner, legalPawnMoves, legalWallMoves, applyMove};`)();
}

const ACTION_SPACE = 81 + 64 * 2;
function actionIndex(mv){
  if(mv.type === 'step') return mv.pos.r * 9 + mv.pos.c;
  return 81 + (mv.o === 'V' ? 64 : 0) + mv.r * 8 + mv.c;
}
function mirrorMove(mv){
  if(mv.type === 'step') return {type:'step', pos:{r:mv.pos.r, c:8 - mv.pos.c}};
  return {type:'wall', r:mv.r, c:7 - mv.c, o:mv.o};
}
function stateJson(s, mirror){
  const flipRow = row => mirror ? row.slice().reverse() : row.slice();
  const pawn = p => ({r:p.r, c: mirror ? 8 - p.c : p.c});
  return {
    pawns: [pawn(s.pawns[0]), pawn(s.pawns[1])],
    h_wall: s.hWall.map(flipRow),
    v_wall: s.vWall.map(flipRow),
    turn: s.turn,
    walls_left: s.wallsLeft.slice(),
  };
}

function playGame(G, seed, ms){
  let x = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  const s = G.newState(), hist = [], recs = [];
  // Varied openings: 2-8 random plies (mostly pawn steps, some walls).
  const openPlies = 2 + Math.floor(rnd() * 7);
  for(let i = 0; i < openPlies && G.winner(s) === null; i++){
    let mv;
    if(rnd() < 0.3 && s.wallsLeft[s.turn] > 0){ const ws = G.legalWallMoves(s, s.turn); const w = ws[Math.floor(rnd() * ws.length)]; mv = {type:'wall', ...w}; }
    else { const ps = G.legalPawnMoves(s, s.turn); mv = {type:'step', pos: ps[Math.floor(rnd() * ps.length)]}; }
    hist.push(G.E.positionKey(s)); G.applyMove(s, mv);
  }
  let plies = 0;
  while(G.winner(s) === null && plies < 160){
    const t = ms * (0.6 + 0.8 * rnd()); // jitter the budget for variety
    let mv = G.E.aiChooseMove(s, t, 30, hist.slice());
    const info = G.E.lastSearch;
    if(!mv) break;
    recs.push({snap: G.cloneState(s), mv, mover: s.turn, score: info.score});
    // A little exploration early on so games don't collapse to one line.
    if(plies < 12 && rnd() < 0.08){ const ps = G.legalPawnMoves(s, s.turn); mv = {type:'step', pos: ps[Math.floor(rnd() * ps.length)]}; }
    hist.push(G.E.positionKey(s)); G.applyMove(s, mv); plies++;
  }
  const w = G.winner(s);
  if(w === null) return [];
  const lines = [];
  for(const r of recs){
    const z = r.mover === w ? 1 : -1;
    const sv = r.score >= 40000 ? 1 : r.score <= -40000 ? -1 : Math.tanh(r.score / 30);
    const value = Math.max(-1, Math.min(1, 0.5 * z + 0.5 * sv));
    for(const mirror of [false, true]){
      const policy = new Array(ACTION_SPACE).fill(0);
      policy[actionIndex(mirror ? mirrorMove(r.mv) : r.mv)] = 1;
      lines.push(JSON.stringify({state: stateJson(r.snap, mirror), policy, value: +value.toFixed(4)}));
    }
  }
  return lines;
}

if(isMainThread){
  const [games, out, ms = '120', threads = '6', seed = '1'] = process.argv.slice(2);
  if(!games || !out){ console.error('usage: node scripts/selfplay_js.js <games> <out.jsonl> [msPerMove] [threads] [seed]'); process.exit(2); }
  const N = +games, T = Math.max(1, +threads), stream = fs.createWriteStream(out);
  let done = 0, positions = 0, alive = T; const t0 = Date.now();
  for(let k = 0; k < T; k++){
    const ids = []; for(let g = k; g < N; g += T) ids.push(+seed * 100000 + g);
    const w = new Worker(__filename, {workerData: {ids, ms: +ms}});
    w.on('message', lines => {
      for(const l of lines) stream.write(l + '\n');
      done++; positions += lines.length;
      if(done % 10 === 0 || done === N) console.log(`${done}/${N} games, ${positions} records, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    });
    w.on('exit', () => { if(--alive === 0) stream.end(() => console.log('wrote', out)); });
  }
} else {
  const G = loadEngine();
  for(const id of workerData.ids) parentPort.postMessage(playGame(G, id, workerData.ms));
}
