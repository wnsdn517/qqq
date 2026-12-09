// node tools/amazons-wasm.test.mjs : the WebAssembly amazons search (web/amazons-ai.wasm.js, built from
// wasm/amazons-ai) must find the same move, score, depth and evaluation count as the JS search in
// web/amazons.html at a fixed depth. Run it after changing either one (and after wasm/amazons-ai/build.sh).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const html = readFileSync(path.join(web, 'amazons.html'), 'utf8');
const ENGINE = new Function(html.slice(html.indexOf('function ENGINE()'), html.indexOf('// ---------- app ----------')) + '; return ENGINE;')();
const b64 = readFileSync(path.join(web, 'amazons-ai.wasm.js'), 'utf8').match(/AMAZONS_AI_WASM='([^']*)'/)[1];
const mod = new WebAssembly.Module(Buffer.from(b64, 'base64'));
const J = ENGINE(), W = ENGINE();
assert.ok(W.useWasm(mod), 'wasm module did not load');

let x = 99; const rnd = n => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % n; };
let checked = 0;
for (let g = 0; g < 2; g++) {
  const b = J.newBoard(); let p = 1;
  for (let ply = 0; ply < 40; ply++) {
    const ms = J.gen(b, p); if (!ms.length) break;
    if (ply % 8 === 4) {
      const opt = { time: 1e9, maxDepth: 2, ev: { qn: 6, wn: 6, rn: 10 } };
      const a = J.search(Array.from(b), p, { ...opt, noWasm: true }), c = W.search(Array.from(b), p, opt);
      assert.deepEqual([c.move, c.score, c.depth, c.nodes], [a.move, a.score, a.depth, a.nodes], `game ${g} ply ${ply}`);
      checked++;
    }
    J.apply(b, ms[rnd(ms.length)], p); p = -p;
  }
}
console.log(`ok: ${checked} positions, wasm = js`);
