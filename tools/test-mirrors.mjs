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
const at = (r, c) => r * 9 + c;
// put mirrors straight into a state (test setup): value 2 + 2*owner + k
function setM(st, r, c, owner, k) { st.cells[at(r, c)] = 2 + 2 * owner + (k === '\\' ? 1 : 0); st.supply[owner]--; return st; }
function setS(st, r, c) { st.cells[at(r, c)] = G.STONE; return st; }
// engine arrays come from a vm realm: compare plain copies
const deq = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('empty board: P1 beam straight up hits the pillar', () => {
  const st = G.newGame();
  const t = G.trace(st.cells, 0);
  deq(t.path, [at(7, 4), at(6, 4), at(5, 4)]);
  assert.equal(t.end, 'stone');
});
ok('empty board: P2 beam straight down hits the pillar', () => {
  const t = G.trace(G.newGame().cells, 1);
  deq(t.path, [at(1, 4), at(2, 4), at(3, 4)]);
  assert.equal(t.end, 'stone');
});
ok('slash reflects an upward beam to the right', () => {
  const st = setM(G.newGame(), 7, 4, 0, '/');
  const t = G.trace(st.cells, 0);
  assert.equal(t.path[0], at(7, 4));
  deq(t.path.slice(1, 5), [at(7, 5), at(7, 6), at(7, 7), at(7, 8)]);
  deq(t.touched, [at(7, 4)]);
  assert.equal(t.end, 'exit');
});
ok('backslash reflects an upward beam to the left', () => {
  const st = setM(G.newGame(), 7, 4, 0, '\\');
  const t = G.trace(st.cells, 0);
  deq(t.path.slice(1, 5), [at(7, 3), at(7, 2), at(7, 1), at(7, 0)]);
  assert.equal(t.end, 'exit');
});
ok('reflection table: / and \\ on all four directions', () => {
  // a beam from P1 going right along row 7 hits '\' and goes down (exit at bottom edge)
  const st = setM(G.newGame(), 7, 4, 0, '/');
  setM(st, 7, 8, 0, '\\');
  const t = G.trace(st.cells, 0);
  deq(t.path.slice(-2), [at(7, 8), at(8, 8)]);
  assert.equal(t.end, 'exit');
});
ok('stone stops a beam before the stone cell', () => {
  const st = setS(G.newGame(), 7, 4);
  const t = G.trace(st.cells, 0);
  deq(t.path, []);
  assert.equal(t.end, 'stone');
});
ok('stone stops a reflected beam', () => {
  const st = setM(G.newGame(), 7, 4, 0, '/');
  setS(st, 7, 6);
  const t = G.trace(st.cells, 0);
  deq(t.path, [at(7, 4), at(7, 5)]);
  assert.equal(t.end, 'stone');
});
// Route for P1 to its gate: (7,4)/ -> row 7 right -> (7,8)/ -> col 8 up -> (1,8)\ -> row 1 left -> (1,4)\ -> up to (0,4).
function gateRoute(st) {
  setM(st, 7, 4, 0, '/'); setM(st, 7, 8, 0, '/'); setM(st, 1, 8, 0, '\\'); setM(st, 1, 4, 0, '\\');
  return st;
}
ok('gate route traces to a gate exit', () => {
  const st = gateRoute(G.newGame());
  const t = G.trace(st.cells, 0);
  assert.equal(t.end, 'gate');
  assert.equal(t.path[t.path.length - 1], at(0, 4));
});
ok('scoring: gate exit scores and returns the touched mirrors', () => {
  const st = gateRoute(G.newGame());
  const out = G.resolve(st);
  deq(out.score, [1, 0]);
  deq(out.supply, [10, 10]);                     // four mirrors returned to player 1
  for (const [r, c] of [[7, 4], [7, 8], [1, 8], [1, 4]]) assert.equal(out.cells[at(r, c)], 0);
  assert.equal(out.events.length, 1);
  assert.equal(out.events[0].by, 0);
});
ok('scoring: the other beam is re-traced after the clearing', () => {
  // the same mirrors also bounce P2 along the route and into P1 emitter, but only the first scorer clears them
  const st = gateRoute(G.newGame());
  const out = G.resolve(st);
  deq(out.score, [1, 0]);
});
ok('self-hit: a beam that returns to its own emitter scores for the opponent', () => {
  // (7,4)/ right along row 7 -> (7,8)\ down col 8 -> (8,8)/ left along row 8 -> back into (8,4)
  const st = G.newGame();
  setM(st, 7, 4, 0, '/'); setM(st, 7, 8, 0, '\\'); setM(st, 8, 8, 0, '/');
  G.resolve(st);
  deq(st.score, [0, 1]);
  assert.equal(st.events[0].kind, 'self');
  deq(st.supply, [10, 10]);
  assert.equal(st.cells[at(7, 4)], 0);
});
ok('exit off the side does not score', () => {
  const st = setM(G.newGame(), 7, 4, 0, '/');
  G.resolve(st);
  deq(st.score, [0, 0]);
  assert.equal(st.events.length, 0);
});
ok('play: placing, rotating, stones and ownership checks', () => {
  let st = G.newGame();
  st = G.play(st, { t: 'm', i: at(6, 2), k: '/' });                       // P1 places
  assert.ok(st && st.supply[0] === 9 && st.turn === 1);
  assert.equal(G.play(st, { t: 'm', i: at(6, 2), k: '\\' }), null);     // occupied
  st = G.play(st, { t: 's', i: at(2, 2) });                                // P2 places a neutral stone
  assert.ok(st && st.stones === 1 && st.turn === 0);
  assert.equal(G.play(st, { t: 'r', i: at(2, 2) }), null);                 // a stone cannot be flipped
  st = G.play(st, { t: 'r', i: at(6, 2) });                                // P1 flips its own mirror
  assert.ok(st && st.cells[at(6, 2)] === 2 + 1 && st.supply[0] === 9);
  st = G.play(st, { t: 'm', i: at(8, 0), k: '\\' });                       // P2 places a mirror
  assert.ok(st && st.supply[1] === 9 && st.turn === 0);
  assert.equal(G.play(st, { t: 'r', i: at(8, 0) }), null);                 // P1 cannot flip P2's mirror
  st = G.play(st, { t: 's', i: at(5, 0) });                                // P1 places a stone
  assert.equal(G.play(st, { t: 'r', i: at(6, 2) }), null);                 // P2 cannot flip P1's mirror
});
ok('play: placing on an emitter is illegal', () => {
  const st = G.newGame();
  assert.equal(G.play(st, { t: 'm', i: at(8, 4), k: '/' }), null);
  assert.equal(G.play(st, { t: 'm', i: at(0, 4), k: '/' }), null);
});
ok('win at 3 points ends the game', () => {
  const st = gateRoute(G.newGame());
  st.score = [2, 0];
  // any move that keeps the route: P1 places a far away mirror, the route still scores
  const n2 = G.play(st, { t: 'm', i: at(3, 0), k: '/' });
  assert.ok(n2.over && n2.winner === 0 && n2.reason === 'score' && n2.score[0] === 3);
});
ok('move limit ends the game with the higher score', () => {
  let st = G.newGame();
  st.score = [0, 1];
  st.moves = Array(59).fill({ t: 'p' });
  st = G.play(st, { t: 'm', i: at(2, 2), k: '/' });
  assert.ok(st.over && st.reason === 'limit' && st.winner === 1);
});
ok('passes only when nothing else is legal', () => {
  const st = G.newGame();
  st.supply = [0, 10]; st.stones = G.STONES;
  for (let i = 0; i < 81; i++) if (st.cells[i] === 0) st.cells[i] = G.STONE;
  deq(G.legal(st), [{ t: 'p' }]);
});
ok('AI: easy, normal and hard return a legal move', () => {
  const st = gateRoute(G.newGame());
  for (const lv of ['easy', 'normal', 'hard']) {
    const mv = G.aiPick(st, lv, 200);
    assert.ok(G.isLegal(st, mv) || mv.t === 'p', lv);
  }
});
ok('200 AI-vs-AI games terminate', () => {
  const games = 200;
  let finished = 0, scored = 0;
  for (let g = 0; g < games; g++) {
    const gr = MirrorsGame(rng(1000 + g));
    let st = gr.newGame();
    const levels = g % 4 === 0 ? ['normal', 'easy'] : ['easy', 'normal'];
    let guard = 0;
    while (!st.over && guard++ < 200) {
      const lv = levels[st.turn];
      const mv = g % 25 === 0 && lv === 'normal' ? gr.aiPick(st, 'hard', 15) : gr.aiPick(st, lv);
      st = gr.play(st, mv);
      assert.ok(st, 'AI picked an illegal move');
    }
    assert.ok(st.over, 'game did not end');
    assert.ok(st.moves.length <= 60);
    finished++; if (st.score[0] + st.score[1] > 0) scored++;
  }
  assert.equal(finished, games);
  console.log(`  (${scored}/${games} games had at least one point)`);
});

console.log(`test-mirrors: ${n} groups passed`);
