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
// board coordinates are (x = column, y = row); index = y * 8 + x. Row 0 is the top edge.
const at = (x, y) => y * 8 + x;
const plain = a => JSON.parse(JSON.stringify(a));
// cell codes: blocker 1 + p, crown 3 + p, mirror 5 + 2p + k (k 0 '/', 1 '\')
const BLK = p => 1 + p, CROWN = p => 3 + p, MIR = (p, k) => 5 + 2 * p + k;
function blank(turn = 0) {
  const st = G.newGame();
  st.cells.fill(0);
  st.turn = turn; st.moves = []; st.over = false; st.winner = -1; st.reason = '';
  st.beams = [G.trace(st.cells, 0), G.trace(st.cells, 1)];
  return st;
}
function put(st, x, y, v) { st.cells[at(x, y)] = v; st.beams = [G.trace(st.cells, 0), G.trace(st.cells, 1)]; return st; }
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('setup: layout is the same under a 180 degree turn with colours swapped', () => {
  const s = G.newGame();
  for (let i = 0; i < 64; i++) {
    const a = s.cells[i], b = s.cells[63 - i];
    if (!a) { assert.equal(b, 0, 'cell ' + i); continue; }
    let want;
    if (a === BLK(0) || a === BLK(1)) want = BLK(1 - (a - 1));
    else if (a === CROWN(0) || a === CROWN(1)) want = CROWN(1 - (a - 3));
    else want = MIR(1 - ((a - 5) >> 1), (a - 5) & 1);
    assert.equal(b, want, 'cell ' + i);
  }
});
ok('setup: no beam reaches a crown before the first move', () => {
  const s = G.newGame();
  assert.equal(s.beams[0].hit, -1); assert.equal(s.beams[1].hit, -1);
});
ok('empty board: P1 laser fires straight up and leaves the top edge', () => {
  const t = G.trace(blank().cells, 0);
  assert.deepEqual(plain(t.path), [at(3, 6), at(3, 5), at(3, 4), at(3, 3), at(3, 2), at(3, 1), at(3, 0)]);
  assert.equal(t.end, 'exit');
});
ok('mirror /: an upward beam turns right', () => {
  const st = put(blank(), 3, 3, MIR(0, 0));
  const t = G.trace(st.cells, 0);
  assert.equal(t.end, 'exit');
  assert.ok(t.path.includes(at(4, 3)) && t.path.includes(at(7, 3)), 'east along row 3');
  assert.ok(!t.path.includes(at(3, 2)), 'does not continue up');
});
ok('mirror \\: an upward beam turns left', () => {
  const st = put(blank(), 3, 3, MIR(0, 1));
  const t = G.trace(st.cells, 0);
  assert.ok(t.path.includes(at(2, 3)) && t.path.includes(at(0, 3)), 'west along row 3');
});
ok('blocker stops a beam on the stone', () => {
  const st = put(blank(), 3, 4, BLK(0));
  const t = G.trace(st.cells, 0);
  assert.equal(t.end, 'block'); assert.equal(t.stop, at(3, 4)); assert.equal(t.hit, -1);
});
ok('crown hit reports the owner of the crown', () => {
  const st = put(blank(), 3, 2, CROWN(1));
  const t = G.trace(st.cells, 0);
  assert.equal(t.end, 'crown'); assert.equal(t.hit, 1);
});
ok('a move that opens the line onto the other crown wins for the mover', () => {
  // P1 blocker at (3,5) blocks P1 laser; P2 crown at (3,2). Stepping the blocker aside lets the beam reach it.
  const st = put(put(blank(0), 3, 5, BLK(0)), 3, 2, CROWN(1));
  const after = G.play(st, { t: 'mv', f: at(3, 5), to: at(4, 5) });
  assert.ok(after, 'legal');
  assert.equal(after.over, true); assert.equal(after.winner, 0); assert.equal(after.reason, 'crown');
});
ok('a move that exposes your own crown loses', () => {
  // P1 crown at (4,5) sits on P2 laser column; P1 blocker at (4,3) shields it. Moving the blocker sideways exposes it.
  const st = put(put(blank(0), 4, 5, CROWN(0)), 4, 3, BLK(0));
  const after = G.play(st, { t: 'mv', f: at(4, 3), to: at(3, 3) });
  assert.ok(after, 'legal');
  assert.equal(after.over, true); assert.equal(after.winner, 1); assert.equal(after.reason, 'exposed');
});
ok('a quiet move keeps the game going', () => {
  const st = put(put(blank(0), 6, 6, CROWN(0)), 2, 6, BLK(0));
  const after = G.play(st, { t: 'mv', f: at(2, 6), to: at(2, 5) });
  assert.equal(after.over, false);
  assert.equal(after.turn, 1);
});
ok('rotation flips your mirror and is refused for anything else', () => {
  const st = put(blank(0), 3, 3, MIR(0, 0));
  assert.equal(G.play(st, { t: 'rot', i: at(3, 3) }).cells[at(3, 3)], MIR(0, 1));
  assert.equal(G.play(put(blank(0), 3, 3, MIR(1, 0)), { t: 'rot', i: at(3, 3) }), null, 'opponent mirror');
  assert.equal(G.play(st, { t: 'pass' }), null, 'pass while moves exist');
});
ok('lasers and occupied cells are not move targets', () => {
  const st = blank(0);
  const laser = at(3, 7);
  const onto = G.legal(put(blank(0), 3, 6, BLK(0))).filter(m => m.t === 'mv' && m.to === laser);
  assert.equal(onto.length, 0);
  const onOther = G.legal(put(put(blank(0), 3, 6, BLK(0)), 2, 6, BLK(1))).filter(m => m.t === 'mv' && m.to === at(2, 6));
  assert.equal(onOther.length, 0);
});
ok('120 moves without a hit ends by beam distance (tie is a draw)', () => {
  let s = blank(0);
  for (let k = 0; k < 400 && !s.over; k++) s = G.play(s, G.legal(s)[0]);
  assert.ok(s.over, 'game ended');
  assert.ok(s.reason === 'limit' || s.reason === 'crown' || s.reason === 'exposed', s.reason);
  if (s.reason === 'limit') assert.ok([0, 1, 2].includes(s.winner));
});
ok('AI returns a legal move at every level', () => {
  const s = G.newGame();
  for (const lv of ['easy', 'normal', 'hard']) assert.ok(G.isLegal(s, G.aiPick(s, lv, 300)), lv);
});
ok('AI finds the winning move when one exists', () => {
  const st = put(put(blank(0), 3, 5, BLK(0)), 3, 2, CROWN(1));
  for (const lv of ['normal', 'hard']) {
    const mv = G.aiPick(st, lv, 800);
    assert.equal(G.play(st, mv).winner, 0, lv + ' should take the win');
  }
});

console.log(`mirrors engine: ${n} tests passed`);
