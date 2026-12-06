// node tools/sides-reversi.test.mjs : Online adapter.sides() for web/reversi.html (engine and sides() cut out of the page)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'reversi.html'), 'utf8');
const engineStart = html.indexOf('function ENGINE() {');
const engineEnd = html.indexOf('const E = ENGINE();', engineStart);
assert.ok(engineStart > 0 && engineEnd > engineStart, 'engine markers not found in web/reversi.html');
const ENGINE = new Function(html.slice(engineStart, engineEnd) + '; return ENGINE;')();
const E = ENGINE();

const sidesStart = html.indexOf('  sides(list) {');
const sidesEnd = html.indexOf('  // lobby = the tab was opened', sidesStart);
assert.ok(sidesStart > 0 && sidesEnd > sidesStart, 'sides() not found in web/reversi.html');
const A = new Function('E', 'return {' + html.slice(sidesStart, sidesEnd) + '};')(E);

let seed = 99;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// the page's own turn logic (advance): pass when the side to move has no move
function legalSquares(b, t) { return E.moves(b, t); }
// a random game from the start; returns squares, colours, and the final board
function randomGame() {
  const b = E.newBoard(), squares = [], colours = []; let t = 1;
  for (;;) {
    if (!legalSquares(b, t).length) { t = -t; if (!legalSquares(b, t).length) break; }
    const ms = legalSquares(b, t);
    const s = ms[Math.floor(rng() * ms.length)];
    squares.push(s); colours.push(t); E.make(b, s, t); t = -t;
  }
  return { squares, colours, board: b };
}
// a square that is not a legal move in the position after squares[0..k) (passes applied as in the page)
function illegalAt(squares, k) {
  const b = E.newBoard(); let t = 1;
  for (let i = 0; i < k; i++) {
    if (!legalSquares(b, t).length) t = -t;
    E.make(b, squares[i], t); t = -t;
  }
  if (!legalSquares(b, t).length) t = -t;
  const ok = new Set(legalSquares(b, t));
  for (const s of E.SQ) if (!ok.has(s)) return s;
  throw new Error('no illegal square');
}
const clone = x => JSON.parse(JSON.stringify(x));

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

T('legal game from the start: colours match the page turn order', () => {
  const { squares, colours } = randomGame();
  assert.ok(squares.length >= 20, 'game too short: ' + squares.length);
  assert.deepEqual(A.sides(squares), colours);
  assert.equal(colours[0], 1);
  assert.deepEqual(A.sides([]), []);
});

T('a game with a pass: the passing side is skipped, the colours still follow the page', () => {
  let found = null;
  for (let i = 0; i < 2000 && !found; i++) {
    const g = randomGame();
    for (let j = 1; j < g.colours.length; j++) if (g.colours[j] === g.colours[j - 1]) { found = g; break; }
  }
  assert.ok(found, 'no game with a pass in 2000 random games');
  assert.deepEqual(A.sides(found.squares), found.colours);
});

T('illegal move in the middle returns null', () => {
  const { squares } = randomGame();
  for (const k of [1, 6, 15, 30]) {
    if (k >= squares.length) continue;
    const bad = squares.slice(0, k).concat([illegalAt(squares, k)], squares.slice(k + 1));
    assert.equal(A.sides(bad), null, 'k=' + k);
  }
  assert.equal(A.sides([44]), null, 'occupied start square');
  assert.equal(A.sides(['37']), null, 'not a number');
  assert.equal(A.sides([0]), null, 'not a board square');
});

T('moves after the game is over return null', () => {
  const { squares, board } = randomGame();
  assert.equal(legalSquares(board, 1).length + legalSquares(board, -1).length, 0, 'random game did not end');
  assert.equal(A.sides(squares.concat([E.SQ[0]])), null);
});

T('state is unchanged after a call (page board, input list)', () => {
  const { squares } = randomGame();
  // the page's own board, partly played
  const page = E.newBoard(); let t = 1;
  for (const s of squares.slice(0, 10)) {
    if (!legalSquares(page, t).length) t = -t;
    E.make(page, s, t); t = -t;
  }
  const snap = JSON.stringify([...page]), turnSnap = t;
  const listBefore = JSON.stringify(squares);
  const first = A.sides(squares);
  A.sides(squares.slice(0, 5)); A.sides([...squares.slice(0, 3), illegalAt(squares, 3)]);
  assert.equal(JSON.stringify([...page]), snap, 'page board changed');
  assert.equal(t, turnSnap);
  assert.equal(JSON.stringify(squares), listBefore, 'input list changed');
  assert.deepEqual(A.sides(squares), first, 'repeat call differs');
  // the page's own move generation still sees the page's position
  assert.deepEqual(legalSquares(page, t), E.moves(clone(page), t));
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} tests passed`);
process.exitCode = failed ? 1 : 0;
