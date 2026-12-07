// Rules tests for the 윷놀이 engine in web/yut.html (node, no deps). Usage: node tools/yut-engine-test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'yut.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const YutGame = new Function(`${src}; return YutGame;`)();

let seed = 7;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const newGame = (o = {}) => { const G = YutGame(rng); G.start({ n: 2, pieces: 4, backdo: true, ...o }); return G; };
const piece = (pos, hist = [], fin = false) => ({ pos, hist, fin });
const FIN = 99;
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok  ' + name); }

// plans of player p's group standing on node, for throw v
function plansAt(G, node, v, p = 0) {
  const pl = G.state.pieces;
  const g = G.groupsOf(pl, p).find(x => x.node === node);
  return g ? G.planOn(pl, p, g, v) : [];
}
const dests = (G, node, v, p) => plansAt(G, node, v, p).map(m => m.dest).sort((a, b) => a - b);
const place = (G, p, positions) => { G.state.pieces[p] = positions.map(x => (typeof x === 'number' ? piece(x) : piece(x.pos, x.hist, x.fin))); };

test('throw odds are those of fair sticks (도 3/16, 빽도 1/16, 개 6/16, 걸 4/16, 윷 1/16, 모 1/16)', () => {
  const G = newGame(), N = 400000, cnt = {};
  for (let i = 0; i < N; i++) { const v = G.valueOf(G.roll()); cnt[v] = (cnt[v] || 0) + 1; }
  const want = { 1: 3 / 16, '-1': 1 / 16, 2: 6 / 16, 3: 4 / 16, 4: 1 / 16, 5: 1 / 16 };
  for (const k of Object.keys(want)) assert.ok(Math.abs((cnt[k] || 0) / N - want[k]) < 0.004, `value ${k}: ${(cnt[k] || 0) / N}`);
  assert.equal(cnt[0], undefined);
});

test('without 빽도 the marked stick alone counts as 도', () => {
  const G = newGame({ backdo: false }), N = 200000; let one = 0;
  for (let i = 0; i < N; i++) { const v = G.valueOf(G.roll()); assert.ok(v !== -1); if (v === 1) one++; }
  assert.ok(Math.abs(one / N - 4 / 16) < 0.005);
});

test('REM table equals the shortest route to finish from every node', () => {
  const G = newGame();
  for (let n = 0; n < 29; n++) {
    let best = null;
    for (let v = 1; v <= 30 && best === null; v++) {
      if (G.routes(n, v).some(p => p[p.length - 1] === FIN && p.length === v)) best = v;
    }
    if (n === 0) assert.equal(G.rem(0), 20);
    else assert.equal(G.rem(n), best, `node ${n}`);
  }
});

test('a piece on a corner may take the shortcut or keep to the ring', () => {
  const G = newGame();
  place(G, 0, [5]);
  G.state.pool = [1]; G.state.left = 0;
  assert.deepEqual(dests(G, 5, 1), [6, 20]);
  place(G, 0, [10]);
  assert.deepEqual(dests(G, 10, 1), [11, 25]);
});

test('passing a corner in mid-move never diverts', () => {
  const G = newGame();
  place(G, 0, [4]);
  assert.deepEqual(dests(G, 4, 2), [6]);
});

test('the centre offers both exits, 23 toward 15 and 27 toward 0', () => {
  const G = newGame();
  place(G, 0, [22]);
  assert.deepEqual(dests(G, 22, 1), [23, 27]);
  assert.deepEqual(dests(G, 22, 2), [24, 28]);
  place(G, 0, [21]);
  assert.deepEqual(dests(G, 21, 1), [22]);
  assert.deepEqual(dests(G, 21, 2), [23, 27]);
});

test('from corner 5 a 5 lands on the ring or on either centre branch; a 6 can also finish', () => {
  const G = newGame();
  place(G, 0, [5]);
  assert.deepEqual(dests(G, 5, 5), [10, 24, 28]);
  assert.deepEqual(dests(G, 5, 6), [11, 15, FIN]);
});

test('overshooting the start finishes the piece', () => {
  const G = newGame();
  place(G, 0, [15]);
  assert.deepEqual(dests(G, 15, 5), [FIN]);
  assert.deepEqual(dests(G, 15, 4), [19]);
  place(G, 0, [19]);
  assert.deepEqual(dests(G, 19, 1), [FIN]);
  assert.deepEqual(dests(G, 19, 3), [FIN]);
});

