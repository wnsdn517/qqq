// The 90 cards, ten nobles and three backs of Splendor, drawn here: a ground of cut facets in the colour the card stands for, that stone large, the points, and what it costs in round stones with their number.
// SplendorCards.sheet() -> 10 x 11 cells for cards-scene.js (id = cell, 100..102 the backs of the three rows); picture(id, w) -> one card; stone(c, size) -> svg of a stone.
(() => {
'use strict';
const W = 232, H = 316, TAU = Math.PI*2, HUE = [['#f4f7ff', '#b9c6e4', '#7f8fb8'], ['#5aa2ff', '#1f62e8', '#0b2f94'], ['#3fdc9a', '#0fa066', '#04553a'], ['#ff7466', '#e02a3a', '#7f0d25'], ['#6a6f8e', '#33364d', '#14151f'], ['#ffe27a', '#f7b21c', '#a86a00']], INK = '#12131d', FONT = '"Pretendard Variable", Pretendard, "Arial Black", sans-serif';
// the outline of each stone (unit size) and its table: diamond, sapphire, emerald, ruby, onyx
const poly = (n, r, a = 0, sx = 1, sy = 1) => Array.from({ length: n }, (_, i) => { const t = a + i/n*TAU; return [Math.cos(t)*r*sx, Math.sin(t)*r*sy]; });
const SHAPE = [{ o: [[-.62, -.62], [.62, -.62], [1, -.18], [0, .95], [-1, -.18]], i: [[-.36, -.36], [.36, -.36], [.5, -.18], [0, .38], [-.5, -.18]] }, { o: poly(10, 1, .314, .86, 1), i: poly(10, .56, .314, .86, 1) }, { o: [[-.42, -.95], [.42, -.95], [.74, -.62], [.74, .62], [.42, .95], [-.42, .95], [-.74, .62], [-.74, -.62]], i: [[-.24, -.6], [.24, -.6], [.42, -.42], [.42, .42], [.24, .6], [-.24, .6], [-.42, .42], [-.42, -.42]] }, { o: poly(6, 1, TAU/12), i: poly(6, .56, TAU/12) }, { o: poly(8, .98, TAU/16), i: poly(8, .58, TAU/16) }, { o: poly(12, .95), i: poly(12, .6) }];
let g; const mix = (a, b, k) => { const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v)*k).toString(16).padStart(2, '0')).join(''); };
const path = l => { g.beginPath(); l.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
// the facets round the table take the light from the upper left
const faces = c => { const { o, i } = SHAPE[c], n = o.length, l = []; for (let k = 0; k < n; k++) { const q = (k + 1) % n, mx = o[k][0] + o[q][0], my = o[k][1] + o[q][1], d = Math.hypot(mx, my) || 1, light = .5 + .5*(-.6*mx - .8*my)/d; l.push([[o[k], o[q], i[q], i[k]], light > .5 ? mix(HUE[c][1], HUE[c][0], (light - .5)*1.7) : mix(HUE[c][2], HUE[c][1], light*1.8)]); } l.push([i, mix(HUE[c][1], HUE[c][0], .42)]); return l; };
function stone(c, x, y, r) { g.save(); g.translate(x, y); g.scale(r, r); g.lineJoin = 'round'; for (const [l, f] of faces(c)) { path(l); g.fillStyle = g.strokeStyle = f; g.lineWidth = .02; g.fill(); g.stroke(); } g.restore(); }
function text(t, x, y, size, col, edge, stroke = 0) { g.font = `850 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const m = g.measureText(t), b = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2; if (stroke) { g.lineJoin = 'round'; g.strokeStyle = edge; g.lineWidth = stroke; g.strokeText(t, x, y + b); } g.fillStyle = col; g.fillText(t, x, y + b); }
// a ground of large facets: finer from row to row
function ground(seed, a, b, n) {
  let s = seed*7919 + 17; const r = () => (s = (s*16807) % 2147483647)/2147483647, P = [], cx = n, cy = Math.round(n*1.4); for (let y = 0; y <= cy; y++) for (let x = 0; x <= cx; x++) P.push([(x + (x && x < cx ? (r() - .5)*.8 : 0))*W/cx, (y + (y && y < cy ? (r() - .5)*.8 : 0))*H/cy]);
  g.fillStyle = b; g.fillRect(0, 0, W, H); const at = (x, y) => P[y*(cx + 1) + x]; for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) for (const t of r() < .5 ? [[at(x, y), at(x + 1, y), at(x, y + 1)], [at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)]] : [[at(x, y), at(x + 1, y), at(x + 1, y + 1)], [at(x, y), at(x + 1, y + 1), at(x, y + 1)]]) { const my = (t[0][1] + t[1][1] + t[2][1])/3/H, f = mix(a, b, Math.max(0, Math.min(1, my*.95 + (r() - .5)*.42))); path(t); g.fillStyle = g.strokeStyle = f; g.lineWidth = 1; g.fill(); g.stroke(); }
}
const pip = (c, n, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = HUE[c][1]; if (!c) g.fillStyle = '#f1f5ff'; if (c === 4) g.fillStyle = '#23253a'; g.fill(); g.lineWidth = r*.13; g.strokeStyle = c ? 'rgba(255,255,255,.92)' : 'rgba(28,36,66,.85)'; g.stroke(); text(String(n), x, y, r*1.36, c ? '#fff' : INK); };
function card(id) {
  const k = Splendor.CARDS[id], [a, b, d] = HUE[k.c]; ground(id + 1, k.c ? mix(a, b, .35) : '#e6ecfb', k.c ? mix(b, d, .72) : '#8a98bf', 3 + k.t);
  const r = k.c < 2 ? 52 : 48; path(SHAPE[k.c].o.map(([x, y]) => [W - 68 + x*r, 70 + y*r])); g.lineJoin = 'round'; g.lineWidth = 13; g.strokeStyle = k.c ? '#fff' : '#3b4a78'; g.stroke(); stone(k.c, W - 68, 70, r); if (k.pts) text(String(k.pts), 48, 62, 92, '#fff', k.c ? mix(d, '#000000', .35) : '#2a3558', 13);
  // the price stands below, two and two
  const l = k.cost.map((n, c) => [c, n]).filter(x => x[1]); l.forEach(([c, n], i) => { const q = l.length - 1 - i; pip(c, n, 50 + (q % 2)*86, H - 50 - (q >> 1)*86, 38); });
}
function noble(id) { const k = Splendor.CARDS[id]; g.save(); g.scale(1, H/W); g.fillStyle = '#efe6ff'; g.fillRect(0, 0, W, W); const G2 = g.createLinearGradient(0, 0, W, W); G2.addColorStop(0, '#fbf7ff'); G2.addColorStop(1, '#c9b6f4'); g.fillStyle = G2; g.fillRect(0, 0, W, W);
  // a crown, and the points
  g.fillStyle = '#6a3fd0'; path([[92, 96], [84, 34], [116, 62], [146, 20], [176, 62], [208, 34], [200, 96]]); g.fill(); g.fillRect(92, 102, 108, 14); text('3', 44, 66, 84, '#3a1f86');
  const l = k.cost.map((n, c) => [c, n]).filter(x => x[1]), s = 66, gap = (W - l.length*s)/(l.length + 1); l.forEach(([c, n], i) => { const x = gap + i*(s + gap); g.beginPath(); g.roundRect(x, 142, s, 74, 12); g.fillStyle = c === 0 ? '#ffffff' : c === 4 ? '#23253a' : HUE[c][1]; g.fill(); g.lineWidth = 5; g.strokeStyle = c ? '#fff' : '#66749c'; g.stroke(); text(String(n), x + s/2, 179, 54, c ? '#fff' : INK); }); g.restore(); }
function back(t) { const [a, b] = [['#2dbfa6', '#06434a'], ['#ffb347', '#8a3a10'], ['#8b7bff', '#23146e']][t]; ground(900 + t, a, b, 4); g.fillStyle = 'rgba(8,8,24,.28)'; g.beginPath(); g.arc(W/2, H/2 - 14, 74, 0, TAU); g.fill(); g.fillStyle = '#fff'; path(SHAPE[0].o.map(([x, y]) => [W/2 + x*48, H/2 - 14 + y*48])); g.fill(); }
// what lies on a stone's token: the cut stone alone, nothing round it
const token = c => { const r = W*.42; g.save(); g.scale(1, H/W); g.lineJoin = 'round'; path(SHAPE[c].o.map(([x, y]) => [W/2 + x*r, W/2 + y*r])); g.lineWidth = 20; g.strokeStyle = '#fff'; g.stroke(); stone(c, W/2, W/2, r); g.restore(); };
const draw = id => id >= 103 ? token(id - 103) : id >= 100 ? back(id - 100) : id >= 90 ? noble(id) : card(id);
window.SplendorCards = { W, H, cols: 10, rows: 11, BACK: 100, HUE,
  sheet() { const v = document.createElement('canvas'); v.width = W*10; v.height = H*11; g = v.getContext('2d'); for (let i = 0; i < 109; i++) { g.save(); g.translate(i % 10*W, Math.floor(i/10)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); draw(i); g.restore(); } return v; },
  picture(id, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); draw(id); return v; },
  stone: c => `<svg viewBox="-1.05 -1.05 2.1 2.1" aria-hidden="true">${faces(c).map(([l, f]) => `<path fill="${f}" stroke="${f}" stroke-width=".02" d="M${l.map(p => p.map(v => v.toFixed(2)).join(' ')).join('L')}Z"/>`).join('')}</svg>` };
})();
