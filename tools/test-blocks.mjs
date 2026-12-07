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
const PER = B.PER;
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

// place a piece by its cells (absolute), as the UI does
const mk = (p, id, o, r, c) => ({ p, id, o, r, c });

ok('21 pieces per player: 1 mono, 1 domino, 2 trominoes, 5 tetrominoes, 12 pentominoes', () => {
  assert.equal(PER, 21);
  assert.equal(B.PIECES.length, 21);
  assert.equal(new Set(B.PIECES.map(p => p.name)).size, 21);
  const bySize = {};
  for (const p of B.PIECES) bySize[p.size] = (bySize[p.size] || 0) + 1;
  assert.deepEqual(bySize, { 1: 1, 2: 1, 3: 2, 4: 5, 5: 12 });
  for (const np of [2, 3, 4]) assert.equal(B.newState(np).left.length, np * 21);
  assert.equal(B.scoreOf(B.newState(2), 0).left, 21);
  assert.equal(B.scoreOf(B.newState(2), 0).leftCells, 89);   // 1 + 2 + 6 + 20 + 60
});

ok('all 12 pentominoes are distinct free shapes (canonical form)', () => {
  const pent = B.PIECES.filter(p => p.size === 5);
  assert.equal(pent.length, 12);
  const canon = p => {
    let best = null;
    for (let rot = 0; rot < 4; rot++) for (let fl = 0; fl < 2; fl++) {
      const k = B.xform(p.base, rot, fl).map(([r, c]) => r + ',' + c).join(';');
      if (best === null || k < best) best = k;
    }
    return best;
  };
  const keys = pent.map(canon);
  assert.equal(new Set(keys).size, 12, 'two pentominoes are the same shape');
  // the 12 names are the standard free pentominoes
  assert.deepEqual(pent.map(p => p.name[0]).sort().join(''), 'FILNPTUVWXYZ');
});

ok('unique orientation counts (rotation + mirror, deduplicated)', () => {
  const want = { M1: 1, D2: 2, I3: 2, V3: 4, I4: 2, O4: 1, T4: 4, S4: 4, L4: 8, F5: 8, I5: 2, L5: 8, N5: 8, P5: 8, T5: 4, U5: 4, V5: 4, W5: 4, X5: 1, Y5: 8, Z5: 4 };
  for (const p of B.PIECES) assert.equal(p.orients.length, want[p.name], p.name);
});

ok('orientation lookup matches the rot/flip transform for every orientation', () => {
  for (const p of B.PIECES) for (let rot = 0; rot < 4; rot++) for (let fl = 0; fl < 2; fl++) {
    const o = B.orientFor(B.PIECES.indexOf(p), rot, fl);
    assert.ok(o !== undefined && o >= 0 && o < p.orients.length, p.name);
  }
});

ok('board sizes: 14x14 for 2 players, 20x20 for 3-4', () => {
  assert.equal(B.newState(2).N, 14);
  assert.equal(B.newState(3).N, 20);
  assert.equal(B.newState(4).N, 20);
});

ok('first move must cover the start cell (14x14)', () => {
  const st = B.newState(2);       // P0 start = (4,4), P1 start = (9,9)
  assert.equal(st.starts[0], 4 * 14 + 4);
  assert.equal(st.starts[1], 9 * 14 + 9);
  assert.equal(B.fits(st, 0, B.cellsOf({ p: 0, id: 0, o: 0, r: 0, c: 0 }), true), false);
  assert.equal(B.fits(st, 0, B.cellsOf({ p: 0, id: 0, o: 0, r: 4, c: 4 }), true), true);
  // a domino that covers the start cell is also first-legal
  assert.equal(B.fits(st, 0, B.cellsOf({ p: 0, id: 1, o: 0, r: 4, c: 3 }), true), true);
  // covering the other player's start is not enough
  assert.equal(B.fits(st, 0, B.cellsOf({ p: 0, id: 0, o: 0, r: 9, c: 9 }), true), false);
});

