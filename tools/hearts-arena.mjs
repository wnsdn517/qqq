// Arena for the 하트 AI (node, no deps). Usage:
//   node tools/hearts-arena.mjs [level=hard] [opp=random] [games=200] [target=100]
// Loads the DOM-free engine from web/hearts.html. Each game is played to `target` points. One seat
// (rotated every game) plays `level` through the engine's own AI; the other three play uniformly random
// legal cards and random 3-card passes; opp=easy|normal|hard plays the engine AI at that level instead.
// Prints the win rate of the tested seat (lowest total wins).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'hearts.html'), 'utf8').replace(/\r\n/g, '\n');
const code = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const HeartsGame = new Function(code + '; return HeartsGame;')();

const level = process.argv[2] || 'hard';
const opp = process.argv[3] || 'random';
const games = +(process.argv[4] || 200);
const target = +(process.argv[5] || 100);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function playGame(seed, hardSeat) {
  const rnd = seeded(seed * 7919 + 1);
  const G = HeartsGame(rnd), S = G.state;
  const pick = (arr, k) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, k); };
  G.start(target, level);
  const AI_OPP = opp !== 'random';
  // the engine reads the level from state at call time, so each seat can be played at its own level
  const at = (p, fn) => { if (!AI_OPP) return fn(); const keep = S.level; S.level = p === hardSeat ? level : opp; const r = fn(); S.level = keep; return r; };
  let guard = 0;
  while (S.phase !== 'over' && guard++ < 10000) {
    if (S.phase === 'handover') { G.nextHand(); continue; }
    if (S.phase === 'pass') {
      for (let p = 0; p < 4; p++) if (p !== hardSeat) S.passes[p] = AI_OPP ? at(p, () => G.aiPass(p)) : pick(S.hands[p], 3);
      S.passes[hardSeat] = null;
      G.submitPass(hardSeat, at(hardSeat, () => G.aiPass(hardSeat)));
      continue;
    }
    if (S.phase === 'play') {
      const p = S.turn;
      const id = (p === hardSeat || AI_OPP) ? at(p, () => G.aiPlay(p)) : pick(G.legal(p), 1)[0];
      G.play(p, id);
    }
  }
  return S.winner;
}

let wins = 0;
for (let g = 0; g < games; g++) {
  const hardSeat = g % 4;
  const w = playGame(g + 1, hardSeat);
  if (w === hardSeat) wins++;
}
const rate = (100 * wins / games).toFixed(1);
console.log(`hearts ${level} vs 3 ${opp}, ${games} games to ${target}: seat win ${wins}/${games} = ${rate}% (chance 25%)`);
