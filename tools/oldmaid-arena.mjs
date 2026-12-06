// Arena for the 도둑잡기 AI (node, no deps). Usage:
//   node tools/oldmaid-arena.mjs [level=hard] [opp=easy] [players=2] [games=200]
// Loads the DOM-free engine from web/oldmaid.html. Every target arranges its hand before it is drawn from,
// as in the game (so the joker tells exist). One seat (rotated every game) plays `level`; the others play
// `opp`. easy = uniform random draw, which is the simple random baseline. Win = not left holding the joker.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'oldmaid.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /\/\* BEGIN ENGINE \*\/([\s\S]*?)\/\* END ENGINE \*\//.exec(html);
if (!m) throw new Error('engine block not found in web/oldmaid.html');
const OldMaidGame = new Function(m[1] + '\nreturn OldMaidGame;')();

const level = process.argv[2] || 'hard';
const opp = process.argv[3] || 'easy';
const players = +(process.argv[4] || 2);
const games = +(process.argv[5] || 200);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function playGame(seed, hardSeat) {
  const G = OldMaidGame(seeded(seed * 2654435761 + 3)), S = G.state;
  G.start(players);
  let guard = 0;
  while (S.phase === 'play' && guard++ < 5000) {
    const p = S.turn, t = G.target(p);
    const lift = G.arrange(t);
    const idx = G.aiPick(p, p === hardSeat ? level : opp, lift);
    G.draw(p, idx);
  }
  return S.loser;
}

let wins = 0;
for (let g = 0; g < games; g++) {
  const hardSeat = g % players;
  if (playGame(g + 1, hardSeat) !== hardSeat) wins++;
}
const chance = (100 * (players - 1) / players).toFixed(0); // the seat wins by not being left with the joker
console.log(`oldmaid ${level} vs ${players - 1} ${opp}, ${players} players, ${games} games: seat wins ${wins}/${games} = ${(100 * wins / games).toFixed(1)}% (chance ${chance}%)`);
