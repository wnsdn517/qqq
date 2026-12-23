// The mancala table (see stage-scene.js): two rows of six long hollows and a store at either end, cut into a stone slab, and
// forty-eight seeds of glass and stone. A seed is always the same seed: the handful is lifted out of its hollow and travels
// round the table, dropping one after another, a little faster each time. In a store a seed takes the colour of its owner.
//   state: {b: [14], sown: {s, steps, cap, sweep} | null (what led here from the position before), can: [pits], hot: pit | -1,
//           ways: [pits its seeds would reach], end: the last of them, turn: 0 | 1 (colours), win, flip, swap: the second side is the blue one}
//   pits as the page numbers them: 0..5 the first player's row (at the bottom, left to right), 6 their store (right), 7..12 the other row back, 13 its store
(() => {
  'use strict';
  const N = 48, R = 10, W = 26, DEEP = 13, BOWL = (W*W + DEEP*DEEP)/(2*DEEP), PX = 65, PY = 110, PL = 68, SX = 226, SL = 178, LABEL = 230;
  const seat = k => k < 7 ? 0 : 1, store = k => k % 7 === 6, pit = k => k === 6 ? [SX, 0] : k === 13 ? [-SX, 0] : k < 6 ? [(k - 2.5)*PX, PY] : [(9.5 - k)*PX, -PY];
  const label = k => store(k) ? [k === 6 ? SX : -SX, k === 6 ? LABEL : -LABEL] : [pit(k)[0], k < 6 ? LABEL : -LABEL];
  // where seed number i of a hollow lies: two staggered lines, from the middle outwards (a store fills from its owner's edge), then the next layer in the gaps
  function slot(k, i) {
    const [cx, cy] = pit(k), m = k < 7 ? 1 : -1;
    if (store(k)) { if (i < 36) return [cx + (i & 1 ? 11 : -11), m*(184 - i*10.5), 0]; const j = Math.min(i - 36, 16); return [cx, m*(178.75 - j*21), 16]; }
    const q = Math.min(i, 41), lay = q < 14 ? 0 : q < 21 ? 1 : q < 35 ? 2 : 3, j = q - [0, 14, 21, 35][lay], z = lay*16;
    if (lay & 1) return [cx, cy + (j & 1 ? 1 : -1)*Math.ceil(j/2)*21, z];
    const h = j >> 1, up = (h + j) & 1 ? 1 : -1; return [cx + (j & 1 ? 11 : -11), cy + up*(5.25 + 10.5*h), z];
  }

  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 22.); }
const float R = ${R}., W = ${W}., DEEP = ${DEEP}., BOWL = ${BOWL}, AX = ${BOWL - DEEP};
// D(i, 0) = a seed: x y z size | D(i, 1) = its kind, how far it is blue, how far it is pale, glow
// D(k, 2) = a hollow: strength of its light, rim, colour, the number shown | D(k, 3) = may be sown, how bright the number is | D(20, 2) = the board is turned, the second side is the blue one
// D(g, 4), D(g, 5) = the seeds of group g, up to six, each + 1
int potOf(vec2 p){ if (abs(p.x) > 194.25) return p.x > 0. ? 6 : 13; int c = int(clamp(floor(p.x/${PX}. + 3.), 0., 5.)); return p.y > 0. ? c : 12 - c; }
vec3 potAt(int k){ return k == 6 ? vec3(${SX}., 0., ${SL}.) : k == 13 ? vec3(-${SX}., 0., ${SL}.) : k < 6 ? vec3((float(k) - 2.5)*${PX}., ${PY}., ${PL}.) : vec3((9.5 - float(k))*${PX}., -${PY}., ${PL}.); }
float potSd(vec2 l, float L, out vec2 g){ vec2 q = l - vec2(0., clamp(l.y, -L, L)); float d = length(q); g = q/max(d, 1e-3); return d - W; }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z, g; bool on = slabSd(p) < 0.; int k = potOf(p); vec3 c = potAt(k); float sd = potSd(p - c.xy, c.z, g), base = !on ? -SLAB : sd < 0. ? -R : 0.;
  for (int i = 0; i < ${N}; i++) {
    vec4 m = D(i, 0); if (m.w < .01) continue; float z = max(m.z - base, 2.), r = R*m.w; vec2 sh = p - m.xy - dn*z; float d2 = dot(p - m.xy, p - m.xy); if (d2 > 8100.) continue;
    float w = 1.5 + z*.09; s.z *= mix(.42, 1., smoothstep(-w, w, length(sh) - r*.92)); s.w *= 1. - .42*m.w*pow(r*r/(d2 + z*z*.8 + 1.), 1.5);
    vec4 q = D(i, 1); float li = q.w*m.w*(exp(-sqrt(d2)/15.)*.13); s.x += li*q.y; s.y += li*q.z*.10;
  }
  if (on) { vec4 h = D(k, 2); s[h.z > .5 ? 1 : 0] += h.x*exp(-max(sd, 0.)/9.)*(h.z > .5 ? .10 : .32); if (sd < 0.) s.w *= .72 + .28*smoothstep(-14., 0., sd); }
  return s;
}
`;
  const view = `
