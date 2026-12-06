// Node tests for the DOM-free engine inside web/traits.html:  node tools/test-traits.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'traits.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.TraitsEngine = TraitsEngine;', ctx);
const TraitsEngine = ctx.TraitsEngine;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const E = TraitsEngine(rng(1));
const K = (r, c) => E.key(r, c);
const tile = (sh, co, n, fi) => sh * 27 + co * 9 + n * 3 + fi;
const boardOf = list => new Map(list.map(([r, c, t]) => [K(r, c), [r, c, t]]));

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('81 unique tiles, every trait has 3 values', () => {
  const seen = new Set();
  for (let t = 0; t < 81; t++) {
    const a = E.attrs(t);
    assert.equal(a.length, 4);
    a.forEach(v => assert.ok(v >= 0 && v <= 2));
    seen.add(a.join(','));
  }
  assert.equal(seen.size, 81);
});

ok('difference counts: each tile has 8/24/32/16 neighbours at 1/2/3/4 traits', () => {
  for (const a of [0, 13, 40, 80]) {
    const hist = [0, 0, 0, 0, 0];
    for (let b = 0; b < 81; b++) hist[E.diff(a, b)]++;
    assert.deepEqual(hist, [1, 8, 24, 32, 16]);
  }
});

ok('adjacency rule: legal exactly when the pair differs in 1 or 3 traits', () => {
  const B = boardOf([[0, 0, 0]]);
  for (let t = 1; t < 81; t++) {
    const d = E.diff(0, t);
    const legal = E.evaluate(B, [[0, 1, t]]) !== null;
    assert.equal(legal, d === 1 || d === 3, `tile ${t} differs by ${d}`);
  }
  // the same tile can never be adjacent to itself (every tile is unique), and 0 differences is never legal
  assert.equal(E.diff(5, 5), 0);
});

ok('adjacency rule holds for every new neighbour, not only the first', () => {
  // (1,0) touches (0,0) above and (1,1) to the right. Tile 40 = (1,1,1,1) sits at (1,1).
  const B = boardOf([[0, 0, 0], [1, 1, 40]]);
  assert.equal(E.diff(0, 2), 1, 'tile 2 is one trait from tile 0');
  assert.equal(E.diff(2, 40), 4, 'but four traits from tile 40');
  assert.equal(E.evaluate(B, [[1, 0, 2]]), null, 'one legal side does not save an illegal side');
  assert.ok(E.evaluate(B, [[1, 0, 1]]), 'tile 1 is legal on both sides (one and three traits)');
});

ok('line rule: 2-3 tiles must share a row or column and be contiguous', () => {
  const B = boardOf([[0, 0, 0]]);
  // diagonal pair
  assert.equal(E.evaluate(B, [[0, 1, 1], [1, 2, 3]]), null);
  // gap in the middle of the line
  const B2 = boardOf([[0, 0, 0], [0, 2, 0]]);
  assert.equal(E.evaluate(B2, [[0, 1, 1], [0, 3, 1]]), null, 'tiles must be contiguous');
  // four tiles are never allowed
  assert.equal(E.evaluate(B, [[0, 1, 1], [0, 2, 3], [0, 3, 1], [0, 4, 1]]), null);
  // every tile of the turn must touch the board from before the turn: (1,1) touches only the new (0,1)
  assert.equal(E.evaluate(B, [[0, 1, 1], [1, 1, 3]]), null, 'second tile touches only a new tile');
  // (0,2) touches only the new (0,1): illegal
  assert.equal(E.evaluate(B, [[0, 1, 1], [0, 2, 3]]), null, 'second tile touches only a new tile');
  // a valid two-tile row: (0,1) touches (0,0); (0,2) touches (1,2) from before the turn
  // tile 1 vs tile 12 differs in 3 traits, tile 12 vs tile 13 in 1 trait
  const B3 = boardOf([[0, 0, 0], [1, 2, 13]]);
  const ev = E.evaluate(B3, [[0, 2, 12], [0, 1, 1]]);
  assert.ok(ev, 'valid row, given in any order');
  assert.deepEqual(ev.line.map(([r, c]) => c), [1, 2], 'line is returned in order');
});

