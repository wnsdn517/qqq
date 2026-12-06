// node tools/sides-fourrow.test.mjs : online fair-play replay (sidesOf) of web/fourrow.html
// The block between the BEGIN/END ENGINE markers holds the engine, the rules helpers and sidesOf; it touches no page state.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'fourrow.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const G = new Function(src + '\nreturn { sidesOf, newBoard, dropRow, legalCols, findWin, C, R };')();

let seed = 4242;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

// a random game played with the page's own helpers (legalCols / dropRow / findWin); colours alternate 1, -1
function randomGame() {
  const b = G.newBoard(), list = [], colors = [];
  let p = 1;
  while (!G.findWin(b) && G.legalCols(b).length) {
    const cols = G.legalCols(b), c = cols[Math.floor(rng() * cols.length)];
    b[c * G.R + G.dropRow(b, c)] = p;
    list.push([c]); colors.push(p); p = -p;
  }
  return { list, colors, board: b };
}

ok('legal game from the start returns the colour of every move', () => {
  assert.deepEqual(G.sidesOf([[3], [3], [4]]), [1, -1, 1]);
  assert.deepEqual(G.sidesOf([]), []);
  for (let k = 0; k < 40; k++) {
    const g = randomGame();
    assert.deepEqual(G.sidesOf(g.list), g.colors, 'game ' + k);
  }
});

ok('illegal move in the middle returns null', () => {
  assert.equal(G.sidesOf([[0], [0], [0], [0], [0], [0], [0]]), null);   // 7th stone into a full column
  assert.equal(G.sidesOf([[2], [2], [0], [0], [0], [0], [0], [0], [0]]), null);   // column 0 filled mid-list, 9th move illegal
  assert.equal(G.sidesOf([[0], [1], [7]]), null);                        // column out of range
  assert.equal(G.sidesOf([[0], [1.5]]), null);                           // not an integer
  assert.equal(G.sidesOf([[0, 1]]), null);                               // wrong shape
  assert.equal(G.sidesOf([[0], 'x']), null);
  for (let k = 0; k < 10; k++) {
    const g = randomGame();
    if (g.list.length < 4) continue;
    const at = 1 + Math.floor(rng() * (g.list.length - 1));
    const bad = g.list.slice(0, at).concat([[7]], g.list.slice(at));    // column 7 never exists
    assert.equal(G.sidesOf(bad), null, 'insert at ' + at);
  }
});

ok('no move is accepted after the game has been won or drawn', () => {
  // black (1) wins vertically in column 0 with its 4th stone
  const won = [[0], [1], [0], [1], [0], [1], [0]];
  assert.deepEqual(G.sidesOf(won), [1, -1, 1, -1, 1, -1, 1]);
  assert.equal(G.sidesOf(won.concat([[2]])), null);
  for (let k = 0; k < 40; k++) {
    const g = randomGame();
    if (!G.findWin(g.board)) continue;   // only finished games
    const extra = G.legalCols(g.board);
    if (!extra.length) continue;
    assert.equal(G.sidesOf(g.list.concat([[extra[0]]])), null, 'after end, game ' + k);
  }
});

ok('state unchanged: input not mutated, repeated calls agree, page globals not used', () => {
  const g = randomGame();
  const before = JSON.stringify(g.list);
  const first = G.sidesOf(g.list), second = G.sidesOf(g.list);
  assert.equal(JSON.stringify(g.list), before);
  assert.deepEqual(first, second);
  // the block is evaluated alone: any reference to a page variable (board, moves, turn, hist...) would throw here
  assert.deepEqual(G.sidesOf([[3]]), [1]);
});

console.log(`\n${n} tests passed (sides-fourrow)`);
