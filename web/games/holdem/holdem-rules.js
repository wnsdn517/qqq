// Texas hold'em for two to six (holdem.html), no page and no clock in here. A card is known by its place in the deck; what lies there (0..51: rank = id % 13, 0 = 2 ... 12 = A; suit = id / 13)
// is told to the game once everybody may see it (learn), so every player's copy runs the same way without ever holding the others' cards.
//   const G = Holdem.create({ n, speed, level }); G.begin() -> plan [[place, seat | 'open']]; then, until G.done:
//   G.need() -> places that must be face up before it goes on; G.step() -> events (when nothing is needed and it is nobody's turn); G.turn, G.legal(seat), G.act(seat, a) -> events
//   G.gone(seat): that seat's keys are lost, the hand ends; G.keep() / G.restore(k): what is carried from one hand to the next
(function (root) {
'use strict';
const HE_CAT = ['하이카드', '원 페어', '투 페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];
const BLINDS = [[10, 20], [15, 30], [25, 50], [40, 80], [60, 120], [100, 200], [150, 300], [250, 500], [400, 800], [600, 1200], [1000, 2000]];
const STYLES = [   // loose: plays more hands; aggr: raising; bluff: bluff rate; call: calls too much
  { loose: 0, aggr: .5, bluff: .25, call: .1 }, { loose: -1.3, aggr: .6, bluff: .1, call: 0 }, { loose: 1.3, aggr: .85, bluff: .5, call: .1 }, { loose: 1.1, aggr: .2, bluff: .05, call: .5 }, { loose: .8, aggr: .7, bluff: .75, call: .05 },
];
const LEVELS = { easy: { slip: .14, adj: .35, sims: .5 }, normal: { slip: .04, adj: .8, sims: 1 }, hard: { slip: 0, adj: 1.15, sims: 1.6 } };
const SPEED = { slow: 12, normal: 8, fast: 5 }, STACK = 1000;

// ----- hand evaluation: score is one number, higher wins; equal scores tie. category in bits 20+, then 5 rank nibbles -----
function handScore(cs) {
  const cnt = new Array(13).fill(0), sc = [0, 0, 0, 0];
  for (let k = 0; k < cs.length; k++) { cnt[cs[k] % 13]++; sc[(cs[k] / 13) | 0]++; }
  const enc = (cat, t) => { let s = cat; for (let k = 0; k < 5; k++) s = s * 16 + (t[k] || 0); return s; };
  // highest straight in a presence table: returns its top rank (3 = the wheel A-2-3-4-5), -1 if none
  const straight = has => {
    for (let h = 12; h >= 4; h--) { if (has[h] && has[h - 1] && has[h - 2] && has[h - 3] && has[h - 4]) return h; }
    return has[12] && has[0] && has[1] && has[2] && has[3] ? 3 : -1;
  };
  let fs = -1, fr = null;
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) fs = s;
  if (fs >= 0) {
    const has = new Array(13).fill(false); fr = [];
    for (const c of cs) if (((c / 13) | 0) === fs) has[c % 13] = true;
    for (let r = 12; r >= 0; r--) if (has[r]) fr.push(r);
    const sh = straight(has);
    if (sh >= 0) return enc(8, [sh]);
  }
  let quad = -1; const trips = [], pairs = [], singles = [];
  for (let r = 12; r >= 0; r--) {
    if (cnt[r] === 4) quad = r; else if (cnt[r] === 3) trips.push(r); else if (cnt[r] === 2) pairs.push(r);
    if (cnt[r] > 0) singles.push(r);
  }
  const top = (skip, n) => singles.filter(r => !skip.includes(r)).slice(0, n);
  if (quad >= 0) return enc(7, [quad, ...top([quad], 1)]);
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const p = trips.length > 1 ? Math.max(trips[1], pairs.length ? pairs[0] : -1) : pairs[0];
    return enc(6, [trips[0], p]);
  }
  if (fr) return enc(5, fr.slice(0, 5));
  const has = cnt.map(c => c > 0), sh = straight(has);
  if (sh >= 0) return enc(4, [sh]);
  if (trips.length) return enc(3, [trips[0], ...top([trips[0]], 2)]);
  if (pairs.length >= 2) return enc(2, [pairs[0], pairs[1], ...top([pairs[0], pairs[1]], 1)]);
  if (pairs.length === 1) return enc(1, [pairs[0], ...top([pairs[0]], 3)]);
  return enc(0, singles.slice(0, 5));
}
const handCat = s => s >> 20;
const handName = s => handCat(s) === 8 && ((s >> 16) & 15) === 12 ? '로열 플러시' : HE_CAT[handCat(s)];

// ----- side pots: ps = [{ total, folded }] (what each seat put in this hand). Returns [{ amount, eligible: [seat...] }] -----
function buildPots(ps) {
  const levels = [...new Set(ps.filter(p => p.total > 0).map(p => p.total))].sort((a, b) => a - b);
  const pots = []; let prev = 0, carry = 0;
  for (const lv of levels) {
    let amt = carry; carry = 0;
    const el = [];
    ps.forEach((p, i) => { amt += Math.min(p.total, lv) - Math.min(p.total, prev); if (!p.folded && p.total >= lv) el.push(i); });
    prev = lv;
    if (!el.length) { if (pots.length) pots[pots.length - 1].amount += amt; else carry = amt; continue; }
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === el.length && last.eligible.every((x, k) => x === el[k])) last.amount += amt;
    else pots.push({ amount: amt, eligible: el });
  }
  return pots;
}

