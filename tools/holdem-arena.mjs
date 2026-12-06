// Hold'em arena: node tools/holdem-arena.mjs [tournaments=200]
// 4-seat tournaments (until one player holds every chip): one AI seat at the given level against three
// baseline seats. 'fold' folds to any bet and checks otherwise (the required target); 'call' calls any bet
// and never raises (informational, a stronger opponent). Reports how often the AI seat wins.
// Uses the DOM-free engine block from web/holdem.html, like tools/test-holdem.mjs.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'holdem.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.HoldemGame = HoldemGame;', ctx);
const { HoldemGame } = ctx;

const rand = Math.random;
const SEATS = 4, AI_SEAT = 1, MAX_ACTIONS = 200000;

// one tournament: returns { won, place, hands, timedOut }
export function tournament(level, baseline = 'fold', opt = {}) {
  const H = HoldemGame(rand, { level, stack: 1000, speed: 'fast', ...opt });
  H.start(SEATS, { level });
  const S = H.state;
  let guard = 0;
  while (S.phase !== 'over' && guard++ < MAX_ACTIONS) {
    if (S.phase === 'bet') {
      const i = S.toAct;
      if (i === AI_SEAT) H.act(i, H.decide(i));
      else {
        const L = H.legal(i);
        const callish = baseline === 'call' && L.call > 0 && L.call <= S.players[i].chips;
        H.act(i, L.canCheck ? { type: 'check' } : callish ? { type: 'call' } : { type: 'fold' });
      }
    } else if (S.phase === 'street-end') H.advance();
    else if (S.phase === 'hand-over') H.nextHand();
    else throw new Error('unexpected phase ' + S.phase);
  }
  const place = S.players[AI_SEAT].out ? S.players[AI_SEAT].place : 1;
  return { won: S.winner === AI_SEAT, place, hands: S.handNo, timedOut: S.phase !== 'over' };
}

export function arena(level, games, baseline = 'fold', opt) {
  let wins = 0, hands = 0, timeouts = 0;
  for (let g = 0; g < games; g++) {
    const r = tournament(level, baseline, opt);
    if (r.timedOut) { timeouts++; continue; }
    if (r.won) wins++;
    hands += r.hands;
  }
  const done = games - timeouts;
  return { level, games, winRate: wins / done, avgHands: hands / done, timeouts };
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const games = Number(process.argv[2]) || 200;
  for (const baseline of ['fold', 'call']) for (const level of ['hard', 'normal']) {
    const s = arena(level, games, baseline);
    console.log(`4 seats, ${level} AI vs ${baseline}-baseline: tournament wins ${(s.winRate * 100).toFixed(1)}% (${games} games), avg ${s.avgHands.toFixed(0)} hands, timeouts ${s.timeouts}`);
  }
}
