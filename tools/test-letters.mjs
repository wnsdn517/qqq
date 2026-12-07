// node tools/test-letters.mjs : rules engine + AI tests for web/letters.html (engine is cut out between the markers)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'letters.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /\/\* BEGIN ENGINE \*\/([\s\S]*?)\/\* END ENGINE \*\//.exec(html);
if (!m) throw new Error('engine block not found in web/letters.html');
const LoveLetterGame = new Function(m[1] + '\nreturn LoveLetterGame;')();

let seed = 12345;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const fresh = (n = 3, r = rng) => { const g = LoveLetterGame(r); g.start(n); return g; };
const clone = o => JSON.parse(JSON.stringify(o));

// A controlled position: S.p hands/discards set by the test, the turn at seat `turn`, `deck` given.
// The engine state is replaced wholesale through load(), so the rules under test are the real functions.
function position({ n = 3, hands, deck = [1, 1, 2, 3], turn = 0, disc, aside = 2, faceUp = [], starter = turn, mem }) {
  const g = fresh(n);
  const S = clone(g.state());
  S.p.forEach((p, q) => { p.hand = (hands[q] ?? []).slice(); p.disc = (disc?.[q] ?? []).slice(); p.out = p.hand.length === 0 && !(hands[q]); p.prot = false; p.tok = 0; });
  S.deck = deck.slice(); S.aside = aside; S.faceUp = faceUp.slice(); S.turn = turn; S.phase = 'play'; S.starter = starter;
  S.mem = S.p.map(() => ({}));
  if (mem) for (const [s, t, e] of mem) S.mem[s][t] = e;
  S.over = false; S.winners = []; S.last = null; S.reveal = null;
  g.load(S);
  return g;
}
const act = (g, seat, card, t = -1, guess = 0) => {
  const hand = g.view(seat).hand;
  const i = hand.indexOf(card);
  assert.ok(i >= 0, `card ${card} not in hand ${hand}`);
  return { i, c: card, t, g: guess };
};

const tests = [];
const T = (name, f) => tests.push([name, f]);

T('setup: 16 cards, one face-down aside, 2 players remove 3 face up', () => {
  for (const [n, deck, faceUp] of [[2, 10, 3], [3, 12, 0], [4, 11, 0]]) {
    const g = fresh(n);
    const S = g.state();
    assert.equal(S.deck.length, deck, `deck for ${n}p`);
    assert.equal(S.faceUp.length, faceUp, `face-up for ${n}p`);
    const all = [...S.deck, S.aside, ...S.faceUp, ...S.p.map(p => p.hand[0])];
    assert.equal(all.length, 16);
    const count = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    all.forEach(c => count[c]++);
    assert.deepEqual(count.slice(1), [5, 2, 2, 2, 2, 1, 1, 1]);
    assert.equal(S.p.every(p => p.hand.length === 1), true);
  }
});

T('tokens to win: 2p 7, 3p 5, 4p 4 (spec value, BGA shows 6 at 2p)', () => {
  assert.equal(fresh(2).state().goal, 7);
  assert.equal(fresh(3).state().goal, 5);
  assert.equal(fresh(4).state().goal, 4);
});

T('turn: draw then play one card; the turn passes clockwise and skips out seats', () => {
  const g = position({ hands: [[1], [2], [3]], turn: 0, deck: [5, 5, 5] });
  g.startTurn();
  assert.equal(g.view(0).hand.length, 2);
  g.play(0, act(g, 0, 1, 1, 4));
  assert.equal(g.state().turn, 1);
});

