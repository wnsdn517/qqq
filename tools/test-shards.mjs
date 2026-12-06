// Node tests for the DOM-free engine inside web/shards.html:  node tools/test-shards.mjs [games]
// Checks piece sets, legality, territory scoring, pass/end rules, replay consistency and AI-vs-AI games.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'shards.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /<script>\n(\/\/ ---------- engine \+ AI[\s\S]*?)\n<\/script>/.exec(html);
if (!m) throw new Error('engine block not found in web/shards.html');
const E = new Function(`${m[1]}\nreturn ENGINE();`)();
const GAMES = Number(process.argv[2]) || 200;

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; };
const at = (r, c) => r * E.N + c;
const place = (st, p, pi, o, r, c) => { assert.ok(E.apply(st, { p, pi, o, r, c }), `apply ${p} ${pi} ${o} ${r},${c}`); };

// ---- piece sets ----
ok('12 pieces per player, expected shapes and sizes', () => {
  assert.equal(E.DEFS.length, 12);
  const sizes = E.DEFS.map(d => d.cells.length);
  assert.deepEqual(sizes, [1, 2, 3, 3, 4, 4, 4, 4, 4, 4, 3, 3]);
  assert.equal(sizes.reduce((a, b) => a + b, 0), 39);
});

ok('orientation sets are unique, normalised and match the free-shape count', () => {
  const want = [1, 2, 2, 4, 2, 1, 4, 4, 8, 1, 4, 2];
  E.ORIENTS.forEach((os, pi) => {
    assert.equal(os.length, want[pi], `piece ${pi} orientation count`);
    const keys = new Set(os.map(x => JSON.stringify(x)));
    assert.equal(keys.size, os.length, `piece ${pi} duplicate orientation`);
    for (const cs of os) {
      assert.equal(Math.min(...cs.map(c => c[0])), 0); assert.equal(Math.min(...cs.map(c => c[1])), 0);
      assert.equal(cs.length, E.DEFS[pi].cells.length);
    }
  });
});

ok('rotation and mirror sets close under all 8 symmetries', () => {
  E.DEFS.forEach((d, pi) => {
    const all = new Set();
    for (let mir = 0; mir < 2; mir++) for (let rot = 0; rot < 4; rot++) all.add(JSON.stringify(E.xf(d.cells, rot, mir)));
    assert.equal(all.size, E.ORIENTS[pi].length);
    for (const x of all) assert.ok(E.ORIENTS[pi].some(o => JSON.stringify(o) === x), `piece ${pi} missing ${x}`);
    // every orientation index is reachable from the UI transform (rot, mirror)
    for (let mir = 0; mir < 2; mir++) for (let rot = 0; rot < 4; rot++) assert.notEqual(E.orientIndex(pi, rot, mir), undefined);
  });
  // the L tetromino (8 placements) is the only piece with mirror images distinct from its rotations
  assert.equal(E.ORIENTS[8].length, 8);
});

// ---- legality ----
ok('first move must cover the own start cell', () => {
  const st = E.newGame();
  assert.equal(E.fits(st, 0, 0, 0, 3, 3), true, 'mono on (3,3) is legal for P1');
  assert.equal(E.fits(st, 0, 0, 0, 0, 0), false, 'mono away from the start cell is illegal');
  assert.equal(E.fits(st, 0, 1, 0, 3, 3), true, 'domino covering (3,3) is legal');
  assert.equal(E.fits(st, 0, 1, E.orientIndex(1, 1, 0), 2, 3), true, 'vertical domino covering (3,3)');
  assert.equal(E.fits(st, 0, 1, E.orientIndex(1, 1, 0), 2, 2), false, 'vertical domino at (2,2) misses the start');
  assert.equal(E.fits(st, 1, 0, 0, 3, 3), false, 'P2 does not start at (3,3)');
  assert.equal(E.fits(st, 1, 0, 0, 8, 8), true, 'P2 covers (8,8)');
});

ok('later pieces need an edge with own cells, no overlap, inside the board', () => {
  const st = E.newGame();
  place(st, 0, 0, 0, 3, 3);                          // P1 mono at (3,3); P2 plays elsewhere; now P1 moves
  // P2 moves: P2 must cover (8,8) first
  place(st, 1, 0, 0, 8, 8);
  assert.equal(st.turn, 0);
  const dom = E.orientIndex(1, 0, 0);
  assert.equal(E.fits(st, 0, 1, dom, 3, 4), true, 'domino touching (3,3) by an edge');
  assert.equal(E.fits(st, 0, 1, dom, 2, 4), false, 'domino diagonal to (3,3) only');
  assert.equal(E.fits(st, 0, 1, dom, 5, 5), false, 'domino not touching own cells');
  assert.equal(E.fits(st, 0, 1, dom, 3, 3), false, 'overlapping own cell');
  assert.equal(E.fits(st, 0, 1, dom, 3, 11), false, 'off the right edge');
  assert.equal(E.fits(st, 0, 1, dom, 8, 7), false, 'touches only P2 (edge with P2 piece, not own)');
  assert.equal(E.fits(st, 0, 0, 0, 3, 4), false, 'the mono piece was already used');
});

