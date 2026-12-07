// Node tests for the DOM-free engine inside web/rings.html:  node tools/test-rings.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'rings.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.RingsEngine = RingsEngine;', ctx);
const E = ctx.RingsEngine();

// slot = cell * 3 + size (0 small, 1 medium, 2 large); cells: 0 1 2 / 3 4 5 / 6 7 8
const S = 0, M = 1, L = 2;
const slot = (cell, size) => cell * 3 + size;
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
// build a state from [slot, owner] pairs (owner 0 or 1); the turn is given
function stateWith(pairs, turn = 0) {
  const st = E.newGame();
  for (const [s, p] of pairs) st.own[s] = p + 1;
  st.turn = turn;
  return st;
}
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('cell win: small+medium+large of one player in one cell', () => {
  const st = stateWith([[slot(4, S), 0], [slot(4, M), 0]]);
  E.play(st, slot(4, L));
  assert.equal(st.over, true); assert.equal(st.winner, 0); assert.equal(st.win.k, 0);
});

for (const L_ of LINES) {
  for (const z of [S, M, L]) {
    ok(`same size line ${L_} size ${z}`, () => {
      const st = stateWith([[slot(L_[0], z), 0], [slot(L_[1], z), 0]]);
      E.play(st, slot(L_[2], z));
      assert.equal(st.winner, 0); assert.equal(st.win.k, 1);
    });
  }
  ok(`stairs S-M-L along ${L_}`, () => {
    const st = stateWith([[slot(L_[0], S), 0], [slot(L_[1], M), 0]]);
    E.play(st, slot(L_[2], L));
    assert.equal(st.winner, 0); assert.equal(st.win.k, 2);
  });
  ok(`stairs L-M-S along ${L_}`, () => {
    const st = stateWith([[slot(L_[0], L), 0], [slot(L_[1], M), 0]]);
    E.play(st, slot(L_[2], S));
    assert.equal(st.winner, 0); assert.equal(st.win.k, 2);
  });
  ok(`no stairs when the middle is not medium ${L_}`, () => {
    const st = stateWith([[slot(L_[0], M), 0], [slot(L_[1], S), 0]]);
    E.play(st, slot(L_[2], L));
    assert.equal(st.over, false);
  });
  ok(`no win for mixed sizes out of order ${L_}`, () => {
    const st = stateWith([[slot(L_[0], S), 0], [slot(L_[1], L), 0]]);
    E.play(st, slot(L_[2], M));          // S-L-M: no stair (M must be the middle)
    assert.equal(st.over, false);
  });
}
ok('rings of two players do not count together for a line', () => {
  const st = stateWith([[slot(0, M), 0], [slot(1, M), 1]]);
  E.play(st, slot(2, M));
  assert.equal(st.over, false);
});
ok('a line with an opponent ring still wins when the three are yours (no clean-line rule)', () => {
  const st = stateWith([[slot(0, S), 0], [slot(1, S), 0], [slot(5, L), 1]]);
  E.play(st, slot(2, S));
  assert.equal(st.winner, 0);
});

ok('slot exclusivity: a size slot taken by either player cannot be placed again', () => {
  const st = stateWith([[slot(4, M), 1]]);
  const legal = E.legalSlots(st.own, 0);
  assert.equal(legal.includes(slot(4, M)), false);
});
ok('a player with three rings of one size cannot place another of that size', () => {
  const st = stateWith([[slot(0, L), 0], [slot(1, L), 0], [slot(2, L), 0]]);
  const legal = E.legalSlots(st.own, 0);
  for (const s of legal) assert.notEqual(s % 3, L);
});
ok('a cell can hold up to three rings, one per size', () => {
  const st = stateWith([[slot(0, S), 0], [slot(0, M), 1]]);
  const legal = E.legalSlots(st.own, 0);
  assert.ok(legal.includes(slot(0, L)));
  assert.equal(legal.includes(slot(0, S)), false);
});