T('Sentry (1): a hit knocks the target out, a miss only tells the table the card is not the guess', () => {
  const g = position({ hands: [[1, 4], [6], [3]], deck: [5, 5, 5], turn: 0 });
  const ev = g.play(0, { i: 0, c: 1, t: 1, g: 6 });
  assert.equal(ev.hit, true);
  assert.equal(g.state().p[1].out, true);
  assert.deepEqual(g.state().p[1].disc, [6]);

  const h = position({ hands: [[1, 4], [6], [3]], deck: [5, 5, 5], turn: 0 });
  const miss = h.play(0, { i: 0, c: 1, t: 1, g: 2 });
  assert.equal(miss.hit, false);
  assert.equal(h.state().p[1].out, false);
  // everyone learns the target does not hold 2 (public)
  for (const s of [0, 2]) assert.ok(h.state().mem[s][1].not.includes(2));
});

T('Sentry: guess 1 is never offered and no-target plays are void', () => {
  const g = position({ hands: [[1, 4], [6], [3]], deck: [5], turn: 0 });
  const acts = g.legal(g.view(0)).filter(a => a.c === 1);
  assert.ok(acts.length > 0);
  assert.ok(acts.every(a => a.g >= 2 && a.g <= 8));
  // every other player protected: Sentry has no target and is still played
  const h = position({ hands: [[1, 4], [6], [3]], deck: [5], turn: 0 });
  h.state().p[1].prot = true; h.state().p[2].prot = true;
  const la = h.legal(h.view(0)).filter(a => a.c === 1);
  assert.deepEqual(la, [{ i: 0, c: 1, t: -1, g: 0 }]);
  h.play(0, la[0]);
  assert.equal(h.state().p[1].out || h.state().p[2].out, false);
});

T('Astrologer (2): peek is private to the player, memory updated only for them', () => {
  const g = position({ hands: [[2, 4], [6], [3]], deck: [5, 5], turn: 0 });
  const before = clone(g.state().p);
  const ev = g.play(0, { i: 0, c: 2, t: 1, g: 0 });
  assert.deepEqual(ev.peek, { t: 1, v: 6 });
  assert.equal(g.state().mem[0][1].v, 6);
  assert.equal(g.state().mem[2][1], undefined, 'other seats learn nothing');
  assert.equal(g.state().p[1].hand[0], before[1].hand[0], 'target hand unchanged');
});

T('Steward (3): lower hand is out, tie does nothing, both remember the other card', () => {
  const g = position({ hands: [[3, 5], [4], [1]], deck: [5], turn: 0 });
  const ev = g.play(0, { i: 0, c: 3, t: 1, g: 0 });
  assert.equal(ev.cmp.lost, 1, 'hand 4 < kept 5, so seat 1 is out');
  assert.equal(g.state().p[1].out, true);
  assert.equal(g.state().mem[0][1].v, 4);
  assert.equal(g.state().mem[1][0].v, 5);

  const t = position({ hands: [[3, 4], [4], [1]], deck: [5], turn: 0 });
  const tie = t.play(0, { i: 0, c: 3, t: 1, g: 0 });
  assert.equal(tie.cmp.lost, -1);
  assert.equal(t.state().p[0].out || t.state().p[1].out, false);
});

T('Lady-in-Waiting (4): protects until own next turn; protected seats cannot be targeted by others', () => {
  const g = position({ hands: [[4, 5], [6], [3]], deck: [5, 5, 5], turn: 0 });
  g.play(0, { i: 0, c: 4, t: -1, g: 0 });
  assert.equal(g.state().p[0].prot, true);
  g.state().turn = 1;
  // seat 1 must not be able to target seat 0 with a King or Steward
  const v = g.view(1);
  assert.ok(!g.legal(v).some(a => a.t === 0 && a.c !== 5), 'protected seat is not targetable');
  // own turn: protection ends when the turn starts
  g.load(Object.assign(clone(g.state()), { turn: 0 }));
  g.startTurn();
  assert.equal(g.state().p[0].prot, false);
});

