// node tools/sides-breakthrough.test.mjs : adapter.sides (replayColours) of web/breakthrough.html
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'breakthrough.html'), 'utf8');
assert.ok(html.includes('sides: list => replayColours(list)'), 'adapter must expose sides');
const src = html.slice(html.indexOf('function ENGINE() {'), html.indexOf('/* END SIDES */'));
// page globals the replay must never touch: read-only sentinels, any write throws in strict mode
const ctx = {};
for (const g of ['board', 'turn', 'moves', 'over', 'winner', 'lastMove']) Object.defineProperty(ctx, g, { value: 'SENTINEL-' + g, writable: false, enumerable: true });
vm.createContext(ctx);
vm.runInContext("'use strict';\n" + src + '\nthis.replayColours = replayColours; this.E = E;', ctx);
const { replayColours: sides, E } = ctx;
const plain = x => (x === null ? null : JSON.parse(JSON.stringify(x)));
const sentinels = () => ['board', 'turn', 'moves', 'over', 'winner', 'lastMove'].map(g => ctx[g]).join('|');

let seed = 777;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// a random game with the page's own move generator; states[i] = board and mover before move i
function randomGame() {
  const b = E.newBoard(), list = [], states = [];
  let p = 1;
  while (list.length < 400) {
    const ms = E.legal(b, p);
    if (!ms.length) break;
    states.push({ board: Int8Array.from(b), p });
    const m = ms[Math.floor(rng() * ms.length)];
    const mi = m[0] * 64 + m[1], cap = E.apply(b, mi), win = E.won(b, mi, p, cap);
    list.push(m); p = -p;
    if (win || !E.legal(b, p).length) break;
  }
  return { list, states, end: { board: b, p } };
}
// a move the side to move at state k may not play: an opponent pawn move from that position
const opponentMove = st => E.legal(st.board, -st.p)[0];

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('legal games from the start: colours alternate, starting with colors[0] = 1', () => {
  for (let g = 0; g < 20; g++) {
    const { list } = randomGame();
    assert.ok(list.length > 0);
    const want = list.map((_, i) => (i % 2 === 0 ? 1 : -1));
    assert.deepEqual(plain(sides(list)), want, `game ${g} (${list.length} moves)`);
  }
});

ok('empty list returns empty colours', () => {
  assert.deepEqual(plain(sides([])), []);
});

ok('illegal move in the middle returns null (prefix still replays)', () => {
  for (let g = 0; g < 20; g++) {
    const { list, states } = randomGame();
    if (list.length < 6) continue;
    const k = Math.floor(list.length / 2);
    const bad = opponentMove(states[k]);
    assert.ok(!E.legal(states[k].board, states[k].p).some(x => x[0] === bad[0] && x[1] === bad[1]), 'test move must be illegal');
    const broken = list.slice(0, k).concat([bad], list.slice(k + 1));
    assert.equal(sides(broken), null, `game ${g} move ${k}`);
    assert.equal(plain(sides(list.slice(0, k))).length, k);
  }
});

ok('a move after a won game returns null', () => {
  let tested = 0;
  for (let g = 0; g < 40; g++) {
    const { list, end } = randomGame();
    const m = E.legal(end.board, end.p)[0];   // the side that did not win may still have pawns to move
    if (!m) continue;
    tested++;
    assert.equal(sides([...list, m]), null, `game ${g}`);
  }
  assert.ok(tested > 0, 'no game ended by a goal or wipe-out with moves left');
});

ok('state is unchanged after calls (list not mutated, sentinels intact, repeatable)', () => {
  const { list } = randomGame();
  const before = JSON.stringify(list), sent = sentinels();
  const first = plain(sides(list));
  assert.equal(sides(list.slice(0, 3).concat([[0, 0]])), null);   // an illegal call in between
  assert.deepEqual(plain(sides(list)), first);
  assert.equal(JSON.stringify(list), before);
  assert.equal(sentinels(), sent);
});

console.log(`\n${n} tests passed (sides-breakthrough)`);
