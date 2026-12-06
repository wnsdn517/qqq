// Node tests for the DOM-free engine inside web/holdem.html:  node tools/test-holdem.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'holdem.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.handScore = handScore; this.handName = handName; this.buildPots = buildPots; this.chen = chen; this.HoldemGame = HoldemGame;', ctx);
const { handScore, handName, buildPots, chen, HoldemGame } = ctx;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// card strings: rank 23456789TJQKA, suit shdc  ->  id = suit * 13 + rank (engine ids: rank 0 = 2 ... 12 = A)
const RANKS = '23456789TJQKA', SUITS = 'shdc';
const card = s => SUITS.indexOf(s[1]) * 13 + RANKS.indexOf(s[0]);
const cards = str => str.trim().split(/\s+/).map(card);

// independent reference: best 5-card tuple [category, r1..r5] (categories as the engine: 0 high card ... 8 straight flush)
function ref5(cs) {
  const r = cs.map(c => c % 13), s = cs.map(c => Math.floor(c / 13));
  const cnt = new Map(); for (const x of r) cnt.set(x, (cnt.get(x) || 0) + 1);
  const groups = [...cnt].map(([rank, n]) => [n, rank]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const flush = s.every(x => x === s[0]);
  const uniq = [...new Set(r)].sort((a, b) => b - a);
  let sh = -1;
  if (uniq.length === 5) { if (uniq[0] - uniq[4] === 4) sh = uniq[0]; else if (uniq.join() === '12,3,2,1,0') sh = 3; }
  let cat, ranks;
  if (sh >= 0 && flush) [cat, ranks] = [8, [sh]];
  else if (groups[0][0] === 4) [cat, ranks] = [7, [groups[0][1], groups[1][1]]];
  else if (groups[0][0] === 3 && groups[1][0] >= 2) [cat, ranks] = [6, [groups[0][1], Math.max(...groups.slice(1).filter(g => g[0] >= 2).map(g => g[1]))]];
  else if (flush) [cat, ranks] = [5, uniq];
  else if (sh >= 0) [cat, ranks] = [4, [sh]];
  else if (groups[0][0] === 3) [cat, ranks] = [3, groups.map(g => g[1])];
  else if (groups[0][0] === 2 && groups[1][0] === 2) [cat, ranks] = [2, groups.map(g => g[1])];
  else if (groups[0][0] === 2) [cat, ranks] = [1, groups.map(g => g[1])];
  else [cat, ranks] = [0, uniq];
  return [cat, ...ranks, 0, 0, 0, 0, 0].slice(0, 6);
}
function refBest7(cs) {
  let best = null;
  for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) {
    const five = cs.filter((_, i) => i !== a && i !== b);
    if (five.length !== 5) continue;
    const t = ref5(five);
    if (!best || cmp(t, best) > 0) best = t;
  }
  return best;
}
const cmp = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const dec = s => [s >> 20, (s >> 16) & 15, (s >> 12) & 15, (s >> 8) & 15, (s >> 4) & 15, s & 15];

// arrays made inside the vm context have another prototype: compare as JSON
const eqJ = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
let n = 0; const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };

ok('hand ranking ladder', () => {
  const sc = s => handScore(cards(s));
  const order = [
    'As Ks Qs Js Ts',   // royal flush
    '9h 8h 7h 6h 5h',   // straight flush
    '7c 7d 7h 7s Kc',   // quads
    'Kc Kd Kh 4c 4d',   // full house
    'Ah 9h 6h 4h 2h',   // flush
    '5s 6h 7d 8c 9s',   // straight
    '9c 9d 9h Kc 4s',   // trips
    'Qc Qd 5c 5h As',   // two pair
    '8c 8d Ah 5c 3d',   // pair
    'As Kd 9h 7c 3s',   // high card
  ];
  for (let i = 0; i + 1 < order.length; i++) assert.ok(sc(order[i]) > sc(order[i + 1]), order[i] + ' > ' + order[i + 1]);
  assert.equal(handName(sc(order[0])), '로열 플러시');
  assert.equal(handName(sc(order[1])), '스트레이트 플러시');
  assert.equal(handName(sc(order[3])), '풀하우스');
  assert.equal(handName(sc(order[9])), '하이카드');
});

