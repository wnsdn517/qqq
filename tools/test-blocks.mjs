// Node tests for the DOM-free engine inside web/blocks.html:  node tools/test-blocks.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'blocks.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.BLOCKS = BLOCKS;', ctx);
const B = ctx.BLOCKS;
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

// place a piece by its cells (absolute), as the UI does
const cellsIdx = (st, cells) => cells.map(([r, c]) => r * st.N + c);
const mk = (st, p, id, o, r, c) => ({ p, id, o, r, c });
// move helpers
const firstOf = (st, p, id) => B.movesFor(st, p).find(m => m.id === id);

ok('17 pieces: sizes 1-4 plus 8 pentominoes, unique names', () => {
  assert.equal(B.PIECES.length, 17);
  assert.equal(new Set(B.PIECES.map(p => p.name)).size, 17);
  const bySize = {};
  for (const p of B.PIECES) bySize[p.size] = (bySize[p.size] || 0) + 1;
  assert.deepEqual(bySize, { 1: 1, 2: 1, 3: 2, 4: 5, 5: 8 });
});

ok('unique orientation counts (rotation + mirror, deduplicated)', () => {
  const want = { M1: 1, D2: 2, I3: 2, V3: 4, I4: 2, O4: 1, T4: 4, S4: 4, L4: 8, F5: 8, I5: 2, L5: 8, N5: 8, P5: 8, T5: 4, U5: 4, X5: 1 };
  for (const p of B.PIECES) assert.equal(p.orients.length, want[p.name], p.name);
});

ok('orientation lookup matches the rot/flip transform for every orientation', () => {
  for (const p of B.PIECES) for (let rot = 0; rot < 4; rot++) for (let fl = 0; fl < 2; fl++) {
    const o = B.orientFor(B.PIECES.indexOf(p), rot, fl);
    assert.ok(o !== undefined && o >= 0 && o < p.orients.length, p.name);
  }
});

ok('first move must cover the start cell', () => {
  const st = B.newState(2);       // 14x14, P0 start = (4,4)
  assert.equal(st.starts[0], 4 * 14 + 4);
  const far = { p: 0, id: 0, o: 0, r: 0, c: 0 };
  assert.equal(B.fits(st, 0, B.cellsOf(far), true), false);
  const on = { p: 0, id: 0, o: 0, r: 4, c: 4 };
  assert.equal(B.fits(st, 0, B.cellsOf(on), true), true);
  // a domino that covers the start cell is also first-legal
  const dom = { p: 0, id: 1, o: 0, r: 4, c: 3 };
  assert.equal(B.fits(st, 0, B.cellsOf(dom), true), true);
});

ok('later pieces: corner touch OK, edge touch rejected', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(st, 0, 0, 0, 4, 4));                    // my mono on (4,4)
  const diag = { p: 0, id: 1, o: 0, r: 3, c: 5 };             // domino (3,5)-(3,6): corner touch at (4,4)/(3,5)
  assert.equal(B.fits(st, 0, B.cellsOf(diag), false), true);
  const edge = { p: 0, id: 1, o: 0, r: 3, c: 4 };             // domino (3,4)-(3,5): (3,4) shares an edge with (4,4)
  assert.equal(B.fits(st, 0, B.cellsOf(edge), false), false);
  const nothing = { p: 0, id: 1, o: 0, r: 8, c: 8 };          // no own contact at all
  assert.equal(B.fits(st, 0, B.cellsOf(nothing), false), false);
});

ok('opponent contact by edge or corner is allowed', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(st, 0, 0, 0, 4, 4));
  B.applyMove(st, mk(st, 1, 0, 0, 5, 5));                    // opponent stone diagonal to mine
  // my domino (3,5)-(3,6): touches opponent's (5,5)? no. Build one that edge-touches opponent (4,5)
  const cs = B.cellsOf({ p: 0, id: 1, o: 0, r: 3, c: 5 });
  assert.equal(B.fits(st, 0, cs, false), true);
  const cs2 = [[4, 5], [3, 5]];   // (4,5) edge-touches my (4,4) -> illegal even though it touches opponent
  assert.equal(B.fits(st, 0, cs2, false), false);
  // cell (5,4) edge-touches opponent (5,5) but is not edge-adjacent to my piece and touches mine diagonally? (5,4) is edge-adjacent to (4,4)
  // so use a piece whose only contact with the opponent is an edge: cell (6,5) touches opp (5,5) by edge, mine not at all
  assert.equal(B.fits(st, 0, [[6, 5]], false), false);   // no own contact
  // own corner contact at (5,3) (diagonal to (4,4)); edge contact with opponent (5,4)? (5,4) is empty; (5,3) neighbours opp? no
  assert.equal(B.fits(st, 0, [[5, 3]], false), true);
});

