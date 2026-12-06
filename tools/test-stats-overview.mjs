// Tests for Stats.overview in web/stats.js. Run: node tools/test-stats-overview.mjs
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

// fresh module instance reading the given storage (undefined = no localStorage)
function load(ls) {
  delete require.cache[require.resolve(modPath)];
  if (ls === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = ls;
  return require(modPath);
}

// sample localStorage contents, as the game pages would have written them (win/loss from the human's side)
const SAMPLE = {
  v: 1,
  games: {
    amazons: {
      easy:   { w: 6, l: 2, d: 0 },
      normal: { w: 3, l: 3, d: 0 },
      hard:   { w: 0, l: 4, d: 0 },
    },
    hex:      { normal: { w: 9, l: 1, d: 0 } },
    connect6: { easy: { w: 1, l: 1, d: 2 }, hard: { w: 0, l: 2, d: 0 } },
    shards:   { hard: { w: 0, l: 0, d: 3 } },
    reversi:  { easy: { w: 0, l: 0, d: 0 } },   // zeroed level: no games, no row
  },
};
const CATALOG = ['amazons', 'hex', 'connect6', 'shards', 'reversi', 'gomoku'];

const withData = data => {
  const ls = new MemStorage();
  ls.setItem('qqq-stats', JSON.stringify(data));
  return load(ls);
};

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('per-level and overall totals from sample data', () => {
  const { rows } = withData(SAMPLE).overview(CATALOG);
  const am = rows.find(r => r.game === 'amazons');
  assert.deepEqual(am.levels.easy, { w: 6, l: 2, d: 0, rate: 0.75 });
  assert.deepEqual(am.levels.normal, { w: 3, l: 3, d: 0, rate: 0.5 });
  assert.deepEqual(am.levels.hard, { w: 0, l: 4, d: 0, rate: 0 });
  assert.deepEqual(am.total, { w: 9, l: 9, d: 0, rate: 0.5 });
  assert.equal(am.games, 18);
  assert.equal(am.aiRate, 0.5);

  const c6 = rows.find(r => r.game === 'connect6');
  assert.deepEqual(c6.levels.easy, { w: 1, l: 1, d: 2, rate: 0.25 });
  assert.deepEqual(c6.levels.normal, { w: 0, l: 0, d: 0, rate: null });
  assert.deepEqual(c6.total, { w: 1, l: 3, d: 2, rate: 1 / 6 });
  assert.equal(c6.games, 6);
  assert.equal(c6.aiRate, 0.5);
});

test('rows sorted by AI win rate desc, then games desc', () => {
  const { rows } = withData(SAMPLE).overview(CATALOG);
  // amazons 0.5 (18 games) and connect6 0.5 (6 games) first, then hex 0.1, then shards 0
  assert.deepEqual(rows.map(r => r.game), ['amazons', 'connect6', 'hex', 'shards']);
});

test('missing lists catalog ids with no games; zeroed levels create no row', () => {
  const { rows, missing } = withData(SAMPLE).overview(CATALOG);
  assert.equal(rows.some(r => r.game === 'reversi'), false);
  assert.deepEqual(missing, ['reversi', 'gomoku']);
});

test('overview reflects records written through Stats.record', () => {
  const S = load(new MemStorage());
  for (let i = 0; i < 3; i++) S.record('gomoku', 'normal', 'loss');
  S.record('gomoku', 'hard', 'win');
  const { rows, missing } = S.overview(['gomoku', 'hex']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].total.w, 1);
  assert.equal(rows[0].total.l, 3);
  assert.equal(rows[0].aiRate, 0.75);
  assert.deepEqual(missing, ['hex']);
});

test('empty, corrupt or no-localStorage data gives no rows', () => {
  assert.deepEqual(load(new MemStorage()).overview(CATALOG), { rows: [], missing: CATALOG });
  const bad = new MemStorage();
  bad.setItem('qqq-stats', '{not json');
  assert.deepEqual(load(bad).overview(['hex']).rows, []);
  assert.deepEqual(load(undefined).overview(), { rows: [], missing: [] });
});

test('explicit data argument is used instead of storage', () => {
  const S = load(new MemStorage());
  const { rows } = S.overview(['hex'], { v: 1, games: { hex: { easy: { w: 0, l: 5, d: 0 } } } });
  assert.equal(rows[0].aiRate, 1);
  assert.deepEqual(rows[0].total, { w: 0, l: 5, d: 0, rate: 0 });
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
delete globalThis.localStorage;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
