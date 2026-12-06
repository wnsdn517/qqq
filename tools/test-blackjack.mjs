// Node tests for the DOM-free engine inside web/blackjack.html:  node tools/test-blackjack.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'blackjack.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.BlackjackGame = BlackjackGame;', ctx);
const { BlackjackGame } = ctx;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// card ids: rank = id % 13 (0 = A, 1 = 2 ... 9 = 10, 10 = J ... 12 = K). C[x] maps a face to an id.
const C = { A: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9, J: 10, Q: 11, K: 12 };
const cards = (...r) => r.map(x => C[x]);
const sortK = v => Array.isArray(v) ? [...v].map(sortK) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortK(v[k])])) : v;
const deq = (a, b, m) => assert.equal(JSON.stringify(sortK(a)), JSON.stringify(sortK(b)), m);
let n = 0; const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };
const g0 = BlackjackGame(rng(1));
const { total, settleHand, basicStrategy } = g0;

ok('totals', () => {
  deq(total(cards('A', 'K')), { t: 21, soft: true });
  deq(total(cards('A', 'A', 9)), { t: 21, soft: true });
  deq(total(cards('A', 'A', 'K')), { t: 12, soft: false });
  deq(total(cards('A', 6, 'K')), { t: 17, soft: false });
  deq(total(cards(5, 6)), { t: 11, soft: false });
});
const hand = (cs, bet = 100, split = false) => ({ cards: cs, bet, split });
ok('payouts', () => {
  const d20 = cards('K', 'Q'), d19 = cards(10, 9), dBJ = cards('A', 'K'), dBust = cards('K', 6, 8);
  deq(settleHand(hand(cards('A', 'K')), d20), { res: 'bj', ret: 250 });          // 3:2
  deq(settleHand(hand(cards('A', 'K')), dBJ), { res: 'push', ret: 100 });
  deq(settleHand(hand(cards('K', 'Q')), dBJ), { res: 'lose', ret: 0 });
  deq(settleHand(hand(cards('K', 5, 6)), d19), { res: 'win', ret: 200 });
  deq(settleHand(hand(cards('K', 8)), d19), { res: 'lose', ret: 0 });
  deq(settleHand(hand(cards('K', 9)), d19), { res: 'push', ret: 100 });
  deq(settleHand(hand(cards('K', 6, 8)), d20), { res: 'bust', ret: 0 });
  deq(settleHand(hand(cards('K', 6, 8)), dBust), { res: 'bust', ret: 0 });     // player busts first
  deq(settleHand(hand(cards('K', 2)), dBust), { res: 'win', ret: 200 });
  deq(settleHand(hand(cards('A', 'K'), 100, true), d20), { res: 'win', ret: 200 }); // 21 after a split is not a blackjack
  deq(settleHand(hand(cards('A', 5, 5)), cards('K', 'Q')), { res: 'win', ret: 200 }); // 3-card 21 beats 20
  deq(settleHand(hand(cards('A', 5, 5)), cards('A', 'K')), { res: 'lose', ret: 0 }); // dealer blackjack beats a 3-card 21
});

