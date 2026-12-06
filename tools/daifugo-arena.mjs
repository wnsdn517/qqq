// Arena for the 대부호 AI (node, no deps). Usage:
//   node tools/daifugo-arena.mjs [level=hard] [opp=random] [games=200]
// Loads the DOM-free engine from web/daifugo.html. Each game is one 4-player round (jokers, sequences,
// revolution, 8-cut, suit lock on). The tested seat (rotated every game) plays `level` through the engine's
// AI; the other three play uniformly random legal plays (or pass when a random legal play is not chosen).
// opp=easy|normal|hard plays the engine AI at that level instead. Win = finished first (대부호 seat).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'daifugo.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /\/\* BEGIN ENGINE \*\/([\s\S]*?)\/\* END ENGINE \*\//.exec(html);
if (!m) throw new Error('engine block not found in web/daifugo.html');
const DaifugoGame = new Function(m[1] + '\nreturn DaifugoGame;')();

const level = process.argv[2] || 'hard';
const opp = process.argv[3] || 'random';
const games = +(process.argv[4] || 200);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function playRound(seed, hardSeat) {
  const rnd = seeded(seed * 104729 + 7);
  const G = DaifugoGame(rnd), S = G.state;
  G.start({ n: 4, level });
  const AI_OPP = opp !== 'random';
  const at = (p, fn) => { if (!AI_OPP) return fn(); const keep = S.opts.level; S.opts.level = p === hardSeat ? level : opp; const r = fn(); S.opts.level = keep; return r; };
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  let guard = 0;
  while (S.phase !== 'matchOver' && S.phase !== 'roundOver' && guard++ < 5000) {
    if (S.phase === 'exchange') {
      // the tested seat gives back its weakest cards; random seats give random ones
      const i = S.pendingBack, x = S.exch[i];
      const H = S.hands[x.to].filter(id => id !== G.JOKER);
      const ids = (x.to === hardSeat ? H.slice().sort((a, b) => (a % 13) - (b % 13)) : H.slice().sort(() => rnd() - 0.5)).slice(0, x.k);
      G.giveBack(ids);
      continue;
    }
    if (S.phase !== 'play') break;
    const p = S.turn;
    if (p === hardSeat || AI_OPP) {
      const act = at(p, () => G.aiAction(p));
      if (act) G.play(p, act); else G.pass(p);
    } else {
      const L = G.legalPlays(p);
      if (!L.length || (S.top && rnd() < 0.15)) G.pass(p);
      else G.play(p, pick(L));
    }
  }
  return S.finished[0];
}

let wins = 0;
for (let g = 0; g < games; g++) {
  const hardSeat = g % 4;
  if (playRound(g + 1, hardSeat) === hardSeat) wins++;
}
console.log(`daifugo ${level} vs 3 ${opp}, ${games} rounds (4 players): seat 1st ${wins}/${games} = ${(100 * wins / games).toFixed(1)}% (chance 25%)`);
