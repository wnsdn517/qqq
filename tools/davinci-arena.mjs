// Arena for 다빈치 코드 (Cipher Tiles) AI. node tools/davinci-arena.mjs [level=hard] [opp=easy] [games=200] [players=2]
// Loads the DOM-free engine and AI from web/davinci.html. The tested level and the opponent level both play through
// DavinciAI with the public view only. The tested seat rotates every game, so the seats alternate.
// Prints the tested level's win rate (the last player with a hidden tile wins).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'davinci.html'), 'utf8').replace(/\r\n/g, '\n');
const code = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const { DavinciGame, DavinciAI } = new Function(code + '; return { DavinciGame, DavinciAI };')();

const level = process.argv[2] || 'hard';
const opp = process.argv[3] || 'easy';
const games = +(process.argv[4] || 200);
const players = +(process.argv[5] || 2);
const dash = process.argv[6] === 'dash';

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function playGame(seed, hardSeat) {
  const rnd = seeded(seed * 7919 + 17);
  const G = DavinciGame(rnd);
  G.start({ n: players, dash });
  const S = G.state;
  let guard = 0;
  while (S.phase !== 'over' && guard++ < 5000) {
    const p = S.turn, V = G.view(p);
    const lvl = p === hardSeat ? level : opp;
    if (S.phase === 'slot') G.place(DavinciAI.place(V, rnd));
    else if (S.phase === 'forced') G.reveal(DavinciAI.reveal(V, lvl, rnd));
    else {
      const a = DavinciAI.turn(V, lvl, rnd);
      if (a.stop) G.stop(); else G.guess(a.uid, a.col, a.num);
    }
  }
  if (S.phase !== 'over') throw new Error(`game ${seed} did not finish`);
  return S.winner;
}

const t0 = Date.now();
let wins = 0;
for (let g = 0; g < games; g++) {
  const hardSeat = g % players;
  if (playGame(g + 1, hardSeat) === hardSeat) wins++;
}
const rate = (100 * wins / games).toFixed(1);
const chance = (100 / players).toFixed(1);
console.log(`davinci ${level} vs ${players - 1} ${opp}, ${players} players${dash ? ', jokers on' : ''}, ${games} games: seat win ${wins}/${games} = ${rate}% (chance ${chance}%) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
