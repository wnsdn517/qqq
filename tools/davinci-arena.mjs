// Arena for 다빈치 코드 AI. node tools/davinci-arena.mjs [level=hard] [opp=easy] [games=200] [players=2] [dash] [--old=<html>] [--seed=<n>]
// Loads the DOM-free engine and AI from web/davinci.html. Without --old the tested level and the opponent level both play
// through the current AI. With --old=<html> (for example tools/baseline/davinci-old.html, the previous page) the opponents
// play with that page's AI instead, so `hard hard --old=...` measures the new AI against the previous one.
// Both sides see only the public view. The tested seat rotates every game. Prints the tested seats' win rate.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadEngine(file) {
  const html = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const code = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
  return new Function(code + '; return { DavinciGame, DavinciAI };')();
}
const flags = process.argv.slice(2).filter(a => a.startsWith('--'));
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const oldFlag = flags.find(f => f.startsWith('--old='));
const seedFlag = flags.find(f => f.startsWith('--seed='));
const { DavinciGame, DavinciAI } = loadEngine(path.join(root, 'web', 'davinci.html'));
const OldAI = oldFlag ? loadEngine(path.resolve(oldFlag.slice(6))).DavinciAI : null;
const seedBase = seedFlag ? +seedFlag.slice(7) : 0;

const level = args[0] || 'hard';
const opp = args[1] || 'easy';
const games = +(args[2] || 200);
const players = +(args[3] || 2);
const dash = args.includes('dash');

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function playGame(seed, testedSeat) {
  const rnd = seeded(seed * 7919 + 17);
  const G = DavinciGame(rnd);
  G.start({ n: players, dash });
  const S = G.state;
  let guard = 0;
  while (S.phase !== 'over' && guard++ < 5000) {
    const p = S.turn, V = G.view(p);
    const tested = p === testedSeat;
    const AI = tested || !OldAI ? DavinciAI : OldAI;
    const lvl = tested ? level : opp;
    if (S.phase === 'slot') G.place(AI.place(V, rnd));
    else if (S.phase === 'forced') G.reveal(AI.reveal(V, lvl, rnd));
    else {
      const a = AI.turn(V, lvl, rnd);
      if (a.stop) G.stop(); else G.guess(a.uid, a.col, a.num);
    }
  }
  if (S.phase !== 'over') throw new Error(`game ${seed} did not finish`);
  return S.winner;
}

const t0 = Date.now();
let wins = 0;
// seats rotate; each game uses a fresh seed so the same deal is not played twice
for (let g = 0; g < games; g++) {
  const testedSeat = g % players;
  if (playGame(seedBase + g + 1, testedSeat) === testedSeat) wins++;
}
const rate = (100 * wins / games).toFixed(1);
const chance = (100 / players).toFixed(1);
const who = OldAI ? `previous AI (${path.basename(oldFlag.slice(6))}) ${opp}` : `${opp}`;
console.log(`davinci ${level} vs ${players - 1} ${who}, ${players} players${dash ? ', jokers on' : ''}, ${games} games: seat win ${wins}/${games} = ${rate}% (chance ${chance}%) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
