// node tools/sides-konane.test.mjs : online move-list check (SIDES) for web/konane.html, engine cut out of the page
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'konane.html'), 'utf8');
const src = html.split('function ENGINE() {')[1].split('const E = ENGINE();')[0];
const ctx = {
  // page globals that SIDES must never touch
  board: 'board', turn: 'turn', hist: 'hist', moves: 'moves', over: 'over', winner: 'winner',
};
vm.createContext(ctx);
vm.runInContext('function ENGINE() {' + src + '\nthis.E = ENGINE();', ctx);
const E = ctx.E;
// results come from the vm realm: copy them so deepEqual compares plain arrays
const SIDES = list => { const r = ctx.replaySides(list); return r === null ? null : [...r]; };
const GLOBALS = () => JSON.stringify({ board: ctx.board, turn: ctx.turn, hist: ctx.hist, moves: ctx.moves, over: ctx.over, winner: ctx.winner });

let seed = 777;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// move code <-> page move format: [sq] (opening removal) or [from, to]
const toMove = code => { const f = Math.floor(code / 100), t = code % 100; return t ? [f, t] : [f]; };
const codeOf = m => (m.length === 1 ? m[0] * 100 : m[0] * 100 + m[1]);

// random legal playout (black opens, the side to move loses when it cannot move); returns list, colours
function playout() {
  const b = E.newBoard(); let t = 1; const list = [], cols = [];
  for (let i = 0; i < 200; i++) {
    const ms = E.moves(b, t);
    if (!ms.length) break;                       // side to move is stuck: game over
    const code = ms[Math.floor(rng() * ms.length)];
    list.push(toMove(code)); cols.push(t);
    E.make(b, code, t); t = -t;
  }
  return { list, cols };
}
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('legal games from the start return the colour of each mover', () => {
  let longest = 0;
  for (let g = 0; g < 40; g++) {
    const { list, cols } = playout();
    longest = Math.max(longest, list.length);
    assert.deepEqual(SIDES(list), cols, 'game ' + g);
  }
  assert.ok(longest > 10, 'playouts should be long enough to exercise the rules');
});

ok('opening: black removes, white removes, then black jumps', () => {
  const b = E.newBoard();
  const open1 = [...E.moves(b, 1)].map(c => toMove(c));
  assert.ok(open1.length > 0 && open1.every(m => m.length === 1));
  const first = open1[0];
  assert.deepEqual(SIDES([first]), [1]);
  // white's opening removal must touch a black stone next to the hole
  const b2 = E.newBoard(); E.make(b2, codeOf(first), 1);
  const open2 = E.moves(b2, -1).map(toMove);
  assert.ok(open2.length > 0);
  assert.deepEqual(SIDES([first, open2[0]]), [1, -1]);
  // black may not remove a second stone during the opening
  assert.equal(SIDES([first, first]), null);
});

ok('illegal move in the middle returns null', () => {
  for (let g = 0; g < 10; g++) {
    const { list } = playout();
    const k = 2 + Math.floor(rng() * (Math.min(list.length, 25) - 2));
    const prefix = list.slice(0, k);
    // a one-square removal is only legal in the opening: after two stones are gone it can never be legal
    assert.equal(SIDES([...prefix, [11]]), null, 'removal in the middle game');
    assert.ok(Array.isArray(SIDES(prefix)), 'prefix alone is legal');
  }
  assert.equal(SIDES([[1.5]]), null);
  assert.equal(SIDES([[]]), null);
  assert.equal(SIDES([[11, 12, 13]]), null);
  assert.equal(SIDES(['11']), null);
});

ok('no move after the game is over (side to move stuck)', () => {
  let finished = 0;
  for (let g = 0; g < 40 && finished < 5; g++) {
    const { list, cols } = playout();
    const b = E.newBoard(); let t = 1;
    for (const m of list) { E.make(b, codeOf(m), t); t = -t; }
    if (E.moves(b, t).length) continue;          // not finished
    finished++;
    // whatever the other side could do, the game is over: any move must be refused
    const extra = E.moves(b, -t)[0];
    assert.equal(SIDES([...list, toMove(extra)]), null);
    assert.deepEqual(SIDES(list), cols);
  }
  assert.ok(finished > 0, 'expected at least one finished playout');
});

ok('state is unchanged after a call and the list is not mutated', () => {
  const { list, cols } = playout();
  const copy = JSON.stringify(list);
  const before = GLOBALS();
  assert.deepEqual(SIDES(list), cols);
  assert.deepEqual(SIDES(list), cols);
  SIDES([[11]]);
  assert.equal(GLOBALS(), before);
  assert.equal(JSON.stringify(list), copy);
});

console.log(`\n${n} tests passed (sides-konane)`);
