import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../web/mpoker.js');
// setup cost per party count (all parties in one process = worst case; each real browser only does its own share)
for (const n of [2, 3, 4, 5, 6, 8]) {
  const q = [], P = [], cpu = new Array(n).fill(0);
  for (let i = 0; i < n; i++) P.push(M.table({ me: i, n, size: 54, send: (m, to) => { const s = JSON.stringify(m); for (let t = 0; t < n; t++) if (t !== i && (to === undefined || to === t)) q.push([i, t, JSON.parse(s), s.length]); } }));
  let bytes = 0, msgs = 0; const t0 = Date.now();
  P[0].start();
  while (q.length) { const [f, t, m, len] = q.shift(); bytes += len; msgs++; const a = process.hrtime.bigint(); P[t].on(f, m); cpu[t] += Number(process.hrtime.bigint() - a) / 1e6; }
  const setup = Date.now() - t0;
  // one full deal of 5 cards each + 1 open, count messages
  let dm = 0, db = 0;
  const t1 = Date.now();
  for (let r = 0; r < 5; r++) for (let i = 0; i < n; i++) P[i].draw();
  P[0].open();
  while (q.length) { const [f, t, m, len] = q.shift(); db += len; dm++; P[t].on(f, m); }
  console.log(`n=${n}: setup total ${setup} ms, per-party CPU max ${Math.max(...cpu).toFixed(0)} ms, ${msgs} msgs ${(bytes / 1024).toFixed(0)} KB; deal ${n * 5 + 1} cards: ${Date.now() - t1} ms CPU total, ${dm} msgs ${(db / 1024).toFixed(1)} KB`);
}