ok('wheel straight is the lowest straight', () => {
  const wheel = handScore(cards('Ah 2c 3d 4s 5h')), six = handScore(cards('2h 3c 4d 5s 6h'));
  assert.equal(handName(wheel), '스트레이트');
  assert.ok(six > wheel);
  assert.ok(wheel > handScore(cards('Ah Ac Kd Qs 9h')));  // a straight beats a pair
  assert.equal(handName(handScore(cards('Ah 2h 3h 4h 5h'))), '스트레이트 플러시');
});

ok('ties and kickers', () => {
  const board = 'Ah Kd Qc Js Td';
  assert.equal(handScore(cards('2c 3d ' + board)), handScore(cards('4c 5d ' + board)), 'board plays');
  assert.ok(handScore(cards('Ac Kc ' + '2d 7s 9h')) > handScore(cards('Ad Qc ' + '2s 7h 9c')), 'AK kicker beats AQ');
  assert.ok(handScore(cards('Ac Kc 2d 7s 9h')) === handScore(cards('Ad Kd 2s 7h 9c')), 'AK vs AK equal');
  assert.equal(handName(handScore(cards('Ac Ad Ks Kd Qh 2s 3c'))), '투 페어');
  // two pair plus a third pair: the kicker is the best leftover card (Q), not the third pair's partner
  assert.equal(dec(handScore(cards('Ac Ad Kc Kd Qh Qs 2c'))).join(), [2, 12, 11, 10, 0, 0].join());
  // full house: 7s full of Ks beats 7s full of 4s; 777 44 88 -> the 8 pair is the pair (index 6)
  assert.ok(handScore(cards('7c 7d 7h Kc Ks 2d 3c')) > handScore(cards('7s 7d 7h 4c 4s 2d 3c')));
  assert.equal(dec(handScore(cards('7c 7d 7h 4c 4s 8d 8c')))[2], 6);
  assert.ok(handScore(cards('Ah Kh Qh Jh 9h 2c 3d')) > handScore(cards('2h 3h 4h 5h 7h 9c Kd')), 'flush ace-high beats flush 7-high');
  // flush beats straight, full house beats flush
  assert.ok(handScore(cards('2h 5h 9h Jh Kh 3c 4d')) > handScore(cards('5s 6h 7d 8c 9s 2c 2d')));
  assert.ok(handScore(cards('2c 2d 2h 3s 3c Ks 9d')) > handScore(cards('2h 5h 9h Jh Kh 3c 4d')));
});