// rig the shoe: seq[0] is dealt first (draw() pops from the end); filler 2s follow
function rigged(seq, opt, nAI = 0) {
  const G = BlackjackGame(rng(7), opt);
  G.init(nAI, 1000);
  G.state.shoe = Array(100).fill(C[2]).concat(seq.slice().reverse());
  G.state.shoeSize = 312;
  if (opt && opt.stand17 !== undefined) G.state.stand17 = opt.stand17;
  return G;
}
// deal order with one seat: player, dealer(up), player, dealer(hole)
ok('blackjack pays 3:2', () => {
  const G = rigged([C.A, C[9], C.K, C[7]]);
  G.setBet(100); G.deal();
  assert.equal(G.state.phase, 'dealer');         // the only hand is a natural: nothing left to play
  while (G.dealerStep());
  assert.equal(G.state.phase, 'done');
  assert.equal(G.state.seats[0].chips, 900 + 250);
});
ok('dealer blackjack on a ten: peek ends the round, player loses', () => {
  const G = rigged([C[10], C.K, C[9], C.A]);
  G.setBet(100); G.deal();
  assert.equal(G.state.phase, 'done');
  assert.equal(G.state.seats[0].chips, 900);
});
ok('player and dealer blackjack push', () => {
  const G = rigged([C.A, C.A, C.K, C.K]);
  G.setBet(100); G.deal(); G.insurance(false);
  assert.equal(G.state.phase, 'done');
  assert.equal(G.state.seats[0].chips, 1000);
});
ok('insurance pays 2:1 on a dealer blackjack', () => {
  const G = rigged([C[10], C.A, C[9], C.K]);
  G.setBet(100); G.deal();
  assert.equal(G.state.phase, 'insurance');
  G.insurance(true);
  assert.equal(G.state.phase, 'done');
  assert.equal(G.state.seats[0].chips, 1000 - 100 - 50 + 150);   // the bet is lost, the insurance returns 3x
});
ok('insurance is lost when the dealer has no blackjack; play continues', () => {
  const G = rigged([C[10], C.A, C[9], C[6]]);
  G.setBet(100); G.deal(); G.insurance(true);
  assert.equal(G.state.phase, 'play');
  assert.equal(G.state.seats[0].chips, 850);
  G.act('stand');
  while (G.dealerStep());   // dealer A+6 = soft 17 -> stands (S17), player 19 wins
  assert.equal(G.state.seats[0].chips, 850 + 200);
});
ok('soft 17: stand vs hit toggle', () => {
  for (const [s17, expectCards] of [[true, 2], [false, 3]]) {
    const G = rigged([C[10], C.A, C[9], C[6], C[2]], { stand17: s17 });
    G.setBet(10); G.deal(); G.insurance(false); G.act('stand');
    while (G.dealerStep());
    assert.equal(G.state.dealer.length, expectCards, 'stand17=' + s17);
  }
});
ok('double: one card, bet doubled, payout on the doubled bet', () => {
  const G = rigged([C[5], C[6], C[6], C.K, C[10]]);   // player 5,6 = 11; dealer 6 up + K hole; double draws a 10 -> 21
  G.setBet(100); G.deal();
  assert.ok(G.legal().double);
  G.act('double');
  assert.equal(G.state.seats[0].hands[0].bet, 200);
  assert.equal(G.state.seats[0].hands[0].cards.length, 3);
  assert.equal(G.state.phase, 'dealer');
  while (G.dealerStep());                              // dealer 16 draws a filler 2 -> 18
  assert.equal(G.state.seats[0].chips, 800 + 400);
});
ok('split: two hands, independent results, stakes match', () => {
  // player 8,8 ; dealer 6 up, 10 hole ; split gives 3 to hand 1 and K to hand 2; hand 1 then hits a 10 (21)
  const G = rigged([C[8], C[6], C[8], C[10], C[3], C.K, C[10]]);
  G.setBet(100); G.deal();
  assert.ok(G.legal().split);
  G.act('split');
  const hs = G.state.seats[0].hands;
  assert.equal(hs.length, 2);
  assert.equal(G.state.seats[0].chips, 800);
  deq([...hs[0].cards], [C[8], C[3]]); deq([...hs[1].cards], [C[8], C.K]);
  G.act('hit');                                         // hand 1: 8+3+10 = 21
  assert.equal(G.state.cur.h, 1);
  G.act('stand');                                       // hand 2: 18
  while (G.dealerStep());                               // dealer 16 draws a filler 2 -> 18
  assert.equal(hs[0].res, 'win'); assert.equal(hs[1].res, 'push');
  assert.equal(G.state.seats[0].chips, 800 + 200 + 100);
});
ok('split aces: one card each, no further action; 21 is paid 1:1', () => {
  const G = rigged([C.A, C[6], C.A, C[10], C.K, C[10]]);
  G.setBet(100); G.deal();
  G.act('split');
  const hs = G.state.seats[0].hands;
  assert.ok(hs.every(h => h.done));
  assert.equal(G.state.phase, 'dealer');
  while (G.dealerStep());
  assert.equal(hs[0].res, 'win');   // A+K = 21 beats dealer 6+10+2 = 18
  assert.equal(hs[0].ret, 200);
});
ok('split limit of 4 hands', () => {
  const G = rigged([C[8], C[6], C[8], C[10], C[8], C[8], C[8], C[8], C[8], C[8]]);
  G.setBet(10); G.deal();
  for (let i = 0; i < 3; i++) { assert.ok(G.legal().split); G.act('split'); }
  assert.equal(G.state.seats[0].hands.length, 4);
  assert.ok(!G.legal().split);
});
ok('cannot double/split without chips', () => {
  const G = BlackjackGame(rng(3)); G.init(0, 100);
  G.state.shoe = Array(50).fill(C[2]).concat([C[8], C[10], C[8], C[6]].reverse());
  G.setBet(100); G.deal();
  assert.ok(!G.legal().double && !G.legal().split);
  assert.throws(() => G.act('double'));
});
ok('bet validation', () => {
  const G = BlackjackGame(rng(3)); G.init(0, 100);
  G.setBet(500); assert.ok(!G.betOk());   // more than the stack
  G.setBet(5); assert.ok(!G.betOk());
  G.setBet(100); assert.ok(G.betOk());
  const H = BlackjackGame(rng(3)); H.init(0, 5000);
  H.setBet(600); assert.ok(!H.betOk());
});
ok('all hands bust: dealer does not draw', () => {
  const G = rigged([C[10], C[6], C[6], C[10], C.K]);
  G.setBet(10); G.deal();
  G.act('hit');
  assert.equal(G.state.phase, 'dealer');
  assert.equal(G.dealerStep(), false);
  assert.equal(G.state.dealer.length, 2);
  assert.equal(G.state.seats[0].hands[0].res, 'bust');
});
ok('basic strategy samples', () => {
  const all = { hit: true, stand: true, double: true, split: true }, noDbl = { hit: true, stand: true, double: false, split: false };
  const bs = (cs, up, can = all, s17 = true) => basicStrategy(cs, up, can, s17);
  assert.equal(bs(cards('A', 'A'), 10), 'split');
  assert.equal(bs(cards(8, 8), 11), 'split');
  assert.equal(bs(cards(10, 'K'), 6), 'stand');
  assert.equal(bs(cards(5, 5), 6), 'double');
  assert.equal(bs(cards(5, 5), 10), 'hit');
  assert.equal(bs(cards(9, 9), 7), 'stand');
  assert.equal(bs(cards(9, 9), 6), 'split');
  assert.equal(bs(cards(6, 5), 6), 'double');
  assert.equal(bs(cards(6, 5), 6, noDbl), 'hit');
  assert.equal(bs(cards('J', 6), 10), 'hit');
  assert.equal(bs(cards('J', 6), 6), 'stand');
  assert.equal(bs(cards(10, 2), 4), 'stand');
  assert.equal(bs(cards(10, 2), 3), 'hit');
  assert.equal(bs(cards('A', 6), 3), 'double');
  assert.equal(bs(cards('A', 7), 6), 'double');
  assert.equal(bs(cards('A', 7), 6, noDbl), 'stand');
  assert.equal(bs(cards('A', 7), 9), 'hit');
  assert.equal(bs(cards('A', 8), 6), 'stand');
  assert.equal(bs(cards('A', 8), 6, all, false), 'double');
  assert.equal(bs(cards(6, 5), 11), 'hit');
  assert.equal(bs(cards(6, 5), 11, all, false), 'double');
  assert.equal(bs(cards(4, 4), 5), 'split');
  assert.equal(bs(cards(7, 7), 8), 'hit');
  assert.equal(bs(cards('K', 'K'), 5), 'stand');
});

