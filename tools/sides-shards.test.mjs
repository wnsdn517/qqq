// Node tests for the online fair-play check of web/shards.html: E.sides(list) (adapter.sides) must replay the whole
// list with the page's own rules, return the colour of each move, return null for any illegal list, and leave the
// caller's state alone.  node tools/sides-shards.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'shards.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.ENGINE = ENGINE;', ctx);
const E = ctx.ENGINE();

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

// helpers: realm-independent copies of results and states (the engine runs in a vm context)
const plain = x => (x === null ? null : JSON.parse(JSON.stringify(x)));
const snap = st => JSON.stringify({ owner: Array.from(st.owner), used: st.used.map(u => Array.from(u)), placed: st.placed,
  left: st.left, turn: st.turn, passes: st.passes, over: st.over, end: st.end, score: st.score, moves: st.moves });
const mv = (p, pi, o, r, c) => ({ p, pi, o, r, c });
const orient0 = pi => E.orientIndex(pi, 0, 0);
const sides = list => plain(E.sides(list));

// a legal opening: P1 mono on its start (3,3), P2 mono on its start (8,8), P1 domino touching its mono
const OPEN = [mv(0, 0, orient0(0), 3, 3), mv(1, 0, orient0(0), 8, 8), mv(0, 1, orient0(1), 3, 4)];

// a random legal game (forced passes applied as the UI does); stops after maxPlacements placements
function randomGame(seed, maxPlacements = Infinity) {
  let s = seed >>> 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const st = E.newGame(), list = [];
  for (;;) {
    E.advance(st);
    if (st.over || list.length >= maxPlacements) return { st, list };
    const ms = E.moves(st, st.turn, false);
    const m = ms[Math.floor(rnd() * ms.length)];
    assert.ok(E.apply(st, m), 'generator move must be legal');
    list.push(mv(m.p, m.pi, m.o, m.r, m.c));
  }
}

ok('empty list is a legal (empty) game', () => {
  assert.deepEqual(sides([]), []);
});

ok('hand-played opening returns the colour of each move', () => {
  assert.deepEqual(sides(OPEN), [0, 1, 0]);
});

ok('every prefix of a random legal game is legal', () => {
  const { list } = randomGame(11);
  assert.ok(list.length > 10, 'game long enough');
  for (let k = 0; k <= list.length; k++) assert.notEqual(sides(list.slice(0, k)), null, `prefix ${k}`);
});

ok('random full games: returned colours equal the side that placed each move (25 games)', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const { list, st } = randomGame(seed);
    assert.ok(st.over, 'game finished');
    const got = sides(list);
    assert.notEqual(got, null, `seed ${seed} rejected`);
    assert.deepEqual(got, list.map(m => m.p), `seed ${seed}`);
  }
});

const reject = (name, list) => ok(name, () => assert.equal(E.sides(list), null));

reject('first placement not covering the start cell', [mv(0, 0, 0, 0, 0)]);
reject('P2 cannot open the game', [mv(1, 0, 0, 8, 8)]);
reject('same side placing twice in a row', [OPEN[0], OPEN[2]]);
reject('placement over an occupied cell', [OPEN[0], mv(1, 0, 0, 3, 3)]);
reject('piece already used by that side (touches own piece)', [OPEN[0], OPEN[1], mv(0, 0, 0, 3, 4)]);
reject('later piece not touching any own piece', [OPEN[0], OPEN[1], mv(0, 1, orient0(1), 0, 0)]);
reject('placement outside the board', [OPEN[0], OPEN[1], mv(0, 1, orient0(1), 11, 11)]);
reject('legal prefix followed by an illegal last move', [...OPEN, mv(1, 0, 0, 0, 0)]);
reject('explicit pass while the side can still place', [OPEN[0], { p: 1, pass: true }]);
reject('non-integer row', [{ ...OPEN[0], r: 3.5 }]);
reject('string colour', [{ ...OPEN[0], p: '0' }]);
reject('piece index out of range', [{ ...OPEN[0], pi: 99 }]);
reject('orientation index out of range', [{ ...OPEN[0], o: 50 }]);
reject('entry that is not an object', [null]);

ok('move after the game ended is rejected', () => {
  const { list, st } = randomGame(5);
  assert.ok(st.over);
  assert.equal(E.sides([...list, mv(0, 0, 0, 0, 0)]), null);
});

ok('a move recorded under the wrong colour is rejected, at every position of a random game', () => {
  const { list } = randomGame(3);
  assert.ok(list.length > 5);
  for (let i = 0; i < list.length; i++) {
    const bad = list.map((m, j) => (j === i ? { ...m, p: 1 - m.p } : m));
    assert.equal(E.sides(bad), null, `flipped colour at move ${i}`);
  }
});

ok('calls leave the caller state and move list untouched', () => {
  const { st, list } = randomGame(7, 10);          // mid-game state
  assert.ok(!st.over && list.length === 10);
  const before = snap(st), listBefore = JSON.stringify(list);
  E.sides(list); E.sides(list.slice(0, 5)); E.sides([...list, mv(0, 0, 0, 0, 0)]); E.sides([{ p: 1, pass: true }]); E.sides(OPEN);
  assert.equal(snap(st), before);
  assert.equal(JSON.stringify(list), listBefore);
  assert.ok(E.moves(st, st.turn, false).length > 0, 'state still playable');
});

console.log(`\n${n} checks passed`);