test('빽도 steps back along the route actually taken', () => {
  const G = newGame();
  place(G, 0, [{ pos: 21, hist: [5, 20] }]);
  assert.deepEqual(plansAt(G, 21, -1).map(m => m.dest), [20]);
  place(G, 0, [{ pos: 20, hist: [5] }]);
  assert.deepEqual(plansAt(G, 20, -1).map(m => m.dest), [5]);
  place(G, 0, [{ pos: 1, hist: [0] }]);
  assert.deepEqual(plansAt(G, 1, -1).map(m => m.dest), [0]);
  place(G, 0, [0]);
  assert.deepEqual(plansAt(G, 0, -1), []);
});

test('a capture sends the opponent home and gives another throw', () => {
  const G = newGame();
  place(G, 0, [1]); place(G, 1, [3]);
  Object.assign(G.state, { turn: 0, pool: [2], left: 0 });
  const r = G.move(2, 1);
  assert.equal(r.captured.length, 1);
  assert.equal(G.state.pieces[1][0].pos, 0);
  assert.equal(G.state.left, 1);
});

test('landing on an own piece stacks; the stack moves as one', () => {
  const G = newGame();
  place(G, 0, [1, 3]);
  Object.assign(G.state, { turn: 0, pool: [2], left: 0 });
  const r = G.move(2, 1);
  assert.equal(r.stacked, 1);
  assert.equal(G.state.pieces[0][0].pos, 3);
  assert.equal(G.state.pieces[0][1].pos, 3);
  assert.equal(G.state.turn, 1);
});

test('윷 and 모 give another throw; 도 does not', () => {
  const G = newGame();
  G.applyThrow(4);
  assert.equal(G.state.left, 1);
  const H = newGame();
  H.applyThrow(1);
  assert.equal(H.state.left, 0);
});

test('a throw with no legal move passes the turn and discards the pool', () => {
  const G = newGame();
  Object.assign(G.state, { turn: 0, left: 1, pool: [] });
  const r = G.applyThrow(-1);
  assert.equal(r.ended, true);
  assert.equal(G.state.turn, 1);
  assert.deepEqual(G.state.pool, []);
});

test('the last piece home wins', () => {
  const G = newGame();
  place(G, 0, [0, 0, 0, 19]);
  G.state.pieces[0].forEach((x, i) => { if (i < 3) Object.assign(x, { fin: true, pos: 0 }); });
  Object.assign(G.state, { turn: 0, pool: [1], left: 0 });
  const r = G.move(1, 19);
  assert.equal(r.won, true);
  assert.equal(G.state.phase, 'over');
  assert.equal(G.state.winner, 0);
});

test('a piece stopped on the centre can take either exit on the next move', () => {
  const G = newGame();
  place(G, 0, [22]);
  Object.assign(G.state, { turn: 0, pool: [1], left: 0 });
  assert.deepEqual(G.legalMoves().map(m => m.dest).sort((a, b) => a - b), [23, 27]);
  G.move(1, 22, 27);
  assert.equal(G.state.pieces[0][0].pos, 27);
});

test('random games end, keep every piece accounted for, and never mix two colours on a node', () => {
  for (let players = 2; players <= 4; players++) {
    for (let g = 0; g < 150; g++) {
      const G = newGame({ n: players, pieces: 2 + (g % 4), backdo: g % 2 === 0 });
      const S = G.state; let guard = 0;
      while (S.phase === 'play' && guard++ < 5000) {
        if (S.left > 0) { G.applyThrow(G.valueOf(G.roll())); continue; }
        const L = G.legalMoves();
        if (!L.length) throw new Error('turn should have passed');
        const m = L[Math.floor(rng() * L.length)];
        G.move(m.v, m.node, m.dest);
        const owner = new Map();
        S.pieces.forEach((ps, q) => ps.forEach(x => {
          if (x.fin || x.pos === 0) return;
          if (owner.has(x.pos) && owner.get(x.pos) !== q) throw new Error(`two colours on node ${x.pos}`);
          owner.set(x.pos, q);
        }));
      }
      assert.equal(S.phase, 'over', `game ${g} did not finish`);
      S.pieces.forEach(ps => assert.equal(ps.length, S.np));
    }
  }
});

console.log(`\n${passed} yut engine tests passed`);
