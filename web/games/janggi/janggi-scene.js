// What stands on the 장기 board (see stage-scene.js): a wooden board with inked lines and octagonal wooden pieces of three sizes, their
// characters cut into the top. A piece is lifted, carried over and set down; what stood there is gone under it.
//   state: {b: [90] +type 초 | -type 한 (types as in janggi.html), last: {f, t} | null, sel: cell, marks: [cells to go to], hits: [cells to take],
//           drag: {s, x, y} (under the finger), check: cell of a 궁 in check | -1, ways, king, cry, to: the check itself (cry-light.js), turn, win, flip}
//   cells as the page numbers them: row * 9 + column, row 0 = 한's back row at the top
(() => {
  'use strict';
  const PX = 58, PY = 51.5, N = 32, W = [0, 34, 34, 42, 42, 42, 42, 53], H = [0, 10, 10, 12, 12, 12, 12, 15];      // widths as on a real set, 사 and 졸 a little larger
  const at = s => [(s % 9 - 4)*PX, (Math.floor(s/9) - 4.5)*PY], CELL = 256, INK = 220, cry = CryLight(6, N, { grid: [7, 3], first: 2, set: ['jang', 'meong', 'mate'] });
  const both = `
const float PX = ${PX}., PY = ${PY};
// D(i, 0) = a piece: x y z size | D(i, 1) = type, side, glow, warning | D(i, 2) = half width, height, rim light, turned askew by | D(i, 3) = a mark: x y strength kind | D(i, 4) = its half width, colour | D(i, 5) = a puff of dust: x y radius strength | from 6 on: cry-light.js
float slabSd(vec2 p){ return box2(p, vec2(262.), 12.); }
float oct(vec2 p, float r){ p = abs(p); return max(max(p.x, p.y), (p.x + p.y)*.70710678) - r; }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB;
  for (int i = 0; i < ${N}; i++) {
    vec4 a = D(i, 0); if (a.w < .01) continue; vec2 l = p - a.xy; if (dot(l, l) > 14000.) continue;
    vec4 b = D(i, 1), c = D(i, 2); a.w *= clamp(1. + a.z/c.y, 0., 1.); float z = max(a.z, 0.) - base, w = 1.3 + z*.11, d = oct(l, c.x), e = max(d, 0.); vec2 u = dn*z, v = dn*(z + c.y);
    float m = clamp(dot(l - u, v - u)/max(dot(v - u, v - u), 1.), 0., 1.);
    s.z *= mix(1., mix(.16, 1., smoothstep(-w, w, oct(l - mix(u, v, m), c.x))), a.w);
    s.w *= 1. - .5*exp(-e/5.)*exp(-z/12.)*a.w;
    s.y += b.w*exp(-e/16.)*.55; if (b.z > 1.) s[b.y > .5 ? 1 : 0] += (b.z - 1.)*exp(-e/14.)*.35;
  }
  return s;
}
`;
  const view = `
uniform sampler2D uAtlas;
${cry.glsl}
const float K = .05, CH = 2.1, DEEP = 1.5;
const vec2 DIR[8] = vec2[8](vec2(1, 0), vec2(.70710678, .70710678), vec2(0, 1), vec2(-.70710678, .70710678), vec2(-1, 0), vec2(-.70710678, -.70710678), vec2(0, -1), vec2(.70710678, -.70710678));
// 21 the board; 20 a piece: h.a = the point in its own frame and its half width, h.b = type, side, glow, warning
void table(vec3 ro, vec3 rd, float t0, inout Hit h){ h.t = t0; h.m = 21; h.n = vec3(0, 0, 1); }
bool piece(vec3 o, vec3 d, float r, float H, out float t, out vec3 n){
  t = (H - o.z)/d.z; float far = -o.z/d.z; n = vec3(0, 0, 1);
  for (int i = 0; i < 8; i++) for (int j = 0; j < 2; j++) {      // the eight sides, and the cut edge above each
    float k = j == 0 ? K : 1., den = dot(d.xy, DIR[i]) + k*d.z, num = (j == 0 ? r : r - K*H - CH + H) - dot(o.xy, DIR[i]) - k*o.z;
    if (den < -1e-6) { float x = num/den; if (x > t) { t = x; n = normalize(vec3(DIR[i], k)); } } else if (den > 1e-6) far = min(far, num/den); else if (num < 0.) return false;
    if (t > far) return false;
  }
  return t > 0.;
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  vec2 A = (ro + rd*((uTop - ro.z)/rd.z)).xy, B = (ro + rd*(-ro.z/rd.z)).xy, s = B - A; float ss = max(dot(s, s), 1e-4);
  uint m = near(); while (m != 0u) { int i = low(m);
    vec4 a = D(i, 0); if (a.w < .01) continue; vec4 c = D(i, 2); vec2 q = a.xy - A; q -= s*clamp(dot(q, s)/ss, 0., 1.); if (dot(q, q) > c.x*c.x*1.18) continue;
    float t, co = cos(c.w), si = sin(c.w); mat2 M = mat2(co, -si, si, co); vec3 n, o = ro - a.xyz, d = rd; o.xy = M*o.xy; d.xy = M*d.xy; if (piece(o, d, c.x, c.y, t, n) && t < h.t) { h.t = t; n.xy = n.xy*M; h.n = n; h.m = 20; h.a = vec4(o + d*t, float(i)); h.b = D(i, 1); }
  }
}
float grain(vec2 p){ return mix(.89, 1.07, noise(vec2(p.x*.011 + noise(p*.013)*1.6, p.y*.15)))*(.95 + .10*noise(vec2(p.x*.07, p.y*1.3))); }
float ink(vec2 uv, vec2 cell, float lod){ uv = clamp(uv, .01, .99); return textureLod(uAtlas, (cell + uv)/vec2(7., 3.), lod).r; }
float seg(vec2 p, vec2 a, vec2 b){ vec2 u = b - a; p -= a; return length(p - u*clamp(dot(p, u)/dot(u, u), 0., 1.)); }
vec3 markC(float k){ return k < .5 ? mix(vec3(.02, .13, .80), vec3(.03, .20, 1.), uDark) : k < 1.5 ? vec3(.80, .05, .03) : mix(vec3(.50, .24, .05), vec3(1., .84, .56), uDark); }
vec3 board(vec3 P, vec3 N, float px){
  vec2 p = P.xy; float s = slabSd(p), n = grain(p); vec4 L = lm(p);
  if (s > -5.) { vec2 e = vec2(.6, 0); N = normalize(vec3(vec2(slabSd(p + e.xy) - slabSd(p - e.xy), slabSd(p + e.yx) - slabSd(p - e.yx))*smoothstep(-5., 0., s)*.8, 1.)); }
  // the lines: ten across, nine down, the four of the palaces
  vec2 E = vec2(PX*4., PY*4.5), g = p/vec2(PX, PY) + vec2(0., .5), f = abs(g - floor(g + .5))*vec2(PX, PY), a = abs(p) - E; float w = max(px*.55, .35), l = 1e3;
  if (a.y < .8) l = min(l, f.x + max(a.x, 0.)*9.); if (a.x < .8) l = min(l, f.y + max(a.y, 0.)*9.); l -= .55;
  l = min(l, abs(max(a.x, a.y)) - 1.15); vec2 q = vec2(p.x, abs(p.y) - PY*3.5);
  l = min(l, min(seg(q, vec2(-PX, -PY), vec2(PX, PY)), seg(q, vec2(PX, -PY), vec2(-PX, PY))) - .55);
  float line = smoothstep(w, -w, l);
  vec3 col = cTile*n*(1. - .80*line); col *= amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*mix(L.w, 1., .3)*1.15; col += cTile*shine(p)*mix(.8, 2.2, uDark);
  col = embers(col, p, px); if (kingGlow() > .003) {      // the palace of a 궁 in check glows along its lines
    vec2 k = p - vec2(0., sign(kingAt().y)*PY*3.5), b = abs(k) - vec2(PX, PY); float e = max(b.x, b.y), d = e < 0. ? min(min(-e, min(abs(k.x), abs(k.y))), min(seg(k, vec2(-PX, -PY), vec2(PX, PY)), seg(k, vec2(PX, -PY), vec2(-PX, PY)))) : length(max(b, 0.)), g = kingGlow(), nn = noise(p*.19)*.6 + noise(p*.7)*.4;
    col = mix(col, kingC()*(1.1 + nn), smoothstep(w, -w, d - .9 - nn)*min(1., g*1.3)*(.55 + .45*nn)); col += kingC()*g*(exp(-d/5.)*.30 + (e < 0. ? .07 : .07*exp(-d/16.)))*mix(.75, 1., uDark);
  }
  for (int i = 0; i < ${N}; i++) {
    vec4 m = D(i, 3); if (m.z < .004) { if (m.w < 0.) break; continue; } vec4 c = D(i, 4); vec2 o = p - m.xy; if (dot(o, o) > 2600.) continue; float d;
    if (m.w < .5) d = length(o) - c.x; else d = abs(oct(o, c.x)) - (m.w < 1.5 ? 1.7 : .9);
    col = mix(col, markC(c.y)*mix(.85, .75, uDark), smoothstep(w, -w, d)*m.z); if (m.w < 1.5) col += markC(c.y)*exp(-max(d, 0.)/4.5)*m.z*mix(.05, .16, uDark);
  }
  // the dust a piece knocks out of the wood: puffs with torn edges, lit by the lamp
  float dust = 0.; for (int i = 0; i < ${N}; i++) { vec4 m = D(i, 5); if (m.w <= 0.) break; vec2 o = p - m.xy; float d = dot(o, o)/(m.z*m.z); if (d < 1.) dust += m.w*(1. - d)*(1. - d)*(m.z < 2.6 ? 1. : smoothstep(.18, .75, noise(o*(1.6/sqrt(m.z)) + float(i)*7.3) + .35*(1. - d))); }
  if (dust > .002) col = mix(col, vec3(.90, .74, .50)*(amb()*L.w*1.2 + cLamp*mix(.55, 1., L.z)*1.15), 1. - exp(-dust));
  return call(col, p, px);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n; float px = h.t/uF, sunk = 0.; if (h.m == 20) { vec4 a = D(int(h.a.w + .5), 0); sunk = smoothstep(.35, 1., -a.z/D(int(h.a.w + .5), 2).y); }
  vec3 ground = vec3(0.); if (h.m != 20 || sunk > 0.) { float t0 = -ro.z/rd.z; ground = board(ro + rd*t0, vec3(0, 0, 1), t0/uF); } if (h.m != 20) return ground;
  vec3 q = h.a.xyz; vec4 c = D(int(h.a.w + .5), 2); float r = c.x, cs = h.b.y > .5 ? -1. : 1., id = h.a.w*17.3, k = 0., dark = 0., edge = 0.; bool top = N.z > .99;
  if (top) {                                                 // the character, cut into the wood and painted
    float span = r*2.*(h.b.x < 2.5 ? .70 : .66)*${(CELL/INK).toFixed(4)}, lod = max(0., log2(${CELL}.*px/span)); vec2 uv = q.xy*cs/span + .5, cell = vec2(h.b.x - 1., h.b.y); float e = max(px*.7, .35)/span;
    float deep = DEEP*r/21.; uv += rd.xy/rd.z*-deep*ink(uv, cell, lod + 1.)*cs/span;                       // one looks down into the cut
    k = ink(uv, cell, lod); e = max(e, .55/span); vec2 g = vec2(ink(uv + vec2(e, 0), cell, lod) - ink(uv - vec2(e, 0), cell, lod), ink(uv + vec2(0, e), cell, lod) - ink(uv - vec2(0, e), cell, lod))*cs;
    vec2 to = uKey.xy/uKey.z*deep*2.4*cs/span;                // the wall on the lamp's side throws its shadow on the floor of the cut, the one across catches the light
    for (int i = 1; i <= 4; i++) dark += (1. - ink(uv + to*float(i)*.25, cell, lod))*.25; dark *= k;
    edge = clamp(ink(uv + to*.55, cell, lod) - k, 0., 1.);
    N = normalize(vec3(g*1.5, 1.));
  }
  float n = grain(q.xy*vec2(1.6, 1.1) + id), dif = max(dot(N, uKey), 0.), foot = smoothstep(-1., 7., q.z);
  vec3 wood = mix(vec3(.86, .52, .20), vec3(1., .75, .38), n*.8)*mix(1., .88, uDark), paint = h.b.y > .5 ? vec3(.50, .018, .012) : vec3(.006, .17, .062);
  if (!top) wood *= N.z > .5 ? 1.02 : mix(.50, .78, foot);
  vec3 col = mix(wood, paint*mix(1., 1.05, uDark), k)*(amb()*mix(.55, 1., foot) + cLamp*dif*1.35);
  col *= 1. - .72*dark; col += wood*edge*(amb()*.35 + cLamp*.75);
  if (top) col *= mix(.93, 1., smoothstep(0., 3., -oct(q.xy, r - CH - 1.5)));
  col += pow(max(dot(reflect(rd, N), uKey), 0.), 26.)*mix(.05, .07, uDark);
  float rim = top ? 0. : N.z > .5 ? 1. : .35; col = mix(col, markC(0.)*.9, c.z*rim*.9); col = mix(col, vec3(.85, .05, .03), h.b.w*rim*.85);
  return mix(call(col*mix(1., 1.14, uDark)*mix(.38, 1., clamp(h.b.z, 0., 1.))*(1. + .18*max(h.b.z - 1., 0.))*(1. - .45*sunk), P.xy, px), ground, sunk*sunk);      // a taken piece goes down into the wood
}
vec3 air(vec3 ro, vec3 rd, float T){ if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.; return vec3(0.); }
`;
  // the fourteen characters, white on black
  function atlas() {
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = CELL*7; c.height = CELL*3; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${INK*.9}px 'Noto Serif KR', Batang, serif`;
    ['cho', 'han'].forEach((side, y) => { for (let t = 1; t <= 7; t++) { const d = window.JG_GLYPHS?.[side]?.[t]; g.setTransform(1, 0, 0, 1, (t - .5)*CELL, (y + .5)*CELL); if (d) { g.scale(INK/100, INK/100); g.fill(new Path2D(d)); } else g.fillText((y ? '兵士象馬包車漢' : '卒士象馬包車楚')[t - 1], 0, 0); } });
    cry.paint(g, CELL); return c;
  }

  // thirty-two pieces, each always the same one
  const all = []; for (const c of [1, -1]) for (const [t, n] of [[1, 5], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 1]]) for (let i = 0; i < n; i++) all.push({ v: c*t, t, c: c > 0 ? 0 : 1, cell: -1, x: 0, y: 0, z: 0, s: 0, up: 0, rim: 0, warn: 0, glow: 1, go: null, come: null, out: null });
  let st = null, marks = [], hushT = 0, dust = [], alarm = null;      // alarm: a 궁 in check beats like a heart for a while
  // more of it where the piece was heading, in gusts, never a ring; grains fly on alone
  function puff(x, y, r, ux, uy, k, t) {
    const gust = Math.random()*6.283; for (let i = 0; i < 24 && dust.length < N; i++) {
      const grain = i > 16, a = Math.random() < .55 ? Math.atan2(uy, ux) + (Math.random() - .5)*2.6 : gust + (Math.random() - .5)*4.6, far = (grain ? 16 + Math.random()*34 : 5 + Math.random()*Math.random()*30)*k, from = r*(.80 + Math.random()*.22);
      dust.push({ x: x + Math.cos(a)*from, y: y + Math.sin(a)*from, dx: Math.cos(a)*far + ux*4, dy: Math.sin(a)*far + uy*4, r: grain ? .9 + Math.random()*.9 : 4 + Math.random()*4, to: grain ? 1 : 1.9 + Math.random()*1.3, a: (grain ? .9 : .30 + Math.random()*.38)*Math.min(1.15, k), t0: t + Math.random()*30, dur: (grain ? 330 : 520) + Math.random()*330 });
    }
  }
  const ease = u => u < .5 ? 4*u*u*u : 1 - Math.pow(-2*u + 2, 3)/2;

  function apply(g, calm, t) {
    const prev = st, S = StageScene; st = g; const by = new Map(all.filter(m => m.cell >= 0).map(m => [m.cell, m])), L = g.last;
    // one move further: that piece is carried over. Any other position: every piece finds its nearest place
    const fast = !!g.fast && !S.still;
    if (fast) { hushT = 0; dust = []; for (const m of all) { if (m.out && m.out.t0 > t) m.out.t0 = t; m.go = m.come = null; } }      // stepped through quickly: whatever is on its way runs straight to its place
    let one = !!(prev && L && !calm && !fast && !S.still && g.b !== prev.b && by.has(L.f) && !g.b[L.f]); if (one) for (let s = 0; s < 90 && one; s++) one = g.b[s] === (s === L.f ? 0 : s === L.t ? prev.b[L.f] : prev.b[s]);
    let land = null; if (one) {
      const m = by.get(L.f), cap = by.get(L.t) || null, [tx, ty] = at(L.t), d = Math.hypot(tx - m.x, ty - m.y), held = !!(prev.drag && prev.drag.s === L.f);
      m.cell = L.t; m.come = m.out = null; m.go = { fx: m.x, fy: m.y, fz: m.z, tx, ty, t0: t, dur: held ? 130 : 250 + Math.min(230, d*.62), lift: held ? 0 : cap ? 40 : 30, cap, ux: d ? (tx - m.x)/d : 0, uy: d ? (ty - m.y)/d : -1, hit: true }; if (cap) { cap.cell = -1; cap.go = cap.come = null; cap.out = { t0: t + Math.max(0, m.go.dur - (held ? 130 : 190)) }; }
      if (g.mate) { const go = m.go; Object.assign(go, { lift: 58, dur: Math.max(230, go.dur) + 300 + 95, over: Math.max(230, go.dur) }); if (cap) cap.out.t0 = t + go.dur - 60; }      // the move that ends it: held over the place for a breath, then struck down
      land = t + m.go.dur; hushT = land + 130;
    } else if (!prev || g.b !== prev.b) {
      const need = new Map(); for (let s = 0; s < 90; s++) if (g.b[s]) need.set(s, g.b[s]);
      for (const m of all) if (m.cell >= 0 && need.get(m.cell) === m.v) need.delete(m.cell); else if (m.cell >= 0) m.was = m.cell, m.cell = -2;
      for (const [s, v] of need) {
        const [x, y] = at(s), free = all.filter(m => m.v === v && m.cell < 0).sort((a, b) => a.cell - b.cell || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)), m = free[0]; if (!m) continue;
        const stood = m.cell === -2; m.cell = s; m.out = null; if (fast) { if (!stood) { m.x = x; m.y = y; m.z = 0; m.s = 0; } } else if (stood && !S.still) m.go = { fx: m.x, fy: m.y, fz: m.z, tx: x, ty: y, t0: t, dur: calm ? 620 : 300, lift: 22 }; else { m.go = null; m.x = x; m.y = y; m.s = S.still ? 1 : 0; m.z = 0; m.rise = !calm && !!prev; m.come = S.still ? null : t + (calm ? Math.hypot(x, y)*1.1 : 0); }      // taken back: it comes up out of the wood again
      }
      for (const m of all) if (m.cell === -2) { m.cell = -1; m.go = m.come = null; m.out = { t0: t }; }
    }
    cry.apply(g, t, land, g.flip);
    if (!prev || g.b !== prev.b) alarm = one && g.check >= 0 && g.win == null ? { from: hushT, till: hushT + 1040*4, beat: 0 } : null;
    const win = g.win; if (win != null && (!prev || prev.win !== win)) for (const m of all) m.hop = m.cell >= 0 && m.c === win ? t + (one ? Math.max(900, hushT - t + 320) : 200) + Math.hypot(m.x, m.y)*1.3 : 0;
    // the marks on the board: where the piece may go, what it may take, the last move
    const next = [], put = (id, s, kind, r, c, a) => { const [x, y] = at(s); next.push({ id, x, y, kind, r, c, want: a }); };
    if (L) { put('f' + L.f, L.f, 2, 17, 2, .75); if (g.b[L.t]) put('t' + L.t, L.t, 2, W[Math.abs(g.b[L.t])]/2 + 2.6, 2, .9); }
    for (const s of g.marks || []) put('d' + s, s, 0, g.hot === s ? 9.5 : 6.6, 0, .95); for (const s of g.hits || []) put('h' + s, s, 1, W[Math.abs(g.b[s])]/2 + (g.hot === s ? 5 : 4), 1, .95);
    if (g.sel >= 0) put('s' + g.sel, g.sel, 1, W[Math.abs(g.b[g.sel])]/2 + 3.4, 0, .9);
    for (const m of marks) m.want = 0; for (const n of next) { const o = marks.find(m => m.id === n.id); if (o) Object.assign(o, n); else marks.push({ ...n, a: 0, t0: one && !/^[dhs]/.test(n.id) ? hushT - 90 : 0 }); }
    for (const m of all) { m.wup = m.cell >= 0 && m.cell === g.sel ? 1 : 0; m.wwarn = m.cell >= 0 && m.cell === g.check ? 1 : 0; }
  }
  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/70), k2 = S.still ? 1 : 1 - Math.exp(-dt/260), go = (v, to, k = k1) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return v + d*k; };
    for (const m of all) {
      const drag = st?.drag && m.cell >= 0 && st.drag.s === m.cell ? st.drag : null;
      if (m.come != null) {                                  // set down in its place
        busy = true; const u = (t - m.come)/300; if (u >= 0) { const v = Math.min(1, u); m.s = m.rise ? 1 : Math.min(1, u*2.5); m.z = m.rise ? -(H[m.t] + 1)*Math.pow(1 - v, 2) : (1 - v*v)*46; if (v >= 1) { m.come = null; m.z = 0; m.s = 1; } }
      } else if (m.go) {
        const g = m.go, u = Math.min(1, (t - g.t0)/g.dur), e = 1 - Math.pow(1 - Math.pow(Math.min(1, u/.84), 1.6), 2.6), fall = Math.max(0, (u - .74)/.26); busy = true;
        m.x = g.fx + (g.tx - g.fx)*e; m.y = g.fy + (g.ty - g.fy)*e; m.z = (g.fz + (g.lift + 2 - g.fz*.5)*Math.sin(Math.PI/2*Math.min(1, u/.4)))*(1 - fall*fall);
        if (g.over) { const q = t - g.t0, r = Math.min(1, q/g.over), v = Math.max(0, Math.min(1, (q - g.dur + 95)/95)), k = ease(r); m.x = g.fx + (g.tx - g.fx)*k; m.y = g.fy + (g.ty - g.fy)*k; m.z = (g.fz*(1 - r) + g.lift*Math.sin(Math.PI/2*r) + 7*Math.max(0, Math.min(1, (q - g.over)/300)))*(1 - v*v); }
        if (u >= 1) { m.go = null; m.x = g.tx; m.y = g.ty; m.z = 0; m.up = 0; if (g.hit) { S.onland?.('put', 0); if (!S.still) puff(m.x, m.y, W[m.t]/2, g.ux, g.uy, (g.over ? 2 : g.cap ? 1.25 : .85)*(m.t === 7 || m.t === 6 ? 1.15 : m.t < 3 ? .8 : 1), t); if (g.over && !S.still) for (const q of all) { const d = Math.hypot(q.x - m.x, q.y - m.y); if (q !== m && q.cell >= 0 && d < 190) q.jolt = { t0: t + d*.45, a: 11*(1 - d/190) }; } } }
      } else if (m.out) {                                    // taken: it goes down into the wood as the other comes to stand there
        if (t >= m.out.t0 && !m.out.asked) { m.out.asked = true; if (S.ontake?.(m.x, m.y)) { m.out = null; m.s = m.z = 0; busy = true; continue; } }      // or it flies off to who took it (stage.js)
        const u = Math.max(0, (t - m.out.t0)/200); busy = true; m.s = 1; m.z = Math.min(m.z, 0); m.z = Math.min(m.z, -(H[m.t] + 1)*u*u*(3 - 2*u)); if (u >= 1 || S.still) { m.out = null; m.s = 0; m.z = 0; }
      } else if (m.cell >= 0) {
        const [x, y] = at(m.cell); m.s = go(m.s, 1); m.up = go(m.up, drag ? 2.2 : m.wup); m.x = go(m.x, drag ? drag.x : x, drag ? 1 - Math.exp(-dt/28) : k1); m.y = go(m.y, drag ? drag.y : y, drag ? 1 - Math.exp(-dt/28) : k1); const z = 13*m.up; m.z = !m.hop && m.z > z + .5 ? go(m.z, z) : z;
        if (m.hop) { const v = (t - m.hop)/440; busy = true; if (v >= 1 || S.still) m.hop = 0; else if (v > 0) m.z += Math.sin(Math.PI*v)*30; }
        if (m.jolt) { const v = (t - m.jolt.t0)/190; busy = true; if (v >= 1 || S.still) m.jolt = null; else if (v > 0) m.z += Math.sin(Math.PI*v)*m.jolt.a; }
      } else m.s = 0;
      m.rim = go(m.rim, m.wup || 0); m.warn = go(m.warn, t < hushT ? 0 : m.wwarn || 0, k2); if (m.wwarn && t < hushT) busy = true; const w = st?.mate && t < hushT - 130 ? null : st?.win; if (w !== st?.win) busy = true; m.glow = go(m.glow, st?.quit === m.c ? .4 : w == null || w === -1 ? 1 : w === m.c ? 1.5 : .3, k2);
    }
    for (const m of marks) { const late = t < m.t0; if (late) busy = true; m.a = go(m.a, late ? 0 : m.want); } marks = marks.filter(m => m.want || m.a > .01);
    if (alarm && t < alarm.till) { busy = true; if (t >= alarm.from && Math.floor((t - alarm.from)/1040) >= alarm.beat && alarm.beat < 3) { alarm.beat++; S.onland?.('beat', 0); } } else alarm = null;
    dust = dust.filter(q => t < q.t0 + q.dur); if (cry.step(t, S) || dust.length) busy = true;
    return busy;
  }
  function fill(data, clock) {
    data.fill(0); let top = 16; const a = alarm && clock > alarm.from ? (clock - alarm.from)/1040*2*Math.PI : 0, beat = a ? .62*Math.pow(Math.max(0, Math.sin(a)), 3) + .38*Math.pow(Math.max(0, Math.sin(a - 1.1)), 5) : 0;
    all.forEach((m, i) => { const p = m.wwarn ? beat : 0, s = m.s, h = H[m.t]*s; data.set([m.x, m.y, m.z, s], i*4); data.set([m.t, m.c, m.glow, m.warn*(1 + (m.wwarn && a ? Math.min(1, (alarm.till - clock)/400)*(.65*p - .5) : 0))], (N + i)*4); data.set([W[m.t]/2*s*(1 + .075*p), h, m.rim, 0], (2*N + i)*4); if (s > .01) top = Math.max(top, m.z + h + 1); });
    marks.slice(0, N - 1).forEach((m, i) => { data.set([m.x, m.y, m.a, m.kind], (3*N + i)*4); data.set([m.r, m.c, 0, 0], (4*N + i)*4); }); data[(3*N + Math.min(marks.length, N - 1))*4 + 3] = -1;
    let n = 0; for (const q of dust) { const u = (clock - q.t0)/q.dur; if (u <= 0 || u >= 1) continue; const e = 1 - Math.exp(-u*5); data.set([q.x + q.dx*e, q.y + q.dy*e, q.r*(1 + (q.to - 1)*e), q.a*Math.min(1, u*10)*Math.pow(1 - u, 1.5)], (5*N + n++)*4); }
    if (cry.fill(data, clock)) top = Math.max(top, 17); return top;
  }

  // for the renderer: where a piece stands, and what of the picture changes with it (its shadow ends 118.3 away, a mark's glow 51)
  const boxes = (d, put) => { for (let i = 0; i < N; i++) if (d[i*4 + 3] >= .01) put(i, d[i*4], d[i*4 + 1], d[(2*N + i)*4]*1.09, d[i*4 + 2], d[i*4 + 2] + d[(2*N + i)*4 + 1]); };
  function reach(a, b, add) {
    cry.reach(a, b, add);
    const differ = (i, r) => { for (let k = (r*N + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = 0; i < N; i++) {
      if (differ(i, 0) || differ(i, 1) || differ(i, 2)) for (const d of [a, b]) if (d[i*4 + 3] >= .01) add(d[i*4], d[i*4 + 1], 122, d[i*4 + 2] + d[(2*N + i)*4 + 1]);
      if (differ(i, 3) || differ(i, 4)) for (const d of [a, b]) if (d[(3*N + i)*4 + 2] >= .004) add(d[(3*N + i)*4], d[(3*N + i)*4 + 1], 53);
      if (differ(i, 5)) for (const d of [a, b]) if (d[(5*N + i)*4 + 3] > 0) add(d[(5*N + i)*4], d[(5*N + i)*4 + 1], d[(5*N + i)*4 + 2] + 1);
    }
  }
  // far below the board: wooded hills before sunrise with mist lying in the valleys. While a 궁 is in check the mist closes in
  let near = 0, when = 0;
  const sky = { mood() { const now = performance.now(), dt = Math.min(100, now - when); when = now; near += ((st && st.check >= 0 && st.win == null ? 1 : 0) - near)*(1 - Math.exp(-dt/900)); return [near, 0]; }, frag: `
float hills(vec2 q){ return noise(q)*.60 + noise(q*2.1 + 7.)*.28 + noise(q*4.6 + 3.)*.12; }
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-260. - ro.z)/min(rd.z, -.08))).xy, q = p*.0030 + 4.; float h = hills(q), side = clamp((hills(q + vec2(.10, .08)) - h)*2.6 + .5, 0., 1.), mist = noise(p*.0024 + vec2(uT*.030, -uT*.012))*.6 + noise(p*.0058 - vec2(uT*.024, 0.) + 5.)*.4;
  float a = smoothstep(.30, .74, mist + .52 - h + .16*uPool.x); vec3 night = mix(mix(vec3(.014, .023, .023), vec3(.024, .036, .033), side), mix(vec3(.034, .046, .052), vec3(.062, .054, .050), smoothstep(300., -500., p.y)), a), day = mix(mix(vec3(.50, .58, .55), vec3(.64, .70, .65), side), vec3(.86, .87, .85), a);
  return mix(day, night, uDark)*(1. - .16*uPool.x)*(1. - .25*uHush);
}` };
  window.JanggiScene = { sky, glsl: { both, view, grid: false }, n: N, rows: 6 + cry.rows, cries: true, loose: { n: 32, r: 24, most: 5, turn: .20, carry: true, set(d, i, x, y, a) { d[i*4] += x; d[i*4 + 1] += y; d[(2*N + i)*4 + 3] = a; } }, apply, step, fill, boxes, reach, atlas, pace: 1250, lobby: { roll: -.42, zoom: .9 }, at, PX, PY, W };
})();
