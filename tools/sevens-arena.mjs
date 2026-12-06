// Arena for the 칠 늘어놓기 AI (node, no deps). Usage:
//   node tools/sevens-arena.mjs [games=200] [players=2] [seed=1]
// HARD = the engine's hard AI in web/sevens.html. RANDOM = a uniform legal card, passing when none.
// Hard seat alternates between games. Win = first seat out (ranking[0]). Reports the HARD win rate.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'sevens.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const games = Number(process.argv[2] ?? 200), players = Number(process.argv[3] ?? 2), seed0 = Number(process.argv[4] ?? 1);
let seed = seed0;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const SevensGame = new Function(`${src}; return SevensGame;`)();

let hardWins = 0, unfinished = 0, turns = 0;
for (let g = 0; g < games; g++) {
  const hard = g % players;
  const G = SevensGame(rng);
  G.start(players, 'hard', true);
  const S = G.state;
  let guard = 0;
  while (S.phase === 'play' && guard++ < 5000) {
    const p = S.turn; turns++;
    if (p === hard) {
      const c = G.aiChoose(p);
      if (c === null) G.pass(p); else G.play(p, c);
    } else {
      const L = G.legal(p);
      if (L.length) G.play(p, L[Math.floor(rng() * L.length)]); else G.pass(p);
    }
  }
  if (S.phase !== 'over') { unfinished++; continue; }
  if (S.ranking[0] === hard) hardWins++;
}
console.log(`sevens arena: HARD vs RANDOM, ${players} players, ${games} games (seed ${seed0})`);
console.log(`  HARD wins   ${hardWins}/${games} = ${(100 * hardWins / games).toFixed(1)}%  (uniform baseline ${(100 / players).toFixed(1)}%)`);
console.log(`  unfinished  ${unfinished}   avg turns ${(turns / games).toFixed(0)}`);
