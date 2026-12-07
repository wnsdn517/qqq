// Node tests for the online adapter of web/tower.html (wire moves, sides()):  node tools/test-tower-online.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tower.html'), 'utf8');
const engine = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(engine + '\nthis.TOWER = TOWER;', ctx);
const T = ctx.TOWER;

// the online block is cut out of the page itself, so the tests run the code that ships
const onl = html.split('// BEGIN ONLINE SIDES')[1].split('// END ONLINE SIDES')[0];
const { wireMove, onlineSides } = new Function('TOWER', onl + '\nreturn { wireMove, onlineSides };')(T);

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

// seeded PRNG so the games are the same on every run
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; }

// play a random legal game with the engine only; returns the wire list and the side that made each move
function randomGame(seed, maxPlies = 400) {
  const r = rng(seed), list = [], sides = [];
  let s = T.newState();
  while (!s.over && list.length < maxPlies) {
    if (s.phase === 'place') {
      const free = T.places(s);
      const c = free[Math.floor(r() * free.length)];
      list.push({ p: c }); sides.push(s.turn);
      s = T.place(s, c);
    } else {
      const ts = T.turns(s);
      if (!ts.length) break;
      const mv = ts[Math.floor(r() * ts.length)];
      list.push({ w: mv.wi, t: mv.to, b: mv.build }); sides.push(s.turn);
      s = T.settle(T.apply(s, mv));
    }
  }
  return { list, sides, over: s.over, reason: s.reason };
}

// the first legal turn of the side to move in a state, as a wire move
const firstTurn = s => { const mv = T.turns(s)[0]; return { w: mv.wi, t: mv.to, b: mv.build }; };
// a state after the four placements (player 0 holds workers 0,1; player 1 holds 2,3)
const placed = () => { let s = T.newState(); for (const c of [0, 24, 2, 22]) s = T.place(s, c); return s; };

ok('legal game: every random game of the engine is accepted, with the side that moved each time', () => {
  let wins = 0, stuck = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = randomGame(seed);
    assert.deepEqual(onlineSides(g.list), g.sides, `seed ${seed}`);
    if (g.reason === 'win') wins++;
    if (g.reason === 'stuck') stuck++;
  }
  assert.ok(wins > 0, 'at least one game ends by a win');
  console.log(`     (40 games: ${wins} won by a step to level 3, ${stuck} ended with no legal turn)`);
});

ok('legal game: placements are 0,0,1,1 then turns alternate; empty list is accepted', () => {
  const g = randomGame(7, 12);
  assert.deepEqual(g.sides.slice(0, 4), [0, 0, 1, 1]);
  assert.deepEqual(onlineSides([]), []);
});

ok('legal game: wire moves survive JSON (the wire format)', () => {
  const g = randomGame(3);
  const back = JSON.parse(JSON.stringify(g.list));
  assert.deepEqual(back, g.list);
  assert.deepEqual(onlineSides(back), g.sides);
});

ok('illegal: placing on an occupied cell, off the board, or a non-integer', () => {
  assert.equal(onlineSides([{ p: 5 }, { p: 5 }]), null);
  assert.equal(onlineSides([{ p: 25 }]), null);
  assert.equal(onlineSides([{ p: -1 }]), null);
  assert.equal(onlineSides([{ p: 1.5 }]), null);
  assert.equal(onlineSides([{ p: '3' }]), null);
});

ok('illegal: a turn during placement, or a placement during play', () => {
  assert.equal(onlineSides([{ w: 0, t: 1, b: 2 }]), null);
  const g = randomGame(5, 4);            // four placements
  assert.equal(onlineSides([...g.list, { p: 3 }]), null);
});

