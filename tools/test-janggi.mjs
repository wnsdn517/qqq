// Node tests for the janggi rules engine (web/janggi.html, ENGINE()).  Run: node tools/test-janggi.mjs [path-to-html]
// The move generator is compared with an independent, coordinate-based reference implementation written below.
import assert from 'node:assert/strict';
import { loadEngine } from './janggi-load.mjs';

const E = loadEngine(process.argv[2]);
let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n', e.stack); process.exitCode = 1; } };

const [PAWN, GUARD, ELE, HORSE, CANNON, CHA, KING] = [1, 2, 3, 4, 5, 6, 7];
const sq = (r, c) => r * 9 + c;
const mv = (a, b) => a * 90 + b;
const empty = () => new Int8Array(90);
const put = (b, v, r, c) => { b[sq(r, c)] = v; return b; };
// a bare board with both kings (not facing): 초 궁 (8,4), 한 궁 (1,3)
const bare = () => put(put(empty(), KING, 8, 4), -KING, 1, 3);
const dests = (b, side, from, bik = 'draw') => E.legal(b, side, bik).filter(m => ((m / 90) | 0) === from).map(m => m % 90).sort((x, y) => x - y);
const S = list => list.map(([r, c]) => sq(r, c)).sort((x, y) => x - y);

// ---------- independent reference (rows/cols, explicit palace lines) ----------
const LINES = [[[0, 3], [1, 4], [2, 5]], [[0, 5], [1, 4], [2, 3]], [[7, 3], [8, 4], [9, 5]], [[7, 5], [8, 4], [9, 3]]];
const inB = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
const palaceOf = (r, c) => (c < 3 || c > 5) ? 0 : (r >= 7 ? 1 : r <= 2 ? -1 : 0);   // which side's palace (0 none)
function diagRays(r, c) {
  const out = [];
  for (const ln of LINES) {
    const i = ln.findIndex(p => p[0] === r && p[1] === c); if (i < 0) continue;
    for (const dir of [-1, 1]) { const ray = []; for (let j = i + dir; j >= 0 && j < 3; j += dir) ray.push(ln[j]); if (ray.length) out.push(ray); }
  }
  return out;
}
function orthRays(r, c) {
  return [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dr, dc]) => { const ray = []; for (let y = r + dr, x = c + dc; inB(y, x); y += dr, x += dc) ray.push([y, x]); return ray; });
}
function refPseudo(b, side) {
  const out = [];
  const at = (r, c) => b[sq(r, c)];
  for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
    const v = b[sq(r, c)] * side; if (v <= 0) continue;
    const add = (y, x) => { if (inB(y, x) && at(y, x) * side <= 0) out.push(mv(sq(r, c), sq(y, x))); };
    const rays = orthRays(r, c).concat(diagRays(r, c));
    if (v === CHA) {
      for (const ray of rays) for (const [y, x] of ray) { add(y, x); if (at(y, x)) break; }
    } else if (v === CANNON) {
      for (const ray of rays) {
        let i = 0; while (i < ray.length && !at(...ray[i])) i++;
        if (i >= ray.length || Math.abs(at(...ray[i])) === CANNON) continue;
        for (i++; i < ray.length; i++) {
          const [y, x] = ray[i], o = at(y, x);
          if (!o) { add(y, x); continue; }
          if (Math.abs(o) !== CANNON) add(y, x);
          break;
        }
      }
    } else if (v === HORSE) {
      for (const [dr, dc] of [[-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2]]) {
        const lr = Math.abs(dr) === 2 ? Math.sign(dr) : 0, lc = Math.abs(dc) === 2 ? Math.sign(dc) : 0;
        if (!inB(r + lr, c + lc) || at(r + lr, c + lc)) continue;
        add(r + dr, c + dc);
      }
    } else if (v === ELE) {
      for (const [dr, dc] of [[-3, -2], [-3, 2], [3, -2], [3, 2], [-2, -3], [-2, 3], [2, -3], [2, 3]]) {
        let legs;
        if (Math.abs(dr) === 3) legs = [[Math.sign(dr), 0], [2 * Math.sign(dr), Math.sign(dc)]];
        else legs = [[0, Math.sign(dc)], [Math.sign(dr), 2 * Math.sign(dc)]];
        if (legs.some(([a, c2]) => !inB(r + a, c + c2) || at(r + a, c + c2))) continue;
        add(r + dr, c + dc);
      }
    } else if (v === GUARD || v === KING) {
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (palaceOf(r + dr, c + dc) === side && inB(r + dr, c + dc)) add(r + dr, c + dc);
      for (const ray of diagRays(r, c)) { const [y, x] = ray[0]; add(y, x); }
    } else { // pawn
      const f = -side;
      add(r + f, c);
      add(r, c - 1); add(r, c + 1);
      for (const ray of diagRays(r, c)) { const [y, x] = ray[0]; if (y === r + f) add(y, x); }
    }
  }
  return out;
}
function refLegal(b, side, bik) {
  const res = [];
  for (const m of refPseudo(b, side)) {
    const n = E.apply(b, m);
    let k = -1; for (let s = 0; s < 90; s++) if (n[s] === side * KING) k = s;
    if (refPseudo(n, -side).some(x => x % 90 === k)) continue;
    if (bik === 'ban' && E.facing(n)) continue;
    res.push(m);
  }
  return res.sort((a, c) => a - c);
}

