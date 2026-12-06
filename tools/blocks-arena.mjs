// AI strength arena for blocks: node tools/blocks-arena.mjs [games=40] [hard=hard] [base=normal] [budgetMs=1200] [seedOffset=0]
// Two-player games, seats alternate. Win = 1, tie = 0.5. Hard uses the same time budget as the game.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'blocks.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.BLOCKS = BLOCKS;', ctx);
const B = ctx.BLOCKS;

const games = +(process.argv[2] || 40);
const hardLv = process.argv[3] || "hard";
const budget = +(process.argv[5] || 1200);
const offset = +(process.argv[6] || 0);
const baseLv = process.argv[4] || 'normal';
let score = 0, n = 0;
for (let g0 = 0; g0 < games; g0++) { const g = g0 + offset;
  const heroSeat = g % 2;
  const st = B.newState(2);
  B.settle(st);
  let guard = 0;
  while (!st.over && guard++ < 1000) {
    const p = st.cur;
    const lv = p === heroSeat ? hardLv : baseLv;
    const m = B.aiPick(st, p, lv, g * 7919 + st.count * 31 + p + 1, budget);
    if (!m) { st.out[p] = 1; B.settle(st); continue; }
    B.play(st, m);
  }
  const r = B.results(st);
  const hero = r.winners.includes(heroSeat);
  score += r.winners.length === 1 ? (hero ? 1 : 0) : (hero ? 0.5 : 0);
  n++;
}
console.log(`${hardLv} vs ${baseLv}: ${(100 * score / n).toFixed(1)}% over ${n} games`);
