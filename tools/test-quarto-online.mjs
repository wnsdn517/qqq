// node tools/test-quarto-online.mjs : Online adapter.sides() for web/quarto.html (engine and sides() cut out of the page)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'quarto.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const E = new Function(src + '\nreturn ENGINE();')();

// sides() takes the page's gameFirst and gameVariant as its scope
const sStart = html.indexOf('  sides(list) {');
const sEnd = html.indexOf('  // online mode: the room', sStart);
assert.ok(sStart > 0 && sEnd > sStart, 'sides() not found in web/quarto.html');
const makeSides = new Function('E', 'gameFirst', 'gameVariant', 'return {' + html.slice(sStart, sEnd) + '};');

let seed = 4242;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const ALL16 = [...Array(16).keys()];
const pick = xs => xs[Math.floor(rng() * xs.length)];

// random legal play from a first giver; returns the action list (give = piece 0..15, place = 16 + cell) and whether it ended
function randomGame(first, variant) {
  const acts = [];
  let S = E.replay(acts, 0, first, variant);
  while (!S.over) {
    const a = S.phase === 'give'
      ? pick(ALL16.filter(p => !S.board.includes(p)))
      : 16 + pick(ALL16.filter(c => S.board[c] < 0));
    acts.push(a);
    S = E.replay(acts, acts.length, first, variant);
  }
  return acts;
}
// who makes action i: the giver hands the piece, the receiver places it and hands the next piece back,
// so the sides go first, second, second, first, first, second, ... (pairs of a give and a place)
const expectedSides = (n, first) => Array.from({ length: n }, (_, i) => ([0, 3].includes(i % 4) ? first : -first));
const clone = x => JSON.parse(JSON.stringify(x));

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

T('legal full games (both first givers, variant on and off): every action accepted with the right side', () => {
  for (let g = 0; g < 300; g++) {
    const first = g % 2 ? 1 : -1, variant = g % 3 === 0;
    const sides = makeSides(E, first, variant);
    const acts = randomGame(first, variant);
    assert.ok(acts.length >= 7, 'game too short: ' + acts.length);
    assert.equal(E.replay(acts, acts.length, first, variant).over, true);
    assert.deepEqual(sides.sides(acts), expectedSides(acts.length, first), 'game ' + g);
  }
});

T('empty list is a valid (empty) game; the list is not changed', () => {
  const sides = makeSides(E, 1, false);
  assert.deepEqual(sides.sides([]), []);
  const acts = randomGame(1, false);
  const copy = clone(acts);
  sides.sides(acts);
  assert.deepEqual(acts, copy);
});

T('illegal action in the middle returns null (a piece already placed, a cell already taken)', () => {
  const sides = makeSides(E, 1, false);
  for (let g = 0; g < 100; g++) {
    const acts = randomGame(1, false);
    const k = Math.floor(rng() * (acts.length - 1));
    const S = E.replay(acts, k, 1, false);
    // the action at k must be a give (even k) or a place (odd k): take a piece or a cell that is already used
    const bad = k % 2 === 0 ? pick(ALL16.filter(p => S.board.includes(p))) : 16 + pick(ALL16.filter(c => S.board[c] >= 0));
    const list = acts.slice(0, k).concat([bad], acts.slice(k + 1));
    assert.equal(sides.sides(list), null, 'game ' + g + ' at ' + k);
  }
});

T('out-of-range, wrong-kind and non-integer actions return null', () => {
  const sides = makeSides(E, 1, false);
  assert.equal(sides.sides([16]), null, 'place before any give');
  assert.equal(sides.sides([3, 3]), null, 'the same piece given twice');
  assert.equal(sides.sides([-1]), null, 'negative piece');
  assert.equal(sides.sides([32]), null, 'give out of range');
  assert.equal(sides.sides([0, 15]), null, 'a give where a place is due');
  assert.equal(sides.sides([0, 40]), null, 'place out of range');
  assert.equal(sides.sides(['0']), null, 'not a number');
  assert.equal(sides.sides([1.5]), null, 'not an integer');
  assert.equal(sides.sides([null]), null, 'null');
});

T('actions after the game is over return null', () => {
  const sides = makeSides(E, -1, false);
  const acts = randomGame(-1, false);
  assert.ok(sides.sides(acts));
  assert.equal(sides.sides(acts.concat([0])), null);
});

T('a place on a taken cell returns null; the valid prefix alone is still accepted', () => {
  const sides = makeSides(E, 1, false);
  const acts = [0, 16 + 5, 1, 16 + 5];   // the second place hits a cell already used
  assert.equal(sides.sides(acts), null);
  assert.deepEqual(sides.sides([0, 16 + 5]), [1, -1]);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + '\n' + (e.stack || e)); }
}
console.log(failed ? `${failed} failed` : `all ${tests.length} passed`);
process.exit(failed ? 1 : 0);
