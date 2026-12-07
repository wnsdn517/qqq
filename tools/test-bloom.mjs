// Engine tests for web/bloom.html (pure rules and AI, no DOM).  Run from the repo root:
//   node tools/test-bloom.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = readFileSync(path.join(here, '..', 'web', 'bloom.html'), 'utf8');
const begin = html.indexOf('/* BEGIN ENGINE */'), end = html.indexOf('/* END ENGINE */');
if (begin < 0 || end < 0) throw new Error('engine markers not found in web/bloom.html');
const mod = { exports: {} };
new Function('module', html.slice(begin, end))(mod);
const { BloomGame } = mod.exports;

// seeded PRNG: every run is reproducible. R.f is swapped to replay the same AI draws.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// every other seat passes until the bidding closes; the holder becomes the challenger
function passAll(G) {
  let guard = 0;
  while (G.state.phase === 'bid' && guard++ < 10) G.apply(G.state.turn, { k: 'pass' });
}
function make(seed, n = 3, levels) {
  const R = { f: rng(seed) };
  const G = BloomGame(() => R.f());
  assert.equal(G.newMatch(n, 'normal', ['나', 'B', 'C', 'D', 'E'].slice(0, n), levels), true);
  return { G, R, S: G.state };
}
// a round with a chosen starter and every stack empty (begin() picks a random starter, so set it by hand)
function round(seed, n, starter = 0, levels) {
  const x = make(seed, n, levels);
  const S = x.S;
  S.round = 1; S.phase = 'place'; S.starter = starter; S.turn = starter;
  S.seats.forEach(s => { s.stack = []; s.placed = 0; s.raised = 0; });
  return x;
}
const place = (G, seat, t) => G.apply(seat, { k: 'place', t });
const hand = (G, seat, t) => G.viewFor(seat).seats[seat].hand[t];
const pickN = (G, seat, n) => G.apply(seat, { k: 'bid', n });
const sizes = S => S.seats.map(s => s.pool.length);

// deterministic fixture: each seat's stack is given (bottom to top); its pool is that stack plus the rest of 3 flowers and 1 skull
function fixture(stacks, starter = 0, n = stacks.length) {
  const x = round(1, n, starter);
  const { S } = x;
  stacks.forEach((types, i) => {
    const s = S.seats[i];
    s.stack = types.map(t => ({ t, up: false }));
    s.placed = types.length;
    const rest = ['f', 'f', 'f', 's'];
    for (const t of types) rest.splice(rest.indexOf(t), 1);
    s.pool = [...types, ...rest];
  });
  return x;
}

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('match sizes: 3 to 5 seats, known difficulty only', () => {
  for (const n of [3, 4, 5]) assert.equal(BloomGame(rng(1)).newMatch(n, 'easy', []), true, `n=${n}`);
  for (const n of [2, 6, 2.5]) assert.equal(BloomGame(rng(1)).newMatch(n, 'easy', []), false, `n=${n}`);
  assert.equal(BloomGame(rng(1)).newMatch(3, 'legend', []), false);
});

test('each seat starts with 3 flowers and 1 skull; hand is the pool at round start', () => {
  const { G, S } = make(5, 4);
  assert.deepEqual(sizes(S), [4, 4, 4, 4]);
  G.begin();
  assert.equal(S.phase, 'place');
  for (let i = 0; i < 4; i++) { assert.equal(hand(G, i, 'f'), 3); assert.equal(hand(G, i, 's'), 1); }
});

test('placing: everyone places one disc before bidding; a seat with no disc cannot bid', () => {
  const { G, S } = make(2, 3);
  G.begin();
  const first = S.turn;
  assert.equal(pickN(G, first, 1), false, 'cannot bid with an empty stack');
  assert.equal(place(G, (first + 1) % 3, 'f'), false, 'not your turn');
  assert.equal(place(G, first, 'f'), true);
  assert.equal(S.turn, (first + 1) % 3, 'turn passes clockwise');
  assert.equal(place(G, S.turn, 'f'), true);
  assert.equal(place(G, S.turn, 'f'), true);
  assert.equal(S.turn, first, 'three placements later the turn is back at the starter');
});

test('a skull and a flower are both placeable; a disc type you do not hold is refused', () => {
  const { G, S } = fixture([['f'], [], []], 0);
  assert.equal(place(G, 0, 's'), true);
  assert.equal(hand(G, 0, 's'), 0);
  assert.equal(place(G, 0, 's'), false);
  assert.ok(S.seats[0].stack.length === 2);
});

