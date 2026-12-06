// Sea battle engine test: node tools/seabattle-test.mjs [games]
// Loads the DOM-free engine block from web/seabattle.html, checks placement validity and
// reports the average number of shots the AI needs to sink a random fleet, per level.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'web', 'seabattle.html'), 'utf8').replace(/\r\n/g, '\n');
const m = /<script>\n(\/\/ ---------- engine \+ AI[\s\S]*?)\n<\/script>/.exec(html);
if (!m) throw new Error('engine block not found in web/seabattle.html');
const E = new Function(`${m[1]}\nreturn ENGINE();`)();

const GAMES = Number(process.argv[2]) || 1000;
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL:', msg); } };

// ---- canPlace sanity ----
{
  const n = 10, a = { len: 3, r: 0, c: 0, h: true };
  check(E.canPlace(n, [], a, true), 'ship fits on empty sea');
  check(!E.canPlace(n, [], { len: 3, r: 0, c: 8, h: true }, true), 'ship off the right edge rejected');
  check(!E.canPlace(n, [], { len: 3, r: 8, c: 0, h: false }, true), 'ship off the bottom edge rejected');
  check(!E.canPlace(n, [a], { len: 2, r: 0, c: 3, h: false }, true), 'touching ship rejected with no-touch');
  check(E.canPlace(n, [a], { len: 2, r: 0, c: 3, h: false }, false), 'touching ship allowed without no-touch');
  check(!E.canPlace(n, [a], { len: 2, r: 1, c: 3, h: false }, true), 'diagonal touch rejected with no-touch');
  check(E.canPlace(n, [a], { len: 2, r: 1, c: 3, h: false }, false), 'diagonal touch allowed without no-touch');
}

// ---- placement validity over many random fleets ----
const RUNS = 1000;
for (const size of ['classic', 'small']) for (const noTouch of [true, false]) for (const hard of [false, true]) {
  const { n, lens } = E.CONF[size];
  let made = 0;
  for (let i = 0; i < RUNS; i++) {
    const fl = E.randomFleet(n, lens, noTouch, Math.random, hard);
    if (!fl) continue;
    made++;
    if (!E.validFleet(n, lens, fl, noTouch)) { check(false, `invalid random fleet ${size} noTouch=${noTouch} hard=${hard}`); break; }
    const cells = fl.flatMap(s => E.cells(s).map(([r, c]) => r * n + c));
    check(new Set(cells).size === cells.length, 'ships overlap');
  }
  check(made === RUNS, `randomFleet failed ${RUNS - made} times (${size}, noTouch=${noTouch}, hard=${hard})`);
  console.log(`placement ${size} noTouch=${noTouch} hard=${hard}: ${made}/${RUNS} valid`);
}

// ---- games: AI (player 1) against a random fleet, shots counted until the AI sinks all ships ----
function play(level, size, again, noTouch) {
  const { n, lens } = E.CONF[size];
  const rules = { n, lens, again, noTouch };
  const f0 = E.randomFleet(n, lens, noTouch, Math.random, false);
  const f1 = E.randomFleet(n, lens, noTouch, Math.random, level === 'hard');
  const mt = E.newMatch(rules, [f0, f1]);
  let aiShots = 0, guard = 0;
  while (mt.winner < 0 && guard++ < 2000) {
    let idx;
    if (mt.turn === 1) idx = E.aiPick(level, E.viewOf(mt, 1));
    else { const open = []; for (let i = 0; i < n * n; i++) if (!mt.sides[1].grid[i]) open.push(i); idx = open[Math.floor(Math.random() * open.length)]; }
    const r = E.fire(mt, idx);
    if (!r) { check(false, `illegal shot by AI level=${level}`); return null; }
    if (r.by === 1) aiShots++;
  }
  // a sunk ship must be fully marked 3, and the AI must never have shot an already-shot cell (checked by fire)
  return aiShots;
}

const summary = [];
for (const size of ['classic', 'small']) for (const again of [true, false]) {
  for (const level of ['easy', 'normal', 'hard']) {
    const t0 = Date.now(); let sum = 0, cnt = 0, max = 0;
    for (let g = 0; g < GAMES; g++) {
      const s = play(level, size, again, true);
      if (s == null) continue;
      sum += s; cnt++; max = Math.max(max, s);
    }
    const avg = sum / cnt;
    summary.push(`${size} again=${again} ${level}: avg ${avg.toFixed(1)} shots, max ${max} (${cnt} games, ${Date.now() - t0} ms)`);
  }
}
console.log(summary.join('\n'));

// hard AI must stay within the budget on the classic 10x10 board
const hardClassic = summary.find(s => s.startsWith('classic again=true hard'));
const hardAvg = Number(/avg ([\d.]+)/.exec(hardClassic)[1]);
check(hardAvg <= 45, `hard AI average ${hardAvg} exceeds 45 shots on 10x10`);
const normalAvg = Number(/avg ([\d.]+)/.exec(summary.find(s => s.startsWith('classic again=true normal')))[1]);
const easyAvg = Number(/avg ([\d.]+)/.exec(summary.find(s => s.startsWith('classic again=true easy')))[1]);
check(hardAvg < normalAvg && normalAvg < easyAvg, `levels not ordered: easy ${easyAvg} normal ${normalAvg} hard ${hardAvg}`);

console.log(failures ? `${failures} failure(s)` : 'all checks passed');
process.exit(failures ? 1 : 0);