ok('pass: a player with no rings left passes the turn', () => {
  // P0 owns one ring per cell with three of each size, arranged so that no line is already a win
  let pairs = null;
  for (let tries = 0, seed = 5; !pairs && tries < 100000; tries++) {
    const sizes = [0, 0, 0, 1, 1, 1, 2, 2, 2];
    for (let i = 8; i > 0; i--) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const j = seed % (i + 1); [sizes[i], sizes[j]] = [sizes[j], sizes[i]]; }
    const cand = sizes.map((z, c) => [slot(c, z), 0]);
    if (E.winPat(cand.reduce((m, [sl]) => m | (1 << sl), 0)) < 0) pairs = cand;
  }
  assert.ok(pairs, 'found a quiet arrangement');
  const st = stateWith(pairs, 1);
  const before = st.own.slice();
  E.play(st, E.legalSlots(st.own, 1)[0]);
  assert.equal(st.turn, 1, 'P1 keeps the move');
  assert.equal(st.over, false);
  assert.notDeepEqual(st.own, before);
});
ok('draw: both players out of rings with no win', () => {
  // random playouts: every finished game with no winner must have both players out of rings
  let draws = 0;
  let seed = 3;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let g = 0; g < 2000; g++) {
    const st = E.newGame();
    let guard = 0;
    while (!st.over && guard++ < 100) {
      const legal = E.legalSlots(st.own, st.turn);
      assert.ok(legal.length > 0, 'the mover must have a legal placement');
      E.play(st, legal[Math.floor(rnd() * legal.length)]);
    }
    assert.equal(st.over, true, 'random game ends');
    if (st.winner < 0) {
      draws++;
      assert.equal(E.ringsLeft(st.own, 0), 0); assert.equal(E.ringsLeft(st.own, 1), 0);
    }
  }
  assert.ok(draws >= 0);
});
ok('win checks agree with an independent scan on random playouts', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let g = 0; g < 1000; g++) {
    const st = E.newGame();
    while (!st.over) {
      const legal = E.legalSlots(st.own, st.turn);
      E.play(st, legal[Math.floor(rnd() * legal.length)]);
    }
    if (st.winner >= 0) {
      const p = st.winner + 1;
      const at = (c, z) => st.own[c * 3 + z] === p;
      let found = false;
      for (let c = 0; c < 9; c++) if (at(c, S) && at(c, M) && at(c, L)) found = true;
      for (const Ln of LINES) {
        for (const z of [S, M, L]) if (Ln.every(c => at(c, z))) found = true;
        const [a, m, b] = Ln;
        if (at(m, M) && ((at(a, S) && at(b, L)) || (at(a, L) && at(b, S)))) found = true;
      }
      assert.ok(found, 'engine reported a win that the scan does not see');
    }
  }
});

ok('easy takes an immediate win', () => {
  const st = stateWith([[slot(0, S), 0], [slot(0, M), 0], [slot(4, S), 1]]);
  const r = E.choose(st.own, 0, 'easy', { rand: () => 0.99 });
  assert.equal(r.s, slot(0, L));
  assert.equal(r.how, 'win');
});
ok('easy blocks an immediate opponent win when it does not win itself', () => {
  const st = stateWith([[slot(0, S), 1], [slot(0, M), 1]]);
  const r = E.choose(st.own, 0, 'easy', { rand: () => 0.0 });
  assert.equal(r.s, slot(0, L));
});
for (const lv of ['normal', 'hard']) {
  ok(`${lv} takes an immediate win`, () => {
    const st = stateWith([[slot(0, S), 0], [slot(0, M), 0], [slot(4, S), 1]]);
    const r = E.choose(st.own, 0, lv, { time: 800 });
    assert.equal(r.s, slot(0, L));
  });
  ok(`${lv} blocks an immediate opponent win`, () => {
    // P1 threatens a cell win at cell 0; P0 has nothing that wins at once
    const st = stateWith([[slot(0, S), 1], [slot(0, M), 1], [slot(8, S), 0]]);
    const r = E.choose(st.own, 0, lv, { time: 800 });
    assert.equal(r.s, slot(0, L));
  });
}
ok('hint on the empty board is the centre-medium opening (exact solve)', () => {
  const r = E.choose(E.newGame().own, 0, 'hard', { time: 3000 });
  assert.equal(r.how, 'exact');
  assert.equal(r.s, slot(4, M));
  assert.equal(r.v, 1);
});

console.log(`rings tests: ${n} passed`);
