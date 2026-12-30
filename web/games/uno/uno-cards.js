// The 108 cards of uno and the back, drawn here in the form everybody knows: a white rim, one full colour, a slanting white oval with the number in that colour, the number again in two corners. No logo of any maker.
// UnoCards.sheet() -> a canvas of 10 x 11 cards for cards-scene.js (id = cell, 108 = the back); picture(id, w) -> one card for the page.
(() => {
'use strict';
const W = 232, H = 374, COL = ['#e8202f', '#ffc400', '#17a34a', '#1766e0'], INK = '#15151a', WHITE = '#ffffff', TAU = Math.PI*2;
let g;
const ground = c => { g.fillStyle = WHITE; g.fillRect(0, 0, W, H); g.fillStyle = c; g.beginPath(); g.roundRect(13, 13, W - 26, H - 26, 18); g.fill(); };
const oval = (f, k = 1) => { g.save(); g.translate(W/2, H/2); g.rotate(.46); g.beginPath(); g.ellipse(0, 0, 84*k, 146*k, 0, 0, TAU); g.fillStyle = f; g.fill(); g.restore(); };
// a slanting heavy figure with a dark edge that falls to the lower left
function text(t, x, y, size, col, edge = size*.075) {
  g.save(); g.translate(x, y); g.transform(1, 0, -.12, 1, 0, 0); g.font = `900 ${size}px "Pretendard Variable", Pretendard, "Arial Black", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; const m = g.measureText(t), b = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2;
  if (edge) { g.strokeStyle = g.fillStyle = INK; g.lineWidth = edge; g.strokeText(t, 0, b); g.fillText(t, -edge*.8, b + edge*.8); g.strokeText(t, -edge*.8, b + edge*.8); } g.fillStyle = col; g.fillText(t, 0, b); g.restore();
}
const ringed = (draw, w, col) => { g.lineCap = g.lineJoin = 'round'; for (const [s, k] of [[INK, w*1.42], [col, w]]) { g.strokeStyle = s; g.lineWidth = k; draw(); } };
// 10 the next one waits: a circle with a bar; 11 the other way round: two arrows
function sign(v, x, y, s, col) {
  if (v === 10) return ringed(() => { g.beginPath(); g.arc(x, y, s*.8, 0, TAU); g.moveTo(x - s*.52, y + s*.52); g.lineTo(x + s*.52, y - s*.52); g.stroke(); }, s*.32, col);
  ringed(() => { for (const k of [1, -1]) { g.save(); g.translate(x, y); g.rotate(.5); g.scale(k, k); g.beginPath(); g.moveTo(-s*.42, s*.74); g.lineTo(-s*.42, -s*.66); g.moveTo(-s*.84, -s*.26); g.lineTo(-s*.42, -s*.72); g.lineTo(0, -s*.26); g.stroke(); g.restore(); } }, s*.27, col);
}
// the oval in the four colours of a black card
function four(x, y, k) { g.save(); g.translate(x, y); g.rotate(.46); [[0, Math.PI], [3, -Math.PI/2], [2, 0], [1, Math.PI/2]].forEach(([c, a]) => { g.beginPath(); g.moveTo(0, 0); g.ellipse(0, 0, 84*k, 146*k, 0, a, a + Math.PI/2); g.closePath(); g.fillStyle = COL[c]; g.fill(); }); g.beginPath(); g.ellipse(0, 0, 84*k, 146*k, 0, 0, TAU); g.strokeStyle = WHITE; g.lineWidth = 9*Math.sqrt(k); g.stroke(); g.restore(); }
const corners = f => { f(43, 50); g.save(); g.translate(W, H); g.rotate(Math.PI); f(43, 50); g.restore(); };
// a few small cards laid over one another: how many the next one draws
function fan(list, w) { const h = w*1.5; list.forEach(([c, x, y]) => { g.save(); g.translate(W/2 + x, H/2 + y); g.transform(1, 0, -.16, 1, 0, 0); g.fillStyle = COL[c]; g.strokeStyle = INK; g.lineWidth = 13; g.beginPath(); g.roundRect(-w/2, -h/2, w, h, 9); g.stroke(); g.strokeStyle = WHITE; g.lineWidth = 8; g.stroke(); g.fill(); g.restore(); }); }
function face(id) {
  if (id >= 100) { ground(INK); if (id < 104) { four(W/2, H/2, 1); corners((x, y) => four(x, y, .16)); } else { oval(WHITE); fan([[3, -26, 14], [2, 12, -30], [0, -8, 44], [1, 34, 4]], 54); corners((x, y) => text('+4', x + 4, y, 44, WHITE, 0)); } return; }
  const c = id/25 | 0, o = id % 25, v = o <= 9 ? o : o <= 18 ? o - 9 : o <= 20 ? 10 : o <= 22 ? 11 : 12;
  ground(COL[c]); oval(WHITE); if (v === 10 || v === 11) sign(v, W/2, H/2, 62, COL[c]); else if (v === 12) fan([[c, -20, 24], [c, 20, -24]], 74); else text(String(v), W/2 + 4, H/2, 178, COL[c], 12);
  if (v === 6 || v === 9) { g.fillStyle = INK; g.fillRect(W/2 - 48, H/2 + 84, 76, 9); }
  corners((x, y) => v === 10 || v === 11 ? sign(v, x, y, 17, WHITE) : text(v === 12 ? '+2' : String(v), x + (v === 12 ? 4 : 0), y, v === 12 ? 44 : 54, WHITE, 5));
}
function back() { ground(INK); oval(COL[0]); g.save(); g.translate(W/2, H/2); g.rotate(.46); g.beginPath(); g.ellipse(0, 0, 62, 118, 0, 0, TAU); g.strokeStyle = COL[1]; g.lineWidth = 10; g.stroke(); g.restore(); }
window.UnoCards = { W, H, cols: 10, rows: 11, BACK: 108, COL,
  sheet() { const v = document.createElement('canvas'); v.width = W*10; v.height = H*11; g = v.getContext('2d'); for (let i = 0; i < 109; i++) { g.save(); g.translate(i % 10*W, Math.floor(i/10)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); i < 108 ? face(i) : back(); g.restore(); } return v; },
  picture(id, w = 58) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); id < 0 || id === 108 ? back() : face(id); return v; } };
})();
