// Tests for web/stats.js. Run: node tools/test-stats.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const modPath = path.join(here, '..', 'web', 'stats.js');

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// fresh module instance per test, with the given globalThis.localStorage (or none)
function load(ls) {
  delete require.cache[require.resolve(modPath)];
  if (ls === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = ls;
  return require(modPath);
}

test('record and get per level', () => {
  const S = load(new MemStorage());
  assert.equal(S.record('reversi', 'easy', 'win'), true);
  S.record('reversi', 'easy', 'win');
  S.record('reversi', 'easy', 'loss');
  S.record('reversi', 'hard', 'draw');
  assert.deepEqual(S.get('reversi', 'easy'), { w: 2, l: 1, d: 0, rate: 2 / 3 });
  assert.deepEqual(S.get('reversi', 'hard'), { w: 0, l: 0, d: 1, rate: 0 });
  assert.deepEqual(S.get('reversi', 'normal'), { w: 0, l: 0, d: 0, rate: null });
  assert.deepEqual(S.get('gomoku', 'easy'), { w: 0, l: 0, d: 0, rate: null });
});

test('get without level totals across levels, draws count as games', () => {
  const S = load(new MemStorage());
  for (let i = 0; i < 12; i++) S.record('hex', 'normal', 'win');
  for (let i = 0; i < 3; i++) S.record('hex', 'hard', 'loss');
  S.record('hex', 'easy', 'draw');
  const t = S.get('hex');
  assert.equal(t.w, 12); assert.equal(t.l, 3); assert.equal(t.d, 1);
  assert.equal(t.rate, 12 / 16);
});

test('rejects bad input', () => {
  const S = load(new MemStorage());
  assert.equal(S.record('reversi', 'easy', 'tie'), false);
  assert.equal(S.record('', 'easy', 'win'), false);
  assert.equal(S.record('reversi', '', 'win'), false);
  assert.equal(S.record('reversi', undefined, 'win'), false);
  assert.deepEqual(S.get('reversi'), { w: 0, l: 0, d: 0, rate: null });
});

test('reset one level, then whole game', () => {
  const S = load(new MemStorage());
  S.record('shards', 'easy', 'win');
  S.record('shards', 'hard', 'loss');
  S.reset('shards', 'easy');
  assert.equal(S.get('shards', 'easy').w, 0);
  assert.equal(S.get('shards', 'hard').l, 1);
  S.reset('shards');
  assert.deepEqual(S.get('shards'), { w: 0, l: 0, d: 0, rate: null });
  S.reset('never-played');   // no throw
});

test('persists under qqq-stats as versioned JSON', () => {
  const ls = new MemStorage();
  const S = load(ls);
  S.record('blocks', 'normal', 'win');
  const raw = JSON.parse(ls.getItem('qqq-stats'));
  assert.equal(raw.v, 1);
  assert.deepEqual(raw.games.blocks.normal, { w: 1, l: 0, d: 0 });
  // a new module instance reads the same data back
  const S2 = load(ls);
  assert.equal(S2.get('blocks', 'normal').w, 1);
});

test('unknown version or corrupt JSON starts clean', () => {
  const ls = new MemStorage();
  ls.setItem('qqq-stats', JSON.stringify({ v: 99, games: { x: { easy: { w: 5, l: 0, d: 0 } } } }));
  const S = load(ls);
  assert.equal(S.get('x').w, 0);
  ls.setItem('qqq-stats', '{not json');
  assert.equal(S.get('x').w, 0);
  assert.equal(S.record('x', 'easy', 'win'), true);
  assert.equal(S.get('x', 'easy').w, 1);
});

test('localStorage-free fallback keeps counts in memory', () => {
  const S = load(undefined);
  assert.equal(S.record('reversi', 'easy', 'win'), true);
  S.record('reversi', 'easy', 'loss');
  assert.deepEqual(S.get('reversi', 'easy'), { w: 1, l: 1, d: 0, rate: 0.5 });
  S.reset('reversi', 'easy');
  assert.equal(S.get('reversi', 'easy').w, 0);
});

test('storage that throws on access falls back to memory', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const S = load(broken);
  S.record('hex', 'hard', 'win');
  assert.equal(S.get('hex', 'hard').w, 1);
});

test('summary and levelLine text (ko and en)', () => {
  const S = load(new MemStorage());
  for (let i = 0; i < 12; i++) S.record('amazons', 'easy', 'win');
  for (let i = 0; i < 3; i++) S.record('amazons', 'easy', 'loss');
  const s = S.get('amazons', 'easy');
  assert.equal(S.summary(s, 'ko'), '12승 3패 · 80%');
  assert.equal(S.summary(s, 'en'), '12W 3L · 80%');
  assert.equal(S.levelLine('amazons', 'easy', 'ko'), '이 난이도 승률 80% (12승 3패)');
  assert.equal(S.levelLine('amazons', 'easy', 'en'), 'Win rate at this level 80% (12W 3L)');
  assert.equal(S.levelLine('amazons', 'hard', 'ko'), '이 난이도 기록 없음');
  assert.equal(S.summary(S.get('amazons', 'hard'), 'ko'), '기록 없음');
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
delete globalThis.localStorage;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