ok('occupied cells and non-touching cells are rejected', () => {
  const B = boardOf([[0, 0, 0]]);
  assert.equal(E.evaluate(B, [[0, 0, 1]]), null, 'occupied');
  assert.equal(E.evaluate(B, [[4, 4, 1]]), null, 'not touching the board');
});

ok('scoring: +1 per neighbour, +2 more for a one-trait difference', () => {
  const B = boardOf([[0, 0, 0]]);
  const near = E.evaluate(B, [[0, 1, 1]]);       // differs in fill only
  assert.equal(near.pts, 3);
  assert.equal(near.items[0].nb, 1);
  assert.equal(near.items[0].near, 1);
  const far = E.evaluate(B, [[0, 1, 37]]);       // differs in 3 traits
  assert.equal(far.pts, 1);
  assert.equal(far.items[0].near, 0);
  assert.equal(B.size, 1, 'evaluate leaves the board unchanged');
});

ok('scoring: a tile with two neighbours adds both; new-new adjacency counts for both tiles', () => {
  // A=(0,0) 0 ; z=(1,2) 13 ; new x=(0,1) 1 (one-trait from A) and y=(1,1) 12 (3 traits from x, one from z)
  const B = boardOf([[0, 0, 0], [1, 2, 13]]);
  const ev = E.evaluate(B, [[0, 1, 1], [1, 1, 12]]);
  assert.ok(ev, 'turn is legal');
  const byCell = Object.fromEntries(ev.items.map(i => [K(i.r, i.c), i]));
  assert.equal(byCell[K(0, 1)].pts, 1 + 2 + 1, 'x: A (one trait, +3) and y (three traits, +1)');
  assert.equal(byCell[K(1, 1)].pts, 1 + 3, 'y: x (three traits, +1) and z (one trait, +3)');
  assert.equal(ev.pts, 8);
  assert.equal(ev.blocks, 0);
});

ok('scoring: completing a 2x2 block adds +5', () => {
  const B = boardOf([[0, 0, 0], [0, 1, 1], [1, 0, 3]]);
  const ev = E.evaluate(B, [[1, 1, 4]]);
  assert.ok(ev, 'legal');
  assert.equal(ev.blocks, 1);
  assert.equal(ev.pts, 2 * 3 + 5, 'two one-trait neighbours (+3 each) and the block');
});

ok('scoring: a block that is already full before the turn is not counted again', () => {
  // the 2x2 at (0,0) is full before the turn; a tile at (0,2) touches it but completes no new block
  const B = boardOf([[0, 0, 0], [0, 1, 1], [1, 0, 3], [1, 1, 4]]);
  const ev = E.evaluate(B, [[0, 2, 36]]);   // 36 differs from tile 1 in three traits
  assert.ok(ev, 'legal');
  assert.equal(ev.blocks, 0);
  assert.equal(ev.pts, 1, 'only the neighbour at (0,1), three traits apart');
});

ok('play: hand refills from the bag, score and turn pass to the opponent', () => {
  const init = { c0: 0, bag: [9, 10, 11, 12, 13, 14, 15, 16], hands: [[1, 2, 3, 4, 5], [60, 61, 62, 63, 64]], first: 0 };
  const G = E.newGame(init);
  const r = E.play(G, [[0, 1, 1]]);
  assert.ok(r, 'legal');
  assert.equal(G.hands[0].length, 5, 'refilled to 5');
  assert.equal(G.bag.length, 7);
  assert.equal(G.scores[0], 3);
  assert.equal(G.turn, 1);
  assert.equal(G.board.size, 2);
  assert.equal(E.play(G, [[0, 2, 1]]), null, 'a tile not in the hand is rejected');
});

ok('play: a tile the player does not hold is rejected; illegal placement leaves state unchanged', () => {
  const init = { c0: 0, bag: [9, 10, 11], hands: [[2, 3, 4, 6, 7], [60, 61, 62, 63, 64]], first: 0 };
  const G = E.newGame(init);
  const before = JSON.stringify([...G.board.entries()]);
  assert.equal(E.diff(0, 4), 2);
  assert.equal(E.play(G, [[0, 1, 4]]), null, 'tile 4 is held but differs in 2 traits: illegal');
  assert.equal(E.play(G, [[0, 1, 1]]), null, 'tile 1 is not in the hand');
  assert.equal(JSON.stringify([...G.board.entries()]), before);
  assert.equal(G.turn, 0);
});

