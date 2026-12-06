// Node test for the 대부호 engine: cuts the DOM-free engine out of web/daifugo.html and checks
// legal-play detection (revolution, 8-cut, sequences, joker, suit lock), then plays 200 AI-only
// matches with random options and checks that every match ends with a valid ranking.
//   node tools/daifugo-test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'web', 'daifugo.html'), 'utf8');
const m = html.match(/\/\* BEGIN ENGINE \*\/([\s\S]*?)\/\* END ENGINE \*\//);
if (!m) throw new Error('engine block not found in web/daifugo.html');
const DaifugoGame = new Function(m[1] + '\nreturn DaifugoGame;')();

const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUIT = { s: 0, h: 1, d: 2, c: 3 };
const JOKER = 52;
const card = (rank, suit) => SUIT[suit] * 13 + RANKS.indexOf(String(rank));
const cards = list => list.map(([r, s]) => card(r, s));

let failures = 0, passes = 0;
function check(name, cond, extra = '') {
  if (cond) passes++;
  else { failures++; console.error('FAIL', name, extra); }
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// put the engine into a hand-made position (no exchange, play phase)
function position(g, { n = 4, hands, top = null, rev = false, lock = null, turn = 0, lastBy = -1, opts = {} }) {
  g.start({ n, ...opts });
  const S = g.state;
  S.hands = hands.map(h => h.slice());
  for (let p = hands.length; p < n; p++) S.hands.push([]);
  S.top = top; S.rev = rev; S.lock = lock; S.turn = turn; S.lastBy = lastBy;
  S.passes = 0; S.passSet = new Set(); S.finished = []; S.phase = 'play';
  return S;
}
// classify ids as a fresh lead (no table state), so a test position does not depend on the random deal
function P(g, ids) {
  const S = g.state, saved = [S.top, S.lock, S.rev];
  S.top = null; S.lock = null; S.rev = false;
  const r = g.classify(ids);
  [S.top, S.lock, S.rev] = saved;
  return r;
}

// ---------- legal-play detection ----------
{
  const g = DaifugoGame(mulberry32(1));
  const K = P(g, cards([['K', 's']]));
  check('single classifies', K && K.type === 'group' && K.n === 1);

  // singles: must beat the top card
  position(g, { hands: [cards([['A', 's'], ['Q', 'h']])], top: P(g, cards([['K', 'd']])) });
  let L = g.legalPlays(0).map(p => p.ids[0]);
  check('single beats K with A', L.includes(card('A', 's')));
  check('single does not beat K with Q', !L.includes(card('Q', 'h')));

  // pairs need a pair; a single cannot answer a pair
  position(g, { hands: [cards([['K', 's'], ['2', 'h']])], top: P(g, cards([['9', 's'], ['9', 'h']])) });
  check('single cannot answer pair', g.legalPlays(0).length === 0);

  position(g, { hands: [cards([['K', 's'], ['K', 'h'], ['3', 'c']])], top: P(g, cards([['9', 's'], ['9', 'h']])) });
  L = g.legalPlays(0);
  check('pair K answers pair 9', L.length === 1 && L[0].n === 2);

  // joker: wild and highest
  position(g, { hands: [cards([['7', 's']]).concat([JOKER])], top: P(g, cards([['2', 'd']])) });
  L = g.legalPlays(0);
  check('joker single beats a 2', g.legalPlays(0).some(p => p.ids.length === 1 && p.ids[0] === JOKER));
  const jp = P(g, [card('7', 's'), JOKER]);
  check('7 + joker is a pair group', jp && jp.type === 'group' && jp.n === 2 && jp.jokers === 1);

  // joker in a sequence fills the gap
  const js = P(g, [card('3', 's'), JOKER, card('5', 's')]);
  check('3 joker 5 sequence', js && js.type === 'seq' && js.lo === 0 && js.hi === 2, JSON.stringify(js));
  const js2 = P(g, [card('3', 's'), card('4', 's'), JOKER, card('6', 's')]);
  check('3 4 joker 6 sequence', js2 && js2.type === 'seq' && js2.n === 4 && js2.hi === 3);

  // sequences: same suit, consecutive, 3+
  const seq345 = P(g, cards([['3', 's'], ['4', 's'], ['5', 's']]));
  check('3-4-5 spades is a sequence', seq345 && seq345.type === 'seq' && seq345.n === 3);
  check('gap without joker is illegal', P(g, cards([['3', 's'], ['5', 's'], ['6', 's']])) === null);
  check('mixed suits sequence is illegal', P(g, cards([['3', 's'], ['4', 'h'], ['5', 's']])) === null);
  check('two cards is not a sequence', P(g, cards([['3', 's'], ['4', 's']])) === null);
  check('three equal ranks is a group', P(g, cards([['3', 's'], ['3', 'h'], ['3', 'd']])).type === 'group');
  check('five of a kind is illegal', P(g, [...cards([['3', 's'], ['3', 'h'], ['3', 'd'], ['3', 'c']]), JOKER]) === null);

  position(g, { hands: [cards([['4', 'h'], ['5', 'h'], ['6', 'h'], ['7', 'h']])], top: seq345 });
  check('suit-free sequence beats 3-4-5 of spades', g.legalPlays(0).some(p => p.type === 'seq' && p.n === 3));
  check('length-4 sequence cannot answer length-3', !g.legalPlays(0).some(p => p.type === 'seq' && p.n === 4));

  // revolution: four of a kind reverses the order
  const quad7 = P(g, cards([['7', 's'], ['7', 'h'], ['7', 'd'], ['7', 'c']]));
  check('quad is revolution', g.isRev(quad7));
  const quadJ = P(g, [card('7', 's'), card('7', 'h'), card('7', 'd'), JOKER]);
  check('7 7 7 joker is a quad revolution', quadJ && g.isRev(quadJ));
  const seq5 = P(g, cards([['3', 'd'], ['4', 'd'], ['5', 'd'], ['6', 'd'], ['7', 'd']]));
  check('five-card sequence is revolution', seq5 && g.isRev(seq5));
  check('triple is not revolution', !g.isRev(P(g, cards([['7', 's'], ['7', 'h'], ['7', 'd']]))));

  position(g, { hands: [cards([['3', 's']])], top: P(g, cards([['2', 's']])), rev: true });
  check('under revolution 3 beats 2', g.legalPlays(0).length === 1);
  position(g, { hands: [cards([['2', 's']])], top: P(g, cards([['3', 's']])), rev: true });
  check('under revolution 2 does not beat 3', g.legalPlays(0).length === 0);

  // revolution through play(): the order flips and the tag is set
  position(g, { hands: [cards([['7', 's'], ['7', 'h'], ['7', 'd'], ['7', 'c'], ['A', 's']]), cards([['3', 'c']]), cards([['4', 'c']]), cards([['5', 'c']])] });
  const rr = g.play(0, quad7);
  check('play() reports revolution', rr.rev === true && g.state.rev === true);
  g.pass(1); g.pass(2); g.pass(3);
  check('pile cleared after passes', g.state.top === null);

  // 8-cut: the pile clears and the same player leads again
  position(g, { hands: [cards([['8', 's'], ['A', 'h']]), cards([['3', 'c'], ['4', 'c']]), cards([['5', 'c']]), cards([['6', 'c']])], top: P(g, cards([['5', 'd']])) });
  const eight = g.legalPlays(0).find(p => p.ids.length === 1 && p.ids[0] === card('8', 's'));
  check('8 can beat K', !!eight);
  let rc = g.play(0, eight);
  check('8-cut reported', rc.cut === true && g.state.top === null);
  check('8-cut: same player leads', g.state.turn === 0);
  check('8 is an 8-cut', g.is8(P(g, cards([['8', 's']]))) && !g.is8(P(g, cards([['9', 's']]))));

  // suit lock: once two same-suit plays go in a row, only those suits may follow
  // lock setup: pair 4s of spades + hearts, then pair 5s of spades + hearts
  position(g, { hands: [cards([['5', 's'], ['5', 'h'], ['2', 'h']]), cards([['3', 'c']]), cards([['4', 'c']]), cards([['6', 'c']])], top: P(g, cards([['4', 's'], ['4', 'h']])) , lastBy: 1 });
  const lockPlay = g.legalPlays(0).find(p => p.ids.length === 2);
  check('pair 5 answers pair 4', !!lockPlay);
  rc = g.play(0, lockPlay);
  check('suit lock set after matching suits', rc.lock === true && g.state.lock && g.state.lock.length === 2);
  // with the lock on, a play that uses a suit outside the lock is illegal
  position(g, { hands: [cards([['9', 's']])], top: P(g, cards([['8', 's']])), lock: [0] });
  check('lock: spade allowed', g.legalPlays(0).length === 1);
  position(g, { hands: [cards([['9', 'h']])], top: P(g, cards([['8', 's']])), lock: [0] });
  check('lock: heart refused', g.legalPlays(0).length === 0);
  position(g, { hands: [cards([['9', 'h']])], top: P(g, cards([['8', 's']])), opts: { lock: false } });
  check('lock off: heart allowed', g.legalPlays(0).length === 1);

  // options off: joker and sequences
  position(g, { hands: [cards([['3', 's'], ['4', 's'], ['5', 's']])], opts: { seq: false } });
  check('sequences off: no sequence plays', g.legalPlays(0).every(p => p.type === 'group'));
  g.start({ n: 4, jokers: false });
  check('jokers off: 52 cards, no joker', g.state.hands.flat().length === 52 && !g.state.hands.flat().includes(JOKER));

  // turn order and pass rules
  position(g, { hands: [cards([['3', 's']]), cards([['4', 's'], ['4', 'h']]), cards([['5', 'd']]), cards([['6', 'c']])], top: null });
  g.play(0, P(g, cards([['3', 's']])));
  check('play advances to next seat', g.state.turn === 1);
  g.pass(1); g.pass(2); g.pass(3);
  check('everyone else passes: pile clears, next active seat leads (seat 0 is out)', g.state.turn === 1 && g.state.top === null && g.state.finished[0] === 0);
}

// ---------- AI-only matches ----------
const EVENTS = { revolution: 0, eightCut: 0, suitLock: 0, exchange: 0, miyakoFall: 0 };
function runMatch(seed, opts) {
  const rand = mulberry32(seed);
  const g = DaifugoGame(rand);
  g.start(opts);
  const S = g.state;
  let steps = 0, rounds = 0;
  const problems = [];
  const deckSize = 52 + (opts.jokers ? 1 : 0);
  while (S.phase !== 'matchOver') {
    if (++steps > 20000) { problems.push('no termination'); break; }
    if (S.phase === 'roundOver') { g.nextRound(); rounds++; continue; }
    if (S.phase === 'exchange') {
      // seat 0 is a human in the engine; the test plays their give-back as the lowest cards
      const x = S.exch[S.pendingBack];
      EVENTS.exchange++;
      const give = S.hands[x.to].filter(i => i !== JOKER).slice(0, x.k);
      const ok = (() => { try { g.giveBack(give); return true; } catch (e) { problems.push('giveBack ' + e.message); return false; } })();
      if (!ok) break;
      continue;
    }
    if (S.phase !== 'play') { problems.push('stuck in phase ' + S.phase); break; }
    const total = S.hands.reduce((a, h) => a + h.length, 0);
    if (total > deckSize) problems.push('card duplication');
    const p = S.turn;
    const pl = g.aiAction(p);
    try {
      if (pl) {
        const r = g.play(p, pl);
        EVENTS.revolution += r.rev ? 1 : 0; EVENTS.eightCut += r.cut ? 1 : 0; EVENTS.suitLock += r.lock ? 1 : 0;
      } else g.pass(p);
    } catch (e) { problems.push('seat ' + p + ': ' + e.message); break; }
  }
  // the final ranking is a permutation of the seats and the points add up
  const R = S.result;
  if (!R) problems.push('no result');
  else {
    if (R.order.slice().sort((a, b) => a - b).join() !== [...Array(opts.n).keys()].join()) problems.push('order not a permutation: ' + R.order);
    const sum = R.pts.reduce((a, b) => a + b, 0);
    if (sum !== opts.n * (opts.n + 1) / 2) problems.push('points sum ' + sum);
  }
  if (S.scores.reduce((a, b) => a + b, 0) !== S.opts.rounds * opts.n * (opts.n + 1) / 2) problems.push('score total mismatch');
  if (S.opts.miyako && S.miyakoFall >= 0) EVENTS.miyakoFall++;
  if (S.roundNo !== opts.rounds) problems.push('rounds played ' + S.roundNo + ' of ' + opts.rounds);
  return problems;
}

const RNG = mulberry32(20260606);
let gamesRun = 0;
const t0 = Date.now();
for (let i = 0; i < 200; i++) {
  const opts = {
    n: [3, 4, 5][Math.floor(RNG() * 3)],
    jokers: RNG() < 0.7,
    seq: RNG() < 0.8,
    rev: RNG() < 0.8,
    cut8: RNG() < 0.8,
    lock: RNG() < 0.7,
    miyako: RNG() < 0.5,
    rounds: [1, 3, 5][Math.floor(RNG() * 3)],
    level: ['easy', 'normal', 'hard'][Math.floor(RNG() * 3)],
  };
  const probs = runMatch(1000 + i, opts);
  gamesRun++;
  if (probs.length) {
    failures++;
    console.error('match', i, JSON.stringify(opts), probs.slice(0, 3));
  } else passes++;
}
console.log(`engine checks: ${passes} passed, ${failures} failed`);
console.log(`AI matches: ${gamesRun} run in ${Date.now() - t0} ms`);
console.log(`events seen: ${JSON.stringify(EVENTS)}`);
if (EVENTS.revolution === 0 || EVENTS.eightCut === 0 || EVENTS.exchange === 0) { console.error("coverage: a rule never fired"); process.exit(1); }
if (failures) process.exit(1);
