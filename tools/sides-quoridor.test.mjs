// node tools/sides-quoridor.test.mjs : Online adapter.sides() for web/quoridor.html (rules engine, decodeMove, isLegal and sides() cut out of the page)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'quoridor.html'), 'utf8');

// the source of a function or method starting at the first occurrence of `head`, through its matching closing brace
function cut(head) {
  const i = html.indexOf(head);
  assert.ok(i >= 0, 'not found in web/quoridor.html: ' + head);
  let j = html.indexOf('{', i) + 1, depth = 1;
  while (depth > 0) { const c = html[j++]; if (c === '{') depth++; else if (c === '}') depth--; }
  return html.slice(i, j);
}

// rules engine: constants, newState, winner, legalPawnMoves, hasPath, applyMove, ... (pure, no page state)
const engineStart = html.indexOf('  const BOARD = 9');
const engineEnd = html.indexOf('  // ---------- AI:', engineStart);
assert.ok(engineStart > 0 && engineEnd > engineStart, 'rules engine markers not found');
const engineSrc = html.slice(engineStart, engineEnd);
const decodeSrc = cut('function decodeMove(code){');
const isLegalSrc = cut('function isLegal(s, mv){');
// the adapter method exactly as it is in the page: from "sides(list){" to the next adapter key
const sidesStart = html.indexOf('      sides(list){');
const sidesEnd = html.indexOf('      enter(c, lobby){', sidesStart);
assert.ok(sidesStart > 0 && sidesEnd > sidesStart, 'sides() not found in web/quoridor.html');
const sidesSrc = html.slice(sidesStart, sidesEnd);

const H = new Function(
  engineSrc + '\n' + decodeSrc + '\n' + isLegalSrc + '\n' +
  'const A = {\n' + sidesSrc + '};\n' +
  'return { A, newState, applyMove, cloneState, winner, decodeMove, isLegal };'
)();
const { A, newState, applyMove, cloneState, winner } = H;
// encodeMove, to build codes the way the page does (copied from the page source)
const encodeSrc = cut('function encodeMove(mv){');
const encodeMove = new Function(encodeSrc + '; return encodeMove;')();

let seed = 777;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// legal moves of the side to move, as the page's generator produces them
const legalOf = s => {
  const steps = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) steps.push({ type: 'step', pos: { r, c } });
  const out = [];
  for (const mv of steps) if (H.isLegal(s, mv)) out.push(mv);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) for (const o of ['H', 'V']) {
    const mv = { type: 'wall', r, c, o };
    if (H.isLegal(s, mv)) out.push(mv);
  }
  return out;
};

// a random legal game (pawn steps and walls); returns codes and the seat that made each move
function randomGame(maxLen) {
  const s = newState(), codes = [], seats = [];
  while (codes.length < maxLen && winner(s) === null) {
    const ms = legalOf(s);
    if (!ms.length) break;
    const mv = ms[Math.floor(rng() * ms.length)];
    seats.push(s.turn); codes.push(encodeMove(mv));
    applyMove(s, mv);
  }
  return { codes, seats, final: s };
}

// the first code (pawn step or wall) that is not legal in the position after codes[0..k)
function illegalAt(codes, k) {
  const s = newState();
  for (let i = 0; i < k; i++) applyMove(s, H.decodeMove(codes[i]));
  for (let code = 0; code < 228; code++) {
    const mv = H.decodeMove(code);
    if (mv && !H.isLegal(s, mv)) return code;
  }
  throw new Error('no illegal code found');
}

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

T('legal game from the start: returns the seat of each move', () => {
  const { codes, seats, final } = randomGame(120);
  assert.ok(codes.length >= 10, 'game too short: ' + codes.length);
  const got = A.sides(codes);
  assert.deepEqual(got, seats);
  assert.equal(got.length, codes.length);
  assert.deepEqual(A.sides([]), []);
  // first move is seat 0 (the first side), then alternate
  assert.equal(got[0], 0);
  assert.equal(got.every((c, i) => c === i % 2), true);
  void final;
});

T('a game with walls is accepted', () => {
  // build a line with several walls, both orientations, then steps
  const s = newState(), codes = [], seats = [];
  const walls = [{ r: 0, c: 0, o: 'H' }, { r: 2, c: 3, o: 'V' }, { r: 6, c: 5, o: 'H' }, { r: 4, c: 1, o: 'V' }];
  // seat 0 places walls in turn, seat 1 takes the first legal pawn step; every move is checked as it is made
  for (let i = 0; i < 8; i++) {
    const want = i % 2 === 0 ? walls[i / 2] : null;
    const ms = legalOf(s);
    const mv = (want && ms.find(m => m.type === 'wall' && m.r === want.r && m.c === want.c && m.o === want.o))
      || ms.find(m => m.type === 'step');
    seats.push(s.turn); codes.push(encodeMove(mv)); applyMove(s, mv);
  }
  assert.ok(s.wallsLeft[0] < 10 && codes.some(c => c >= 100), 'no walls were placed');
  assert.deepEqual(A.sides(codes), seats);
});

T('illegal move in the middle returns null', () => {
  const { codes } = randomGame(120);
  for (const k of [1, 4, 9, 15]) {
    if (k >= codes.length) continue;
    const bad = codes.slice(0, k).concat([illegalAt(codes, k)], codes.slice(k + 1));
    assert.equal(A.sides(bad), null, 'k=' + k);
  }
  assert.equal(A.sides([codes[0], 85]), null, 'code outside the board range');
  assert.equal(A.sides([4, 'x']), null);
  assert.equal(A.sides(['4']), null);
});

T('after a win nothing more is legal', () => {
  // pawn 0 walks straight down column 4 to row 8 while pawn 1 shuffles sideways
  const seq = [];
  const s = newState();
  const down = r => ({ type: 'step', pos: { r, c: 4 } });
  const side = (r, c) => ({ type: 'step', pos: { r, c } });
  // 0 at (0,4) -> (1,4) ; 1 at (8,4) -> (8,3) ; ... until 0 reaches row 8
  const mvs = [];
  let r0 = 0, c1 = 4, c1s = 4;
  for (let i = 0; i < 8; i++) {
    mvs.push(down(++r0));                       // seat 0 moves down
    if (r0 === 8) break;
    mvs.push(side(8, c1s === 4 ? 3 : 4)); c1s = c1s === 4 ? 3 : 4; // seat 1 shuffles
  }
  for (const mv of mvs) { if (!H.isLegal(s, mv)) break; seq.push(encodeMove(mv)); applyMove(s, mv); }
  assert.ok(winner(s) === 0, 'constructed line did not end with seat 0 on row 8');
  assert.equal(A.sides(seq.concat([encodeMove(side(8, 8))])), null);
  assert.equal(A.sides(seq).length, seq.length);
});

T('state is unchanged after a call (page state, input list)', () => {
  const { codes } = randomGame(120);
  const page = newState();                  // the page's own state, partly played
  for (const c of codes.slice(0, 12)) applyMove(page, H.decodeMove(c));
  const snap = JSON.stringify(page);
  const listBefore = JSON.stringify(codes);
  const first = A.sides(codes);
  A.sides(codes.slice(0, 5)); A.sides([...codes.slice(0, 3), illegalAt(codes, 3)]);
  assert.equal(JSON.stringify(page), snap, 'page state changed');
  assert.equal(JSON.stringify(codes), listBefore, 'input list changed');
  assert.deepEqual(A.sides(codes), first, 'repeat call differs');
  assert.deepEqual(cloneState(page), JSON.parse(snap));
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} tests passed`);
process.exitCode = failed ? 1 : 0;
