// node tools/sides-morris.test.mjs : Online adapter.sides() for web/morris.html (engine and sides() cut out of the page)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'morris.html'), 'utf8');
const engineSrc = 'function ENGINE() {' + html.split('function ENGINE() {')[1].split('// ---------- app ----------')[0];
const sidesStart = html.indexOf('  sides(list) {');
const sidesEnd = html.indexOf('  // lobby = the tab was opened', sidesStart);
assert.ok(sidesStart > 0 && sidesEnd > sidesStart, 'sides() not found in web/morris.html');
const sidesSrc = html.slice(sidesStart, sidesEnd);

const ENGINE = new Function(engineSrc + '; return ENGINE;')();
const E = ENGINE();
const A = new Function('E', 'return {' + sidesSrc + '};')(E);

let seed = 4242;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// a random legal game from the start: list of moves, with the side that made each
function randomGame(maxLen) {
  let s = E.start(); const list = [], colors = [], ks = [E.keyOf(s)];
  while (list.length < maxLen && !E.outcome(s, ks)) {
    const ms = E.legal(s);
    const m = ms[Math.floor(rng() * ms.length)];
    colors.push(s.turn); list.push(m);
    s = E.step(s, m); ks.push(E.keyOf(s));
  }
  return { list, colors };
}
// a move that is not legal in the position reached by list[0..k)
function illegalAt(list, k) {
  let s = E.start();
  for (let i = 0; i < k; i++) s = E.step(s, list[i]);
  for (let f = -1; f < 24; f++) for (let t = 0; t < 24; t++) for (let r = -1; r < 24; r++) {
    const m = [f, t, r];
    if (E.step(s, m) === null) return m;
  }
  throw new Error('no illegal move found');
}
const clone = x => JSON.parse(JSON.stringify(x));

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

T('legal game from the start: colours alternate 1, -1, ... and match the page', () => {
  const { list, colors } = randomGame(200);
  assert.ok(list.length >= 9, 'game too short to be useful: ' + list.length);
  const got = A.sides(list);
  assert.deepEqual(got, colors);
  assert.equal(got.length, list.length);
  assert.deepEqual(A.sides([]), []);
  assert.equal(got.every((c, i) => c === (i % 2 === 0 ? 1 : -1)), true);
});

T('illegal move in the middle returns null', () => {
  const { list } = randomGame(200);
  for (const k of [1, 5, 12, 20]) {
    if (k >= list.length) continue;
    const bad = list.slice(0, k).concat([illegalAt(list, k)], list.slice(k + 1));
    assert.equal(A.sides(bad), null, 'k=' + k);
  }
  assert.equal(A.sides([[-1, 99, -1]]), null);
  assert.equal(A.sides([[-1, 0]]), null);
  assert.equal(A.sides(['x']), null);
});

T('moves after the game is over return null', () => {
  // first side forms no mill in this line; force a finished game by playing until over, then one more move
  const { list } = randomGame(400);
  let s = E.start(); const ks = [E.keyOf(s)];
  for (const m of list) { s = E.step(s, m); ks.push(E.keyOf(s)); }
  assert.ok(E.outcome(s, ks), 'random game did not end within the cap');
  assert.equal(A.sides(list.concat([[0, 1, -1]])), null);
});

T('state is unchanged after a call (input list and engine state)', () => {
  const { list } = randomGame(200);
  const before = clone(list);
  const e0 = E.keyOf(E.start());
  const first = A.sides(list);
  assert.deepEqual(list, before, 'input list mutated');
  // a page-style game kept alongside: its state must be the same after the call
  let G = E.start(); const keys = [E.keyOf(G)];
  for (const m of list.slice(0, 10)) { G = E.step(G, m); keys.push(E.keyOf(G)); }
  const snapG = JSON.stringify({ b: [...G.b], hand: G.hand, turn: G.turn, noCap: G.noCap });
  const snapK = keys.slice();
  A.sides(list); A.sides(list.slice(0, 7)); A.sides(illegalAt(list, 3) ? [illegalAt(list, 3)] : []);
  assert.equal(JSON.stringify({ b: [...G.b], hand: G.hand, turn: G.turn, noCap: G.noCap }), snapG);
  assert.deepEqual(keys, snapK);
  assert.equal(E.keyOf(E.start()), e0);
  assert.deepEqual(A.sides(list), first, 'repeat call differs');
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} tests passed`);
process.exitCode = failed ? 1 : 0;
