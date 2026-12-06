// node tools/onecard.test.mjs : rules engine + AI tests for web/onecard.html (engine is cut out between the markers)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const html = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'onecard.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const OneCardGame = new Function(src + '; return OneCardGame;')();
let seed = 12345;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const id = (suit, rank) => suit * 13 + rank;   // suit 0 spade 1 heart 2 diamond 3 club; rank 0 = A
// a controlled position: hands given, top card, current suit/rank derived from top
function setup(hands, top, opts = {}, extra = {}) {
  const g = OneCardGame(rng);
  g.start(hands.length, { limit: 20, ...opts }, 'normal');
  const S = g.state;
  const used = new Set([...hands.flat(), top]);
  S.hands = hands.map(h => h.slice());
  S.top = top; S.suit = top >= 52 ? -1 : Math.floor(top / 13); S.rank = top >= 52 ? -1 : top % 13;
  S.deck = [...Array(54).keys()].filter(c => !used.has(c)).reverse();
  S.disc = []; S.pending = 0; S.power = 0; S.turn = 0; S.dir = 1; S.uno = -1; S.phase = 'play';
  S.active = hands.map(() => true); S.fin = []; S.elim = [];
  Object.assign(S, extra);
  return g;
}
const tests = [];
const T = (n, f) => tests.push([n, f]);

