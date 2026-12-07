// Node arena for the DOM-free engine inside web/bluff.html:  node tools/bluff-arena.mjs [games] [players] [baseP]
// Seat 1 is the hard AI (the engine's own odds model). Every other seat is a random-call baseline:
// it plays the same cards as the AI does, and calls any declaration with probability baseP (no evidence).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// BLUFF_HTML=<file> lets a tuning copy of the page be measured instead
const html = readFileSync(process.env.BLUFF_HTML || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'bluff.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.BluffGame = BluffGame;', ctx);
const { BluffGame } = ctx;

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// one game: returns the winner seat and call/claim counters for the hard seat and the baseline seats
function game(seed, n, baseP, level = 'hard', hard = 1) {
  const r = rng(seed);
  const B = BluffGame(r), S = B.state;
  B.start(n, level);
  S.decide = q => q === hard ? B.wantsCall(q) : r() < baseP;
  const st = { bad: { turn: 0, finish: 0 }, hard: { calls: 0, right: 0, plays: 0, truth: 0 }, base: { calls: 0, right: 0, plays: 0, truth: 0 }, windowsLie: 0, windowsLieCaught: 0, windows: 0 };
  let steps = 0;
  while (S.phase !== 'over' && steps++ < 5000) {
    if (S.phase === 'window') { // not reached: declare() always leaves the window closed or resolved below
      B.endWindow(); continue;
    }
    const p = S.turn, grp = p === hard ? 'hard' : 'base';
    const ids = B.aiChoose(p);
    const rank = S.turnNo % 13;
    const truthful = ids.every(id => id % 13 === rank);
    if (S.hands[p].some(id => id % 13 === rank)) { st.holdPlays = (st.holdPlays || 0) + 1; if (truthful) st.holdTruth = (st.holdTruth || 0) + 1; }
    st[grp].plays++; if (truthful) st[grp].truth++;
    const c = B.declare(p, ids);
    st.windows++;
    if (!truthful) st.windowsLie++;
    if (c >= 0) {
      const res = B.resolve(c);
      if (S.phase === 'play' && S.turn !== (res.liar + 1) % S.n) st.bad.turn++;   // the seat after the claimant leads
      const g2 = c === hard ? 'hard' : 'base';
      st[g2].calls++; if (!res.truthful) st[g2].right++;
      if (!res.truthful) st.windowsLieCaught++;
    } else B.endWindow();
    if (S.phase === 'play' && S.turn !== (p + 1) % S.n && c < 0) st.bad.turn++;   // nobody called: the next seat leads
    if (S.phase === 'over' && !S.hands.some(h => !h.length)) st.bad.finish++;     // a round ends only when someone is out
  }
  if (S.phase === 'over' && !S.hands.some(h => !h.length)) st.bad.finish++;
  return { winner: S.winner, st, over: S.phase === 'over' };
}

const argv = process.argv.slice(2);
const games = +(argv[0] || 200), players = +(argv[1] || 4), baseP = +(argv[2] ?? 0.2);
const agg = { bad: { turn: 0, finish: 0 }, holdPlays: 0, holdTruth: 0, hardWins: 0, unfinished: 0, hard: { calls: 0, right: 0, plays: 0, truth: 0 }, base: { calls: 0, right: 0, plays: 0, truth: 0 }, windowsLie: 0, windowsLieCaught: 0, windows: 0 };
for (let g = 0; g < games; g++) {
  const { winner, st, over } = game(1000 + g, players, baseP);
  if (!over) agg.unfinished++;
  agg.bad.turn += st.bad.turn; agg.bad.finish += st.bad.finish;
  if (winner === 1) agg.hardWins++;
  for (const k of ['hard', 'base']) for (const f of ['calls', 'right', 'plays', 'truth']) agg[k][f] += st[k][f];
  for (const f of ['windowsLie', 'windowsLieCaught', 'windows', 'holdPlays', 'holdTruth']) agg[f] += st[f] || 0;
}
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : 'n/a';
console.log(`players=${players} games=${games} baseP=${baseP} unfinished=${agg.unfinished}`);
console.log(`hard AI wins: ${agg.hardWins}/${games} = ${pct(agg.hardWins, games)} (chance ${(100 / players).toFixed(1)}%)`);
console.log(`hard calls per game: ${(agg.hard.calls / games).toFixed(2)}  precision (lie caught): ${pct(agg.hard.right, agg.hard.calls)}`);
console.log(`baseline calls per game: ${(agg.base.calls / games).toFixed(2)}  precision: ${pct(agg.base.right, agg.base.calls)}`);
console.log(`lie windows caught by anyone: ${pct(agg.windowsLieCaught, agg.windowsLie)}  (lie share of all plays: ${pct(agg.windowsLie, agg.windows)})`);
console.log(`truthful claims: overall ${pct(agg.hard.truth + agg.base.truth, agg.hard.plays + agg.base.plays)}; when holding the rank ${pct(agg.holdTruth, agg.holdPlays)}`);
console.log(`windows per game: ${(agg.windows / games).toFixed(1)}`);
console.log(`rule checks: turn-order violations ${agg.bad.turn}, round ended without an empty hand ${agg.bad.finish}`);
if (agg.unfinished || agg.bad.turn || agg.bad.finish) process.exitCode = 1;