ok('first move must cover the start corner (20x20, 3-4 players)', () => {
  for (const np of [3, 4]) {
    const st = B.newState(np);
    assert.equal(JSON.stringify(Array.from(st.starts)), JSON.stringify([0, 19, 399, 380].slice(0, np)));
    // P0 starts at (0,0), P1 at (0,19), P2 at (19,19), P3 at (19,0)
    const corners = [[0, 0], [0, 19], [19, 19], [19, 0]];
    for (let p = 0; p < np; p++) {
      const [r, c] = corners[p];
      assert.equal(B.fits(st, p, [[r, c]], true), true, `mono on own corner, P${p}`);
      const inner = [r === 0 ? 1 : r - 1, c === 0 ? 1 : c - 1];
      assert.equal(B.fits(st, p, [inner], true), false, `mono off the corner, P${p}`);
      // a pentomino lying along the board edge but not covering the corner is rejected
      const far = B.cellsOf({ p, id: B.PIECES.findIndex(x => x.name === 'I5'), o: 0, r: 10, c: 10 });
      assert.equal(B.fits(st, p, far, true), false);
    }
  }
});

ok('later pieces: corner touch OK, edge touch rejected', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(0, 0, 0, 4, 4));                        // my mono on (4,4)
  const diag = { p: 0, id: 1, o: 0, r: 3, c: 5 };             // domino (3,5)-(3,6): corner touch at (4,4)/(3,5)
  assert.equal(B.fits(st, 0, B.cellsOf(diag), false), true);
  const edge = { p: 0, id: 1, o: 0, r: 3, c: 4 };             // domino (3,4)-(3,5): (3,4) shares an edge with (4,4)
  assert.equal(B.fits(st, 0, B.cellsOf(edge), false), false);
  const nothing = { p: 0, id: 1, o: 0, r: 8, c: 8 };          // no own contact at all
  assert.equal(B.fits(st, 0, B.cellsOf(nothing), false), false);
});

ok('opponent contact by edge or corner is allowed', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(0, 0, 0, 4, 4));
  B.applyMove(st, mk(1, 0, 0, 5, 5));                        // opponent stone diagonal to mine
  assert.equal(B.fits(st, 0, B.cellsOf({ p: 0, id: 1, o: 0, r: 3, c: 5 }), false), true);
  assert.equal(B.fits(st, 0, [[4, 5], [3, 5]], false), false);   // (4,5) edge-touches my (4,4)
  assert.equal(B.fits(st, 0, [[6, 5]], false), false);            // no own contact
  assert.equal(B.fits(st, 0, [[5, 3]], false), true);             // own corner contact, opponent not involved
  assert.equal(B.fits(st, 0, [[5, 4]], false), false);            // (5,4) edge-touches my (4,4): illegal
});

ok('overlap and bounds are rejected', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(0, 0, 0, 4, 4));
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
  const next = B.movesFor(st, 0);
  assert.ok(next.length > 0);
  for (const m of next) assert.equal(B.fits(st, 0, B.cellsOf(m), false), true);
});

ok('scoring: +1 per square, +15 when all 21 are placed, +20 when the last one is the monomino', () => {
  const st = B.newState(2);
  assert.equal(B.scoreOf(st, 0).total, 0);
  B.applyMove(st, mk(0, 0, 0, 4, 4));
  assert.equal(B.scoreOf(st, 0).placed, 1);
  assert.equal(B.scoreOf(st, 0).total, 1);
  for (let i = 0; i < PER; i++) st.left[i] = 0;              // pretend every piece is placed, last one not the monomino
  st.lastId[0] = 2;
  let s = B.scoreOf(st, 0);
  assert.equal(s.placed, 89);
  assert.equal(s.bonus, 15);
  assert.equal(s.total, 89 + 15);
  assert.equal(s.leftCells, 0);
  st.lastId[0] = 0;                                          // the monomino was last
  s = B.scoreOf(st, 0);
  assert.equal(s.bonus, 20);
  assert.equal(s.total, 89 + 20);
});

