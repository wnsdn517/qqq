// node tools/sides-domineering.test.mjs : online fair-play replay (sidesOf) of web/domineering.html
// The block between the BEGIN/END ENGINE markers holds the engine and sidesOf; it touches no page state.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'domineering.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const G = new Function(src + '\nreturn { sidesOf, E };')();
const { E } = G;

let seed = 99;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };
const sq = (row, col) => row * 8 + col;   // cell index used by the page

// a random game with the engine's own move list; vertical (1) and horizontal (-1) alternate, no passes
function randomGame() {
  const b = E.newBoard(), list = [], colors = [];
  let p = 1;
  for (;;) {
    const moves = E.moves(b, p);
    if (!moves.length) break;
    const m = moves[Math.floor(rng() * moves.length)];
    E.place(b, m[0], m[1], p);
    list.push(m); colors.push(p);
    p = -p;
    if (!E.count(b, p)) break;   // side to move has no placement left: the game is over
  }
  return { list, colors, board: b, next: p };
}

ok('legal game from the start returns the colour of every placement', () => {
  // vertical at a1-a2, horizontal at b1-c1 ...
  assert.deepEqual(G.sidesOf([[sq(0, 0), sq(1, 0)], [sq(0, 1), sq(0, 2)], [sq(3, 3), sq(4, 3)]]), [1, -1, 1]);
  assert.deepEqual(G.sidesOf([]), []);
  for (let k = 0; k < 25; k++) {
    const g = randomGame();
    assert.deepEqual(G.sidesOf(g.list), g.colors, 'game ' + k);
  }
});

ok('illegal placement in the middle returns null', () => {
  assert.equal(G.sidesOf([[sq(0, 0), sq(1, 0)], [sq(1, 0), sq(2, 0)]]), null);   // overlaps the first domino
  assert.equal(G.sidesOf([[sq(0, 0), sq(0, 2)]]), null);                         // not adjacent
  assert.equal(G.sidesOf([[sq(0, 7), sq(0, 8)]]), null);                         // off the board
  assert.equal(G.sidesOf([[sq(0, 0), sq(1, 0)], [sq(1, 0), sq(1, 1)]]), null);   // vertical cell reused horizontally
  assert.equal(G.sidesOf([[sq(0, 7), sq(0, 6)]]), null);                         // wrong direction for vertical/horizontal
  assert.equal(G.sidesOf([[0.5, 8]]), null);                                     // not an integer
  for (let k = 0; k < 8; k++) {
    const g = randomGame();
    if (g.list.length < 2) continue;
    const pos = 1 + Math.floor(rng() * (g.list.length - 1));
    const bad = g.list.slice(0, pos).concat([g.list[0]], g.list.slice(pos));    // first domino placed again
    assert.equal(G.sidesOf(bad), null, 'repeat at ' + pos);
  }
});

ok('no placement is accepted after the game has ended', () => {
  let checked = 0;
  for (let k = 0; k < 200 && checked < 10; k++) {
    const g = randomGame();
    // a placement that is legal on the final board for either side is still refused once the game is over
    let extra = null;
    for (const q of [1, -1]) { const m = E.moves(g.board, q)[0]; if (m) { extra = m; break; } }
    if (!extra) continue;
    assert.equal(G.sidesOf(g.list.concat([extra])), null, 'after end, game ' + k);
    checked++;
  }
  assert.ok(checked > 0, 'no finished game with a spare placement was generated');
});

ok('state unchanged: input not mutated, repeated calls agree, engine results unchanged', () => {
  const g = randomGame();
  const before = JSON.stringify(g.list);
  const probe = E.newBoard(); E.place(probe, sq(2, 2), sq(3, 2), 1);
  const probeBefore = Array.from(probe);
  const movesBefore = JSON.stringify(E.moves(probe, -1));
  const first = G.sidesOf(g.list), second = G.sidesOf(g.list);
  assert.equal(JSON.stringify(g.list), before);
  assert.deepEqual(first, second);
  assert.deepEqual(Array.from(probe), probeBefore);
  assert.equal(JSON.stringify(E.moves(probe, -1)), movesBefore);
  // the block is evaluated alone: any reference to a page variable (board, moves, turn, hist...) would throw here
  assert.deepEqual(G.sidesOf([[sq(0, 0), sq(1, 0)]]), [1]);
});

console.log(`\n${n} tests passed (sides-domineering)`);
