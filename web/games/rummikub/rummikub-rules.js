// Rummikub (루미큐브) on the card table: 106 tiles for 2-4 players, 160 for 5 and 6 (a third of every tile and four jokers, as in the big box), 14 tiles each. No page and no clock in here (as gostop-rules.js): a tile is known by its place j in the shuffled deck,
// G.learn(j, id) tells what lies there once everybody may see it, and G.face(j) is that face.
//   const G = Rummikub.create({ n, rounds, level }); G.begin() -> plan [[place, seat]]; G.need(), G.step(), G.turn, G.can(seat, a), G.act(seat, a), G.drawn(), G.gone(seat), G.keep(), G.restore(k)
// Moves: { k:'lay', sets: [[places], ...] } = the whole table afterwards; { k:'draw' }; { k:'pass' } only when the pile is empty; { k:'fold' }
// Tile ids: copy*52 + colour*13 + number-1 for 0..103; 104 and 105 are jokers; 106..157 the third copy, 158 and 159 its jokers. check(ids) judges one ordered set. solve() is the plain search (the engine is in wasm/rummikub-ai).
(function (root) {
'use strict';
const joker = id => id === 104 || id === 105 || id > 157, base = id => id > 157 ? id - 54 : id > 105 ? id - 106 : id, colour = id => joker(id) ? -1 : Math.floor(base(id) % 52 / 13), number = id => joker(id) ? 0 : base(id) % 13 + 1, tiles = n => n > 4 ? 160 : 106, value = id => joker(id) ? 30 : number(id);
// an ordered set: a run (rising, one colour, 13 at most) or a group (3 or 4 of one number, all colours different); a joker stands for the tile of its place
function check(faces) {
  const L = faces.length, bad = { ok: false, kind: null, points: 0 }; if (L < 3) return bad;
  const reals = []; faces.forEach((f, i) => { if (!joker(f)) reals.push([f, i]); }); if (!reals.length) return bad;
  const c0 = colour(reals[0][0]), st = number(reals[0][0]) - reals[0][1];
  if (reals.every(([f, i]) => colour(f) === c0 && number(f) - i === st) && st >= 1 && st + L - 1 <= 13) { let p = 0; for (let k = 0; k < L; k++) p += st + k; return { ok: true, kind: 'run', points: p }; }
  const nb = number(reals[0][0]);
  if (L <= 4 && reals.every(([f]) => number(f) === nb) && new Set(reals.map(([f]) => colour(f))).size === reals.length) return { ok: true, kind: 'group', points: nb*L };
  return bad;
}
const cellOf = id => colour(id)*13 + number(id) - 1;

// ---- the plain search: every set that may be laid, a depth first search over the cells of the numbers, memo, a node budget ----
// tableSets: [[ids]], rack: [ids]. melded false: the table stays as it is and only new sets from the rack count (their points, jokers as they stand, must reach 30 by the caller).
// Score: melded -> rack tiles played first, then the value of the plain rack tiles; not melded -> points first, then tiles.
function solve(tableSets, rack, melded = true, budget = 300000) {
  const tn = Array(52).fill(0), rk = Array(52).fill(0), tI = Array.from({ length: 52 }, () => []), rI = Array.from({ length: 52 }, () => []), tJ = [], rJ = [];
  if (melded) for (const s of tableSets) for (const id of s) { if (joker(id)) tJ.push(id); else { tn[cellOf(id)]++; tI[cellOf(id)].push(id); } }
  for (const id of rack) { if (joker(id)) rJ.push(id); else { rk[cellOf(id)]++; rI[cellOf(id)].push(id); } }
  let tjN = tJ.length, rjN = rJ.length, nodes = 0, cut = false; const memo = new Map();
  const cands = a => {        // sets that contain the anchor cell (a >= 0), or any set with a joker of the table (a < 0)
    const out = [], J = () => tjN + rjN, avail = c => tn[c] + rk[c] > 0;
    const push = (kind, cells, vs) => { const L = cells.length; const rec = (i, slots, jk) => {
      if (i === L) { if (a < 0 && !jk) return; out.push({ kind, slots: slots.slice() }); return; }
      const c = cells[i];
      if (avail(c)) { slots.push({ cell: c, real: true }); rec(i + 1, slots, jk); slots.pop(); }
      if (c !== a && jk < J()) { slots.push({ cell: c, real: false, v: vs[i] }); rec(i + 1, slots, jk + 1); slots.pop(); }
    }; rec(0, [], 0); };
    for (const c of a >= 0 ? [Math.floor(a/13)] : [0, 1, 2, 3]) for (let lo = 1; lo <= 13; lo++) for (let hi = lo + 2; hi <= 13; hi++) {
      if (a >= 0 && (a % 13 + 1 < lo || a % 13 + 1 > hi)) continue; const cells = [], vs = []; for (let k = lo; k <= hi; k++) { cells.push(c*13 + k - 1); vs.push(k); } push('run', cells, vs); }
    for (const k of a >= 0 ? [a % 13 + 1] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) for (let m = 1; m < 16; m++) {
      const cols = [0, 1, 2, 3].filter(c => m >> c & 1); if (cols.length < 3 || a >= 0 && !(m >> Math.floor(a/13) & 1)) continue; push('group', cols.map(c => c*13 + k - 1), cols.map(() => k)); }
    return out;
  };
  const use = cand => {       // takes the copies of a candidate; returns what is needed to put them back
    const u = [], rec = []; let cnt = 0, val = 0;
    for (const s of cand.slots) {
      if (cand.kind === 'skip') { rk[s.cell]--; u.push(['S', s.cell]); continue; }
      cnt++;
      if (s.real) { if (tn[s.cell] > 0) { tn[s.cell]--; u.push(['t', s.cell]); } else { rk[s.cell]--; u.push(['r', s.cell]); val += s.cell % 13 + 1; } }
      else if (tjN > 0) { tjN--; u.push(['T']); } else { rjN--; u.push(['R']); if (!melded) val += s.v; }
    }
    return { u, score: melded ? cnt*1000 + val : val*1000 + cnt, cand };
  };
  const back = x => { for (const [k, c] of x.u.reverse()) { if (k === 't') tn[c]++; else if (k === 'r' || k === 'S') rk[c]++; else if (k === 'T') tjN++; else if (k === 'R') rjN++; } };
  const key = () => tn.join('') + '|' + rk.join('') + '|' + tjN + rjN;
  function best() {
    if (++nodes > budget) { cut = true; return { score: -Infinity, cand: null }; }
    const kk = key(), hit = memo.get(kk); if (hit) return hit;
    let r;
    const a = tn.findIndex(x => x > 0);
    if (a >= 0) r = pick(cands(a));
    else if (tjN > 0) r = pick(cands(-1));
    else { const b = rk.findIndex(x => x > 0); if (b < 0) return { score: 0, cand: null }; const opts = cands(b); opts.push({ kind: 'skip', slots: [{ cell: b, real: true }] }); r = pick(opts); }
    if (!cut) memo.set(kk, r); return r;
  }
  function pick(opts) {
    let res = { score: -Infinity, cand: null };
    for (const cand of opts) { if (cut) break; const x = use(cand), r = best(); back(x); if (r.score === -Infinity) continue; const sc = x.score + r.score; if (sc > res.score) res = { score: sc, cand, next: r }; }
    return res;
  }
  // the answer: follow the best choices, and name the copies in the order they were taken
  const top = best(); if (top.score === -Infinity) return { sets: null, score: -Infinity, exact: !cut, nodes };
  const sets = []; for (let guard = 0; guard < 400; guard++) {
    const r = best(); if (!r.cand) break; const cand = r.cand, x = use(cand);
    if (cand.kind !== "skip") { const ids = cand.slots.map((sl, i) => { const k = x.u[i][0]; if (sl.real) return k === "t" ? tI[sl.cell].shift() : rI[sl.cell].shift(); return k === "T" ? tJ.shift() : rJ.shift(); }); sets.push(ids); }
  }
  return { sets, score: top.score, exact: !cut, nodes };
}

// the same search for one seat: the places of its hand and of the table are turned into ids by know(j) / face(j)
function create(opts) {
  opts = { n: 2, rounds: 1, places: 0, level: 'normal', first: 0, ...opts };
  const n = opts.n, HAND = 14, N = tiles(n), placing = !!opts.places && n > 2;
  const S = { n, hand: 0, first: opts.first, top: 0, table: [], players: [], money: Array(n).fill(0), passes: 0, result: null, order: [] };
  let seen = [], face = {}, phase = 'over', turn = -1, pend = [], fresh = [], lay = null;
  const hole = s => S.players[s].hole, active = () => S.players.map((p, s) => s).filter(s => !S.players[s].folded && !S.players[s].done);
  function next(s) { for (let k = 1; k < n; k++) { const t = (s + k) % n; if (!S.players[t].folded && !S.players[t].done) return t; } return s; }
  const unknown = js => js.filter(j => face[j] === undefined);
  function begin() {
    S.hand++; S.order = []; seen = []; face = {}; S.table = []; S.passes = 0; S.result = null; lay = null; pend = []; fresh = [];
    S.players = Array.from({ length: n }, (_, s) => ({ hole: [], folded: false, out: false, allIn: false, score: S.money[s], melded: false, done: false }));
    const plan = []; let j = 0; for (let r = 0; r < HAND; r++) for (let k = 0; k < n; k++) { const s = (S.first + k) % n; hole(s).push(j); plan.push([j++, s]); }
    S.top = j; phase = 'play'; turn = S.first; return plan;
  }
  function need() { if (phase === 'end') return unknown(active().flatMap(s => hole(s))); if (phase === 'step') return unknown(fresh); return []; }
  function finish(r) {
    r.points.forEach((x, s) => { S.money[s] += x; S.players[s].score = S.money[s]; }); S.result = r; phase = 'over'; turn = -1; lay = null; fresh = []; G.done = S.hand >= opts.rounds; S.first = (S.first + 1) % n;
  }
  // the round is over: the smallest hand wins (ties: the first in order), the others pay their sums and the winner takes them
  function score() {
    const live = active(), sums = S.players.map((p, s) => p.folded ? 0 : hole(s).reduce((t, j) => t + value(face[j]), 0));
    let w = -1; for (let k = 0; k < n; k++) { const s = (S.first + k) % n; if (live.includes(s) && (w < 0 || sums[s] < sums[w])) w = s; }
    if (placing) { const from = s => (s - S.first + n) % n, l = [...S.order, ...live.sort((a, b) => sums[a] - sums[b] || from(a) - from(b))], places = S.players.map((_, s) => l.indexOf(s) + 1), points = places.map(k => k ? n - k : 0); w = l[0]; finish({ w, points, sums, places }); return [{ k: 'end', w, points, sums }]; }      // a point for everybody who is behind
    const points = Array(n).fill(0); for (const s of live) if (s !== w) { points[s] = -sums[s]; points[w] += sums[s]; }
    finish({ w, points, sums });
    return [{ k: 'end', w, points, sums }];
  }
  // the hand stops with places given and no tile shown any more: by how many are left
  function early() { const l = [...S.order, ...active().sort((a, b) => hole(a).length - hole(b).length || a - b)], places = S.players.map((_, s) => l.indexOf(s) + 1), points = places.map(k => k ? n - k : 0), w = l[0], sums = Array(n).fill(0); finish({ w, points, sums, places }); return [{ k: 'end', w, points, sums }]; }
  function can(s, a) {
    if (!a || phase !== 'play' || s !== turn || S.players[s].folded) return false;
    if (a.k === 'end') return placing && S.order.length > 0; if (a.k === 'fold') return true; if (a.k === 'draw') return S.top < N; if (a.k === 'pass') return S.top >= N;
    if (a.k !== 'lay' || !Array.isArray(a.sets) || !a.sets.length) return false;
    if (!a.sets.every(x => Array.isArray(x) && x.length >= 3 && x.every(Number.isInteger))) return false;
    const all = a.sets.flat(), old = S.table.flat(), h = hole(s);
    if (new Set(all).size !== all.length || !old.every(j => all.includes(j))) return false;
    const news = all.filter(j => !old.includes(j));
    if (!news.length || !news.every(j => h.includes(j))) return false;
    if (!S.players[s].melded) { const keys = new Set(a.sets.map(x => x.join(','))); if (!S.table.every(x => keys.has(x.join(',')))) return false; }
    return true;
  }
  function act(s, a) {
    if (!can(s, a)) return null;
    if (a.k === 'end') { phase = 'end'; turn = -1; return [{ k: 'stop' }]; }      // only computers are left: the places go by what they hold
    if (a.k === 'fold') {
      S.players[s].folded = true; if (active().length <= 1) { if (S.order.length) return [{ k: 'fold', p: s }, ...early()]; const w = active()[0] ?? -1; finish({ w, points: Array(n).fill(0), sums: Array(n).fill(0) }); return [{ k: 'fold', p: s }, { k: 'end', w, points: Array(n).fill(0), sums: Array(n).fill(0) }]; }
      turn = next(s); return [{ k: 'fold', p: s }];
    }
    if (a.k === 'pass') { S.passes++; if (S.passes >= active().length) { phase = 'end'; turn = -1; return [{ k: 'pass', p: s }, { k: 'stop' }]; } turn = next(s); return [{ k: 'pass', p: s }]; }
    if (a.k === 'draw') { seen[s] = { had: hole(s).slice(), table: S.table.map(x => x.slice()) }; const j = S.top++; hole(s).push(j); pend.push([j, s]); S.passes = 0; turn = next(s); return [{ k: 'draw', p: s, j }]; }
    // lay: nothing is taken from the hand until the faces are known and the sets are checked in step()
    lay = { s, sets: a.sets.map(x => x.slice()) }; fresh = unknown_news(a.sets); phase = 'step'; turn = -1;
    return [{ k: 'try', p: s, sets: lay.sets }];
  }
  function unknown_news(sets) { const old = new Set(S.table.flat()); return sets.flat().filter(j => !old.has(j)); }
  function step() {
    if (phase === 'end') return need().length ? [] : score();
    if (phase !== 'step' || need().length) return [];
    const { s, sets } = lay, pl = S.players[s], f = j => face[j]; lay = null; const news0 = fresh; fresh = [];
    let ok = sets.every(x => check(x.map(f)).ok);
    if (ok && !pl.melded) { const keys = new Set(S.table.map(x => x.join(','))), added = sets.filter(x => !keys.has(x.join(','))); ok = added.reduce((t, x) => t + check(x.map(f)).points, 0) >= 30; }
    if (!ok) {      // not allowed: the tiles stay in the hand, three penalty tiles, the next seat
      const ev = [{ k: 'bad', p: s, sets }]; for (let i = 0; i < 3 && S.top < N; i++) { const j = S.top++; hole(s).push(j); pend.push([j, s]); } ev.push({ k: 'penalty', p: s, n: 3 });
      S.passes = 0; turn = next(s); phase = 'play'; return ev;
    }
    S.table = sets.map(x => x.slice()); pl.hole = pl.hole.filter(j => !news0.includes(j)); pl.melded = true; S.passes = 0; phase = 'play';
    const ev = [{ k: 'lay', p: s, sets: S.table }];
    if (!pl.hole.length && placing && active().length > 2) { turn = next(s); pl.done = true; S.order.push(s); ev.push({ k: 'place', p: s, place: S.order.length }); return ev; }      // the others play on
    if (!pl.hole.length) { phase = 'end'; turn = -1; ev.push({ k: 'stop', out: s }); return ev; }
    turn = next(s); return ev;
  }
  const G = {
    id: 'rummikub', sit: true, n, size: N, opts, state: S, done: false, parts: true,
    begin, need, step, can, act,
    get over() { return phase === 'over'; }, get turn() { return phase === 'play' ? turn : -1; }, get phase() { return phase; },
    learn(j, c) { face[j] = c; }, face: j => face[j], drew: s => seen[s],
    drawn() { const d = pend; pend = []; return d; },
    away: s => S.top < N ? { k: 'draw' } : { k: 'pass' },      // for somebody who has left and may come back
    gone(seat) { if (phase === 'over') return []; if (phase === 'end' && seat >= 0) { if (!unknown(hole(seat)).length || S.players[seat].folded) return []; S.players[seat].folded = true; return [{ k: 'fold', p: seat }]; } const l = active(); if (seat >= 0 && !S.players[seat].folded && l.length === 2 && l.includes(seat)) { S.players[seat].folded = true; if (S.order.length) return [{ k: 'fold', p: seat }, ...early()]; const w = l.find(i => i !== seat); finish({ w, points: Array(n).fill(0), sums: Array(n).fill(0) }); return [{ k: 'fold', p: seat }, { k: 'end', w, points: Array(n).fill(0), sums: Array(n).fill(0) }]; }      // the one who stays has won
      if (S.order.length) return early();      // somebody has won already: that stands
      finish({ w: -1, void: true, points: Array(n).fill(0), sums: [] }); S.hand--; G.done = false; return [{ k: 'void', p: seat }]; },
    keep: () => ({ hand: S.hand, first: S.first, money: S.money.slice() }),
    restore(k) { Object.assign(S, { hand: k.hand, first: k.first, money: k.money.slice() }); phase = 'over'; turn = -1; },
    idle: (s, know) => S.top < N ? { k: 'draw' } : { k: 'pass' },
    // the plain move for seat s: know(j) gives the id of its own tile, face(j) of the table's
    ai: (s, know, level) => moveFor(s, know, level),
    hint: (s, know) => moveFor(s, know, 'normal'),
    get placed() { return S.table.flat().length; },
  };
  function moveFor(s, know, level) {
    if (phase !== "play" || turn !== s) return null; const ids = new Map(), rack = hole(s).map(j => { const id = know(j); ids.set(id, j); return id; });
    for (const x of S.table) for (const j of x) ids.set(face[j], j);
    const draw = S.top < N ? { k: "draw" } : { k: "pass" }, melded = S.players[s].melded;
    const r = solve(S.table.map(x => x.map(j => face[j])), rack, melded, { easy: 3000, normal: 40000, hard: 120000 }[level] ?? 40000);
    if (!r.sets) return draw;
    const mine = new Set(S.table.flat().map(j => face[j])), played = r.sets.flat().filter(id => !mine.has(id)).length;
    if (!played) return draw;
    if (!melded && r.sets.reduce((t, x) => t + check(x).points, 0) < 30) return draw;
    const all = (melded ? [] : S.table.map(x => x.map(j => face[j]))).concat(r.sets);
    return { k: "lay", sets: all.map(x => x.map(id => ids.get(id))) };
  }
  return G;
}
// the engine (wasm/rummikub-ai): the position as numbers; its answer (the whole table, or the new sets when not melded) is turned back into places
root.CardAI?.add?.('rummikub', {
  file: 'rummikub-ai.wasm.js', name: 'RUMMIKUB_AI_WASM',
  job(G, seat, know, level) {
    const S = G.state, p = S.players[seat], ids = new Map(); if (p.hole.some(j => know(j) === undefined)) return null;
    const tab = S.table.map(x => x.map(j => { const id = G.face(j); ids.set(id, j); return id; }));
    const rack = p.hole.map(j => { const id = know(j); ids.set(id, j); return id; });
    const lv = { easy: 0, normal: 1, hard: 2, hint: 3 }[level] ?? 1, others = Math.min(...S.players.filter((q, i) => i !== seat && !q.folded && !q.done).map(q => q.hole.length), 99);
    const pos = [p.melded ? 1 : 0, lv, others, G.size - S.top, tab.length, ...tab.flatMap(x => [x.length, ...x]), rack.length, ...rack];
    // for hard: what can be seen of each of the others, in the order of play: how many tiles, laid already or not, how many of them it held when it last drew, and the table it could lay nothing on
    if (lv === 2 && G.size === 106) for (let k = 1; k < S.players.length; k++) { const s = (seat + k) % S.players.length, q = S.players[s]; if (q.folded || q.done) continue; const d = G.drew(s), t = d ? d.table.map(x => x.map(j => G.face(j))) : []; pos.push(q.hole.length, q.melded ? 1 : 0, d ? d.had.filter(j => q.hole.includes(j)).length : 0, t.length, ...t.flatMap(x => [x.length, ...x])); } pos.push(0);
    const take = r => {
      const sets = []; if (r && r.length) { let at = 1; for (let k = 0; k < r[0]; k++) { const l = r[at++]; sets.push(r.slice(at, at + l)); at += l; } }
      if (!sets.length) return S.top < G.size ? { k: 'draw' } : { k: 'pass' };
      const used = new Set(sets.flat()), all = (p.melded ? [] : tab.filter(x => !used.has(x[0]))).concat(sets);      // before the first lay the table stays as it is; the answer may hold its sets already
      return { k: 'lay', sets: all.map(x => x.map(id => ids.get(id))) };
    };
    return { pos, more: lv === 2 ? 160 : 1, ms: 700, take };
  },
});
const api = { create, check, colour, number, joker, value, base, tiles, solve };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Rummikub = api;
})(typeof window !== 'undefined' ? window : globalThis);
