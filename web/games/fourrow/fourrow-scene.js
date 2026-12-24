// The four-in-a-row board (see stage-scene.js): two sheets with six rows of round holes, standing on two feet, open above. The discs go in there and
// stand between the sheets, so they are seen from both sides: they fall, and come to rest with one small bounce.
//   state: {b: [42] -1 empty | 0 | 1 (column*6 + row from the bottom), last: cell, hot: column, land: cell, turn: 0 | 1, line: [4 cells], win: 0 | 1 | -1}
(() => {
  'use strict';
  const N = 42, U = 70, DROP = -234, TRAY = -218, Y0 = 205, HOLE = 28.5, X = c => (c - 3)*U, Y = r => Y0 - r*U;
  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
const float U = 70., R = 31., HOLE = 28.5;
vec2 holeAt(vec2 p){ return vec2((clamp(floor(p.x/U + 3.5), 0., 6.) - 3.)*U, ${Y0}. - clamp(floor((${Y0}. + U*.5 - p.y)/U), 0., 5.)*U); }
// D(k, 0) = y, size, colour, how solid | D(k, 1) = glow, last move | D(k, 2) = where the disc in hand would land: strength, colour
// D(42, 0) = the disc held above the board: x, size, colour | D(43, 0) = the row that won from .. to | D(43, 1) = strength, colour
float segD(vec2 p, vec2 a, vec2 b){ vec2 u = b - a; return length(p - a - u*clamp(dot(p - a, u)/max(dot(u, u), 1.), 0., 1.)); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1), T = D(42, 0), W = D(43, 0), w = D(43, 1); float c0 = floor(p.x/U + 3.5);
  for (int j = -1; j <= 1; j++) { float c = c0 + float(j); if (c < 0. || c > 6.) continue; for (int r = 0; r < 6; r++) {
    vec4 a = D(int(c)*6 + r, 0); if (a.y < .01) continue; float e = max(length(p - vec2((c - 3.)*U, a.x)) - R, 0.), li = D(int(c)*6 + r, 1).x*a.w*a.y*(exp(-e/7.)*.34 + exp(-e/26.)*.11);
    s.x += li*(1. - a.z)*.8; s.y += li*a.z*.09;
  } }
  if (T.y > .01) { float e = max(length(p - vec2(T.x, ${DROP}.)) - R, 0.), li = T.y*(exp(-e/8.)*.4 + exp(-e/30.)*.14); s.x += li*(1. - T.z)*.8; s.y += li*T.z*.1; }
  if (w.x > .01) { float d = segD(p, W.xy, W.zw); s[w.y > .5 ? 1 : 0] += w.x*(exp(-d/9.)*.55 + exp(-d/40.)*.25)*(w.y > .5 ? .5 : 1.); }
  return s;
}
`;
  const view = `
// what a line of sight meets, whichever side of the board it comes from: 11 a sheet, 13 the wall of a hole or an edge, 15 the frame between the sheets, 16 the foot,
// 20 the face of a disc, 21 its rim, 22 the table it stands on, 23 the room behind
const float GROUND = 276.;
float edgeSd(vec2 p){ return box2(p - vec2(0, 33), vec2(262, 229), 18.); }
float plateSd(vec2 p){ return max(edgeSd(p), HOLE - length(p - holeAt(p))); }
float ringSd(vec2 p){ return max(edgeSd(p), -box2(p - vec2(0, -20), vec2(251, 271), 5.)); }      // the sides and the bottom; open above, where the discs go in
float cut(bool ring, vec2 p){ return ring ? ringSd(p) : plateSd(p); }
vec2 cutN(bool ring, vec2 p){ vec2 e = vec2(.5, 0); return normalize(vec2(cut(ring, p + e.xy) - cut(ring, p - e.xy), cut(ring, p + e.yx) - cut(ring, p - e.yx)) + 1e-5); }
// a flat shape as thick as from ta to tb
bool sheet(bool ring, vec3 ro, vec3 rd, float ta, float tb, inout Hit h){
  float t = max(ta, 0.), l = max(length(rd.xy), .01); if (tb < t) return false;
  for (int i = 0; i < 18; i++) {
    vec2 p = ro.xy + rd.xy*t; float s = cut(ring, p);
    if (i == 0 && s < 0. && ta > 0.) { h.t = t; h.m = ring ? 15 : 11; h.n = vec3(0, 0, -sign(rd.z)); if (!ring && s > -3.4) h.n = normalize(vec3(cutN(ring, p)*smoothstep(-3.4, 0., s)*.75, h.n.z)); return true; }
    if (s < .1) { vec2 g = cutN(ring, p); if (dot(g, rd.xy) < 0.) { h.t = t; h.m = ring ? 15 : 13; h.n = vec3(g, 0); return true; } }
    t += max(s, .25)/l; if (t > tb) return false;
  }
  return false;
}
void coin(vec3 ro, vec3 rd, float ta, float tb, vec2 c, vec4 a, vec4 b, inout Hit h){
  if (a.y < .01) return; float r = R*a.y; vec2 l = ro.xy + rd.xy*ta - c; float t = ta; int m = 20;
  if (dot(l, l) > r*r) { float A = dot(rd.xy, rd.xy), B = dot(l, rd.xy), q = B*B - A*(dot(l, l) - r*r); if (q < 0. || A < 1e-6) return; t = ta + (-B - sqrt(q))/A; if (t < ta || t > tb) return; m = 21; }
  vec3 P = ro + rd*t; if (t < 0. || t >= h.t || P.y > 256.) return; h.t = t; h.m = m; h.a = vec4((P.xy - c)/r, a.z, a.w); h.b = b; h.n = m == 21 ? vec3((P.xy - c)/r, 0) : vec3(0, 0, -sign(rd.z));
}
bool block(vec3 ro, vec3 rd, vec3 c, vec3 b, inout Hit h){
  vec3 k = 1./rd, n = k*(ro - c), e = abs(k)*b, p = -n - e, q = -n + e; float a = max(max(p.x, p.y), p.z), z = min(min(q.x, q.y), q.z); if (a > z || a < 0. || a >= h.t) return false;
  h.t = a; h.m = 16; h.n = -sign(rd)*step(p.yzx, p.xyz)*step(p.zxy, p.xyz); return true;
}
void table(vec3 ro, vec3 rd, float t0, inout Hit h){}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  h.t = 1e6; h.m = 23; if (abs(rd.z) < 1e-4) rd.z = 1e-4; if (abs(rd.x) < 1e-5) rd.x = 1e-5; if (abs(rd.y) < 1e-5) rd.y = 1e-5;
  float f = rd.z < 0. ? 1. : -1.; vec4 z = (vec4(0, -6, -24, -30)*(f > 0. ? 1. : 0.) + vec4(-30, -24, -6, 0)*(f > 0. ? 0. : 1.) - ro.z)/rd.z; vec2 p = ro.xy + rd.xy*max(z.x, 0.), q = ro.xy + rd.xy*z.w;
  if (z.w > 0. && min(p.x, q.x) < 264. && max(p.x, q.x) > -264. && max(p.y, q.y) > -266. && min(p.y, q.y) < 264.) {
    bool hit = sheet(false, ro, rd, z.x, z.y, h);
    if (!hit) {
      sheet(true, ro, rd, z.y, z.z, h);
      float ta = z.y + 1./abs(rd.z), tb = z.z - 1./abs(rd.z); vec2 a = ro.xy + rd.xy*max(ta, 0.), b = ro.xy + rd.xy*tb; int c0 = int(clamp(floor((min(a.x, b.x) - R)/U + 3.5), 0., 6.)), c1 = int(clamp(floor((max(a.x, b.x) + R)/U + 3.5), 0., 6.));
      for (int c = c0; c <= c1; c++) for (int r = 0; r < 6; r++) { int k = c*6 + r; vec4 d = D(k, 0); coin(ro, rd, ta, tb, vec2((float(c) - 3.)*U, d.x), d, D(k, 1), h); }
      vec4 T = D(42, 0); coin(ro, rd, ta, tb, vec2(T.x, ${DROP}.), vec4(0, T.y, T.z, 1), vec4(1, 0, 0, 0), h);
      if (h.t > z.z) sheet(false, ro, rd, z.z, z.w, h);
    }
  }
  block(ro, rd, vec3(-196, 266, -15), vec3(52, 10, 62), h); block(ro, rd, vec3(196, 266, -15), vec3(52, 10, 62), h);
  if (rd.y > 0. && ro.y < GROUND) { float t = (GROUND - ro.y)/rd.y; if (t < h.t) { h.t = t; h.m = 22; h.n = vec3(0, -1, 0); } }
}
vec3 room(vec3 ro, vec3 rd){
  float t = (-420. - ro.z)/rd.z; vec3 col = cSky; if (rd.z < 0.) { vec2 p = (ro.xy + rd.xy*t - vec2(0, -150))/vec2(430, 300); col += uSeatC[1]*uSeat.w*exp(-dot(p, p))*mix(-.05, .055, uDark)*(uDark > .5 ? vec3(1.) : 1. - uSeatC[1]); }
  return col;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, K = vec3(uKey.xy, ro.z < -15. ? -uKey.z : uKey.z);
  if (h.m == 23) return room(ro, rd);
  if (h.m == 22) {      // the table: the board's shadow, the glow of the side at the near end, and far away the dark
    vec2 g = P.xz - vec2(0, -15), s = g - vec2(46, -34)*1.4; float under = exp(-max(box2(g, vec2(250, 20), 14.), 0.)/26.), drop = exp(-max(box2(s, vec2(262, 44), 30.), 0.)/60.);
    vec3 col = cFloor*(amb()*1.05 + cLamp*.55)*(1. - mix(.30, .55, uDark)*under)*(1. - mix(.20, .38, uDark)*drop); vec2 w = (g - vec2(0, 150))/vec2(300, 190); vec3 e = uSeatC[0]*uSeat.z*exp(-dot(w, w)); vec4 L = lm(vec2(P.x, 215)); float near = exp(-abs(g.y)/70.);
    col = mix(col*(1. - .22*min(max(e.r, max(e.g, e.b)), 1.)) + e*.12, col + e*cFloor*3.2, uDark) + (uPal[0]*L.x + uPal[1]*L.y)*cFloor*near*mix(.3, 3., uDark);
    return mix(col, room(ro, rd), smoothstep(380., 1250., length(g)));
  }
  vec3 lit = shine(P.xy); float n = noise(P.xy*.05)*.5 + noise(P.xy*.33)*.3 + noise(P.xy*1.5)*.2, ld = max(dot(h.n, K), 0.);
  if (h.m == 16) return cTile*.80*(.9 + .2*n)*(amb()*(h.n.y < -.5 ? 1.1 : .8) + cLamp*(h.n.y < -.5 ? .75 : ld*.8));
  if (h.m == 15 || h.m == 13) return cTile*(h.m == 13 ? .62 : .50)*(amb()*.85 + cLamp*ld*.8 + lit*mix(.9, 2.2, uDark));
  if (h.m == 11) {
    float s = -plateSd(P.xy); vec3 col = cTile*(.88 + .22*n)*(amb() + cLamp*ld + lit*mix(1.5, 4.2, uDark)); vec3 R1 = reflect(rd, normalize(h.n + vec3((n - .5)*.05))); col += shine(P.xy + R1.xy/max(abs(R1.z), .25)*9.)*mix(.03, .05, uDark);
    return col + waves(P.xy, vec2(0.), smoothstep(5., 0., s), false);
  }
  bool one = h.a.z < .5; vec3 c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, .74, uDark); float g = noise(P.xy*.5)*.6 + noise(P.xy*1.9)*.4, r = length(h.a.xy); vec3 N = h.n; vec2 u = h.a.xy/max(r, .01);
  if (h.m == 20) N = normalize(vec3(u*(smoothstep(.69, .74, r) - smoothstep(.74, .79, r))*.5 + u*smoothstep(.90, 1., r)*.6, h.n.z));
  vec3 col = c*(.95 + .10*g)*(amb()*.95 + cLamp*max(dot(N, K), 0.)*1.2); col += c*(one ? .24 : .04)*h.b.x*uDark; col *= h.m == 21 ? .80 : 1. - (1. - smoothstep(.0, .055, abs(r - .74)))*.10;
  if (P.y > -196.) col *= mix(.62, 1., smoothstep(31.5, 24., length(P.xy - holeAt(P.xy))*step(-140., P.y)));      // the rim of the hole keeps the light off its edge
  col *= mix(1., mix(.42, 1., clamp(h.b.x, 0., 1.)), .85);
  if (h.m == 20 && h.b.y > .01) col = mix(col, one ? vec3(.92, .96, 1.) : mix(vec3(.95), uPal[0]*.55, uDark), h.b.y*(1. - smoothstep(.045, .08, abs(r - .34)))*.9);
  return h.a.w < .99 ? mix(cSky, col, h.a.w) : col;
}
// where the disc in hand would land: a ring in the empty hole
vec3 air(vec3 ro, vec3 rd, float T){
  float t = (-15. - ro.z)/rd.z; if (t < 0. || t > T) return vec3(0.); vec2 p = ro.xy + rd.xy*t, c = holeAt(p); if (p.y < -150. || abs(p.x) > 246.) return vec3(0.);
  vec4 k = D(int(c.x/U + 3.5)*6 + int((${Y0}. - c.y)/U + .5), 2); if (k.x < .01) return vec3(0.); float d = length(p - c), a = k.x*(.14*step(d, HOLE) + .75*(1. - smoothstep(1., 2.6, abs(d - 21.)))); vec3 q = uPal[k.y > .5 ? 1 : 0];
  return mix((q*.8 - cSky)*a, q*a*.8, uDark);
}
`;

  const disc = Array.from({ length: N }, () => ({ on: false, c: 0, y: 0, s: 0, a: 1, glow: 1, last: 0, fall: null, gone: null })), land = Array.from({ length: N }, () => 0);
  let st = null, tray = 0, trayX = 0, trayC = 0, beam = 0, beamAt = 0, ends = [0, 0, 0, 0], beamC = 0, row = [], litAt = [];
  const at = k => [X(Math.floor(k/6)), Y(k % 6)];

  function apply(g, calm, t) {
    const S = window.StageScene, prev = st, fast = !!g.fast && !S.still; st = g; const fresh = [], gone = [];
    for (let k = 0; k < N; k++) { const d = disc[k], c = g.b[k]; if (c >= 0 && (!d.on || d.c !== c)) fresh.push(k); else if (c < 0 && d.on) gone.push(k); }
    const one = fresh.length === 1 && !!prev && !fast, mine = one && prev.hot === Math.floor(fresh[0]/6); let hit = 0;
    for (const k of fresh) {
      const d = disc[k], y = at(k)[1], T = Math.sqrt((y - DROP)/423)*(one ? 360 : 300); Object.assign(d, { on: true, c: g.b[k], gone: null, a: 1, glow: 1, s: 1, y: S.still ? y : DROP });
      d.fall = S.still ? null : fast ? { t0: t, hold: 0, T: 130, from: y - 40, to: y, up: 0 } : { t0: t + (one ? 0 : Math.floor(k/6)*70 + (k % 6)*110*(calm ? 1 : .5)), hold: one && !mine ? 300 : 0, T, from: DROP, to: y, up: (y - DROP)*.045, one };
      if (one) hit = (mine ? 0 : 300) + T;
    }
    // a cleared board drops its discs through the floor, column after column; a move taken back goes up the way it came
    const all = gone.length > 2 && g.b.every(c => c < 0); for (const k of gone) { const d = disc[k]; d.on = false; d.fall = null; d.gone = all ? { t0: t + Math.floor(k/6)*32, dur: 430, from: d.y, drop: 1 } : { t0: t, dur: fast ? 110 : 230, from: d.y, drop: 0 }; }
    row = g.line || []; if (row.length) { if (!prev || !prev.line) { litAt = row.map((_, i) => t + hit + 240 + i*110); beamAt = t + hit + 240 + row.length*110; } ends = [...at(row[0]), ...at(row[row.length - 1])]; beamC = g.b[row[0]]; }
    if (g.hot >= 0) { trayC = g.turn; if (tray < .05) trayX = X(g.hot); }
  }
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms = 110, eps = .004) => { const d = to - v; if (Math.abs(d) < eps) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); }, win = st ? st.win : null;
    for (let k = 0; k < N; k++) {
      const d = disc[k], y = at(k)[1]; land[k] = go(land[k], st && st.hot >= 0 && st.land === k ? 1 : 0, 80);
      if (d.on) {
        if (d.fall) {
          const f = d.fall, u = (t - f.t0 - f.hold)/f.T; busy = true; d.s = f.hold ? Math.min(1, Math.max(0, (t - f.t0)/140)) : 1;
          if (u < 1) d.y = f.from + (f.to - f.from)*Math.max(0, u)**2;
          else { if (!f.said) { f.said = true; if (f.one) { S.ring({ x: at(k)[0], y, c: d.c, size: 170, amp: .4, dur: 760 }); S.onland?.('put', k); } } const v = (u - 1)*f.T/190; d.y = f.to - f.up*4*Math.min(1, v)*(1 - Math.min(1, v)); if (v >= 1 || !f.up) { d.fall = null; d.y = y; d.s = 1; } }
        } else d.y = y;
        const i = row.indexOf(k); if (i >= 0 && t >= litAt[i] && !litAt.said?.[i]) { (litAt.said ||= [])[i] = true; S.onland?.('turn', i + 2); } if (i >= 0 && t < litAt[i]) busy = true;
        d.glow = go(d.glow, row.length ? (i >= 0 ? (t >= litAt[i] ? 1.75 : 1) : .28) : win === -1 ? .85 : 1, 200); d.last = go(d.last, st.last === k && !row.length && !d.fall ? 1 : 0, 90);
      } else if (d.gone) {
        const u = Math.min(1, Math.max(0, (t - d.gone.t0)/d.gone.dur)); busy = true; d.last = 0; if (d.gone.drop) d.y = d.gone.from + 560*u*u; else { d.y = d.gone.from + (DROP - d.gone.from)*(1 - (1 - u)**2); d.a = 1 - u*u; }
        if (u >= 1 || S.still) { d.gone = null; d.s = 0; d.a = 1; }
      }
    }
    const hot = st && st.hot >= 0; tray = go(tray, hot ? 1 : 0, hot ? 60 : 30); if (hot) trayX = go(trayX, X(st.hot), 55, .3);
    const w = row.length > 0; if (w && t < beamAt) busy = true; beam = go(beam, w && t >= beamAt ? 1 : 0, w ? 200 : 60);
    return busy;
  }
  function fill(data) {
    const w = N + 2; data.fill(0);
    for (let k = 0; k < N; k++) { const d = disc[k]; if (d.s > 0) { data.set([d.y, d.s, d.c, d.a], k*4); data.set([d.glow, d.last], (w + k)*4); } if (land[k] > 0) data.set([land[k], trayC], (2*w + k)*4); }
    data.set([trayX, tray, trayC], N*4); data.set(ends, (N + 1)*4); data.set([beam, beamC], (w + N + 1)*4); return 1;
  }
  window.FourrowScene = { glsl: { both, view, grid: false, own: true }, n: N + 2, rows: 3, apply, step, fill, pace: 1000, lobby: { roll: 0, tilt: -.20, turn: .50, zoom: .74, right: .10 }, play: { tilt: -.15, turn: .30, zoom: .92, small: .91 }, end: { roll: 0, tilt: -.18, turn: .46 },
    // the place between the two sheets that a line of sight meets
    pick(from, to) { const t = -(from[2] + 15)/to[2]; return { x: from[0] + to[0]*t, y: from[1] + to[1]*t }; }, U, TRAY, HOLE, at };
})();