// ---------- start positions and perft-style counts ----------
t('start position piece counts for every 차림', () => {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const b = E.newBoard(i, j), cnt = {};
    for (const v of b) if (v) cnt[v] = (cnt[v] || 0) + 1;
    for (const s of [1, -1]) {
      assert.equal(cnt[s * KING], 1); assert.equal(cnt[s * GUARD], 2); assert.equal(cnt[s * CHA], 2); assert.equal(cnt[s * CANNON], 2);
      assert.equal(cnt[s * HORSE], 2); assert.equal(cnt[s * ELE], 2); assert.equal(cnt[s * PAWN], 5);
    }
    const sc = E.score(b); assert.equal(sc.cho, 72); assert.equal(sc.han, 73.5);
  }
});
t('king starts inside its palace on the palace centre point (col 4, second rank) for every 차림 of both sides', () => {
  const inPalace = (s, side) => palaceOf((s / 9) | 0, s % 9) === side;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const b = E.newBoard(i, j);
    const kc = sq(8, 4), hk = sq(1, 4);
    assert.equal(b[kc], KING, `초 king on (8,4) for ${E.ARR[i]}/${E.ARR[j]}`);
    assert.equal(b[hk], -KING, `한 king on (1,4) for ${E.ARR[i]}/${E.ARR[j]}`);
    assert.ok(inPalace(kc, 1) && inPalace(hk, -1), 'both kings inside their own palace');
    // 사 on the two palace corners of the home rank
    assert.equal(b[sq(9, 3)], GUARD); assert.equal(b[sq(9, 5)], GUARD);
    assert.equal(b[sq(0, 3)], -GUARD); assert.equal(b[sq(0, 5)], -GUARD);
  }
});
t('차림 layouts: 마상마상 / 상마상마 / 마상상마 / 상마마상 (own left to right)', () => {
  const row = (b, r, cols) => cols.map(c => Math.abs(b[sq(r, c)]));
  const names = [[HORSE, ELE, HORSE, ELE], [ELE, HORSE, ELE, HORSE], [HORSE, ELE, ELE, HORSE], [ELE, HORSE, HORSE, ELE]];
  for (let i = 0; i < 4; i++) {
    const b = E.newBoard(i, i);
    assert.deepEqual(row(b, 9, [1, 2, 6, 7]), names[i]);
    assert.deepEqual(row(b, 0, [7, 6, 2, 1]), names[i]);   // 한 reads from its own left (right side of the screen)
  }
});
t('perft(1) from the start: 31 for 마상마상 (hand count: 마 3, 상 1, 차 4, 궁·사 5, 졸 13, 포 0)', () => assert.equal(E.legal(E.newBoard(0, 0), 1, 'draw').length, 31));
t('perft(1)/perft(2) agree with the reference for all 16 차림 pairs; counts are mirror-symmetric', () => {
  const table = {};
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const b = E.newBoard(i, j), l1 = E.legal(b, 1, 'draw');
    assert.deepEqual(l1.slice().sort((a, c) => a - c), refLegal(b, 1, 'draw'));
    let p2 = 0;
    for (const m of l1) { const b2 = E.apply(b, m), l2 = E.legal(b2, -1, 'draw'); assert.deepEqual(l2.slice().sort((a, c) => a - c), refLegal(b2, -1, 'draw')); p2 += l2.length; }
    table[`${E.ARR[i]}/${E.ARR[j]}`] = [l1.length, p2];
  }
  // mirrored match-ups (same arrangement on both sides) give the same first-move count for 초 and 한
  for (let i = 0; i < 4; i++) {
    const b = E.newBoard(i, i), b2 = E.apply(b, E.legal(b, 1, 'draw')[0]);
    void b2;
    assert.equal(E.legal(b, 1, 'draw').length, E.legal(b, -1, 'draw').length);
  }
  console.log('  perft(1), perft(2) per 차림 (초/한):', JSON.stringify(table));
  // perft(3): engine and reference counts match (the third ply is where 포 / 차 lines open up)
  const perft = (b, side, d, gen) => { if (d === 0) return 1; let n = 0; for (const m of gen(b, side)) n += perft(E.apply(b, m), -side, d - 1, gen); return n; };
  for (const [i, j] of [[0, 0], [3, 2], [1, 3]]) {
    const b = E.newBoard(i, j);
    const a = perft(b, 1, 3, (x, s) => E.legal(x, s, 'draw')), r = perft(b, 1, 3, (x, s) => refLegal(x, s, 'draw'));
    assert.equal(a, r); console.log(`  perft(3) ${E.ARR[i]}/${E.ARR[j]} = ${a}`);
  }
});