T('Heir (5): target discards and draws; discarding the Infanta eliminates; may target self', () => {
  const g = position({ hands: [[5, 3], [8], [2]], deck: [7, 7], turn: 0 });
  const ev = g.play(0, { i: 0, c: 5, t: 1, g: 0 });
  assert.equal(ev.prince, 1);
  assert.equal(g.state().p[1].out, true, 'Infanta discarded by Heir eliminates');
  assert.deepEqual(g.state().p[1].disc, [8]);

  const h = position({ hands: [[5, 3], [8], [2]], deck: [7, 7], turn: 0 });
  h.play(0, { i: 0, c: 5, t: 0, g: 0 });
  assert.equal(h.state().p[0].disc.at(-1), 3, 'self-target discards the kept card');
  assert.equal(h.state().p[0].hand.length, 1);
  assert.equal(h.state().p[0].hand[0], 7);
});

T('Heir: a protected other cannot be targeted, but Heir on self is always legal', () => {
  const g = position({ hands: [[5, 3], [6], [2]], deck: [7], turn: 0 });
  g.state().p[1].prot = true; g.state().p[2].prot = true;
  const targets = g.legal(g.view(0)).filter(a => a.c === 5).map(a => a.t);
  assert.deepEqual(targets, [0]);
});

T('Heir on empty pile: target takes the set-aside card', () => {
  const g = position({ hands: [[5, 3], [6], [2]], deck: [], aside: 7, turn: 0 });
  // skip the deck-out check: a draw is not needed for the Heir itself
  g.play(0, { i: 0, c: 5, t: 1, g: 0 });
  assert.deepEqual(g.state().p[1].hand, [7]);
  assert.equal(g.state().aside, 0);
});

T('Sovereign (6): swap hands; both remember what they gave', () => {
  const g = position({ hands: [[6, 2], [7], [1]], deck: [5], turn: 0 });
  const ev = g.play(0, { i: 0, c: 6, t: 1, g: 0 });
  assert.equal(ev.swap, true);
  assert.deepEqual(g.state().p[0].hand, [7]);
  assert.deepEqual(g.state().p[1].hand, [2]);
  assert.equal(g.state().mem[0][1].v, 2, 'seat 0 knows seat 1 now holds its card 2');
  assert.equal(g.state().mem[1][0].v, 7, 'seat 1 knows seat 0 holds its old card 7');
});

T('Dowager (7) is forced when held with Sovereign or Heir; not forced with Infanta', () => {
  const forced = position({ hands: [[7, 6], [1], [2]], deck: [5], turn: 0 });
  const kinds = [...new Set(forced.legal(forced.view(0)).map(a => a.c))];
  assert.deepEqual(kinds, [7]);
  const forced5 = position({ hands: [[7, 5], [1], [2]], deck: [5], turn: 0 });
  assert.deepEqual([...new Set(forced5.legal(forced5.view(0)).map(a => a.c))], [7]);
  const free = position({ hands: [[7, 8], [1], [2]], deck: [5], turn: 0 });
  assert.ok(free.legal(free.view(0)).some(a => a.c === 8));
});

T('Infanta (8): discarding it, by any means, eliminates', () => {
  const g = position({ hands: [[8, 3], [1], [2]], deck: [5], turn: 0 });
  const ev = g.play(0, { i: 0, c: 8, t: -1, g: 0 });
  assert.ok(ev.outs.includes(0));
  assert.equal(g.state().p[0].out, true);
  assert.equal(g.state().turn, 1);
});

T('round ends at once when one player is left (no reveal)', () => {
  const g = position({ hands: [[8, 3], [], [2]], deck: [5], turn: 0 });
  g.state().p[1].out = true;
  const ev = g.play(0, { i: 0, c: 8, t: -1, g: 0 });
  assert.ok(ev.roundEnd);
  assert.equal(g.state().phase, 'roundover');
  assert.deepEqual(g.state().last.winners, [2]);
  assert.equal(g.state().last.deck, false);
});

