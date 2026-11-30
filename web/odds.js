// The outlook as two liquids in a tube (형세 막대), for the Quoridor page and the stage games: the border swings to the new balance, slops
// about and never lies quite still. Stirred with the pointer, drops of the one liquid get into the other, run together, and find their way home.
//   Odds({box, cv, left, right, still}) -> {to(p, jump, key), recolor()}
//   box: the tube, cv: its canvas, left / right: elements whose css colour is that liquid's; to: p = the left one's share (0..1), key: changes with the colours
// Every pixel knows how far it is from the border (a field, into which each drop is melted), so a drop hangs on by a neck and lets go as a liquid does.
window.Odds = ({ box, cv, left, right, still }) => {
  const g2 = cv.getContext('2d'), WHITE = [255, 255, 255], DARK = [6, 10, 20], REST = 240000, NECK = 7, GLOW = 11;
  let w = 0, h = 0, d = 1, W = 0, H = 0, img = null, colA = null, colB = null, gloss = null, at = null, slope = null, F = null, colX = NaN, prev = null;
  let x = .5, v = 0, lag = .5, amp = 0, ph = 0, to = .5, raf = 0, last = 0, col = null, sig = '', since = 0, odd = false, drops = [], px = null, py = 0, way = 0;
  const mix = (a, b, k) => a.map((q, i) => q + (b[i] - q)*k), read = e => getComputedStyle(e).color.match(/[\d.]+/g).slice(0, 3).map(Number), lerp = (a, b, k) => a + (b - a)*k;
  // the light where the two meet: fourteen strokes of white, one on the other
  const glow = Float32Array.from({ length: GLOW*8 + 1 }, (_, i) => { let left = 1; for (let k = 0; k < 14; k++) { const half = (1 + (13 - k)*1.45)/2, a = .012 + .0046*k + (k === 13 ? .42 : 0); left *= 1 - a*Math.max(0, Math.min(1, half - i/8 + .5)); } return 1 - left; });
  function size() {
    w = box.clientWidth; h = box.clientHeight; d = Math.min(3, devicePixelRatio || 1); const a = Math.round(w*d), b = Math.round(h*d); if (!a || !b) { W = 0; return; }
    if (a === W && b === H) return; W = cv.width = a; H = cv.height = b; img = g2.createImageData(W, H); colA = new Float32Array(W*3); colB = new Float32Array(W*3); F = new Float32Array(W); at = new Float32Array(H); slope = new Float32Array(H); colX = NaN; prev = null;
    gloss = new Float32Array(H*2); for (let i = 0; i < H; i++) { const k = (i + .5)/H; gloss[i*2] = k < .42 ? lerp(.26, .03, k/.42) : lerp(.03, .16, (k - .42)/.58); gloss[i*2 + 1] = k < .42 ? 255 : lerp(255, 10, (k - .42)/.58); }
  }
  const stops = (list, k) => { for (let i = 1; i < list.length; i++) if (k <= list[i][0]) return mix(list[i - 1][1], list[i][1], Math.max(0, (k - list[i - 1][0])/(list[i][0] - list[i - 1][0]))); return list[list.length - 1][1]; };
  function colours(X) {
    const [A, B] = col, a = [[0, mix(A, DARK, .26)], [.65, A], [1, mix(A, WHITE, .10)]], b = [[0, mix(B, WHITE, .10)], [.35, B], [1, mix(B, DARK, .26)]];
    for (let i = 0; i < W; i++) { const c = (i + .5)/d; colA.set(stops(a, c/Math.max(1, X)), i*3); colB.set(stops(b, (c - X)/Math.max(1, w - X)), i*3); } colX = X;
  }
  function paint() {
    if (!W || !col) return; const X = x*w, L = (lag - x)*w, pale = Math.abs(L) > 1, s = h*.10 + amp*h*.55, all = !(Math.abs(X - colX) < .02) || pale || prev?.pale; if (!(Math.abs(X - colX) < .02)) colours(X);
    let lo = 1e9, hi = -1e9; for (let j = 0; j < H; j++) { const y = (j + .5)/d; at[j] = Math.sin(ph + y/h*3.6)*s + Math.sin(ph*1.7 + 2 + y/h*6.4)*s*.28 - v*h*1.1*Math.cos(y/h*Math.PI); lo = Math.min(lo, at[j]); hi = Math.max(hi, at[j]); }
    for (let j = 0; j < H; j++) { const k = (at[Math.min(H - 1, j + 1)] - at[Math.max(0, j - 1)])*d/2; slope[j] = 1/Math.sqrt(1 + k*k); }
    // only the columns the border or a drop can have touched
    lo = X + lo - GLOW - 2; hi = X + hi + GLOW + 2; for (const q of drops) { lo = Math.min(lo, q.x - q.r - NECK - GLOW - 1); hi = Math.max(hi, q.x + q.r + NECK + GLOW + 1); }
    let i0 = Math.max(0, Math.floor(lo*d)), i1 = Math.min(W, Math.ceil(hi*d)); const own = [i0, i1]; if (all || !prev) { i0 = 0; i1 = W; } else { i0 = Math.min(i0, prev.a); i1 = Math.max(i1, prev.b); } prev = { a: own[0], b: own[1], pale };
    const out = img.data;
    for (let j = 0; j < H; j++) {
      const y = (j + .5)/d, e = X + at[j], sl = slope[j], ga = gloss[j*2], gc = gloss[j*2 + 1];
      for (let i = i0; i < i1; i++) F[i] = (e - (i + .5)/d)*sl;      // how deep in the left liquid
      for (const q of drops) {
        const r = q.r + NECK + GLOW, dy = y - q.y; if (Math.abs(dy) > r) continue; const half = Math.sqrt(r*r - dy*dy), a = Math.max(i0, Math.floor((q.x - half)*d)), b = Math.min(i1, Math.ceil((q.x + half)*d)), sg = q.c ? 1 : -1;
        for (let i = a; i < b; i++) { const dx = (i + .5)/d - q.x, f = F[i]*sg, u = Math.sqrt(dx*dx + dy*dy) - q.r, k = Math.max(0, NECK - Math.abs(f - u))/NECK; F[i] = (Math.min(f, u) - k*k*NECK*.25)*sg; }
      }
      const p0 = Math.min(0, L) + e, p1 = Math.max(0, L) + e;
      for (let i = i0, o = (j*W + i0)*4, c = i0*3; i < i1; i++, o += 4, c += 3) {
        const f = F[i], t = f*d + .5; let r, g, b;
        if (t >= 1) { r = colA[c]; g = colA[c + 1]; b = colA[c + 2]; } else if (t <= 0) { r = colB[c]; g = colB[c + 1]; b = colB[c + 2]; } else { r = colB[c] + (colA[c] - colB[c])*t; g = colB[c + 1] + (colA[c + 1] - colB[c + 1])*t; b = colB[c + 2] + (colA[c + 2] - colB[c + 2])*t; }
        if (pale) { const q = (i + .5)/d; if (q > p0 && q < p1) { const k = (.62 - .46*Math.min(1, Math.abs(q - e)/Math.abs(L)))*Math.min(1, Math.abs(L)/10, (q - p0)*d, (p1 - q)*d); r += (255 - r)*k; g += (255 - g)*k; b += (255 - b)*k; } }      // the part that changed hands
        const n = f < 0 ? -f : f; if (n < GLOW) { const k = glow[n*8 + .5 | 0]; r += (255 - r)*k; g += (255 - g)*k; b += (255 - b)*k; }
        out[o] = r + (gc - r)*ga; out[o + 1] = g + (gc - g)*ga; out[o + 2] = b + (gc - b)*ga; out[o + 3] = 255;
      }
    }
    g2.putImageData(img, 0, 0, i0, 0, i1 - i0, H);
  }
  const edge = y => x*w + Math.sin(ph + y/h*3.6)*(h*.10 + amp*h*.55);
  function swim(dt) {
    drops = drops.filter(q => {
      const e = edge(q.y), side = q.c ? 1 : -1, home = (q.x - e)*side; q.age += dt; q.r += ((q.age > 7 ? 0 : q.R) - q.r)*(1 - Math.exp(-dt*7));      // home > 0: back among its own
      const pull = Math.min(1, q.age/.9)*(60 + Math.min(260, Math.abs(home)*2.2)); q.vx += (side*pull - q.vx*2.4)*dt; q.vy += ((h*(.5 + .24*Math.sin(ph*1.3 + q.s)) - q.y)*9 - q.vy*2.6)*dt; q.x += q.vx*dt; q.y += q.vy*dt;
      if (q.y < q.r*.6) { q.y = q.r*.6; q.vy = Math.abs(q.vy)*.4; } if (q.y > h - q.r*.6) { q.y = h - q.r*.6; q.vy = -Math.abs(q.vy)*.4; } if (q.x < q.r) { q.x = q.r; q.vx = Math.abs(q.vx)*.5; } if (q.x > w - q.r) { q.x = w - q.r; q.vx = -Math.abs(q.vx)*.5; }
      if (home > q.r + NECK) { amp = Math.min(.3, amp + q.r/h*.16); return false; } return q.age < .5 || q.r > .4;
    });
  }
  function frame(t) {
    raf = 0; const lively = Math.abs(to - x) + Math.abs(v) + Math.abs(lag - x) > .0015 || amp > .01 || drops.length; odd = !odd; if (!W) return;
    if (!lively && odd) { raf = requestAnimationFrame(frame); return; }                    // at rest it only breathes: every other frame will do
    const dt = Math.min(.04, Math.max(.001, (t - last)/1000)); last = t;
    if (lively) { v += (70*(to - x) - 9.5*v)*dt; x += v*dt; lag += (x - lag)*(1 - Math.exp(-dt/(drops.length ? .04 : .55))); amp *= Math.exp(-dt/.7); swim(dt); } else { x = lag = to; v = amp = 0; }
    ph += dt*(1.2 + amp*9); paint(); if (t - since < REST) raf = requestAnimationFrame(frame);      // nobody has done anything for minutes: it lies still
  }
  const go = () => { since = performance.now(); if (!raf && W && col && !still.matches && !document.hidden) { last = since; raf = requestAnimationFrame(frame); } };
  const drop = (X, Y, c, R, vx, vy) => { if (drops.length < 16) drops.push({ x: X, y: Y, c, R, r: .5, vx, vy, age: 0, s: Math.random()*6.3 }); };
  const where = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left)*w/r.width, (e.clientY - r.top)*h/r.height]; };
  box.addEventListener('pointermove', e => {
    if (still.matches || !W || !col) return; const [X, Y] = where(e); if (px === null) { px = X; py = Y; return; } const dx = X - px, dy = Y - py, run = Math.hypot(dx, dy); px = X; py = Y; if (!run) return;
    for (const q of drops) { const k = Math.max(0, 1 - Math.hypot(q.x - X, q.y - Y)/(h*.9)); q.vx += dx*9*k; q.vy += dy*9*k; }
    const near = Math.max(0, 1 - Math.abs(X - x*w)/(h*1.4)); v += Math.max(-.5, Math.min(.5, dx/w*4*near)); amp = Math.min(.4, amp + run/h*.05*near);
    way += run; if (way > 13) { way = 0; const c = X < edge(Y) ? 1 : 0; drop(X - dx*.3, Math.max(4, Math.min(h - 4, Y)), c, h*(.07 + Math.random()*(near ? .15 : .08)), Math.max(-220, Math.min(220, dx*9)), Math.max(-120, Math.min(120, dy*7))); } go();
  });
  box.addEventListener('pointerleave', () => { px = null; });
  box.addEventListener('pointerdown', e => {
    if (still.matches || !W || !col) return; const [X, Y] = where(e), c = X < edge(Y) ? 1 : 0; for (let i = 0; i < 6; i++) { const a = i*1.05 + Math.random()*.7, f = 60 + Math.random()*130; drop(X, Y, c, h*(.07 + Math.random()*.15), Math.cos(a)*f*1.6, Math.sin(a)*f*.7); } amp = Math.min(.45, amp + .12); go();
  });
  new ResizeObserver(() => { size(); paint(); go(); }).observe(box); document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  return {
    to(p, jump, key) {
      if (key !== sig || !col) { sig = key; col = [read(left), read(right)]; colX = NaN; }
      if (jump || still.matches || document.hidden) { x = lag = to = p; v = amp = 0; drops = []; paint(); go(); return; }
      const k = Math.abs(p - to); if (k < .001) return; to = p; amp = Math.min(.62, amp + k*2.6); go();
    },
    recolor() { col = [read(left), read(right)]; colX = NaN; paint(); },
  };
};
