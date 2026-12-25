// The outlook as two liquids in a tube (형세 막대), for the Quoridor page and the stage games: the border swings to the new balance, slops
// about and never lies quite still. Stirred with the pointer, drops of the one liquid get into the other, run together, and find their way home.
// The further the game leans, the faster it flows, and where it tips over (nine to one) the heart beats twice: in the tube, heard and felt.
//   Odds({box, cv, left, right, still}) -> {to(p, jump, key, calm), recolor()}
//   box: the tube, cv: its canvas, left / right: elements whose css colour is that liquid's; to: p = the left one's share (0..1), key: changes with the colours,
//   calm: no game is running at this position
// Drawn on the graphics card. Every pixel knows how far it is from the border (a field, into which each drop is melted), so a drop hangs on by a neck
// and lets go as a liquid does. Without WebGL the tube shows its two colours side by side.
window.Odds = ({ box, cv, left, right, still }) => {
  const WHITE = [1, 1, 1], DARK = [.024, .039, .078], REST = 240000, WARM = 1500, NECK = 7, MOST = 16;
  let asked = 0, w = 0, h = 0, d = 1, W = 0, H = 0, gl = null, prog = null, U = null; const spots = new Float32Array(MOST*4);
  let x = .5, v = 0, lag = .5, amp = 0, ph = 0, to = .5, raf = 0, last = 0, col = null, sig = '', since = 0, odd = false, drops = [], px = null, py = 0, way = 0, hot = 0, heat = 0, tipped = false;
  const swell = () => h*(.10 + .08*heat + amp*.55);
  const mix = (a, b, k) => a.map((q, i) => q + (b[i] - q)*k);
  // each liquid in three shades: darker towards its end, paler towards the other one
  const read = () => { const css = [left, right].map(e => getComputedStyle(e).color), [A, B] = css.map(UI.rgb); return { css, a: [...mix(A, DARK, .26), ...A, ...mix(A, WHITE, .10)], b: [...mix(B, WHITE, .10), ...B, ...mix(B, DARK, .26)] }; };
  // uS the size, uD pixels to one of css, uX the border, uPh uAmp its waves, uV its speed, uL how far it still has to go, uA uB the colours, uQ the drops (x y radius side)
  const FS = `precision highp float;
uniform vec2 uS; uniform float uD, uX, uPh, uAmp, uV, uL; uniform vec3 uA[3], uB[3]; uniform vec4 uQ[${MOST}];
vec3 three(vec3 a, vec3 b, vec3 c, float m, float k){ return k < m ? mix(a, b, max(k, 0.)/m) : mix(b, c, min((k - m)/(1. - m), 1.)); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uS.y*uD - gl_FragCoord.y)/uD; float y = p.y/uS.y, a = uPh + y*3.6, b = uPh*1.7 + 2. + y*6.4, z = y*3.14159, R = uV*uS.y*1.1;
  float e = uX + sin(a)*uAmp + sin(b)*uAmp*.28 - R*cos(z), k = (cos(a)*3.6*uAmp + cos(b)*6.4*uAmp*.28 + R*sin(z)*3.14159)/uS.y, f = (e - p.x)/sqrt(1. + k*k);      // how deep in the left liquid
  for (int i = 0; i < ${MOST}; i++) { vec4 q = uQ[i]; if (q.z <= 0.) break; float g = f*q.w, u = length(p - q.xy) - q.z, m = max(0., ${NECK}. - abs(g - u))/${NECK}.; f = (min(g, u) - m*m*${NECK}.*.25)*q.w; }
  vec3 c = mix(three(uB[0], uB[1], uB[2], .35, (p.x - uX)/max(1., uS.x - uX)), three(uA[0], uA[1], uA[2], .65, p.x/max(1., uX)), clamp(f*uD + .5, 0., 1.));
  float l = min(0., uL) + e, r = max(0., uL) + e;      // the part that changed hands
  if (abs(uL) > 1. && p.x > l && p.x < r) c = mix(c, vec3(1.), (.62 - .46*min(1., abs(p.x - e)/abs(uL)))*min(min(1., abs(uL)/10.), min((p.x - l)*uD, (r - p.x)*uD)));
  float n = abs(f); c = mix(c, vec3(1.), 1. - (1. - .455*pow(max(0., 1. - n/10.4), 1.4))*(1. - .45*clamp(1. - n, 0., 1.)));      // the light where the two meet
  float t = y < .42 ? y/.42 : (y - .42)/.58; gl_FragColor = vec4(y < .42 ? mix(c, vec3(1.), mix(.26, .03, t)) : mix(c, vec3(mix(1., .04, t)), mix(.03, .16, t)), 1.);      // the glass
}`;
  function open() {
    U = null; try { gl = cv.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' }); } catch { gl = null; } if (!gl) return;
    prog = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }'], [gl.FRAGMENT_SHADER, FS]]) { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); gl.attachShader(prog, q); }
    gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    asked = performance.now(); setTimeout(() => { if (ready()) { box.style.background = ''; paint(); go(); } }, WARM);      // asking the driver for the names waits for its compiler: it gets the time, and the tube shows its two plain colours until then
  }
  function ready() { if (!gl || U) return !!gl; if (performance.now() - asked < WARM - 20) return false; if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return false; } gl.useProgram(prog); U = {}; for (const k of ['uS', 'uD', 'uX', 'uPh', 'uAmp', 'uV', 'uL', 'uA', 'uB', 'uQ']) U[k] = gl.getUniformLocation(prog, k); return true; }
  function size() { w = box.clientWidth; h = box.clientHeight; d = Math.min(3, devicePixelRatio || 1); const a = Math.round(w*d), b = Math.round(h*d); if (!a || !b) { W = 0; return; } if (a === W && b === H) return; W = cv.width = a; H = cv.height = b; }
  function paint() {
    if (!W || !col) return; if (!ready()) { box.style.background = `linear-gradient(90deg, ${col.css[0]} ${(to*100).toFixed(1)}%, ${col.css[1]} 0)`; return; }
    drops.forEach((q, i) => spots.set([q.x, q.y, q.r, q.c ? 1 : -1], i*4)); if (drops.length < MOST) spots[drops.length*4 + 2] = 0;
    gl.viewport(0, 0, W, H); gl.uniform2f(U.uS, w, h); gl.uniform1f(U.uD, d); gl.uniform1f(U.uX, x*w); gl.uniform1f(U.uPh, ph); gl.uniform1f(U.uAmp, swell()); gl.uniform1f(U.uV, v); gl.uniform1f(U.uL, (lag - x)*w); gl.uniform3fv(U.uA, col.a); gl.uniform3fv(U.uB, col.b); gl.uniform4fv(U.uQ, spots); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const edge = y => x*w + Math.sin(ph + y/h*3.6)*swell();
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
    if (!lively && odd && heat < .1) { raf = requestAnimationFrame(frame); return; }       // at rest it only breathes: every other frame will do
    const dt = Math.min(.04, Math.max(.001, (t - last)/1000)); last = t;
    if (lively) { v += (70*(to - x) - 9.5*v)*dt; x += v*dt; lag += (x - lag)*(1 - Math.exp(-dt/(drops.length ? .04 : .55))); amp *= Math.exp(-dt/.7); swim(dt); } else { x = lag = to; v = amp = 0; }
    heat += (hot - heat)*(1 - Math.exp(-dt/.6)); ph += dt*(1.2 + amp*9 + heat*4.6); paint(); if (gl && t - since < REST) raf = requestAnimationFrame(frame);      // nobody has done anything for minutes: it lies still
  }
  const go = () => { since = performance.now(); if (!raf && W && col && !still.matches && !document.hidden) { last = since; raf = requestAnimationFrame(frame); } };
  function beat(a) {
    const n = box.querySelector(a ? '.od-n.a' : '.od-n.b');
    for (const [at, k] of [[0, 1], [210, .7]]) setTimeout(() => {
      if (k === 1) { window.Fx?.sound.play('beat'); try { if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.([16, 190, 12]); } catch { } } amp = Math.min(.62, amp + .34*k); go(); n?.animate([{ scale: 1 }, { scale: 1 + .24*k, offset: .25 }, { scale: 1 }], { duration: 320, easing: 'ease-out' });
    }, 480 + at);      // once the piece is down
  }
  const drop = (X, Y, c, R, vx, vy) => { if (drops.length < MOST) drops.push({ x: X, y: Y, c, R, r: .5, vx, vy, age: 0, s: Math.random()*6.3 }); };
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
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; paint(); }); cv.addEventListener('webglcontextrestored', () => { box.style.background = ''; open(); paint(); go(); });
  // nobody sees the tube in the lobby, and opening a second drawing context holds up the page: once the table is lit
  if (window.Fx?.calm) Fx.calm(open); else setTimeout(open, 4000); new ResizeObserver(() => { size(); paint(); go(); }).observe(box); document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  return {
    to(p, jump, key, calm) {
      if (key !== sig || !col) { sig = key; col = read(); }
      const lean = Math.abs(p - .5)*2; hot = calm ? 0 : Math.max(0, Math.min(1, (lean - .6)/.36));
      if (!calm) { if (lean >= .8 && !tipped && !jump && !still.matches && !document.hidden) beat(p > .5); tipped = lean >= .8 || tipped && !jump && lean > .6; }
      if (jump || still.matches || document.hidden) { x = lag = to = p; v = amp = 0; drops = []; paint(); go(); return; }
      const k = Math.abs(p - to); if (k < .001) return; to = p; amp = Math.min(.62, amp + k*2.6); go();
    },
    recolor() { col = read(); paint(); },
  };
};