ok('emptying the hand with the bag empty ends the game with +6', () => {
  const G = E.newGame({ c0: 0, bag: [], hands: [[1], [80]], first: 0 });
  const r = E.play(G, [[0, 1, 1]]);
  assert.ok(r.over);
  assert.equal(G.scores[0], 3 + 6);
  assert.equal(G.winner, 0);
});

ok('four consecutive passes (swaps count as passes) end the game', () => {
  const G = E.newGame({ c0: 0, bag: [9, 10, 11, 12, 13, 14], hands: [[1, 2, 3, 4, 5], [60, 61, 62, 63, 64]], first: 0 });
  E.pass(G); E.pass(G); E.pass(G);
  assert.equal(G.over, false);
  E.swap(G, [G.hands[G.turn][0]]);
  assert.equal(G.over, true, 'fourth consecutive non-placing turn');
  assert.equal(G.winner, -1, 'equal scores is a draw');
});

ok('swap: 1-5 tiles, bag must hold enough tiles', () => {
  const G = E.newGame({ c0: 0, bag: [9, 10], hands: [[1, 2, 3, 4, 5], [60, 61, 62, 63, 64]], first: 0 });
  assert.equal(E.swap(G, [1, 2, 3]), null, 'bag too small');
  assert.ok(E.swap(G, [1, 2]));
  assert.deepEqual(G.hands[0].slice().sort((a, b) => a - b), [3, 4, 5, 9, 10]);
  assert.equal(G.bag.length, 2);
});

// simulate complete games with the AI and check the rules as they go
function playOut(seed, lv0, lv1) {
  const r = rng(seed);
  const eng = TraitsEngine(r);
  const init = eng.deal();
  const G = eng.newGame(init);
  const lvl = [lv0, lv1];
  let turns = 0;
  while (!G.over) {
    assert.ok(++turns < 600, 'game ends');
    const act = eng.choose(G, lvl[G.turn], Date.now() + 800);
    assert.ok(act, 'AI returns an action');
    const res = eng.apply(G, act);
    assert.ok(res, 'AI action is legal: ' + JSON.stringify(act));
    // invariants: 81 unique tiles in total, board adjacency legal, hands within limit
    const all = [...G.bag, ...G.hands[0], ...G.hands[1], ...[...G.board.values()].map(e => e[2])];
    assert.equal(new Set(all).size, 81);
    assert.equal(all.length, 81);
    assert.ok(G.hands[0].length <= 5 && G.hands[1].length <= 5);
    for (const [, [r0, c0, t0]] of G.board) for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const e = G.board.get(K(r0 + dr, c0 + dc));
      if (e) assert.ok([1, 3].includes(eng.diff(t0, e[2])), 'adjacent tiles must differ in 1 or 3 traits');
    }
  }
  // score bookkeeping: each side's points = its placements + bonus for emptying the hand
  for (const p of [0, 1]) {
    const sum = G.acts.filter(a => a.k === 'p' && a.p === p).reduce((s, a) => s + a.pts, 0);
    const bonus = G.scores[p] - sum;
    assert.ok(bonus === 0 || bonus === 6, `bonus must be 0 or 6, got ${bonus}`);
  }
  return G;
}

ok('200 AI-vs-AI games terminate with valid scores', () => {
  const levels = ['easy', 'normal', 'hard'];
  let games = 0, draws = 0;
  for (let i = 0; i < 200; i++) {
    const G = playOut(1000 + i, levels[i % 3], levels[Math.floor(i / 3) % 3]);
    assert.ok(G.over);
    assert.ok(G.scores[0] >= 0 && G.scores[1] >= 0);
    if (G.winner < 0) draws++;
    games++;
  }
  assert.equal(games, 200);
  assert.ok(draws < 200);
});

console.log(`ok: ${n} traits engine checks passed`);
