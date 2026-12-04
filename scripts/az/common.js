// Shared pieces of the AlphaZero-style loop: the real rules engine (cut out of
// web/quoridor.html), the network input encoding, and NN-guided PUCT search.
//
// Encoding is canonical: always from the side to move, rows flipped for
// player 1 so the mover always heads to row 8. 8 planes x 9 x 9, stored as
// bytes (records on disk) and turned into floats with toFloat():
//   0 mover pawn, 1 opponent pawn, 2 H walls, 3 V walls (8x8 in the corner),
//   4 mover distance-to-goal map, 5 opponent distance-to-goal map
//     (BFS steps, 255 = cut off), 6 mover walls left, 7 opponent walls left.
// Actions (209), also canonical: [0,81) step to cell, [81,145) H wall slot,
// [145,209) V wall slot.
const fs = require('fs');
const path = require('path');

const HTML = path.resolve(__dirname, '..', '..', 'web', 'quoridor.html');
const PLANES = 8, CELLS = 81, INPUT = PLANES * CELLS, ACTIONS = 209;

function loadEngine(){
  const html = fs.readFileSync(HTML, 'utf8');
  const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if(i < 0 || j < 0) throw new Error('missing ' + a); return html.slice(i, j); };
  const rules = cut('  // ---------- rules engine', '  // ---------- AI:');
  const ai = cut('  function aiModule', '  const AI = {}; aiModule(AI);');
  return new Function(`const BOARD=9,WALL=8;const DIRS=[[0,1],[0,-1],[1,0],[-1,0]];
${rules}
${ai}
const E={}; aiModule(E);
return {E, newState, cloneState, winner, legalPawnMoves, legalWallMoves, applyMove, edgeOpen};`)();
}

