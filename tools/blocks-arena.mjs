// AI strength arena for blocks: node tools/blocks-arena.mjs [games=40] [hard=hard] [base=normal] [budgetMs=0] [seedOffset=0]
// Two-player games on 14x14, seats alternate. Win = 1, tie = 0.5. budgetMs 0 = no time limit (deterministic).
// Optional env BLOCKS_BASE_ENGINE=tools/baseline/blocks-engine-orig.js: base seat uses that engine file (e.g. the original hard).
// Optional env BLOCKS_W='{"deny":20}' overrides evaluation weights (see W in the engine) for tuning.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'blocks.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.BLOCKS = BLOCKS;', ctx);
const B = ctx.BLOCKS;
if (process.env.BLOCKS_W) Object.assign(B.W, JSON.parse(process.env.BLOCKS_W));
// Optional env BLOCKS_BASE_ENGINE=<engine file>: the base seat plays with that engine's aiPick (e.g. the original hard).
let baseB = B;
if (process.env.BLOCKS_BASE_ENGINE) {
  const bctx = {}; vm.createContext(bctx);
  vm.runInContext(readFileSync(path.resolve(process.env.BLOCKS_BASE_ENGINE), 'utf8') + '\nthis.BLOCKS = BLOCKS;', bctx);
  baseB = bctx.BLOCKS;
}

const games = +(process.argv[2] || 40);
const hardLv = process.argv[3] || 'hard';
const baseLv = process.argv[4] || 'normal';
const budget = +(process.argv[5] || 0);
const offset = +(process.argv[6] || 0);
let score = 0, n = 0, wins = 0, losses = 0, draws = 0;
const t0 = Date.now();
for (let g0 = 0; g0 < games; g0++) {
  const g = g0 + offset;
  const heroSeat = g % 2;
  const st = B.newState(2);
  B.settle(st);
  let guard = 0;
  while (!st.over && guard++ < 1000) {
    const p = st.cur;
    const lv = p === heroSeat ? hardLv : baseLv;
    const eng = p === heroSeat ? B : baseB;
    const m = eng.aiPick(st, p, lv, g * 7919 + st.count * 31 + p + 1, budget);
    if (!m) { st.out[p] = 1; B.settle(st); continue; }
    B.play(st, m);
  }
  const r = B.results(st);
  const hero = r.winners.includes(heroSeat);
  if (r.winners.length > 1) { score += 0.5; draws++; }
  else if (hero) { score += 1; wins++; }
  else losses++;
  n++;
}
const W = JSON.stringify(B.W);
console.log(`${hardLv} vs ${baseLv}: ${(100 * score / n).toFixed(1)}% over ${n} games (W ${wins}-${losses}-${draws}, budget ${budget}ms, offset ${offset}, ${((Date.now() - t0) / 1000).toFixed(0)}s, W=${W})`);