test('bid cap is the number of discs on the table; raises must exceed the bid', () => {
  const { G, S } = fixture([['f', 'f'], ['s'], ['f']], 0);
  assert.equal(pickN(G, 0, 5), false, 'above the table total of 4');
  assert.equal(pickN(G, 0, 2), true);
  assert.equal(S.phase, 'bid');
  assert.equal(S.turn, 1);
  assert.equal(G.apply(1, { k: 'raise', n: 2 }), false, 'raise must exceed the bid');
  assert.equal(G.apply(1, { k: 'raise', n: 3 }), true);
  assert.equal(S.holder, 1);
  assert.equal(S.turn, 2, 'the next seat with discs is asked');
  assert.equal(G.apply(2, { k: 'pass' }), true);
  assert.equal(S.turn, 0, 'the old holder is asked again');
});

test('a bid at the cap ends the bidding at once and the holder challenges', () => {
  const { G, S } = fixture([['f'], ['s'], ['f']], 0);
  assert.equal(pickN(G, 0, 3), true);
  assert.equal(S.phase, 'flip');
  assert.equal(S.challenger, 0);
});

test('passing is permanent: a passed seat is not asked again', () => {
  const { G, S } = fixture([['f', 'f'], ['f'], ['f']], 0);
  pickN(G, 0, 1);
  assert.equal(S.turn, 1);
  assert.equal(G.apply(1, { k: 'pass' }), true);
  assert.equal(S.turn, 2);
  assert.equal(G.apply(2, { k: 'raise', n: 2 }), true);
  assert.equal(S.turn, 0);
  assert.equal(G.apply(1, { k: 'raise', n: 3 }), false, 'seat 1 passed out');
  G.apply(0, { k: 'pass' });
  assert.equal(S.phase, 'flip');
  assert.equal(S.challenger, 2);
});

test('holder cannot pass or raise its own bid', () => {
  const { G, S } = fixture([['f', 'f'], ['f'], ['f']], 0);
  pickN(G, 0, 1);
  assert.equal(G.apply(0, { k: 'pass' }), false);
  assert.equal(G.apply(0, { k: 'raise', n: 2 }), false);
  assert.equal(S.turn, 1);
});

test('challenger flips its own stack top-down first; other stacks are closed until then', () => {
  const { G, S } = fixture([['f', 'f', 'f'], ['s', 'f'], ['f']], 0);
  pickN(G, 0, 3);
  passAll(G);
  const opts = G.flipOptions();
  assert.deepEqual(opts, [{ seat: 0, idx: 2 }], 'only the top of its own stack');
  assert.equal(G.apply(0, { k: 'flip', seat: 1, idx: 1 }), false, 'other stacks are closed while own discs remain');
  assert.equal(G.apply(0, { k: 'flip', seat: 0, idx: 2 }), true);
  assert.equal(G.apply(0, { k: 'flip', seat: 0, idx: 1 }), true);
  assert.equal(G.apply(0, { k: 'flip', seat: 0, idx: 0 }), true);
  assert.equal(S.phase, 'end', 'three flowers reached the bid');
  assert.equal(S.result, 'win');
  assert.equal(S.seats[0].pts, 1);
});

test('other stacks are flipped top disc first, one disc at a time', () => {
  const { G, S } = fixture([['f'], ['f', 's', 'f'], ['f', 'f']], 0);
  pickN(G, 0, 3);
  passAll(G);
  assert.equal(G.apply(0, { k: 'flip', seat: 0, idx: 0 }), true);
  assert.deepEqual(G.flipOptions(), [{ seat: 1, idx: 2 }, { seat: 2, idx: 1 }], 'top of each other stack');
  assert.equal(G.apply(0, { k: 'flip', seat: 1, idx: 1 }), false, 'not the top disc');
  assert.equal(G.apply(0, { k: 'flip', seat: 1, idx: 2 }), true);
  assert.equal(S.ok, 2);
  assert.deepEqual(G.flipOptions(), [{ seat: 1, idx: 1 }, { seat: 2, idx: 1 }], 'the next face-down disc is now the top');
  assert.equal(G.apply(0, { k: 'flip', seat: 1, idx: 1 }), true, 'the skull under the top is now the top: revealed');
  assert.equal(S.phase, 'discard');
  assert.equal(S.owner, 1, 'the skull owner chooses');
});