ok('a placed piece can not be reused and the move order is enforced', () => {
  const st = E.newGame();
  place(st, 0, 0, 0, 3, 3);
  assert.equal(E.apply(st, { p: 0, pi: 0, o: 0, r: 3, c: 4 }), false, 'not your turn');
  assert.equal(E.apply(st, { p: 1, pi: 0, o: 0, r: 5, c: 5 }), false, 'P2 must cover (8,8) first');
});

// ---- scoring ----
ok('enclosed region of one player counts as territory', () => {
  const st = E.newGame();
  // P1 ring around the empty 2x2 at rows 1-2, cols 1-2
  for (let r = 0; r <= 3; r++) for (let c = 0; c <= 3; c++) if (!(r >= 1 && r <= 2 && c >= 1 && c <= 2)) st.owner[at(r, c)] = 0;
  st.placed = [1, 1];
  // P2 touches only the outer region, so the outer region is neutral (it also touches P1's ring)
  st.owner[at(6, 6)] = 1;
  const sc = E.score(st);
  assert.deepEqual(sc, [12 + 4, 1]);
});

ok('region touching both players counts for nobody; far empty cells count for nobody', () => {
  const st = E.newGame();
  st.owner[at(5, 5)] = 0; st.owner[at(5, 7)] = 1;     // (5,6) touches both
  const { s, tint } = E.analyze(st.owner);
  assert.equal(tint[at(5, 6)], -1);
  assert.equal(s[0], 1); assert.equal(s[1], 1);
  assert.equal(E.score(st)[0], 1);
  // a single-player region of 1 cell next to P2 only, plus unreachable outer region with no pieces
  const st2 = E.newGame(); st2.owner[at(0, 1)] = 1;
  const a2 = E.analyze(st2.owner);
  assert.equal(a2.s[1], 1 + 143);                   // the one covered cell + the whole empty board, which touches only P2
});

ok('pass and end rules: two consecutive passes end the game', () => {
  const st = E.newGame();
  // fill both boards with a checkerboard of singles so no one can place: use mono pieces only (illegal start), so P1 passes
  // simplest: block the start cell of P1 with P2's piece is impossible (P2 starts elsewhere) -> use advance on a crafted board
  st.owner.fill(1); st.placed = [1, 1]; st.left = [11, 11];   // P1 has no free cell touching its own (no own cells at all)
  st.used[0][0] = 1;
  const passes = E.advance(st);
  assert.equal(passes, 2); assert.equal(st.over, true);
  assert.equal(st.moves.filter(x => x.pass).length, 2);
  assert.deepEqual(st.score, [0, 144]);
});

ok('live play through forced passes gives the same result as replaying the record', () => {
  const rnd = (() => { let a = 12345; return () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
  const st = E.newGame();
  while (!st.over) { const mv = E.aiPick(st, 'normal', { rnd, budget: 30 }); assert.ok(mv, 'a move exists while not over'); assert.ok(E.apply(st, mv)); E.advance(st); }
  const re = E.newGame();
  for (const e of st.moves) assert.ok(E.apply(re, e));
  assert.deepEqual(Array.from(re.owner), Array.from(st.owner));
  assert.deepEqual(re.score, st.score);
  assert.equal(re.over, true);
});

// ---- AI ----
ok('every AI level returns a legal placement', () => {
  const st = E.newGame();
  for (const lvl of ['easy', 'normal', 'hard']) {
    const mv = E.aiPick(st, lvl, { budget: 30 });
    assert.ok(mv && E.fits(st, mv.p, mv.pi, mv.o, mv.r, mv.c), lvl);
  }
  assert.equal(E.aiPick(Object.assign(E.newGame(), { turn: 0, placed: [0, 0] }), 'easy') !== null, true);
});

// ---- AI-vs-AI games ----
ok(`${GAMES} AI-vs-AI games finish with valid scores`, () => {
  const pairs = [['normal', 'easy'], ['easy', 'normal'], ['hard', 'normal'], ['normal', 'hard'], ['hard', 'easy']];
  const t0 = Date.now();
  for (let g = 0; g < GAMES; g++) {
    const [a, b] = pairs[g % pairs.length];
    const st = E.newGame(); let guard = 0;
    while (!st.over) {
      assert.ok(++guard < 200, 'game did not end');
      const lvl = st.turn === 0 ? a : b;
      const mv = E.aiPick(st, lvl, { budget: 5 });
      assert.ok(mv, 'a move exists while not over');
      assert.ok(E.apply(st, mv), 'AI move is legal');
      E.advance(st);
    }
    const [s0, s1] = st.score;
    for (const v of [s0, s1]) assert.ok(Number.isInteger(v) && v >= 0 && v <= E.N * E.N, `score ${v}`);
    for (const p of [0, 1]) {
      const covered = st.owner.reduce((k, o) => k + (o === p ? 1 : 0), 0);
      const used = E.DEFS.reduce((k, d, pi) => k + (st.used[p][pi] ? d.cells.length : 0), 0);
      assert.equal(covered, used, `covered cells match used pieces for P${p + 1}`);
      assert.ok(st.score[p] >= covered, 'score includes covered cells');
    }
    assert.ok(st.passes >= 2 || (st.left[0] === 0 && st.left[1] === 0), 'ended by 2 passes or all pieces used');
  }
  if (process.env.SHARDS_VERBOSE) console.log(`  ${GAMES} games in ${Date.now() - t0} ms`);
});

console.log(`test-shards: ${n} checks passed`);
