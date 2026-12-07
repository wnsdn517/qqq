import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../web/mpoker.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// same protocol with sliced setup (opt.yield): the event loop must stay free while a step runs
for (const n of [2, 4]) {
  const P = [], cheats = []; let maxGap = 0, last = Date.now(), busy = 0;
  const timer = setInterval(() => { const t = Date.now(); maxGap = Math.max(maxGap, t - last); last = t; }, 5);
  for (let i = 0; i < n; i++) {
    P.push(M.table({ me: i, n, size: 30, yield: true, send: (m, to) => { const s = JSON.stringify(m); for (let t = 0; t < n; t++) if (t !== i && (to === undefined || to === t)) setTimeout(() => P[t].on(i, JSON.parse(s)), Math.random() * 3); } }));
    P[i].onCheat = w => cheats.push(i + ':' + w); P[i].onBusy = b => { busy += b ? 1 : 0; };
  }
  P[0].start();
  await new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { if (P.every(p => p.ready)) { clearInterval(iv); res(); } else if (Date.now() - t0 > 60000) { clearInterval(iv); rej(new Error('timeout')); } }, 20); });
  clearInterval(timer);
  ok(P.every(p => p.ready) && !cheats.length, n + 'p async setup ok ' + cheats.join('|'));
  ok(busy >= n, 'busy callbacks fired');
  ok(maxGap < 200, n + 'p event loop gap ' + maxGap + ' ms (a blocking setup would be seconds)');
  const got = []; P.forEach((p, i) => p.onCard = (j, c) => got.push(c));
  for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) P[i].draw(r * n + i);
  await new Promise(r => setTimeout(r, 400));
  ok(got.length === 2 * n && new Set(got).size === got.length, n + 'p dealing after async setup');
  P.forEach(p => p.audit()); await new Promise(r => setTimeout(r, 1500));
  ok(P.every(p => p.auditOk) && !cheats.length, n + 'p audit ok');
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
