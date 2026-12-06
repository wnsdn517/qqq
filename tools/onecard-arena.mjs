// Arena for the 원카드 AI (node, no deps). Usage:
//   node tools/onecard-arena.mjs [games=200] [players=2] [seed=1]
// HARD = the AI engine in web/onecard.html (aiStep at level 'hard'). RANDOM = uniform legal card,
// random suit for a 7, draws when nothing is legal, says 원카드 with one card half the time, and
// catches an unannounced one-card seat half the time. Seat 0 is HARD in even games, seat 1 in odd ones.
// Win = the first seat to empty its hand. Reports the HARD win rate (2 players = head to head).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'onecard.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];

const games = Number(process.argv[2] ?? 200), players = Number(process.argv[3] ?? 2), seed0 = Number(process.argv[4] ?? 1);
let seed = seed0;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const OneCardGame = new Function(`${src}; return OneCardGame;`)();

let hardWins = 0, draws = 0, hardTurns = 0, randTurns = 0, randWins = 0;
for (let g = 0; g < games; g++) {
  const hard = g % players;                           // rotate the HARD seat so both sides move first equally often
  const G = OneCardGame(rng);
  G.start(players, { limit: 20 }, 'hard');
  const S = G.state;
  S.human = -1;                                       // no manual catcher: the AI may catch any other seat
  let guard = 0;
  while (S.phase === 'play' && guard++ < 20000) {
    const p = S.turn;
    if (p === hard) { G.aiStep(p); hardTurns++; continue; }
    // RANDOM seat
    randTurns++;
    if (S.uno >= 0 && S.uno !== p && S.active[p] && rng() < 0.5) { G.catchUno(p); if (S.phase !== 'play') break; }
    const L = G.legalCards(p);
    if (L.length) {
      const id = L[Math.floor(rng() * L.length)];
      const suit = Math.floor(rng() * 4);
      G.play(p, id, suit);
    } else G.draw(p);
    if (S.phase === 'play' && S.uno === p && rng() < 0.5) G.callUno(p);   // forgets half the time
  }
  if (S.phase !== 'over') { draws++; continue; }
  const winner = S.fin[0];
  if (winner === hard) hardWins++; else randWins++;
}
const pct = (a, b) => (100 * a / Math.max(1, b)).toFixed(1);
console.log(`onecard arena: HARD vs RANDOM, ${players} players, ${games} games (seed ${seed0})`);
console.log(`  HARD wins   ${hardWins}/${games} = ${pct(hardWins, games)}%  (uniform baseline ${(100 / players).toFixed(1)}%)`);
console.log(`  RANDOM wins ${randWins}/${games} = ${pct(randWins, games)}%`);
console.log(`  unfinished  ${draws}  (turn cap)`);