// BFS distance from every cell to `player`'s goal row (in real coordinates).
function distMap(R, s, player, out){
  out.fill(255);
  const goal = player === 0 ? 8 : 0, q = new Int16Array(81);
  let h = 0, t = 0;
  for(let c = 0; c < 9; c++){ out[goal * 9 + c] = 0; q[t++] = goal * 9 + c; }
  while(h < t){
    const i = q[h++], r = (i / 9) | 0, c = i % 9, d = out[i];
    const from = {r, c};
    for(const [dr, dc] of [[0,1],[0,-1],[1,0],[-1,0]]){
      const nr = r + dr, nc = c + dc;
      if(nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
      const j = nr * 9 + nc;
      if(out[j] !== 255 || !R.edgeOpen(s, from, {r:nr, c:nc})) continue;
      out[j] = d + 1; q[t++] = j;
    }
  }
  return out;
}

function encodeU8(R, s, out = new Uint8Array(INPUT)){
  out.fill(0);
  const me = s.turn, op = 1 - me, flip = me === 1;
  const row = r => flip ? 8 - r : r, wrow = r => flip ? 7 - r : r;
  out[row(s.pawns[me].r) * 9 + s.pawns[me].c] = 1;
  out[CELLS + row(s.pawns[op].r) * 9 + s.pawns[op].c] = 1;
  for(let r = 0; r < 8; r++) for(let c = 0; c < 8; c++){
    if(s.hWall[r][c]) out[2 * CELLS + wrow(r) * 9 + c] = 1;
    if(s.vWall[r][c]) out[3 * CELLS + wrow(r) * 9 + c] = 1;
  }
  const dm = new Uint8Array(81);
  for(const [plane, p] of [[4, me], [5, op]]){
    distMap(R, s, p, dm);
    for(let i = 0; i < 81; i++){ const r = (i / 9) | 0, c = i % 9; out[plane * CELLS + row(r) * 9 + c] = dm[i]; }
  }
  out.fill(s.wallsLeft[me], 6 * CELLS, 7 * CELLS);
  out.fill(s.wallsLeft[op], 7 * CELLS, 8 * CELLS);
  return out;
}

// Must match python/az_train.py to_float().
function toFloat(u8, out, off){
  for(let i = 0; i < 4 * CELLS; i++) out[off + i] = u8[i];
  for(let i = 4 * CELLS; i < 6 * CELLS; i++){ const d = u8[i]; out[off + i] = (d === 255 ? 40 : d) / 20; }
  for(let i = 6 * CELLS; i < INPUT; i++) out[off + i] = u8[i] / 10;
}

function actionOf(mv, turn){
  const flip = turn === 1;
  if(mv.type === 'step') return (flip ? 8 - mv.pos.r : mv.pos.r) * 9 + mv.pos.c;
  return 81 + (mv.o === 'V' ? 64 : 0) + (flip ? 7 - mv.r : mv.r) * 8 + mv.c;
}

function legal(R, s){
  const out = R.legalPawnMoves(s, s.turn).map(p => ({type:'step', pos:p}));
  if(s.wallsLeft[s.turn] > 0) for(const w of R.legalWallMoves(s, s.turn)) out.push({type:'wall', r:w.r, c:w.c, o:w.o});
  return out;
}

function makeRng(seed){
  let x = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  const normal = () => { let u = 0; while(!u) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };
  const gamma = a => { // Marsaglia-Tsang, with the a<1 boost
    if(a < 1) return gamma(a + 1) * Math.pow(rnd() || 1e-12, 1 / a);
    const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for(;;){ let x, v; do { x = normal(); v = 1 + c * x; } while(v <= 0); v = v * v * v; const u = rnd();
      if(u < 1 - 0.0331 * x * x * x * x || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v; }
  };
  return {rnd, gamma};
}

// evalBatch(Float32Array[n*INPUT], n) -> Promise<{policy: Float32Array[n*209], value: Float32Array[n]}>
function createSearch(R, evalBatch){
  const newNode = (s, mv) => ({s, mv, N:0, W:0, P:0, kids:null, vloss:0, term: R.winner(s)});
  const u8 = new Uint8Array(INPUT);

  // opts: sims, batch, cpuct, timeMs, noise {alpha, eps, rng}
  async function search(root0, opts = {}){
    const sims = opts.sims ?? 200, cpuct = opts.cpuct ?? 1.5, batch = opts.batch ?? 8;
    const deadline = opts.timeMs ? Date.now() + opts.timeMs : Infinity;
    const root = newNode(R.cloneState(root0), null);
    const buf = new Float32Array(batch * INPUT);
    let done = 0, noised = false;
    while(done < sims && Date.now() < deadline){
      const leaves = [];
      for(let b = 0; b < batch && done + leaves.length < sims; b++){
        const path = [root];
        let n = root;
        while(n.kids && n.term === null){
          let best = null, bestU = -Infinity;
          const sq = Math.sqrt(n.N + n.vloss + 1);
          // First-play urgency: unvisited children look a bit worse than the parent.
          const fpu = n.N ? -n.W / n.N - 0.2 : 0;
          for(const k of n.kids){
            const nv = k.N + k.vloss;
            const q = nv ? (k.W - k.vloss) / nv : fpu;
            const u = q + cpuct * k.P * sq / (1 + nv);
            if(u > bestU){ bestU = u; best = k; }
          }
          n = best; path.push(n);
        }
        for(const p of path) p.vloss++;
        leaves.push(path);
        if(n.pending) break;
        if(n.term === null) n.pending = true;
      }
      const uniq = [...new Set(leaves.map(p => p[p.length - 1]).filter(n => n.term === null && !n.kids))];
      if(uniq.length){
        uniq.forEach((n, i) => { encodeU8(R, n.s, u8); toFloat(u8, buf, i * INPUT); });
        const res = await evalBatch(buf.subarray(0, uniq.length * INPUT), uniq.length);
        uniq.forEach((n, i) => {
          const moves = legal(R, n.s);
          let mx = -Infinity; const lg = moves.map(mv => { const l = res.policy[i * ACTIONS + actionOf(mv, n.s.turn)]; if(l > mx) mx = l; return l; });
          let sum = 0; const ps = lg.map(l => { const e = Math.exp(l - mx); sum += e; return e; });
          n.kids = moves.map((mv, j) => { const t = R.cloneState(n.s); R.applyMove(t, mv); const k = newNode(t, mv); k.P = ps[j] / sum; return k; });
          n.netValue = res.value[i];
          n.pending = false;
        });
      }
      if(!noised && root.kids && opts.noise){
        noised = true;
        const {alpha, eps, rng} = opts.noise;
        const g = root.kids.map(() => rng.gamma(alpha)), gs = g.reduce((a, b) => a + b, 0) || 1;
        root.kids.forEach((k, j) => { k.P = (1 - eps) * k.P + eps * g[j] / gs; });
      }
      for(const path of leaves){
        let v = path[path.length - 1].term !== null ? -1 : (path[path.length - 1].netValue ?? 0);
        for(let i = path.length - 1; i >= 0; i--){
          const n = path[i];
          n.vloss--; n.N++;
          n.W += -v;       // from the view of the player who moved INTO n
          v = -v;
        }
        done++;
      }
    }
    const kids = root.kids || [];
    let best = null; for(const k of kids) if(!best || k.N > best.N) best = k;
    return {root, kids, mv: best && best.mv, visits: root.N,
      q: best && best.N ? best.W / best.N : 0, rootQ: root.N ? -root.W / root.N : 0};
  }
  return {search};
}

// onnxruntime-node session -> evalBatch
async function onnxEval(ort, modelPath, threads = 1){
  const sess = await ort.InferenceSession.create(modelPath, {intraOpNumThreads: threads, interOpNumThreads: 1});
  return async (buf, n) => {
    const o = await sess.run({board: new ort.Tensor('float32', Float32Array.from(buf), [n, PLANES, 9, 9])});
    return {policy: o.policy_logits.data, value: o.value.data};
  };
}

module.exports = {PLANES, CELLS, INPUT, ACTIONS, loadEngine, encodeU8, toFloat, actionOf, legal, makeRng, createSearch, onnxEval, distMap};
