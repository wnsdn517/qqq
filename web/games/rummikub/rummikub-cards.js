// The 106 tiles of rummikub, drawn here as everybody knows them: a tall cream tile, a big number in black, red, blue or orange high on it and a round hollow below; the joker laughs. Only the face is drawn, the thickness is real
// (cards-scene.js, solid). RummikubCards.sheet() -> a canvas of 11 x 10 faces (106 = the back, 107 = the rack); picture(id, w) -> one tile for the page.
(() => {
'use strict';
const W = 160, H = 224, COL = ['#d5131f', '#1450c4', '#15161a', '#ee7a00'], CREAM = '#faf3e1', TAU = Math.PI*2;
let g;
function hollow(x, y, r) { const f = g.createLinearGradient(x - r, y - r, x + r, y + r); f.addColorStop(0, '#c9bc99'); f.addColorStop(.55, '#ebe1c8'); f.addColorStop(1, '#fffdf3'); g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = 'rgba(120,100,60,.28)'; g.lineWidth = 2; g.stroke(); }
function draw(i) {
  g.fillStyle = i === 107 ? '#0c2f49' : CREAM; g.fillRect(0, 0, W, H); if (i >= 106) return;
  hollow(W/2, 176, 25);
  if (i >= 104) { const c = COL[i === 104 ? 0 : 2]; g.fillStyle = c; g.beginPath(); g.arc(W/2, 82, 54, 0, TAU); g.fill(); g.fillStyle = CREAM; for (const x of [-19, 19]) { g.beginPath(); g.ellipse(W/2 + x, 68, 8, 11, 0, 0, TAU); g.fill(); } g.beginPath(); g.arc(W/2, 84, 32, .10, Math.PI - .10); g.closePath(); g.fill(); g.fillStyle = c; g.beginPath(); g.arc(W/2, 176, 9, 0, TAU); g.fill(); return; }
  const c = Math.floor(i % 52/13), n = String(i % 13 + 1), two = n.length > 1; g.fillStyle = COL[c]; g.font = `800 ${two ? 118 : 136}px "Pretendard Variable", Pretendard, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.letterSpacing = two ? '-9px' : '0px'; const m = g.measureText(n); g.fillText(n, W/2 - (two ? 4 : 0), 82 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2); g.letterSpacing = '0px'; g.beginPath(); g.arc(W/2, 176, 9, 0, TAU); g.fill();
}
window.RummikubCards = { W, H, cols: 11, rows: 10, BACK: 106, RACK: 107,
  sheet() { const v = document.createElement('canvas'); v.width = W*11; v.height = H*10; g = v.getContext('2d'); for (let i = 0; i < 108; i++) { g.save(); g.translate(i % 11*W, Math.floor(i/11)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); draw(i); g.restore(); } return v; },
  picture(id, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); g.beginPath(); g.roundRect(0, 0, W, H, 24); g.clip(); draw(id < 0 ? 106 : id); return v; } };
})();
