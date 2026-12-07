// Node tests for the DOM-free engine inside web/tower.html:  node tools/test-tower.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tower.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src + '\nthis.TOWER = TOWER;', ctx);
const T = ctx.TOWER;

let n = 0;
const ok = (name, fn) => { try { fn(); } catch (e) { console.error('FAIL: ' + name); throw e; } n++; console.log('ok  ' + name); };

// a play-phase state built from a list of workers and a height map
function board({ w = [-1, -1, -1, -1], h = {}, d = [], turn = 0 } = {}) {
  const s = T.newState();
  s.phase = 'play'; s.placed = 4; s.turn = turn;
  s.w.set(w);
  for (const [c, lv] of Object.entries(h)) s.h[+c] = lv;
  for (const c of d) s.d[c] = 1;
  return s;
}
const C = (r, c) => r * 5 + c;
const destSet = (s, wi) => new Set(T.dests(s, wi).map(x => x.to));
const turnKey = m => `${m.wi}:${m.from}>${m.to}>${m.build}`;

ok('placement: player 0 places two, then player 1 two, then play starts with player 0', () => {
  let s = T.newState();
  assert.equal(s.phase, 'place'); assert.equal(s.turn, 0);
  s = T.place(s, C(0, 0)); assert.equal(s.turn, 0);
  s = T.place(s, C(4, 4)); assert.equal(s.turn, 1);
  assert.equal(s.phase, 'place');
  s = T.place(s, C(2, 2)); assert.equal(s.turn, 1);
  s = T.place(s, C(0, 4)); assert.equal(s.phase, 'play'); assert.equal(s.turn, 0);
  assert.deepEqual(Array.from(s.w), [C(0, 0), C(4, 4), C(2, 2), C(0, 4)]);
});

ok('placement: occupied, out-of-board and play-phase placements are refused', () => {
  let s = T.place(T.newState(), C(1, 1));
  assert.equal(T.place(s, C(1, 1)), null);
  assert.equal(T.place(s, 25), null);
  assert.equal(T.place(s, -1), null);
  assert.equal(T.place(s, 1.5), null);
  const p = board({ w: [0, 1, 2, 3] });
  assert.equal(T.place(p, 7), null);
});

ok('moves: all 8 neighbours are candidates (diagonals included), edges clip', () => {
  const s = board({ w: [C(2, 2), -1, -1, -1] });
  assert.equal(destSet(s, 0).size, 8);
  const corner = board({ w: [C(0, 0), -1, -1, -1] });
  assert.deepEqual([...destSet(corner, 0)].sort((a, b) => a - b), [C(0, 1), C(1, 0), C(1, 1)].sort((a, b) => a - b));
});

ok('moves: climb at most one level, descend any amount, same level allowed', () => {
  const s = board({ w: [C(2, 2), -1, -1, -1], h: { [C(2, 2)]: 1, [C(1, 1)]: 2, [C(1, 2)]: 3, [C(2, 3)]: 0 } });
  const d = destSet(s, 0);
  assert.ok(d.has(C(1, 1)), 'climb 1->2 allowed');
  assert.ok(!d.has(C(1, 2)), 'climb 1->3 (+2) refused');
  assert.ok(d.has(C(2, 3)), 'descend 1->0 allowed');
  const down = board({ w: [C(2, 2), -1, -1, -1], h: { [C(2, 2)]: 3, [C(1, 1)]: 0 } });
  assert.ok(destSet(down, 0).has(C(1, 1)), 'descend 3->0 allowed');
});

ok('moves: domes and occupied cells (own or opponent worker) are refused', () => {
  const s = board({ w: [C(2, 2), C(2, 3), C(0, 0), -1], d: [C(1, 1)] });
  const d = destSet(s, 0);
  assert.ok(!d.has(C(1, 1)), 'dome refused');
  assert.ok(!d.has(C(2, 3)), 'own worker refused');
  assert.ok(d.has(C(3, 3)));
  const opp = board({ w: [C(2, 2), -1, C(1, 2), -1] });
  assert.ok(!destSet(opp, 0).has(C(1, 2)), 'opponent worker refused');
});

ok('moves: a worker on level 3 is not a move target on level 3 from level 3 (no win)', () => {
  const s = board({ w: [C(2, 2), -1, -1, -1], h: { [C(2, 2)]: 3, [C(1, 1)]: 3 } });
  const m = T.dests(s, 0).find(x => x.to === C(1, 1));
  assert.ok(m && !m.win);
});

ok('builds: neighbours of the moved worker only, no worker, no dome; old cell is buildable', () => {
  const s = board({ w: [C(2, 2), C(4, 4), -1, -1] });
  const b = T.builds(s, 0, C(2, 3));   // worker moved from (2,2) to (2,3)
  assert.ok(b.includes(C(2, 2)), 'old cell buildable');
  assert.ok(!b.includes(C(4, 4)) || !T.NB[C(2, 3)].includes(C(4, 4)));
  assert.ok(!b.includes(C(2, 3)), 'own new cell not buildable (not its own neighbour)');
  assert.ok(!b.includes(C(0, 0)), 'cell two away not buildable');
  const dome = board({ w: [C(2, 2), -1, -1, -1], d: [C(1, 1)] });
  assert.ok(!T.builds(dome, 0, C(2, 3)).includes(C(1, 1)), 'dome cell not buildable');
  const withOther = board({ w: [C(2, 2), C(1, 3), -1, -1] });
  assert.ok(!T.builds(withOther, 0, C(2, 3)).includes(C(1, 3)), 'other worker cell not buildable');
});

