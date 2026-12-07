// Sword Cards online check (adapter.sides): node tools/test-swordcards-online.mjs
// The move list is [ { seed }, code, code, ... ]; E.sides(list) replays it on a scratch state and returns the side per entry, or null.
import assert from 'node:assert/strict';
import { loadEngine } from './swordcards-load.mjs';

const E = loadEngine();
const { SQ, N, enc, dec, deal, targets, options, apply, sides } = E;
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + e.message.split('\n')[0]); } };

// deterministic PRNG for the test games (not the engine's)
function rng(a) { return () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

// play a random legal game from a seed: returns the list in the online format and the side of each entry
function game(seed, pick = rng(seed * 7919 + 1), maxPly = 400) {
  let st = deal(seed), codes = [], who = [];
  while (!st.w && codes.length < maxPly) {
    const ms = options(st), code = ms[Math.floor(pick() * ms.length)];
    codes.push(code); who.push(st.t); st = apply(st, code);
  }
  return { list: [{ seed }, ...codes], who, st };
}
const replay = (seed, codes) => { let st = deal(seed); for (const c of codes) st = apply(st, c); return st; };

// all move codes of the side to move in a state that are not legal (real board squares only)
function illegalCodes(st) {
  const ok = new Set(options(st)), out = [];
  for (let slot = 0; slot < 2; slot++) for (let f = 0; f < SQ; f++) for (let to = 0; to < SQ; to++) {
    const c = enc(slot, f, to);
    if (!ok.has(c)) out.push(c);
  }
  return out;
}

t('deal is seeded: same seed, same deal; another seed, another deal', () => {
  assert.deepEqual(deal(42), deal(42));
  assert.notDeepEqual(deal(42).h, deal(43).h);
});
t('the empty list is an empty history; no seed entry is rejected', () => {
  assert.deepEqual(sides([]), []);
  assert.equal(sides(null), null);
  assert.equal(sides([1, 2]), null, 'first entry must be the seed');
});
t('legal game is accepted: one side per entry, seed entry 0, sides alternate with the side to move', () => {
  for (const seed of [1, 2, 3, 42, 777, 123456]) {
    const g = game(seed);
    const out = sides(g.list);
    assert.ok(Array.isArray(out), 'seed ' + seed + ' rejected');
    assert.equal(out.length, g.list.length);
    assert.equal(out[0], 0);
    assert.deepEqual(out.slice(1), g.who, 'seed ' + seed);
  }
});
t('a finished game and a game cut short both pass', () => {
  let ok = 0;
  for (let seed = 1; seed <= 40; seed++) { const g = game(seed); if (g.st.w) ok++; assert.ok(sides(g.list)); }
  assert.ok(ok > 0, 'no game reached an end in 40 seeds');
});
t('the result is a function of the list: same list, same sides, also after a JSON round trip', () => {
  const g = game(9);
  const a = sides(g.list), b = sides(g.list), c = sides(JSON.parse(JSON.stringify(g.list)));
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  assert.equal(JSON.stringify(g.list), JSON.stringify(JSON.parse(JSON.stringify(g.list))));
});
t('illegal move is rejected: a square with no own piece to move from', () => {
  const g = game(5, rng(5), 3), st = replay(5, g.list.slice(1));
  const bad = illegalCodes(st).find(c => { const [, f] = dec(c); return st.b[f] * st.t <= 0; });
  assert.ok(bad !== undefined);
  assert.equal(sides([...g.list, bad]), null);
});
t('illegal move is rejected: target not reached by the card (wrong offset)', () => {
  const g = game(6, rng(6), 3), st = replay(6, g.list.slice(1));
  const bad = illegalCodes(st).find(c => { const [, f, to] = dec(c); return st.b[f] * st.t > 0 && st.b[to] * st.t <= 0 && !targets(f, st.t, st.h[st.t === 1 ? 0 : 1][dec(c)[0]]).includes(to); });
  assert.ok(bad !== undefined);
  assert.equal(sides([...g.list, bad]), null);
});
t('illegal move is rejected: a card slot the side does not hold (only two slots exist)', () => {
  const g = game(8, rng(8), 3), st = replay(8, g.list.slice(1));
  const [, f, to] = dec(options(st)[0]);
  assert.equal(sides([...g.list, enc(2, f, to)]), null);
  assert.equal(sides([...g.list, enc(3, f, to)]), null);
});
t('card rotation: side -1 must use the turned card, not the printed offsets', () => {
  // find a position where red (-1) is to move and an unturned target of its card is a legal-looking square
  let found = 0;
  for (let seed = 1; seed <= 300 && found < 20; seed++) {
    const pick = rng(seed), codes = [];
    let st = deal(seed);
    while (!st.w && codes.length < 200) {
      if (st.t === -1) {
        for (let slot = 0; slot < 2; slot++) for (let f = 0; f < SQ; f++) {
          if (st.b[f] >= 0) continue;                                  // red piece only
          const card = st.h[1][slot];
          for (const to of targets(f, 1, card)) {                      // printed (blue) orientation
            if (targets(f, -1, card).includes(to) || st.b[to] < 0) continue;
            const c = enc(slot, f, to);
            if (options(st).includes(c)) continue;
            found++;
            assert.equal(sides([{ seed }, ...codes, c]), null, 'seed ' + seed + ' square ' + f + ' -> ' + to);
          }
        }
      }
      const ms = options(st), code = ms[Math.floor(pick() * ms.length)];
      codes.push(code); st = apply(st, code);
    }
  }
  assert.ok(found > 0, 'no rotation case found');
});
t('illegal moves are rejected in the middle of a list (later entries are not checked alone)', () => {
  const g = game(11, rng(11), 20), st = replay(11, g.list.slice(1, 10));
  const bad = illegalCodes(st).find(c => !options(st).includes(c));
  const list = [...g.list.slice(0, 10), bad, ...g.list.slice(10)];
  assert.equal(sides(list), null);
});
t('no move after the game is over', () => {
  const g = (() => { for (let s = 1; s <= 200; s++) { const x = game(s); if (x.st.w) return x; } throw new Error('no finished game'); })();
  assert.ok(sides(g.list));
  assert.equal(sides([...g.list, options(g.st)[0] ?? 0]), null);
});
t('malformed seed entries are rejected', () => {
  assert.equal(sides([{ seed: 1.5 }]), null);
  assert.equal(sides([{ seed: -1 }]), null);
  assert.equal(sides([{ seed: 1000000 }]), null);
  assert.equal(sides([{ seed: '5' }]), null);
  assert.equal(sides([{ seed: 5, extra: 1 }]), null);
  assert.equal(sides([{ seed: 5 }, 1.5]), null);
  assert.equal(sides([{ seed: 5 }, '3']), null);
  assert.deepEqual(sides([{ seed: 0 }]), [0]);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