// ---------- per piece movement ----------
t('차 slides in lines, stops at/captures the first piece, uses palace diagonals', () => {
  let b = bare(); put(b, CHA, 5, 0); put(b, PAWN, 5, 3); put(b, -PAWN, 2, 0);
  const d = dests(b, 1, sq(5, 0));
  assert.ok(d.includes(sq(5, 1)) && d.includes(sq(5, 2)) && !d.includes(sq(5, 3)) && !d.includes(sq(5, 4)));   // own piece blocks
  assert.ok(d.includes(sq(2, 0)) && !d.includes(sq(1, 0)));                                                    // captures, no pass-through
  // diagonal in the palace: from corner through the centre to the other corner
  b = bare(); put(b, CHA, 7, 3);   // 초 궁 at (8,4) is the centre: blocked
  assert.ok(!dests(b, 1, sq(7, 3)).includes(sq(9, 5)));
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, CHA, 7, 5);
  const dd = dests(b, 1, sq(7, 5));
  assert.ok(dd.includes(sq(8, 4)) && dd.includes(sq(9, 3)), 'chariot rides the palace diagonal');
  // outside the palace there are no diagonals
  b = bare(); put(b, CHA, 4, 4);
  assert.ok(!dests(b, 1, sq(4, 4)).includes(sq(3, 5)));
});
t('포 must jump exactly one non-포 piece; cannot jump or capture 포', () => {
  let b = bare(); put(b, CANNON, 5, 0);
  assert.deepEqual(dests(b, 1, sq(5, 0)), [], 'a cannon with nothing to jump cannot move');
  put(b, PAWN, 5, 3);   // screen
  assert.deepEqual(dests(b, 1, sq(5, 0)), S([[5, 4], [5, 5], [5, 6], [5, 7], [5, 8]]));
  put(b, -PAWN, 5, 6);  // second piece: capturable, stops the slide
  assert.deepEqual(dests(b, 1, sq(5, 0)), S([[5, 4], [5, 5], [5, 6]]));
  // cannot use a cannon as the screen
  b = bare(); put(b, CANNON, 5, 0); put(b, -CANNON, 5, 3);
  assert.deepEqual(dests(b, 1, sq(5, 0)), []);
  // cannot capture a cannon
  b = bare(); put(b, CANNON, 5, 0); put(b, PAWN, 5, 2); put(b, -CANNON, 5, 5);
  assert.ok(!dests(b, 1, sq(5, 0)).includes(sq(5, 5)));
  assert.ok(dests(b, 1, sq(5, 0)).includes(sq(5, 4)));
  // can capture a non-cannon beyond the screen, cannot take two pieces
  b = bare(); put(b, CANNON, 5, 0); put(b, PAWN, 5, 2); put(b, -CHA, 5, 5); put(b, -PAWN, 5, 7);
  const d = dests(b, 1, sq(5, 0));
  assert.deepEqual(d, S([[5, 3], [5, 4], [5, 5]]));
  // a cannon jumps over an enemy piece too (and a cannon-owned piece is a legal screen)
  b = bare(); put(b, CANNON, 5, 0); put(b, -PAWN, 5, 2);
  assert.ok(dests(b, 1, sq(5, 0)).includes(sq(5, 8)));
  // palace diagonal: corner -> over the centre piece -> opposite corner; from the centre there is nothing to jump
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, CANNON, 7, 3); put(b, PAWN, 8, 4);
  assert.ok(dests(b, 1, sq(7, 3)).includes(sq(9, 5)));
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, CANNON, 8, 4); put(b, PAWN, 9, 3);
  assert.ok(!dests(b, 1, sq(8, 4)).includes(sq(9, 3)));
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, CANNON, 7, 3); put(b, -CANNON, 8, 4);
  assert.ok(!dests(b, 1, sq(7, 3)).includes(sq(9, 5)), 'cannon on the centre cannot be jumped');
});
t('마 steps one orthogonal then one diagonal; blocked by a piece on the first step', () => {
  let b = bare(); put(b, HORSE, 5, 4);
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[3, 3], [3, 5], [7, 3], [7, 5], [4, 2], [4, 6], [6, 2], [6, 6]]));
  put(b, -PAWN, 4, 4);   // blocks upward
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[7, 3], [7, 5], [4, 2], [4, 6], [6, 2], [6, 6]]));
  put(b, PAWN, 5, 5);    // blocks right
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[7, 3], [7, 5], [4, 2], [6, 2]]));
});
t('상 steps one orthogonal then two diagonal; blocked on either intermediate point', () => {
  let b = bare(); put(b, ELE, 5, 4);
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[2, 2], [2, 6], [8, 2], [8, 6], [3, 1], [3, 7], [7, 1], [7, 7]]));
  put(b, PAWN, 4, 4);    // first step (up) blocked
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[8, 2], [8, 6], [3, 1], [3, 7], [7, 1], [7, 7]]));
  put(b, PAWN, 7, 3);   // second point of the down-left path
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[8, 6], [3, 1], [3, 7], [7, 1], [7, 7]]));
  put(b, -PAWN, 3, 7);
  assert.ok(dests(b, 1, sq(5, 4)).includes(sq(3, 7)), 'landing on an enemy piece captures it');
});
t('졸/병 move forward or sideways, never back; diagonally forward inside the enemy palace', () => {
  let b = bare(); put(b, PAWN, 5, 4);
  assert.deepEqual(dests(b, 1, sq(5, 4)), S([[4, 4], [5, 3], [5, 5]]));
  put(b, -PAWN, 5, 0);
  assert.deepEqual(dests(b, -1, sq(5, 0)), S([[6, 0], [5, 1]]));
  b = bare(); put(b, PAWN, 2, 3);   // inside the 한 palace, on a corner: forward diagonal to the centre (1,4)
  assert.ok(dests(b, 1, sq(2, 3)).includes(sq(1, 4)) && dests(b, 1, sq(2, 3)).includes(sq(1, 3)));
  assert.ok(!dests(b, 1, sq(2, 3)).includes(sq(3, 4)));
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, PAWN, 1, 4);   // on the centre of the 한 palace
  assert.deepEqual(dests(b, 1, sq(1, 4)), S([[0, 3], [0, 4], [0, 5], [1, 3], [1, 5]]), 'forward, sideways, both forward diagonals');
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, -PAWN, 7, 3);   // 병 entering the 초 palace diagonally
  assert.ok(dests(b, -1, sq(7, 3)).includes(sq(8, 4)));
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 0, 3); put(b, PAWN, 8, 4);   // a 졸 in its own palace is not special (forward only)
  assert.ok(!dests(b, 1, sq(8, 4)).includes(sq(9, 3)));
});
t('궁/사 stay in the palace, one step on lines and diagonals', () => {
  let b = empty(); put(b, KING, 8, 4); put(b, -KING, 1, 3);
  assert.deepEqual(dests(b, 1, sq(8, 4)), S([[7, 3], [7, 4], [7, 5], [8, 3], [8, 5], [9, 3], [9, 4], [9, 5]]));
  b = empty(); put(b, KING, 9, 4); put(b, -KING, 1, 3); put(b, GUARD, 7, 5);
  const d = dests(b, 1, sq(7, 5));
  assert.deepEqual(d, S([[7, 4], [8, 5], [8, 4]]));
  b = empty(); put(b, KING, 9, 5); put(b, -KING, 1, 3); put(b, GUARD, 9, 3);   // (9,3)-(8,3) and diagonal (8,4) only
  assert.deepEqual(dests(b, 1, sq(9, 3)), S([[8, 3], [9, 4], [8, 4]]));
  // corner -> adjacent orthogonal cells are not diagonal moves out of the line
  b = empty(); put(b, KING, 8, 3); put(b, -KING, 1, 3); put(b, GUARD, 8, 4);
  assert.equal(dests(b, 1, sq(8, 4)).length, 7 + 0 - 0 - 0, 'centre has 8 neighbours minus the king-occupied one');
});

