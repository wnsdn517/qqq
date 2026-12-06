// Engine tests for web/oldmaid.html: node scripts/test_oldmaid.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'oldmaid.html'), 'utf8');
const src = html.slice(html.indexOf('/* BEGIN ENGINE */'), html.indexOf('/* END ENGINE */'));
const OldMaidGame = new Function(src + '\nreturn OldMaidGame;')();
function lcg(seed) { let s = seed >>> 0; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
let games = 0, steps = 0;
const lossBySeat = [0, 0, 0, 0, 0];
for (let seed = 1; seed <= 3000; seed++) {
  const rand = lcg(seed), n = 2 + (seed % 4), G = OldMaidGame(rand), S = G.state;
  G.start(n);
  let guard = 0;
  while (S.phase === 'play') {
    const p = S.turn, t = G.target(p);
    assert(t >= 0 && t !== p && S.hands[t].length > 0 && S.hands[p].length > 0, 'bad turn/target');
    if (rand() < 0.5) G.arrange(t);
    G.draw(p, G.aiPick(p));
    steps++;
    const total = S.hands.reduce((a, h) => a + h.length, 0) + 2 * S.pairs;
    assert.strictEqual(total, 53, 'card conservation');
    for (const h of S.hands) {
      const r = h.filter(id => id !== 52).map(id => id % 13);
      assert.strictEqual(new Set(r).size, r.length, 'no pair left in a hand');
    }
    assert(++guard < 1000, 'terminates');
  }
  assert.strictEqual(S.phase, 'over');
  const holders = S.hands.map((h, i) => (h.length ? i : -1)).filter(i => i >= 0);
  assert.deepStrictEqual(holders, [S.loser]);
  assert.deepStrictEqual(S.hands[S.loser], [52], 'loser holds only the joker');
  assert.strictEqual(S.order.length + 1, n, 'everyone else escaped');
  lossBySeat[S.loser]++; games++;
}
console.log('oldmaid ok', games, 'games', steps, 'draws; losses by seat', lossBySeat.join(','));
