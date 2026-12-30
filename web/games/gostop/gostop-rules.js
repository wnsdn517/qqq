// Hwatu (gostop.html): 맞고 for two, 고스톱 for three, 민화투 for two to four. No page and no clock in here. As in holdem-rules.js a card is known by its place in the deck, and the
// game is told what lies there (0..47: month = id / 4, 0 = January) only once everybody may see it, so every player's copy runs the same way.
//   const G = Gostop.create({ n, rule: 'go' | 'min', rounds }); G.begin() -> plan [[place, seat | 'open']]; G.need(), G.step(), G.turn, G.can(seat, a), G.act(seat, a), G.gone(seat), G.keep(), G.restore(k)
// The moves: {k: 'play', j} a card of the hand, with bomb: [j, j] or shake: [j, j] the other two of its month; {k: 'pass'} only turn a card (after a bomb); {k: 'pick', j} which of two on the
// floor; {k: 'go'} | {k: 'stop'}; {k: 'four', js} four of a month in the hand: won at once
(function (root) {
'use strict';
// what each card is: light (광), beast (열끗), ribbon (띠) or plain (피); double: worth two plain ones; cup: the ninth month's, beast or two plain cards, whichever counts more
const KIND = ['light ribbon plain plain', 'beast ribbon plain plain', 'light ribbon plain plain', 'beast ribbon plain plain', 'beast ribbon plain plain', 'beast ribbon plain plain', 'beast ribbon plain plain', 'light beast plain plain', 'beast ribbon plain plain', 'beast ribbon plain plain', 'light plain plain plain', 'light beast ribbon plain'].flatMap(m => m.split(' '));
const month = c => c >> 2, kind = c => KIND[c], double = c => c === 41 || c === 47, CUP = 32, BIRDS = [4, 12, 29], RED = [1, 5, 9], BLUE = [21, 33, 37], GRASS = [13, 17, 25], RAIN = 44;
const FOUR = 10, SSA3 = 7, worth = c => ({ light: 20, beast: 10, ribbon: 5, plain: 0 })[KIND[c]];

// the points of a heap of cards by the rules of 고스톱: { sum, parts: [[name, points]], plain, light, beast, ribbon }
function tally(cs) {
  const at = c => cs.includes(c), all = l => l.every(at), of = k => cs.filter(c => KIND[c] === k), L = of('light').length, R = of('ribbon').length;
  const count = cup => {      // cup: it lies with the plain cards
    const parts = [], B = of('beast').length - (cup ? 1 : 0), P = of('plain').reduce((a, c) => a + (double(c) ? 2 : 1), 0) + (cup ? 2 : 0);
    if (L === 5) parts.push(['오광', 15]); else if (L === 4) parts.push(['사광', 4]); else if (L === 3) parts.push(at(RAIN) ? ['비삼광', 2] : ['삼광', 3]);
    if (all(BIRDS)) parts.push(['고도리', 5]); if (B >= 5) parts.push(['열끗', B - 4]); if (all(RED)) parts.push(['홍단', 3]); if (all(BLUE)) parts.push(['청단', 3]); if (all(GRASS)) parts.push(['초단', 3]); if (R >= 5) parts.push(['띠', R - 4]); if (P >= 10) parts.push(['피', P - 9]);
    return { sum: parts.reduce((a, p) => a + p[1], 0), parts, plain: P, light: L, beast: B, ribbon: R, cup };
  };
  const a = count(false); if (!at(CUP)) return a; const b = count(true); return b.sum > a.sum || b.sum === a.sum && a.beast < 7 ? b : a;
}
// 민화투: every card its number, and 30 for a set of three ribbons
function tallyMin(cs) { const parts = []; for (const [k, name] of [['light', '광'], ['beast', '열끗'], ['ribbon', '띠']]) { const n = cs.filter(c => KIND[c] === k).length; if (n) parts.push([name, n*worth({ light: 0, beast: 4, ribbon: 1 }[k])]); } for (const [s, name] of [[RED, '홍단'], [BLUE, '청단'], [GRASS, '초단']]) if (s.every(c => cs.includes(c))) parts.push([name, 30]); return { sum: parts.reduce((a, p) => a + p[1], 0), parts, plain: 0, light: 0, beast: 0, ribbon: 0 }; }

function create(opts) {
  opts = { n: 2, rule: 'go', rounds: 5, level: 'normal', rand: Math.random, ...opts }; if (opts.n > 3) opts.rule = 'min';
  const n = opts.n, min = opts.rule === 'min', HAND = min ? { 2: 10, 3: 7, 4: 5 }[n] : { 2: 10, 3: 7 }[n], FLOOR = n === 3 ? 6 : 8, GOAL = n === 2 ? 7 : 3, count = min ? tallyMin : tally;
  // piles: month -> { js: places, by: who left three there (-1 nobody) }; got: what each has taken; free: turns without playing after a bomb
  const S = { n, min, hand: 0, first: opts.first || 0, carry: 1, money: Array(n).fill(0), hands: [], got: [], piles: {}, go: [], last: [], twice: [], free: [], ssa: [], goal: GOAL, result: null, top: 0 };
  let face = {}, phase = 'over', turn = -1, wait = [], T = null;      // T: the turn under way
  const f = j => face[j], m = j => month(face[j]);

  function begin() {
    S.hand++; face = {}; S.hands = Array.from({ length: n }, () => []); S.got = Array.from({ length: n }, () => []); S.piles = {}; S.go = Array(n).fill(0); S.last = Array(n).fill(0); S.twice = Array(n).fill(0); S.free = Array(n).fill(0); S.ssa = Array(n).fill(0); S.result = null; T = null;
    const plan = []; let j = 0; for (let r = 0; r < HAND; r++) for (let k = 0; k < n; k++) { const s = (S.first + k) % n; S.hands[s].push(j); plan.push([j++, s]); }
    wait = []; for (let r = 0; r < FLOOR; r++) { wait.push(j); plan.push([j++, 'open']); } S.top = j; phase = 'lay'; turn = -1; return plan;
  }
  const need = () => wait.filter(j => face[j] === undefined), last = () => S.hands.every(h => !h.length) && S.free.every(x => !x), left = () => 48 - S.top;
  function put(j) { const p = S.piles[m(j)] ||= { js: [], by: -1 }; p.js.push(j); }
  function take(js, s) { for (const j of js) { const p = S.piles[m(j)]; if (p) { p.js = p.js.filter(x => x !== j); if (!p.js.length) delete S.piles[m(j)]; } S.got[s].push(j); } }
  // one plain card from each of the others (a double one only from somebody who has no other)
  function steal(s, times, why, ev) {
    if (min || last()) return; const got = [];
    for (let t = 0; t < times; t++) for (let k = 1; k < n; k++) { const o = (s + k) % n, ps = S.got[o].filter(j => KIND[f(j)] === 'plain'), j = ps.find(j => !double(f(j))) ?? ps[0]; if (j !== undefined) { S.got[o] = S.got[o].filter(x => x !== j); S.got[s].push(j); got.push([j, o]); } }
    ev.push({ k: 'steal', p: s, why, got });
  }
  const same = (a, b) => KIND[f(a)] === KIND[f(b)] && double(f(a)) === double(f(b));

  function can(s, a) {
    if (!a || s !== turn || need().length) return false; const h = S.hands[s];
    if (phase === 'play') {
      if (a.k === 'pass') return S.free[s] > 0; if (a.k === 'four') return !min && !S.got[s].length && S.hands[s].length === HAND && Array.isArray(a.js) && a.js.length === 4 && new Set(a.js).size === 4 && a.js.every(j => h.includes(j));
      if (a.k !== 'play' || !h.includes(a.j)) return false; const two = a.bomb || a.shake; return !two || !min && !(a.bomb && a.shake) && Array.isArray(two) && two.length === 2 && new Set([a.j, ...two]).size === 3 && two.every(j => h.includes(j));
    }
    if (phase === 'pick') return a.k === 'pick' && T.of.includes(a.j); if (phase === 'go') return a.k === 'go' || a.k === 'stop'; return false;
  }
  function act(s, a) {
    if (!can(s, a)) return null;
    if (phase === 'go') { T = null; if (a.k === 'stop') { win(s); return [{ k: 'stop', p: s }]; } S.go[s]++; S.last[s] = count(S.got[s].map(f)).sum; pass(); return [{ k: 'go', p: s, n: S.go[s] }]; }
    if (phase === 'pick') { T.pick[T.stage] = a.j; phase = 'step'; return [{ k: 'pick', p: s, j: a.j }]; }
    T = { p: s, a, pick: {}, stage: 'hand', hand: [], flip: [] }; phase = 'step';
    if (a.k === 'pass') { S.free[s]--; T.stage = 'turn'; wait = [S.top++]; return [{ k: 'pass', p: s }]; }
    wait = a.k === 'four' ? a.js.slice() : [a.j, ...(a.bomb || a.shake || [])]; return [{ k: 'play', p: s, j: a.j, js: wait.slice(), how: a.k === 'four' ? 'four' : a.bomb ? 'bomb' : a.shake ? 'shake' : '' }];
  }
  function step() {
    if (phase === 'over' || turn >= 0 && phase !== 'step' || need().length) return []; const ev = [];
    if (phase === 'lay') {      // the floor is open; four of a month there go to whoever begins
      const js = wait; wait = []; js.forEach(put); for (const k in S.piles) if (S.piles[k].js.length === 4) { const q = S.piles[k].js.slice(); take(q, S.first); ev.push({ k: 'take', p: S.first, js: q }); } turn = S.first; phase = 'play'; return [{ k: 'laid', js }, ...ev];
    }
    const s = turn, h = S.hands[s], a = T.a; wait = [];
    if (T.stage === 'hand') {
      if (a.k === 'four') { if (new Set(a.js.map(m)).size > 1) { T = null; phase = 'play'; return []; } win(s, FOUR, '총통'); return [{ k: 'four', p: s, js: a.js }]; }
      const two = a.bomb || a.shake, mo = m(a.j), p = S.piles[mo], c = p ? p.js.length : 0; if (two && (two.some(j => m(j) !== mo) || (a.bomb ? c !== 1 : c !== 0))) { T = null; phase = 'play'; return []; }      // not what was said: played again
      if (a.shake) { S.twice[s]++; ev.push({ k: 'shake', p: s, js: [a.j, ...two] }); a.shake = null; }
      if (c === 2 && !same(...p.js) && T.pick.hand === undefined) { T.of = p.js.slice(); phase = 'pick'; return ev; }
      const own = a.bomb ? [a.j, ...two] : [a.j]; S.hands[s] = h.filter(j => !own.includes(j)); own.forEach(put); T.month = mo; T.met = c; T.by = p ? p.by : -1;
      T.hand = c === 0 ? [] : a.bomb || c === 3 ? S.piles[mo].js.slice() : [a.j, T.pick.hand ?? p.js[0]]; if (a.bomb) { S.twice[s]++; S.free[s] += 2; ev.push({ k: 'bomb', p: s, js: own }); }
      ev.push({ k: 'put', p: s, js: own, on: T.hand.filter(j => !own.includes(j)) }); T.stage = 'turn'; if (S.top >= 48) { T.stage = 'end'; return ev; } wait = [S.top++]; return ev;
    }
    if (T.stage === 'turn') {
      const j = S.top - 1, mo = m(j), p = S.piles[mo], c = p ? p.js.length : 0; if (T.pick.turn === undefined) ev.push({ k: 'turn', p: s, j }); T.stage = 'end';
      if (T.hand.length === 2 && mo === T.month && T.met === 1) { put(j); T.hand = []; if (!min) { S.ssa[s]++; S.piles[mo].by = s; ev.push({ k: 'ssa', p: s, js: S.piles[mo].js.slice() }); } return ev; }      // three of a month: they stay
      if (T.hand.length === 2 && mo === T.month) { put(j); T.hand = S.piles[mo].js.slice(); T.why = 'ttadak'; return ev; }
      if (T.a.k === 'play' && T.met === 0 && mo === T.month) { put(j); T.hand = S.piles[mo].js.slice(); T.why = 'kiss'; return ev; }
      if (c === 2 && !same(...p.js) && T.pick.turn === undefined) { T.of = p.js.slice(); T.stage = 'turn'; phase = 'pick'; return ev; }
      put(j); if (c === 3) { T.flip = S.piles[mo].js.slice(); T.by2 = p.by; } else if (c) T.flip = [j, T.pick.turn ?? p.js[0]]; return ev;
    }
    // the turn is over: what was won comes in
    const js = [...T.hand, ...T.flip]; if (js.length) { take(js, s); ev.push({ k: 'take', p: s, js }); }
    if (T.why) steal(s, 1, T.why, ev); if (T.a.bomb) steal(s, 1, 'bomb', ev); if (!min) { if (T.hand.length === 4 && T.met === 3) steal(s, T.by === s ? 2 : 1, 'heap', ev); if (T.flip.length === 4) steal(s, T.by2 === s ? 2 : 1, 'heap', ev); }
    if (!min && !Object.keys(S.piles).length) steal(s, 1, 'sweep', ev);
    if (min) { pass(); return ev; } if (S.ssa[s] === 3) { win(s, SSA3, '세 번 뻑'); return ev; }
    const sum = count(S.got[s].map(f)).sum; if (sum >= GOAL && sum > S.last[s]) { if (last() || !S.hands[s].length && !S.free[s]) win(s); else { phase = 'go'; ev.push({ k: 'may', p: s, sum }); } return ev; }
    pass(); return ev;
  }
  function pass() { T = null; wait = []; phase = 'play'; for (let k = 1; k <= n; k++) { const s = (turn + k) % n; if (S.hands[s].length || S.free[s] && S.top < 48) { turn = s; return; } } min ? settleMin() : nobody(); }
  function finish(r) { r.gains.forEach((x, i) => { S.money[i] += x; }); S.result = r; phase = 'over'; turn = -1; T = null; wait = []; G.done = S.hand >= opts.rounds; }
  function nobody() { S.carry = Math.min(8, S.carry*2); finish({ w: -1, gains: Array(n).fill(0), carry: S.carry }); }      // 나가리: the next hand counts double
  function settleMin() { const pts = S.got.map(g => tallyMin(g.map(f))), sum = pts.reduce((a, p) => a + p.sum, 0), best = Math.max(...pts.map(p => p.sum)), ws = pts.flatMap((p, i) => p.sum === best ? [i] : []); finish({ w: ws.length === 1 ? ws[0] : -1, pts: pts.map(p => p.sum), parts: ws.length === 1 ? pts[ws[0]].parts : [], gains: pts.map(p => (p.sum*n - sum)/5) }); if (ws.length === 1) S.first = ws[0]; }
  // what the winner gets from each: points, one more for every go, doubled for the third go and each after it, for shaking and bombs, and for what the loser lacks
  function win(s, fixed, name) {
    const t = count(S.got[s].map(f)), base = fixed || t.sum, go = fixed ? 0 : S.go[s], points = base + go, times = []; if (go > 2) times.push([`${go}고`, 2 ** (go - 2)]); if (S.twice[s]) times.push(['흔들기·폭탄', 2 ** S.twice[s]]); if (S.carry > 1) times.push(['나가리', S.carry]);
    const each = points*times.reduce((a, x) => a*x[1], 1), gains = Array(n).fill(0), lacks = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) if (i !== s) {
      let x = each; const o = count(S.got[i].map(f)), had = S.got[i].map(f), P = had.filter(c => KIND[c] === 'plain').reduce((a, c) => a + (double(c) ? 2 : 1), 0) + (had.includes(CUP) ? 2 : 0);
      if (!fixed) { if (t.plain >= 10 && P > 0 && P <= (n === 2 ? 7 : 5)) lacks[i].push('피박'); if (t.light >= 3 && !o.light) lacks[i].push('광박'); if (n === 2 && t.beast >= 7) lacks[i].push('멍박'); } if (n === 2 && S.go[i]) lacks[i].push('고박');
      gains[i] = -x*2 ** lacks[i].length;
    }
    const all = n > 2 ? S.go.findIndex((g, i) => g && i !== s) : -1; if (all >= 0) { const sum = gains.reduce((a, b) => a + b, 0); gains.fill(0); gains[all] = sum; lacks[all].push('독박'); }      // three players: who said go and lost pays for both
    gains[s] = -gains.reduce((a, b) => a + b, 0); S.carry = 1; S.first = s; finish({ w: s, base, go, points, name, parts: name ? [[name, base]] : t.parts, times, lacks, gains });
  }
  function gone(s) { if (phase === 'over') return []; if (n === 2 && s >= 0) { S.first = 1 - s; finish({ w: 1 - s, left: s, gains: Array(n).fill(0) }); return []; }      // the one who stays has won
    finish({ w: -1, void: true, gains: Array(n).fill(0) }); return [{ k: 'void', p: s }]; }      // the keys to the cards are lost: this hand does not count

  // ---- what the computer plays: the hidden cards are dealt out at random, over and over, and every move played to the end in each of these deals ----
  const clone = () => { const g = create({ ...opts, rand: opts.rand }); g._in({ S: JSON.parse(JSON.stringify(S)), face: { ...face }, phase, turn, wait: wait.slice(), T: T && JSON.parse(JSON.stringify(T)) }); return g; };
  const value = c => ({ light: 7, beast: c === CUP ? 5 : BIRDS.includes(c) ? 5 : 2.4, ribbon: [...RED, ...BLUE, ...GRASS].includes(c) ? 3.2 : 2, plain: double(c) ? 3.6 : 1.6 })[KIND[c]];
  // every sensible move of the one to play; know(j): the cards that one can see
  function moves(s, know) {
    if (phase === 'go') return [{ k: 'go' }, { k: 'stop' }]; if (phase === 'pick') return T.of.map(j => ({ k: 'pick', j })); const h = S.hands[s], out = [], by = {}; for (const j of h) (by[month(know(j))] ||= []).push(j);
    if (!min) for (const k in by) if (by[k].length === 4 && can(s, { k: 'four', js: by[k] })) return [{ k: 'four', js: by[k] }];
    for (const k in by) { const p = S.piles[k], c = p ? p.js.length : 0, seen = new Set(); for (const j of by[k]) { const sig = kind(know(j)) + double(know(j)); if (seen.has(sig)) continue; seen.add(sig); const two = by[k].filter(x => x !== j).slice(0, 2); if (!min && by[k].length === 3 && c === 1) { out.push({ k: 'play', j, bomb: two }); break; } out.push(!min && by[k].length >= 3 && c === 0 ? { k: 'play', j, shake: two } : { k: 'play', j }); } }
    if (S.free[s]) out.push({ k: 'pass' }); return out;
  }
  // a quick choice: what it takes now, and what it leaves lying
  function quick(s, know, noise) {
    const ms = moves(s, know); if (ms.length === 1) return ms[0];
    if (phase === 'go') { const rest = S.hands[s].length, risk = Math.max(...S.got.map((g, i) => i === s ? 0 : count(g.map(f)).sum))/GOAL; return rest > 3 && risk < .45 && opts.rand() < .6 ? ms[0] : ms[1]; }
    let best = null, top = -1e9; for (const a of ms) {
      let v = opts.rand()*noise; if (a.k === 'pick') v += value(f(a.j)); else if (a.k === 'pass') v += .4; else { const c = know(a.j), p = S.piles[month(c)], k = p ? p.js.length : 0, own = S.hands[s].filter(j => month(know(j)) === month(c)).length; v += k ? value(c) + (k === 3 ? p.js.reduce((q, j) => q + value(f(j)), 2) : Math.max(...p.js.map(j => value(f(j))))) + (a.bomb ? 9 : 0) : (a.shake ? 1 : 0) - value(c)*(own > 1 ? .25 : .8); }
      if (v > top) { top = v; best = a; } } return best;
  }
  // plays on from here to the end, everybody quickly; what seat s has won then
  function finishOff(s, deck) { let k = 0; const know = j => deck[j]; while (phase !== 'over' && ++k < 300) { for (const j of need()) face[j] = deck[j]; if (turn >= 0 && phase !== 'step') act(turn, quick(turn, know, 1.2)); else step(); } return S.result?.gains[s] ?? 0; }
  function guess(s, know) {      // a deal that fits what seat s can see
    const seen = new Set(), deck = {}; for (const j in face) { deck[j] = face[j]; seen.add(face[j]); } for (const j of S.hands[s]) { deck[j] = know(j); seen.add(deck[j]); } if (T) for (const j of [T.a.j, ...(T.a.bomb || T.a.shake || [])]) if (j !== undefined && deck[j] === undefined) { deck[j] = know(j); seen.add(deck[j]); }
    const rest = []; for (let c = 0; c < 48; c++) if (!seen.has(c)) rest.push(c); for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(opts.rand()*(i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; } for (let j = 0; j < 48; j++) if (deck[j] === undefined) deck[j] = rest.pop(); return deck;
  }
  const LEVELS = { easy: { noise: 9, sims: 0 }, normal: { noise: 1, sims: 12 }, hard: { noise: 0, sims: 90 } };
  // thinks in small bites: for (const done of G.think(seat, know)) lets the page breathe; the last value is the move
  function* think(s, know, level = opts.level) {
    const L = LEVELS[level] || LEVELS.normal, ms = moves(s, know); if (ms.length < 2) return ms[0]; if (!L.sims) return quick(s, know, L.noise);
    const sum = ms.map(() => 0); let live = ms.map((_, i) => i), did = 0; for (let r = 0; r < L.sims; r++) { const deck = guess(s, know); for (const i of live) { const g = clone(); g.act(s, JSON.parse(JSON.stringify(ms[i]))); const x = g._off(s, deck); sum[i] += Math.sign(x)*Math.min(40, Math.abs(x)) ** .8; yield null; } did++; if (did % 15 === 0 && live.length > 2) { live.sort((a, b) => sum[b] - sum[a]); live = live.slice(0, Math.ceil(live.length*.6)); } }
    return ms[live.reduce((a, b) => sum[b] > sum[a] ? b : a)];
  }
  const G = { id: 'gostop', n, size: 48, state: S, opts, begin, need, step, can, act, gone, moves, think, tally: s => count(S.got[s].map(f)), done: false, learn(j, c) { face[j] = c; }, face: j => face[j], left, idle: (s, know) => quick(s, know, .1),
    _in(x) { Object.assign(S, x.S); face = x.face; phase = x.phase; turn = x.turn; wait = x.wait; T = x.T; }, _off: finishOff,
    get of() { return phase === 'pick' ? T.of : []; }, get flipped() { return phase === 'pick' && T.stage === 'turn' ? S.top - 1 : -1; }, get phase() { return phase; }, get now() { return T; }, get turn() { return phase === 'step' || phase === 'lay' ? -1 : turn; }, get over() { return phase === 'over'; },
    keep: () => ({ hand: S.hand, first: S.first, carry: S.carry, money: S.money.slice() }), restore(k) { Object.assign(S, { hand: k.hand, first: k.first, carry: k.carry, money: k.money.slice() }); phase = 'over'; } };
  return G;
}
const api = { create, tally, tallyMin, month, kind, double, CUP };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Gostop = api;
})(typeof window !== 'undefined' ? window : globalThis);
