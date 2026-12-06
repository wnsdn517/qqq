// node tools/commit-reveal.test.mjs : commit-reveal helper (web/online.js, between the FAIR markers) and its use with the onecard deal
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const online = readFileSync(path.join(root, 'online.js'), 'utf8');
const FAIR = new Function(online.split('/* BEGIN FAIR */')[1].split('/* END FAIR */')[0] + '; return FAIR;')();
const onecard = readFileSync(path.join(root, 'onecard.html'), 'utf8');
const OneCardGame = new Function(onecard.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0] + '; return OneCardGame;')();

const tests = [];
const T = (n, f) => tests.push([n, f]);
const sha = hex => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

T('fairSeed gives 32-byte seed and 16-byte salt, fresh each call', () => {
  const a = FAIR.seed(), b = FAIR.seed();
  assert.match(a.seed, /^[0-9a-f]{64}$/); assert.match(a.salt, /^[0-9a-f]{32}$/);
  assert.notEqual(a.seed, b.seed); assert.notEqual(a.salt, b.salt);
});

T('commit is sha256(seed || salt) over the raw bytes', async () => {
  const { seed, salt } = FAIR.seed();
  assert.equal(await FAIR.commit(seed, salt), sha(seed + salt));
});

T('verify accepts the true reveal and rejects any change', async () => {
  const { seed, salt } = FAIR.seed();
  const c = await FAIR.commit(seed, salt);
  assert.equal(await FAIR.verify(c, seed, salt), true);
  const other = FAIR.seed();
  assert.equal(await FAIR.verify(c, other.seed, salt), false, 'other seed');
  assert.equal(await FAIR.verify(c, seed, other.salt), false, 'other salt');
  assert.equal(await FAIR.verify(c.replace(/.$/, c.endsWith('0') ? '1' : '0'), seed, salt), false, 'altered commit');
  assert.equal(await FAIR.verify(c, seed.toUpperCase(), salt), false, 'non-canonical hex');
  assert.equal(await FAIR.verify(c, seed.slice(2), salt), false, 'short seed');
  assert.equal(await FAIR.verify('zz', seed, salt), false, 'malformed commit');
});

T('commit rejects malformed seed or salt', async () => {
  await assert.rejects(FAIR.commit('abc', 'ff'.repeat(16)));
  await assert.rejects(FAIR.commit('00'.repeat(32), 'nothex'));
});

T('fairRng is deterministic per seed, in [0,1), and roughly uniform', () => {
  const { seed } = FAIR.seed();
  const r1 = FAIR.rng(seed), r2 = FAIR.rng(seed);
  let sum = 0;
  for (let i = 0; i < 100000; i++) {
    const x = r1();
    assert.ok(x >= 0 && x < 1, 'range');
    assert.equal(x, r2(), 'same seed, same sequence');
    sum += x;
  }
  assert.ok(Math.abs(sum / 100000 - 0.5) < 0.01, 'mean near 0.5');
  const other = FAIR.rng(FAIR.seed().seed);
  assert.notEqual(other(), FAIR.rng(seed)(), 'different seed');
});

T('fairRng differs when a single seed bit changes', () => {
  const seed = '00'.repeat(32);
  const flipped = '01' + '00'.repeat(31);
  const a = FAIR.rng(seed), b = FAIR.rng(flipped);
  let same = 0;
  for (let i = 0; i < 200; i++) if (a() === b()) same++;
  assert.equal(same, 0);
});

T('onecard deal from a committed seed: guest replays the same hands and deck', async () => {
  // host
  const { seed, salt } = FAIR.seed();
  const commit = await FAIR.commit(seed, salt);
  const host = OneCardGame(FAIR.rng(seed));
  host.start(3, { limit: 20 }, 'normal');
  const hostHands = JSON.stringify(host.state.hands), hostDeck = host.state.deck.slice();
  // all 54 cards accounted for at deal: 3 hands of 6, top card, deck
  const cards = [...host.state.hands.flat(), host.state.top, ...host.state.deck].sort((a, b) => a - b);
  assert.deepEqual(cards, [...Array(54).keys()]);
  // guest sees only commit until reveal, then checks and replays
  assert.equal(await FAIR.verify(commit, seed, salt), true);
  const guest = OneCardGame(FAIR.rng(seed));
  guest.start(3, { limit: 20 }, 'normal');
  assert.equal(JSON.stringify(guest.state.hands), hostHands);
  assert.deepEqual(guest.state.deck, hostDeck);
  // a different seed deals a different game
  const alt = OneCardGame(FAIR.rng(FAIR.seed().seed));
  alt.start(3, { limit: 20 }, 'normal');
  assert.notEqual(JSON.stringify(alt.state.hands), hostHands);
});

let fail = 0;
for (const [name, f] of tests) {
  try { await f(); console.log('ok  ', name); }
  catch (e) { fail++; console.log('FAIL', name, '\n    ', e.message.split('\n')[0]); }
}
console.log(`${tests.length - fail}/${tests.length} passed`);
process.exit(fail ? 1 : 0);
