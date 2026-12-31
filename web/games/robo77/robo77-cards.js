// The cards of Lobo 77, drawn here: plain numbers in ink on white, and one full colour for every kind that does something else, so that it is known without reading. No drawing or logo of any maker.
// Robo77Cards.sheet() -> a canvas of 7 x 3 cards for cards-scene.js; of(id) -> the cell of a card id (20 = the back); picture(id, w) -> one card for the page.
(() => {
'use strict';
const W = 232, H = 350, INK = '#171a3d', FACES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 22, 33, 44, 55, 66, 76, 0, -10, 'two', 'rev'];
const SKIN = k => k === 'two' ? ['#ffb700', INK] : k === 'rev' ? ['#ff2f78', '#fff'] : k === -10 ? ['#0fa958', '#fff'] : k === 0 ? ['#00a6c8', '#fff'] : k === 76 ? ['#14141b', '#ff4a4a'] : k % 11 === 0 ? ['#6a35ff', '#fff'] : ['#ffffff', INK]; let g;
const ground = c => { g.fillStyle = c; g.fillRect(0, 0, W, H); };
function text(t, x, y, size, col, room = 1e9) { g.font = `900 ${size}px "Pretendard Variable", Pretendard, "Arial Black", sans-serif`; g.letterSpacing = (-size*.05) + 'px'; const w = g.measureText(t).width; if (w > room) { size *= room/w; g.font = `900 ${size}px "Pretendard Variable", Pretendard, "Arial Black", sans-serif`; g.letterSpacing = (-size*.05) + 'px'; } g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const m = g.measureText(t); g.fillStyle = col; g.fillText(t, x - size*.025, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2); g.letterSpacing = '0px'; }
// the other way round: two bent arrows after one another
function turn(x, y, r, col) { g.strokeStyle = g.fillStyle = col; g.lineWidth = r*.34; g.lineCap = 'butt'; for (const a of [0, Math.PI]) { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.arc(0, 0, r, -Math.PI*.93, -Math.PI*.2); g.stroke(); g.translate(Math.cos(-Math.PI*.2)*r, Math.sin(-Math.PI*.2)*r); g.rotate(Math.PI*.33); g.beginPath(); g.moveTo(-r*.46, -r*.02); g.lineTo(r*.46, -r*.02); g.lineTo(0, r*.56); g.closePath(); g.fill(); g.restore(); } }
function face(i) {
  if (i > 19) { ground(INK); g.strokeStyle = '#6a35ff'; g.lineWidth = 20; for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(W/2, H/2, 22 + k*40, 0, 7); g.globalAlpha = 1 - k*.12; g.stroke(); } g.globalAlpha = 1; g.fillStyle = '#ff2f78'; g.beginPath(); g.arc(W/2, H/2, 25, 0, 7); g.fill(); return; }
  const k = FACES[i], [bg, fg] = SKIN(k), say = k === 'two' ? '×2' : k === -10 ? '−10' : String(k); ground(bg);
  if (k === 'rev') turn(W/2, H/2, 58, fg); else text(say, W/2, H/2, 172, fg, W - 34); if (k === 6 || k === 9) { g.fillStyle = fg; g.fillRect(W/2 - 40, H/2 + 82, 80, 11); }
  for (const a of [0, 1]) { g.save(); if (a) { g.translate(W, H); g.rotate(Math.PI); } if (k === 'rev') turn(40, 42, 14, fg); else text(say, say.length > 2 ? 46 : 40, 40, 44, fg); g.restore(); }
}
const of = id => id < 24 ? id/3 | 0 : id < 32 ? 8 : id < 38 ? 9 + id - 32 : id === 38 ? 15 : id < 43 ? 16 : id < 47 ? 17 : id < 51 ? 18 : 19;
window.Robo77Cards = { W, H, cols: 7, rows: 3, BACK: 20, of,
  sheet() { const v = document.createElement('canvas'); v.width = W*7; v.height = H*3; g = v.getContext('2d'); for (let i = 0; i < 21; i++) { g.save(); g.translate(i % 7*W, Math.floor(i/7)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); face(i); g.restore(); } return v; },
  picture(i, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; v.style.width = w + 'px'; v.style.borderRadius = w*.1 + 'px'; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); face(i); return v; } };
})();
