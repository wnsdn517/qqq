// node scripts/yut_test.mjs : rules and AI tests for web/yut.html (engine only, no DOM)
import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../web/yut.html', import.meta.url), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const make = new Function(src + '; return YutGame;')();
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const eq = (a, b, m) => assert.deepEqual(a, b, m);
const F = 99;
let n = 0; const ok = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL:', name); throw e; } };
const G = make(lcg(1));

// forward paths
ok('ring', () => { eq(G.fwd(0, 1), [1]); eq(G.fwd(0, 5), [1, 2, 3, 4, 5]); eq(G.fwd(3, 2), [4, 5]); eq(G.fwd(8, 3), [9, 10, 11]); eq(G.fwd(15, 5), [16, 17, 18, 19, F]); });
ok('finish', () => { eq(G.fwd(19, 1), [F]); eq(G.fwd(18, 5), [19, F]); eq(G.fwd(17, 3), [18, 19, F]); eq(G.fwd(28, 2), [F]); });
ok('shortcut at corner 5', () => { eq(G.fwd(5, 1), [20]); eq(G.fwd(5, 3), [20, 21, 22]); eq(G.fwd(5, 4), [20, 21, 22, 23]); eq(G.fwd(5, 5), [20, 21, 22, 23, 24]); eq(G.fwd(24, 2), [15, 16]); });
ok('shortcut at corner 10 and centre', () => { eq(G.fwd(10, 3), [25, 26, 22]); eq(G.fwd(10, 5), [25, 26, 22, 27, 28]); eq(G.fwd(22, 1), [27]); eq(G.fwd(22, 3), [27, 28, F]); eq(G.fwd(26, 2), [22, 27]); eq(G.fwd(21, 2), [22, 23]); });
ok('passing a corner keeps the ring', () => { eq(G.fwd(4, 2), [5, 6]); eq(G.fwd(9, 2), [10, 11]); eq(G.fwd(14, 2), [15, 16]); });

function fresh(o = {}) { const g = make(lcg(7)); g.start({ n: o.n || 2, pieces: o.pieces || 4, backdo: o.backdo ?? true }); return g; }
function put(g, p, i, pos, hist) { const x = g.state.pieces[p][i]; x.pos = pos; x.hist = hist || []; x.fin = false; }
function give(g, ...vs) { g.state.pool = vs; g.state.left = 0; }

