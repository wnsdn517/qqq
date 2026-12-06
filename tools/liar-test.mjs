// Engine tests for web/liar.html (pure rules, no DOM).  Run from the repo root:
//   node tools/liar-test.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, '..', 'web', 'liar.html'), 'utf8');
const begin = src.indexOf('/* BEGIN ENGINE */'), end = src.indexOf('/* END ENGINE */');
if (begin < 0 || end < 0) throw new Error('engine markers not found in web/liar.html');
const mod = { exports: {} };
new Function('module', src.slice(begin, end))(mod);
const { LiarGame, LIAR_CATS, LIAR_PTS } = mod.exports;
const EN = JSON.parse(readFileSync(path.join(here, '..', 'web', 'liar.en.json'), 'utf8'));
const en = s => EN[s] ?? s;

// seeded PRNG so every run is reproducible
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

let passed = 0;
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

// ---------- data ----------
test('at least 12 categories, each with >= 30 unique Korean words, all translated in liar.en.json', () => {
  assert.ok(LIAR_CATS.length >= 12, `categories: ${LIAR_CATS.length}`);
  const ids = new Set();
  for (const c of LIAR_CATS) {
    assert.ok(!ids.has(c.id), `dup category id ${c.id}`); ids.add(c.id);
    assert.ok(c.ko, `category name ${c.id}`);
    assert.ok(c.w.length >= 30, `${c.id} has ${c.w.length} words`);
    const ko = new Set(c.w);
    assert.equal(ko.size, c.w.length, `duplicate Korean word in ${c.id}`);
    assert.ok(EN[c.ko], `no English for category ${c.ko}`);
    for (const k of c.w) assert.ok(EN[k] && EN[k] !== k, `no English for word ${k}`);
  }
});

// ---------- match setup ----------
test('match accepts 3..10 players and clamps config', () => {
  for (const n of [3, 4, 10]) assert.equal(LiarGame(rng(1)).apply({ k: 'match', n, names: [] }), true, `n=${n}`);
  for (const n of [0, 1, 2, 11, 2.5]) assert.equal(LiarGame(rng(1)).apply({ k: 'match', n, names: [] }), false, `n=${n}`);
  const g = LiarGame(rng(1));
  g.apply({ k: 'match', n: 4, names: ['a', '', 'c'], cfg: { rounds: 7, fool: 1, cat: 99 } });
  assert.equal(g.state.names[1], '#2');
  assert.equal(g.state.names.length, 4);
  assert.equal(g.state.cfg.rounds, 3);     // not an allowed value
  assert.equal(g.state.cfg.cat, -1);
  assert.equal(g.state.cfg.fool, true);
});

// ---------- dealing ----------
function started(n, cfg = {}, seed = 7) {
  const g = LiarGame(rng(seed), en);
  assert.equal(g.apply({ k: 'match', n, names: [], cfg }), true);
  return g;
}

test('deal: one liar, everyone else shares category and word', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const g = started(3 + (seed % 8), {}, seed);
    const d = g.deal();
    assert.equal(d.cards.length, g.state.n);
    const liars = d.cards.filter(c => c.role === 'liar');
    assert.equal(liars.length, 1);
    const words = d.cards.filter(c => c.role === 'word');
    assert.equal(words.length, g.state.n - 1);
    for (const c of d.cards) assert.equal(c.cat, d.secret.cat);
    for (const c of words) assert.equal(c.wi, d.secret.wi);
    assert.equal(d.cards[d.secret.liar].role, 'liar');
    assert.equal(d.secret.fi, -1);
    assert.ok(d.move.start >= 0 && d.move.start < g.state.n);
  }
});

test('deal honours a fixed category', () => {
  const g = started(4, { cat: 3 });
  for (let i = 0; i < 50; i++) assert.equal(g.deal().move.cat, 3);
});

test('바보 mode: liar gets a different word of the same category and no liar flag', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const g = started(3 + (seed % 8), { fool: true }, seed);
    const d = g.deal();
    const fool = d.cards[d.secret.liar];
    assert.equal(fool.role, 'fool');
    assert.equal(fool.cat, d.secret.cat);
    assert.notEqual(d.secret.fi, d.secret.wi);
    assert.ok(d.secret.fi >= 0 && d.secret.fi < LIAR_CATS[d.secret.cat].w.length);
    assert.equal(fool.wi, d.secret.fi);
    for (const c of d.cards) if (c !== fool) assert.equal(c.wi, d.secret.wi);
  }
});

