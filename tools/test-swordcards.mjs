// Sword Cards rules and AI checks (node, no deps): node tools/test-swordcards.mjs
import assert from 'node:assert/strict';
import { loadEngine } from './swordcards-load.mjs';

const E = loadEngine();
const { CARDS, SQ, WIN, enc, dec, deal, targets, gen, options, apply, evalFor, count, search } = E;
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + e.message.split('\n')[0]); } };

// state builder: cells = { square: value } with value = side * (1 student | 2 master)
function mk({ cells = {}, h = [[0, 1], [2, 3]], s = 4, t = 1 } = {}) {
  const b = new Int8Array(SQ);
  for (const k in cells) b[+k] = cells[k];
  return { b, h, s, t, w: 0 };
}
const cardIdx = name => CARDS.findIndex(c => c.n === name);

t('16 cards, unique names, 8 blue and 8 red stamps', () => {
  assert.equal(CARDS.length, 16);
  assert.equal(new Set(CARDS.map(c => c.n)).size, 16);
  assert.equal(CARDS.filter(c => c.s === 'b').length, 8);
});
t('card offsets are within the 5x5 grid, non-zero and distinct', () => {
  for (const c of CARDS) {
    assert.ok(c.m.length >= 2, c.n + ' has fewer than 2 moves');
    const seen = new Set();
    for (const [dx, dy] of c.m) {
      assert.ok(Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && (dx || dy), c.n + ' offset ' + dx + ',' + dy);
      assert.ok(!seen.has(dx + ',' + dy), c.n + ' duplicate offset');
      seen.add(dx + ',' + dy);
    }
  }
});
t('tiers: 5 / 6 / 5 cards', () => {
  assert.deepEqual([1, 2, 3].map(k => CARDS.filter(c => c.tier === k).length), [5, 6, 5]);
});
t('mirroring: side -1 moves are the 180-degree turn of side 1 moves', () => {
  for (let card = 0; card < 16; card++) {
    for (const f of [0, 7, 12, 18, 22, 24]) {
      const up = targets(f, 1, card).map(x => 24 - x).sort((a, b) => a - b);
      const down = targets(24 - f, -1, card).sort((a, b) => a - b);
      assert.deepEqual(down, up, 'card ' + CARDS[card].n + ' from ' + f);
    }
  }
});
t('forward is up for side 1 (Sparrow from the back centre reaches the square in front)', () => {
  assert.ok(targets(22, 1, cardIdx('참새')).includes(17));
  assert.ok(targets(2, -1, cardIdx('참새')).includes(7));
});
t('encoding round-trips, pass code has from = -1', () => {
  for (const slot of [0, 1]) for (const f of [-1, 0, 12, 24]) for (const to of [-1, 0, 24]) {
    assert.deepEqual(dec(enc(slot, f, to)), [slot, f, to]);
  }
});
t('deal: seeded, 2+2 cards and one spare, distinct; masters on the centre of each back row', () => {
  const a = deal(42), b = deal(42), c = deal(43);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.h, c.h);
  assert.equal(new Set([...a.h[0], ...a.h[1], a.s]).size, 5);
  assert.equal(a.t, CARDS[a.s].s === 'b' ? 1 : -1, 'first mover follows the spare stamp');
  assert.equal(count(a.b, 1), 5); assert.equal(count(a.b, -1), 5);
  assert.equal(a.b[22], 2); assert.equal(a.b[2], -2);
  assert.equal(a.w, 0);
});
t('pieces jump: a card move passes over an occupied square', () => {
  const st = mk({ cells: { 22: 2, 17: 1 }, h: [[cardIdx('매'), 0], [1, 2]], t: 1 });   // Falcon [0,2]
  assert.ok(gen(st, 1).includes(enc(0, 22, 12)));
});
t('no landing on an own piece; capture of an enemy piece is allowed', () => {
  const st = mk({ cells: { 22: 2, 17: 1, 12: -1 }, h: [[cardIdx('매'), cardIdx('참새')], [5, 6]], t: 1 });
  const g = gen(st, 1);
  assert.ok(!g.includes(enc(0, 22, 17)) && !g.includes(enc(1, 22, 17)), 'own square offered');
  assert.ok(g.includes(enc(0, 22, 12)), 'enemy square not offered');
});
t('apply: captured student removed, mover lands, cards swap (used -> side, spare -> mover)', () => {
  const st = mk({ cells: { 22: 2, 17: 1, 12: -1 }, h: [[cardIdx('매'), cardIdx('참새')], [5, 6]], s: 9, t: 1 });
  const n = apply(st, enc(0, 22, 12));
  assert.equal(n.b[12], 2); assert.equal(n.b[22], 0);
  assert.equal(n.h[0][0], 9, 'mover takes the old spare');
  assert.equal(n.s, cardIdx('매'), 'used card goes to the side');
  assert.equal(n.t, -1);
  assert.equal(n.w, 0, 'capturing a student does not end the game');
});
t('capturing the enemy master wins for the mover', () => {
  const st = mk({ cells: { 17: 1, 12: -2, 22: 2 }, h: [[cardIdx('참새'), 0], [5, 6]], t: 1 });   // Sparrow [0,1]: 17 -> 12
  const m = enc(0, 17, 12);
  assert.ok(gen(st, 1).includes(m));
  assert.equal(apply(st, m).w, 1);
});
t('master onto the enemy temple wins; a student onto it does not', () => {
  const fwd = cardIdx('참새');                       // [0,1],[-1,0],[1,0]
  const st = mk({ cells: { 7: 2, 22: 1 }, h: [[fwd, 0], [5, 6]], t: 1 });
  assert.ok(gen(st, 1).includes(enc(0, 7, 2)), 'master step onto the temple is legal');
  assert.equal(apply(st, enc(0, 7, 2)).w, 1, 'master on the enemy temple wins');
  const st2 = mk({ cells: { 7: 1, 22: 2 }, h: [[fwd, 0], [5, 6]], t: 1 });
  assert.equal(apply(st2, enc(0, 7, 2)).w, 0, 'student on the temple does not win');
});
t('no legal move: options are the two exchanges; passing swaps the card and keeps the board', () => {
  // side 1 has no piece that can move (here: no piece at all), only the enemy master is on the board
  const st = mk({ cells: { 0: -2, 1: -1 }, h: [[cardIdx('독수리'), cardIdx('원앙')], [5, 6]], s: 7, t: 1 });
  assert.equal(gen(st, 1).length, 0, 'precondition: no real move');
  const opts = options(st);
  assert.deepEqual(opts, [enc(0, -1, -1), enc(1, -1, -1)]);
  const n = apply(st, opts[1]);
  assert.deepEqual(Array.from(n.b), Array.from(st.b), 'board unchanged');
  assert.equal(n.h[0][1], 7); assert.equal(n.s, cardIdx('원앙')); assert.equal(n.t, -1);
});
t('AI picks a legal move (or exchange) in every seeded position, all levels', () => {
  for (let seedNo = 1; seedNo <= 40; seedNo++) {
    let st = deal(seedNo);
    for (let ply = 0; ply < 120 && !st.w; ply++) {
      const opts = options(st);
      const lvl = ply % 3 === 0 ? { noise: 120 } : ply % 3 === 1 ? { depth: 3 } : { time: 20, maxDepth: 8 };
      const r = search(st, lvl);
      assert.ok(opts.includes(r.move), 'illegal AI move at seed ' + seedNo + ' ply ' + ply);
      st = apply(st, r.move);
    }
  }
});
t('search after the game is over returns no move', () => {
  assert.equal(search({ ...deal(3), w: 1 }, { depth: 2 }).move, null);
});
t('AI takes an immediate win when it has one', () => {
  const st = mk({ cells: { 7: 2, 22: 1, 12: -1 }, h: [[cardIdx('참새'), 0], [5, 6]], t: 1 });
  const r = search(st, { depth: 2 });
  assert.equal(apply(st, r.move).w, 1, 'win found: ' + r.move);
});
t('evaluation is antisymmetric in the side', () => {
  const st = deal(9);
  assert.equal(evalFor(st, 1) + evalFor(st, -1), 0);
});
t('a hard-level game between two AIs finishes or hits the ply cap without an illegal move', () => {
  let st = deal(11), plies = 0;
  while (!st.w && plies < 300) {
    const r = search(st, { depth: 3 });
    assert.ok(options(st).includes(r.move));
    st = apply(st, r.move); plies++;
  }
  assert.ok(WIN > 0);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
