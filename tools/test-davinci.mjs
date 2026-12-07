// node tools/test-davinci.mjs : rules, sorting, guess resolution, empty pile, end condition and AI information isolation
// of the engine inside web/davinci.html (the same code the page runs).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('../web/davinci.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const code = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const { DavinciGame, DavinciAI, vidOf, vnumOf } = new Function(code + '; return { DavinciGame, DavinciAI, vidOf, vnumOf };')();

const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
let uidSeq = 1000;
const T = (col, num, rev = false, uid) => ({ uid: uid ?? uidSeq++, col, num, rev });   // col 0 black, 1 white; num -1 joker
const keyOf = t => t.num * 2 + t.col;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

// a position with the engine's own state, seat 0 to move
function position(hands, extra = {}) {
  const G = DavinciGame(mulberry(7));
  G.start({ n: hands.length, dash: true });
  Object.assign(G.state, { hands, pile: [], drawn: null, pend: null, turn: 0, phase: 'guess', wrong: [], winner: -1 }, extra);
  return G;
}
const numbered = h => h.filter(x => x.num >= 0);
const sorted = h => numbered(h).every((x, i, a) => i === 0 || keyOf(a[i - 1]) < keyOf(x));

t('deal: 2 players 4 each, 3 players 3 each, 4 players 3 each; the first turn draws one tile', () => {
  for (const [nP, per] of [[2, 4], [3, 3], [4, 3]]) {
    const G = DavinciGame(mulberry(nP)); G.start({ n: nP, dash: false });
    const S = G.state;
    S.hands.forEach(h => assert.equal(h.length, per));
    assert.ok(S.drawn, 'seat 0 has drawn');
    assert.equal(S.pile.length, 24 - per * nP - 1);   // the first turn has drawn one tile
  }
});
t('deal: every identity exactly once; hands sorted; dash option adds two jokers', () => {
  for (const dash of [false, true]) {
    const G = DavinciGame(mulberry(3)); G.start({ n: 4, dash }); const S = G.state;
    const all = [...S.hands.flat(), ...S.pile, ...(S.drawn ? [S.drawn] : [])];
    assert.equal(all.length, dash ? 26 : 24);
    assert.equal(new Set(all.map(x => vidOf(x.col, x.num))).size, dash ? 26 : 24);
    S.hands.forEach(h => assert.ok(sorted(h)));
    assert.equal(new Set(all.map(x => x.uid)).size, all.length);
  }
});
t('insertion: equal numbers put black left of white, drawn numbers land in sorted place', () => {
  const G = position([[T(0, 3), T(1, 7)], [T(0, 1), T(1, 2)]]);
  G.state.drawn = T(1, 3); G.state.phase = 'again';   // white 3 goes right after black 3
  G.stop();
  const H = G.state.hands[0];
  assert.deepEqual(H.map(x => [x.col, x.num]), [[0, 3], [1, 3], [1, 7]]);
  assert.ok(sorted(H));
});
t('insertion: equal number, black drawn goes left of an existing white', () => {
  const G = position([[T(1, 5)], [T(0, 1)]]);
  G.state.drawn = T(0, 5); G.state.phase = 'again';
  G.stop();
  assert.deepEqual(G.state.hands[0].map(x => [x.col, x.num]), [[0, 5], [1, 5]]);
});
t('joker: owner picks the gap, numbers ignore jokers when sorting', () => {
  const G = position([[T(0, 3), T(1, 7)], [T(0, 1)]]);
  G.state.drawn = T(0, -1); G.state.phase = 'again';
  G.stop();
  assert.equal(G.state.phase, 'slot');
  G.place(1);
  assert.deepEqual(G.state.hands[0].map(x => x.num), [3, -1, 7]);
  assert.equal(G.state.turn, 1);
  // a later numbered tile still lands in order, skipping the joker
  const G2 = position([[T(0, 3), T(0, -1), T(1, 7)], [T(0, 1)]]);
  G2.state.drawn = T(0, 5); G2.state.phase = 'again';
  G2.stop();
  assert.deepEqual(G2.state.hands[0].map(x => (x.num < 0 ? 'J' : x.num)), [3, 'J', 5, 7]);
});
t('guess: a hit reveals the target and allows another guess or a stop', () => {
  const target = T(0, 4, false);
  const G = position([[T(1, 1)], [target, T(1, 9)]]);
  G.state.drawn = T(1, 2);
  const r = G.guess(target.uid, 0, 4);
  assert.equal(r.hit, true);
  assert.equal(G.state.phase, 'again');
  assert.equal(target.rev, true);
  G.stop();
  assert.equal(G.state.turn, 1);
  assert.deepEqual(G.state.hands[0].map(x => [x.col, x.num, x.rev]), [[1, 1, false], [1, 2, false]]);
});
t('guess: a miss shows the drawn tile face up, inserts it, and ends the turn', () => {
  const target = T(1, 9, false);
  const G = position([[T(0, 0)], [target, T(0, 2)]]);
  G.state.drawn = T(1, 2);
  const r = G.guess(target.uid, 0, 9);
  assert.equal(r.hit, false);
  assert.equal(G.state.turn, 1);
  const own = G.state.hands[0].find(x => x.num === 2 && x.col === 1);
  assert.ok(own && own.rev === true);
  assert.equal(target.rev, false);
  assert.deepEqual(G.state.wrong.map(w => [w.col, w.num]), [[0, 9]]);
});
t('guess: cannot target own tile or a revealed tile; a joker guess needs the option', () => {
  const G = position([[T(0, 0, false, 11)], [T(1, 5, true, 12), T(0, 2, false, 13)]]);
  G.state.drawn = T(0, 1);
  assert.throws(() => G.guess(11, 0, 0));    // own tile
  assert.throws(() => G.guess(12, 1, 5));    // revealed tile
  G.guess(13, 0, -1);                         // joker option is on in this position: allowed, and a miss
  const off = DavinciGame(mulberry(2)); off.start({ n: 2, dash: false });
  Object.assign(off.state, { phase: 'guess', turn: 0, drawn: T(0, 1) });
  assert.throws(() => off.guess(off.state.hands[1][0].uid, 0, -1));
});
t('empty pile: no draw, the guess still happens; a miss forces one own hidden tile open', () => {
  const G = DavinciGame(mulberry(9)); G.start({ n: 2, dash: false });
  Object.assign(G.state, { pile: [], drawn: null, turn: 0, phase: 'guess' });
  const target = G.state.hands[1].find(x => !x.rev);
  const wrongNum = (target.num + 1) % 12, wrongCol = target.col;
  const r = G.guess(target.uid, wrongCol, wrongNum);
  assert.equal(r.hit, false); assert.equal(r.forced, true);
  assert.equal(G.state.phase, 'forced');
  const mine = G.state.hands[0].find(x => !x.rev);
  G.reveal(mine.uid);
  assert.equal(mine.rev, true); assert.equal(G.state.turn, 1);
});
t('empty pile: a hit then stop just ends the turn', () => {
  const G = DavinciGame(mulberry(10)); G.start({ n: 2, dash: false });
  Object.assign(G.state, { pile: [], drawn: null, turn: 0, phase: 'guess' });
  const target = G.state.hands[1].find(x => !x.rev);
  const r = G.guess(target.uid, target.col, target.num);
  assert.equal(r.hit, true); assert.equal(G.state.phase, 'again');
  const before = G.state.hands[0].length;
  G.stop();
  assert.equal(G.state.hands[0].length, before); assert.equal(G.state.turn, 1);
});
t('end: the last player with a hidden tile wins; a player with all tiles open is skipped', () => {
  const G = position([[T(0, 0)], [T(1, 4, false, 77)]]);
  G.state.drawn = T(1, 6);
  G.guess(77, 1, 4);
  assert.equal(G.state.phase, 'over'); assert.equal(G.state.winner, 0);

  const H = position([[T(0, 0)], [T(1, 1, true)], [T(0, 5, false, 88), T(0, 6)]]);
  H.state.drawn = T(1, 3);
  H.guess(88, 0, 5);
  H.stop();
  assert.equal(H.state.turn, 2, 'seat 1 is out and gets no turn');
});
t('deal: with the joker option off there are no joker tiles at all', () => {
  const G = DavinciGame(mulberry(4)); G.start({ n: 2, dash: false });
  const all = [...G.state.hands.flat(), ...G.state.pile, G.state.drawn];
  assert.equal(all.some(x => x.num < 0), false);
});