test('liar rotates through a shuffled bag: each seat once per cycle, never twice in a row', () => {
  const n = 4, g = started(n, { rounds: 8 }, 42);   // 8 rounds = two full cycles
  const seq = [];
  for (let r = 0; r < 2 * n; r++) {
    const d = g.deal();
    seq.push(d.secret.liar);
    g.apply(d.move);
    g.apply({ k: 'go' });
    for (let k = 0; k < n; k++) g.apply({ k: 'hint', s: g.state.order[k], t: 'x' });
    g.apply({ k: 'tovote' });
    g.apply({ k: 'tally', counts: Array(n).fill(0), liar: d.secret.liar, wi: d.secret.wi, fi: d.secret.fi });   // no votes: escape
    g.apply({ k: 'next' });
  }
  for (let c = 0; c < 2; c++) assert.deepEqual([...seq.slice(c * n, c * n + n)].sort(), [0, 1, 2, 3]);
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1]);
});

// ---------- phases ----------
test('round flow enforces phase order and turn order', () => {
  const g = started(3, { rounds: 1 });
  assert.equal(g.apply({ k: 'go' }), false);            // no round yet
  const d = g.deal();
  assert.equal(g.apply(d.move), true);
  assert.equal(g.apply({ k: 'round', cat: 0, start: 0 }), false);   // already in a round
  assert.equal(g.apply({ k: 'hint', s: 0, t: 'x' }), false);        // hints not started
  g.apply({ k: 'go' });
  const first = g.state.order[0], second = g.state.order[1];
  assert.equal(g.apply({ k: 'hint', s: second, t: 'x' }), false);   // wrong turn
  assert.equal(g.apply({ k: 'hint', s: first, t: 'x' }), true);
  assert.equal(g.apply({ k: 'tally', counts: [0, 0, 0], liar: 0, wi: 0 }), false);  // not voting yet
});

test('hint text is trimmed to 60 chars', () => {
  const g = started(3);
  g.apply(g.deal().move);
  g.apply({ k: 'go' });
  g.apply({ k: 'hint', s: g.state.order[0], t: 'x'.repeat(200) });
  assert.equal(g.state.hints[0].t.length, 60);
});

// ---------- vote and score ----------
function playToVote(n, seed = 3, cfg = {}) {
  const g = started(n, { rounds: 3, ...cfg }, seed);
  const d = g.deal();
  g.apply(d.move); g.apply({ k: 'go' });
  for (let k = 0; k < n; k++) g.apply({ k: 'hint', s: g.state.order[k], t: 'h' + k });
  g.apply({ k: 'tovote' });
  return { g, d };
}
const counts = (n, pairs) => { const c = Array(n).fill(0); for (const [i, v] of pairs) c[i] = v; return c; };

test('accusedOf: most votes wins, a tie accuses nobody, zero votes accuse nobody', () => {
  const g = LiarGame(rng(1));
  assert.equal(g.accusedOf([0, 3, 1]), 1);
  assert.equal(g.accusedOf([2, 2, 0]), -1);
  assert.equal(g.accusedOf([0, 0, 0]), -1);
  assert.deepEqual(g.countVotes([0, 2, 2, 9, -1], 3), [1, 0, 2]);
});

test('escape: liar not caught -> liar +3, others 0, outcome escape', () => {
  const { g, d } = playToVote(4, 5);
  const liar = d.secret.liar, other = (liar + 1) % 4;
  const m = g.tallyMove(counts(4, [[other, 2]]));
  assert.equal(m.wi, d.secret.wi); assert.equal(m.fi, -1);
  assert.equal(g.apply(m), true);
  assert.equal(g.state.phase, 'result');
  assert.equal(g.state.outcome, 'escape');
  assert.deepEqual(g.state.scores, Array.from({ length: 4 }, (_, i) => (i === liar ? LIAR_PTS.escape : 0)));
});

test('tie: nobody accused -> escape', () => {
  const { g, d } = playToVote(3, 8);
  const m = g.tallyMove(counts(3, [[0, 1], [1, 1]]));
  g.apply(m);
  assert.equal(g.state.accused, -1);
  assert.equal(g.state.outcome, 'escape');
  assert.equal(g.state.scores[d.secret.liar], LIAR_PTS.escape);
});

test('caught + correct guess (Korean or English, loose spacing) -> liar +2 and liar wins', () => {
  const { g, d } = playToVote(4, 11);
  const liar = d.secret.liar;
  assert.equal(g.apply(g.tallyMove(counts(4, [[liar, 3]]))), true);
  assert.equal(g.state.phase, 'guess');
  assert.equal(g.state.wi, -1, 'word hidden until the guess');
  const word = LIAR_CATS[d.secret.cat].w[d.secret.wi];
  const guess = en(word).toUpperCase().replace(/ /g, '  ');
  assert.equal(g.apply(g.verdictMove(guess)), true);
  assert.equal(g.state.ok, true);
  assert.equal(g.state.outcome, 'guess');
  assert.deepEqual(g.state.scores, Array.from({ length: 4 }, (_, i) => (i === liar ? LIAR_PTS.guess : 0)));
});

