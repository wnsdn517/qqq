// AI strength and balance for Laser Crown (web/mirrors.html):
//   node tools/mirrors-arena.mjs [games] [matchup ...]
// matchups: hard-easy hard-normal hard-hard (default: all three). Each match alternates the seats.
// hard-hard also prints the first-player (P1) win rate, which should stay within 40-60%.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'mirrors.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.MirrorsGame = MirrorsGame;', ctx);
const { MirrorsGame } = ctx;
const BUDGET = { easy: 200, normal: 600, hard: 1500 };   // same budgets as the page
const games = Number(process.argv[2]) || 20;
const wanted = process.argv.slice(3);
const MATCHUPS = [['hard', 'easy'], ['hard', 'normal'], ['hard', 'hard']];

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// one game: levels[0] plays first (player 0), levels[1] second
function playOne(levels, seed) {
  const G = MirrorsGame(rng(seed));
  let s = G.newGame(), maxMs = 0;
  while (!s.over) {
    const t0 = Date.now();
    const mv = G.aiPick(s, levels[s.turn], BUDGET[levels[s.turn]]);
    maxMs = Math.max(maxMs, Date.now() - t0);
    const n = G.play(s, mv);
    if (!n) throw new Error('illegal move from ' + levels[s.turn]);
    s = n;
  }
  return { winner: s.winner, plies: s.moves.length, reason: s.reason, maxMs };
}
// match: `a` takes player 0 in half the games and player 1 in the other half
function match(a, b, n) {
  let w = 0, l = 0, d = 0, plies = 0, maxMs = 0, first = 0, reasons = {};
  for (let k = 0; k < n; k++) {
    const aFirst = k % 2 === 0;
    const r = playOne(aFirst ? [a, b] : [b, a], 1000 + k);
    plies += r.plies; maxMs = Math.max(maxMs, r.maxMs);
    reasons[r.reason] = (reasons[r.reason] || 0) + 1;
    if (r.winner === 0) first++;
    const aWon = r.winner === (aFirst ? 0 : 1);
    if (r.winner === 2) d++; else if (aWon) w++; else l++;
  }
  return { w, l, d, first, avgPlies: (plies / n).toFixed(1), maxMs, reasons };
}
for (const [a, b] of MATCHUPS) {
  if (wanted.length && !wanted.includes(`${a}-${b}`)) continue;
  const t0 = Date.now();
  const r = match(a, b, games);
  const extra = a === b ? `  P1 (first) wins ${r.first}/${games} = ${(100 * r.first / games).toFixed(0)}%` : '';
  console.log(`${a} vs ${b}: ${r.w}W ${r.l}L ${r.d}D  avg ${r.avgPlies} plies  slowest move ${r.maxMs} ms  (${Math.round((Date.now() - t0) / 1000)} s)${extra}`);
  console.log(`  endings: ${JSON.stringify(r.reasons)}`);
}