ok('throw values', () => {
  const g = fresh();
  assert.equal(g.valueOf([true, false, false, false]), -1);
  assert.equal(g.valueOf([false, true, false, false]), 1);
  assert.equal(g.valueOf([true, true, false, false]), 2);
  assert.equal(g.valueOf([true, true, true, false]), 3);
  assert.equal(g.valueOf([true, true, true, true]), 4);
  assert.equal(g.valueOf([false, false, false, false]), 5);
  const h = fresh({ backdo: false }); assert.equal(h.valueOf([true, false, false, false]), 1);
});
ok('throw odds', () => {
  const g = make(lcg(3)); g.start({ n: 2, pieces: 4, backdo: true }); const c = {}; const N = 200000;
  for (let i = 0; i < N; i++) { const v = g.valueOf(g.roll()); c[v] = (c[v] || 0) + 1; }
  assert.ok(Math.abs(c[2] / N - 0.3456) < 0.01 && Math.abs(c[5] / N - 0.0256) < 0.005 && Math.abs(c[-1] / N - 0.0384) < 0.005);
});
ok('backdo at the start: a waiting piece cannot use it, the throw is forfeited', () => {
  const g = fresh(); const r = g.applyThrow(-1);
  assert.ok(r.ended); assert.equal(g.state.turn, 1); eq(g.state.pool, []);
  assert.equal(g.state.left, 1);
});
ok('backdo on the board goes one step back, to the start from node 1', () => {
  const g = fresh(); put(g, 0, 0, 1, [0]); give(g, -1);
  const ms = g.legalMoves(); assert.equal(ms.length, 1); assert.equal(ms[0].dest, 0);
  g.move(-1, 1); const x = g.state.pieces[0][0]; assert.equal(x.pos, 0); eq(x.hist, []); assert.equal(x.fin, false);
  assert.equal(g.waitCount(0), 4); assert.equal(g.state.turn, 1);
});
ok('backdo retraces the real path (diagonal, centre)', () => {
  const g = fresh();
  put(g, 0, 0, 5, [0, 1, 2, 3, 4]); g.state.pool = [2]; g.state.left = 0; g.move(2, 5);
  assert.equal(g.state.pieces[0][0].pos, 21); eq(g.state.pieces[0][0].hist, [0, 1, 2, 3, 4, 5, 20]);
  g.state.turn = 0; g.state.pool = [-1]; g.state.left = 0; g.move(-1, 21);
  assert.equal(g.state.pieces[0][0].pos, 20);
  put(g, 0, 0, 22, [0, 1, 2, 3, 4, 5, 20, 21]); g.state.turn = 0; g.state.pool = [-1]; g.state.left = 0; g.move(-1, 22);
  assert.equal(g.state.pieces[0][0].pos, 21);
  put(g, 0, 0, 15, [0, 1, 2, 3, 4, 5, 20, 21, 22, 23, 24]); g.state.turn = 0; g.state.pool = [-1]; g.state.left = 0; g.move(-1, 15);
  assert.equal(g.state.pieces[0][0].pos, 24);
});
ok('entering a waiting piece moves just one', () => {
  const g = fresh(); give(g, 3); g.move(3, 0);
  assert.equal(g.waitCount(0), 3); assert.equal(g.state.pieces[0].filter(x => x.pos === 3).length, 1);
});
ok('stacking: own pieces move together', () => {
  const g = fresh(); put(g, 0, 0, 3, [0, 1, 2]); put(g, 0, 1, 5, [0, 1, 2, 3, 4]);
  give(g, 2, 3); const r = g.move(2, 3);   // 3 -> 5
  assert.equal(r.stacked, 1); const a = g.state.pieces[0];
  assert.equal(a[0].pos, 5); assert.equal(a[1].pos, 5); eq(a[0].hist, a[1].hist);
  g.state.turn = 0; g.state.left = 0;
  const gs = g.groupsOf(g.state.pieces, 0); assert.equal(gs.find(x => x.node === 5).ids.length, 2);
  g.move(3, 5);   // both go 5 -> 20, 21, 22
  assert.equal(a[0].pos, 22); assert.equal(a[1].pos, 22);
});
ok('capture sends the opponent home and grants an extra throw', () => {
  const g = fresh(); put(g, 0, 0, 3, [0, 1, 2]); put(g, 1, 0, 6, [0, 1, 2, 3, 4, 5]); put(g, 1, 1, 6, [0, 1, 2, 3, 4, 5]);
  give(g, 3); const r = g.move(3, 3);
  eq(r.captured, [{ p: 1, n: 2 }]); assert.ok(r.extra); assert.equal(g.state.left, 1); assert.equal(g.state.turn, 0);
  assert.equal(g.state.pieces[1][0].pos, 0); assert.equal(g.state.pieces[1][1].pos, 0); assert.equal(g.waitCount(1), 4);
  assert.equal(g.state.pieces[0][0].pos, 6);
});
ok('no capture at the start node', () => {
  const g = fresh(); put(g, 0, 0, 1, [0]); put(g, 1, 0, 0); give(g, -1); const r = g.move(-1, 1);
  eq(r.captured, []); assert.equal(g.state.pieces[1][0].pos, 0);
});
ok('passing over an opponent does not capture', () => {
  const g = fresh(); put(g, 0, 0, 3, [0, 1, 2]); put(g, 1, 0, 4, [0, 1, 2, 3]); give(g, 2); const r = g.move(2, 3);
  eq(r.captured, []); assert.equal(g.state.pieces[1][0].pos, 4);
});
ok('yut and mo grant extra throws, banked throws apply in any order', () => {
  const g = fresh(); let r = g.applyThrow(4); assert.ok(r.extra); assert.equal(g.state.left, 1);
  r = g.applyThrow(5); assert.ok(r.extra); assert.equal(g.state.left, 1);
  r = g.applyThrow(2); assert.equal(g.state.left, 0); eq(g.state.pool, [4, 5, 2]);
  g.move(2, 0);                                        // enters at node 2
  g.move(5, 2);                                        // the same piece, 2 + 5 = 7
  assert.ok(g.state.pieces[0].some(x => x.pos === 7));
  assert.equal(g.state.turn, 0); g.move(4, 0); assert.equal(g.state.turn, 1);
});
ok('finishing: exact or past the start point', () => {
  const g = fresh(); put(g, 0, 0, 18, []); put(g, 0, 1, 19, []); give(g, 5, 1);
  let r = g.move(5, 18); assert.ok(r.fin); assert.equal(g.finCount(0), 1);
  r = g.move(1, 19); assert.equal(g.finCount(0), 2);
});
ok('win ends the game', () => {
  const g = fresh({ pieces: 2 }); g.state.pieces[0][0].fin = true; put(g, 0, 1, 19, []); give(g, 1);
  const r = g.move(1, 19); assert.ok(r.won); assert.equal(g.state.phase, 'over'); assert.equal(g.state.winner, 0);
});
ok('AI prefers a capture and a finish', () => {
  const g = fresh(); put(g, 0, 0, 3, [0, 1, 2]); put(g, 0, 1, 12, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); put(g, 1, 0, 6, [0, 1, 2, 3, 4, 5]);
  give(g, 3, 1); const a = g.aiPick('hard'); assert.equal(a.v, 3); assert.equal(a.from, 3);
  const h = fresh(); put(h, 0, 0, 19, []); put(h, 0, 1, 2, [0, 1]); give(h, 1, 2); const b = h.aiPick('hard'); assert.equal(b.from, 19);
});