T('deck-out: the highest remaining card wins; equal cards: higher discard sum; still equal: all win', () => {
  const hi = position({ hands: [[5], [6], [2]], deck: [], turn: 0 });
  hi.startTurn();
  assert.equal(hi.state().phase, 'roundover');
  assert.deepEqual(hi.state().last.winners, [1]);
  assert.deepEqual(hi.state().p[1].tok, 1);

  const sum = position({ hands: [[6], [6], [2]], disc: [[1, 3], [5], []], deck: [], turn: 0 });
  sum.startTurn();
  assert.deepEqual(sum.state().last.winners, [1], 'equal cards: discards 1+3=4 vs 5, seat 1 wins');
});

T('deck-out tie on discard sums: both seats win', () => {
  const g = position({ hands: [[6], [6], [2]], disc: [[1, 3], [4], []], deck: [], turn: 0 });
  g.startTurn();
  assert.deepEqual(g.state().last.winners.slice().sort(), [0, 1]);
  assert.equal(g.state().p[0].tok, 1);
  assert.equal(g.state().p[1].tok, 1);
});

T('deck-out: the round ends when a player must draw with an empty pile', () => {
  const g = position({ hands: [[2], [3], [4]], deck: [], turn: 0 });
  const r = g.startTurn();
  assert.ok(r.roundEnd);
  assert.equal(g.state().phase, 'roundover');
});

T('game over: unique leader at the goal; a tie at the goal continues', () => {
  const won = position({ n: 4, hands: [[1], [1], [8], [1]], deck: [], turn: 2 });
  won.state().p.forEach((p, q) => { p.tok = q === 2 ? 3 : 0; });
  won.startTurn();
  assert.equal(won.state().over, true);
  assert.equal(won.state().champ, 2);

  const tie = position({ n: 4, hands: [[1], [1], [8], [1]], deck: [], turn: 2 });
  tie.state().p.forEach((p, q) => { p.tok = q === 2 ? 3 : q === 1 ? 4 : 0; });
  tie.startTurn();
  assert.equal(tie.state().over, false, 'two seats at the goal: play another round');
  assert.equal(tie.state().phase, 'roundover');
});

T('next round starts with the round winner', () => {
  const g = position({ hands: [[2], [3], [4]], deck: [], turn: 0, starter: 0 });
  g.state().p[2].hand = [8];
  g.startTurn();
  assert.equal(g.state().last.winners.length, 1);
  g.nextRound();
  assert.equal(g.state().turn, g.state().starter);
  assert.equal(g.state().starter, g.state().last?.winners?.[0] ?? g.state().starter);
});

T('view: a seat sees only its own hand; hidden cards and the deck never leak', () => {
  const g = fresh(3, rng);
  const v = g.view(0);
  assert.equal(v.hand.length, 1);
  assert.ok(!('p' in v) && !('deck' in v) && !('aside' in v));
  const st = clone(g.state());
  for (const q of [1, 2]) st.p[q].hand = [q === 1 ? 1 : 8];
  st.deck = st.deck.map(() => 4);
  st.aside = 3;
  const alt = LoveLetterGame(rng);
  alt.load(st);
  assert.deepEqual(alt.view(0), v);
});

T('AI isolation: hidden cards and the deck order do not change any AI choice', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    for (let trial = 0; trial < 20; trial++) {
      const base = fresh(3, () => rng());
      // play a few random turns so the position has discards, memory and protection
      for (let k = 0; k < 6 && base.state().phase === 'play'; k++) {
        if (!base.startTurn() || base.state().phase !== 'play') break;
        const q = base.state().turn;
        base.play(q, base.choose(base.view(q), 'normal'));
      }
      if (base.state().phase !== 'play') continue;
      const turn = base.state().turn;
      const v1 = base.view(turn);
      // same public facts, different hidden cards and deck order
      const st = clone(base.state());
      const pool = [];
      for (let q = 0; q < st.n; q++) if (q !== turn && !st.p[q].out) pool.push(st.p[q].hand[0]);
      pool.push(...st.deck, st.aside);
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      let k = 0;
      for (let q = 0; q < st.n; q++) if (q !== turn && !st.p[q].out) st.p[q].hand = [pool[k++]];
      st.deck = pool.slice(k, k + st.deck.length);
      st.aside = pool[pool.length - 1];
      const alt = LoveLetterGame(rng);
      alt.load(st);
      const v2 = alt.view(turn);
      assert.deepEqual(v2, v1, 'view must not depend on hidden cards');
      const r1 = () => { let s = 4242; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
      const c1 = LoveLetterGame(r1()); c1.load(clone(base.state()));
      const a1 = c1.choose(v1, level, { samples: 12 });
      const a2 = LoveLetterGame(r1()).choose(v2, level, { samples: 12 });
      assert.deepEqual(a2, a1, `${level} choice changed with hidden information`);
    }
  }
});

