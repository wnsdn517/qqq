// Node tests for the DOM-free engine inside web/mirrors.html:  node tools/test-mirrors.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'mirrors.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.MirrorsGame = MirrorsGame;', ctx);
const { MirrorsGame } = ctx;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const G = MirrorsGame(rng(1));
const { CROWN, DOUBLE, SINGLE, GUARD } = G;
// board coordinates are (x = column, y = row); index = y * 8 + x. Row 0 is the top edge.
const at = (x, y) => y * 8 + x;
const plain = a => JSON.parse(JSON.stringify(a));
// edges: 0 N, 1 E, 2 S, 3 W. Cell codes come from G.pack(owner, kind, orientation).
const PK = (p, k, o) => G.pack(p, k, o);
function blank(turn = 0) {
  const st = G.newGame();
  st.cells.fill(0); st.turn = turn; st.moves = []; st.over = false; st.winner = -1; st.reason = ''; st.shot = null; st.gone = null;
  st.hs = [];
  return st;
}
function put(st, x, y, v) { st.cells[at(x, y)] = v; return st; }
// a position with a crown for each side far from the beams, so that quiet moves do not end the game
function quiet(turn = 0) { return put(put(blank(turn), 0, 6, PK(0, CROWN, 0)), 7, 1, PK(1, CROWN, 0)); }
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('setup: layout is the same under a 180 degree turn with colours swapped', () => {
  const s = G.newGame();
  for (let i = 0; i < 64; i++) {
    const a = s.cells[i], b = s.cells[63 - i];
    if (!a) { assert.equal(b, 0, 'cell ' + i); continue; }
    const p = G.pOf(a), k = G.kOf(a), o = G.oOf(a);
    const want = PK(1 - p, k, k === DOUBLE ? o : (o + 2) & 3);
    assert.equal(b, want, 'cell ' + i);
  }
});
ok('setup: each side has one crown, two guards, two double and three single mirrors', () => {
  const s = G.newGame();
  for (const p of [0, 1]) {
    const kinds = s.cells.filter(v => v && G.pOf(v) === p).map(v => G.kOf(v));
    assert.equal(kinds.filter(k => k === CROWN).length, 1);
    assert.equal(kinds.filter(k => k === GUARD).length, 2);
    assert.equal(kinds.filter(k => k === DOUBLE).length, 2);
    assert.equal(kinds.filter(k => k === SINGLE).length, 3);
  }
});
ok('setup: no piece sits on an emitter and no beam kills or hits a crown before the first move', () => {
  const s = G.newGame();
  assert.equal(s.cells[G.EMIT[0]], 0); assert.equal(s.cells[G.EMIT[1]], 0);
  for (const p of [0, 1]) { const t = G.trace(s.cells, p); assert.equal(t.hit, -1); assert.equal(t.kill, -1); }
});
ok('empty board: P1 emitter fires straight up and leaves the top edge', () => {
  const t = G.trace(blank().cells, 0);
  assert.deepEqual(plain(t.path), [at(3, 6), at(3, 5), at(3, 4), at(3, 3), at(3, 2), at(3, 1), at(3, 0)]);
  assert.equal(t.end, 'exit'); assert.equal(t.stop, -1);
});
ok('single mirror: beam coming from the south turns east on its reflecting corner', () => {
  // corner {S, E} is orientation 1
  const t = G.trace(put(blank(), 3, 3, PK(0, SINGLE, 1)).cells, 0);
  assert.equal(t.end, 'exit');
  assert.ok(t.path.includes(at(4, 3)) && t.path.includes(at(7, 3)), 'east along row 3');
  assert.ok(!t.path.includes(at(3, 2)), 'does not continue north');
});
ok('single mirror: the other face destroys the piece', () => {
  // corner {N, E} (orientation 0) does not reflect a beam coming from the south
  const st = put(blank(), 3, 3, PK(0, SINGLE, 0));
  const t = G.trace(st.cells, 0);
  assert.equal(t.end, 'destroy'); assert.equal(t.kill, at(3, 3));
  assert.equal(t.path[t.path.length - 1], at(3, 3));
});
ok('double mirror: reflects a beam on both faces and is never destroyed', () => {
  // orientation 0 is the \ mirror: a beam from the south goes west; orientation 1 (/) sends it east
  assert.equal(G.trace(put(blank(), 3, 3, PK(0, DOUBLE, 0)).cells, 0).path.includes(at(2, 3)), true);
  assert.equal(G.trace(put(blank(), 3, 3, PK(0, DOUBLE, 1)).cells, 0).path.includes(at(4, 3)), true);
  assert.equal(G.trace(put(blank(), 3, 3, PK(0, DOUBLE, 0)).cells, 0).kill, -1);
});
ok('guard: the front face absorbs the beam, a side destroys', () => {
  // beam from the south: front S (orientation 2) absorbs, front N (0) is a side for it and is destroyed
  const front = G.trace(put(blank(), 3, 3, PK(0, GUARD, 2)).cells, 0);
  assert.equal(front.end, 'absorb'); assert.equal(front.kill, -1);
  const side = G.trace(put(blank(), 3, 3, PK(0, GUARD, 0)).cells, 0);
  assert.equal(side.end, 'destroy'); assert.equal(side.kill, at(3, 3));
});
ok('crown: the beam stops there and reports its owner', () => {
  const t = G.trace(put(blank(), 3, 2, PK(1, CROWN, 0)).cells, 0);
  assert.equal(t.end, 'crown'); assert.equal(t.hit, 1); assert.equal(t.stop, at(3, 2));
});
ok('a move whose shot hits the enemy crown wins for the mover', () => {
  // P1 double mirror at (3,5) sends the north beam east along row 5 into P2 crown at (6,5)? Put P0 single there instead.
  const st = put(put(quiet(0), 3, 5, PK(0, SINGLE, 1)), 6, 5, PK(1, CROWN, 0));
  const after = G.play(st, { t: 'mv', f: at(0, 6), to: at(1, 6) });
  assert.ok(after, 'legal');
  assert.equal(after.over, true); assert.equal(after.winner, 0); assert.equal(after.reason, 'crown');
});
ok('a move whose shot hits your own crown loses', () => {
  // the single mirror at (3,5) reflects the shot east into P0's own crown at (6,5)
  const st = put(put(quiet(0), 3, 5, PK(0, SINGLE, 1)), 6, 5, PK(0, CROWN, 0));
  const after = G.play(st, { t: 'mv', f: at(0, 6), to: at(1, 6) });
  assert.equal(after.over, true); assert.equal(after.winner, 1); assert.equal(after.reason, 'self');
});
ok('only the mover fires: after your move the shot is yours, from your emitter', () => {
  // P1 double mirror on column 4 would send P1's own shot back; it must not fire on P0's turn
  const st = put(quiet(0), 4, 3, PK(1, DOUBLE, 0));
  const after = G.play(st, { t: 'mv', f: at(0, 6), to: at(1, 6) });
  assert.deepEqual(plain(after.shot), plain(G.trace(after.cells, 0)));
  assert.equal(after.over, false);
});
ok('a move that destroys a piece removes it and shows it as gone', () => {
  const st = put(put(quiet(0), 3, 3, PK(0, GUARD, 0)), 6, 0, PK(1, CROWN, 0));
  const after = G.play(st, { t: 'mv', f: at(0, 6), to: at(1, 6) });
  assert.equal(after.cells[at(3, 3)], 0, 'guard removed by own shot');
  assert.equal(after.gone.i, at(3, 3));
  assert.equal(after.over, false);
});
ok('a quiet move keeps the game going and passes the turn', () => {
  const after = G.play(quiet(0), { t: 'mv', f: at(0, 6), to: at(1, 6) });
  assert.equal(after.over, false); assert.equal(after.turn, 1);
});
ok('rotation: double turns once, single and guard turn both ways, crown never', () => {
  const d = put(quiet(0), 1, 3, PK(0, DOUBLE, 0));
  assert.equal(G.play(d, { t: 'rot', i: at(1, 3), r: 1 }).cells[at(1, 3)], PK(0, DOUBLE, 1));
  assert.equal(G.legal(d).filter(m => m.t === 'rot' && m.i === at(1, 3)).length, 1);
  const s = put(quiet(0), 1, 3, PK(0, SINGLE, 0));
  assert.equal(G.play(s, { t: 'rot', i: at(1, 3), r: 3 }).cells[at(1, 3)], PK(0, SINGLE, 3));
  assert.equal(G.legal(s).filter(m => m.t === 'rot' && m.i === at(1, 3)).length, 2);
  assert.equal(G.legal(quiet(0)).filter(m => m.t === 'rot').length, 0);
});
ok('moves may not enter an emitter or an occupied cell', () => {
  const st = put(put(quiet(0), 3, 6, PK(0, GUARD, 0)), 2, 6, PK(1, GUARD, 0));
  const mvs = G.legal(st).filter(m => m.t === 'mv');
  assert.equal(mvs.some(m => m.to === G.EMIT[0]), false, 'emitter');
  assert.equal(mvs.some(m => m.f === at(3, 6) && m.to === at(2, 6)), false, 'occupied by the opponent');
});
ok('repeating a position three times is a draw', () => {
  const seq = [
    { t: 'mv', f: at(0, 6), to: at(1, 6) }, { t: 'mv', f: at(7, 1), to: at(6, 1) },
    { t: 'mv', f: at(1, 6), to: at(0, 6) }, { t: 'mv', f: at(6, 1), to: at(7, 1) },
  ];
  let s = quiet(0);
  for (let k = 0; k < 12 && !s.over; k++) { s = G.play(s, seq[k % 4]); assert.ok(s, 'legal at ply ' + k); }
  assert.equal(s.over, true);
  assert.equal(s.winner, 2); assert.equal(s.reason, 'repeat');
});
ok('AI returns a legal move at every level', () => {
  const s = G.newGame();
  for (const lv of ['easy', 'normal', 'hard']) assert.ok(G.isLegal(s, G.aiPick(s, lv, 300)), lv);
});
ok('AI finds the winning shot when one exists', () => {
  const st = put(put(quiet(0), 3, 5, PK(0, SINGLE, 1)), 6, 5, PK(1, CROWN, 0));
  for (const lv of ['normal', 'hard']) {
    const mv = G.aiPick(st, lv, 800);
    assert.equal(G.play(st, mv).winner, 0, lv + ' should take the win');
  }
});

console.log(`mirrors engine: ${n} tests passed`);
