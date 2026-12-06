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
  assert.equal(a2.s[1], 1 + 137);                   // the one covered cell + the empty board (144 - 6 rocks - 1), which touches only P2
});

ok('rock cells: fixed, point-symmetric, never covered and never scored', () => {
  assert.equal(E.ROCKS.length, 6);
  const st = E.newGame();
  for (const i of E.ROCKS) {
    const r = Math.floor(i / E.N), c = i % E.N;
    assert.ok(E.ROCKS.includes((E.N - 1 - r) * E.N + (E.N - 1 - c)), 'point symmetric');
    assert.equal(st.owner[i], 2);
    assert.equal(E.fits(st, 0, 0, 0, r, c), false, 'a piece can not cover a rock');
  }
  assert.deepEqual(E.score(st), [0, 0]);
  assert.equal(E.ROCKS.includes(E.START[0]) || E.ROCKS.includes(E.START[1]), false, 'rocks never sit on a start cell');
  // a piece next to rocks still works: rocks are walls, not owners
  const st2 = E.newGame(); st2.owner[at(5, 5)] = 0;
  const a2 = E.analyze(st2.owner);
  assert.equal(a2.s[0], 1 + 137, 'the empty board touches only P1, so it is P1 territory');
});

ok('early result: a lead bigger than the worst-case swing of the empty cells is decided', () => {
  // all non-rock cells covered by P1 except one empty cell: P1 can not lose
  const a = E.newGame();
  for (let i = 0; i < 144; i++) if (a.owner[i] === -1) a.owner[i] = 0;
  a.owner[at(0, 0)] = -1;
  assert.equal(E.decidedBy(a.owner, [1, 1]), 0);
  // P2 covers (0,1) and the empty cell (0,0) touches both: P1 still leads by 135 with worst case 134 -> decided
  const b = E.newGame();
  for (let i = 0; i < 144; i++) if (b.owner[i] === -1) b.owner[i] = 0;
  b.owner[at(0, 0)] = -1; b.owner[at(0, 1)] = 1;
  assert.equal(E.decidedBy(b.owner, [1, 1]), 0);
  // a 1-1 split with one open neutral area is not decided
  const c = E.newGame();
  c.owner[at(5, 5)] = 0; c.owner[at(5, 6)] = 1;      // covered 1-1
  assert.equal(E.decidedBy(c.owner, [1, 1]), -1);
});

ok('pass and end rules: two consecutive passes end the game (undecided board)', () => {
  // both sides have used every piece: each side passes in turn; a 1-1 split with a neutral area is not decided
  const st = E.newGame();
  st.owner[at(0, 0)] = 0; st.owner[at(11, 11)] = 1;
  st.placed = [1, 1]; st.left = [1, 1];
  st.used = [new Uint8Array(12).fill(1), new Uint8Array(12).fill(1)];
  const passes = E.advance(st);
  assert.equal(passes, 2); assert.equal(st.over, true);
  assert.equal(st.end, 'pass');
  assert.equal(st.moves.filter(x => x.pass).length, 2);
  assert.deepEqual(st.score, [1, 1]);
});

ok('pass and end rules: a lead the empty cells can not erase is decided at once', () => {
  // P1 covers everything but one corner cell that only P1 touches: even if that cell and every piece left go to P2,
  // P1 keeps 137 - 1 > 0 -> decided before the forced pass is recorded
  const st = E.newGame();
  for (let i = 0; i < 144; i++) if (st.owner[i] === -1) st.owner[i] = 0;
  st.owner[at(0, 0)] = -1;
  st.placed = [1, 1]; st.left = [1, 1];
  st.used = [new Uint8Array(12).fill(1), new Uint8Array(12).fill(1)];
  E.advance(st);
  assert.equal(st.over, true); assert.equal(st.end, 'decided');
  assert.equal(st.moves.length, 1, 'the forced pass is recorded once, then the result is known');
  assert.deepEqual(st.score, [138, 0]);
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
let decidedChecks = 0;
// soundness: a decided result must survive random play to the end (rollouts from the decided position)
const rollout = (st, rnd) => {
  const c = E.clone(st); c.over = false; c.end = null; c.score = null;
  for (let guard = 0; guard < 400; guard++) {
    const ms = E.moves(c, c.turn, false);
    if (!ms.length) { E.apply(c, { p: c.turn, pass: true }); c.over = false; if (c.passes >= 2) break; continue; }
    E.apply(c, ms[Math.floor(rnd() * ms.length)]); c.over = false;
    if (c.left[0] === 0 && c.left[1] === 0) break;
  }
  const sc = E.analyze(c.owner).s;
  return Math.sign(sc[0] - sc[1]);
};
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
      if (st.end === 'decided') {
        const w = E.decidedBy(st.owner, st.left), sc = st.score;
        assert.equal(Math.sign(sc[0] - sc[1]), w === 0 ? 1 : -1, 'decided side is ahead on the recorded score');
        const rnd = (() => { let a = 777 + g; return () => (a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
        for (let k = 0; k < 3; k++) assert.equal(rollout(st, rnd), w === 0 ? 1 : -1, 'random play can not reverse a decided result');
      }
    }
    const [s0, s1] = st.score;
    for (const v of [s0, s1]) assert.ok(Number.isInteger(v) && v >= 0 && v <= E.N * E.N, `score ${v}`);
    for (const p of [0, 1]) {
      const covered = st.owner.reduce((k, o) => k + (o === p ? 1 : 0), 0);
      const used = E.DEFS.reduce((k, d, pi) => k + (st.used[p][pi] ? d.cells.length : 0), 0);
      assert.equal(covered, used, `covered cells match used pieces for P${p + 1}`);
      assert.ok(st.score[p] >= covered, 'score includes covered cells');
    }
    assert.ok(['pass', 'used', 'decided'].includes(st.end), 'ended by 2 passes, all pieces used, or a decided result');
    if (st.end === 'decided') decidedChecks++;
  }
  if (decidedChecks === 0 && GAMES >= 20) console.log('  note: no early decisions in this run');
  if (process.env.SHARDS_VERBOSE) console.log(`  ${GAMES} games in ${Date.now() - t0} ms`);
});

console.log(`test-shards: ${n} checks passed`);
