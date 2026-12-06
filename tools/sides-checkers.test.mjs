// node tools/sides-checkers.test.mjs : adapter.sides (replayColours) of web/checkers.html
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'checkers.html'), 'utf8');
assert.ok(html.includes('sides: list => replayColours(list)'), 'adapter must expose sides');
const src = html.slice(html.indexOf('function ENGINE() {'), html.indexOf('/* END SIDES */'));
// page globals the replay must never touch: read-only sentinels, any write throws in strict mode
const ctx = {};
for (const g of ['board', 'turn', 'moves', 'hist', 'keys', 'over', 'noProg']) Object.defineProperty(ctx, g, { value: 'SENTINEL-' + g, writable: false, enumerable: true });
vm.createContext(ctx);
vm.runInContext("'use strict';\n" + src + '\nthis.replayColours = replayColours; this.E = E;', ctx);
const { replayColours: sides, E } = ctx;
const plain = x => (x === null ? null : JSON.parse(JSON.stringify(x)));
const sentinels = () => ['board', 'turn', 'moves', 'hist', 'keys', 'over', 'noProg'].map(g => ctx[g]).join('|');

let seed = 9090;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// a random game with the page's own move generator (same bookkeeping as play()); states[i] = board, mover, noProg before turn i
function randomGame() {
  let b = E.newBoard(), p = 1, np = 0;
  const keys = [E.key(b, p)], list = [], states = [];
  while (list.length < 400) {
    const ms = E.moves(b, p);
    if (!ms.length) break;
    states.push({ board: Int8Array.from(b), p, np });
    const path = ms[Math.floor(rng() * ms.length)];
    const x = E.applyMove(b, p, path);
    list.push(path);
    np = x.cap || x.man ? 0 : np + 1;
    b = x.b; p = -p; keys.push(E.key(b, p));
    if (E.outcome(b, p, np, keys).over) break;
  }
  return { list, states, end: { board: b, p, np, keys } };
}
// a turn the side to move at state k may not play: a turn of the opponent from that position
const opponentTurn = st => E.moves(st.board, -st.p)[0];

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

ok('legal games from the start: colours alternate, starting with colors[0] = 1', () => {
  for (let g = 0; g < 20; g++) {
    const { list } = randomGame();
    assert.ok(list.length > 0);
    const want = list.map((_, i) => (i % 2 === 0 ? 1 : -1));
    assert.deepEqual(plain(sides(list)), want, `game ${g} (${list.length} turns)`);
  }
});

ok('empty list returns empty colours', () => {
  assert.deepEqual(plain(sides([])), []);
});

ok('illegal turn in the middle returns null (prefix still replays)', () => {
  for (let g = 0; g < 20; g++) {
    const { list, states } = randomGame();
    if (list.length < 6) continue;
    const k = Math.floor(list.length / 2);
    const bad = opponentTurn(states[k]);
    assert.equal(E.applyMove(states[k].board, states[k].p, bad), null, 'test turn must be illegal');
    const broken = list.slice(0, k).concat([bad], list.slice(k + 1));
    assert.equal(sides(broken), null, `game ${g} turn ${k}`);
    assert.equal(plain(sides(list.slice(0, k))).length, k);
  }
});

ok('a turn after the end of the game returns null', () => {
  let tested = 0;
  for (let g = 0; g < 40; g++) {
    const { list, end } = randomGame();
    const t = E.moves(end.board, end.p)[0];   // a game that ended by repetition or the 40-move rule may still have moves
    if (!t) continue;
    tested++;
    assert.equal(sides([...list, t]), null, `game ${g}`);
  }
  if (tested === 0) console.log('    (no random game ended with moves left for the side to move)');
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

console.log(`\n${n} tests passed (sides-checkers)`);
