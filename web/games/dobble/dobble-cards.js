// The round cards of Dobble: where the eight pictures of a card lie, how large and how turned (always the same for a card), and the sheet for the start screen. The pictures: Fluent Emoji, MIT, dobble-pictures.txt.
// DobbleCards.lay(id) -> [{ y, x, z, r, t }] the picture, its middle and half size in a circle of radius 1, its turn; ready: the pictures have come
(() => {
'use strict';
const N = 512, URL = '../dobble-pictures.webp', img = new Image(), ready = new Promise(ok => { img.onload = img.onerror = () => ok(); setTimeout(ok, 9000); }); img.src = URL; const kept = [];
function lay(id) {
  if (kept[id]) return kept[id]; let s = id*7919 + 13; const R = () => { s = (s*1103515245 + 12345) & 0x7fffffff; return s/0x7fffffff; }, L = Dobble.CARDS[id].map((y, i) => ({ y, i, k: R() })).sort((a, b) => a.k - b.k).map((o, i) => ({ y: o.y, t: Math.floor(R()*360), r: [.40, .36, .34, .32, .30, .28, .27, .25][i], a: R()*7 }));
  let k = 1; for (let turn = 0; turn < 60; turn++) {
    L.forEach((o, i) => { const a = i*2.4 + o.a*.3, d = i < 1 ? .15 : .3 + .4*R(); o.x = Math.cos(a)*d; o.z = Math.sin(a)*d; }); let worst = 1;
    for (let it = 0; it < 500; it++) { worst = 0; for (const a of L) { for (const b of L) if (a !== b) { const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || .01, w = (a.r + b.r)*k + .02 - d; if (w > 0) { worst = Math.max(worst, w); const p = w*.5/d; a.x -= dx*p; a.z -= dz*p; b.x += dx*p; b.z += dz*p; } } const d = Math.hypot(a.x, a.z), w = d + a.r*k - .95; if (w > 0) { worst = Math.max(worst, w); a.x *= (d - w)/d; a.z *= (d - w)/d; } } if (worst < .012) break; }
    if (worst < .012) break; k *= .985;
  }
  return kept[id] = L.map(o => ({ y: o.y, x: o.x, z: o.z, r: o.r*k, t: o.t }));
}
const cell = y => [y % 8*192, (y >> 3)*192];
function draw(g, id) { g.beginPath(); g.arc(N/2, N/2, N/2, 0, 7); g.clip(); if (id < 0) { g.fillStyle = '#ff4f7b'; g.fillRect(0, 0, N, N); g.lineWidth = N*.075; g.lineWidth = N*.016; g.strokeStyle = '#fff'; g.beginPath(); g.arc(N/2, N/2, N*.315, 0, 7); g.stroke(); g.fillStyle = '#ffd23e'; g.beginPath(); g.arc(N/2, N/2, N*.135, 0, 7); g.fill(); return; } g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); for (const o of lay(id)) { const [sx, sy] = cell(o.y), w = o.r*N; g.save(); g.translate(N/2 + o.x*N/2, N/2 + o.z*N/2); g.rotate(o.t*Math.PI/180); try { g.drawImage(img, sx, sy, 192, 192, -w/2, -w/2, w, w); } catch { } g.restore(); } }
window.DobbleCards = { W: N, H: N, cols: 4, rows: 2, BACK: 7, URL, lay, ready, sheet() { const v = document.createElement('canvas'), g = v.getContext('2d'); v.width = N*4; v.height = N*2; for (let i = 0; i < 8; i++) { g.save(); g.translate(i % 4*N, (i >> 2)*N); draw(g, i === 7 ? -1 : i*7 + 3); g.restore(); } return v; } };
})();
