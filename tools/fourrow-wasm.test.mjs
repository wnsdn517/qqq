// node tools/fourrow-wasm.test.mjs : the solved Connect 4 (web/fourrow-ai.wasm.js, built from wasm/fourrow-ai) against the
// known result of the game, its own two halves (table and search) against each other, and a plain solver near the end.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const src = readFileSync(path.join(web, 'fourrow.html'), 'utf8').split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const G = new Function(src + '\nreturn { ENGINE, newBoard, dropRow, legalCols, findWin, R };')(), E = G.ENGINE();
const b64 = readFileSync(path.join(web, 'fourrow-ai.wasm.js'), 'utf8').match(/FOURROW_AI_WASM='([^']*)'/)[1];
let t = Date.now();
assert(E.useWasm(new WebAssembly.Module(Buffer.from(b64, 'base64')))); console.log(`ok  opened in ${Date.now() - t} ms`);

let seed = 77; const rng = n => { seed = (seed * 1664525 + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n); };
const put = (b, c, p) => { const n = Int8Array.from(b); n[c * G.R + G.dropRow(b, c)] = p; return n; };
const score = (b, p) => { const r = E.exact(b, p, 1e9); assert(r && r.moves.length); return r; };
// the score of p dropping into c, seen from p
const after = (b, c, p, n) => { const a = put(b, c, p); return G.findWin(a) ? (43 - n) >> 1 : n === 41 ? 0 : 0 - score(a, -p).score; };

const e = G.newBoard();
assert.deepEqual(score(e, 1), { score: 1, moves: [3] });
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(c => after(e, c, 1, 0)), [-2, -1, 0, 1, 0, -1, -2]); console.log('ok  empty board and the seven first moves');

let slow = 0;
for (const plies of [4, 8, 9, 10, 11, 12, 13, 16, 22, 30, 38]) for (let k = 0; k < 12;) {
  let b = e, p = 1, n = 0; for (; n < plies; n++, p = -p) { const cs = G.legalCols(b); b = put(b, cs[rng(cs.length)], p); if (G.findWin(b)) break; }
  if (n < plies) continue; k++;
  const t0 = Date.now(), r = score(b, p); slow = Math.max(slow, Date.now() - t0);
  const all = G.legalCols(b).map(c => [c, after(b, c, p, plies)]), top = Math.max(...all.map(x => x[1]));
  assert.equal(r.score, top, `ply ${plies}`); for (const c of r.moves) assert.equal(all.find(x => x[0] === c)[1], top);
}
console.log(`ok  every score is the best of the scores after each move (slowest ${slow} ms)`);

function plain(b, p, n, al, be) {
  if (n === 42) return 0; let best = -99;
  for (const c of G.legalCols(b)) { const a = put(b, c, p), v = G.findWin(a) ? (43 - n) >> 1 : 0 - plain(a, -p, n + 1, -be, -al); best = Math.max(best, v); al = Math.max(al, v); if (al >= be) break; }
  return best;
}
for (let k = 0; k < 60;) {
  let b = e, p = 1, n = 0; const to = 32 + rng(9); for (; n < to; n++, p = -p) { const cs = G.legalCols(b); b = put(b, cs[rng(cs.length)], p); if (G.findWin(b)) break; }
  if (n < to) continue; k++; assert.equal(score(b, p).score, plain(b, p, n, -99, 99));
}
console.log('ok  60 late positions agree with a plain search');

// the solved side moves first and always wins, whoever sits opposite
for (let k = 0; k < 20; k++) {
  let b = e, p = 1, n = 0; for (; !G.findWin(b) && n < 42; n++, p = -p) { const cs = G.legalCols(b), ms = p === 1 ? score(b, p).moves : k % 2 ? E.search(b, p, { time: 60, maxDepth: 12, exact: 20, exactTime: 100 }).move : [cs[rng(cs.length)]]; b = put(b, ms[p === 1 ? rng(ms.length) : 0], p); }
  assert.equal(G.findWin(b)?.color, 1);
}
console.log('ok  20 games won moving first');