// ----- preflop strength: the Chen formula (A 10, K 8, Q 7, J 6, then half the rank) -----
function chen(a, b) {
  let r1 = a % 13, r2 = b % 13; if (r1 < r2) [r1, r2] = [r2, r1];
  const pts = r => r === 12 ? 10 : r === 11 ? 8 : r === 10 ? 7 : r === 9 ? 6 : (r + 2) / 2;
  let s = pts(r1);
  if (r1 === r2) return Math.max(5, s * 2);
  if (((a / 13) | 0) === ((b / 13) | 0)) s += 2;
  const gap = r1 - r2 - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && r1 < 10) s += 1;
  return Math.ceil(s);
}

function create(opts) {
  opts = { n: 4, speed: 'normal', level: 'normal', rand: Math.random, ...opts };
  const rand = opts.rand, n = opts.n, blindsFor = lv => { if (lv < BLINDS.length) return BLINDS[lv]; const k = 2 ** (lv - BLINDS.length + 1), b = BLINDS[BLINDS.length - 1]; return [b[0]*k, b[1]*k]; };
  const S = { n, players: Array.from({ length: n }, (_, i) => ({ chips: STACK, style: i % 5, moves: 0, ups: 0, hole: [], bet: 0, total: 0, folded: false, allIn: false, out: false, place: 0, acted: false, canRaise: true, last: '' })), board: [], log: [], button: opts.button || 0, street: '', hand: 0, sb: 0, bb: 0, curBet: 0, minRaise: 0, raises: 0, result: null };
  let face = {}, phase = 'over', turn = -1, wait = [];
  const alive = () => S.players.filter(p => !p.out), pot = () => S.players.reduce((a, p) => a + p.total, 0), canActP = p => !p.out && !p.folded && !p.allIn && p.chips > 0;
  const nextSeat = (i, pred) => { for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (pred(S.players[j], j)) return j; } return -1; };
  const post = (i, amt) => { const p = S.players[i], a = Math.min(amt, p.chips); p.chips -= a; p.bet += a; p.total += a; if (!p.chips) p.allIn = true; return a; };

  function begin() {
    S.hand++; face = {}; [S.sb, S.bb] = blindsFor(Math.floor((S.hand - 1)/SPEED[opts.speed])); S.board = []; S.log = []; S.result = null; S.raises = 0; wait = [];
    for (const p of S.players) Object.assign(p, { hole: [], bet: 0, total: 0, folded: p.out, allIn: false, acted: false, canRaise: true, shown: false, last: '' });
    if (S.hand > 1) S.button = nextSeat(S.button, p => !p.out); let j = 0; const plan = [];
    for (let r = 0; r < 2; r++) for (let k = 1; k <= n; k++) { const s = (S.button + k) % n, p = S.players[s]; if (!p.out) { p.hole.push(j); plan.push([j++, s]); } }
    S.at = j; const two = alive().length === 2, sb = two ? S.button : nextSeat(S.button, p => !p.out), bb = nextSeat(sb, p => !p.out); post(sb, S.sb); post(bb, S.bb); S.small = sb; S.big = bb;
    S.curBet = Math.max(...S.players.map(p => p.bet)); S.minRaise = S.bb; S.street = 'pre'; phase = 'act'; turn = nextSeat(bb, (p, i) => needs(i)); if (turn < 0) settle(); return plan;
  }
  const others = i => S.players.filter((p, j) => j !== i && canActP(p)).length;
  function needs(i) { const p = S.players[i]; return canActP(p) && (p.bet < S.curBet || !p.acted && others(i) > 0); }
  function legal(i) {
    if (phase !== 'act' || turn !== i) return null; const p = S.players[i], toCall = Math.max(0, S.curBet - p.bet), maxTo = p.bet + p.chips;
    return { toCall, call: Math.min(toCall, p.chips), canCheck: !toCall, raise: p.canRaise && p.chips > toCall ? { min: Math.min(S.curBet + S.minRaise, maxTo), max: maxTo } : null };
  }
  // is it a move that seat may make now?
  function can(i, a) { const L = legal(i); return !!L && !!a && (a.k === 'fold' || a.k === 'check' && L.canCheck || a.k === 'call' && !L.canCheck || a.k === 'raise' && !!L.raise && Number.isInteger(a.to) && a.to >= L.raise.min && a.to <= L.raise.max); }
  function act(i, a) {
    if (!can(i, a)) return null; const L = legal(i), p = S.players[i], had = p.bet, was = [['pre', 'flop', 'turn', 'river'].indexOf(S.street), i, ['fold', 'check', 'call', 'raise'].indexOf(a.k), L.call, pot()];
    if (a.k === 'fold') { p.folded = true; p.last = 'fold'; } else if (a.k === 'check') p.last = 'check'; else if (a.k === 'call') { post(i, L.call); p.last = p.allIn ? 'allin' : 'call'; }
    else {
      const bet = !S.curBet; post(i, a.to - p.bet); const size = a.to - S.curBet;
      if (size >= S.minRaise) { S.minRaise = size; for (const q of S.players) if (q !== p) q.canRaise = true; } else for (const q of S.players) if (q !== p && q.acted) q.canRaise = false;      // a full raise opens the betting again, a short all-in does not
      for (const q of S.players) if (q !== p) q.acted = false; S.curBet = a.to; S.raises++; p.last = p.allIn ? 'allin' : bet ? 'bet' : 'raise';
    }
    p.acted = true; p.moves++; if (a.k === 'raise') p.ups++; S.log.push([...was, p.bet - had]); const ev = [{ k: 'act', p: i, type: p.last, put: p.bet - had, to: p.bet }], live = S.players.filter(q => !q.out && !q.folded);
    if (live.length === 1) { S.result = { alone: true, shown: [], pots: [{ amount: pot(), winners: [S.players.indexOf(live[0])] }], gains: { [S.players.indexOf(live[0])]: pot() } }; phase = 'pay'; turn = -1; return ev; }
    turn = nextSeat(i, (q, j) => needs(j)); if (turn < 0) settle(); return ev;
  }
  function settle() {      // this round of betting is over: the next cards, or the hands on the table
    turn = -1; phase = 'step'; const live = S.players.filter(p => !p.out && !p.folded);
    if (S.street === 'river') { S.street = 'show'; wait = live.flatMap(p => p.hole); return; }
    const k = S.street === 'pre' ? 3 : 1; S.street = S.street === 'pre' ? 'flop' : S.street === 'flop' ? 'turn' : 'river'; wait = Array.from({ length: k }, () => S.at++);
    if (live.filter(canActP).length < 2) wait = [...live.flatMap(p => p.hole).filter(j => face[j] === undefined), ...wait];      // nothing left to bet: the hands lie open while the rest comes
  }
  const need = () => wait.filter(j => face[j] === undefined);
  function step() {
    if (phase === 'pay') return pay(); if (phase !== 'step' || need().length) return [];
    for (const p of S.players) if (p.hole.some(j => face[j] !== undefined)) p.shown = true; const swept = S.players.map(p => p.bet); for (const p of S.players) { p.bet = 0; p.acted = false; p.canRaise = true; if (p.last !== 'fold' && p.last !== 'allin') p.last = ''; }
    S.curBet = 0; S.minRaise = S.bb; S.raises = 0;
    if (S.street === 'show') { showdown(); phase = 'pay'; return [{ k: 'show', swept }]; }
    const holes = new Set(S.players.flatMap(p => p.hole)), fresh = wait.filter(j => !holes.has(j)); S.board.push(...fresh); wait = []; const act = S.players.filter(canActP);
    if (act.length >= 2) { phase = 'act'; turn = nextSeat(S.button, canActP); } else settle(); return [{ k: 'street', at: fresh, swept }];
  }
  const cards = i => [...S.players[i].hole, ...S.board].map(j => face[j]);
  function showdown() {
    const scores = {}, inn = S.players.map((p, i) => i).filter(i => !S.players[i].out && !S.players[i].folded); for (const i of inn) scores[i] = handScore(cards(i));
    const res = { shown: inn.map(i => ({ seat: i, score: scores[i], label: handName(scores[i]) })), pots: [], gains: {} };
    for (const pt of buildPots(S.players.map(p => ({ total: p.total, folded: p.folded || p.out })))) {
      const best = Math.max(...pt.eligible.map(i => scores[i])), w = pt.eligible.filter(i => scores[i] === best).sort((a, b) => ((a - S.button - 1 + n) % n) - ((b - S.button - 1 + n) % n)), share = Math.floor(pt.amount/w.length);
      w.forEach((i, k) => { res.gains[i] = (res.gains[i] || 0) + share + (k < pt.amount - share*w.length ? 1 : 0); }); res.pots.push({ amount: pt.amount, winners: w, label: handName(best) });      // odd chips: first after the button
    }
    S.result = res;
  }
  function pay() {
    const before = alive().length; for (const i in S.result.gains) S.players[i].chips += S.result.gains[i]; const left = S.players.map(p => p.total); for (const p of S.players) p.bet = 0;
    S.players.filter(p => !p.out && !p.chips).sort((a, b) => a.total - b.total).forEach((p, k) => { p.out = true; p.place = before - k; }); phase = 'over'; turn = -1; const l = alive(); if (l.length === 1) { l[0].place = 1; G.done = true; }
    return [{ k: 'win', result: S.result, put: left, out: S.players.map((p, i) => p.out && p.place > l.length && p.place <= before ? i : -1).filter(i => i >= 0) }];
  }
  // somebody left with the keys to the cards: everyone takes back what they put in, and what the one who left had put in goes to those still in the hand
  function gone(i) {
    if (phase === 'over') return []; const lost = S.players[i]?.total || 0, inn = S.players.map((p, k) => k).filter(k => k !== i && !S.players[k].out && !S.players[k].folded); if (lost) S.players[i].total = 0;
    const gains = {}; S.players.forEach((p, k) => { if (p.total) gains[k] = p.total; }); if (inn.length) inn.forEach((k, x) => { gains[k] = (gains[k] || 0) + Math.floor(lost/inn.length) + (x < lost % inn.length ? 1 : 0); }); else if (lost) gains[i] = lost;
    if (i >= 0 && inn.length === 1) { S.players[i].total = lost; S.players[i].folded = true; const sum = pot(); S.result = { alone: true, shown: [], pots: [{ amount: sum, winners: [inn[0]] }], gains: { [inn[0]]: sum } }; return pay(); }      // the one who stays has won
    S.result = { void: true, shown: [], pots: [], gains }; return pay();
  }
  // what is carried on when seat i walks out in the middle of a hand and the cards are dealt anew: its stake stays with those still in
  function without(i) { const lost = S.players[i].total, inn = S.players.map((p, k) => k).filter(k => k !== i && !S.players[k].out && !S.players[k].folded), ps = S.players.map((p, k) => [p.chips + (k === i ? 0 : p.total), p.out ? 1 : 0, p.place]); if (!inn.length) ps[i][0] += lost; else inn.forEach((k, x) => { ps[k][0] += Math.floor(lost/inn.length) + (x < lost % inn.length ? 1 : 0); }); if (!ps[i][0] && !ps[i][1]) { if (alive().length < 3) return null; ps[i] = [0, 1, alive().length]; } return { hand: S.hand, button: S.button, ps }; }
  // the best five of what seat i has on the table, for the light under them
  function best(i) { const own = [...S.players[i].hole, ...S.board], want = handScore(cards(i)); for (let a = 0; a < own.length; a++) for (let b = a + 1; b < own.length; b++) { const five = own.filter((_, k) => k !== a && k !== b); if (five.length === 5 && handScore(five.map(j => face[j])) === want) return five; } return own; }

  function equity(hole, board, nOpp, sims) {
    const used = new Set([...hole, ...board]), deck = [];
    for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);
    const need = 5 - board.length, m = need + 2 * nOpp;
    let w = 0;
    for (let s = 0; s < sims; s++) {
      for (let k = 0; k < m; k++) { const j = k + Math.floor(rand() * (deck.length - k)); const t = deck[k]; deck[k] = deck[j]; deck[j] = t; }
      const full = board.concat(deck.slice(0, need));
      const mine = handScore(hole.concat(full));
      let beaten = false, ties = 0;
      for (let o = 0; o < nOpp && !beaten; o++) {
        const sc = handScore([deck[need + 2 * o], deck[need + 2 * o + 1]].concat(full));
        if (sc > mine) beaten = true; else if (sc === mine) ties++;
      }
      if (!beaten) w += 1 / (ties + 1);
    }
    return w / sims;
  }

  const roundTo = x => Math.round(x / 5) * 5;
  function isLate(i) {
    const al = S.players.map((p, j) => j).filter(j => !S.players[j].out);
    const pos = (al.indexOf(i) - al.indexOf(S.button) + al.length) % al.length;
    return al.length === 2 || pos === 0 || pos === al.length - 1;
  }
  function decide(i, hole) {
    const L = legal(i), p0 = S.board.map(j => face[j]);
    if (!L) throw new Error('not the AI turn');
    const p = S.players[i], st = STYLES[p.style] || STYLES[0], lv = LEVELS[opts.level] || LEVELS.normal;
    const sims = Math.max(30, Math.round(220 * lv.sims));
    const opp = S.players.filter((q, j) => j !== i && !q.out && !q.folded).length;
    const potNow = pot(), toCall = L.toCall;
    const allIn = () => L.raise ? { k: 'raise', to: L.raise.max } : (L.canCheck ? { k: 'check' } : { k: 'call' });
    const raiseTo = x => {
      if (!L.raise) return L.canCheck ? { k: 'check' } : { k: 'call' };
      let to = Math.max(L.raise.min, Math.min(L.raise.max, roundTo(x)));
      if (to >= (p.bet + p.chips) * 0.62 || L.raise.max - to < S.bb) to = L.raise.max;
      return { k: 'raise', to };
    };
    const passive = () => L.canCheck ? { k: 'check' } : { k: 'fold' };
    const callIt = () => L.canCheck ? { k: 'check' } : { k: 'call' };
    // slips: a weaker player sometimes does something plain
    if (lv.slip && rand() < lv.slip) {
      const r = rand();
      if (r < 0.5) return callIt();
      if (r < 0.75) return passive();
      return L.raise ? raiseTo(S.curBet + S.minRaise * (1 + Math.floor(rand() * 3))) : callIt();
    }
    if (S.street === 'pre') {
      const s0 = chen(hole[0], hole[1]);
      const s = s0 + st.loose + (isLate(i) ? 1.2 : 0) + (p.bet >= S.bb ? 0.8 : 0);
      const stackBB = (p.chips + p.bet) / S.bb;
      if (stackBB <= 12) {                                    // short stack: push or fold
        if (S.raises === 0 || toCall <= S.bb) {
          const thr = 7.2 - Math.max(0, 12 - stackBB) * 0.3 - st.loose * 0.3;
          if (s0 + st.loose * 0.5 >= thr || (rand() < st.bluff * 0.15 && s0 >= 5)) return allIn();
          return passive();
        }
        const eq = equity(hole, [], opp, sims), need = toCall / (potNow + toCall);
        return eq > need + 0.04 ? callIt() : passive();
      }
      if (S.raises === 0) {
        if (s >= 8 || (isLate(i) && rand() < st.bluff * 0.3 && s >= 4)) {
          if (rand() < 0.12 + st.aggr * 0.8 || L.canCheck) return raiseTo((2.3 + rand() * 0.9 + (toCall > S.bb ? 1 : 0)) * S.bb);
          return callIt();
        }
        if (L.canCheck) return { k: 'check' };
        if (toCall <= S.bb && s >= 6 && rand() < 0.3 + st.call) return callIt();
        return { k: 'fold' };
      }
      const ratio = toCall / Math.max(1, p.chips + p.bet);
      const strong = 12.5 + (S.raises - 1) * 1.5;
      if (s >= strong && rand() < 0.4 + st.aggr * 0.55) return raiseTo(S.curBet * (2.6 + rand() * 0.8) + S.minRaise * 0.3);
      if (ratio >= 0.28) {                                    // a big part of the stack: decide by equity
        const eq = equity(hole, [], opp, sims), need = toCall / (potNow + toCall);
        return eq > need + 0.07 - st.call * 0.1 ? callIt() : { k: 'fold' };
      }
      const callT = 9.4 + 1.4 * (S.raises - 1) + 6 * ratio - st.call * 2;
      if (s >= callT) return callIt();
      if (L.raise && rand() < st.bluff * 0.1 && s0 >= 6 && S.raises === 1) return raiseTo(S.curBet * 3);
      return { k: 'fold' };
    }
    // postflop: equity against random hands, discounted when someone has bet into us
    const eq = equity(hole, p0, opp, sims);
    const facing = toCall / Math.max(1, potNow - toCall);
    const shift = lv.adj * (toCall > 0 ? 0.04 + 0.16 * Math.min(1.2, facing) + (S.raises > 1 ? 0.05 : 0) : 0) * (S.street === 'river' ? 1.2 : 1);
    const e = eq - shift;
    const size = f => raiseTo(S.curBet + Math.max(S.bb, roundTo(f * (potNow + toCall))));
    if (toCall === 0) {
      const vt = 0.6 - st.aggr * 0.08 + (opp > 2 ? 0.05 : 0);
      if (e >= vt) {
        if (e > 0.9 && rand() < 0.2) return { k: 'check' };                   // a trap
        if (rand() < 0.5 + st.aggr * 0.45) return size(e > 0.85 ? 0.8 : e > 0.72 ? 0.66 : 0.5);
        return { k: 'check' };
      }
      if (e > 0.4 && rand() < 0.1 + st.aggr * 0.25) return size(0.4);
      if (opp <= 2 && e < 0.4 && rand() < st.bluff * 0.3) return size(0.55 + rand() * 0.2);   // a bluff
      return { k: 'check' };
    }
    const po = toCall / (potNow + toCall);
    if (e > 0.8 && L.raise && rand() < 0.45 + st.aggr * 0.5) return size(0.75);
    if (e > po + 0.04 - st.call * 0.1) {
      if (e > 0.64 && L.raise && rand() < st.aggr * 0.45) return size(0.7);
      return callIt();
    }
    if (L.raise && opp === 1 && e < 0.35 && toCall < potNow * 0.8 && rand() < st.bluff * 0.08) return size(0.8);   // a bluff raise
    if (rand() < st.call * 0.25 && toCall < potNow * 0.5) return callIt();
    return { k: 'fold' };
  }
  // {k: 'raise', to}: always a move that can be made
  const ai = (i, know) => { let a = decide(i, S.players[i].hole.map(know)); if (a.k === 'raise') { const r = legal(i).raise; a = { k: 'raise', to: Math.round(Math.max(r.min, Math.min(r.max, a.to))) }; } return can(i, a) ? a : legal(i).canCheck ? { k: 'check' } : { k: 'fold' }; };
  const G = { id: 'holdem', parts: true, n, size: 52, state: S, begin, legal, can, act, need, step, gone, without, best, pot, ai, done: false, cards, equity, learn(j, c) { face[j] = c; }, face: j => face[j], idle: i => legal(i)?.canCheck ? { k: 'check' } : { k: 'fold' },
    get turn() { return phase === 'act' ? turn : -1; }, get over() { return phase === 'over'; }, keep: () => ({ hand: S.hand, button: S.button, ps: S.players.map(p => [p.chips, p.out ? 1 : 0, p.place]) }),
    restore(k) { S.hand = k.hand; S.button = k.button; k.ps.forEach(([c, o, pl], i) => Object.assign(S.players[i], { chips: c, out: !!o, place: pl })); phase = 'over'; }, name: s => handName(s), score: cs => handScore(cs) };
  return G;
}
const api = { create, handScore, handName, buildPots, chen, STYLES, HE_CAT };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Holdem = api;
})(typeof window !== 'undefined' ? window : globalThis);