T('AI code reads only the view (static check on the AI block)', () => {
  const from = m[1].indexOf('// ----- AI -----');
  const block = m[1].slice(from, m[1].indexOf('return {', from));
  assert.ok(block.length > 500);
  assert.ok(!/\bS\./.test(block.replace(/sim\.state\(\)/g, '')), 'AI block must not touch engine state directly');
  assert.ok(!/\bS\b\s*\./.test(block));
});

T('AI memory: a Guard miss is public and cleared when the target acts', () => {
  const g = position({ hands: [[1, 4], [6], [3]], deck: [5, 5], turn: 0 });
  g.startTurn();
  g.play(0, { i: 0, c: 1, t: 1, g: 2 });
  assert.ok(g.state().mem[2][1].not.includes(2));
  g.state().turn = 1;
  g.startTurn();
  g.play(1, { i: 0, c: 6, t: -1, g: 0 }) ;
  assert.equal(g.state().mem[2][1], undefined, 'memory about seat 1 is void after it acted');
});

T('sampleState: a determinized state conserves the 16 cards and respects known values', () => {
  const g = fresh(4, rng);
  const v = g.view(0);
  v.mem = { 1: { v: 6, not: [] } };
  const cnt = s => { const c = [0, 0, 0, 0, 0, 0, 0, 0, 0]; s.p.forEach(p => p.hand.forEach(x => c[x]++)); s.deck.forEach(x => c[x]++); c[s.aside]++; s.faceUp.forEach(x => c[x]++); s.p.forEach(p => p.disc.forEach(x => c[x]++)); return c; };
  const sampler = LoveLetterGame(rng);
  for (let k = 0; k < 40; k++) {
    const st = sampler.sampleState(v, rng);
    assert.equal(st.p[1].hand[0], 6, 'a known card is kept');
    assert.deepEqual(cnt(st).slice(1), [5, 2, 2, 2, 2, 1, 1, 1]);
    assert.equal(st.deck.length, g.state().deck.length);
  }
});

T('AI levels: each plays only legal actions in full games (easy, normal, hard)', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    for (let trial = 0; trial < 3; trial++) {
      const g = fresh(3, rng);
      let guard = 0;
      while (g.state().phase !== 'over' && guard++ < 400) {
        if (g.state().phase === 'roundover') { g.nextRound(); continue; }
        if (!g.startTurn()) break;
        if (g.state().phase !== 'play') continue;
        const q = g.state().turn;
        const v = g.view(q);
        const a = g.choose(v, level, { samples: 4 });
        assert.ok(g.legal(v).some(x => x.i === a.i && x.c === a.c && x.t === a.t && x.g === a.g), 'illegal choice');
        g.play(q, a);
      }
      assert.equal(g.state().phase, 'over', `${level} game finishes`);
    }
  }
});

let failed = 0;
for (const [name, f] of tests) {
  try { f(); console.log('ok   ', name); }
  catch (e) { failed++; console.log('FAIL ', name, '\n      ', e.message.split('\n').slice(0, 4).join('\n       ')); }
}
console.log(failed ? `${failed} failed of ${tests.length}` : `all ${tests.length} tests passed`);
process.exit(failed ? 1 : 0);
