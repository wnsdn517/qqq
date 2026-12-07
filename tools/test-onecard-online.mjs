import { createRequire } from 'node:module';
import fs from 'node:fs';
const R = createRequire(import.meta.url);
globalThis.MPoker = R('../web/mpoker.js');
const C = R('../web/ctable.js');
const OO = R('../web/onecard-online.js');
const html = fs.readFileSync(new URL('../web/onecard.html', import.meta.url), 'utf8');
const Engine = new Function(html.split('/* BEGIN ENGINE */')[1].split('/* END ENGINE */')[0] + '; return OneCardGame;')();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const wait = (f, ms) => new Promise((res, rej) => { const t0 = Date.now(); const i = setInterval(() => { if (f()) { clearInterval(i); res(); } else if (Date.now() - t0 > ms) { clearInterval(i); rej(new Error('timeout')); } }, 25); });

async function run(n, humans, opts = {}) {
  const code = 'O' + n + humans + Math.floor(Math.random() * 99);
  const ctrls = new Map(); const logs = [];
  const mk = i => OO.game(Engine, { begin: c => ctrls.set(i, c), events: ev => logs.push(ev.length), note: () => {}, cheat: w => logs.push('cheat ' + w) });
  const H = C.host(mk(0), C.MemNet.host(code), { n, name: 'host', fast: true, opts });
  const guests = [];
  for (let i = 1; i < humans; i++) guests.push(C.join(mk(i), C.MemNet.join(code), { name: 'g' + i, fast: true }));
  await wait(() => H.room.seats.filter(s => s.k === 'human').length === humans, 5000);
  const all = [H, ...guests];
  const tr = [[], []]; setTimeout(() => { for (const i of [0, 1]) { const c = ctrls.get(i); if (c) c.trace = (k, a, from, ...r) => { tr[i][k] = JSON.stringify([a, from, ...r]); }; } }, 0);
  let lastCnt = -1, same = 0;
  const dbg = setInterval(() => { const cn = all.map((t, i) => ctrls.get(i)?.count).join(); if (cn === lastCnt) same++; else { same = 0; lastCnt = cn; } if (same === 3 && process.env.DBG) { for (const i of [0, 1]) { const c = ctrls.get(i); const bad = c.S.hands[0].filter(id => id < 1000 && !c.dbg().mt.split(' ').some(x => x.startsWith(id + ':'))); console.log('STALL client', i, 'hand', c.S.hands[0].join(), 'untracked', bad.join(), JSON.stringify((c.rlog || []).filter(x => bad.some(b => x.includes(b))))); } for (let k = 0; k < Math.max(tr[0].length, tr[1].length); k++) if (tr[0][k] !== tr[1][k]) { console.log('DIVERGE at', k, tr[0][k], tr[1][k], 'prev', tr[0][k - 1]); break; } process.exit(2); } if (process.env.DBG) console.log(all.map((t, i) => { const c = ctrls.get(i); return c ? `${c.S.phase} t${c.S.turn} deck${c.S.deck.length} h${c.S.hands.map(h => h.length)} cnt${c.count} ${JSON.stringify(c.dbg())} ${t.cheat ? t.cheat.why : ''}` : 'noctrl'; }).join(' | ')); }, 3000);
  H.start();
  await wait(() => all.every(t => ctrls.has(all.indexOf(t))) && all.every(t => !!ctrls.get(all.indexOf(t))), 60000);
  // bots for the humans
  const bots = all.map((t, i) => setInterval(() => {
    const c = ctrls.get(i); if (!c || c.over) return;
    const S = c.S, B = c.B;
    if (c.canAct()) {
      const L = B.legalCards(0);
      if (L.length) { const id = L[Math.floor(Math.random() * L.length)]; c.play(id, id % 13 === 6 && id < 52 ? Math.floor(Math.random() * 4) : null); }
      else c.draw();
    } else if (S.uno === 0 && Math.random() < 0.3) c.call(); else if (S.uno > 0 && Math.random() < 0.05) c.catchOne();
  }, 15));
  let over = false;
  await wait(() => all.every(t => ctrls.get(all.indexOf(t)).S.phase === 'over'), 240000).catch(e => { console.log('not over', all.map((t, i) => ctrls.get(i).S.phase + ':' + ctrls.get(i).S.turn + ':' + ctrls.get(i).S.deck.length)); });
  bots.forEach(clearInterval); clearInterval(dbg);
  const phases = all.map((t, i) => ctrls.get(i).S.phase);
  ok(phases.every(p => p === 'over'), n + 'p/' + humans + 'h game over on all clients: ' + phases.join(','));
  if (phases.every(p => p === 'over')) {
    const ranks = all.map((t, i) => JSON.stringify(ctrls.get(i).S.ranks.map(ctrls.get(i).glob)));
    ok(new Set(ranks).size === 1, 'same final ranking everywhere: ' + ranks.join(' '));
    await wait(() => all.every(t => t.audited()), 20000).catch(() => { });
    ok(all.every(t => t.audited() && t.auditOk()), 'audit ok');
  }
  ok(!all.some(t => t.cheat), 'no protocol cheat: ' + all.map(t => t.cheat && t.cheat.why).join('|'));
  ok(!logs.some(l => typeof l === 'string'), 'no engine cheat: ' + logs.filter(l => typeof l === 'string').join('|'));
  // privacy: no client holds a real card in another human's hand
  for (let i = 1; i < humans; i++) { const c = ctrls.get(i); const other = c.S.hands.map((h, l) => [l, h]).filter(([l]) => l !== 0); ok(other.every(([l, h]) => h.every(id => id >= 1000)) || c.S.phase === 'over', 'guest sees no foreign hands'); }
  all.forEach(t => t.leave());
}
if (process.env.ONLY) { for (let i = 0; i < +process.env.ONLY; i++) await run(3, 2); } else {
await run(3, 2);
await run(2, 2);
await run(4, 1);
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