test('a successful challenge: the challenger starts the next round and every disc returns to hand', () => {
  const { G, S } = fixture([['f', 'f'], ['s'], ['f']], 0);
  pickN(G, 0, 2);
  passAll(G);
  G.apply(0, { k: 'flip', seat: 0, idx: 1 });
  G.apply(0, { k: 'flip', seat: 0, idx: 0 });
  assert.equal(S.phase, 'end');
  assert.equal(S.seats[0].pts, 1);
  G.apply(0, { k: 'next' });
  assert.equal(S.phase, 'place');
  assert.equal(S.starter, 0, 'the challenger starts');
  assert.deepEqual(S.seats.map(s => s.stack.length), [0, 0, 0]);
  assert.equal(hand(G, 0, 'f'), 3);
  assert.equal(hand(G, 0, 's'), 1);
});

test('discard: only the skull owner may choose, and the chosen disc leaves the challenger pool', () => {
  const { G, S } = fixture([['f', 'f'], ['s'], ['f']], 0);
  pickN(G, 0, 3);
  passAll(G);
  G.apply(0, { k: 'flip', seat: 0, idx: 1 });
  G.apply(0, { k: 'flip', seat: 0, idx: 0 });
  // seat 0 now flips seat 1's skull
  G.apply(0, { k: 'flip', seat: 1, idx: 0 });
  assert.equal(S.phase, 'discard');
  assert.equal(S.owner, 1);
  assert.equal(G.apply(0, { k: 'discard', idx: 0 }), false, 'the challenger cannot choose');
  assert.equal(G.apply(1, { k: 'discard', idx: 0 }), true);
  assert.equal(S.seats[0].pool.length, 3);
  assert.equal(S.seats[0].lost, 1);
  assert.equal(S.phase, 'end');
  assert.equal(S.result, 'skull');
  assert.equal(S.seats[0].pts, 0);
});

test('next round: an eliminated challenger hands the start to the next seat with discs', () => {
  // seat 0 challenges with a single disc, which is its own skull; the skull owner (seat 0) must discard it and is out
  const { G, S } = fixture([['s'], ['f'], ['f']], 0);
  S.seats[0].pool = ['s'];
  pickN(G, 0, 1);
  passAll(G);
  G.apply(0, { k: 'flip', seat: 0, idx: 0 });
  assert.equal(S.phase, 'discard');
  assert.equal(S.owner, 0);
  assert.equal(G.apply(0, { k: 'discard', idx: 0 }), true);
  assert.equal(S.seats[0].pool.length, 0, 'eliminated');
  G.apply(0, { k: 'next' });
  assert.equal(S.phase, 'place', 'two seats left, so the match goes on');
  assert.equal(S.starter, 1, 'the next seat with discs starts');
});

test('next round: the skull owner starts when the challenger is out and the owner is not', () => {
  const { G, S } = fixture([['f'], ['s'], ['f', 'f']], 0);
  S.seats[0].pool = ['f'];                       // seat 0 has one disc, a flower, and will lose it
  pickN(G, 0, 1);
  passAll(G);
  G.apply(0, { k: 'flip', seat: 1, idx: 0 });    // not allowed while own discs are unflipped
  G.apply(0, { k: 'flip', seat: 0, idx: 0 });    // flower: success, not a loss
  assert.equal(S.phase, 'end');
  // force a loss: rebuild with a skull on seat 1
  const y = fixture([['f'], ['s'], ['f', 'f']], 0);
  y.S.seats[0].pool = ['f'];
  pickN(y.G, 0, 2);
  passAll(y.G);
  y.G.apply(0, { k: 'flip', seat: 0, idx: 0 });  // flower
  y.G.apply(0, { k: 'flip', seat: 1, idx: 0 });  // seat 1 skull: discard by seat 1
  assert.equal(y.S.phase, 'discard');
  assert.equal(y.G.apply(1, { k: 'discard', idx: 0 }), true);
  assert.equal(y.S.seats[0].pool.length, 0, 'the one-disc challenger is out');
  y.G.apply(0, { k: 'next' });
  assert.equal(y.S.starter, 1, 'the skull owner starts');
});

