// The 26 tiles of the Da Vinci code, drawn here: black ones with a white number, white ones with a black one, a bar for the joker. DavinciCards.sheet() -> 7 x 4 faces for cards-scene.js (solid): colour*13 + number, 26 and 27 the bare backs.
(() => {
'use strict';
const W = 160, H = 240, BODY = ['#24262f', '#f6f7fb'], INK = ['#ffffff', '#171922']; let g;
function draw(i) {
  const c = i > 25 ? i - 26 : i/13 | 0, v = i % 13; g.fillStyle = BODY[c]; g.fillRect(0, 0, W, H); if (i > 25) return; g.fillStyle = INK[c]; if (v === 12) { g.beginPath(); g.roundRect(38, H/2 - 11, 84, 22, 11); g.fill(); return; }
  const t = String(v), two = t.length > 1; g.font = `850 ${two ? 112 : 136}px "Pretendard Variable", Pretendard, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.letterSpacing = two ? '-7px' : '0px'; const m = g.measureText(t); g.fillText(t, W/2 - (two ? 3 : 0), H/2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2); g.letterSpacing = '0px'; if (v === 6 || v === 9) { g.beginPath(); g.roundRect(50, 190, 60, 10, 5); g.fill(); }
}
window.DavinciCards = { W, H, cols: 7, rows: 4, BACK: 26,
  sheet() { const v = document.createElement('canvas'); v.width = W*7; v.height = H*4; g = v.getContext('2d'); for (let i = 0; i < 28; i++) { g.save(); g.translate(i % 7*W, Math.floor(i/7)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); draw(i); g.restore(); } return v; },
  picture(id, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); g.beginPath(); g.roundRect(0, 0, W, H, 24); g.clip(); draw(id); return v; } };
})();
