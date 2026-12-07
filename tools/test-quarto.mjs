// node tools/test-quarto.mjs : engine unit tests of web/quarto.html
// The block between the BEGIN/END ENGINE markers holds the whole engine (rules, replay, AI); it touches no page state.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'quarto.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const E = new Function(src + '\nreturn ENGINE();')();

let seed = 9001;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

const board = cells => { const b = E.newBoard(); for (const [c, p] of cells) b[c] = p; return b; };
const ALL16 = [...Array(16).keys()];

// random legal play: returns the action list (give = piece, place = 16 + cell); stops at game end
function randomGame(first = 1, variant = false, stopAt = Infinity) {
  const acts = [];
  let S = E.replay(acts, 0, first, variant);
  while (!S.over && acts.length < stopAt) {
    let a;
    if (S.phase === 'give') {
      const pool = ALL16.filter(p => !S.board.includes(p));
      a = pool[Math.floor(rng() * pool.length)];
    } else {
      const empt = ALL16.filter(c => S.board[c] < 0);
      a = 16 + empt[Math.floor(rng() * empt.length)];
    }
    acts.push(a);
    S = E.replay(acts, acts.length, first, variant);
  }
  return { acts, S };
}

ok('row of four tall pieces wins on the row (cells 4..7)', () => {
  const b = board([[4, 1], [5, 3], [6, 5]]); b[7] = 7;
  assert.deepEqual(E.winAt(b, 7, false), [4, 5, 6, 7]);
});

ok('column wins: four pieces sharing "round" down column 2', () => {
  const b = board([[2, 4], [6, 12], [10, 5]]); b[14] = 7;   // 4,12,5,7 all have bit2 round? 5 = 0101 (round yes), 7 = 0111 (round yes), 12 = 1100 (round yes)
  assert.deepEqual(E.winAt(b, 14, false), [2, 6, 10, 14]);
});

ok('main diagonal and anti-diagonal are lines', () => {
  const d = board([[0, 1], [5, 3], [10, 5]]); d[15] = 7;
  assert.deepEqual(E.winAt(d, 15, false), [0, 5, 10, 15]);
  const a = board([[3, 1], [6, 3], [9, 5]]); a[12] = 7;
  assert.deepEqual(E.winAt(a, 12, false), [3, 6, 9, 12]);
});

ok('four pieces sharing only "solid" win (shared absence of an attribute)', () => {
  const b = board([[0, 0], [1, 1], [2, 2]]); b[3] = 4;   // 0,1,2,4 differ in tall/dark/round but all are solid
  assert.ok(E.winAt(b, 3, false));
});

ok('four pieces with no common attribute do not win', () => {
  const b = board([[0, 0], [1, 15], [2, 5]]); b[3] = 10;   // 0, 15, 5, 10 : every bit split 2-2 or mixed
  assert.equal(E.winAt(b, 3, false), null);
});

ok('a line with an empty cell is not a win', () => {
  const b = board([[0, 1], [1, 3], [2, 5]]);
  assert.equal(E.winAt(b, 2, false), null);
});

ok('2x2 square wins only in the variant', () => {
  const b = board([[0, 1], [1, 3], [4, 5]]); b[5] = 7;   // all tall, and no full row/col/diag (cells 0,1,4,5 are not a line)
  assert.equal(E.winAt(b, 5, false), null);
  assert.deepEqual(E.winAt(b, 5, true), [0, 1, 4, 5]);
});

ok('full board without a win is a draw', () => {
  let found = null;
  for (let k = 0; k < 20000 && !found; k++) {
    const g = randomGame(1, false);
    if (g.S.over && g.S.winner === 0) found = g;
  }
  assert.ok(found, 'a drawn random game exists in 20000 tries');
  assert.equal(found.acts.length, 32);   // 16 gives + 16 placements
  assert.equal(found.S.board.filter(v => v >= 0).length, 16);
});