test('eliminated seats are skipped and the last seat with discs wins the match', () => {
  const x = fixture([['f'], ['f'], ['f']], 0);
  const { G, S } = x;
  S.seats[0].pool = [];   // seat 0 is out
  S.seats[1].pool = ['f', 'f', 'f', 's'];
  S.seats[2].pool = ['f', 'f', 'f', 's'];
  S.seats[0].stack = [];
  S.seats[1].stack = [];
  S.seats[2].stack = [];
  S.phase = 'place'; S.turn = 1;
  place(G, 1, 'f');
  assert.equal(S.turn, 2, 'seat 0 is skipped');
  place(G, 2, 'f');
  assert.equal(S.turn, 1);
  S.seats[1].pts = 1;
  pickN(G, 1, 2);
  assert.equal(S.phase, 'flip', 'a bid at the cap starts the challenge at once');
  G.apply(1, { k: 'flip', seat: 1, idx: 0 });
  G.apply(1, { k: 'flip', seat: 2, idx: 0 });
  assert.equal(S.phase, 'end');
  G.apply(1, { k: 'next' });
  assert.equal(S.phase, 'over', 'second point');
  assert.equal(S.winner, 1);
});

test('2 points win the match; the 2nd point ends it', () => {
  const x = fixture([['f', 'f'], ['f'], ['f']], 0);
  const { G, S } = x;
  S.seats[0].pts = 1;
  pickN(G, 0, 1);
  passAll(G);
  G.apply(0, { k: 'flip', seat: 0, idx: 1 });
  assert.equal(S.seats[0].pts, 2);
  G.apply(0, { k: 'next' });
  assert.equal(S.phase, 'over');
  assert.equal(S.winner, 0);
});

test('AI view: a seat sees only the public table plus its own hidden discs', () => {
  const x = fixture([['f', 's'], ['s', 'f'], ['f']], 0);
  const v = x.G.viewFor(2);
  assert.equal(v.seats[2].stack.length, 1);
  assert.equal(v.seats[2].stack[0].t, 'f', 'its own disc is visible to itself');
  assert.equal(v.seats[0].stack[0].t, null, 'others face-down types are hidden');
  assert.equal(v.seats[0].hand, null, 'others hands are hidden');
  assert.ok(v.seats[2].hand, 'own hand is known');
  const v1 = x.G.viewFor(1);
  v1.seats.forEach((s, j) => { if (j !== 1) s.stack.forEach(d => { if (!d.up) assert.equal(d.t, null); }); });
});

test('AI decisions do not depend on other seats hidden discs or hands (information isolation)', () => {
  let checked = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const levels = ['hard', 'normal', 'easy', 'hard'];
    const R = { f: rng(seed) };
    const G = BloomGame(() => R.f());
    G.newMatch(4, 'normal', ['me', 'a', 'b', 'c'], [null, ...levels.slice(1)]);
    G.begin();
    const S = G.state;
    // play until a seat reaches a decision point of interest, with a fixed seeded AI
    for (let step = 0; step < 6 && S.phase !== 'over'; step++) {
      const t = G.turnOf();
      if (!t) break;
      const me = t.seat;
      if (me === 0) { // treat seat 0 as an AI in this test too: its decision must be isolated just the same
        const a = G.think(0); G.apply(0, a); continue;
      }
      // hidden state of every other seat is scrambled; the view and the decision of `me` must not move
      const view0 = JSON.stringify(G.viewFor(me));
      R.f = rng(900 + seed * 7 + step);
      const a1 = G.think(me);
      // scramble
      for (let j = 0; j < S.n; j++) {
        if (j === me) continue;
        const s = S.seats[j];
        s.stack.forEach(d => { if (!d.up) d.t = R.f() < 0.5 ? 'f' : 's'; });
        const rest = s.pool.length - s.stack.length;
        const types = s.stack.map(d => d.t);
        for (let k = 0; k < rest; k++) types.push(R.f() < 0.5 ? 'f' : 's');
        s.pool = types.slice(0, s.pool.length);
        while (s.pool.length < s.stack.length + rest) s.pool.push('f');
      }
      const view1 = JSON.stringify(G.viewFor(me));
      R.f = rng(900 + seed * 7 + step);
      const a2 = G.think(me);
      assert.equal(view1, view0, `view of seat ${me} changed with hidden discs`);
      assert.deepEqual(a2, a1, `decision of seat ${me} changed with hidden discs`);
      checked++;
      R.f = rng(seed * 31 + step);
      const a = G.think(me);
      if (!G.apply(me, a)) break;
      if (S.phase === 'end') G.next();
    }
  }
  assert.ok(checked > 80, `checked ${checked}`);
});

