// Arena for the Bloom or Bone AI (web/bloom.html): seat 0 plays hard, the other seats play easy.
// Runs whole matches until at least ROUNDS rounds are played per player count, then reports:
// hard's match win rate against the 1/n chance rate, and the challenge success rate of hard vs easy.
//   node tools/bloom-arena.mjs [rounds=500] [opponent=easy]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = readFileSync(path.join(here, '..', 'web', 'bloom.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const mod = { exports: {} };
new Function('module', src)(mod);
const { BloomGame } = mod.exports;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROUNDS = +(process.argv[2] || 500);
const OPP = process.argv[3] || 'easy';

// plays one match; returns per-round records and the winner seat
function match(seed, n) {
  const R = { f: rng(seed) };
  const G = BloomGame(() => R.f());
  const levels = Array.from({ length: n }, (_, i) => (i === 0 ? 'hard' : OPP));
  G.newMatch(n, OPP, Array.from({ length: n }, (_, i) => 'P' + i), levels);
  G.begin();
  const S = G.state, rounds = [];
  let steps = 0;
  while (S.phase !== 'over' && steps++ < 20000) {
    const t = G.turnOf();
    if (!t) break;
    if (!G.apply(t.seat, G.think(t.seat))) throw new Error(`illegal AI move in ${t.kind} (seed ${seed})`);
    if (S.phase === 'end') {
      rounds.push({ challenger: S.challenger, level: S.seats[S.challenger].level, won: S.result === 'win' });
      G.apply(0, { k: 'next' });
    }
  }
  if (S.phase !== 'over') throw new Error(`match ${seed} did not finish`);
  return { winner: S.winner, rounds, levels };
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : 'n/a');
let failed = false;
for (const n of [3, 4]) {
  const agg = { games: 0, rounds: 0, hardWins: 0, hardChal: 0, hardWon: 0, oppChal: 0, oppWon: 0 };
  for (let g = 0; agg.rounds < ROUNDS; g++) {
    const m = match(10000 * n + g, n);
    agg.games++;
    agg.rounds += m.rounds.length;
    if (m.winner === 0) agg.hardWins++;
    for (const r of m.rounds) {
      if (r.level === 'hard') { agg.hardChal++; if (r.won) agg.hardWon++; }
      else { agg.oppChal++; if (r.won) agg.oppWon++; }
    }
  }
  const chance = 100 / n;
  console.log(`${n} players (hard vs ${OPP} x${n - 1}): ${agg.games} matches, ${agg.rounds} rounds`);
  console.log(`  hard match wins: ${agg.hardWins}/${agg.games} = ${pct(agg.hardWins, agg.games)} (chance ${chance.toFixed(1)}%)`);
  console.log(`  challenge success, hard: ${agg.hardWon}/${agg.hardChal} = ${pct(agg.hardWon, agg.hardChal)}`);
  console.log(`  challenge success, ${OPP}: ${agg.oppWon}/${agg.oppChal} = ${pct(agg.oppWon, agg.oppChal)}`);
  if (agg.rounds < ROUNDS) failed = true;
  if (agg.hardWins / agg.games <= chance / 100 + 0.1) failed = true;   // the margin target: hard clearly above chance
}
if (failed) process.exitCode = 1;