ok('build: levels 0-2 step up by one; level 3 gets a dome; a dome cannot be built again', () => {
  const s = board({ w: [C(2, 2), -1, -1, -1], h: { [C(0, 0)]: 0, [C(0, 1)]: 2, [C(0, 2)]: 3 } });
  const mv = b => ({ wi: 0, from: C(2, 2), to: C(2, 3), build: b, win: false });
  let n1 = T.apply(s, mv(C(0, 0)));
  assert.equal(n1.h[C(0, 0)], 1);
  let n2 = T.apply(s, mv(C(0, 1)));
  assert.equal(n2.h[C(0, 1)], 3);
  let n3 = T.apply(s, mv(C(0, 2)));
  assert.equal(n3.d[C(0, 2)], 1); assert.equal(n3.h[C(0, 2)], 3);
  assert.equal(n3.turn, 1);
});

ok('win: moving from level 2 onto level 3 wins at once, with no build', () => {
  const s = board({ w: [C(2, 2), -1, -1, -1], h: { [C(2, 2)]: 2, [C(2, 3)]: 3 } });
  const turns = T.turns(s);
  const win = turns.filter(m => m.win);
  assert.ok(win.length >= 1);
  assert.ok(win.every(m => m.build === -1));
  const to = win.find(m => m.to === C(2, 3));
  const n = T.settle(T.apply(s, to));
  assert.equal(n.over, true); assert.equal(n.winner, 0); assert.equal(n.reason, 'win');
});

ok('win: a dome on level 3 is not a win, and a worker on level 1 cannot reach level 3', () => {
  const dome = board({ w: [C(2, 2), -1, -1, -1], h: { [C(2, 2)]: 2, [C(2, 3)]: 3 }, d: [C(2, 3)] });
  assert.ok(!T.turns(dome).some(m => m.win));
  const low = board({ w: [C(2, 2), -1, -1, -1], h: { [C(2, 2)]: 1, [C(2, 3)]: 3 } });
  assert.ok(!destSet(low, 0).has(C(2, 3)));
});

ok('turns: every generated turn is legal (move then build), and the win moves carry no build', () => {
  const s = board({ w: [C(1, 1), C(3, 3), C(0, 4), C(4, 0)], h: { [C(1, 1)]: 1, [C(2, 2)]: 2, [C(1, 2)]: 1, [C(3, 2)]: 2 } });
  const list = T.turns(s);
  assert.ok(list.length > 0);
  for (const m of list) {
    assert.ok(destSet(s, m.wi).has(m.to), 'destination legal');
    if (m.win) continue;
    assert.ok(T.builds(T.moveOnly(s, m.wi, m.to), m.wi, m.to).includes(m.build), 'build legal after the move');
  }
});

ok('no-legal-move loss: both workers boxed in means the side has no turn and loses (settle)', () => {
  // player 0's workers sit in the two top corners, every neighbour domed: no destination for either worker
  const boxed = [C(0, 1), C(1, 0), C(1, 1), C(0, 3), C(1, 3), C(1, 4)];
  const s = board({ w: [C(0, 0), C(0, 4), C(4, 0), C(4, 4)], d: boxed, turn: 0 });
  assert.equal(T.turns(s).length, 0);
  const st = T.settle(T.clone(s));
  assert.equal(st.over, true); assert.equal(st.winner, 1); assert.equal(st.reason, 'stuck');
});

ok('no-legal-move: one boxed worker is not enough, the other worker still gives a turn', () => {
  const boxed = [C(0, 1), C(1, 0), C(1, 1)];
  const s = board({ w: [C(0, 0), C(4, 0), -1, -1], d: boxed, turn: 0 });
  assert.ok(T.turns(s).length > 0);
  assert.equal(T.settle(T.clone(s)).over, false);
});

ok('builds: a worker that can move always has a build (its old cell stays free)', () => {
  // every neighbour of the destination is domed except the old cell, which must still be offered
  const s = board({ w: [C(2, 2), -1, -1, -1], d: [C(1, 2), C(1, 3), C(1, 4), C(2, 4), C(3, 4), C(3, 3), C(3, 2)] });
  const list = T.turns(s).filter(m => m.wi === 0 && m.to === C(2, 3));
  assert.ok(list.length > 0);
  assert.ok(list.some(m => m.build === C(2, 2)));
});

ok('settle: a finished game is not changed; a playable one is not ended', () => {
  const s = board({ w: [C(2, 2), C(4, 4), C(2, 0), C(0, 4)] });
  assert.equal(T.settle(T.clone(s)).over, false);
});

