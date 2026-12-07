import { createRequire } from 'node:module';
const R = createRequire(import.meta.url);
globalThis.MPoker = R('../web/mpoker.js');
const C = R('../web/ctable.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const wait = (f, ms = 60000) => new Promise((res, rej) => { const t0 = Date.now(); const i = setInterval(() => { if (f()) { clearInterval(i); res(); } else if (Date.now() - t0 > ms) { clearInterval(i); rej(new Error('timeout ' + f)); } }, 20); });

// a tiny game: everybody draws 3 cards from a hidden 20-card deck, one draw per action, then somebody plays one card face up; game over
const hands = {};
const game = {
  id: 'test', name: 'test', min: 2, max: 4,
  create(env) {
    const rec = hands[env.me] = { cards: new Map(), shown: [], log: [], deck: null };
    let ctr = 0, count = 0;
    const total = env.n * 3;
    return {
      async start() {
        rec.deck = await env.mp('d', 20);
        if (env.isHost) for (let r = 0; r < 3; r++) for (let s = 0; s < env.n; s++) env.act({ k: 'draw', s }, 0 + (env.aiSeats.includes(s) ? s : 0)) ;
      },
      onAction(a, from, seq) {
        rec.log.push([from, a]);
        if (a.k === 'draw') {
          const j = ctr++;
          for (const seat of [env.me, ...env.aiSeats]) if (a.s === seat) { const D = rec.deck.of(seat); D.onCard = (jj, c) => rec.cards.set(seat + ':' + jj, c); D.draw(j); }
          count++;
          if (count === total && env.isHost) env.act({ k: 'done' }, 0);
        } else if (a.k === 'done') env.finish('ok');
      },
    };
  },
};
async function run(n, humans) {
  const code = 'T' + n + humans;
  const hnet = C.MemNet.host(code);
  const H = C.host(game, hnet, { n, name: 'host' });
  const guests = [];
  for (let i = 1; i < humans; i++) { const g = C.join(game, C.MemNet.join(code), { name: 'g' + i }); guests.push(g); }
  await wait(() => H.room.seats.filter(s => s.k === 'human').length === humans);
  for (const k of Object.keys(hands)) delete hands[k];
  const all = [H, ...guests];
  const shown = [];
  H.start();
  await wait(() => all.every(t => t.audited && t.audited()) && Object.keys(hands).length >= humans);
  ok(all.every(t => t.auditOk()), n + 'p/' + humans + 'h audit ok');
  ok(!all.some(t => t.cheat), n + 'p/' + humans + 'h no cheat: ' + all.map(t => t.cheat && t.cheat.why).join('|'));
  // every human saw exactly 3 own cards; all dealt cards distinct across the table
  const mine = all.map(t => [...hands[t.me].cards.entries()]);
  ok(all.every((t, i) => mine[i].filter(([k]) => k.startsWith(t.me + ':')).length === 3), 'each human has 3 cards');
  const aiCards = [...hands[0].cards.entries()].filter(([k]) => k.split(':')[0] !== '0').length;
  const flat = [...hands[0].cards.values(), ...guests.flatMap((g, i) => [...hands[g.me].cards.values()])];
  ok(new Set(flat).size === flat.length, 'no duplicate cards between host(+AI) and guests');
  // privacy: a guest never holds a card dealt to somebody else
  for (const g of guests) for (const [k, c] of hands[g.me].cards) ok(k.startsWith(g.me + ':'), 'guest holds only own cards');
  all.forEach(t => t.leave());
}
await run(2, 2);
await run(4, 2);
await run(4, 1);
await run(3, 3);
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