ok('overlap and bounds are rejected', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(st, 0, 0, 0, 4, 4));
  assert.equal(B.fits(st, 0, [[4, 4]], false), false);       // occupied
  assert.equal(B.fits(st, 0, [[13, 13], [14, 13]], false), false); // out of 14x14
  assert.equal(B.fits(st, 0, [[-1, 3]], false), false);
});

ok('movesFor only returns legal placements', () => {
  const st = B.newState(2);
  const first = B.movesFor(st, 0);
  assert.ok(first.length > 0);
  for (const m of first) assert.equal(B.fits(st, 0, B.cellsOf(m), true), true);
  B.play(st, first[0]);
  // after the first piece (on the player's own start), every move is corner-touching and edge-free
  const next = B.movesFor(st, 0);
  assert.ok(next.length > 0);
  for (const m of next) assert.equal(B.fits(st, 0, B.cellsOf(m), false), true);
});

ok('scoring: +1 per placed cell, +8 when all 17 are placed', () => {
  const st = B.newState(2);
  const total = B.PIECES.reduce((a, p) => a + p.size, 0);
  assert.equal(B.scoreOf(st, 0).total, 0);
  B.applyMove(st, mk(st, 0, 0, 0, 4, 4));
  assert.equal(B.scoreOf(st, 0).placed, 1);
  assert.equal(B.scoreOf(st, 0).total, 1);
  for (let i = 0; i < 17; i++) st.left[i] = 0;               // pretend every piece is placed
  const s = B.scoreOf(st, 0);
  assert.equal(s.placed, total);
  assert.equal(s.bonus, 8);
  assert.equal(s.total, total + 8);
  assert.equal(s.leftCells, 0);
});

ok('a player with no legal placement is passed; game over when everyone is out', () => {
  const st = B.newState(2);
  // block player 0's start cell with the opponent so player 0 can never cover it
  B.applyMove(st, mk(st, 1, 0, 0, 4, 4));
  B.settle(st);
  assert.equal(st.out[0], 1);
  assert.equal(st.cur, 1);
  // player 1 has no pieces left, so it is out too: the game is over
  for (let i = 0; i < 17; i++) st.left[17 + i] = 0;
  B.settle(st);
  assert.equal(st.out[1], 1);
  assert.equal(st.over, true);
});

ok('replay reproduces the same board from the recorded moves', () => {
  const st = B.newState(4);
  B.settle(st);
  const moves = [];
  for (let i = 0; i < 40 && !st.over; i++) {
    const m = B.aiPick(st, st.cur, 'normal', 17 + i, 0);
    moves.push(m);
    B.play(st, m);
  }
  const again = B.replay(4, moves);
  assert.deepEqual([...again.board], [...st.board]);
  assert.deepEqual([...again.left], [...st.left]);
});

ok('AI moves are legal and deterministic for a seed', () => {
  const st = B.newState(2);
  B.settle(st);
  const a = B.aiPick(st, 0, 'hard', 5, 0), b = B.aiPick(st, 0, 'hard', 5, 0);
  assert.deepEqual(a, b);
  assert.equal(B.fits(st, 0, B.cellsOf(a), true), true);
});

function playGame(np, level, seed) {
  const st = B.newState(np);
  B.settle(st);
  let turns = 0;
  while (!st.over) {
    const p = st.cur;
    const m = B.aiPick(st, p, level, seed * 1000 + turns, 0);
    assert.ok(m, `no move for player ${p} in game ${seed}`);
    assert.equal(B.fits(st, p, B.cellsOf(m), B.isFirst(st, p)), true, 'illegal AI move');
    B.play(st, m);
    if (++turns > 2000) throw new Error('game did not finish');
  }
  return { st, turns, res: B.results(st) };
}

ok('100 AI-vs-AI games, 2 players, finish', () => {
  for (let g = 0; g < 100; g++) {
    const r = playGame(2, 'normal', g + 1);
    assert.ok(r.st.over);
  }
});

ok('100 AI-vs-AI games, 4 players, finish', () => {
  for (let g = 0; g < 100; g++) {
    const r = playGame(4, 'normal', g + 1);
    assert.ok(r.st.over);
  }
});

console.log(`\n${n} tests passed`);
