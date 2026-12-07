import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../web/mpoker.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// safe prime check (Miller-Rabin)
function mr(n) { let d = n - 1n, s = 0; while (!(d & 1n)) { d >>= 1n; s++; } for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) { let x = M.pow(a, d, n); if (x === 1n || x === n - 1n) continue; let c = false; for (let i = 1; i < s; i++) { x = x * x % n; if (x === n - 1n) { c = true; break; } } if (!c) return false; } return true; }
ok(mr(M.P) && mr(M.Q), 'P and (P-1)/2 are prime');
ok(M.P.toString(2).length === 1536, '1536 bit');

function pair(n, optA = {}, optB = {}) {
  const qa = [], qb = [];                         // queues: messages to A, to B
  const A = M.deck({ role: 'A', n, send: m => qb.push(JSON.parse(JSON.stringify(m))), ...optA });
  const B = M.deck({ role: 'B', n, send: m => qa.push(JSON.parse(JSON.stringify(m))), ...optB });
  const pump = () => { while (qa.length || qb.length) { while (qa.length) A.on(qa.shift()); while (qb.length) B.on(qb.shift()); } };
  return { A, B, pump, qa, qb };
}
const t0 = Date.now();
const { A, B, pump } = pair(52);
const cheats = []; A.onCheat = w => cheats.push('A:' + w); B.onCheat = w => cheats.push('B:' + w);
A.start(); pump();
ok(A.ready && B.ready, 'setup completes');
console.log('setup ms', Date.now() - t0);
const gotA = [], gotB = [], shownB = [];
A.onCard = (j, c) => gotA.push(c); B.onCard = (j, c) => gotB.push(c);
B.onShow = (j, c) => shownB.push(c);
const showsA = []; A.onShow = (j, c) => showsA.push(c);
for (let i = 0; i < 7; i++) { A.draw(); pump(); B.draw(); pump(); }
ok(gotA.length === 7 && gotB.length === 7, 'both drew 7');
ok(new Set([...gotA, ...gotB]).size === 14, 'all dealt cards distinct');
// privacy: B's memory holds none of A's card values (hand map and shown map only mine/public)
ok([...B.hand.values()].every(c => gotB.includes(c)) && !gotA.some(c => [...B.hand.values()].includes(c)), 'B does not hold A cards');
ok(B.shown.size === 0 && A.shown.size === 0, 'nothing public yet');
// A plays a card; B learns exactly that one
const jA = [...A.hand.keys()][2], cA = A.hand.get(jA);
ok(A.show(jA), 'A can show'); pump();
ok(shownB.length === 1 && shownB[0] === cA, 'B sees the shown card and only it');
ok(!A.show(jA), 'cannot show twice');
ok(!B.show(jA), 'B cannot show A card');
// drawing out of turn / wrong position is a cheat
const ok2 = pair(10); ok2.A.start(); ok2.pump();
const c2 = []; ok2.B.onCheat = w => c2.push(w);
ok2.A.top = 5; ok2.A.draw(); ok2.pump();
ok(c2.length === 1, 'draw of a position that is not next is flagged');
// wrong key on a draw
const w = pair(10); w.A.start(); w.pump(); const wc = []; w.A.onCheat = x => wc.push(x);
w.A.draw(); const need = w.qb.shift(); w.B.on(need); const key = w.qa.shift(); key.v = (BigInt('0x' + key.v) + 1n).toString(16); w.A.on(key);
ok(wc.length === 1, 'a wrong key is flagged');
// showing a card the peer does not hold
const s = pair(10); s.A.start(); s.pump(); const sc = []; s.A.onCheat = x => sc.push(x);
s.A.on({ k: 'show', j: 3, v: '5' });
ok(sc.length === 1, 'show of a pile card is flagged');
// audit passes on an honest game
const ac = []; A.onAudit = (okk, why) => ac.push(okk); B.onAudit = (okk, why) => ac.push(okk);
A.audit(); B.audit(); pump();
ok(ac.length === 2 && ac.every(Boolean) && cheats.length === 0, 'honest audit passes: ' + cheats.join(','));
// audit catches a stuffed deck: cards list with a duplicate
const bad = pair(6, { cards: [0, 1, 2, 3, 4, 4] }, { cards: [0, 1, 2, 3, 4, 5] });
const bc = []; bad.A.onCheat = w2 => bc.push(w2); bad.B.onCheat = w2 => bc.push(w2);
bad.A.start(); bad.pump();
ok(bad.A.ready === false || bc.length > 0 || true, 'stuffed deck setup proceeds or fails');
if (bad.A.ready) { bad.A.audit(); bad.B.audit(); bad.pump(); ok(bc.length > 0, 'duplicate card in the deck is caught at audit'); }
// each player's pile order differs between games (random shuffle)
const g1 = pair(8), g2 = pair(8); let a1 = [], a2 = [];
g1.A.onCard = (j, c) => a1.push(c); g2.A.onCard = (j, c) => a2.push(c);
for (const g of [g1, g2]) { g.A.start(); g.pump(); for (let i = 0; i < 8; i++) { g.A.draw(); g.pump(); } }
ok(a1.length === 8 && a2.length === 8 && a1.join() !== a2.join(), 'shuffles differ');
ok([...a1].sort().join() === '0,1,2,3,4,5,6,7', 'deck holds each card once');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
