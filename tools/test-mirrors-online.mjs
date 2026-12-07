// Node tests for the online adapter of web/mirrors.html (sides() replays a move list on a scratch engine):  node tools/test-mirrors-online.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'mirrors.html'), 'utf8');
const engine = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(engine + '\nthis.MirrorsGame = MirrorsGame;', ctx);
const GM = ctx.MirrorsGame(() => 0.5);   // the same engine instance the page uses; rng is only used by the AI

// the adapter's sides() method, taken verbatim from the page
const adapterSrc = html.split('Online.mount({')[1].split('  // lobby = the tab')[0];
const sidesSrc = adapterSrc.slice(adapterSrc.indexOf('  sides(list) {'));
const adapter = vm.runInContext('({' + sidesSrc + '})', Object.assign(ctx, { GM }));
// results come from the vm realm: copy them into this realm's arrays
const sides = list => { const r = adapter.sides(list); return r === null ? null : Array.from(r); };

// a legal game by two AI players (deterministic: fixed level, no rng needed beyond the engine's own)
function playGame(maxPly) {
  const moves = []; let st = GM.newGame();
  while (!st.over && moves.length < maxPly) {
    const mv = GM.aiPick(st, 'easy', 50);
    const n = GM.play(st, mv);
    assert.ok(n, 'AI picked an illegal move at ply ' + moves.length);
    moves.push(mv); st = n;
  }
  return { moves, st };
}
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('empty list: no moves, empty side list', () => {
  assert.deepEqual(sides([]), []);
});
ok('legal game is accepted: sides alternate 0,1,0,... and match the engine turn', () => {
  const { moves, st } = playGame(40);
  const wire = JSON.parse(JSON.stringify(moves));   // moves travel as JSON
  const s = sides(wire);
  assert.ok(Array.isArray(s));
  assert.equal(s.length, wire.length);
  s.forEach((side, i) => assert.equal(side, i % 2, 'ply ' + i));
  assert.ok(st.moves.length === wire.length);
});
ok('illegal: a move of the opponent piece first is rejected', () => {
  const st = GM.newGame();
  const enemy = st.cells.findIndex(v => v && GM.pOf(v) === 1 && GM.kOf(v) !== GM.CROWN);
  const to = [enemy - 8, enemy + 8, enemy - 1, enemy + 1].find(j => j >= 0 && j < 64 && st.cells[j] === 0 && Math.abs((j % 8) - (enemy % 8)) <= 1);
  assert.ok(Number.isInteger(to), 'test setup: a free square next to the enemy piece');
  assert.equal(sides([{ t: 'mv', f: enemy, to }]), null);
});
ok('illegal: moving a piece onto an occupied square is rejected', () => {
  const st = GM.newGame();
  const own = st.cells.findIndex(v => v && GM.pOf(v) === 0 && GM.kOf(v) !== GM.CROWN);
  const occupied = st.cells.findIndex(v => v && GM.pOf(v) === 0 && v !== st.cells[own]);
  assert.equal(sides([{ t: 'mv', f: own, to: occupied }]), null);
});
ok('illegal: a rotation of a crown or of an empty cell is rejected', () => {
  const st = GM.newGame();
  const crown = st.cells.findIndex(v => v && GM.pOf(v) === 0 && GM.kOf(v) === GM.CROWN);
  const empty = st.cells.findIndex(v => v === 0);
  assert.equal(sides([{ t: 'rot', i: crown, r: 1 }]), null);
  assert.equal(sides([{ t: 'rot', i: empty, r: 1 }]), null);
});
ok('illegal: a pass is rejected while the side to move has a legal move', () => {
  assert.equal(sides([{ t: 'pass' }]), null);
});
ok('illegal: a bad move later in a legal game makes the whole list null', () => {
  const { moves } = playGame(12);
  const bad = JSON.parse(JSON.stringify(moves));
  bad[bad.length - 1] = { t: 'mv', f: 0, to: 1 };   // not a piece of the side to move in that position
  assert.equal(sides(bad), null);
});
ok('malformed entries are rejected without throwing', () => {
  assert.equal(sides([null]), null);
  assert.equal(sides([42]), null);
  assert.equal(sides([{ t: 'mv', f: 'x', to: 'y' }]), null);
});
ok('no moves after the game is over', () => {
  // play a game to its end; any extra move must be refused
  const { moves, st } = playGame(400);
  if (!st.over) return;   // long games that hit the move cap are not over-ended here
  assert.equal(sides(JSON.parse(JSON.stringify(moves.concat([{ t: 'pass' }])))), null);
});
ok('sides() does not change the engine state it replays', () => {
  const { moves } = playGame(20);
  const a = JSON.stringify(sides(moves)), b = JSON.stringify(sides(moves));
  assert.equal(a, b);
});

console.log(`mirrors online adapter: ${n} tests passed`);
