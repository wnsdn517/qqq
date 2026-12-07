// Arena for the 편지 배달 AI (node, no deps). Usage:
//   node tools/letters-arena.mjs [level=hard] [opp=easy] [players=2] [rounds=300] [samples=60]
// Loads the DOM-free engine from web/letters.html. One seat (rotated every round) plays `level`, the others play
// `opp`. Score = share of round wins (a tie for the win counts 1/k). Round after round, so the starter rotates
// through the winners as in the game. samples = hard Monte Carlo rounds per decision (the page uses a 600 ms budget).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'letters.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /\/\* BEGIN ENGINE \*\/([\s\S]*?)\/\* END ENGINE \*\//.exec(html);
if (!m) throw new Error('engine block not found in web/letters.html');
const LoveLetterGame = new Function(m[1] + '\nreturn LoveLetterGame;')();

const level = process.argv[2] || 'hard';
const opp = process.argv[3] || 'easy';
const players = +(process.argv[4] || 2);
const rounds = +(process.argv[5] || 300);
const samples = +(process.argv[6] || 60);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const rand = seeded(20240601 + players * 977 + level.length * 31);
const G = LoveLetterGame(rand);
G.start(players);
let share = 0, played = 0, hardWins = 0, t0 = Date.now(), guard = 0;
for (let r = 0; r < rounds; r++) {
  const hardSeat = r % players;
  // the round in progress: a fresh deal (round 1 was dealt by start())
  if (r > 0) G.nextRound();
  let steps = 0;
  while (G.state().phase === 'play' && steps++ < 2000) {
    if (!G.startTurn()) break;
    if (G.state().phase !== 'play') break;
    const q = G.state().turn;
    const v = G.view(q);
    const lvl = q === hardSeat ? level : opp;
    const a = G.choose(v, lvl, lvl === 'hard' ? { samples } : {});
    G.play(q, a);
  }
  if (G.state().phase === 'play') { guard++; break; }
  const w = G.state().last.winners;
  played++;
  if (w.includes(hardSeat)) { share += 1 / w.length; if (w.length === 1) hardWins++; }
  // game-level bookkeeping is irrelevant here: reset the tokens so every round is a fresh match of the same kind
  for (const p of G.state().p) p.tok = 0;
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
const pct = (100 * share / played).toFixed(1);
console.log(`${level} vs ${opp} · ${players} players · ${played} rounds · share ${pct}% (sole wins ${(100 * hardWins / played).toFixed(1)}%) · ${secs}s${guard ? ' · UNFINISHED ' + guard : ''}`);
