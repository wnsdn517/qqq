// The 106 tiles of rummikub, drawn here as everybody knows them: a tall cream tile, a big number in black, red, blue or orange high on it and a round hollow below; the joker laughs. Only the face is drawn, the thickness is real
// (cards-scene.js, solid). RummikubCards.sheet() -> a canvas of 11 x 10 faces (106 = the back, 107 = the rack); picture(id, w) -> one tile for the page.
(() => {
'use strict';
const W = 160, H = 224, COL = ['#d5131f', '#1450c4', '#15161a', '#ee7a00'], CREAM = '#faf3e1', TAU = Math.PI*2;
let g;
function hollow(x, y, r) { const f = g.createLinearGradient(x - r, y - r, x + r, y + r); f.addColorStop(0, '#c9bc99'); f.addColorStop(.55, '#ebe1c8'); f.addColorStop(1, '#fffdf3'); g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = 'rgba(120,100,60,.28)'; g.lineWidth = 2; g.stroke(); }
// the jester: a laughing face under a cap with three points and bells, in one colour on the cream
function joker(c) {
  g.lineJoin = g.lineCap = 'round'; g.fillStyle = g.strokeStyle = c;
  g.beginPath(); g.arc(80, 98, 36, 0, TAU); g.fillStyle = '#fffaf0'; g.fill(); g.lineWidth = 7; g.stroke();
  g.fillStyle = c; g.fill(new Path2D('M38 92C38 72 32 62 17 66C20 34 50 32 62 56C62 40 69 26 80 17C91 26 98 40 98 56C110 32 140 34 143 66C128 62 122 72 122 92C96 81 64 81 38 92Z'));
  for (const [x, y] of [[17, 71], [80, 16], [143, 71]]) { g.beginPath(); g.arc(x, y, 9.5, 0, TAU); g.fill(); g.beginPath(); g.arc(x - 2.500, y - 2.500, 3, 0, TAU); g.save(); g.fillStyle = '#fffaf0'; g.fill(); g.restore(); }
  for (const x of [66, 94]) { g.beginPath(); g.ellipse(x, 101, 5, 6.500, 0, 0, TAU); g.fill(); }
  g.beginPath(); g.arc(80, 110, 17, .12, Math.PI - .12); g.closePath(); g.fill(); g.beginPath(); g.arc(80, 176, 9, 0, TAU); g.fill();
}
function draw(i) {
  g.fillStyle = i === 107 ? '#0c2f49' : CREAM; g.fillRect(0, 0, W, H); if (i >= 106) return;
  hollow(W/2, 176, 25);
  if (i >= 104) { joker(COL[i === 104 ? 0 : 2]); return; }
  const c = Math.floor(i % 52/13), n = String(i % 13 + 1), two = n.length > 1; g.fillStyle = COL[c]; g.font = `800 ${two ? 118 : 136}px "Pretendard Variable", Pretendard, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.letterSpacing = two ? '-9px' : '0px'; const m = g.measureText(n); g.fillText(n, W/2 - (two ? 4 : 0), 82 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2); g.letterSpacing = '0px'; g.beginPath(); g.arc(W/2, 176, 9, 0, TAU); g.fill();
}
window.RummikubCards = { W, H, cols: 11, rows: 10, BACK: 106, RACK: 107,
  sheet() { const v = document.createElement('canvas'); v.width = W*11; v.height = H*10; g = v.getContext('2d'); for (let i = 0; i < 108; i++) { g.save(); g.translate(i % 11*W, Math.floor(i/11)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); draw(i); g.restore(); } return v; },
  picture(id, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); g.beginPath(); g.roundRect(0, 0, W, H, 24); g.clip(); draw(id < 0 ? 106 : Rummikub.base(id)); return v; } };
})();