test('AI never reads its own removed disc or other hidden state: no hidden field leaks into any view', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const R = { f: rng(seed) };
    const G = BloomGame(() => R.f());
    G.newMatch(3, 'hard', ['a', 'b', 'c']);
    G.begin();
    for (let step = 0; step < 300 && G.state.phase !== 'over'; step++) {
      const t = G.turnOf();
      if (!t) break;
      const v = G.viewFor(0);
      for (let j = 1; j < v.n; j++) v.seats[j].stack.forEach(d => { if (!d.up) assert.equal(d.t, null); });
      assert.equal(v.seats[1].hand, null);
      const a = G.think(t.seat);
      if (!G.apply(t.seat, a)) assert.fail(`illegal AI move ${JSON.stringify(a)} at ${t.kind}`);
      if (G.state.phase === 'end') G.next();
    }
  }
});

test('random full matches finish with legal moves only; the disc count falls by one per lost round', () => {
  let games = 0, rounds = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const R = { f: rng(seed) };
    const G = BloomGame(() => R.f());
    const n = 3 + (seed % 3);
    const levels = Array.from({ length: n }, (_, i) => ['easy', 'normal', 'hard'][(seed + i) % 3]);
    G.newMatch(n, 'normal', [], levels);
    G.begin();
    const S = G.state;
    let steps = 0;
    while (S.phase !== 'over' && steps++ < 4000) {
      const t = G.turnOf();
      assert.ok(t, 'a turn exists until the match is over');
      assert.ok(S.seats[t.seat].pool.length > 0, 'an eliminated seat never acts');
      const a = G.think(t.seat) || { k: 'pass' };
      const before = S.seats.reduce((x, s) => x + s.pool.length, 0);
      assert.ok(G.apply(t.seat, a), `illegal ${JSON.stringify(a)} in ${t.kind} seed ${seed}`);
      if (S.phase === 'end') {
        const after = S.seats.reduce((x, s) => x + s.pool.length, 0);
        assert.equal(after, before - (S.result === 'skull' ? 1 : 0), 'a skull costs one disc, a success costs none');
        rounds++;
        assert.ok(G.next());
      }
    }
    assert.equal(S.phase, 'over', `seed ${seed} finished`);
    assert.ok(S.seats.some(s => s.pts >= 2) || S.seats.filter(s => s.pool.length > 0).length === 1, 'win condition');
    games++;
  }
  assert.ok(games === 300 && rounds > 300);
});

test('AI decision time stays well under 300 ms per decision', () => {
  const R = { f: rng(7) };
  const G = BloomGame(() => R.f());
  G.newMatch(5, 'hard', []);
  G.begin();
  let worst = 0;
  for (let step = 0; step < 200 && G.state.phase !== 'over'; step++) {
    const t = G.turnOf();
    if (!t) { G.next(); continue; }
    const t0 = performance.now();
    const a = G.think(t.seat);
    worst = Math.max(worst, performance.now() - t0);
    if (!G.apply(t.seat, a)) break;
    if (G.state.phase === 'end') G.next();
  }
  assert.ok(worst < 300, `worst ${worst.toFixed(2)} ms`);
});

test('easy AI is not strictly better than a random mover (sanity: it at least finishes)', () => {
  const R = { f: rng(3) };
  const G = BloomGame(() => R.f());
  G.newMatch(3, 'easy', []);
  G.begin();
  let steps = 0;
  while (G.state.phase !== 'over' && steps++ < 4000) {
    const t = G.turnOf();
    if (G.state.phase === 'end') { G.next(); continue; }
    assert.ok(G.apply(t.seat, G.think(t.seat)));
  }
  assert.equal(G.state.phase, 'over');
});

test('every Korean UI string used by the page has an English entry in bloom.en.json', () => {
  const EN = JSON.parse(readFileSync(path.join(here, '..', 'web', 'bloom.en.json'), 'utf8'));
  const keys = new Set([...html.matchAll(/tr\('([^']*)'\)/g)].map(m => m[1]));
  for (const m of html.matchAll(/(?:LVL_NAME|DISC_LABEL) = \{[^}]*\}/g)) for (const k of m[0].matchAll(/'([^']+)'/g)) keys.add(k[1]);
  for (const k of ['해골 꽃', '게임 방법', '기록', '홈 · 모든 게임', '홈으로']) keys.add(k);
  const missing = [...keys].filter(k => /[가-힣]/.test(k) && !(k in EN));
  assert.deepEqual(missing, []);
});

let passed = 0;
for (const [name, fn] of cases) {
  try { fn(); passed++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name, '\n     ', e.message.split('\n').slice(0, 4).join('\n      ')); process.exitCode = 1; }
}
console.log(`${passed}/${cases.length} passed`);
