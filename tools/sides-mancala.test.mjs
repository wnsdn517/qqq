// node tools/sides-mancala.test.mjs : online move-list check (SIDES) for web/mancala.html, engine cut out of the page
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'mancala.html'), 'utf8');
const src = html.split('function ENGINE() {')[1].split('const E = ENGINE();')[0];
const ctx = {
  // page globals that SIDES must never touch
  board: 'board', turn: 'turn', hist: 'hist', moves: 'moves', over: 'over', extraNote: 'extraNote',
};
vm.createContext(ctx);
vm.runInContext('function ENGINE() {' + src + '\nthis.E = ENGINE();', ctx);
const E = ctx.E;
// results come from the vm realm: copy them so deepEqual compares plain arrays
const SIDES = list => { const r = ctx.replaySides(list); return r === null ? null : [...r]; };
const GLOBALS = () => JSON.stringify({ board: ctx.board, turn: ctx.turn, hist: ctx.hist, moves: ctx.moves, over: ctx.over, extraNote: ctx.extraNote });

let seed = 2024;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// random legal playout with the page's rules: an extra turn keeps the side to move, the game ends when sow() says so.
function playout(maxPlies = 400) {
  const b = E.newBoard(); let p = 1, over = false, extras = 0;
  const list = [], cols = [], boards = [];
  for (let i = 0; i < maxPlies && !over; i++) {
    const ms = E.moves(b, p);
    if (!ms.length) break;
    const s = ms[Math.floor(rng() * ms.length)];
    list.push(s); cols.push(p); boards.push(b.slice());
    const info = E.sow(b, s, p);
    if (info.extra) extras++;
    if (info.over) { over = true; break; }
    if (!info.extra) p = -p;
  }
  return { list, cols, boards, finalBoard: b, over, extras };
}
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('legal games from the start return the colour of each mover', () => {
  let extras = 0, finished = 0;
  for (let g = 0; g < 40; g++) {
    const r = playout();
    extras += r.extras; if (r.over) finished++;
    assert.deepEqual(SIDES(r.list), r.cols, 'game ' + g);
  }
  assert.ok(extras > 0, 'playouts should include extra turns');
  assert.ok(finished > 0, 'playouts should include finished games');
  console.log(`    (${extras} extra turns, ${finished} finished games)`);
});

ok('hand-played: an extra turn keeps the same colour', () => {
  // from the standard start pit 2 (4 stones) ends in South's store (index 6): extra turn, South moves again;
  // pit 0 then ends on pit 4 (no extra turn), so the list ends with both moves by South
  assert.deepEqual(SIDES([2, 0]), [1, 1]);
  assert.deepEqual(SIDES([0]), [1]);
});

ok('illegal move in the middle returns null', () => {
  for (let g = 0; g < 12; g++) {
    const r = playout();
    if (r.list.length < 3) continue;
    const k = 1 + Math.floor(rng() * (r.list.length - 1));
    const b = r.boards[k], p = r.cols[k];
    // a) a store can never be chosen
    assert.equal(SIDES([...r.list.slice(0, k), 6]), null, 'south store');
    assert.equal(SIDES([...r.list.slice(0, k), 13]), null, 'north store');
    // b) a pit of the side not to move
    const theirs = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12].find(q => (q <= 5 ? 1 : -1) === -p && b[q] > 0);
    if (theirs !== undefined) assert.equal(SIDES([...r.list.slice(0, k), theirs]), null, 'pit of the other side');
    // c) an empty pit of the side to move
    const empty = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12].find(q => (q <= 5 ? 1 : -1) === p && b[q] === 0);
    if (empty !== undefined) assert.equal(SIDES([...r.list.slice(0, k), empty]), null, 'empty pit');
    assert.ok(Array.isArray(SIDES(r.list.slice(0, k))), 'prefix alone is legal');
  }
  assert.equal(SIDES([0.5]), null);
  assert.equal(SIDES([-1]), null);
  assert.equal(SIDES(['0']), null);
});

ok('no move after the game is over', () => {
  // sow() sweeps every stone into the stores when a side is empty, so a finished board has no playable pit:
  // every pit index must be refused after the last move
  let checked = 0;
  for (let g = 0; g < 60 && checked < 5; g++) {
    const r = playout();
    if (!r.over) continue;
    checked++;
    for (let s = 0; s < 14; s++) assert.equal(SIDES([...r.list, s]), null, 'pit ' + s + ' after the end');
    assert.deepEqual(SIDES(r.list), r.cols);
  }
  assert.ok(checked > 0, 'expected finished games');
});

ok('state is unchanged after a call and the list is not mutated', () => {
  const r = playout();
  const copy = JSON.stringify(r.list);
  const before = GLOBALS();
  assert.deepEqual(SIDES(r.list), r.cols);
  assert.deepEqual(SIDES(r.list), r.cols);
  SIDES([6]);
  assert.equal(GLOBALS(), before);
  assert.equal(JSON.stringify(r.list), copy);
});

console.log(`\n${n} tests passed (sides-mancala)`);