test('caught + wrong guess -> everyone else +1, liar 0', () => {
  const { g, d } = playToVote(5, 13);
  const liar = d.secret.liar;
  g.apply(g.tallyMove(counts(5, [[liar, 1]])));
  g.apply(g.verdictMove('definitely not a word'));
  assert.equal(g.state.ok, false);
  assert.equal(g.state.outcome, 'caught');
  assert.deepEqual(g.state.scores, Array.from({ length: 5 }, (_, i) => (i === liar ? 0 : LIAR_PTS.catch)));
  assert.equal(g.state.wi, d.secret.wi);
});

test('checkGuess ignores case and punctuation; empty never matches', () => {
  const g = LiarGame(rng(1), en);
  const kimchiIdx = LIAR_CATS[0].w.indexOf('김치찌개');
  assert.equal(g.checkGuess('김치 찌개', 0, kimchiIdx), true);
  assert.equal(g.checkGuess('kimchi stew', 0, kimchiIdx), true);
  assert.equal(g.checkGuess('Kimchi-Stew!', 0, kimchiIdx), true);
  assert.equal(g.checkGuess('비빔밥', 0, kimchiIdx), false);
  assert.equal(g.checkGuess('   ', 0, kimchiIdx), false);
});

test('verdict and tally moves are rejected outside their phase', () => {
  const g = started(3);
  assert.throws(() => g.tallyMove([0, 0, 0]), /no secret/);
  const { g: h, d } = playToVote(3, 21);
  assert.equal(h.apply({ k: 'verdict', guess: 'x', wi: d.secret.wi }), false);   // not in guess phase
  assert.equal(h.apply({ k: 'tally', counts: [0, 0], liar: 0, wi: 0 }), false);  // wrong length
  assert.equal(h.apply({ k: 'tally', counts: [0, 0, 0], liar: 9, wi: 0 }), false);
});

test('rounds end in over; scoreboard winners include ties', () => {
  const g = started(3, { rounds: 1 });
  g.state.scores = [4, 4, 1];
  assert.deepEqual(g.winners(), [0, 1]);
});

// ---------- simulation ----------
test('1000 simulated rounds keep every invariant (random hints, votes, guesses)', () => {
  const rand = rng(2026);
  const pick = n => Math.floor(rand() * n);
  let rounds = 0, matches = 0;
  const outcomes = { escape: 0, guess: 0, caught: 0 };
  while (rounds < 1000) {
    const n = 3 + pick(8), fool = rand() < 0.4;
    const g = LiarGame(rand);
    assert.equal(g.apply({ k: 'match', n, names: [], cfg: { rounds: 8, fool, cat: -1 } }), true);
    matches++;
    let total = 0;
    while (g.state.phase !== 'over') {
      const d = g.deal();
      assert.equal(g.apply(d.move), true);
      assert.equal(g.apply({ k: 'go' }), true);
      for (let k = 0; k < n; k++) assert.equal(g.apply({ k: 'hint', s: g.state.order[k], t: 'hint' }), true);
      assert.equal(g.apply({ k: 'tovote' }), true);
      const votes = Array.from({ length: n }, (_, s) => { let v; do { v = pick(n); } while (v === s); return v; });
      // half the time the table agrees on the real liar, otherwise random
      const agreed = rand() < 0.5 ? d.secret.liar : null;
      const c = g.countVotes(votes.map((v, s) => (agreed !== null && s !== agreed ? agreed : v)), n);
      const m = g.tallyMove(c);
      assert.equal(g.apply(m), true);
      if (g.state.phase === 'guess') {
        const ok = rand() < 0.3;
        const w = LIAR_CATS[d.secret.cat].w[d.secret.wi];
        assert.equal(g.apply(g.verdictMove(ok ? w : 'nope')), true);
        assert.equal(g.state.phase, 'result');
      }
      outcomes[g.state.outcome]++;
      // the round's points: liar escape 3 | guess 2 | caught: n-1 other seats 1 each
      const sum = g.state.delta.reduce((a, b) => a + b, 0);
      const expect = g.state.outcome === 'escape' ? LIAR_PTS.escape : g.state.outcome === 'guess' ? LIAR_PTS.guess : (n - 1) * LIAR_PTS.catch;
      assert.equal(sum, expect, `round points (${g.state.outcome}, n=${n})`);
      assert.equal(g.apply({ k: 'next' }), true);
      rounds++; total++;
    }
    assert.equal(total, 8);
    assert.equal(g.state.scores.reduce((a, b) => a + b, 0) >= 0, true);
    assert.ok(g.winners().length >= 1);
  }
  assert.ok(matches >= 100);
  assert.ok(outcomes.escape > 0 && outcomes.guess > 0 && outcomes.caught > 0, JSON.stringify(outcomes));
  console.log(`  simulated ${rounds} rounds in ${matches} matches: ${JSON.stringify(outcomes)}`);
});

// ---------- run ----------
let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.message || e).toString().split('\n')[0]); }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