uniform sampler2D uAtlas;
// 41 the slab, 42 a hollow, 50 a seed
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; int k = potOf(A.xy); vec3 c = potAt(k); vec2 l = A.xy - c.xy, g; float s = potSd(l, c.z, g); h.t = t0; h.n = vec3(0, 0, 1); h.m = 41;
  if (s < 0.) {      // out through the wall of a long bowl: a round trough with round ends
    vec3 o = vec3(l, -AX); float a = rd.x*rd.x + rd.z*rd.z, b = o.x*rd.x + o.z*rd.z, t = (-b + sqrt(max(b*b - a*(o.x*o.x + o.z*o.z - BOWL*BOWL), 0.)))/a, y = o.y + t*rd.y; vec3 q = vec3(o.x + t*rd.x, 0., o.z + t*rd.z);
    if (abs(y) > c.z) { vec3 e = o - vec3(0., sign(y)*c.z, 0.); float f = dot(e, rd); t = -f + sqrt(max(f*f - dot(e, e) + BOWL*BOWL, 0.)); q = e + rd*t; }
    h.t = t0 + t; h.m = 42; h.n = -normalize(q);
  } else if (s < 3.) h.n = normalize(vec3(-g*smoothstep(3., 0., s)*.7, 1.));
  h.a = vec4(l, s, float(k));
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  int k = -1; uint groups = near();
  while (groups != 0u) { int g = low(groups); vec4 a = D(g, 4), b = D(g, 5);
    for (int j = 0; j < 6; j++) { int i = int((j < 4 ? a[j] : b[j - 4]) + .5) - 1; if (i < 0) break; vec4 m = D(i, 0); float r = R*m.w; vec3 q = ro - m.xyz; float f = dot(q, rd), d = f*f - dot(q, q) + r*r; if (d > 0.) { float t = -f - sqrt(d); if (t < h.t && t > 0.) { h.t = t; k = i; } } }
  }
  if (k >= 0) { vec4 m = D(k, 0); h.m = 50; h.a = m; h.b = D(k, 1); h.n = normalize(ro + rd*h.t - m.xyz); }
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n, col;
  if (h.m == 50) {
    vec3 C = h.a.xyz; float r = R*h.a.w, f = max(dot(N, -rd), 0.), dif = max(dot(N, uKey), 0.), sp = max(dot(reflect(rd, N), uKey), 0.), glass = h.b.x < .5 ? 1. : 0., deep = smoothstep(-r*1.6, r*.3, P.z + (C.z > 8. ? r : 0.));
    vec4 L = lm(C.xy + N.xy*r*1.1); vec3 grey = mix(vec3(.25, .28, .34), vec3(.33, .36, .41), uDark), c = mix(mix(grey*(h.b.x < .5 ? .74 : 1.12), uPal[0]*mix(1.05, .95, uDark), h.b.y), uPal[1]*mix(1., 1.02, uDark), h.b.z);
    vec3 sky = amb()*(.55 + .45*N.z)*mix(1., mix(L.w, 1., .4), .8)*mix(.55, 1., deep); float in1 = mix(mix(L.z, 1., .55), 1., smoothstep(4., 20., C.z));
    if (glass > .5) {                                       // glass: the lamp comes out again on the far side
      vec3 I = refract(rd, N, 1./1.45), X = (P - 2.*dot(I, N)*r*I - C)/r; float far = pow(max(dot(X, -uKey), 0.), 3.);
      col = c*(sky*.75 + cLamp*in1*(.24 + dif*.40 + far*1.7)) + pow(1. - f, 5.)*mix(vec3(.30), vec3(.05, .06, .08), uDark);
    } else { float g = noise(N.xy*3.3 + C.z*.1 + r)*.6 + noise(N.yx*8.)*.4; col = c*(.88 + .20*g)*(sky*1.05 + cLamp*dif*in1*1.35); }
    col += c*max(h.b.w, 0.)*mix(.04, .22, uDark)*max(h.b.y, h.b.z*.6) + (pow(sp, 70.)*mix(.30, .75, glass) + pow(sp, 12.)*.05)*in1;
    return col*(h.b.w < 0. ? 1. + h.b.w*.55 : 1.);
  }
  int k = int(h.a.w + .5); vec4 L = lm(P.xy), hi = D(k, 2), ex = D(k, 3); float s = h.a.z; vec2 g, l = h.a.xy; vec3 lit = shine(P.xy), hc = uPal[hi.z > .5 ? 1 : 0], own = uPal[(k > 6) != (D(20, 2).y > .5) ? 1 : 0]; potSd(l, potAt(k).z, g);
  float n = noise(P.xy*.11)*.6 + noise(P.xy*.45)*.3 + noise(P.xy*1.7)*.1;
  if (h.m == 42) {
    float cup = .60 + .40*smoothstep(-DEEP, 0., P.z); col = mix(cGroove*mix(1.05, 1.5, uDark), cTile, .30)*(.9 + .2*n)*(amb()*L.w*cup + cLamp*max(dot(N, uKey), 0.)*mix(L.z, 1., .15) + lit*mix(1.4, 3.6, uDark));
    if (hi.x > .002) col = mark(col, hc, hi.x*mix(.45, .30, uDark));
  } else {
    float o = slabSd(P.xy); if (o > -4.) { vec2 e = vec2(.6, 0.); N = normalize(vec3(vec2(slabSd(P.xy + e.xy) - slabSd(P.xy - e.xy), slabSd(P.xy + e.yx) - slabSd(P.xy - e.yx))*smoothstep(-4., 0., o)*.7, 1.)); }
    col = cTile*(.88 + .24*n)*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*mix(L.z, 1., .1) + lit*mix(1.5, 4.2, uDark));
    // the edge of the hollows one may sow from, of the one held, of the last move
    float rim = smoothstep(4.6, 3.4, s)*smoothstep(.2, 1.2, s); col = mark(col, own, rim*smoothstep(3.6, 2.6, s)*ex.x*mix(.42, .30, uDark)); col = mark(col, hc, rim*hi.y);
    // how many lie in it
    vec2 at = k == 6 ? vec2(${SX}., ${LABEL}.) : k == 13 ? vec2(-${SX}., -${LABEL}.) : vec2(potAt(k).x, k < 6 ? ${LABEL}. : -${LABEL}.); float em = k == 6 || k == 13 ? 36. : 30.; vec2 u = (P.xy - at)/em; if (D(20, 2).x > .5) u = -u;
    if (max(abs(u.x), abs(u.y)) < .5) { float v = floor(hi.w + .5), ink = textureLod(uAtlas, (vec2(mod(v, 8.), floor(v/8.)) + u + .5)/vec2(8., 7.), max(0., log2(128./em*uH/uF))).r; col = mix(col, mix(own*.92, own*mix(.62, 1.05, clamp(ex.y, 0., 1.)) + own*max(ex.y - 1., 0.)*.5, uDark), ink*mix(.35, 1., clamp(ex.y, 0., 1.))); }
  }
  return col + waves(P.xy, g, h.m == 42 ? .35 : smoothstep(3.2, .3, s), false);
}
vec3 air(vec3 ro, vec3 rd, float T){ return vec3(0.); }
`;
  // the numbers 0 to 48, white on black
  function atlas() {
    const c = document.createElement('canvas'), g = c.getContext('2d'), z = 128; c.width = z*8; c.height = z*7; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${z*.74}px Pretendard, 'Pretendard Variable', system-ui, 'Segoe UI', sans-serif`;
    for (let v = 0; v <= N; v++) g.fillText(String(v), (v % 8 + .5)*z, (Math.floor(v/8) + .54)*z); return c;
  }

  const LIFT = 190, FALL = 115, ease = u => u < .5 ? 4*u*u*u : 1 - Math.pow(-2*u + 2, 3)/2, soft = u => u*u*(3 - 2*u);
  // k, n: the hollow and the place in it that are its home; at: the hollow it is counted in now (-1 in the air); go: the ways still before it
  const all = Array.from({ length: N }, (_, i) => ({ i, kind: (i*7 + (i >> 2)) % 5 < 3 ? 0 : 1, big: .95 + (i*37 % 11)/110, k: -1, n: 0, at: -1, x: 0, y: 0, z: 0, s: 0, t0: 0, t1: 0, glow: 0, up: 0, go: [] }));
  const pots = Array.from({ length: 14 }, () => ({ a: 0, wa: 0, rim: 0, wr: 0, c: 0, can: 0, num: 1, pop: 0, count: 0 }));
  let st = null, till = 0, hand = null; const hue = k => seat(k) ^ (st?.swap ? 1 : 0);
  const lie = m => { const [x, y, z] = slot(m.k, m.n); return [x + (m.i*53 % 7 - 3)*.18, y + (m.i*31 % 7 - 3)*.18, z]; };
  const inPot = k => all.filter(m => m.k === k).sort((a, b) => a.n - b.n);

  // one sowing: the times at which each seed is dropped, what is captured, what is swept up at the end
  function sow(w, t) {
    const from = inPot(w.s), n = from.length, own = seat(w.s) ? 13 : 6, fill = {}, put = (m, k) => { m.k = -2; fill[k] ??= all.filter(q => q.k === k).length; m.k = k; m.n = fill[k]++; return lie(m); };
    from.forEach(m => { m.k = -2; }); let at = t + LIFT + 110; const pts = [{ x: pit(w.s)[0], y: pit(w.s)[1], t: t + LIFT*.8 }];
    from.reverse().forEach((m, j) => {
      const to = put(m, w.steps[j]), a = (j + 1)*2.4, r = n === 1 ? 0 : 5.2*Math.sqrt(j + .6); if (j) at += Math.max(64, 158 - 11*j);
      pts.push({ x: to[0], y: to[1], t: at }); m.go = [{ how: 'sow', t0: t, at, end: at + FALL, to, k: m.k, ox: Math.cos(a)*r, oy: Math.sin(a)*r, oz: 40 + (n - j)*1.1, say: ['turn', Math.min(7, j + 1)], ring: j === n - 1 && m.k === own }];
    });
    hand = pts; let end = at + FALL;
    const fly = (list, gap, dur, high, say) => { list.forEach(([m]) => { m.k = -2; }); list.forEach(([m, k], i) => { const t0 = end + i*gap, to = put(m, k); m.go.push({ how: 'hop', t0, end: t0 + dur, to, k, high, say, first: !i && say === 'tray' }); }); end += (list.length - 1)*gap + dur; };
    if (w.cap) { end += 200; fly([...inPot(w.cap.pit), ...inPot(w.cap.opp)].map(m => [m, own]), 48, 300, 46, 'tray'); }
    if (w.sweep?.length) { end += 260; fly(w.sweep.flatMap(q => inPot(q.pit).map(m => [m, q.st])), 38, 360, 40, 'roll'); }
    return end;
  }
  function apply(g, calm, t) {
    const prev = st, S = StageScene, fast = !!g.fast && !S.still; st = g;
    if (!prev || g.b !== prev.b) {
      const w = g.sown, same = b => b.every((v, k) => v === all.reduce((n, m) => n + (m.k === k), 0)); let one = !!(prev && w && !calm && !fast && !S.still) || !!(prev && w && calm && S.at === 'lobby' && !S.still);
      if (one) one = same(prev.b) && w.from === prev.b;
      if (one) {
        const late = all.some(m => m.go.length || m.chase) ? 130 : 0; for (const m of all) if (m.go.length) { m.go = []; m.at = m.k; m.chase = true; }      // the one before is still falling: it hurries to its place
        till = sow(w, t + late);
      } else {
        const free = [], need = []; for (let k = 0; k < 14; k++) { const own = inPot(k); own.forEach((m, n) => { if (n >= g.b[k]) free.push(m); else m.n = n; }); for (let n = own.length; n < g.b[k]; n++) need.push([k, n]); }
        for (const m of all) if (m.k < 0) free.push(m); let end = t;
        for (const [k, n] of need) {
          const [x, y] = slot(k, n); let best = 0; free.forEach((m, i) => { if (Math.hypot(m.x - x, m.y - y) < Math.hypot(free[best].x - x, free[best].y - y)) best = i; }); const [m] = free.splice(best, 1), was = m.k; m.k = k; m.n = n; m.moved = true;
          if (was === -1 && !S.still) { const t0 = t + 60 + n*55 + Math.abs(x)*.5, to = lie(m); m.go = [{ how: 'come', t0, end: t0 + 260, to, k }]; end = Math.max(end, t0 + 260); }
          else if (!S.still && !fast) { m.go = [{ how: 'hop', t0: t, end: t + (calm ? 620 : 320), to: lie(m), k, high: 34 }]; end = Math.max(end, m.go[0].end); } else m.go = [];
        }
        for (const m of all) { if (!m.moved || fast) { m.go = []; m.at = m.k; m.chase = true; } m.moved = false; if (S.still) { [m.x, m.y, m.z] = lie(m); m.at = m.k; m.s = 1; m.chase = false; } } till = end;
      }
    }
    const lifted = g.hot ?? -1, w = g.sown; for (const m of all) m.wup = m.k === lifted ? 1 : 0;
    pots.forEach((p, k) => {
      p.can = g.can?.includes(k) ? 1 : 0; p.wa = p.wr = 0; if (w && lifted < 0 && g.win == null) { const c = g.by; if (k === w.steps[w.steps.length - 1]) { p.wr = .55; p.wa = .07; p.wc = c; } }
      if (lifted >= 0) { if (k === lifted) { p.wr = 1.1; p.wa = .22; } else if (g.ways.includes(k)) { p.wa = .14; p.wr = k === g.end ? 1.1 : .3; } p.wc = g.turn; }
    });
  }
  const along = t => { const p = hand; if (t <= p[0].t) return p[0]; for (let i = 1; i < p.length; i++) if (t < p[i].t) { const a = p[i - 1], b = p[i], u = soft((t - a.t)/(b.t - a.t)); return { x: a.x + (b.x - a.x)*u, y: a.y + (b.y - a.y)*u }; } return p[p.length - 1]; };
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms = 90) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); }, done = t >= till, win = done && st ? st.win : null; if (!done) busy = true;
    for (const m of all) {
      if (m.k < 0) continue; const g = m.go[0], home = lie(m); m.up = go(m.up, g ? 0 : m.wup || 0, 70);
      if (g && t >= g.t0) {
        busy = true; m.chase = false; const [tx, ty, tz] = g.to; if (!g.on) { g.on = [m.x, m.y, m.z]; m.at = -1; if (g.first) S.onland?.('hit', 0); } let [fx, fy, fz] = g.on;
        if (g.how === 'come') { const v = Math.min(1, (t - g.t0)/260); m.s = Math.min(1, v*2.4); m.x = tx; m.y = ty; m.z = tz + (1 - v*v)*44; }
        else if (g.how === 'hop') { const u = Math.min(1, (t - g.t0)/(g.end - g.t0)), e = ease(u); m.x = fx + (tx - fx)*e; m.y = fy + (ty - fy)*e; m.z = fz + (tz - fz)*e + Math.sin(Math.PI*u)*g.high; }
        else {      // in the handful, then straight down
          const c = along(Math.min(t, g.at)), e = ease(Math.min(1, (t - g.t0)/LIFT)), u = Math.min(1, Math.max(0, (t - g.at)/FALL)), x = fx + (c.x + g.ox - fx)*e, y = fy + (c.y + g.oy - fy)*e, z = fz + (g.oz - fz)*e;
          m.x = x + (tx - x)*soft(u); m.y = y + (ty - y)*soft(u); m.z = z + (tz - z)*u*u;
        }
        if (g.how !== 'come') m.s = go(m.s, 1);
        if (t >= g.end) { [m.x, m.y, m.z] = g.to; m.at = g.k; pots[g.k].pop = 1; m.go.shift(); if (g.say) S.onland?.(...[g.say].flat()); if (g.ring) S.ring({ x: tx, y: ty, c: hue(g.k), size: 170, amp: .45, dur: 800 }); }
      } else if (g) busy = true;
      else {
        const [hx, hy, hz] = home; if (m.chase) { m.x = go(m.x, hx, 55); m.y = go(m.y, hy, 55); m.z = go(m.z, hz, 55); if (Math.hypot(m.x - hx, m.y - hy, m.z - hz) < .3) m.chase = false; } else { m.x = hx; m.y = hy; m.z = hz + 9*m.up; } m.s = go(m.s, 1);
      }
      const side = m.at >= 0 && store(m.at) ? hue(m.at) : -1; m.t0 = go(m.t0, side === 0 ? 1 : 0, 150); m.t1 = go(m.t1, side === 1 ? 1 : 0, 150); m.glow = go(m.glow, win == null || win < 0 ? .5 + (m.wup || 0)*.5 : hue(m.k) === win ? 1.5 : -.75, 240);
    }
    pots.forEach((p, k) => {
      p.count = all.reduce((n, m) => n + (m.at === k), 0);
      const hold = !done && !(st?.hot >= 0); p.a = go(p.a, hold ? 0 : p.wa || 0); if (p.wa || p.wr) p.c = p.wc; p.rim = go(p.rim, hold ? 0 : p.wr || 0); p.legal = go(p.legal || 0, done && p.can ? 1 : 0, 130); p.pop = go(p.pop, 0, 170); p.num = go(p.num, win == null || win < 0 ? p.count || store(k) ? 1 : .35 : store(k) ? (hue(k) === win ? 1.3 : .55) : .2, 130);
    });
    return busy;
  }
  // the groups the shader looks at: up to six seeds that lie or travel together
  let groups = [];
  function fill(data) {
    data.fill(0); let top = R; groups = [];
    for (const m of all) { data.set([m.x, m.y, m.z, m.k < 0 ? 0 : m.s*m.big], m.i*4); data.set([m.kind, m.t0, m.t1, m.glow], (N + m.i)*4); if (m.s > .01) top = Math.max(top, m.z + R + 1); }
    pots.forEach((p, k) => { data.set([p.a, p.rim, p.c || 0, p.count], (2*N + k)*4); data.set([p.legal || 0, p.num + p.pop*.7], (3*N + k)*4); }); data[(2*N + 20)*4] = st?.flip ? 1 : 0; data[(2*N + 20)*4 + 1] = st?.swap ? 1 : 0;
    const put = list => { for (let i = 0; i < list.length; i += 6) groups.push(list.slice(i, i + 6)); }, live = all.filter(m => m.s > .01 && m.k >= 0), loose = m => m.go.length || m.chase;
    for (let k = 0; k < 14; k++) put(live.filter(m => m.k === k && !loose(m)).sort((a, b) => a.n - b.n)); put(live.filter(loose).sort((a, b) => Math.round(a.x/90) - Math.round(b.x/90) || a.y - b.y));
    groups.forEach((g, i) => { g.forEach((m, j) => { data[((j < 4 ? 4 : 5)*N + i)*4 + j % 4] = m.i + 1; }); }); return top;
  }
  const boxes = (d, put) => groups.forEach((g, i) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const m of g) [m.x, m.y, m.z].forEach((v, a) => { lo[a] = Math.min(lo[a], v - R*1.06); hi[a] = Math.max(hi[a], v + R*1.06); });
    put(i, (lo[0] + hi[0])/2, (lo[1] + hi[1])/2, Math.max(hi[0] - lo[0], hi[1] - lo[1])/2, lo[2], hi[2]);
  });
  function reach(a, b, add) {
    const differ = (i, r) => { for (let k = (r*N + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = 0; i < N; i++) if (differ(i, 0) || differ(i, 1)) for (const d of [a, b]) if (d[i*4 + 3] > .01) add(d[i*4], d[i*4 + 1], 92, d[i*4 + 2] + R);
    for (let k = 0; k < 14; k++) if (differ(k, 2) || differ(k, 3)) { const [x, y] = pit(k), L = store(k) ? SL : PL; for (let v = -L; v <= L; v += 34) add(x, y + v, 48); add(...label(k), 26); }
    if (differ(20, 2)) add(0, 0, 262);
  }
  // how long the seeds are still on their way, in ms of the clock on the wall
  const left = () => { const S = window.StageScene; return !S?.on || S.still ? 0 : Math.max(0, till - S.clock); };
  window.MancalaScene = { glsl: { both, view, grid: false }, n: N, rows: 6, apply, step, fill, boxes, reach, atlas, pace: 2300, lobby: { roll: -.38, zoom: .82 }, pit, slot, label, left, R, W, PL, SL, PX };
})();
