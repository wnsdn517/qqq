// Engine tests for web/sevens.html: node scripts/test_sevens.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'sevens.html'), 'utf8');
const src = html.slice(html.indexOf('/* BEGIN ENGINE */'), html.indexOf('/* END ENGINE */'));
const SevensGame = new Function(src + '\nreturn SevensGame;')();
function lcg(seed) { let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
const levels = ['easy', 'normal', 'hard'];
let games = 0, plays = 0, passes = 0, elims = 0;
const wins = { easy: 0, normal: 0, hard: 0 };
for (let seed = 1; seed <= 4500; seed++) {
  const rand = lcg(seed), n = 3 + (seed % 3), dump = seed % 2 === 0;
  const lv = levels.map((_, i) => levels[(seed + i) % 3]);
  const G = SevensGame(rand), S = G.state;
  G.start(n, 'normal', dump);
  assert.strictEqual(S.hands.reduce((a, h) => a + h.length, 0), 48);
  const lvOf = [0, 1, 2, 3, 4].map(i => levels[(seed + i) % 3]);
  let guard = 0;
  while (S.phase === 'play') {
    assert(++guard < 3000, 'terminates');
    const p = S.turn;
    assert(!S.done.includes(p) && !S.out.includes(p), 'a finished seat never moves');
    S.level = lvOf[p];
    const mv = G.aiChoose(p), L = G.legal(p);
    if (mv === null) { assert.strictEqual(L.length, 0); const r = G.pass(p); passes++; if (r.eliminated) { elims++; assert.strictEqual(S.hands[p].length, 0); } }
    else { assert(L.includes(mv)); G.play(p, mv); plays++; }
    // every card is exactly once in a hand or on the table
    const onTable = S.placed.flat().filter(Boolean).length, inHand = S.hands.reduce((a, h) => a + h.length, 0);
    assert.strictEqual(onTable + inHand, 52, 'card conservation');
    for (let q = 0; q < n; q++) assert(S.passes[q] <= 4);
  }
  assert.strictEqual(S.ranking.length, n, 'full ranking');
  assert.strictEqual(new Set(S.ranking).size, n);
  S.done.forEach((q, i) => assert.strictEqual(S.ranking[i], q));
  // illegal moves are rejected
  assert.throws(() => G.play(S.turn, 0));
  wins[lvOf[S.ranking[0]]]++;
  games++;
}
// a hand with a legal card cannot pass
{
  const G = SevensGame(lcg(7)), S = G.state; G.start(3, 'normal', true);
  const p = S.turn; if (G.legal(p).length) assert.throws(() => G.pass(p));
}
// strength check: hard vs easy seats, same deals
const rate = { easy: 0, hard: 0 };
for (let seed = 1; seed <= 3000; seed++) {
  const rand = lcg(seed * 7 + 1), G = SevensGame(rand), S = G.state; G.start(4, 'normal', true);
  const lvOf = ['easy', 'hard', 'easy', 'hard'];
  while (S.phase === 'play') { const p = S.turn; S.level = lvOf[p]; const mv = G.aiChoose(p); if (mv === null) G.pass(p); else G.play(p, mv); }
  rate[lvOf[S.ranking[0]]]++;
}
console.log('sevens ok', games, 'games', plays, 'plays', passes, 'passes', elims, 'eliminations; first places by level', JSON.stringify(wins), 'easy vs hard seats', JSON.stringify(rate));
