// node tools/sides-boxes.test.mjs : adapter.sides (replayColours) of web/boxes.html
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'boxes.html'), 'utf8');
assert.ok(html.includes('sides: list => replayColours(list)'), 'adapter must expose sides');
// engine (ENGINE-BEGIN..ENGINE-END) + the sides block, nothing else from the page
const engine = html.slice(html.indexOf('function ENGINE() {'), html.indexOf('// ENGINE-END'));
const sidesBlock = html.slice(html.indexOf('/* BEGIN SIDES */'), html.indexOf('/* END SIDES */'));
// page globals the replay must never touch: read-only sentinels, any write throws in strict mode
const ctx = {};
for (const g of ['board', 'turn', 'moves', 'hist', 'over', 'lastMove', 'lastCap', 'passNote']) Object.defineProperty(ctx, g, { value: 'SENTINEL-' + g, writable: false, enumerable: true });
vm.createContext(ctx);
vm.runInContext("'use strict';\n" + engine + '\nconst E = ENGINE();\n' + sidesBlock + '\nthis.replayColours = replayColours; this.E = E;', ctx);
const { replayColours: sides, E } = ctx;
const plain = x => (x === null ? null : JSON.parse(JSON.stringify(x)));
const sentinels = () => ['board', 'turn', 'moves', 'hist', 'over', 'lastMove', 'lastCap', 'passNote'].map(g => ctx[g]).join('|');

let seed = 4242;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// a random game with the page's own rules (the mover keeps the turn after completing a box; game over when
// every line is drawn); states[i] = board and mover before line i
function randomGame() {
  const b = E.newBoard(), list = [], colours = [], states = [];
  let p = 1;
  for (;;) {
    const und = E.undrawn(b);
    if (!und.length) break;
    const l = und[Math.floor(rng() * und.length)];
    states.push({ board: Int8Array.from(b), p });
    list.push(l); colours.push(p);
    if (!E.make(b, l, p).length) p = -p;
    if (!E.remaining(b)) break;
  }
  return { list, colours, states };
}

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('legal games from the start return the colour of each line (captures keep the turn)', () => {
  let sawCapture = false;
  for (let g = 0; g < 20; g++) {
    const { list, colours } = randomGame();
    assert.ok(list.length > 0);
    if (colours.some((c, i) => i > 0 && c === colours[i - 1])) sawCapture = true;
    assert.deepEqual(plain(sides(list)), colours, `game ${g} (${list.length} lines)`);
  }
  assert.ok(sawCapture, 'at least one game had a capture (same colour twice in a row)');
});

ok('empty list returns empty colours', () => {
  assert.deepEqual(plain(sides([])), []);
});

ok('illegal line in the middle returns null (prefix still replays)', () => {
  for (let g = 0; g < 20; g++) {
    const { list, states } = randomGame();
    if (list.length < 6) continue;
    const k = Math.floor(list.length / 2);
    // a line already drawn earlier in the game is drawn again at move k
    const bad = list[0];
    assert.ok(E.undrawn(states[k].board).indexOf(bad) < 0, 'test line must already be drawn');
    const broken = list.slice(0, k).concat([bad], list.slice(k + 1));
    assert.equal(sides(broken), null, `game ${g} move ${k}`);
    assert.equal(plain(sides(list.slice(0, k))).length, k);
  }
});

ok('state is unchanged after calls (list not mutated, sentinels intact, repeatable)', () => {
  const { list } = randomGame();
  const before = JSON.stringify(list), sent = sentinels();
  const first = plain(sides(list));
  assert.equal(sides(list.slice(0, 3).concat([list[0]])), null);   // an illegal call in between
  assert.deepEqual(plain(sides(list)), first);
  assert.equal(JSON.stringify(list), before);
  assert.equal(sentinels(), sent);
});

console.log(`\n${n} tests passed (sides-boxes)`);