ok('illegal: moving a worker of the other side (side to move only)', () => {
  const base = [{ p: 0 }, { p: 24 }, { p: 2 }, { p: 22 }];
  // side 0 to move: worker 2 belongs to side 1
  assert.equal(onlineSides([...base, { w: 2, t: 7, b: 6 }]), null);
  // a legal turn of side 0 is accepted; then side 1 may move workers 2,3 only
  const s = placed();
  const mine = firstTurn(s);
  assert.deepEqual(onlineSides([...base, mine]), [0, 0, 1, 1, 0]);
  assert.equal(onlineSides([...base, mine, { w: 0, t: 1, b: 2 }]), null);
});

ok('illegal: a step that is not a neighbour, or onto an occupied cell', () => {
  const base = [{ p: 0 }, { p: 24 }, { p: 2 }, { p: 22 }];
  assert.equal(onlineSides([...base, { w: 0, t: 12, b: 0 }]), null);   // worker 0 on cell 0 cannot reach 12
  assert.equal(onlineSides([...base, { w: 0, t: 2, b: 1 }]), null);    // cell 2 holds an enemy worker
});

ok('illegal: a build on a cell that is not next to the worker, or a missing build', () => {
  const base = [{ p: 0 }, { p: 24 }, { p: 2 }, { p: 22 }];
  const s = placed();
  const mv = T.turns(s)[0];
  const far = [...Array(25).keys()].find(c => c !== mv.wi && !T.NB[mv.to].includes(c) && c !== mv.to && !(s.w.includes(c)));
  assert.equal(onlineSides([...base, { w: mv.wi, t: mv.to, b: far }]), null);
  assert.equal(onlineSides([...base, { w: mv.wi, t: mv.to }]), null);
});

ok('illegal: a build onto a dome', () => {
  const s = placed();
  s.d[1] = 1;                            // cell 1 is a dome: nothing may be built there
  const mv = T.turns(s).find(m => T.NB[m.to].includes(1) && !m.win && m.build !== 1);
  assert.ok(mv, 'a move next to cell 1 exists');
  assert.equal(wireMove(s, { w: mv.wi, t: mv.to, b: 1 }), null);
});

ok('illegal: climbing two levels at once', () => {
  // worker 0 on level 0 next to a level-2 cell: the step is refused
  const s = T.newState();
  s.phase = 'play'; s.placed = 4; s.turn = 0;
  s.w.set([12, 0, 24, 22]);
  s.h[13] = 2;
  assert.equal(wireMove(s, { w: 0, t: 13, b: 12 }), null);
  s.h[13] = 1;
  assert.ok(wireMove(s, { w: 0, t: 13, b: 14 }));
});

ok('illegal: a win step without the build, a build claimed on a win step, or moves after the game is over', () => {
  // worker 0 on level 2 next to a free level-3 cell
  const s = T.newState();
  s.phase = 'play'; s.placed = 4; s.turn = 0;
  s.w.set([12, 0, 24, 22]);
  s.h[12] = 2; s.h[13] = 3; s.h[11] = 1;
  assert.ok(wireMove(s, { w: 0, t: 13, b: -1 }), 'the winning step is legal');
  assert.equal(wireMove(s, { w: 0, t: 13, b: 11 }), null);
  // a real game that ends with a win: nothing is accepted after it
  const g = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(seed => randomGame(seed)).find(x => x.reason === 'win');
  assert.ok(g, 'a won game among the first seeds');
  assert.equal(onlineSides([...g.list, firstTurn(placed())]), null);
  assert.equal(onlineSides([...g.list, { p: 0 }]), null);
});

ok('malformed moves are refused without throwing', () => {
  for (const bad of [null, 3, 'p0', [0, 1, 2], {}, { w: 0, t: 1 }, { w: '0', t: 1, b: 2 }, { w: 0.5, t: 1, b: 2 }]) {
    assert.equal(onlineSides([bad]), null, JSON.stringify(bad));
  }
});

ok('a list with one illegal move anywhere is refused as a whole', () => {
  const g = randomGame(11, 30);
  const broken = g.list.slice(); broken[15] = { w: 9, t: 9, b: 9 };
  assert.equal(onlineSides(broken), null);
  assert.deepEqual(onlineSides(g.list), g.sides);
});

console.log(`\n${n} tests passed`);