T('setup deals and flips a plain card', () => {
  for (let i = 0; i < 50; i++) {
    const g = OneCardGame(rng); g.start(4, { limit: 20 }, 'normal');
    const S = g.state;
    assert.equal(S.hands.reduce((a, h) => a + h.length, 0) + S.deck.length + 1, 54);
    assert.ok(![0, 1, 6, 10, 11, 12].includes(S.top % 13) && S.top < 52);
  }
  const g = OneCardGame(rng); g.start(3, { joker: false }, 'normal');
  assert.equal(g.state.hands.flat().length + g.state.deck.length + 1, 52);
});
T('match by suit or rank, joker always', () => {
  const g = setup([[id(1, 3), id(2, 4), id(2, 8), 52], [id(3, 5)]], id(1, 8));
  assert.ok(g.legal(0, id(1, 3)));   // same suit
  assert.ok(g.legal(0, id(2, 8)));   // same rank
  assert.ok(!g.legal(0, id(2, 4)));
  assert.ok(g.legal(0, 52));
});
T('attack values: A 3, spade A 5, 2 2, jokers 5/7', () => {
  const g = setup([[0], [1]], id(1, 4));
  assert.deepEqual([id(1, 0), id(0, 0), id(2, 1), 52, 53, id(1, 5)].map(g.power), [3, 5, 2, 5, 7, 0]);
  const h = setup([[0], [1]], id(1, 4), { atk: false });
  assert.deepEqual([id(1, 0), id(2, 1), 52].map(h.power), [0, 0, 5]);
});
T('attack: next player must draw the total when not defending', () => {
  const g = setup([[id(1, 1), id(1, 9)], [id(1, 6), id(3, 3)], [id(2, 2)]], id(1, 4));
  g.play(0, id(1, 1));
  assert.equal(g.state.pending, 2); assert.equal(g.state.turn, 1);
  assert.ok(!g.legal(1, id(1, 6)));            // a plain card is not allowed under attack
  assert.throws(() => g.play(1, id(1, 6)));
  const ev = g.draw(1);
  assert.equal(ev[0].n, 2); assert.equal(g.state.hands[1].length, 4);
  assert.equal(g.state.pending, 0); assert.equal(g.state.turn, 2);
});
T('stacking: 2 blocked by A, A blocked by joker, weaker cannot block', () => {
  const g = setup([[id(1, 1), id(2, 9)], [id(3, 0), id(3, 1), id(3, 9)], [53, id(2, 0)]], id(1, 4));
  g.play(0, id(1, 1));                        // +2
  assert.ok(g.legal(1, id(3, 0)) && g.legal(1, id(3, 1)));   // A and 2 both hold against a 2
  g.play(1, id(3, 0));                        // A: total 5
  assert.equal(g.state.pending, 5); assert.equal(g.state.power, 3); assert.equal(g.state.turn, 2);
  assert.ok(g.legal(2, 53) && g.legal(2, id(2, 0)));
  g.play(2, 53);                              // colour joker: 12
  assert.equal(g.state.pending, 12);
  assert.equal(g.state.turn, 0);
  assert.ok(!g.legal(0, id(2, 9)));
  const g2 = setup([[id(1, 0)], [id(3, 1), id(3, 9)]], id(1, 4));   // a 2 cannot block an A
  g2.play(0, id(1, 0)); assert.ok(!g2.legal(1, id(3, 1)));
});
T('spade A (+5) is blocked only by a joker or another spade A', () => {
  const g = setup([[id(0, 0), id(2, 4)], [id(1, 0), 52, id(2, 1), id(0, 5)]], id(0, 4));
  g.play(0, id(0, 0));
  assert.equal(g.state.pending, 5);
  assert.ok(!g.legal(1, id(1, 0)) && !g.legal(1, id(2, 1)));
  assert.ok(g.legal(1, 52));
});
T('after drawing an attack the top card stays and play continues by match', () => {
  const g = setup([[id(1, 1), id(1, 9)], [id(1, 6)], [id(1, 3), id(0, 3)]], id(1, 4));
  g.play(0, id(1, 1)); g.draw(1);
  assert.equal(g.state.turn, 2);
  assert.ok(g.legal(2, id(1, 3)) && !g.legal(2, id(0, 3)));
});
T('7 changes suit (and does nothing when switched off)', () => {
  const g = setup([[id(2, 6), id(0, 9)], [id(3, 3), id(0, 3), id(2, 2)]], id(2, 8));
  g.play(0, id(2, 6), 3);
  assert.equal(g.state.suit, 3);
  assert.ok(g.legal(1, id(3, 3)) && !g.legal(1, id(0, 3)));
  const h = setup([[id(2, 6), id(0, 9)], [id(3, 3)]], id(2, 8), { seven: false });
  h.play(0, id(2, 6), 3); assert.equal(h.state.suit, 2);
});
T('J skips, K plays again, Q reverses', () => {
  let g = setup([[id(1, 10), id(1, 2)], [id(1, 3)], [id(1, 4)]], id(1, 8));
  g.play(0, id(1, 10)); assert.equal(g.state.turn, 2);
  g = setup([[id(1, 12), id(1, 2)], [id(1, 3)], [id(1, 4)]], id(1, 8));
  g.play(0, id(1, 12)); assert.equal(g.state.turn, 0);
  g = setup([[id(1, 11), id(1, 2)], [id(1, 3)], [id(1, 4)]], id(1, 8));
  g.play(0, id(1, 11)); assert.equal(g.state.dir, -1); assert.equal(g.state.turn, 2);
  g = setup([[id(1, 11), id(1, 2)], [id(1, 3)]], id(1, 8));          // 2 players: Q = play again
  g.play(0, id(1, 11)); assert.equal(g.state.turn, 0);
  g = setup([[id(1, 10), id(1, 2)], [id(1, 3)]], id(1, 8));          // 2 players: J = play again
  g.play(0, id(1, 10)); assert.equal(g.state.turn, 0);
  g = setup([[id(1, 10), id(1, 12), id(1, 11), id(1, 2)], [id(1, 3)]], id(1, 8), { jack: false, king: false, queen: false });
  g.play(0, id(1, 10)); assert.equal(g.state.turn, 1);               // specials off
});
T('cannot draw while a card is playable; can when none', () => {
  const g = setup([[id(1, 3)], [id(2, 3)]], id(1, 8));
  assert.throws(() => g.draw(0));
  const h = setup([[id(0, 3), id(0, 5)], [id(2, 3)]], id(1, 8));
  const ev = h.draw(0); assert.equal(ev[0].n, 1); assert.equal(h.state.turn, 1);
});
T('one card: leaving one sets uno; call clears; catch gives a penalty card', () => {
  let g = setup([[id(1, 3), id(1, 4)], [id(2, 9)], [id(3, 9)]], id(1, 8));
  g.play(0, id(1, 3)); assert.equal(g.state.uno, 0);
  assert.ok(g.callUno(0)); assert.equal(g.state.uno, -1);
  g = setup([[id(1, 3), id(1, 4)], [id(2, 9), id(1, 2)], [id(3, 9)]], id(1, 8));
  g.play(0, id(1, 3));
  const ev = g.catchUno(1);
  assert.equal(ev[0].k, 'catch'); assert.equal(g.state.hands[0].length, 2); assert.equal(g.state.uno, -1);
  assert.deepEqual(g.catchUno(1), []);
  g = setup([[id(1, 3), id(1, 4)], [id(1, 9), id(1, 2), id(3, 2)], [id(3, 9)]], id(1, 8));
  g.play(0, id(1, 3)); g.play(1, id(1, 9));
  assert.equal(g.state.uno, -1);                   // next player acted: too late to catch
  assert.equal(g.catchUno(2).length, 0);
});
T('emptying the hand ranks; game continues until one is left', () => {
  const g = setup([[id(1, 3)], [id(2, 9), id(1, 2)], [id(3, 9), id(3, 8)]], id(1, 8));
  g.play(0, id(1, 3));
  assert.deepEqual(g.state.fin, [0]); assert.equal(g.state.phase, 'play'); assert.equal(g.state.turn, 1);
  assert.equal(g.state.active[0], false);
  g.play(1, id(1, 2)); assert.equal(g.state.turn, 2);   // seat 0 skipped
});
T('two players: first out ends the game with ranks', () => {
  const g = setup([[id(1, 3)], [id(2, 9)]], id(1, 8));
  g.play(0, id(1, 3));
  assert.equal(g.state.phase, 'over'); assert.deepEqual(g.state.ranks, [0, 1]);
});
T('hand limit eliminates and ranks last', () => {
  const hand1 = [];
  for (let c = 0; hand1.length < 19; c++) if (c % 13 !== 6 && c !== id(1, 1) && c !== id(1, 9) && c !== id(1, 3) && c !== id(1, 4)) hand1.push(c);
  const g = setup([[id(1, 1), id(1, 9)], hand1, [id(1, 3)]], id(1, 4), { limit: 20 });
  g.play(0, id(1, 1));
  const ev = g.draw(1);
  assert.ok(ev.some(e => e.k === 'elim'));
  assert.equal(g.state.hands[1].length, 0); assert.equal(g.state.active[1], false);
  assert.equal(g.state.turn, 2);
  g.play(2, id(1, 3));      // out
  assert.equal(g.state.phase, 'over');
  assert.deepEqual(g.state.ranks, [2, 0, 1]);
});
T('deck reshuffles from the discard', () => {
  const g = setup([[id(0, 3), id(0, 5)], [id(2, 3)]], id(1, 8));
  g.state.disc = [id(3, 1), id(3, 2), id(3, 4)]; g.state.deck = [];
  const ev = g.draw(0); assert.equal(ev[0].n, 1); assert.equal(g.state.deck.length, 2);
});
T('300 AI-only games terminate, with random rule sets and sizes', () => {
  let totalTurns = 0;
  for (let i = 0; i < 300; i++) {
    const n = 2 + (i % 4), level = ['easy', 'normal', 'hard'][i % 3];
    const g = OneCardGame(rng);
    const opts = { limit: [15, 20, 0][i % 3] };
    for (const k of ['atk', 'joker', 'seven', 'jack', 'queen', 'king']) opts[k] = rng() > 0.15;
    g.start(n, opts, level);
    const S = g.state; let guard = 0;
    while (S.phase === 'play') {
      const all = S.hands.reduce((a, h) => a + h.length, 0) + S.deck.length + S.disc.length + 1;
      assert.equal(all, opts.joker ? 54 : 52, 'cards conserved');
      assert.ok(S.active[S.turn], 'active seat to move');
      g.aiStep(S.turn);
      if (++guard > 5000) throw new Error('did not terminate');
    }
    totalTurns += guard;
    assert.equal(S.ranks.length, n); assert.equal(new Set(S.ranks).size, n);
  }
  console.log('  avg turns', Math.round(totalTurns / 300));
});
T('AI defends with the weakest holding card and saves attacks otherwise', () => {
  let g = setup([[id(2, 1), id(2, 0), 53, id(1, 5)], [id(1, 3)]], id(1, 4), {}, { pending: 2, power: 2 });
  g.state.level = 'hard';
  assert.equal(g.aiChoose(0).id, id(2, 1));
  g = setup([[id(1, 5), id(1, 0), id(1, 2), id(2, 4)], [id(1, 3), id(1, 7), id(1, 8), id(1, 9)]], id(1, 4));
  g.state.level = 'hard';
  assert.notEqual(g.aiChoose(0).id, id(1, 0));        // keeps the A while the next player has many cards
  g = setup([[id(1, 5), id(1, 0), id(1, 2), id(2, 4)], [id(1, 3), id(1, 7)]], id(1, 4));
  g.state.level = 'hard';
  assert.equal(g.aiChoose(0).id, id(1, 0));           // next player is close to winning: attack
});
T('AI picks the suit it holds most after a 7', () => {
  const g = setup([[id(2, 6), id(3, 1), id(3, 5), id(3, 9)], [id(1, 3), id(1, 7), id(1, 8)]], id(2, 8));
  g.state.level = 'hard';
  const c = g.aiChoose(0);
  assert.equal(c.id, id(2, 6)); assert.equal(c.suit, 3);   // the 7 is the only playable card
});
let fail = 0;
for (const [n, f] of tests) { try { f(); console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, '\n', e.message.split('\n')[0], e.stack.split('\n')[2]); } }
console.log(fail ? `${fail} failed` : 'all passed');
process.exit(fail ? 1 : 0);
