// The 52 cards of hold'em, drawn here: a big number and a big suit that can be read when the card is small, and the blue back. HoldemCards.sheet() -> a canvas of 10 x 6 cards for cards-scene.js
(() => {
'use strict';
const W = 252, H = 352, RANK = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'], INK = ['#1a2440', '#e2304a', '#e2304a', '#1a2440'], WASH = ['#dfe6f6', '#fde2e2', '#fde2e2', '#dfe6f6'];
const SUIT = ['M50 6C58 26 92 38 92 62C92 80 70 86 57 73C58 84 62 91 69 95H31C38 91 42 84 43 73C30 86 8 80 8 62C8 38 42 26 50 6Z', 'M50 93C28 70 6 55 6 33C6 10 38 4 50 27C62 4 94 10 94 33C94 55 72 70 50 93Z', 'M50 4L88 50 50 96 12 50Z', 'M50 5A20 20 0 0 1 66 37A20.500 20.500 0 1 1 57 68C58 82 62 91 69 95H31C38 91 42 82 43 68A20.500 20.500 0 1 1 34 37A20 20 0 0 1 50 5Z'].map(d => new Path2D(d));
let g; const suit = (s, x, y, k, f) => { g.save(); g.translate(x, y); g.scale(k/100, k/100); g.fillStyle = f; g.fill(SUIT[s]); g.restore(); };
const shape = (d, f, x, y, k) => { g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = f; g.fill(new Path2D(d)); g.restore(); };
function face(id) {
  const r = id % 13, s = id/13 | 0, c = INK[s]; g.fillStyle = '#fbfcff'; g.fillRect(0, 0, W, H); g.fillStyle = c; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  if (r >= 9 && r < 12) {      // J, Q, K: a field of the colour with what they wear
    g.fillStyle = WASH[s]; g.beginPath(); g.roundRect(96, 130, 138, 204, 26); g.fill(); g.save(); g.beginPath(); g.roundRect(96, 130, 138, 204, 26); g.clip(); g.fillStyle = c; g.beginPath(); g.arc(165, 372, 104, 0, 7); g.fill(); g.fillStyle = '#fbfcff'; g.beginPath(); g.arc(165, 234, 34, 0, 7); g.fill();
    if (r === 11) shape('M-46 14V-36L-24 -14 0 -44 24 -14 46 -36V14Z', '#ffbe2e', 165, 204, 1); else if (r === 10) { shape('M-42 12C-46 -10 -46 -20 -38 -30L-18 -10 0 -36 18 -10 38 -30C46 -20 46 -10 42 12Z', '#ffbe2e', 165, 206, 1); for (const x of [-38, 0, 38]) { g.fillStyle = c; g.beginPath(); g.arc(165 + x, 206 - (x ? 32 : 40), 7, 0, 7); g.fill(); } } else { shape('M-44 10C-44 -26 30 -40 44 -12L46 10Z', c, 165, 204, 1); shape('M34 -14C40 -44 54 -50 62 -48C62 -30 54 -16 44 -4Z', '#ffbe2e', 165, 204, 1); }
    suit(s, 137, 286, 56, '#fbfcff'); g.restore();
  } else if (r === 12) suit(s, 74, 150, 164, c); else suit(s, 96, 188, 140, c);
  g.fillStyle = c; g.font = `800 ${r === 8 ? 112 : 128}px "Pretendard Variable", Pretendard, "Segoe UI", system-ui, sans-serif`; g.letterSpacing = r === 8 ? '-12px' : '0px'; g.fillText(RANK[r], 16, 112); suit(s, 18, 128, 62, c);
}
function back() { const b = g.createLinearGradient(0, 0, W, H); b.addColorStop(0, '#3f7dff'); b.addColorStop(1, '#1d3fc4'); g.fillStyle = b; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); g.roundRect(18, 18, W - 36, H - 36, 22); g.clip(); g.fillStyle = 'rgba(255,255,255,.10)'; for (let i = -6; i < 14; i++) { g.save(); g.translate(i*34, 0); g.transform(1, 0, -.6, 1, 0, 0); g.fillRect(0, 0, 13, H); g.restore(); } g.restore(); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 5; g.beginPath(); g.roundRect(18, 18, W - 36, H - 36, 22); g.stroke(); shape('M0 -62L46 0 0 62 -46 0Z', '#fff', W/2, H/2, 1); shape('M0 -32L24 0 0 32 -24 0Z', '#2a5bea', W/2, H/2, 1); }
window.HoldemCards = { W, H, cols: 10, rows: 6, BACK: 52, SUIT, INK, sheet() { const v = document.createElement('canvas'); v.width = W*10; v.height = H*6; g = v.getContext('2d'); for (let i = 0; i < 53; i++) { g.save(); g.translate(i % 10*W, Math.floor(i/10)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); i < 52 ? face(i) : back(); g.restore(); } return v; },
  picture(id, w = 44) { const v = document.createElement('canvas'), d = Math.min(3, devicePixelRatio || 1); v.width = w*d; v.height = w*d*H/W; g = v.getContext('2d'); g.scale(w*d/W, w*d/W); id < 0 ? back() : face(id); return v; } };
})();
