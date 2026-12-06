// AI strength arena for traits: node tools/traits-arena.mjs [games=40] [opp=easy|normal] [budgetMs=0] [seedOffset=0]
// Hard vs opp, seats alternate, one game per deal seed. Higher score wins; equal = 0.5. budgetMs 0 = no time cap.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'traits.html'), 'utf8').replace(/\r\n/g, '\n');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.TraitsEngine = TraitsEngine;', ctx);
const TraitsEngine = ctx.TraitsEngine;

const games = +(process.argv[2] || 40);
const opp = process.argv[3] || 'easy';
const budget = +(process.argv[4] || 0);
const offset = +(process.argv[5] || 0);
const mulberry = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
let score = 0, n = 0;
for (let g0 = 0; g0 < games; g0++) {
  const g = g0 + offset, hero = g % 2;
  const E = TraitsEngine(mulberry(g * 7919 + 1));
  const G = E.newGame(E.deal());
  let guard = 0;
  while (!G.over && guard++ < 2000) {
    const p = G.turn, lv = p === hero ? 'hard' : opp;
    const dl = budget > 0 ? Date.now() + budget : undefined;
    let r = E.apply(G, E.choose(G, lv, dl));
    if (!r) r = E.apply(G, { k: 'x' });
  }
  const w = G.winner;
  score += w === -1 ? 0.5 : w === hero ? 1 : 0;
  n++;
}
console.log(`hard vs ${opp}: ${(100 * score / n).toFixed(1)}% over ${n} games`);