// many full rounds: every seat plays basic strategy; chips are conserved per round, nothing throws, the shoe reshuffles
ok('simulation: chip accounting and termination', () => {
  let rounds = 0, bjs = 0, splits = 0, doubles = 0, ins = 0, reshuf = 0, net = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const G = BlackjackGame(rng(seed), { stand17: seed % 2 === 0 });
    G.state.stand17 = seed % 2 === 0;
    G.init(2, 1000);
    for (let r = 0; r < 150; r++) {
      const S = G.state;
      if (S.seats[0].chips < 10) S.seats[0].chips += 1000;
      const before = S.seats.map(p => p.chips);
      G.setBet(Math.min(10 * (1 + (r % 5)), Math.floor(S.seats[0].chips / 10) * 10));
      G.deal();
      const start = S.seats.map((p, i) => i === 0 ? before[0] : (before[i] < 10 ? before[i] + 1000 : before[i]));
      if (S.phase === 'insurance') { G.insurance(r % 3 === 0); ins++; }
      let guard = 0;
      while (S.phase === 'play') {
        if (++guard > 400) throw new Error('play loop');
        const a = G.advice();
        if (a === 'split') splits++; if (a === 'double') doubles++;
        G.act(a);
      }
      guard = 0;
      while (S.phase === 'dealer') { if (++guard > 40) throw new Error('dealer loop'); if (!G.dealerStep()) break; }
      assert.equal(S.phase, 'done');
      S.seats.forEach((p, i) => {
        assert.ok(Number.isInteger(p.chips) && p.chips >= 0, 'chips ' + p.chips);
        assert.equal(p.chips, start[i] + S.summary.seats[i].net);
      });
      net += S.summary.seats[0].net; rounds++;
      for (const p of S.seats) for (const h of p.hands) if (h.res === 'bj') bjs++;
      G.newRound(); if (S.reshuffled) reshuf++;
    }
  }
  assert.ok(rounds === 6000 && bjs > 100 && splits > 20 && doubles > 200 && reshuf > 20, JSON.stringify({ rounds, bjs, splits, doubles, reshuf }));
  console.log(`  sim: ${rounds} rounds, ${bjs} blackjacks, ${splits} splits, ${doubles} doubles, ${reshuf} reshuffles, ${ins} insurance offers, human net ${net}`);
});
console.log(`blackjack engine: ${n} test groups passed`);
