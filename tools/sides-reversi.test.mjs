// node tools/sides-reversi.test.mjs : Online adapter.sides() for web/reversi.html (engine and sides() cut out of the page)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'reversi.html'), 'utf8');
const engineStart = html.indexOf('function ENGINE() {');
const engineEnd = html.indexOf('const E = ENGINE();', engineStart);
assert.ok(engineStart > 0 && engineEnd > engineStart, 'engine markers not found in web/reversi.html');
const ENGINE = new Function(html.slice(engineStart, engineEnd) + '; return ENGINE;')();
const E = ENGINE();

// the rules of the page: positions, moves, the three pass rules and the check of online lists
const rulesStart = html.indexOf('const PASS = 99'), rulesEnd = html.indexOf('const how = s =>', rulesStart);
assert.ok(rulesStart > 0 && rulesEnd > rulesStart, 'the rules were not found in web/reversi.html');
const { PASS, start, next, legal, sidesOf } = new Function('E', 'localStorage', html.slice(rulesStart, rulesEnd) + '; return { PASS, start, next, legal, sidesOf };')(E, { getItem: () => null });
// a list as a room under the modern rule holds it, without the entry of the rule in the answer
const A = { sides(list) { const r = sidesOf([{ rule: 'must' }, ...list]); return r && r.slice(1); } };

let seed = 99;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// the page's own turn logic (advance): pass when the side to move has no move
function legalSquares(b, t) { return E.moves(b, t); }
// a random game from the start; returns squares, colours, and the final board
function randomGame() {
  const b = E.newBoard(), squares = [], colours = []; let t = 1;
  for (;;) {
    if (!legalSquares(b, t).length) { t = -t; if (!legalSquares(b, t).length) break; }
    const ms = legalSquares(b, t);
    const s = ms[Math.floor(rng() * ms.length)];
    squares.push(s); colours.push(t); E.make(b, s, t); t = -t;
  }
  return { squares, colours, board: b };
}
// a square that is not a legal move in the position after squares[0..k) (passes applied as in the page)
function illegalAt(squares, k) {
  const b = E.newBoard(); let t = 1;
  for (let i = 0; i < k; i++) {
    if (!legalSquares(b, t).length) t = -t;
    E.make(b, squares[i], t); t = -t;
  }
  if (!legalSquares(b, t).length) t = -t;
  const ok = new Set(legalSquares(b, t));
  for (const s of E.SQ) if (!ok.has(s)) return s;
  throw new Error('no illegal square');
}
const clone = x => JSON.parse(JSON.stringify(x));

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

T('legal game from the start: colours match the page turn order', () => {
  const { squares, colours } = randomGame();
  assert.ok(squares.length >= 20, 'game too short: ' + squares.length);
  assert.deepEqual(A.sides(squares), colours);
  assert.equal(colours[0], 1);
  assert.deepEqual(A.sides([]), []);
});

T('a game with a pass: the passing side is skipped, the colours still follow the page', () => {
  let found = null;
  for (let i = 0; i < 2000 && !found; i++) {
    const g = randomGame();
    for (let j = 1; j < g.colours.length; j++) if (g.colours[j] === g.colours[j - 1]) { found = g; break; }
  }
  assert.ok(found, 'no game with a pass in 2000 random games');
  assert.deepEqual(A.sides(found.squares), found.colours);
});

T('illegal move in the middle returns null', () => {
  const { squares } = randomGame();
  for (const k of [1, 6, 15, 30]) {
    if (k >= squares.length) continue;
    const bad = squares.slice(0, k).concat([illegalAt(squares, k)], squares.slice(k + 1));
    assert.equal(A.sides(bad), null, 'k=' + k);
  }
  assert.equal(A.sides([44]), null, 'occupied start square');
  assert.equal(A.sides(['37']), null, 'not a number');
  assert.equal(A.sides([0]), null, 'not a board square');
});

T('moves after the game is over return null', () => {
  const { squares, board } = randomGame();
  assert.equal(legalSquares(board, 1).length + legalSquares(board, -1).length, 0, 'random game did not end');
  assert.equal(A.sides(squares.concat([E.SQ[0]])), null);
});

T('state is unchanged after a call (page board, input list)', () => {
  const { squares } = randomGame();
  // the page's own board, partly played
  const page = E.newBoard(); let t = 1;
  for (const s of squares.slice(0, 10)) {
    if (!legalSquares(page, t).length) t = -t;
    E.make(page, s, t); t = -t;
  }
  const snap = JSON.stringify([...page]), turnSnap = t;
  const listBefore = JSON.stringify(squares);
  const first = A.sides(squares);
  A.sides(squares.slice(0, 5)); A.sides([...squares.slice(0, 3), illegalAt(squares, 3)]);
  assert.equal(JSON.stringify([...page]), snap, 'page board changed');
  assert.equal(t, turnSnap);
  assert.equal(JSON.stringify(squares), listBefore, 'input list changed');
  assert.deepEqual(A.sides(squares), first, 'repeat call differs');
  // the page's own move generation still sees the page's position
  assert.deepEqual(legalSquares(page, t), E.moves(clone(page), t));
});

T('the rule comes first in an online list', () => {
  assert.deepEqual(sidesOf([]), []);
  assert.deepEqual(sidesOf([{ rule: 'none' }]), [0]);
  for (const h of [{ rule: 'x' }, { rule: 'toString' }, null, 34]) assert.equal(sidesOf([h]), null);
});

T('a pass by choice: only where passes are free; two in a row end the game by count', () => {
  assert.equal(next(start({ rule: 'must' }), PASS), null); assert.equal(next(start({ rule: 'none' }), PASS), null);
  const s = next(start({ rule: 'free' }), 34), p = next(s, PASS), e = next(p, PASS);
  assert.deepEqual([p.turn, p.over, p.passed, p.gave], [0, null, true, 1]); assert.deepEqual([e.over, e.reason], [0, 'no-moves']);
  const q = next(next(s, 33), PASS), on = next(q, legal(q)[0]); assert.deepEqual([on.over, on.passed, on.gave], [null, false, -1]);
  assert.deepEqual(sidesOf([{ rule: 'free' }, 34, PASS, PASS]), [0, 1, -1, 1]); assert.equal(sidesOf([{ rule: 'free' }, 34, PASS, PASS, 33]), null);
});

T('random games under each rule end as the rule says', () => {
  let stuck = 0, skips = 0;
  for (const rule of ['free', 'must', 'none']) for (let i = 0; i < 300; i++) {
    let s = start({ rule }), n = 0; const list = [{ rule }];
    while (s.over === null) {
      assert.ok(++n < 200 && legal(s).length); const q = rule === 'free' && rng() < .1 ? PASS : legal(s)[Math.floor(rng() * legal(s).length)], t = next(s, q);
      if (q !== PASS && t.over === null && t.turn === s.turn) { skips++; assert.notEqual(rule, 'none'); }
      list.push(q); s = t;
    }
    const d = E.count(s.b, 1) - E.count(s.b, -1), P = s.turn ? -1 : 1;
    if (s.reason === 'stuck') { stuck++; assert.equal(rule, 'none'); assert.ok(E.count(s.b, 0) && !E.moves(s.b, P).length); assert.equal(s.over, 1 - s.turn); }
    else { assert.equal(s.over, d > 0 ? 0 : d < 0 ? 1 : 2); if (rule === 'none') assert.equal(E.count(s.b, 0), 0); }
    assert.equal(sidesOf(list).length, list.length);
  }
  assert.ok(stuck > 50 && skips > 50, `${stuck} ${skips}`);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} tests passed`);
process.exitCode = failed ? 1 : 0;