// ---------- check, checkmate, 장군 / 멍군 ----------
t('장군 by 차, 포 (needs a screen), 마 (leg), 상, 졸', () => {
  let b = bare(); put(b, -CHA, 8, 0);
  assert.equal(E.inCheck(b, 1), true);
  put(b, PAWN, 8, 2); assert.equal(E.inCheck(b, 1), false, 'blocked chariot');
  b = bare(); put(b, -CANNON, 8, 0); assert.equal(E.inCheck(b, 1), false, 'cannon without screen');
  put(b, PAWN, 8, 2); assert.equal(E.inCheck(b, 1), true, 'cannon with one screen');
  put(b, PAWN, 8, 3); assert.equal(E.inCheck(b, 1), false, 'two screens');
  b = bare(); put(b, -CANNON, 8, 0); put(b, -PAWN, 8, 2); assert.equal(E.inCheck(b, 1), true, 'screen may be an enemy-of-cannon piece (its own side)');
  b = bare(); put(b, -CANNON, 8, 0); put(b, CANNON, 8, 2); assert.equal(E.inCheck(b, 1), false, 'a cannon cannot be the screen');
  b = bare(); put(b, -HORSE, 6, 3);   // (6,3) -> leg (7,3)?? horse at (6,3): up-down: leg (7,3) then (8,4)
  assert.equal(E.inCheck(b, 1), true);
  put(b, PAWN, 7, 3); assert.equal(E.inCheck(b, 1), false, 'horse leg blocked');
  b = bare(); put(b, -ELE, 5, 2);   // (5,2): down 1 (6,2), diag (7,3), diag (8,4)
  assert.equal(E.inCheck(b, 1), true);
  put(b, PAWN, 7, 3); assert.equal(E.inCheck(b, 1), false, 'elephant leg blocked');
  b = bare(); put(b, -PAWN, 8, 3); assert.equal(E.inCheck(b, 1), true, 'sideways pawn');
  b = bare(); put(b, -PAWN, 7, 4); assert.equal(E.inCheck(b, 1), true, '병 attacks forward (down)');
  b = bare(); put(b, -PAWN, 9, 4); assert.equal(E.inCheck(b, 1), false, 'pawn does not attack backwards');
  b = bare(); put(b, -CHA, 7, 3); assert.equal(E.inCheck(b, 1), true, 'diagonal chariot through the palace');
});
t('moves that leave the own 궁 in check are illegal; pins', () => {
  let b = bare(); put(b, -CHA, 8, 0); put(b, CHA, 8, 2);   // own chariot pinned on the row
  const d = dests(b, 1, sq(8, 2));
  assert.ok(d.every(x => ((x / 9) | 0) === 8), 'pinned piece may only move along the pin');
  assert.ok(d.includes(sq(8, 0)) && d.includes(sq(8, 3)));
  // in check: only evasions
  b = bare(); put(b, -CHA, 8, 0); put(b, CHA, 5, 5);
  const all = E.legal(b, 1, 'draw');
  assert.ok(all.every(m => { const n = E.apply(b, m); return !E.inCheck(n, 1); }));
  assert.ok(all.some(m => m === mv(sq(5, 5), sq(8, 5))) === false);   // (8,5) is behind the king: does not block
});
t('checkmate ends the game; stalemate is a pass, not a loss', () => {
  let b = empty(); put(b, KING, 9, 4); put(b, -KING, 1, 3); put(b, -CHA, 9, 0); put(b, -CHA, 8, 8);
  assert.equal(E.inCheck(b, 1), true);
  assert.equal(E.legal(b, 1, 'draw').length, 0);
  assert.deepEqual({ ...E.outcome(b, 1, { ply: 10, passes: 0, bik: 'draw' }) }, { over: true, winner: -1, reason: 'mate' });
  b = empty(); put(b, KING, 9, 3); put(b, -KING, 0, 5); put(b, -CHA, 7, 4); put(b, -CHA, 8, 8);
  assert.equal(E.inCheck(b, 1), false);
  assert.equal(E.legal(b, 1, 'draw').length, 0);
  const o = E.outcome(b, 1, { ply: 10, passes: 0, bik: 'draw' });
  assert.equal(o.over, false); assert.equal(o.mustPass, true);
  // a stalemated side is not mated, and may pass; two consecutive passes end the game by score
  const o2 = E.outcome(b, 1, { ply: 10, passes: 2, bik: 'draw' });
  assert.equal(o2.over, true); assert.equal(o2.reason, 'pass');
});
t('the position is a check even while the checking line is the only evasion path (멍군: capture the checker)', () => {
  let b = bare(); put(b, -CHA, 8, 0); put(b, CHA, 5, 0);
  const ms = E.legal(b, 1, 'draw').filter(m => !E.inCheck(E.apply(b, m), 1));
  assert.ok(ms.some(m => m === mv(sq(5, 0), sq(8, 0))), 'capturing the checker answers the check');
  assert.ok(ms.some(m => m === mv(sq(8, 4), sq(7, 4))), 'king steps out of the line');
  assert.ok(!ms.some(m => m === mv(sq(8, 4), sq(8, 3))), 'but not along the line');
});