// full games: AI vs AI at several sizes and levels
function playOut(seed, np, pieces, backdo, levels) {
  const g = make(lcg(seed)); g.start({ n: np, pieces, backdo });
  const S = g.state; let steps = 0;
  while (S.phase === 'play') {
    if (++steps > 20000) throw new Error('game did not finish, seed ' + seed);
    if (S.left > 0) { g.applyThrow(g.valueOf(g.roll())); continue; }
    const a = g.aiPick(levels[S.turn % levels.length]);
    assert.ok(a, 'a playable move must exist when nothing is left to throw');
    g.move(a.v, a.from);
    for (let p = 0; p < np; p++) assert.equal(S.pieces[p].length, pieces);
  }
  assert.ok(S.winner >= 0 && S.pieces[S.winner].every(x => x.fin));
  return steps;
}
let games = 0, maxSteps = 0; const wins = { easy: 0, hard: 0 };
for (let i = 0; i < 300; i++) {
  const np = 2 + (i % 3), pieces = 2 + (i % 4), bd = i % 5 !== 0;
  const lv = [['easy'], ['normal'], ['hard'], ['hard', 'normal', 'easy', 'hard']][i % 4];
  maxSteps = Math.max(maxSteps, playOut(1000 + i, np, pieces, bd, lv)); games++;
}
// strength: hard (seat 0) vs easy (seat 1), two players, four pieces
for (let i = 0; i < 200; i++) {
  const g = make(lcg(5000 + i)); g.start({ n: 2, pieces: 4, backdo: true }); const S = g.state; let st = 0;
  while (S.phase === 'play' && st++ < 20000) {
    if (S.left > 0) { g.applyThrow(g.valueOf(g.roll())); continue; }
    const a = g.aiPick(S.turn === 0 ? 'hard' : 'easy'); g.move(a.v, a.from);
  }
  wins[S.winner === 0 ? 'hard' : 'easy']++;
}
console.log(`ok: ${n} rule tests, ${games} AI games finished (longest ${maxSteps} steps); hard vs easy ${wins.hard}-${wins.easy}`);
