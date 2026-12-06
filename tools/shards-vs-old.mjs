// NEW (web/shards.html) vs OLD (any other shards html) arena, parallel in worker threads.
//   node tools/shards-vs-old.mjs <old.html> [--nl hard] [--ol hard] [--games 30] [--ms N] [--oms N] [--jobs 6]
//        [--np '{"A":0.8}'] [--op '{...}']      (np/op = AI params passed as aiPick option `params`)
// Games alternate who moves first. --ms/--oms override the per-move budget of NEW/OLD (default: each level's own).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (file, opt = {}) => {
  const html = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = /<script>\n(\/\/ ---------- engine \+ AI[\s\S]*?)\n<\/script>/.exec(html);
  if (!m) throw new Error('engine block not found in ' + file);
  return new Function(`${m[1]}\nreturn ENGINE(${JSON.stringify(opt)});`)();
};
// --rules main: both sides play the rules of the old engine (no rock cells, no early result), so only the AI differs
const RULES = process.argv.includes('--rules') && process.argv[process.argv.indexOf('--rules') + 1] === 'main' ? { rocks: false, early: false } : {};
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };

if (isMainThread) {
  const oldFile = process.argv[2];
  if (!oldFile || oldFile.startsWith('--')) { console.error('usage: shards-vs-old.mjs <old.html> [options]'); process.exit(1); }
  const games = Number(arg('games', 30)), jobs = Math.min(Number(arg('jobs', 6)), games);
  const opts = { rules: RULES, oldFile: path.resolve(oldFile), nl: arg('nl', 'hard'), ol: arg('ol', 'hard'), ms: arg('ms'), oms: arg('oms'), np: arg('np'), op: arg('op') };
  const res = []; let done = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise((ok, bad) => {
    const ids = []; for (let g = j; g < games; g += jobs) ids.push(g);
    const w = new Worker(new URL(import.meta.url), { workerData: { ...opts, ids } });
    w.on('message', r => { res.push(r); done++; if (process.env.V) console.log(`game ${r.g + 1}: new ${r.ns} : old ${r.os} (${r.g % 2 ? 'old' : 'new'} first) depth~${r.depth.toFixed(1)} avg ${r.avg.toFixed(0)}ms worst ${r.worst}ms`); });
    w.on('error', bad); w.on('exit', ok);
  })));
  let w = 0, d = 0, l = 0, worst = 0, dsum = 0, asum = 0, diff = 0;
  for (const r of res) { if (r.ns > r.os) w++; else if (r.ns === r.os) d++; else l++; worst = Math.max(worst, r.worst); dsum += r.depth; asum += r.avg; diff += r.ns - r.os; }
  console.log(`NEW ${opts.nl} vs OLD ${opts.ol}: ${games} games, W ${w} D ${d} L ${l} -> ${((w + d / 2) / games * 100).toFixed(1)}% (strict wins ${(w / games * 100).toFixed(1)}%), avg margin ${(diff / games).toFixed(1)}`);
  console.log(`NEW avg depth ${(dsum / games).toFixed(1)}, avg ${(asum / games).toFixed(0)} ms/move, worst ${worst} ms, ${((Date.now() - t0) / 1000).toFixed(0)} s, jobs ${jobs}`);
} else {
  const { oldFile, nl, ol, ms, oms, np, op, ids, rules } = workerData;
  const NEW = load(path.join(root, 'web', 'shards.html'), rules), OLD = load(oldFile, rules);
  const npar = np ? JSON.parse(np) : undefined, opar = op ? JSON.parse(op) : undefined;
  for (const g of ids) {
    const newFirst = g % 2 === 0, who = newFirst ? ['new', 'old'] : ['old', 'new'];
    const st = NEW.newGame(); let guard = 0, worst = 0, sum = 0, cnt = 0, dsum = 0;
    while (!st.over) {
      if (++guard > 200) throw new Error('game did not end');
      const isNew = who[st.turn] === 'new', E = isNew ? NEW : OLD, level = isNew ? nl : ol;
      const budget = isNew ? (ms ? Number(ms) : undefined) : (oms ? Number(oms) : undefined);
      const t0 = Date.now();
      const mv = E.aiPick(st, level, { budget, params: isNew ? npar : opar });
      const dt = Date.now() - t0;
      if (isNew) { worst = Math.max(worst, dt); sum += dt; cnt++; dsum += E.stats?.depth || 0; }
      if (!mv || !NEW.fits(st, mv.p, mv.pi, mv.o, mv.r, mv.c)) throw new Error('illegal AI move');
      NEW.apply(st, mv); NEW.advance(st);
    }
    parentPort.postMessage({ g, ns: st.score[newFirst ? 0 : 1], os: st.score[newFirst ? 1 : 0], worst, avg: sum / Math.max(cnt, 1), depth: dsum / Math.max(cnt, 1) });
  }
}
