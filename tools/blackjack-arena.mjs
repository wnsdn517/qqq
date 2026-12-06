// Blackjack arena: node tools/blackjack-arena.mjs [sessions=200] [rounds=100]
// Basic strategy (the engine's advice()) vs a random hitter (hit or stand with equal odds, never double or split),
// flat 10-chip bets, 6 decks, dealer stands on all 17s, no insurance. Each player gets its own shoe.
// Reports the edge per round (in units of the bet) and how many sessions the strategy finished ahead of the hitter.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'blackjack.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\nthis.BlackjackGame = BlackjackGame;', ctx);
const { BlackjackGame } = ctx;

const rand = Math.random;
const BET = 10, START = 100000;

// one session of `rounds` hands; policy(G) returns the action for the seat's current hand
function session(policy, rounds, stand17 = true) {
  const G = BlackjackGame(rand, { stand17 });
  G.init(0, START);
  const S = G.state;
  let played = 0;
  for (let r = 0; r < rounds; r++) {
    const before = S.seats[0].chips;
    G.setBet(BET);
    G.deal();
    if (S.phase === 'insurance') G.insurance(false);
    while (S.phase === 'play') G.act(policy(G));
    if (S.phase === 'dealer') while (G.dealerStep());
    if (S.phase !== 'done') throw new Error('round did not finish: ' + S.phase);
    played += (S.seats[0].chips - before) / BET;
    G.newRound();
  }
  return played;
}

const basic = G => G.advice();
const randomHitter = G => (Math.random() < 0.5 ? 'hit' : 'stand');

export function arena(sessions = 200, rounds = 100) {
  let basicTotal = 0, randomTotal = 0, basicAhead = 0, hands = 0;
  for (let s = 0; s < sessions; s++) {
    const b = session(basic, rounds);
    const h = session(randomHitter, rounds);
    basicTotal += b; randomTotal += h; hands += rounds;
    if (b > h) basicAhead++;
  }
  return {
    sessions, rounds,
    basicEdge: basicTotal / hands, randomEdge: randomTotal / hands,
    basicAheadRate: basicAhead / sessions,
  };
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const sessions = Number(process.argv[2]) || 200, rounds = Number(process.argv[3]) || 100;
  const r = arena(sessions, rounds);
  console.log(`blackjack ${r.sessions} sessions x ${r.rounds} rounds, flat bet ${BET}: basic strategy ${(r.basicEdge * 100).toFixed(2)}% per round, random hitter ${(r.randomEdge * 100).toFixed(2)}% per round; basic ahead in ${(r.basicAheadRate * 100).toFixed(1)}% of sessions`);
}
