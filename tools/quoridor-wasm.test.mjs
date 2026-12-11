// node tools/quoridor-wasm.test.mjs : the WebAssembly AI search (web/quoridor-ai.wasm.js,
// built from wasm/quoridor-ai) must pick the same move with the same score and node
// count as the JS search in web/quoridor.html, at a fixed depth, on generated positions.
// Run it after changing either one (and after wasm/quoridor-ai/build.sh).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadQuoridor } from './quoridor-load.mjs';

globalThis.window = globalThis.window || {};
const dir = path.dirname(fileURLToPath(import.meta.url));
const js = readFileSync(path.join(dir, '..', 'web', 'quoridor-ai.wasm.js'), 'utf8');
const b64 = js.match(/QUORIDOR_AI_WASM='([^']*)'/)[1];
const E = loadQuoridor();
assert.ok(E.AI.useWasm(new WebAssembly.Module(Buffer.from(b64, 'base64'))), 'wasm module did not load');

const opts = {wallTable:[0,28,54,78,100,119,136,151,164,175,184], lmr:true, traps:true, even:true, rep:true};
// the learned evaluation: the net built into the wasm (nn.bin, opts.nn = true) against
// the JS search given the same integer weights
const bin = readFileSync(path.join(dir, '..', 'wasm', 'quoridor-ai', 'nn.bin'));
const [nin, h1, h2] = [0, 4, 8].map(o => bin.readInt32LE(o)), n1 = nin * h1;
const ints = new Int32Array((bin.length - 16 - 2 * n1) / 4 + n1);
for (let i = 0; i < n1; i++) ints[i] = bin.readInt16LE(16 + 2 * i);
for (let i = n1; i < ints.length; i++) ints[i] = bin.readInt32LE(16 + 2 * n1 + 4 * (i - n1));
// nn.bin keeps the old scales; the engine loads it at layer 1 x4096, W2 x4096, b2 x2^24, W3 x1024 (see nn_builtin)
{ const o2 = n1 + h1, o3 = o2 + h2 * h1 + h2;
  for (let i = 0; i < o2; i++) ints[i] *= 16;
  for (let i = o2; i < o2 + h2 * h1; i++) ints[i] *= 64;
  for (let i = o2 + h2 * h1; i < o3; i++) ints[i] *= 1024;
  for (let i = o3; i < o3 + h2; i++) ints[i] *= 16; }
const jsNet = { nin, h1, h2, k: bin.readInt32LE(12), ints };
let checked = 0;
for (const [jsExtra, wExtra] of [[{}, {}], [{ nn: jsNet }, { nn: true }]]) {
let x = 12345; const rnd = n => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % n; };
for(let game = 0; game < 4; game++){
  const s = E.newState(), hist = [];
  for(let ply = 0; ply < 40 && E.winner(s) === null; ply++){
    if(ply % 6 === 5){
      const o = {...opts, trail: [], ...wExtra}, oj = {...opts, trail: [], ...jsExtra, noWasm: true};
      const a = E.AI.aiChooseMove(E.cloneState(s), 1e9, 4, hist.slice(), oj), la = E.AI.lastSearch;
      const b = E.AI.aiChooseMove(E.cloneState(s), 1e9, 4, hist.slice(), o), lb = E.AI.lastSearch;
      assert.deepEqual([b, lb.raw, lb.nodes, lb.reply], [a, la.raw, la.nodes, la.reply], `game ${game} ply ${ply}`);
      const run = (task, noWasm) => E.AI.aiChooseMove(E.cloneState(s), 1e9, 4, hist.slice(), noWasm ? {...oj, task} : {...o, task});
      const list = run({list: true}, true);
      assert.deepEqual(run({list: true}), list, `list ${game} ${ply}`);
      if(list.moves){
        const jobs = list.moves.slice(0, 3).map((m, i) => [m, i ? la.raw - 1 : -Infinity, i ? la.raw : Infinity]);
        assert.deepEqual(run({depth: 4, jobs}), run({depth: 4, jobs}, true), `jobs ${game} ${ply}`);
      }
      checked++;
    }
    // walls now and then, so positions get walls for both sides
    const ms = E.legalMoves(s), walls = ms.filter(m => m.type === 'wall'), steps = ms.filter(m => m.type === 'step');
    const mv = walls.length && rnd(3) === 0 ? walls[rnd(walls.length)] : steps[rnd(steps.length)];
    hist.push(E.AI.positionKey(s));
    E.applyMove(s, mv);
  }
}
}
console.log(`ok: ${checked} positions (hand-made and learned evaluation), wasm = js`);
