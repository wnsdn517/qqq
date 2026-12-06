// node tools/sides-hex.test.mjs : online move-list check (SIDES) for web/hex.html, engine cut out of the page
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'hex.html'), 'utf8');
const src = html.split('function ENGINE() {')[1].split('const E = ENGINE();')[0];
const ctx = {
  // page globals that SIDES must never touch
  board: 'board', turn: 'turn', hist: 'hist', moves: 'moves', over: 'over', winner: 'winner', swapOpen: 'swapOpen',
};
vm.createContext(ctx);
vm.runInContext('function ENGINE() {' + src + '\nthis.E = ENGINE();', ctx);
const E = ctx.E;
// results come from the vm realm: copy them so deepEqual compares plain arrays
const SIDES = list => { const r = ctx.replaySides(list); return r === null ? null : [...r]; };

let seed = 4242;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// random legal playout with the page's rules (independent turn/swap bookkeeping); returns the list, colours and whether it ended
function playout() {
  const b = new Int8Array(121); let t = 1, swapOpen = false, over = false; const list = [], cols = [];
  while (!over) {
    const opts = [];
    for (let s = 0; s < 121; s++) if (b[s] === 0) opts.push(s);
    if (swapOpen) opts.push(-1);
    const m = swapOpen && rng() < 0.5 ? -1 : opts[Math.floor(rng() * opts.length)];   // swap often enough to test it
    list.push(m); cols.push(t);
    if (m === -1) {
      const s = b.indexOf(1), r = (s / 11) | 0, c = s % 11;
      b[s] = 0; b[c * 11 + r] = -1; swapOpen = false; t = 1;
    } else {
      b[m] = t;
      if (E.chainOf(b, t)) over = true;
      swapOpen = list.length === 1; t = -t;
    }
  }
  return { list, cols };
}
const snapshotGlobals = () => JSON.stringify({ board: ctx.board, turn: ctx.turn, hist: ctx.hist, moves: ctx.moves, over: ctx.over, winner: ctx.winner, swapOpen: ctx.swapOpen });
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('hand-played game from the start: red centre, blue swaps, red plays on', () => {
  const list = [60, -1, 0];           // 60 = f6 (centre), -1 = swap by blue, then red
  assert.deepEqual(SIDES(list), [1, -1, 1]);
  assert.deepEqual(SIDES([60, 0]), [1, -1]);   // blue answers with a stone: no swap
  assert.deepEqual(SIDES([60, 61, 62]), [1, -1, 1]);
});

ok('random legal games from the start return the colour of each mover', () => {
  let swaps = 0;
  for (let g = 0; g < 40; g++) {
    const { list, cols } = playout();
    swaps += list.filter(m => m === -1).length;
    assert.deepEqual(SIDES(list), cols, 'game ' + g);
  }
  assert.ok(swaps > 0, 'playouts should include swaps');
});

ok('the empty list and a bare swap are handled', () => {
  assert.deepEqual(SIDES([]), []);
  assert.equal(SIDES([-1]), null);     // no stone to swap yet
});

ok('illegal move in the middle returns null', () => {
  for (let g = 0; g < 10; g++) {
    const { list } = playout();
    const k = 2 + Math.floor(rng() * (Math.min(list.length, 30) - 2));
    const prefix = list.slice(0, k);
    // a cell that still holds a stone: the last stone placed, or the mirror of the first stone after a swap
    const last = prefix[prefix.length - 1];
    const occupied = last >= 0 ? last : (cell => (cell % 11) * 11 + ((cell / 11) | 0))(prefix[0]);
    assert.equal(SIDES([...prefix, occupied]), null, 'stone onto an occupied cell');
    assert.ok(Array.isArray(SIDES(prefix)), 'prefix alone is legal');
  }
  assert.equal(SIDES([60, -1, 1.5]), null);   // not an integer
  assert.equal(SIDES([60, 121]), null);       // off the board
  assert.equal(SIDES([60, -2]), null);
});

ok('no move after the game is won', () => {
  for (let g = 0; g < 10; g++) {
    const { list, cols } = playout();
    const free = [...Array(121).keys()].find(s => !list.includes(s));
    assert.equal(SIDES([...list, free]), null);
    assert.deepEqual(SIDES(list), cols);
  }
});

ok('state is unchanged after a call and the list is not mutated', () => {
  const { list, cols } = playout();
  const copy = list.slice();
  const before = snapshotGlobals();
  assert.deepEqual(SIDES(list), cols);
  assert.deepEqual(SIDES(list), cols);     // same answer on a second call
  SIDES([60, -1, 1.5]);
  assert.equal(snapshotGlobals(), before);
  assert.deepEqual(list, copy);
});

console.log(`\n${n} tests passed (sides-hex)`);