// ---------- 빅장 and the move limit ----------
t('빅장: kings facing with nothing between', () => {
  let b = empty(); put(b, KING, 8, 4); put(b, -KING, 1, 4);
  assert.equal(E.facing(b), true);
  put(b, PAWN, 5, 4); assert.equal(E.facing(b), false);
  b = empty(); put(b, KING, 8, 4); put(b, -KING, 1, 3); assert.equal(E.facing(b), false);
  // draw mode: the position after the move that creates it is a draw
  b = empty(); put(b, KING, 8, 4); put(b, -KING, 1, 4); put(b, CHA, 6, 0);
  assert.deepEqual({ ...E.outcome(b, 1, { ply: 5, passes: 0, bik: 'draw' }) }, { over: true, winner: 0, reason: 'bikjang' });
  // ban mode: the move that would uncover the facing is illegal, and a facing position is never reached
  b = empty(); put(b, KING, 8, 4); put(b, -KING, 1, 4); put(b, CHA, 5, 4);
  const m = mv(sq(5, 4), sq(5, 0));   // chariot leaves the file: kings would face
  assert.ok(E.legal(b, 1, 'draw').includes(m), 'allowed when 빅장 is a draw');
  assert.ok(!E.legal(b, 1, 'ban').includes(m), 'forbidden when 빅장 is banned');
  // a move may also stay legal by blocking: only moves along the file keep the screen
  assert.ok(E.legal(b, 1, 'ban').includes(mv(sq(5, 4), sq(4, 4))));
});
t('move limit ends the game on points: 초 72 vs 한 73.5 (덤)', () => {
  const b = E.newBoard(0, 0);
  const o = E.outcome(b, 1, { ply: E.LIMIT, passes: 0, bik: 'draw' });
  assert.equal(o.over, true); assert.equal(o.reason, 'limit'); assert.equal(o.winner, -1); assert.equal(o.cho, 72); assert.equal(o.han, 73.5);
  // 초 wins by taking one 졸 (2 points): 72 vs 71.5
  const b2 = Int8Array.from(b); b2[sq(3, 0)] = 0;
  const o2 = E.outcome(b2, 1, { ply: E.LIMIT, passes: 0, bik: 'draw' });
  assert.equal(o2.winner, 1); assert.equal(o2.han, 71.5);
  assert.equal(E.outcome(b, 1, { ply: E.LIMIT - 1, passes: 0, bik: 'draw' }).over, false);
});