ok('the first action is a give; after a give the receiver places', () => {
  const S0 = E.replay([], 0, 1, false);
  assert.equal(S0.phase, 'give');
  assert.equal(S0.turn, 1);
  assert.equal(E.legal(S0, 16), false);          // no placement before a piece is given
  assert.equal(E.legal(S0, 3), true);
  const S1 = E.replay([3], 1, 1, false);
  assert.equal(S1.phase, 'place');
  assert.equal(S1.turn, -1);
  assert.equal(S1.held, 3);
  assert.equal(E.legal(S1, 3), false);          // the piece in hand is not on the board
  assert.equal(E.legal(S1, 16), true);
  const S2 = E.replay([3, 16], 2, 1, false);
  assert.equal(S2.phase, 'give');
  assert.equal(S2.turn, -1);                     // the placer now hands over, and holds the turn until the give
  assert.equal(E.legal(S2, 3), false);           // a piece on the board cannot be given again
});

ok('replay of random games: every action is legal when played, the game ends', () => {
  for (let k = 0; k < 60; k++) {
    const first = rng() < 0.5 ? 1 : -1, variant = rng() < 0.5;
    const g = randomGame(first, variant);
    for (let i = 0; i < g.acts.length; i++) {
      const S = E.replay(g.acts, i, first, variant);
      assert.ok(E.legal(S, g.acts[i]), `action ${i} legal`);
    }
    assert.ok(g.S.over, 'game ended');
    if (g.S.winner) assert.ok(g.S.win && g.S.win.includes(g.S.last), 'winning line contains the last cell');
  }
});

ok('AI takes an immediate win when one exists (easy, normal, hard)', () => {
  // tall pieces 1,3,5 on row 0; tall 7 given: cell 3 wins
  const b = board([[0, 1], [1, 3], [2, 5]]);
  for (const level of ['easy', 'normal', 'hard']) {
    for (let k = 0; k < 5; k++) {
      const r = E.decide({ board: b, held: 7, level, variant: false, time: 300, rng });
      assert.equal(r.cell, 3, level + ' placed on the winning cell');
    }
  }
});

ok('AI never hands over an immediate-win piece when a safe one exists (normal, hard)', () => {
  let checked = 0;
  for (let k = 0; k < 40; k++) {
    const g = randomGame(1, false, 10 + Math.floor(rng() * 10));   // mid-game states
    const S = g.S;
    if (S.over || S.phase !== 'give') continue;
    const pool = ALL16.filter(p => !S.board.includes(p)).reduce((m, p) => m | (1 << p), 0);
    const wp = E.winningPieces(S.board, pool, false);
    const safe = pool & ~wp;
    if (!safe) continue;
    for (const level of ['normal', 'hard']) {
      const r = E.decide({ board: S.board, held: -1, level, variant: false, time: 200, rng });
      assert.ok(((safe >> r.give) & 1) === 1, `${level} gave piece ${r.give}, which wins for the opponent`);
      checked++;
    }
  }
  assert.ok(checked > 10, 'enough positions checked: ' + checked);
});

ok('AI placement answer is a legal cell and a legal give (hard, mid-game)', () => {
  for (let k = 0; k < 6; k++) {
    const g = randomGame(1, false, 6 + k * 2);
    const S = g.S;
    if (S.over || S.phase !== 'place') continue;
    const r = E.decide({ board: S.board, held: S.held, level: 'hard', variant: false, time: 300, rng });
    assert.equal(S.board[r.cell], -1, 'cell empty');
    if (r.give >= 0) {
      const after = E.replay([...g.acts, 16 + r.cell], g.acts.length + 1, 1, false);
      assert.ok(!after.over, 'give follows a non-final placement');
      assert.ok(E.legal(after, r.give), 'give is a legal piece');
    }
  }
});

ok('easy AI never places on a taken cell', () => {
  for (let k = 0; k < 50; k++) {
    const b = board([[0, 1], [5, 2]]);
    const r = E.decide({ board: b, held: 9, level: 'easy', variant: false, rng });
    assert.ok(b[r.cell] < 0);
  }
});

console.log(`\n${n} tests passed`);
