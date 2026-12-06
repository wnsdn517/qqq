// AI strength arena for mirrors: node tools/mirrors-arena.mjs [games=20] [opp=easy|normal] [budgetMs=800] [seedOffset=0]
// Hard (iterative-deepening search, time-capped) vs opp. Seats alternate. Win = 1, draw = 0.5.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'mirrors.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.MirrorsGame = MirrorsGame;', ctx);
const MirrorsGame = ctx.MirrorsGame;

const games = +(process.argv[2] || 20);
const opp = process.argv[3] || 'easy';
const budget = +(process.argv[4] || 800);
const offset = +(process.argv[5] || 0);
const mulberry = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
let score = 0, n = 0, moves = 0;
for (let g0 = 0; g0 < games; g0++) {
  const g = g0 + offset, hero = g % 2;
  const G = MirrorsGame(mulberry(g * 2654435761 + 7));
  const oppRng = mulberry(g * 97 + 13);
  let st = G.newGame(), guard = 0;
  while (!st.over && guard++ < 200) {
    const p = st.turn;
    const lv = p === hero ? 'hard' : opp;
    const G2 = p === hero ? G : MirrorsGame(oppRng);
    const mv = G2.aiPick(st, lv, budget);
    const nx = G.play(st, mv);
    if (!nx) throw new Error('illegal move from ' + lv);
    st = nx; moves++;
  }
  const w = st.winner;
  score += w === 2 ? 0.5 : w === hero ? 1 : 0;
  n++;
}
console.log(`hard vs ${opp}: ${(100 * score / n).toFixed(1)}% over ${n} games (${(moves / n).toFixed(1)} moves avg)`);
