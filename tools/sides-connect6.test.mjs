// node tools/sides-connect6.test.mjs : online fair-play replay (sidesOf) of web/connect6.html
// The block between the BEGIN/END ENGINE markers holds the engine, the turn rule and sidesOf; it touches no page state.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'connect6.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const G = new Function(src + '\nreturn { sidesOf, E, NN: 361, N: 19 };')();
const { E, NN, N } = G;

let seed = 2024;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };
const at = (r, c) => r * N + c;

// a random game: black places 1 stone, then each turn places 2 (white 2, black 2, ...); colours by turn
function randomGame() {
  const b = E.newBoard(), list = [], colors = [];
  let p = 1, need = 1, placed = 0;
  for (;;) {
    const empty = [];
    for (let s = 0; s < NN; s++) if (!b[s]) empty.push(s);
    const s = empty[Math.floor(rng() * empty.length)];
    list.push(s); colors.push(p); b[s] = p; placed++;
    if (E.win(b, s, p) || !E.empties(b)) break;
    if (placed >= need) { p = -p; need = 2; placed = 0; }
  }
  return { list, colors };
}

ok('legal game from the start returns the colour of every stone', () => {
  // black 1 stone; white 2; black 2
  assert.deepEqual(G.sidesOf([at(9, 9), at(0, 0), at(0, 1), at(5, 5), at(5, 6)]), [1, -1, -1, 1, 1]);
  assert.deepEqual(G.sidesOf([]), []);
  for (let k = 0; k < 10; k++) {
    const g = randomGame();
    assert.deepEqual(G.sidesOf(g.list), g.colors, 'game ' + k);
  }
});

ok('a winning line ends the game: the six-in-a-row is accepted, the next stone is not', () => {
  // black builds row 0 (columns 0-5); white gets only four stones in a row and never six
  const seq = [at(0, 0), at(5, 0), at(5, 1), at(0, 1), at(0, 2), at(5, 2), at(5, 3), at(0, 3), at(0, 4), at(10, 0), at(10, 9), at(0, 5)];
  assert.deepEqual(G.sidesOf(seq), [1, -1, -1, 1, 1, -1, -1, 1, 1, -1, -1, 1]);
  assert.equal(G.sidesOf(seq.concat([at(10, 10)])), null);
});

ok('illegal stone in the middle returns null', () => {
  const g = randomGame();
  const pos = 1 + Math.floor(rng() * (g.list.length - 1));
  assert.equal(G.sidesOf(g.list.slice(0, pos).concat([g.list[0]], g.list.slice(pos))), null, 'occupied point');
  assert.equal(G.sidesOf([at(9, 9), NN]), null);                        // off the board
  assert.equal(G.sidesOf([at(9, 9), -1]), null);                        // negative index
  assert.equal(G.sidesOf([at(9, 9), 2.5]), null);                       // not an integer
  assert.equal(G.sidesOf([at(9, 9), null]), null);
});

ok('state unchanged: input not mutated, repeated calls agree, engine results unchanged', () => {
  const g = randomGame();
  const before = JSON.stringify(g.list);
  const probe = E.newBoard(); probe[at(9, 9)] = 1; probe[at(9, 10)] = -1;
  const probeBefore = Array.from(probe);
  const emptyBefore = E.empties(probe);
  const first = G.sidesOf(g.list), second = G.sidesOf(g.list);
  assert.equal(JSON.stringify(g.list), before);
  assert.deepEqual(first, second);
  assert.deepEqual(Array.from(probe), probeBefore);
  assert.equal(E.empties(probe), emptyBefore);
  // the block is evaluated alone: any reference to a page variable (board, moves, turn, hist...) would throw here
  assert.deepEqual(G.sidesOf([at(9, 9)]), [1]);
});

console.log(`\n${n} tests passed (sides-connect6)`);