ok('a player with no legal placement is passed; game over when everyone is out', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(1, 0, 0, 4, 4));                        // opponent takes P0's start cell
  B.settle(st);
  assert.equal(st.out[0], 1);
  assert.equal(st.cur, 1);
  for (let i = 0; i < PER; i++) st.left[PER + i] = 0;        // P1 has nothing left either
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
  assert.equal(JSON.stringify([...again.board]), JSON.stringify([...st.board]));
  assert.equal(JSON.stringify([...again.left]), JSON.stringify([...st.left]));
  assert.equal(JSON.stringify([...again.lastId]), JSON.stringify([...st.lastId]));
});

ok('AI moves are legal and deterministic for a seed', () => {
  const st = B.newState(2);
  B.settle(st);
  const a = B.aiPick(st, 0, 'hard', 5, 0), b = B.aiPick(st, 0, 'hard', 5, 0);
  assert.deepEqual(a, b);
  assert.equal(B.fits(st, 0, B.cellsOf(a), true), true);
});

ok('auto place: best legal 1-ply move for the piece, same eval as rankMoves', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(0, 0, 0, 4, 4));
  B.applyMove(st, mk(1, 0, 0, 9, 9));
  const id = 2;                                   // I3
  const m = B.autoPlace(st, 0, id);
  assert.ok(m && m.id === id);
  assert.equal(B.fits(st, 0, B.cellsOf(m), false), true);
  const all = B.movesFor(st, 0).filter(x => x.id === id);
  const top = Math.max(...all.map(x => B.evalMove(st, x)));
  assert.equal(B.evalMove(st, m), top);
  assert.deepEqual(B.autoPlace(st, 0, id), B.rankMoves(st, 0, id)[0].m);
  assert.equal(B.autoPlace(st, 0, null).id, B.bestPiece(st, 0).id);
});

ok('suggest: up to 3 distinct cells, each on a cell of a legal placement for the piece', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(0, 0, 0, 4, 4));
  const cells = B.suggest(st, 0, 5, 3);              // O4
  assert.ok(cells.length >= 1 && cells.length <= 3);
  assert.equal(new Set(cells).size, cells.length);
  const legal = new Set();
  for (const m of B.movesFor(st, 0).filter(x => x.id === 5)) for (const [r, c] of B.cellsOf(m)) legal.add(r * st.N + c);
  for (const k of cells) assert.ok(legal.has(k), 'suggested cell is not part of a legal placement');
});

ok('snap: a touch next to a legal spot returns that legal placement (first move, 14x14)', () => {
  const st = B.newState(2);
  // touching (6,6) for the mono: nearest legal spot covers (4,4) only, so the start cell wins
  const m = B.snapMove(st, 0, 0, 0, 6, 6);
  assert.ok(m);
  assert.equal(B.fits(st, 0, B.cellsOf(m), true), true);
  assert.equal(JSON.stringify(B.cellsOf(m)), "[[4,4]]");
  // every piece snaps to a legal first placement within 3 cells of a touch that is 2 cells from the start
  for (let id = 0; id < PER; id++) {
    const s = B.snapMove(st, 0, id, 0, 6, 6);
    assert.ok(s, 'no snap for ' + B.PIECES[id].name);
    assert.equal(B.fits(st, 0, B.cellsOf(s), true), true, B.PIECES[id].name);
    assert.ok(Math.min(...B.cellsOf(s).map(([r, c]) => Math.max(Math.abs(r - 6), Math.abs(c - 6)))) <= 3);
  }
});

ok('snap: later move snaps to a legal placement within 3 cells of the touch, every piece (20x20)', () => {
  const st = B.newState(4);
  B.applyMove(st, mk(0, 0, 0, 0, 0));                        // P0 mono on its corner (0,0)
  B.applyMove(st, mk(0, 1, 0, 0, 2));                        // domino (0,2)-(0,3) is not adjacent: needs a corner link
  const touch = [3, 3];
  for (let id = 0; id < PER; id++) {
    const s = B.snapMove(st, 0, id, 0, touch[0], touch[1]);
    if (!s) continue;                                        // some pieces cannot reach this area
    assert.equal(B.fits(st, 0, B.cellsOf(s), false), true, B.PIECES[id].name);
    assert.ok(Math.min(...B.cellsOf(s).map(([r, c]) => Math.max(Math.abs(r - touch[0]), Math.abs(c - touch[1])))) <= 3);
  }
  // a mono touched on a corner spot snaps onto that exact spot
  const sm = B.snapMove(st, 0, 0, 0, 1, 1);
  assert.ok(sm && sm.r === 1 && sm.c === 1);
});

