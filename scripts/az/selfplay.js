// NN-guided self-play (AlphaZero style) writing binary training records.
// Record (1070 bytes): 648 x uint8 input (common.js encodeU8),
// 209 x uint16 visit-share policy (/65535), float32 value from the mover's view.
//
// Playout-cap randomisation (KataGo): a fraction of moves get a full,
// noised search and are recorded; the rest use a cheap search and are not.
//
// Usage: node selfplay.js <model.onnx> <games> <out.bin> [fullSims=320] [fastSims=64] [threads=8] [seed=1]
const fs = require('fs');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const C = require('./common.js');
const REC = C.INPUT + C.ACTIONS * 2 + 4;

function packRecords(recs, winner){
  const buf = Buffer.alloc(recs.length * REC);
  recs.forEach((r, i) => {
    const o = i * REC;
    buf.set(r.x, o);
    for(let a = 0; a < C.ACTIONS; a++) buf.writeUInt16LE(Math.round(r.pi[a] * 65535), o + C.INPUT + a * 2);
    const z = winner === null ? 0 : winner === r.mover ? 1 : -1;
    buf.writeFloatLE(Math.max(-1, Math.min(1, 0.6 * z + 0.4 * r.q)), o + C.INPUT + C.ACTIONS * 2);
  });
  return buf;
}

async function playGame(R, S, rng, cfg){
  const s = R.newState(), recs = [];
  let plies = 0;
  while(R.winner(s) === null && plies < 160){
    const full = rng.rnd() < cfg.pFull;
    const res = await S.search(s, full
      ? {sims: cfg.fullSims, batch: 8, noise: {alpha: 0.15, eps: 0.25, rng}}
      : {sims: cfg.fastSims, batch: 8});
    if(!res.mv) break;
    if(full){
      const pi = new Float32Array(C.ACTIONS);
      const tot = res.kids.reduce((a, k) => a + k.N, 0) || 1;
      for(const k of res.kids) pi[C.actionOf(k.mv, s.turn)] = k.N / tot;
      recs.push({x: C.encodeU8(R, s), pi, mover: s.turn, q: res.q});
    }
    // Opening variety: sample by visit count for the first plies.
    let mv = res.mv;
    if(plies < 10){
      const tot = res.kids.reduce((a, k) => a + k.N, 0);
      let t = rng.rnd() * tot;
      for(const k of res.kids){ t -= k.N; if(t <= 0){ mv = k.mv; break; } }
    }
    R.applyMove(s, mv); plies++;
  }
  return {recs, winner: R.winner(s), plies};
}

if(isMainThread){
  const [model, games, out, fullSims = '320', fastSims = '64', threads = '8', seed = '1'] = process.argv.slice(2);
  if(!model || !games || !out){ console.error('usage: node selfplay.js <model.onnx> <games> <out.bin> [fullSims] [fastSims] [threads] [seed]'); process.exit(2); }
  const N = +games, T = Math.max(1, +threads), fd = fs.openSync(out, 'w');
  let done = 0, recs = 0, alive = T, plies = 0; const wins = [0, 0, 0]; const t0 = Date.now();
  for(let k = 0; k < T; k++){
    const ids = []; for(let g = k; g < N; g += T) ids.push(+seed * 100000 + g);
    const w = new Worker(__filename, {workerData: {model, ids, cfg: {fullSims: +fullSims, fastSims: +fastSims, pFull: 0.3}}});
    w.on('message', m => {
      fs.writeSync(fd, Buffer.from(m.buf));
      done++; recs += m.n; plies += m.plies; wins[m.winner === null ? 2 : m.winner]++;
      if(done % 10 === 0 || done === N) console.log(`${done}/${N} games, ${recs} records, avg ${(plies / done).toFixed(0)} plies, p0/p1/draw ${wins.join('/')}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    });
    w.on('error', e => { console.error(e); process.exitCode = 1; });
    w.on('exit', () => { if(--alive === 0){ fs.closeSync(fd); console.log('wrote', out); } });
  }
} else {
  (async () => {
    const ort = require('onnxruntime-node');
    const R = C.loadEngine();
    const S = C.createSearch(R, await C.onnxEval(ort, workerData.model, 1));
    for(const id of workerData.ids){
      const rng = C.makeRng(id);
      const g = await playGame(R, S, rng, workerData.cfg);
      const buf = packRecords(g.recs, g.winner);
      parentPort.postMessage({buf, n: g.recs.length, winner: g.winner, plies: g.plies}, [buf.buffer]);
    }
  })();
}
