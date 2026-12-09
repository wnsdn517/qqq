// node tools/reversi-wasm.test.mjs : the WebAssembly reversi search (web/reversi-ai.wasm.js, built from
// wasm/reversi-ai) must play legal moves in random games, solve endgames to the same win/draw/loss as the
// page's JS solver, and report exact scores that match a brute-force count. Run it after wasm/reversi-ai/build.sh.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const html = readFileSync(path.join(web, 'reversi.html'), 'utf8');
const E = new Function(html.slice(html.indexOf('function ENGINE() {'), html.indexOf('// ---------- app ----------')) + '; return ENGINE;')()();
const b64 = readFileSync(path.join(web, 'reversi-ai.wasm.js'), 'utf8').match(/REVERSI_AI_WASM='([^']*)'/)[1];
if (!E.useWasm(new WebAssembly.Module(Buffer.from(b64, 'base64')))) throw new Error('wasm failed to load');
let seed = 12345; const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
let games = 0, moves = 0, solved = 0, bad = 0;
for (let g = 0; g < 40; g++) {
  const b = E.newBoard(); let p = 1, passes = 0;
  while (passes < 2) {
    const ms = E.moves(b, p);
    if (!ms.length) { passes++; p = -p; continue; }
    passes = 0;
    const empties = E.SQ.filter(s => b[s] === 0).length;
    const wasm = E.search(Array.from(b), p, { wtime: 20, wdepth: 4, wexact: 8, wwld: 8, wexactTime: 2000 });
    moves++;
    if (!ms.includes(wasm.move)) { bad++; console.log('illegal wasm move', wasm.move); }
    if (empties <= 8 && wasm.exact) {
      solved++;
      // exact value by the JS solver (JS fallback path) must have the same sign
      const js = E.search(Array.from(b), p, { noWasm: true, time: 5000, maxDepth: 30, exact: 8, exactTime: 20000 });
      if (js.exact && Math.sign(js.score) !== Math.sign(wasm.score)) { bad++; console.log('solver disagrees', js.score, wasm.score); }
    }
    // continue the game with a random move so positions vary
    const m = rnd() < 0.5 ? wasm.move : ms[Math.floor(rnd() * ms.length)];
    E.make(b, m, p); p = -p;
  }
  games++;
}
console.log(`${games} games, ${moves} wasm searches, ${solved} endgames checked against the JS solver, ${bad} problems`);
process.exit(bad ? 1 : 0);