ok('snap: orientation fallback picks a rotated piece only when the current orientation cannot reach', () => {
  const st = B.newState(2);
  B.applyMove(st, mk(0, 0, 0, 4, 4));
  const id = B.PIECES.findIndex(p => p.name === 'I5');
  const s = B.snapMove(st, 0, id, 0, 8, 0, false);         // horizontal I5 far from any spot: nothing without fallback
  assert.equal(s, null);
  const f = B.snapMove(st, 0, id, 0, 8, 0, true);
  assert.ok(f, 'fallback should find a vertical I5 next to the corner spots');
  assert.equal(B.fits(st, 0, B.cellsOf(f), false), true);
});

ok('denial + own space: a position where the AI keeps 0 corner spots scores clearly worse', () => {
  const cand = { p: 0, id: 0, o: 0, r: 1, c: 1 };
  const many = B.newState(2);
  B.applyMove(many, mk(0, 0, 0, 0, 0));
  const few = B.newState(2);
  B.applyMove(few, mk(0, 0, 0, 0, 0));
  for (const [r, c] of [[0, 2], [2, 0], [2, 2]]) few.board[r * few.N + c] = 2;   // opponent blocks every spot the move would open
  const vMany = B.evalMove(many, cand), vFew = B.evalMove(few, cand);
  assert.equal(B.spotsOf(B.applyMove(B.cloneState(many), cand).board, many.N, 1).length, 3);
  assert.equal(B.spotsOf(B.applyMove(B.cloneState(few), cand).board, few.N, 1).length, 0);
  assert.ok(vMany - vFew > 10, `many=${vMany} few=${vFew}`);
});

ok('denial: the same move scores lower when it takes an opponent corner spot', () => {
  const base = () => { const s = B.newState(2); B.applyMove(s, mk(0, 0, 0, 4, 4)); return s; };
  const cand = { p: 0, id: 0, o: 0, r: 5, c: 5 };
  const taken = base(); B.applyMove(taken, mk(1, 0, 0, 6, 6));   // (5,5) is opponent's spot here
  const free = base(); B.applyMove(free, mk(1, 0, 0, 0, 13));    // far stone: no spot of theirs at (5,5)
  assert.ok(B.spotsOf(taken.board, taken.N, 2).includes(5 * 14 + 5));
  assert.ok(!B.spotsOf(free.board, free.N, 2).includes(5 * 14 + 5));
  assert.ok(B.evalMove(taken, cand) < B.evalMove(free, cand), 'denial should lower the score');
});

ok('elimination banner text and stop reasons (DOM-free)', () => {
  const st = B.newState(3);
  B.settle(st);
  st.out[1] = 1;
  const labels = ['나', 'AI 1', 'AI 2'];
  const b = B.elimBanner(st, 1, labels);
  assert.equal(b.text, 'AI 1 둘 곳이 없어 탈락');
  assert.equal(b.rest, '남은 사람 · 나 0점 · AI 2 0점');
  assert.equal(B.stopReason(st, 1), '둘 곳이 없어 탈락');
  for (let i = 0; i < PER; i++) st.left[2 * PER + i] = 0;
  assert.equal(B.stopReason(st, 2), '조각을 모두 놓음');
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

ok('100 AI-vs-AI games, 2 players (14x14), finish with legal moves only', () => {
  for (let g = 0; g < 100; g++) {
    const r = playGame(2, 'normal', g + 1);
    assert.ok(r.st.over);
  }
});

ok('100 AI-vs-AI games, 4 players (20x20), finish with legal moves only', () => {
  for (let g = 0; g < 100; g++) {
    const r = playGame(4, 'normal', g + 1);
    assert.ok(r.st.over);
  }
});

console.log(`\n${n} tests passed`);
