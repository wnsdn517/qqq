// node tools/sides-gomoku.test.mjs : online fair-play replay (sidesOf) of web/gomoku.html
// The block between the BEGIN/END ENGINE markers holds the engine, its legality rules and sidesOf; it touches no page state.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'gomoku.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const G = new Function(src + '\nreturn { sidesOf, E, NN: 225 };')();
const { E, NN } = G;

let seed = 777;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };
const at = (r, c) => r * 15 + c;   // index used by the page: row * 15 + column

// a random game played with the engine's own legality (online games: restrict = true); colours alternate
function randomGame() {
  const b = E.newBoard(), list = [], colors = [];
  let p = 1;
  for (;;) {
    const cand = [];
    for (let i = 0; i < NN; i++) if (E.legal(b, i, p, true)) cand.push(i);
    if (!cand.length) break;
    const i = cand[Math.floor(rng() * cand.length)];
    list.push(i); colors.push(p); b[i] = p;
    if (E.wins(b, i, p, true) || !b.includes(0)) break;
    p = -p;
    if (!E.anyLegal(b, p, true)) break;
  }
  return { list, colors };
}

ok('legal game from the start returns the colour of every move', () => {
  // black at the centre, white next to it, black extends the row
  assert.deepEqual(G.sidesOf([at(7, 7), at(7, 8), at(8, 7)]), [1, -1, 1]);
  assert.deepEqual(G.sidesOf([]), []);
  for (let k = 0; k < 15; k++) {
    const g = randomGame();
    assert.deepEqual(G.sidesOf(g.list), g.colors, 'game ' + k);
  }
});

ok('illegal move in the middle returns null', () => {
  assert.equal(G.sidesOf([at(7, 7), at(7, 7)]), null);      // occupied point
  assert.equal(G.sidesOf([at(7, 7), at(7, 8), NN]), null);  // off the board
  assert.equal(G.sidesOf([at(7, 7), 1.5]), null);           // not an integer
  for (let k = 0; k < 8; k++) {
    const g = randomGame();
    if (g.list.length < 3) continue;
    const pos = 1 + Math.floor(rng() * (g.list.length - 1));
    const bad = g.list.slice(0, pos).concat([g.list[0]], g.list.slice(pos));   // first stone replayed: occupied
    assert.equal(G.sidesOf(bad), null, 'duplicate at ' + pos);
  }
  // black 3-3 is forbidden with restriction on, legal without it
  // black: (7,5) (7,6) (5,7) (6,7); white far away on row 0. Black (7,7) makes two open threes.
  const seq = [at(7, 5), at(0, 0), at(7, 6), at(0, 1), at(5, 7), at(0, 2), at(6, 7), at(0, 3)];
  const b = E.newBoard();
  seq.forEach((i, k) => { b[i] = k % 2 === 0 ? 1 : -1; });
  assert.equal(E.legal(b, at(7, 7), 1, false), true);
  assert.equal(E.legal(b, at(7, 7), 1, true), false);
  assert.deepEqual(G.sidesOf(seq), [1, -1, 1, -1, 1, -1, 1, -1]);
  assert.equal(G.sidesOf(seq.concat([at(7, 7)])), null);
});

ok('no move is accepted after the game has been won', () => {
  // black five on row 7 (columns 3-7) with a white stone on row 0 between each move
  const seq = [at(7, 3), at(0, 0), at(7, 4), at(0, 1), at(7, 5), at(0, 2), at(7, 6), at(0, 3), at(7, 7)];
  assert.deepEqual(G.sidesOf(seq), [1, -1, 1, -1, 1, -1, 1, -1, 1]);
  assert.equal(G.sidesOf(seq.concat([at(10, 10)])), null);
  assert.equal(G.sidesOf(seq.concat([at(10, 10), at(10, 11)])), null);
});

ok('state unchanged: input not mutated, repeated calls agree, engine results unchanged', () => {
  const g = randomGame();
  const before = JSON.stringify(g.list);
  const probe = E.newBoard(); probe[at(7, 7)] = 1; probe[at(7, 8)] = -1;
  const probeBefore = Array.from(probe);
  const movesBefore = JSON.stringify(E.moves(probe, 1, true));
  const first = G.sidesOf(g.list), second = G.sidesOf(g.list);
  assert.equal(JSON.stringify(g.list), before);
  assert.deepEqual(first, second);
  assert.deepEqual(Array.from(probe), probeBefore);
  assert.equal(JSON.stringify(E.moves(probe, 1, true)), movesBefore);
  // the block is evaluated alone: any reference to a page variable (board, moves, turn, hist...) would throw here
  assert.deepEqual(G.sidesOf([at(7, 7)]), [1]);
});

console.log(`\n${n} tests passed (sides-gomoku)`);
