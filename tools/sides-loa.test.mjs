// node tools/sides-loa.test.mjs : online move-list check (SIDES) for web/loa.html, engine cut out of the page
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'loa.html'), 'utf8');
const src = html.split('function ENGINE() {')[1].split('const E = ENGINE();')[0];
const ctx = {
  // page globals that SIDES must never touch
  board: 'board', turn: 'turn', hist: 'hist', moves: 'moves', over: 'over', winner: 'winner', repKeys: 'repKeys',
};
vm.createContext(ctx);
vm.runInContext('function ENGINE() {' + src + '\nthis.E = ENGINE();', ctx);
const E = ctx.E;
// results come from the vm realm: copy them so deepEqual compares plain arrays
const SIDES = list => { const r = ctx.replaySides(list); return r === null ? null : [...r]; };
const GLOBALS = () => JSON.stringify({ board: ctx.board, turn: ctx.turn, hist: ctx.hist, moves: ctx.moves, over: ctx.over, winner: ctx.winner, repKeys: ctx.repKeys });

let seed = 9001;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// random legal playout with the page's rules: passes when the side to move has no move, the game ends on
// connection, on a threefold repetition or when neither side can move. Records the colour and board of each move.
function playout(maxPlies = 400) {
  let b = E.newBoard(), t = 1, over = false, passes = 0;
  const keys = [E.key(b, t)], list = [], cols = [], boards = [];
  for (let i = 0; i < maxPlies && !over; i++) {
    let ms = E.moves(b, t);
    if (!ms.length) {
      if (!E.moves(b, -t).length) { over = true; break; }
      t = -t; passes++; ms = E.moves(b, t);
    }
    const mv = ms[Math.floor(rng() * ms.length)];
    const p = t;
    list.push(mv); cols.push(p); boards.push(b);
    b = E.make(b, mv, p);
    const k = E.key(b, -p); keys.push(k);
    if (E.isConn(b, p) || E.isConn(b, -p) || keys.filter(x => x === k).length >= 3) { over = true; break; }
    t = -p;
  }
  return { list, cols, boards, finalBoard: b, over, passes };
}
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('random legal games from the start return the colour of each mover', () => {
  let games = 0, finished = 0, passes = 0;
  for (let g = 0; g < 40; g++) {
    const r = playout();
    games++; passes += r.passes; if (r.over) finished++;
    assert.deepEqual(SIDES(r.list), r.cols, 'game ' + g);
  }
  assert.ok(finished > 0, 'expected some finished games');
  console.log(`    (${games} games, ${finished} finished, ${passes} passes seen)`);
});

ok('black moves first; every colour is 1 or -1', () => {
  for (let g = 0; g < 40; g++) {
    const r = playout();
    if (!r.list.length) continue;
    assert.equal(SIDES([r.list[0]])[0], 1);
    for (const c of SIDES(r.list)) assert.ok(c === 1 || c === -1);
  }
});

ok('illegal move in the middle returns null', () => {
  for (let g = 0; g < 12; g++) {
    const r = playout();
    if (r.list.length < 4) continue;
    const k = 1 + Math.floor(rng() * (r.list.length - 2));
    // a) [0,0]: never a legal target (a piece cannot land on its own square)
    assert.equal(SIDES([...r.list.slice(0, k), [0, 0]]), null, 'from == to');
    // b) a move by the side that is not to move at this point
    const wrong = E.moves(r.boards[k], -r.cols[k])[0];
    if (wrong) assert.equal(SIDES([...r.list.slice(0, k), wrong]), null, 'move out of turn');
    assert.ok(Array.isArray(SIDES(r.list.slice(0, k))), 'prefix alone is legal');
  }
  assert.equal(SIDES([[1.5, 2]]), null);
  assert.equal(SIDES([[1]]), null);
  assert.equal(SIDES([[1, 2, 3]]), null);
  assert.equal(SIDES(['x']), null);
});

ok('no move after the game is over', () => {
  let checked = 0;
  for (let g = 0; g < 60 && checked < 5; g++) {
    const r = playout();
    if (!r.over) continue;
    const cand = [...E.moves(r.finalBoard, 1), ...E.moves(r.finalBoard, -1)];
    if (!cand.length) continue;
    checked++;
    assert.equal(SIDES([...r.list, cand[0]]), null);
    assert.deepEqual(SIDES(r.list), r.cols);
  }
  assert.ok(checked > 0, 'expected a finished game with a legal continuation on the board');
});

ok('state is unchanged after a call and the list is not mutated', () => {
  const r = playout();
  const copy = JSON.stringify(r.list);
  const before = GLOBALS();
  assert.deepEqual(SIDES(r.list), r.cols);
  assert.deepEqual(SIDES(r.list), r.cols);
  SIDES([[0, 0]]);
  assert.equal(GLOBALS(), before);
  assert.equal(JSON.stringify(r.list), copy);
});

console.log(`\n${n} tests passed (sides-loa)`);