// ---------- random self-play against the reference ----------
t('generator == reference over 40 random games (both 빅장 modes), search never returns an illegal move', () => {
  let seed = 12345; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let positions = 0;
  for (let g = 0; g < 40; g++) {
    const bik = g % 2 ? 'ban' : 'draw';
    let b = E.newBoard(rnd(4), rnd(4)), side = 1, passes = 0;
    for (let ply = 0; ply < 160; ply++) {
      const l = E.legal(b, side, bik).slice().sort((x, y) => x - y), r = refLegal(b, side, bik);
      assert.deepEqual(l, r, `game ${g} ply ${ply}`); positions++;
      if (E.outcome(b, side, { ply, passes, bik }).over) break;
      if (!l.length) { passes++; side = -side; continue; }
      passes = 0;
      let m = l[rnd(l.length)];
      if (ply % 10 === 3) { const s = E.search(b, side, { time: 30, maxDepth: 2, bik }); assert.ok(l.includes(s.move), 'search move legal'); m = s.move; }
      b = E.apply(b, m); side = -side;
    }
  }
  console.log('  compared', positions, 'positions with the reference');
});
t('AI finds a mate in one', () => {
  const b = empty(); put(b, KING, 9, 4); put(b, -KING, 1, 3); put(b, -CHA, 8, 8); put(b, -CHA, 5, 0);
  // 한 to move: 차 (5,0) -> (9,0) gives check and mate (row 8 covered by the other chariot)
  const s = E.search(b, -1, { time: 500, maxDepth: 4, bik: 'draw' });
  const n = E.apply(b, s.move);
  assert.equal(E.outcome(n, 1, { ply: 3, passes: 0, bik: 'draw' }).reason, 'mate');
});
t('AI takes a free chariot and does not hang its own', () => {
  const b = bare(); put(b, -CHA, 4, 4); put(b, CHA, 4, 0); put(b, -KING, 1, 3);
  const s = E.search(b, 1, { time: 300, maxDepth: 3, bik: 'draw' });
  assert.equal(s.move, mv(sq(4, 0), sq(4, 4)));
});
t('forced pass: search reports PASS when there is no legal move', () => {
  const b = empty(); put(b, KING, 9, 3); put(b, -KING, 0, 5); put(b, -CHA, 7, 4); put(b, -CHA, 8, 8);
  const s = E.search(b, 1, { time: 100, maxDepth: 2, bik: 'draw' });
  assert.equal(s.pass, true); assert.equal(s.move, E.PASS);
});

console.log(`${passed} tests passed`);