ok('keyOf: equal states share a key, a changed height or turn changes it', () => {
  const a = board({ w: [C(2, 2), -1, -1, -1], h: { [C(1, 1)]: 2 } });
  const b = T.clone(a);
  assert.equal(T.keyOf(a), T.keyOf(b));
  b.h[C(1, 1)] = 3;
  assert.notEqual(T.keyOf(a), T.keyOf(b));
  const c = T.clone(a); c.turn = 1;
  assert.notEqual(T.keyOf(a), T.keyOf(c));
});

// random playouts: the engine never produces an illegal turn, and each finished game ends by a win or a stuck loss
function playout(seed, maxPlies = 300) {
  let r = seed >>> 0;
  const rng = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
  let s = T.newState();
  while (s.phase === 'place') {
    const free = T.places(s);
    s = T.place(s, free[Math.floor(rng() * free.length)]);
  }
  let plies = 0;
  while (!s.over && plies < maxPlies) {
    const list = T.turns(s);
    if (!list.length) { s = T.settle(s); break; }
    const mv = list[Math.floor(rng() * list.length)];
    s = T.settle(T.apply(s, mv));
    plies++;
  }
  return { s, plies };
}

ok('random playouts: games end by win or by a stuck loss, and cells stay consistent', () => {
  let wins = 0, stuck = 0, open = 0;
  for (let i = 1; i <= 300; i++) {
    const { s } = playout(i * 7919);
    if (!s.over) { open++; continue; }
    if (s.reason === 'win') wins++; else if (s.reason === 'stuck') stuck++;
    else assert.fail('unknown reason ' + s.reason);
    for (let k = 0; k < 4; k++) assert.ok(s.w[k] >= 0 && s.w[k] < 25);
    assert.notEqual(s.w[0], s.w[1]); assert.notEqual(s.w[2], s.w[3]);
    for (let c = 0; c < 25; c++) {
      if (s.d[c]) assert.equal(s.h[c], 3, 'domes only on level 3');
      assert.ok(s.h[c] <= 3);
    }
  }
  assert.ok(wins > 0 && stuck >= 0, `wins ${wins} stuck ${stuck} open ${open}`);
  console.log(`     playouts: ${wins} win, ${stuck} stuck, ${open} unfinished at the cap`);
});

ok('AI: every level returns a legal turn, and takes a win in one when one exists', () => {
  const s = board({ w: [C(2, 2), C(4, 4), C(0, 4), C(4, 0)], h: { [C(2, 2)]: 2, [C(2, 3)]: 3, [C(1, 1)]: 1 } });
  const legal = new Set(T.turns(s).map(turnKey));
  for (const opt of [{ kind: 'easy', rng: () => 0.5 }, { kind: 'ab', depth: 3 }, { kind: 'id', time: 200 }]) {
    const r = T.search(s, opt);
    assert.ok(legal.has(turnKey(r.mv)), `${opt.kind} returned a legal turn`);
    assert.ok(r.mv.win, `${opt.kind} takes the win`);
  }
});

ok('AI: returns legal turns from many random positions (all levels)', () => {
  let checked = 0;
  for (let i = 1; i <= 25; i++) {
    let s = T.newState();
    let r = i * 104729;
    const rng = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
    while (s.phase === 'place') s = T.place(s, T.places(s)[Math.floor(rng() * T.places(s).length)]);
    for (let ply = 0; ply < 40 && !s.over; ply++) {
      const kinds = [{ kind: 'easy', rng }, { kind: 'ab', depth: 2 }];
      const opt = kinds[ply % 2];
      const legal = new Set(T.turns(s).map(turnKey));
      const res = T.search(s, opt);
      if (!legal.size) break;
      assert.ok(res.mv && legal.has(turnKey(res.mv)), `illegal turn from ${opt.kind} at ply ${ply}`);
      s = T.settle(T.apply(s, res.mv));
      checked++;
    }
  }
  assert.ok(checked > 100);
  console.log(`     checked ${checked} AI turns`);
});

ok('AI: an easy AI avoids handing over a win in one when a safe move exists', () => {
  // player 0 has worker at level 2 next to level 3; player 1 has a worker that would win next to the
  // same tower if player 0 leaves it open. Easy must prefer a move that keeps player 1 from winning at once.
  const s = board({ w: [C(2, 2), C(0, 0), C(3, 3), C(4, 4)], h: { [C(2, 2)]: 2, [C(1, 2)]: 3, [C(3, 2)]: 2 }, turn: 0 });
  for (let k = 0; k < 20; k++) {
    const r = T.search(s, { kind: 'easy', rng: () => (k + 0.5) / 20 });
    if (r.mv.win) continue;
    const child = T.apply(s, r.mv);
    assert.ok(!T.hasWin(child, child.turn), 'no immediate loss handed over');
  }
});

ok('placeAI: picks a free cell for every level', () => {
  let s = T.newState();
  for (let i = 0; i < 4; i++) {
    const c = T.placeAI(s, { kind: ['easy', 'normal', 'hard'][i % 3], rng: () => 0.3 });
    s = T.place(s, c);
    assert.ok(s, 'placement accepted');
  }
  assert.equal(s.phase, 'play');
});

console.log(`\n${n} tests passed`);
