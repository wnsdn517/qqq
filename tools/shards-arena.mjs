// Arena for the 조각 영토 AI: NEW (web/shards.html on this branch) vs OLD (the previous AI, from git).
//   node tools/shards-arena.mjs [--new hard] [--old hard] [--games 40] [--ms 300] [--oms N] [--jobs 6]
//        [--old-file path.html] [--np '{"A":0.8}'] [--op '{...}']
// OLD defaults to web/shards.html at commit c5864ec (main before shards-v2), read with `git show`.
// Both sides play the old rules (no rock cells, no early result: ENGINE({ rocks: false, early: false })), so only the AI differs.
// Each side gets --ms / --oms per move (the search budget). Sides alternate who moves first. Win = strictly more points.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OLD_COMMIT = 'c5864ec';
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const engineSource = html => {
  const m = /<script>\n(\/\/ ---------- engine \+ AI[\s\S]*?)\n<\/script>/.exec(html.replace(/\r\n/g, '\n'));
  if (!m) throw new Error('engine block not found');
  return m[1];
};
const loadEngine = (html, opt) => new Function(`${engineSource(html)}\nreturn ENGINE(${JSON.stringify(opt)});`)();

if (isMainThread) {
  const games = Number(arg('games', 40)), jobs = Math.min(Number(arg('jobs', 6)), games);
  const oldFile = arg('old-file');
  const oldHtml = oldFile ? readFileSync(path.resolve(oldFile), 'utf8')
    : execFileSync('git', ['show', `${OLD_COMMIT}:web/shards.html`], { cwd: root, encoding: 'utf8', maxBuffer: 16 << 20 });
  const opts = {
    newHtml: readFileSync(path.join(root, 'web', 'shards.html'), 'utf8'), oldHtml,
    rules: { rocks: false, early: false },
    nl: arg('new', 'hard'), ol: arg('old', 'hard'), ms: arg('ms', '300'), oms: arg('oms', arg('ms', '300')),
    np: arg('np'), op: arg('op'), OPEN: Number(arg('open', 4)),
  };
  const res = []; let done = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise((ok, bad) => {
    const ids = []; for (let g = j; g < games; g += jobs) ids.push(g);
    const w = new Worker(new URL(import.meta.url), { workerData: { ...opts, ids } });
    w.on('message', r => { res.push(r); done++; if (process.env.V) console.log(`game ${r.g + 1}: new ${r.ns} : old ${r.os}`); });
    w.on('error', bad); w.on('exit', ok);
  })));
  if (res.length !== games) throw new Error(`only ${res.length} of ${games} games finished`);
  let w = 0, d = 0, l = 0, worst = 0, dsum = 0, asum = 0, diff = 0, early = 0;
  for (const r of res) {
    if (r.ns > r.os) w++; else if (r.ns === r.os) d++; else l++;
    worst = Math.max(worst, r.worst); dsum += r.depth; asum += r.avg; diff += r.ns - r.os; if (r.end === 'decided') early++;
  }
  console.log(`NEW ${opts.nl} (${arg('np', 'default params')}) vs OLD ${opts.ol} (${oldFile || OLD_COMMIT}), old rules`);
  console.log(`${games} games, ${opts.ms} ms/move: W ${w} D ${d} L ${l} -> win ${(w / games * 100).toFixed(1)}% (wins + half draws ${((w + d / 2) / games * 100).toFixed(1)}%), avg margin ${(diff / games).toFixed(1)}`);
  console.log(`NEW avg depth ${(dsum / games).toFixed(1)}, avg ${(asum / games).toFixed(0)} ms/move, worst ${worst} ms, early results ${early}, ${((Date.now() - t0) / 1000).toFixed(0)} s, jobs ${jobs}`);
} else {
  const { newHtml, oldHtml, rules, nl, ol, ms, oms, np, op, ids, OPEN } = workerData;
  const NEW = loadEngine(newHtml, rules), OLD = loadEngine(oldHtml, rules);
  const npar = np ? JSON.parse(np) : undefined, opar = op ? JSON.parse(op) : undefined;
  // games come in pairs that share a random opening (OPEN random placements) and swap colours, so the AIs
  // (deterministic apart from the clock) do not simply mirror each other
  for (const g of ids) {
    const newFirst = g % 2 === 0, who = newFirst ? ['new', 'old'] : ['old', 'new'];
    let seed = (Math.floor(g / 2) + 1) * 2654435761 % 4294967296;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const st = NEW.newGame(); let guard = 0, worst = 0, sum = 0, cnt = 0, dsum = 0;
    for (let k = 0; k < OPEN && !st.over; k++) {
      const ms = NEW.moves(st, st.turn, false);
      if (!ms.length) { NEW.advance(st); continue; }
      NEW.apply(st, ms[Math.floor(rnd() * ms.length)]); NEW.advance(st);
    }
    while (!st.over) {
      if (++guard > 200) throw new Error('game did not end');
      const isNew = who[st.turn] === 'new', E = isNew ? NEW : OLD, level = isNew ? nl : ol;
      const t0 = Date.now();
      const mv = E.aiPick(st, level, { budget: Number(isNew ? ms : oms), params: isNew ? npar : opar });
      const dt = Date.now() - t0;
      if (isNew) { worst = Math.max(worst, dt); sum += dt; cnt++; dsum += E.stats?.depth || 0; }
      if (!mv || !NEW.fits(st, mv.p, mv.pi, mv.o, mv.r, mv.c)) throw new Error('illegal AI move');
      NEW.apply(st, mv); NEW.advance(st);
    }
    parentPort.postMessage({ g, end: st.end, ns: st.score[newFirst ? 0 : 1], os: st.score[newFirst ? 1 : 0], worst, avg: sum / Math.max(cnt, 1), depth: dsum / Math.max(cnt, 1) });
  }
}
