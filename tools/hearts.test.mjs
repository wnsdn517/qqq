// node tools/hearts.test.mjs : rules, scoring and AI self-play of the engine inside web/hearts.html
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../web/hearts.html', import.meta.url), 'utf8');
const code = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const HeartsGame = new Function(code + '; return HeartsGame;')();
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const QS = 36;
const c = (s, r) => s * 13 + r;   // suit (0 clubs 1 diamonds 2 spades 3 hearts), rank index (0 = 2 ... 12 = A)

function set(G, hands, extra = {}) {   // a hand-built position in the play phase, seat 0 to move
  Object.assign(G.state, { phase: 'play', hands, trick: [], nTricks: 1, broken: false, turn: 0, roundPts: [0, 0, 0, 0], played: new Set(),
    takes: [[], [], [], []], voids: Array.from({ length: 4 }, () => [false, false, false, false]), scores: [0, 0, 0, 0], handLog: [], target: 100 }, extra);
}
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('deal: 13 cards each, pass left, 2 of clubs leads', () => {
  const G = HeartsGame(mulberry(1)), S = G.state;
  G.start(100, 'normal');
  assert.equal(S.phase, 'pass'); assert.equal(S.dir, 0);
  S.hands.forEach(h => assert.equal(h.length, 13));
  assert.equal(new Set(S.hands.flat()).size, 52);
  assert.equal(G.passDest(0), 1); assert.equal(G.passDest(1), 2); assert.equal(G.passDest(3), 0);
  const before = S.hands.map(h => h.slice());
  G.submitPass(0, before[0].slice(0, 3));
  assert.equal(S.phase, 'play');
  S.hands.forEach(h => assert.equal(h.length, 13));
  assert.deepEqual(S.received[1].slice().sort(), before[0].slice(0, 3).sort());
  assert.ok(S.hands[S.turn].includes(0)); assert.deepEqual(G.legal(S.turn), [0]);
});
t('pass rotation left, right, across, none', () => {
  const G = HeartsGame(mulberry(2)), S = G.state;
  G.start(100, 'normal');
  const seen = [];
  for (let i = 0; i < 5; i++) {
    seen.push([S.dir, S.phase, G.passDest(0)]);
    S.phase = 'handover'; G.nextHand();
  }
  assert.deepEqual(seen, [[0, 'pass', 1], [1, 'pass', 3], [2, 'pass', 2], [3, 'play', 0], [0, 'pass', 1]]);
});
t('first trick: lead 2C, follow clubs, no points when void if avoidable', () => {
  const G = HeartsGame(mulberry(3));
  set(G, [[0, c(0, 5), c(1, 3), c(3, 4)], [c(0, 9), c(2, 3), c(3, 2), QS], [c(2, 4), c(3, 6), c(1, 5)], [c(3, 1), c(1, 1)]], { nTricks: 0 });
  assert.deepEqual(G.legal(0), [0]);
  G.play(0, 0);
  assert.deepEqual(G.legal(1), [c(0, 9)]);
  G.play(1, c(0, 9));
  assert.deepEqual(G.legal(2).sort((a, b) => a - b), [c(1, 5), c(2, 4)]);   // void: no hearts on trick 1
  const G2 = HeartsGame(mulberry(3));
  set(G2, [[0], [c(0, 9)], [c(3, 6), QS], [c(3, 1)]], { nTricks: 0 });
  G2.play(0, 0); G2.play(1, c(0, 9));
  assert.deepEqual(G2.legal(2).sort((a, b) => a - b), [QS, c(3, 6)].sort((a, b) => a - b));   // only point cards: anything goes
});
t('cannot lead hearts until broken; can if only hearts', () => {
  const G = HeartsGame(mulberry(4));
  set(G, [[c(3, 2), c(3, 3), c(1, 4)], [], [], []]);
  assert.deepEqual(G.legal(0), [c(1, 4)]);
  set(G, [[c(3, 2), c(3, 3)], [], [], []]);
  assert.equal(G.legal(0).length, 2);
  set(G, [[c(3, 2), c(1, 4)], [], [], []], { broken: true });
  assert.equal(G.legal(0).length, 2);
});
t('must follow suit; hearts break when played; Q of spades alone does not', () => {
  const G = HeartsGame(mulberry(5)), S = G.state;
  set(G, [[c(1, 2), c(3, 5), c(2, 1)], [c(1, 7), c(1, 8)], [c(3, 3), QS, c(2, 9)], [c(1, 1), c(2, 2)]]);
  G.play(0, c(1, 2));
  assert.deepEqual(G.legal(1), [c(1, 7), c(1, 8)]);
  assert.throws(() => G.play(1, c(3, 5)));
  G.play(1, c(1, 7));
  G.play(2, QS);
  assert.equal(S.broken, false);
  G.play(3, c(1, 1));
  assert.equal(S.broken, false);
  set(G, [[c(1, 2)], [c(3, 3)], [c(1, 9)], [c(1, 4)]]);
  G.play(0, c(1, 2)); G.play(1, c(3, 3));
  assert.equal(S.broken, true); assert.equal(S.voids[1][1], true);
});
t('trick winner is the highest card of the led suit; points collected', () => {
  const G = HeartsGame(mulberry(6)), S = G.state;
  set(G, [[c(2, 5)], [c(2, 11)], [QS], [c(3, 12)]]);
  G.play(0, c(2, 5)); G.play(1, c(2, 11)); G.play(2, QS);
  const r = G.play(3, c(3, 12));
  assert.equal(r.done, true); assert.equal(r.winner, 1); assert.equal(r.pts, 14);
  assert.equal(S.roundPts[1], 14); assert.equal(S.turn, 1); assert.equal(S.trick.length, 0);
});
function lastTrick(G, roundPts, scores = [0, 0, 0, 0]) {   // finish the hand with the given round tally (before the last trick, no points in it)
  set(G, [[c(0, 5)], [c(0, 6)], [c(0, 7)], [c(0, 8)]], { roundPts: roundPts.slice(), scores });
  G.play(0, c(0, 5)); G.play(1, c(0, 6)); G.play(2, c(0, 7));
  return G.play(3, c(0, 8));
}
t('scoring: plain hand adds raw points', () => {
  const G = HeartsGame(mulberry(7)), r = lastTrick(G, [5, 10, 1, 10]);
  assert.deepEqual(r.hand.pts, [5, 10, 1, 10]); assert.deepEqual(G.state.scores, [5, 10, 1, 10]); assert.equal(G.state.phase, 'handover');
});
t('scoring: shooting the moon gives 26 to the others', () => {
  const G = HeartsGame(mulberry(8)), r = lastTrick(G, [0, 0, 26, 0]);
  assert.equal(r.hand.moon, 2); assert.deepEqual(r.hand.pts, [26, 26, 0, 26]); assert.deepEqual(G.state.scores, [26, 26, 0, 26]);
});
t('scoring: 25 of 26 is not a moon', () => {
  const r = lastTrick(HeartsGame(mulberry(9)), [0, 25, 1, 0]);
  assert.equal(r.hand.moon, -1); assert.deepEqual(r.hand.pts, [0, 25, 1, 0]);
});
t('game ends at the target (lowest wins); a tie for lowest plays on', () => {
  let G = HeartsGame(mulberry(10));
  lastTrick(G, [10, 0, 0, 16], [90, 50, 60, 70]);
  assert.equal(G.state.phase, 'over'); assert.equal(G.state.winner, 1);
  G = HeartsGame(mulberry(11));
  lastTrick(G, [10, 0, 0, 16], [90, 50, 50, 70]);
  assert.equal(G.state.phase, 'handover');
  G = HeartsGame(mulberry(12));
  lastTrick(G, [1, 5, 10, 10], [10, 20, 30, 40]);
  assert.equal(G.state.phase, 'handover');
});
t('AI pass dumps the queen of spades and high spades', () => {
  const G = HeartsGame(mulberry(12)), S = G.state;
  G.start(100, 'hard');
  S.hands[1] = [QS, c(2, 12), c(3, 12), c(3, 11), c(0, 1), c(0, 2), c(0, 3), c(0, 4), c(1, 1), c(1, 2), c(1, 3), c(1, 4), c(1, 5)];
  const p = G.aiPass(1);
  assert.ok(p.includes(QS)); assert.ok(p.includes(c(2, 12)));
});
t('AI: queen on a higher spade, ducks, avoids taking the queen', () => {
  const G = HeartsGame(mulberry(13));
  G.start(100, 'normal');
  set(G, [[c(2, 12)], [QS, c(2, 3), c(0, 1)], [c(2, 4), c(2, 5)], [c(1, 1)]]);
  G.play(0, c(2, 12));
  assert.equal(G.aiPlay(1), QS);                                  // A of spades is winning: give it the queen
  set(G, [[c(1, 9)], [c(1, 2), c(1, 11)], [c(2, 4)], [c(1, 1)]]);
  G.play(0, c(1, 9));
  assert.equal(G.aiPlay(1), c(1, 2));                             // stays under the jack
  set(G, [[c(2, 3)], [QS, c(2, 8)], [c(2, 4)], [c(1, 1)]]);
  G.play(0, c(2, 3));
  assert.equal(G.aiPlay(1), c(2, 8));                             // does not play the queen under a low spade
  set(G, [[c(0, 5)], [c(3, 3), c(3, 9), c(1, 2), QS], [], []]);
  G.play(0, c(0, 5));
  assert.equal(G.aiPlay(1), QS);                                  // void: queen first
  set(G, [[c(0, 5)], [c(3, 3), c(3, 9), c(1, 2)], [], []]);
  G.play(0, c(0, 5));
  assert.equal(G.aiPlay(1), c(3, 9));                             // void: highest heart
});
t('AI: moon defence takes a point trick away from the shooter', () => {
  const G = HeartsGame(mulberry(14)), S = G.state;
  G.start(100, 'hard');
  // seat 0 holds 20 points so far and leads a diamond; seat 3 (void) dropped a heart on it. Seat 1 can win with the jack.
  set(G, [[c(1, 3)], [c(1, 9), c(1, 2)], [c(1, 12)], [c(3, 1)]], { roundPts: [20, 0, 0, 0], nTricks: 5 });
  S.trick = [{ p: 0, id: c(1, 3) }, { p: 3, id: c(3, 1) }]; S.turn = 1;
  assert.equal(G.aiPlay(1), c(1, 9));
  // with no points to rescue, and nothing on the table, it just ducks
  S.trick = [{ p: 0, id: c(1, 3) }]; S.turn = 1; S.roundPts = [0, 0, 0, 0];
  assert.equal(G.aiPlay(1), c(1, 2));
});
t('legal() is never empty and aiPlay is always legal: 300 AI-only games finish', () => {
  const lv = ['easy', 'normal', 'hard'];
  let moons = 0, hands = 0, maxHands = 0;
  for (let g = 0; g < 300; g++) {
    const G = HeartsGame(mulberry(1000 + g)), S = G.state;
    G.start(g % 3 === 0 ? 50 : 100, lv[g % 3]);
    let guard = 0, h = 0;
    while (S.phase !== 'over') {
      if (++guard > 20000) throw new Error('stuck game ' + g);
      if (S.phase === 'pass') { G.submitPass(0, G.aiPass(0)); continue; }
      if (S.phase === 'handover') {
        const l = S.handLog.at(-1);
        assert.equal(l.pts.reduce((a, b) => a + b), l.moon >= 0 ? 78 : 26);
        if (l.moon >= 0) moons++;
        h++; G.nextHand(); continue;
      }
      const L = G.legal(S.turn); assert.ok(L.length > 0);
      const id = G.aiPlay(S.turn); assert.ok(L.includes(id));
      G.play(S.turn, id);
    }
    hands += h + 1; maxHands = Math.max(maxHands, h + 1);
    assert.ok(Math.max(...S.scores) >= S.target); assert.equal(S.scores[S.winner], Math.min(...S.scores));
  }
  console.log(`  300 games ok; avg ${(hands / 300).toFixed(1)} hands, max ${maxHands}, moons ${moons}`);
});
console.log(n + ' tests passed');
