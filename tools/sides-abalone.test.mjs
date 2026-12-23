// node tools/sides-abalone.test.mjs : the rules of web/abalone.html against a second reading of the official ones
// (https://www.playabalone.com/pages/rules.html): 14 marbles each; a line of 1 to 3 moves one space, in line or (2 or 3) sideways into
// empty spaces; in line it pushes a shorter line of the other side if there is a space or the edge behind it; six pushed off wins.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../web/abalone.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const from = html.indexOf('const DIRS'), R = new Function(html.slice(from, html.indexOf('/* BEGIN SIDES */')) + '\nreturn { CELLS, initState, genMoves, play, WIN_OUT };')();
const key = (q, r) => q + ',' + r, D = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]], on = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 4;
// every legal move as the position it leads to (a map from cell to side), written without looking at the page's code
function reference(s) {
  const at = new Map(R.CELLS.map(([q, r], i) => [key(q, r), s.b[i]])), out = new Map(), me = s.t, get = (q, r) => on(q, r) ? at.get(key(q, r)) : -1;
  for (const [q, r] of R.CELLS) for (let a = 0; a < 3; a++) for (let n = 1; n <= 3; n++) {
    if (n === 1 && a) continue; const L = Array.from({ length: n }, (_, k) => [q + D[a][0]*k, r + D[a][1]*k]); if (!L.every(c => get(...c) === me)) continue;
    D.forEach(([x, y], d) => {
      const next = new Map(at); let cap = 0;
      if (n > 1 && d % 3 !== a) { if (!L.every(([u, v]) => get(u + x, v + y) === 0)) return; }
      else {
        const head = d === a || n === 1 ? L[n - 1] : L[0]; let k = 1; while (get(head[0] + x*k, head[1] + y*k) === 3 - me) k++;
        const pushed = k - 1, behind = get(head[0] + x*k, head[1] + y*k); if (pushed >= n || behind === me || (behind === -1 && !pushed)) return;
        if (pushed) { next.set(key(head[0] + x, head[1] + y), 0); if (behind === -1) cap = 1; for (let j = 2; j <= k; j++) if (on(head[0] + x*j, head[1] + y*j)) next.set(key(head[0] + x*j, head[1] + y*j), 3 - me); }
      }
      for (const c of L) next.set(key(...c), 0); for (const [u, v] of L) next.set(key(u + x, v + y), me);
      out.set(R.CELLS.map(c => next.get(key(...c))).join('') + cap, 1);
    });
  }
  return [...out.keys()].sort();
}
let seed = 7; const rnd = n => (seed = (seed*48271) % 2147483647) % n; let n = 0, pushes = 0, wins = 0;
const s0 = R.initState(); assert.equal(R.CELLS.length, 61); assert.deepEqual([1, 2].map(c => s0.b.filter(v => v === c).length), [14, 14]); assert.equal(R.genMoves(s0).length, 44); assert.equal(R.WIN_OUT, 6);
for (let g = 0; g < 60; g++) for (let s = R.initState(); s.w === null;) {
  const M = R.genMoves(s); assert.deepEqual([...new Set(M.map(m => m.b.join('') + m.cap))].sort(), reference(s)); n++;
  const caps = M.filter(m => m.cap), m = caps.length ? caps[rnd(caps.length)] : M[rnd(M.length)]; pushes += m.cap; const was = s.t; s = R.play(s, m); assert.equal(s.t, 3 - was); if (s.w) { wins++; assert.equal(s.out[s.w], 6); }
}
console.log(`abalone: ${n} positions agree with the reference, ${pushes} marbles pushed off, ${wins} games won`);
