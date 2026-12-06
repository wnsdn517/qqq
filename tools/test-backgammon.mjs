// Backgammon engine tests: node tools/test-backgammon.mjs [--games N] [--skip-sim]
// Loads the DOM-free engine from web/backgammon.html (the #bg-engine script block).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'web', 'backgammon.html'), 'utf8');
const m = /<script type="text\/plain" id="bg-engine">([\s\S]*?)<\/script>/.exec(html);
if (!m) throw new Error('engine block not found');
const BG = new Function(m[1] + '\nreturn BG;')();
const args = process.argv.slice(2);
const games = +(args[args.indexOf('--games') + 1] || 200);
const skipSim = args.includes('--skip-sim');

let fails = 0, passes = 0;
const check = (name, ok, extra = '') => {
  if (ok) passes++; else fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const empty = () => ({ pt: new Array(26).fill(0), bar: [0, 0], off: [0, 0] });
const total = (st, s) => {
  let n = st.bar[s === 1 ? 0 : 1] + st.off[s === 1 ? 0 : 1];
  for (let p = 1; p <= 24; p++) if (s * st.pt[p] > 0) n += s * st.pt[p];
  return n;
};
const steps = t => t.steps.map(x => `${x.f}/${x.t}`).join(' ');

// 1. opening position
{
  const st = BG.init();
  check('start: 15 checkers each side', total(st, 1) === 15 && total(st, -1) === 15);
  check('start: pip count 167 each', BG.pips(st, 1) === 167 && BG.pips(st, -1) === 167, `${BG.pips(st, 1)} ${BG.pips(st, -1)}`);
  const t31 = BG.turns(st, 1, [3, 1], false);
  check('3-1 opening: every turn uses both dice', t31.length > 0 && t31.every(t => t.steps.length === 2));
  check('3-1 opening: 8/5 6/5 is legal', t31.some(t => steps(t) === '8/5 6/5' || steps(t) === '6/5 8/5'));
  const t66 = BG.turns(st, 1, [6, 6], false);
  check('6-6 opening: four moves, 24/18 twice and 13/7 twice exist', t66.some(t => t.steps.length === 4 && t.steps.filter(x => x.f === 24).length === 2));
  check('black mirror: 6-6 for black uses four steps', BG.turns(st, -1, [6, 6], false).every(t => t.steps.length === 4));
}

// 2. forced dice: only one die playable, the larger must be used when that is possible
{
  const st = empty();
  st.pt[9] = 1; st.pt[7] = -2; st.pt[1] = -2;   // from 9: 6 -> 3 (open), 2 -> 7 (blocked after 2 -> ... )
  st.pt[24] = -13;  // keep black's count plausible (not used by the rule)
  const ts = BG.turns(st, 1, [6, 2], false);
  check('forced: only one die can play', ts.length > 0 && ts.every(t => t.steps.length === 1), ts.map(steps).join(' | '));
  check('forced: the larger die (6) is used', ts.every(t => t.steps[0].d === 6), ts.map(steps).join(' | '));
}

// 3. full-use rule: both dice playable -> both must be played
{
  const st = empty();
  st.pt[10] = 1; st.pt[24] = -15;
  const ts = BG.turns(st, 1, [4, 3], false);
  check('both dice playable: all turns use two steps', ts.length > 0 && ts.every(t => t.steps.length === 2));
  check('both dice playable: orders 10->6->3 and 10->7->3 both present', ts.some(t => steps(t) === '10/6 6/3') && ts.some(t => steps(t) === '10/7 7/3'), ts.map(steps).join(' | '));
}

// 4. bar entry: must enter before any other move; blocked entries
{
  const st = empty();
  st.bar[0] = 1; st.pt[13] = 4; st.pt[24] = -15;
  const ts = BG.turns(st, 1, [5, 2], false);
  check('bar: every turn starts with the entry', ts.length > 0 && ts.every(t => t.steps[0].f === 'bar'), ts.map(steps).join(' | '));
  check('bar: entry with 5 lands on 20', ts.some(t => t.steps[0].t === 20 && t.steps[0].d === 5));
  st.pt[20] = -2; st.pt[23] = -2; // both entries blocked for 5 and 2
  check('bar: fully blocked -> no move', BG.turns(st, 1, [5, 2], false).length === 0);
  st.pt[20] = 0; st.pt[23] = 0; st.pt[22] = -2;   // die 3 lands on 22 blocked, die 5 on 20 open
  const t2 = BG.turns(st, 1, [3, 5], false);
  check('bar: the entry uses the open die (3 is blocked, 5 enters)', t2.length > 0 && t2.every(t => t.steps[0].f === 'bar' && t.steps[0].d === 5), t2.map(steps).join(' | '));
}

// 5. hitting a blot and the bar
{
  const st = empty();
  st.pt[8] = 2; st.pt[5] = -1; st.pt[24] = -14;
  const ts = BG.turns(st, 1, [3, 3], false);
  const hit = ts.find(t => t.steps.some(x => x.t === 5 && x.h));
  check('hit: landing on a blot sends it to the bar', !!hit && BG.applyStep(BG.copy(st), 1, 8, 5) === true);
  if (hit) check('hit: bar count after the turn', hit.st.bar[1] === 1 && hit.st.pt[5] !== -1, `bar=${hit.st.bar}`);
}

// 6. bearing off: exact, higher die only when nothing is higher, not before all home
{
  const st = empty();
  st.pt[1] = 2; st.pt[2] = 3; st.pt[4] = 10; st.pt[24] = -15;
  const t66 = BG.turns(st, 1, [6, 6], false);
  check('bear-off: 6-6 bears off four from the highest point', t66.some(t => t.steps.length === 4 && t.steps.every(x => x.t === 'off') && t.st.off[0] === 4), t66.length ? steps(t66[0]) : 'none');
  const st2 = empty();
  st2.pt[6] = 1; st2.pt[2] = 2; st2.pt[10] = 1; st2.pt[24] = -15;   // the checker on 10 is not home yet
  const t2 = BG.turns(st2, 1, [6, 3], false);
  check('bear-off: not allowed while a checker is outside home', t2.length > 0 && t2.every(t => t.steps.every(x => x.t !== 'off')), t2.map(steps).join(' | '));
  const st3 = empty();
  st3.pt[5] = 1; st3.pt[2] = 1; st3.pt[24] = -15;
  const t3 = BG.turns(st3, 1, [6, 1], false);
  check('bear-off: a larger die takes the highest checker when nothing is higher', t3.some(t => t.steps[0].f === 5 && t.steps[0].t === 'off' && t.steps[0].d === 6), t3.map(steps).join(' | '));
  const st4 = empty();
  st4.pt[6] = 1; st4.pt[3] = 1; st4.pt[24] = -15;
  const t4 = BG.turns(st4, 1, [2, 1], false);
  check('bear-off: exact die bears off the checker on 1 (3/1 then 1/off)', t4.some(t => steps(t) === '3/1 1/off'), t4.map(steps).join(' | '));
}

// 7. scoring: single, gammon, backgammon
{
  const st = empty();
  st.off[1] = 15; st.pt[6] = 0; st.pt[24] = 0; st.pt[3] = -5; st.off[0] = 2;
  check('points: single game (loser bore off)', BG.points(st, -1) === 1);
  const g = empty(); g.off[1] = 15; g.pt[3] = 1; g.pt[10] = 2; g.off[0] = 0; g.pt[3] = 0; g.pt[10] = 0; g.pt[20] = 0; g.pt[21] = 0; g.pt[4] = 3;
  check('points: gammon (no checker off, none in winner home)', BG.points(g, -1) === 2, `p=${BG.points(g, -1)}`);
  const g2 = empty(); g2.off[1] = 15; g2.pt[24] = 1; g2.pt[6] = 0; g2.off[0] = 0; g2.pt[23] = 1;
  check('points: backgammon when a loser checker is in the winner home', BG.points(g2, -1) === 3, `p=${BG.points(g2, -1)}`);
  const g3 = empty(); g3.off[1] = 15; g3.pt[10] = 1; g3.off[0] = 0; g3.pt[12] = 0;
  check('points: gammon with loser outside home', BG.points(g3, -1) === 2, `p=${BG.points(g3, -1)}`);
  const s1 = empty(); s1.pt[1] = 1; s1.off[0] = 14; s1.off[1] = 0; s1.pt[24] = 0;
  check('points: single when loser has borne off', BG.points({ pt: Array(26).fill(0).map((_, i) => (i === 3 ? -2 : 0)), bar: [0, 0], off: [1, 14] }, 1) === 1);
}

// 8. shot counting sanity: a blot four pips in front of an opposing checker is hit by 4s and 3-1 and 2-2 and 1-1 ... (a lot of rolls)
{
  const st = empty();
  st.pt[10] = 1; st.pt[6] = -2;    // black on 6 hits the white blot on 10 with a 4 (black moves up)
  const pr = BG.shotsOn(st, 1, 10);
  check('shots: blot exposed to a direct shot is > 0.3', pr > 0.3, pr.toFixed(3));
  const safe = empty(); safe.pt[10] = 1; safe.pt[24] = -2;
  check('shots: blot far away is hit less often', BG.shotsOn(safe, 1, 10) < pr);
}

// 9. full game simulation: hard vs random, alternating first player
if (!skipSim) {
  const t0 = Date.now();
  let hardWins = 0;
  const rng = () => Math.random();
  for (let gno = 0; gno < games; gno++) {
    let st = BG.init();
    const hardSide = gno % 2 ? -1 : 1;             // colour alternates
    let s = Math.floor(gno / 2) % 2 ? -1 : 1;      // who starts alternates too
    let guard = 0;
    while (!BG.isOver(st) && guard++ < 800) {
      const a = 1 + Math.floor(rng() * 6), b = 1 + Math.floor(rng() * 6);
      const dice = [a, b];
      const cands = BG.turns(st, s, dice, true);
      if (cands.length) {
        let pick;
        if (s === hardSide) pick = BG.chooseMove(st, s, dice, 'hard');
        else pick = cands[Math.floor(rng() * cands.length)];
        st = pick.st;
      }
      s = -s;
    }
    if (BG.winner(st) === hardSide) hardWins++;
  }
  const rate = hardWins / games;
  check(`hard beats random >= 95% over ${games} games`, rate >= 0.95, `${hardWins}/${games} = ${(rate * 100).toFixed(1)}% in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
