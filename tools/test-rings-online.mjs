// Node tests for the online adapter's replay check (RingsEngine.sides) inside web/rings.html:  node tools/test-rings-online.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'rings.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.RingsEngine = RingsEngine;', ctx);
const E0 = ctx.RingsEngine();
// arrays built inside the vm realm fail deepStrictEqual against this realm's arrays: copy them out
const host = x => (x === null ? null : Array.from(x));
const E = { ...E0, sides: l => host(E0.sides(l)), newGame: E0.newGame, legalSlots: E0.legalSlots, play: E0.play };

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

// deterministic PRNG (mulberry32) so failures reproduce
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// play a random legal game with the engine itself; returns the slot list and the side that made each move
function randomGame(seed) {
  const r = rng(seed), st = E.newGame(), moves = [], who = [];
  while (!st.over) {
    const legal = E.legalSlots(st.own, st.turn);
    assert.ok(legal.length > 0, 'the mover always has a legal ring while the game is running');
    const s = legal[Math.floor(r() * legal.length)];
    who.push(st.turn); moves.push(s); E.play(st, s);
  }
  return { moves, who, st };
}

ok('a legal full game is accepted and each move is attributed to its mover', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { moves, who } = randomGame(seed);
    assert.deepEqual(E.sides(moves), who, `seed ${seed}`);
    // every prefix of a legal game is legal too
    for (let k = 0; k <= moves.length; k += 3) assert.notEqual(E.sides(moves.slice(0, k)), null, `seed ${seed} prefix ${k}`);
  }
});

ok('the empty list is a legal (empty) replay', () => {
  assert.deepEqual(E.sides([]), []);
});

ok('a move on an occupied slot is rejected', () => {
  assert.equal(E.sides([13, 13]), null);
  const { moves } = randomGame(7);
  assert.equal(E.sides([...moves.slice(0, 4), moves[0]]), null);
});

ok('a fourth ring of one size for the same player is rejected', () => {
  // p0 (even moves) places three smalls in cells 0, 1, 5 and p1 places mediums in cells 8, 7, 3:
  // no line or cell completes, so the position stays open. p0's fourth small (slot 12, cell 4) must be refused,
  // while a large ring in the same cell (slot 14) is fine.
  const seq = [0, 25, 3, 22, 15, 10];   // p0 S c0, p1 M c8, p0 S c1, p1 M c7, p0 S c5, p1 M c3
  assert.deepEqual(E.sides(seq), [0, 1, 0, 1, 0, 1]);
  assert.equal(E.sides([...seq, 12]), null);
  assert.deepEqual(E.sides([...seq, 14]), [0, 1, 0, 1, 0, 1, 0]);
});

ok('a move after the game ended is rejected', () => {
  const { moves } = randomGame(11);
  assert.notEqual(E.sides(moves), null);
  assert.equal(E.sides([...moves, 0]), null);
});

ok('non-integer or out-of-range slots are rejected', () => {
  for (const bad of [[1.5], [27], [-1], ['3'], [null], [[1, 2]]]) assert.equal(E.sides(bad), null, JSON.stringify(bad));
});

ok('sides() does not touch a caller state (it builds its own)', () => {
  const live = E.newGame(); E.play(live, 4);
  const before = JSON.stringify(live);
  E.sides([0, 1, 2, 3]);
  assert.equal(JSON.stringify(live), before);
});

console.log(`rings online tests: ${n} passed`);
