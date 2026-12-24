// The four-in-a-row board (see stage-scene.js): a slab with a tray along the top and six rows of round holes. The discs run behind the
// front, so they are only seen through the holes: they leave the tray, fall, and come to rest with one small bounce.
//   state: {b: [42] -1 empty | 0 | 1 (column*6 + row from the bottom), last: cell, hot: column, land: cell, turn: 0 | 1, line: [4 cells], win: 0 | 1 | -1}
(() => {
  'use strict';
  const N = 42, U = 70, TRAY = -218, Y0 = 205, HOLE = 28.5, X = c => (c - 3)*U, Y = r => Y0 - r*U;
  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
const float U = 70., R = 31.;
vec2 holeAt(vec2 p){ return vec2((clamp(floor(p.x/U + 3.5), 0., 6.) - 3.)*U, ${Y0}. - clamp(floor((${Y0}. + U*.5 - p.y)/U), 0., 5.)*U); }
float holeSd(vec2 p){ return min(box2(p - vec2(0, ${TRAY}.), vec2(249., 31.), 16.), length(p - holeAt(p)) - ${HOLE}); }
// D(k, 0) = y, size, colour, how solid | D(k, 1) = glow, last move | D(k, 2) = where the disc in the tray would land: strength, colour
// D(42, 0) = the disc in the tray: x, size, colour | D(43, 0) = the row that won from .. to | D(43, 1) = strength, colour
float segD(vec2 p, vec2 a, vec2 b){ vec2 u = b - a; return length(p - a - u*clamp(dot(p - a, u)/max(dot(u, u), 1.), 0., 1.)); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1), T = D(42, 0), W = D(43, 0), w = D(43, 1); float c0 = floor(p.x/U + 3.5);
  for (int j = -1; j <= 1; j++) { float c = c0 + float(j); if (c < 0. || c > 6.) continue; for (int r = 0; r < 6; r++) {
    vec4 a = D(int(c)*6 + r, 0); if (a.y < .01) continue; float e = max(length(p - vec2((c - 3.)*U, a.x)) - R, 0.), li = D(int(c)*6 + r, 1).x*a.w*a.y*(exp(-e/7.)*.34 + exp(-e/26.)*.11);
    s.x += li*(1. - a.z)*.8; s.y += li*a.z*.09;
  } }
  if (T.y > .01) { float e = max(length(p - vec2(T.x, ${TRAY}.)) - R, 0.), li = T.y*(exp(-e/8.)*.4 + exp(-e/30.)*.14); s.x += li*(1. - T.z)*.8; s.y += li*T.z*.1; }
  if (w.x > .01) { float d = segD(p, W.xy, W.zw); s[w.y > .5 ? 1 : 0] += w.x*(exp(-d/9.)*.55 + exp(-d/40.)*.25)*(w.y > .5 ? .5 : 1.); }
  return s;
}
`;
  const view = `
// 11 the front, 13 the wall of a hole, 14 the back seen through a hole, 20 a disc
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; float s = min(holeSd(A.xy), 1e3), o = slabSd(A.xy); vec2 e = vec2(.6, 0.); h.t = t0; h.n = vec3(0, 0, 1);
  if (s > 0.) {
    h.m = 11; if (s < 3.4) h.n = normalize(vec3(-vec2(holeSd(A.xy + e.xy) - holeSd(A.xy - e.xy), holeSd(A.xy + e.yx) - holeSd(A.xy - e.yx))*smoothstep(3.4, 0., s)*.75, 1.));
    else if (o > -5.) h.n = normalize(vec3(vec2(slabSd(A.xy + e.xy) - slabSd(A.xy - e.xy), slabSd(A.xy + e.yx) - slabSd(A.xy - e.yx))*smoothstep(-5., 0., o)*.7, 1.));
    return;
  }
  float t1 = -(ro.z + 5.)/rd.z; vec3 P = ro + rd*t1; vec2 g = -vec2(holeSd(A.xy + e.xy) - holeSd(A.xy - e.xy), holeSd(A.xy + e.yx) - holeSd(A.xy - e.yx));
  if (holeSd(P.xy) > 0.) { h.t = mix(t0, t1, .5); h.m = 13; h.n = normalize(vec3(g, .25)); return; }
  float c = clamp(floor(P.x/U + 3.5), 0., 6.);
  for (int r = 0; r < 6; r++) {
    int k = int(c)*6 + r; vec4 a = D(k, 0); vec2 l = P.xy - vec2((c - 3.)*U, a.x); if (a.y > .01 && length(l) < R*a.y) { h.t = t1; h.m = 20; h.a = vec4(l/(R*a.y), a.z, a.w); h.b = D(k, 1); return; }
  }
  vec4 T = D(42, 0); vec2 l = P.xy - vec2(T.x, ${TRAY}.); if (T.y > .01 && length(l) < R*T.y) { h.t = t1; h.m = 20; h.a = vec4(l/(R*T.y), T.z, 1); h.b = vec4(1, 0, 0, 0); return; }
  float t2 = -(ro.z + 16.)/rd.z; vec3 B = ro + rd*t2; if (holeSd(B.xy) > 0.) { h.t = mix(t1, t2, .5); h.m = 13; h.n = normalize(vec3(g, .25)); } else { h.t = t2; h.m = 14; }
}
void pieces(vec3 ro, vec3 rd, inout Hit h){}
// the edge of the hole keeps the lamp off what lies deeper
float lampIn(vec3 P){ return smoothstep(2.5, -3.5, holeSd(P.xy - uKey.xy/uKey.z*P.z)); }
vec3 back(vec3 P){
  vec2 c = holeAt(P.xy); vec4 t = D(int(c.x/U + 3.5)*6 + int((${Y0}. - c.y)/U + .5), 2); vec3 lit = shine(P.xy);
  vec3 col = cGroove*(.75 + .2*noise(P.xy*.4))*(amb()*.7 + cLamp*.6*lampIn(P) + lit*mix(.8, 2.2, uDark));
  if (t.x > .01 && P.y > ${TRAY + 40}.) { float d = length(P.xy - c); col = mark(col, uPal[t.y > .5 ? 1 : 0], t.x*(.16 + .75*(1. - smoothstep(1., 2.4, abs(d - 21.))))*mix(.7, .8, uDark)); }
  return col;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, lit = shine(P.xy); vec4 L = lm(P.xy);
  if (h.m == 14) return back(P);
  if (h.m == 13) return cTile*.40*(amb() + cLamp*.5*max(dot(h.n, uKey), 0.) + lit*1.8);
  if (h.m == 11) {
    float s = holeSd(P.xy), n = noise(P.xy*.05)*.5 + noise(P.xy*.33)*.3 + noise(P.xy*1.5)*.2;
    vec3 col = cTile*(.88 + .22*n)*(amb() + cLamp*max(dot(h.n, uKey), 0.) + lit*mix(1.5, 4.2, uDark)); vec3 R1 = reflect(rd, normalize(h.n + vec3((n - .5)*.05))); col += shine(P.xy + R1.xy/max(R1.z, .25)*9.)*mix(.03, .05, uDark);
    return col + waves(P.xy, vec2(0.), smoothstep(5., 0., s), false);
  }
  bool one = h.a.z < .5; float r = length(h.a.xy), n = noise(P.xy*.5)*.6 + noise(P.xy*1.9)*.4, ridge = 1. - smoothstep(.0, .055, abs(r - .74)), in1 = lampIn(P); vec2 u = h.a.xy/max(r, .01);
  vec3 N = normalize(vec3(u*(smoothstep(.69, .74, r) - smoothstep(.74, .79, r))*.5, 1.)), c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, .74, uDark);
  vec3 col = c*(.95 + .10*n)*(amb()*(.72 + .28*in1) + cLamp*max(dot(N, uKey), 0.)*1.25*mix(.25, 1., in1)); col += c*(one ? .24 : .04)*h.b.x*uDark; col *= 1. - ridge*.10; col *= mix(.94, 1., smoothstep(.76, .72, r));
  col *= mix(1., mix(.42, 1., clamp(h.b.x, 0., 1.)), .85);
  if (h.b.y > .01) col = mix(col, one ? vec3(.92, .96, 1.) : mix(vec3(.95), uPal[0]*.55, uDark), h.b.y*(1. - smoothstep(.045, .08, abs(r - .34)))*.9);
  return h.a.w < .99 ? mix(back(P), col, h.a.w) : col;
}
vec3 air(vec3 ro, vec3 rd, float T){ return vec3(0.); }
`;

  const disc = Array.from({ length: N }, () => ({ on: false, c: 0, y: 0, s: 0, a: 1, glow: 1, last: 0, fall: null, gone: null })), land = Array.from({ length: N }, () => 0);
  let st = null, tray = 0, trayX = 0, trayC = 0, beam = 0, beamAt = 0, ends = [0, 0, 0, 0], beamC = 0, row = [], litAt = [];
  const at = k => [X(Math.floor(k/6)), Y(k % 6)];

  function apply(g, calm, t) {
    const S = window.StageScene, prev = st, fast = !!g.fast && !S.still; st = g; const fresh = [], gone = [];
    for (let k = 0; k < N; k++) { const d = disc[k], c = g.b[k]; if (c >= 0 && (!d.on || d.c !== c)) fresh.push(k); else if (c < 0 && d.on) gone.push(k); }
    const one = fresh.length === 1 && !!prev && !fast, mine = one && prev.hot === Math.floor(fresh[0]/6); let hit = 0;
    for (const k of fresh) {
      const d = disc[k], y = at(k)[1], T = Math.sqrt((y - TRAY)/423)*(one ? 360 : 300); Object.assign(d, { on: true, c: g.b[k], gone: null, a: 1, glow: 1, s: 1, y: S.still ? y : TRAY });
      d.fall = S.still ? null : fast ? { t0: t, hold: 0, T: 130, from: y - 40, to: y, up: 0 } : { t0: t + (one ? 0 : Math.floor(k/6)*70 + (k % 6)*110*(calm ? 1 : .5)), hold: one && !mine ? 300 : 0, T, from: TRAY, to: y, up: (y - TRAY)*.045, one };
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
        const u = Math.min(1, Math.max(0, (t - d.gone.t0)/d.gone.dur)); busy = true; d.last = 0; if (d.gone.drop) d.y = d.gone.from + 560*u*u; else { d.y = d.gone.from + (TRAY - d.gone.from)*(1 - (1 - u)**2); d.a = 1 - u*u; }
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
  window.FourrowScene = { glsl: { both, view, grid: false }, n: N + 2, rows: 3, apply, step, fill, pace: 1000, lobby: { roll: 0, tilt: -.20, turn: .46, zoom: .79, right: .10 }, play: { tilt: -.15, turn: .30, zoom: .93, small: .93 }, end: { roll: 0, tilt: -.18, turn: .44 },
    // the place on the front of the board that a line of sight meets
    pick(from, to) { const t = -from[2]/to[2]; return { x: from[0] + to[0]*t, y: from[1] + to[1]*t }; }, U, TRAY, HOLE, at };
})();
