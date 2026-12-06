// node tools/sides-tablut.test.mjs : adapter.sides (replayColours) of web/tablut.html
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tablut.html'), 'utf8');
assert.ok(html.includes('sides: list => replayColours(list)'), 'adapter must expose sides');
// engine (ENGINE-BEGIN..ENGINE-END) + the sides block, nothing else from the page
const engine = html.slice(html.indexOf('function ENGINE() {'), html.indexOf('// ENGINE-END'));
const sidesBlock = html.slice(html.indexOf('/* BEGIN SIDES */'), html.indexOf('/* END SIDES */'));
// page globals the replay must never touch: read-only sentinels, any write throws in strict mode
const ctx = {};
for (const g of ['board', 'turn', 'moves', 'hist', 'over', 'winner', 'lastMove', 'repKeys']) Object.defineProperty(ctx, g, { value: 'SENTINEL-' + g, writable: false, enumerable: true });
vm.createContext(ctx);
vm.runInContext("'use strict';\n" + engine + '\nconst E = ENGINE();\n' + sidesBlock + '\nthis.replayColours = replayColours; this.E = E;', ctx);
const { replayColours: sides, E } = ctx;
const plain = x => (x === null ? null : JSON.parse(JSON.stringify(x)));
const sentinels = () => ['board', 'turn', 'moves', 'hist', 'over', 'winner', 'lastMove', 'repKeys'].map(g => ctx[g]).join('|');
const ATT = E.ATT, DEF = E.DEF;

let seed = 4242;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// a random game with the page's own rules (game over: king captured or escaped, a position 3 times,
// 200 moves, the side to move has no move); states[i] = board and side to move before move i
function randomGame() {
  const b = E.newBoard(), list = [], states = [], seen = new Map();
  seen.set(E.key(b, ATT), 1);
  let side = ATT;
  for (;;) {
    const ms = E.legal(b, side);
    if (!ms.length) break;
    states.push({ board: Int8Array.from(b), side });
    const m = ms[Math.floor(rng() * ms.length)];
    list.push(m); E.applyMove(b, m, side);
    const next = 3 - side, key = E.key(b, next);
    seen.set(key, (seen.get(key) || 0) + 1);
    if (E.winnerAfter(b, side, m[1]) || seen.get(key) >= 3 || list.length >= 200 || !E.legal(b, next).length) break;
    side = next;
  }
  return { list, states };
}

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('legal games from the start return the colours (attackers first, alternating)', () => {
  for (let g = 0; g < 20; g++) {
    const { list } = randomGame();
    assert.ok(list.length > 0);
    const want = list.map((_, i) => (i % 2 === 0 ? ATT : DEF));
    assert.deepEqual(plain(sides(list)), want, `game ${g} (${list.length} moves)`);
  }
});

ok('empty list returns empty colours', () => {
  assert.deepEqual(plain(sides([])), []);
});

ok('illegal move in the middle returns null (prefix still replays)', () => {
  let tested = 0;
  for (let g = 0; g < 20; g++) {
    const { list, states } = randomGame();
    if (list.length < 6) continue;
    // first move from the middle on where the other side has a move the side to move may not play
    let k = Math.floor(list.length / 2), bad = null;
    for (; k < list.length && !bad; k++) {
      const st = states[k], om = E.legal(st.board, 3 - st.side)[0];
      if (om && !E.legal(st.board, st.side).some(m => m[0] === om[0] && m[1] === om[1])) bad = om;
    }
    if (!bad) continue;
    k--;
    const broken = list.slice(0, k).concat([bad], list.slice(k + 1));
    assert.equal(sides(broken), null, `game ${g} move ${k}`);
    assert.equal(plain(sides(list.slice(0, k))).length, k);
    tested++;
  }
  assert.ok(tested > 0, 'at least one game exercised the illegal-move case');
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

console.log(`\n${n} tests passed (sides-tablut)`);