// ---------- AI ----------
t('AI only reads its view: hidden identities never appear in view(), and swapping them changes nothing', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const G = DavinciGame(mulberry(seed * 31)); G.start({ n: 3 + (seed % 2), dash: seed % 3 === 0 });
    const rnd = mulberry(seed * 97);
    for (let turn = 0; turn < 40 && G.state.phase !== 'over'; turn++) {
      const S = G.state, p = S.turn;
      const V = G.view(p);
      // (a) opponents' hidden tiles carry no face
      V.hands.forEach((h, q) => h.forEach(x => { if (q !== p && x.hidden) assert.deepEqual(Object.keys(x).sort(), ['hidden', 'uid']); }));
      // (b) a twin world: swap the faces of two hidden tiles that are not ours. The view and the AI decision must be identical.
      const hid = S.hands.flatMap((h, q) => (q === p ? [] : h.filter(x => !x.rev))).concat(S.pile);
      if (hid.length >= 2) {
        const a = hid[Math.floor(rnd() * hid.length)], b = hid[Math.floor(rnd() * hid.length)];
        if (a !== b) {
          const before = JSON.stringify(G.view(p));
          const dA = { col: a.col, num: a.num }, dB = { col: b.col, num: b.num };
          const acting = S.phase === 'guess' || S.phase === 'again';
          const decideBefore = acting ? DavinciAI.turn(G.view(p), 'hard', mulberry(turn + 1)) : null;
          [a.col, a.num, b.col, b.num] = [dB.col, dB.num, dA.col, dA.num];
          const after = JSON.stringify(G.view(p));
          assert.equal(after, before, 'view must not depend on hidden faces');
          if (decideBefore) assert.deepEqual(DavinciAI.turn(G.view(p), 'hard', mulberry(turn + 1)), decideBefore);
          [a.col, a.num, b.col, b.num] = [dA.col, dA.num, dB.col, dB.num];   // swap back
        }
      }
      // advance the game with AI on every seat
      if (S.phase === 'slot') G.place(DavinciAI.place(G.view(p), rnd));
      else if (S.phase === 'forced') G.reveal(DavinciAI.reveal(G.view(p), 'normal', rnd));
      else {
        const act = DavinciAI.turn(G.view(p), ['easy', 'normal', 'hard'][turn % 3], rnd);
        if (act.stop) G.stop(); else G.guess(act.uid, act.col, act.num);
      }
    }
  }
});

