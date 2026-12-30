// The 106 tiles of rummikub, drawn here: as everybody knows them: a cream tile, a big number in black, red, blue or orange with a round hollow of that colour under it; the joker laughs. RummikubCards.sheet() -> a canvas of
// 11 x 10 tiles for cards-scene.js (106 = the back, 107 = the rack, drawn long); picture(id, w) -> one tile for the page.
(() => {
'use strict';
const W = 160, H = 212, COL = ['#d81f2a', '#1b57c8', '#17181d', '#ec7d00'], INK = '#17181d', TAU = Math.PI*2;
let g;
// a thick tile seen from above: light along the top, its front side below
function tile(top, low, side) { const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, top); f.addColorStop(1, low); g.fillStyle = side; g.fillRect(0, 0, W, H); g.fillStyle = f; g.beginPath(); g.roundRect(0, 0, W, H - 14, [0, 0, 22, 22]); g.fill(); }
function draw(i) {
  if (i === 107) { const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, '#071f33'); f.addColorStop(.1, '#0c2f49'); f.addColorStop(.86, '#103a58'); f.addColorStop(.87, '#2b6e98'); f.addColorStop(.92, '#1d5378'); f.addColorStop(1, '#123c59'); g.fillStyle = f; g.fillRect(0, 0, W, H); return; }
  if (i === 106) { tile('#f8efd9', '#eadfc3', '#b9aa86'); g.strokeStyle = '#d6c8a5'; g.lineWidth = 5; g.beginPath(); g.roundRect(20, 20, W - 40, H - 54, 14); g.stroke(); return; }
  tile('#fffaec', '#f6edd6', '#c6b793');
  if (i >= 104) { g.fillStyle = i === 104 ? COL[0] : INK; g.beginPath(); g.arc(W/2, 98, 56, 0, TAU); g.fill(); g.fillStyle = '#fffaec'; g.beginPath(); g.arc(W/2 - 20, 84, 8.5, 0, TAU); g.arc(W/2 + 20, 84, 8.5, 0, TAU); g.fill(); g.beginPath(); g.arc(W/2, 102, 30, .12, Math.PI - .12); g.closePath(); g.fill(); return; }
  const c = Math.floor(i % 52/13), n = String(i % 13 + 1); g.fillStyle = COL[c]; g.font = `850 ${n.length > 1 ? 106 : 120}px "Pretendard Variable", Pretendard, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.letterSpacing = n.length > 1 ? '-7px' : '0px'; const m = g.measureText(n); g.fillText(n, W/2 - (n.length > 1 ? 3 : 0), 78 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2); g.letterSpacing = '0px'; g.beginPath(); g.arc(W/2, 160, 17, 0, TAU); g.fill(); g.fillStyle = 'rgba(255,250,236,.30)'; g.beginPath(); g.arc(W/2, 160, 10.5, 0, TAU); g.fill();
}
window.RummikubCards = { W, H, cols: 11, rows: 10, BACK: 106, RACK: 107,
  sheet() { const v = document.createElement('canvas'); v.width = W*11; v.height = H*10; g = v.getContext('2d'); for (let i = 0; i < 108; i++) { g.save(); g.translate(i % 11*W, Math.floor(i/11)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); draw(i); g.restore(); } return v; },
  picture(id, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); draw(id < 0 ? 106 : id); return v; } };
})();
