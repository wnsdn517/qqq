// node tools/quarto-arena.mjs [games=20] [opponent=easy|normal|random] [hard=ms budget, default 1200]
// Plays the page's AI (hard) against another policy, seats alternating. Targets: hard >= 95% wins vs easy, >= 80% vs normal.
// The engine is read from the BEGIN/END ENGINE block of web/quarto.html, the same code the page runs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'quarto.html'), 'utf8');
const src = html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0];
const E = new Function(src + '\nreturn ENGINE();')();

const games = +(process.argv[2] || 20);
const opp = process.argv[3] || 'easy';
const budget = +(process.argv[4] || 1200);
let seed = 12345;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = list => list[Math.floor(rng() * list.length)];

// choose { give } or { cell, give } for a policy; the AI returns both at once (same as the page)
function think(policy, S) {
  const held = S.phase === 'place' ? S.held : -1;
  if (policy === 'random') {
    const pool = [...Array(16).keys()].filter(p => !S.board.includes(p) && p !== held);
    const empt = [...Array(16).keys()].filter(c => S.board[c] < 0);
    return { cell: held >= 0 ? pick(empt) : -1, give: pool.length ? pick(pool) : -1 };
  }
  return E.decide({ board: S.board, held, level: policy, variant: false, time: budget, rng });
}

function playGame(hardSeat) {
  const acts = [];
  let S = E.replay(acts, 0, 1, false), pending = -1;
  const first = rng() < 0.5 ? 1 : -1;   // who hands over the first piece varies too
  S = E.replay(acts, 0, first, false);
  let moves = 0;
  while (!S.over) {
    const policy = S.turn === hardSeat ? 'hard' : opp;
    let a;
    if (S.phase === 'place') {
      const r = think(policy, S);
      a = 16 + r.cell; pending = r.give;
    } else if (pending >= 0) {
      a = pending; pending = -1;
    } else {
      a = think(policy, S).give;
    }
    if (!E.legal(S, a)) throw new Error(`illegal action ${a} from ${policy} at move ${moves}`);
    acts.push(a); moves++;
    S = E.replay(acts, acts.length, first, false);
    if (S.phase === 'give' && !S.over && pending >= 0 && S.turn !== policy) pending = -1;
  }
  return S.winner === 0 ? 'draw' : S.winner === hardSeat ? 'win' : 'loss';
}

const t0 = Date.now();
const tally = { win: 0, loss: 0, draw: 0 };
for (let g = 0; g < games; g++) {
  const hardSeat = g % 2 === 0 ? 1 : -1;
  tally[playGame(hardSeat)]++;
}
const rate = tally.win / games;
console.log(`hard (${budget} ms) vs ${opp}: ${games} games  wins ${tally.win}  losses ${tally.loss}  draws ${tally.draw}  win rate ${(rate * 100).toFixed(1)}%  score ${(((tally.win + tally.draw / 2) / games) * 100).toFixed(1)}%  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
