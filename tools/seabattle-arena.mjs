// Sea battle arena: node tools/seabattle-arena.mjs [games=200]
// Hard AI vs a random shooter (random fleet, random open cells). The AI takes the first shot in half the
// games so turn order does not decide the result. Reports win rate and the average number of AI shots
// until it has sunk every enemy ship (classic 10x10, again=true, no-touch), plus the same for the other levels.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'seabattle.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /<script>\n(\/\/ ---------- engine \+ AI[\s\S]*?)\n<\/script>/.exec(html);
if (!m) throw new Error('engine block not found in web/seabattle.html');
const E = new Function(`${m[1]}\nreturn ENGINE();`)();

const GAMES = Number(process.argv[2]) || 200;
const SIZE = 'classic';

function runGame(level, size, again, g) {
  const { n, lens } = E.CONF[size];
  const aiSide = g % 2;                                   // alternate who moves first
  const rules = { n, lens, again, noTouch: true };
  const fleets = [0, 1].map(() => E.randomFleet(n, lens, true, Math.random, false));
  fleets[aiSide] = E.randomFleet(n, lens, true, Math.random, level === 'hard');
  const mt = E.newMatch(rules, fleets);
  let aiShots = 0, guard = 0, legal = true;
  while (mt.winner < 0 && guard++ < 2000) {
    let idx;
    if (mt.turn === aiSide) idx = E.aiPick(level, E.viewOf(mt, aiSide));
    else {
      const open = [];
      for (let i = 0; i < n * n; i++) if (!mt.sides[1 - mt.turn].grid[i]) open.push(i);
      idx = open[Math.floor(Math.random() * open.length)];
    }
    const r = E.fire(mt, idx);
    if (!r) { legal = false; break; }
    if (r.by === aiSide) aiShots++;
  }
  return { won: mt.winner === aiSide, aiShots, legal };
}

export function arena(level, size = SIZE, again = true, games = GAMES) {
  let wins = 0, shots = 0, illegal = 0, max = 0;
  for (let g = 0; g < games; g++) {
    const r = runGame(level, size, again, g);
    if (!r.legal) { illegal++; continue; }
    if (r.won) wins++;
    shots += r.aiShots; max = Math.max(max, r.aiShots);
  }
  return { level, size, again, games, winRate: wins / games, avgShots: shots / games, max, illegal };
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  for (const size of ['classic']) for (const again of [true]) for (const level of ['hard', 'normal', 'easy']) {
    const s = arena(level, size, again, GAMES);
    console.log(`${size} again=${again} ${level}: win vs random ${(s.winRate * 100).toFixed(1)}%, avg ${s.avgShots.toFixed(2)} shots, max ${s.max}, illegal ${s.illegal}`);
  }
}
