// The cards of Halli Galli: one to five of a fruit on white, large and always in the same places so that they are counted at a glance. Fruits: Fluent Emoji, MIT, halligalli-fruits.txt.
// HalliCards.sheet() -> a canvas of 7 x 3 cards for cards-scene.js; of(id) -> the cell of a card id (20 = the back); ready: the fruits have come
(() => {
'use strict';
const W = 320, H = 448, img = new Image(), ready = new Promise(ok => { let tries = 0; img.onload = () => ok(); img.onerror = () => { if (++tries < 8) setTimeout(() => { img.src = '../halligalli-fruits.webp?r=' + tries; }, 700*tries); else ok(); }; setTimeout(() => { if (!img.complete || !img.naturalWidth) ok(); }, 40000); img.src = '../halligalli-fruits.webp'; }); let g;
// how large, and where in hundredths of the card
const SPOTS = [null, [[50, 50, 250]], [[33, 28, 178], [67, 72, 178]], [[28, 20, 152], [50, 50, 152], [72, 80, 152]], [[29, 27, 148], [71, 27, 148], [29, 73, 148], [71, 73, 148]], [[27, 20, 132], [73, 20, 132], [50, 50, 132], [27, 80, 132], [73, 80, 132]]];
function fruit(f, x, y, s, t = 0) { g.save(); g.translate(x, y); g.rotate(t); try { g.drawImage(img, f*320, 0, 320, 320, -s/2, -s/2, s, s); } catch { } g.restore(); }
function face(i) {
  if (i > 19) { g.fillStyle = '#e5223c'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.beginPath(); g.arc(W/2, H/2, 108, 0, 7); g.fill(); g.fillStyle = '#e5223c'; g.beginPath(); g.arc(W/2, H/2, 84, 0, 7); g.fill(); g.fillStyle = '#ffc928'; g.beginPath(); g.arc(W/2, H/2, 40, 0, 7); g.fill(); g.strokeStyle = 'rgb(255 255 255 / .9)'; g.lineWidth = 9; g.beginPath(); g.roundRect(20, 20, W - 40, H - 40, 22); g.stroke(); return; }
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); const f = i/5 | 0, c = i % 5 + 1; for (const [x, y, s] of SPOTS[c]) fruit(f, x*W/100, y*H/100, s, y > 60 && c > 1 ? Math.PI : 0);
}
const of = id => { const c = HalliGalli.CARDS[id]; return c.f*5 + c.c - 1; };
window.HalliCards = { W, H, cols: 7, rows: 3, BACK: 20, of, ready, sheet() { const v = document.createElement('canvas'); v.width = W*7; v.height = H*3; g = v.getContext('2d'); for (let i = 0; i < 21; i++) { g.save(); g.translate(i % 7*W, Math.floor(i/7)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip(); face(i); g.restore(); } return v; } };
})();
