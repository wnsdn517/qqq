// Arena for the 윷놀이 AI (node, no deps). Usage:
//   node tools/yut-arena.mjs [games=200] [players=2] [pieces=4] [seed=1]
// HARD = G.aiPick('hard') from web/yut.html. RANDOM = a uniform legal move. Both throw the sticks the same way
// (a throw is made whenever a throw is left, as in the game). The hard seat alternates. Win = all pieces home first.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'yut.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const games = Number(process.argv[2] ?? 200), players = Number(process.argv[3] ?? 2), pieces = Number(process.argv[4] ?? 4), seed0 = Number(process.argv[5] ?? 1);
let seed = seed0;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const YutGame = new Function(`${src}; return YutGame;`)();

let hardWins = 0, unfinished = 0, turns = 0;
for (let g = 0; g < games; g++) {
  const hard = g % players;
  const G = YutGame(rng);
  G.start({ n: players, pieces, backdo: true });
  const S = G.state;
  let guard = 0;
  while (S.phase === 'play' && guard++ < 20000) {
    const p = S.turn;
    if (S.left > 0) { G.applyThrow(G.valueOf(G.roll())); continue; }
    let m;
    if (p === hard) { const r = G.aiPick('hard'); m = r && r.plan; }
    else { const L = G.legalMoves(); m = L.length ? L[Math.floor(rng() * L.length)] : null; }
    if (!m) throw new Error('no legal move but the turn did not pass');
    G.move(m.v, m.node);
    turns++;
  }
  if (S.phase !== 'over') { unfinished++; continue; }
  if (S.winner === hard) hardWins++;
}
console.log(`yut arena: HARD vs RANDOM, ${players} players, ${pieces} pieces, ${games} games (seed ${seed0})`);
console.log(`  HARD wins   ${hardWins}/${games} = ${(100 * hardWins / games).toFixed(1)}%  (uniform baseline ${(100 / players).toFixed(1)}%)`);
console.log(`  unfinished  ${unfinished}   avg moves ${(turns / games).toFixed(0)}`);
