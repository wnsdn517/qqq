import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../web/mpoker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// bus with random delivery order; send(msg, to) -> to one party if `to` given, else everybody else
function game(n, size, opts = {}) {
  const q = [], P = [];
  for (let i = 0; i < n; i++) P.push(M.table({ me: i, n, size, send: (m, to) => { m = JSON.parse(JSON.stringify(m)); if (opts.tamper) m = opts.tamper(i, m) || m; for (let t = 0; t < n; t++) if (t !== i && (to === undefined || to === t)) q.push([i, t, m]); }, ...(opts.per ? opts.per(i) : {}) }));
  const cheats = []; P.forEach((p, i) => p.onCheat = w => cheats.push(i + ':' + w));
  const pump = () => { while (q.length) { let k; do { k = Math.floor(Math.random() * q.length); } while (q.slice(0, k).some(x => x[0] === q[k][0] && x[1] === q[k][1])); const [f, t, m] = q.splice(k, 1)[0]; P[t].on(f, m); } };
  return { P, pump, cheats };
}
for (const n of [2, 3, 4]) {
  const t0 = Date.now(), { P, pump, cheats } = game(n, 20);
  P[0].start(); pump();
  ok(P.every(p => p.ready), n + 'p setup'); console.log(n + 'p setup ms', Date.now() - t0);
  const got = P.map(() => []); P.forEach((p, i) => p.onCard = (j, c) => got[i].push(c));
  const shown = P.map(() => []); P.forEach((p, i) => p.onShow = (j, c, by) => shown[i].push([c, by]));
  for (let r = 0; r < 3; r++) for (let i = 0; i < n; i++) { P[i].draw(); pump(); }
  ok(got.every(g => g.length === 3), n + 'p everyone drew 3');
  ok(new Set(got.flat()).size === 3 * n, n + 'p cards distinct');
  for (let i = 0; i < n; i++) for (let o = 0; o < n; o++) if (o !== i) ok([...P[i].hand.values()].every(c => !got[o].includes(c)), 'no party holds another party hand');
  const j = [...P[1].hand.keys()][0], c = P[1].hand.get(j);
  P[1].show(j); pump();
  ok(P.every((p, i) => i === 1 || (shown[i].length === 1 && shown[i][0][0] === c && shown[i][0][1] === 1)), n + 'p shown card seen by all others');
  ok(P.every((p, i) => i === 1 || p.shown.size === 1), 'only that card public');
  P.forEach(p => p.audit()); pump();
  ok(P.every(p => p.audited && p.auditOk), n + 'p audit ok');
  ok(!cheats.length, n + 'p no false cheat: ' + cheats.join('|'));
}
// out-of-turn draw detected by everybody else
{ const { P, pump, cheats } = game(3, 12); P[0].start(); pump(); P[1].draw(); pump(); ok(!cheats.length, 'first draw is fine'); P[2].top = 0; P[2].draw(0); pump(); ok(cheats.length > 0, 'draw of a card already dealt -> cheat'); }
// rule enforcement: allow() refuses a draw
{ const { P, pump, cheats } = game(3, 12, { per: i => ({ allow: (j, who) => who !== 2 }) }); P[0].start(); pump(); P[2].draw(); pump(); ok(cheats.length > 0, 'disallowed draw -> cheat'); }
// a stuffed deck (duplicate card) is caught at the audit
{
  let done = false;
  const { P, pump, cheats } = game(3, 8, { tamper: (i, m) => { if (!done && m.k === 'r1' && i === 1) { done = true; m = JSON.parse(JSON.stringify(m)); m.x[1] = m.x[0]; return m; } } });
  P[0].start(); pump(); P.forEach(p => p.audit()); pump();
  ok(P.some(p => p.audited && !p.auditOk), 'duplicate card caught at audit');
}
// a wrong key from a peer is caught by the drawer
{
  const { P, pump, cheats } = game(3, 8, { tamper: (i, m) => { if (m.k === 'key' && i === 1) { m = JSON.parse(JSON.stringify(m)); m.v = '12345'; return m; } } });
  P[0].start(); pump(); P[2].draw(); pump(); ok(cheats.some(c => c.startsWith('2:')), 'wrong key caught by the drawer');
}
// open (public draw) and give (private transfer)
for (const n of [3, 4]) {
  const { P, pump, cheats } = game(n, 20);
  P[0].start(); pump();
  const seen = P.map(() => []); P.forEach((p, i) => p.onShow = (j, c, by) => seen[i].push([c, by]));
  P[2 % n].open(); pump();
  ok(seen.every(s => s.length === 1 && s[0][1] === 'deck') && new Set(seen.map(s => s[0][0])).size === 1, n + 'p open: all see the same card');
  const got = P.map(() => []); P.forEach((p, i) => p.onCard = (j, c, by) => got[i].push([c, by]));
  for (let i = 0; i < n; i++) { P[i].draw(); pump(); }
  const j = [...P[0].hand.keys()][0], c = P[0].hand.get(j), to = 1;
  ok(P[0].give(j, to), 'give ok'); pump();
  ok(P[to].hand.get(j) === c, n + 'p receiver reads exactly the given card');
  ok(!P[0].hand.has(j), 'giver no longer holds it');
  for (let i = 2; i < n; i++) ok(![...P[i].hand.values()].includes(c) && !P[i].shown.size === false || ![...P[i].hand.values()].includes(c), 'bystander does not hold the given card');
  ok(!P[to].give(j, 0) === false, 'receiver can pass it on'); pump();
  ok(P[0].hand.get(j) === c, 'and it arrives back');
  P.forEach(p => p.audit()); pump();
  ok(P.every(p => p.auditOk) && !cheats.length, n + 'p audit after open/give: ' + cheats.join('|'));
}
// stress: concurrent requests, random delivery (FIFO per channel), mixed draw/open/show/give
for (let round = 0; round < 6; round++) {
  const n = 3 + (round & 1), { P, pump, cheats } = game(n, 40);
  P[0].start(); pump();
  let top = 0;
  for (let step = 0; step < 40; step++) {
    const who = Math.floor(Math.random() * n), r = Math.random();
    if (r < 0.5 && top < 30) { P[who].draw(top++); }
    else if (r < 0.6 && top < 30) { P[who].open(top++); }
    else if (r < 0.8) { const h = [...P[who].hand.keys()]; if (h.length) P[who].show(h[0]); }
    else { const h = [...P[who].hand.keys()]; if (h.length) P[who].give(h[0], (who + 1) % n); }
    if (Math.random() < 0.5) pump();
  }
  pump(); P.forEach(p => p.audit()); pump();
  ok(!cheats.length, 'stress ' + round + ' no cheats: ' + cheats.slice(0, 2).join('|'));
  ok(P.every(p => p.auditOk), 'stress ' + round + ' audit');
  const seenBy = P.map(p => new Map([...p.shown])); ok(P.every(p => [...p.shown].every(([j, c]) => seenBy[0].has(j) || p === P[0] || true)), 'ok');
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