t('AI posterior matches exact enumeration on a small position (with a sort constraint and a wrong guess)', () => {
  // seat 1 holds [X hidden, Y hidden, W8 revealed]; seat 0 holds B2 and W10. Pile irrelevant for the AI.
  const G = DavinciGame(mulberry(5)); G.start({ n: 2, dash: false });
  const X = T(0, 0, false, 201), Y = T(0, 0, false, 202);
  const W8 = T(1, 8, true, 203), B2 = T(0, 2, false, 204), W10 = T(1, 10, false, 205);
  Object.assign(G.state, { hands: [[B2, W10], [X, Y, W8]], pile: [], drawn: null, turn: 0, phase: 'guess', wrong: [] });
  G.state.wrong.push({ uid: 201, col: 0, num: 1 });   // X is not black 1
  const V = G.view(0);
  // exact: X and Y are distinct identities from the unknown set, both sorted before W8, X before Y, X != black 1
  const known = new Set([vidOf(0, 2), vidOf(1, 10), vidOf(1, 8)]);
  const U = []; for (let c = 0; c < 2; c++) for (let v = 0; v < 12; v++) if (!known.has(vidOf(c, v))) U.push(vidOf(c, v));
  const key = v => vnumOf(v) * 2 + (v >= 13 ? 1 : 0);
  const exact = new Map();
  let total = 0;
  for (const x of U) for (const y of U) {
    if (x === y || key(x) >= key(y) || key(y) >= key(vidOf(1, 8))) continue;
    if (x === vidOf(0, 1)) continue;
    total++;
    exact.set(x, (exact.get(x) || 0) + 1);
  }
  const post = DavinciAI.posterior(V, 40000, mulberry(11));
  assert.ok(post);
  let worst = 0;
  for (const v of U) {
    const pe = (exact.get(v) || 0) / total;
    const pi = post.P.get(201)[v];
    worst = Math.max(worst, Math.abs(pe - pi));
  }
  assert.ok(worst < 0.02, 'max error ' + worst.toFixed(4));
});

t('AI: a candidate never names its own or revealed tile, and sorted neighbours bound the number', () => {
  // seat 1 holds [P hidden, B1 revealed]: P must sort below B1 (key 2). Own W0 and the drawn W6 are known.
  // The only identity below key 2 that is unknown is B0, so P = B0 for sure.
  const G = DavinciGame(mulberry(6)); G.start({ n: 2, dash: false });
  const P = T(0, 0, false, 301), B1 = T(0, 1, true, 302), Own = T(1, 0, false, 303);
  Object.assign(G.state, { hands: [[Own], [P, B1]], pile: [T(0, 3), T(1, 2)], drawn: T(1, 6, false, 304), turn: 0, phase: 'guess', wrong: [] });
  const post = DavinciAI.posterior(G.view(0), 4000, mulberry(12));
  const p = post.P.get(301);
  assert.ok(p[vidOf(0, 0)] > 0.999, 'B0 is forced');
  assert.equal(p[vidOf(1, 6)], 0); assert.equal(p[vidOf(1, 0)], 0);
  assert.equal(p[vidOf(0, 1)], 0);    // B1 is already revealed elsewhere
});

t('AI levels: candidates are legal and a turn always makes a legal guess or stops after a hit', () => {
  for (const lvl of ['easy', 'normal', 'hard']) {
    const G = DavinciGame(mulberry(21)); G.start({ n: 3, dash: true });
    const rnd = mulberry(22);
    for (let i = 0; i < 25 && G.state.phase !== 'over'; i++) {
      const p = G.state.turn, V = G.view(p);
      if (G.state.phase === 'slot') { G.place(DavinciAI.place(V, rnd)); continue; }
      if (G.state.phase === 'forced') { G.reveal(DavinciAI.reveal(V, lvl, rnd)); continue; }
      const a = DavinciAI.turn(V, lvl, rnd);
      if (a.stop) { assert.equal(G.state.phase, 'again'); G.stop(); continue; }
      const target = V.hands.flat().find(x => x.uid === a.uid);
      assert.ok(target && target.hidden, 'guess aims at a hidden tile');
      assert.ok(V.hands[p].every(x => x.uid !== a.uid), 'not an own tile');
      G.guess(a.uid, a.col, a.num);
    }
  }
});

console.log(`${n} davinci tests passed`);