ok('engine equals the reference on 20000 random 7-card hands', () => {
  const R = rng(99);
  for (let t = 0; t < 20000; t++) {
    const pool = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 0; i < 7; i++) { const j = i + Math.floor(R() * (52 - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const hand = pool.slice(0, 7);
    const got = dec(handScore(hand));
    const want = refBest7(hand);
    eqJ(got, want, 'hand ' + hand.join(','));
  }
});

ok('side pots: layers, folded players, conservation', () => {
  const a = buildPots([{ total: 100 }, { total: 300 }, { total: 500 }]);
  eqJ(a.map(p => [p.amount, p.eligible]), [[300, [0, 1, 2]], [400, [1, 2]], [200, [2]]]);
  const b = buildPots([{ total: 50, folded: true }, { total: 100 }, { total: 100 }]);
  eqJ(b.map(p => [p.amount, p.eligible]), [[250, [1, 2]]]);
  // a folded player's chips stay in the pot but they cannot win it
  const c = buildPots([{ total: 200, folded: true }, { total: 100 }, { total: 100 }]);
  eqJ(c.map(p => [p.amount, p.eligible]), [[400, [1, 2]]]);
  const R = rng(5);
  for (let t = 0; t < 2000; t++) {
    const ps = Array.from({ length: 2 + Math.floor(R() * 5) }, () => ({ total: R() < 0.2 ? 0 : Math.floor(R() * 20) * 10, folded: R() < 0.3 }));
    if (!ps.some(p => !p.folded && p.total > 0)) continue;   // a real hand always has a live contributor
    const pots = buildPots(ps);
    assert.equal(pots.reduce((x, p) => x + p.amount, 0), ps.reduce((x, p) => x + p.total, 0));
    for (const p of pots) for (const i of p.eligible) assert.ok(!ps[i].folded && ps[i].total > 0);
  }
});

ok('preflop chart (Chen formula) sanity', () => {
  assert.equal(chen(cards('Ah')[0], cards('As')[0]), 20);   // AA
  assert.equal(chen(cards('7c')[0], cards('2d')[0]), -1);   // 72 offsuit
  assert.ok(chen(cards('Ks')[0], cards('Qs')[0]) > chen(cards('Ks')[0], cards('Qd')[0]));  // suited beats offsuit
});

ok('equity: AA vs one random hand ~85%, 72o ~34%', () => {
  const G = HoldemGame(rng(11));
  const aa = G.equity(cards('As Ad'), [], 1, 4000), t72 = G.equity(cards('7c 2d'), [], 1, 4000);
  assert.ok(Math.abs(aa - 0.852) < 0.03, 'AA ' + aa);
  assert.ok(Math.abs(t72 - 0.345) < 0.03, '72o ' + t72);
});

// rules through the public API
ok('blinds, first to act, check/raise legality', () => {
  const G = HoldemGame(rng(21), { sims: 20 });
  G.start(3, { level: 'normal', speed: 'normal' });
  const S = G.state;
  assert.equal(S.sb, 10); assert.equal(S.bb, 20);
  assert.equal(G.pot(), 30);
  assert.equal(S.phase, 'bet');
  const L = G.legal(S.toAct);
  assert.equal(L.canCheck, false);                    // first to act faces the big blind
  assert.equal(L.toCall, 20);
  assert.throws(() => G.act((S.toAct + 1) % 3, { type: 'check' }), /not your turn/);
  assert.throws(() => G.act(S.toAct, { type: 'check' }), /cannot check/);
  assert.doesNotThrow(() => G.act(S.toAct, { type: 'call' }));
});

ok('a tournament of AI-only hands conserves chips and ends with one winner', () => {
  const runs = [];
  for (let seed = 1; seed <= 30; seed++) {
    const n = 3 + (seed % 4);                       // 3..6 players
    const level = ['easy', 'normal', 'hard'][seed % 3], speed = ['slow', 'normal', 'fast'][seed % 3];
    const G = HoldemGame(rng(seed), { sims: 30 });
    G.start(n, { level, speed });
    const total = n * 1000;
    let hands = 0, guard = 0, sidePots = 0;
    // during a hand the stacks plus what each seat put in this hand; between hands just the stacks
    const check = () => {
      const inHand = G.state.phase !== 'hand-over' && G.state.phase !== 'over';
      const sum = G.state.players.reduce((a, p) => a + p.chips + (inHand ? p.total : 0), 0);
      assert.equal(sum, total, `chips not conserved (seed ${seed}, ${G.state.phase})`);
      for (const p of G.state.players) assert.ok(Number.isInteger(p.chips) && p.chips >= 0);
    };
    check();
    while (G.state.phase !== 'over') {
      if (++guard > 300000) throw new Error('no end, seed ' + seed);
      const S = G.state;
      check();
      if (S.phase === 'bet') {
        const i = S.toAct;
        G.act(i, G.decide(i));
      } else if (S.phase === 'street-end') {
        G.advance();
      } else if (S.phase === 'hand-over') {
        check();
        if (S.result && S.result.pots && S.result.pots.length > 1) sidePots++;
        for (const p of S.players) assert.equal(p.bet, 0);
        G.nextHand(); hands++;
      } else throw new Error('unexpected phase ' + S.phase);
    }
    check();
    const left = G.state.players.filter(p => !p.out);
    assert.equal(left.length, 1, 'one player left');
    assert.equal(left[0].chips, total, 'winner has all chips');
    assert.equal(G.state.players.filter(p => p.out && p.place).length, n - 1, 'every other place is set');
    assert.ok(G.state.humanPlace >= 1 && G.state.humanPlace <= n);
    runs.push({ n, hands, sidePots });
  }
  const totalHands = runs.reduce((a, r) => a + r.hands, 0), sp = runs.reduce((a, r) => a + r.sidePots, 0);
  assert.ok(totalHands > 300, 'hands: ' + totalHands);
  console.log(`  sim: ${runs.length} tournaments, ${totalHands} hands, ${sp} hands with side pots`);
});

console.log(`holdem engine: ${n} test groups passed`);
