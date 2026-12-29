// What stands on the 쇼기 board (see stage-scene.js): a golden kaya board with lacquered lines and five-sided boxwood pieces, thick at the foot and
// thin at the point, their characters cut in and filled with lacquer. A piece that is promoted turns over on its way; one that is dropped comes
// down from the side of the table it was kept on.
//   state: {b: [81] codes as in shogi.html (type 1..8, + 8 promoted, + 16 the second side), last: {f: cell | -1, t, k: type dropped, up} | null, sel, dots: [cells], hits: [cells], hot,
//           drag: {s: cell | -1, k: type out of the hand, x, y}, check: cell of the king in check | -1, ways, king, cry, to: the check (cry-light.js), turn, win, flip}
(() => {
  'use strict';
  const PX = 54, PY = 56, N = 40, CELL = 256, INK = 214, L = [0, 22.4, 23.8, 24.4, 25.6, 25.6, 26.6, 26.6, 27.2], H = [0, 9, 9.6, 10, 10.6, 10.6, 11.4, 11.4, 12];      // half the length of a piece, and its height at the foot
  const at = s => [(s % 9 - 4)*PX, (Math.floor(s/9) - 4)*PY], CR = 6, art = { set: 0 }, cry = CryLight(CR, N, { grid: [8, 6], first: 4, set: ['ote', 'meong', 'tsumi', 'jang', 'meong', 'mate'], base: () => art.set*3 });
  const both = `
const float PX = ${PX}., PY = ${PY}.;
// D(i, 0) = a piece: x y z size | D(i, 1) = type (+ 32 x what is on its other side), side, glow, warning | D(i, 2) = half length, height, rim light, turned over by | rows 3 to 5: the 81 cells: dot, capture, tint, tint of the chosen | from ${CR} on: cry-light.js | D(39, ${CR}).x: which lettering
float slabSd(vec2 p){ return box2(p, vec2(262.), 7.); }
float pent(vec2 p, float r){ p.x = abs(p.x); return max(max(dot(p, vec2(.9957, -.0929)) - .7634*r, dot(p, vec2(.5704, -.8214)) - .8214*r), p.y - r); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB;
  for (int i = 0; i < ${N}; i++) {
    vec4 a = D(i, 0); if (a.w < .01) continue; vec2 l = p - a.xy; if (dot(l, l) > 14000.) continue;
    vec4 b = D(i, 1), c = D(i, 2); float cs = b.y > .5 ? -1. : 1.; a.w *= clamp(1. + a.z/c.y, 0., 1.); float z = max(a.z, 0.) - base, w = 1.3 + z*.11, d = pent(l*cs, c.x), e = max(d, 0.); vec2 u = dn*z, v = dn*(z + c.y*.8);
    float m = clamp(dot(l - u, v - u)/max(dot(v - u, v - u), 1.), 0., 1.);
    s.z *= mix(1., mix(.16, 1., smoothstep(-w, w, pent((l - mix(u, v, m))*cs, c.x))), a.w);
    s.w *= 1. - .5*exp(-e/5.)*exp(-z/12.)*a.w;
    s.y += b.w*exp(-e/16.)*.40; if (b.z > 1.) s[b.y > .5 ? 1 : 0] += (b.z - 1.)*exp(-e/14.)*.35;
  }
  return s;
}
`;
  const view = `
uniform sampler2D uAtlas;
${cry.glsl}
const float K = .07, CH = 1.7, DEEP = 1.3, SL = .10;
const vec3 SIDE[5] = vec3[5](vec3(.9957, -.0929, .7634), vec3(-.9957, -.0929, .7634), vec3(.5704, -.8214, .8214), vec3(-.5704, -.8214, .8214), vec3(0, 1, 1));
// 21 the board; 20 a piece: h.a = the point in its own frame and its number, h.n: the way out of it there, in its own frame too
void table(vec3 ro, vec3 rd, float t0, inout Hit h){ h.t = t0; h.m = 21; h.n = vec3(0, 0, 1); }
vec3 own(vec3 v, float cs, float a){ v.xy *= cs; if (a > .001) { float c = cos(a), s = sin(a); v.xz = vec2(c*v.x - s*v.z, s*v.x + c*v.z); } return v; }
vec3 tw(vec3 v, int i, float k){ float a = D(i, ${CR + cry.rows}).x*k, c = cos(a), s = sin(a); return vec3(c*v.x + s*v.y, c*v.y - s*v.x, v.z); }      // askew: into the piece's own way, and out of it
vec3 out3(vec3 v, float cs, float a){ if (a > .001) { float c = cos(a), s = sin(a); v.xz = vec2(c*v.x + s*v.z, c*v.z - s*v.x); } v.xy *= cs; return v; }
bool cut(vec3 o, vec3 d, vec3 n, float k, inout float t, inout float far, inout vec3 N){ float den = dot(d, n), num = k - dot(o, n); if (den < -1e-6) { float x = num/den; if (x > t) { t = x; N = n; } } else if (den > 1e-6) far = min(far, num/den); else if (num < 0.) return false; return t <= far; }
bool piece(vec3 o, vec3 d, float r, float H, out float t, out vec3 n){
  t = -1e6; float far = 1e6, top = H - SL*r; n = vec3(0, 0, 1);
  if (!cut(o, d, vec3(0, -SL, 1), top, t, far, n) || !cut(o, d, vec3(0, 0, -1), 0., t, far, n)) return false;
  for (int i = 0; i < 5; i++) { vec3 s = SIDE[i]; if (!cut(o, d, vec3(s.xy, K), s.z*r, t, far, n) || !cut(o, d, vec3(s.x, s.y - SL, 1), s.z*r + top - CH - K*top, t, far, n)) return false; }
  n = normalize(n); return t > 0.;
}
void one(int i, vec2 A, vec2 s, float ss, vec3 ro, vec3 rd, inout Hit h){
  vec4 a = D(i, 0); if (a.w < .01) return; vec4 c = D(i, 2); vec2 q = a.xy - A; q -= s*clamp(dot(q, s)/ss, 0., 1.); if (dot(q, q) > c.x*c.x*1.75) return;
  float cs = D(i, 1).y > .5 ? -1. : 1., t; vec3 n, up = vec3(0, 0, c.y*.5), o = own(tw(ro - a.xyz - up, i, 1.), cs, c.w) + up, d = own(tw(rd, i, 1.), cs, c.w); if (piece(o, d, c.x, c.y, t, n) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4(o + d*t, float(i)); h.b = D(i, 1); }
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  vec2 A = (ro + rd*((uTop - ro.z)/rd.z)).xy, B = (ro + rd*(-ro.z/rd.z)).xy, s = B - A; float ss = max(dot(s, s), 1e-4);
  uint m = near(); while (m != 0u) one(low(m), A, s, ss, ro, rd, h); for (int i = 32; i < ${N}; i++) one(i, A, s, ss, ro, rd, h);
}
// kaya: straight fine grain running away from the players; boxwood: closer and quieter
float kaya(vec2 p){ float w = noise(vec2(p.x*.02, p.y*.004))*5.; return mix(.88, 1.07, noise(vec2(p.x*.17 + w, p.y*.0035)))*(.955 + .09*noise(vec2(p.x*1.15 + w*3., p.y*.02)))*(.97 + .06*noise(p*vec2(2.6, .16))); }
float tsuge(vec2 p){ return mix(.90, 1.06, noise(vec2(p.x*.16 + noise(p*.05)*2., p.y*.02)))*(.96 + .08*noise(vec2(p.x*1.1, p.y*.09))); }
float ink(vec2 uv, vec2 cell, float lod){ uv = clamp(uv, .01, .99); return textureLod(uAtlas, (cell + uv)/vec2(8., 6.), lod).r; }
vec3 markC(){ return mix(vec3(.05, .07, .50), vec3(.09, .12, .78), uDark); }
vec4 cellAt(vec2 g){ int c = int(g.y)*9 + int(g.x); return D(c % ${N}, 3 + c/${N}); }
vec3 board(vec3 P, vec3 N, float px){
  vec2 p = P.xy; float s = slabSd(p); vec4 Lm = lm(p);
  if (s > -4.) { vec2 e = vec2(.6, 0); N = normalize(vec3(vec2(slabSd(p + e.xy) - slabSd(p - e.xy), slabSd(p + e.yx) - slabSd(p - e.yx))*smoothstep(-4., 0., s)*.8, 1.)); }
  vec2 E = vec2(PX, PY)*4.5, g = p/vec2(PX, PY) + 4.5, f = abs(g - floor(g + .5))*vec2(PX, PY), a = abs(p) - E; float w = max(px*.55, .35), l = 1e3;
  if (a.y < .8) l = min(l, f.x + max(a.x, 0.)*9.); if (a.x < .8) l = min(l, f.y + max(a.y, 0.)*9.); l = min(l - .55, abs(max(a.x, a.y)) - 1.1); l = min(l, length(abs(p) - vec2(PX, PY)*1.5) - 3.1);      // the lacquered lines and the four points
  float line = smoothstep(w, -w, l); vec3 wood = cTile*mix(1., kaya(p), .6)*mix(vec3(1.02, 1.0, .97), vec3(.94, 1.06, 1.55), uDark), col = mix(wood, vec3(.012, .009, .007), line*.90); vec4 c = vec4(0.); vec2 id = floor(g), o = (g - id - .5)*vec2(PX, PY);
  if (max(a.x, a.y) < 0.) { c = cellAt(id); float in1 = smoothstep(w, -w, box2(o, vec2(PX, PY)*.5 - 2.2, 3.)); col = mix(col, col*vec3(1.22, .78, .42) + vec3(.045, .012, 0.), c.z*in1*.85); col = mix(col, mix(wood, markC(), .55), c.w*in1*.62); }
  col *= amb()*Lm.w + cLamp*max(dot(N, uKey), 0.)*Lm.z*mix(Lm.w, 1., .3)*1.15; col += cTile*shine(p)*mix(.8, 2.0, uDark);
  { vec3 R = reflect(normalize(vec3(p*.0007, -1.)), N); col += cLamp*pow(max(dot(R, uKey), 0.), 9.)*.035*(1. - line*.2); }      // a rubbed surface
  if (max(a.x, a.y) < 0.) {
    float d = length(o) - 6.4*(1. + .45*step(1.001, c.x)); col = mix(col, markC()*1.1, smoothstep(w, -w, d)*min(c.x, 1.)); col += markC()*exp(-max(d, 0.)/4.5)*min(c.x, 1.)*mix(.04, .14, uDark);
    float e = box2(o, vec2(PX, PY)*.5 - 1.6, 4.), k = min(c.y, 1.)*(1. + .5*step(1.001, c.y)); col = mix(col, vec3(.86, .07, .02), smoothstep(w, -w, abs(e + 1.9) - 1.7)*min(k, 1.)); col += vec3(.86, .09, .02)*exp(-abs(e + 1.9)/5.)*k*.22*step(e, 0.);
  }
  col = embers(col, p, px); if (kingGlow() > .003) {      // the king's own square is a rim of embers
    float e = abs(box2(p - kingAt(), vec2(PX, PY)*.5, 1.)), nn = noise(p*.19)*.6 + noise(p*.7)*.4, k = kingGlow(); col = mix(col, kingC()*(.8 + 1.3*nn), smoothstep(w, -w, e - 1. - 1.1*nn)*min(1., k*1.4)); col += kingC()*k*exp(-e/8.)*.36*mix(.75, 1., uDark);
  }
  return call(col, p, px);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; float px = h.t/uF, sunk = 0.; int i = int(h.a.w + .5); if (h.m == 20) sunk = smoothstep(.35, 1., -D(i, 0).z/D(i, 2).y);
  vec3 ground = vec3(0.); if (h.m != 20 || sunk > 0.) { float t0 = -ro.z/rd.z; ground = slabSd((ro + rd*t0).xy) < 0. ? board(ro + rd*t0, vec3(0, 0, 1), t0/uF) : cGroove*.3; } if (h.m != 20) return ground;
  vec3 q = h.a.xyz, n0 = h.n; vec4 c = D(i, 2); float r = c.x, cs = h.b.y > .5 ? -1. : 1., id = h.a.w*17.3, k = 0., dark = 0., edge = 0., both2 = floor(h.b.x/32. + .001), type = h.b.x - both2*32.; bool top = n0.z > .985, back = n0.z < -.985; vec3 d0 = own(tw(rd, i, 1.), cs, c.w), key = own(tw(uKey, i, 1.), cs, c.w);
  if (back) type = both2; bool face = (top || back) && type < 31.;
  if (face) {                                                // the character, cut into the wood and filled
    float mir = back ? -1. : 1., span = r*1.08*${(CELL/INK).toFixed(4)}, lod = max(0., log2(${CELL}.*px/span)); vec2 uv = vec2(q.x*mir, q.y - r*.10)/span + .5, cell = vec2(mod(type, 8.), floor(type/8.) + D(39, ${CR}).x*2.); float e = max(max(px*.7, .35), .5)/span;
    float deep = DEEP*r/24.; vec2 see = vec2(d0.x*mir, d0.y)/min(d0.z*mir, -.15); uv += see*-deep*ink(uv, cell, lod + 1.)/span;
    k = ink(uv, cell, lod); vec2 g = vec2(ink(uv + vec2(e, 0), cell, lod) - ink(uv - vec2(e, 0), cell, lod), ink(uv + vec2(0, e), cell, lod) - ink(uv - vec2(0, e), cell, lod));
    vec2 to = vec2(key.x*mir, key.y)/max(abs(key.z), .3)*deep*2.4/span; for (int j = 1; j <= 4; j++) dark += (1. - ink(uv + to*float(j)*.25, cell, lod))*.25; dark *= k;
    edge = clamp(ink(uv + to*.55, cell, lod) - k, 0., 1.); n0 = normalize(n0 + vec3(g.x*mir, g.y, 0.)*1.3);
  }
  vec3 N = tw(out3(n0, cs, c.w), i, -1.); float n = tsuge(q.xy + id), dif = max(dot(N, uKey), 0.), foot = smoothstep(-1., 6., P.z);
  vec3 wood = mix(vec3(.88, .56, .22), vec3(1., .78, .42), n*.85 + .1)*(h.b.y > .5 ? vec3(.90, .80, .68) : vec3(1.02, 1.02, 1.))*mix(1., .86, uDark), paint = type > 8.5 ? vec3(.60, .022, .010) : vec3(.016, .012, .010);
  if (!top && !back) wood *= n0.z > .5 ? 1.03 : mix(.52, .80, foot);
  vec3 col = mix(wood, paint, k)*(amb()*mix(.55, 1., foot) + cLamp*dif*1.35); col *= 1. - .62*dark; col += wood*edge*(amb()*.35 + cLamp*.75);
  if (top) col *= mix(.93, 1., smoothstep(0., 3., -pent(q.xy, r - CH - 1.2)));
  float sp = max(dot(reflect(rd, N), uKey), 0.); col += cLamp*pow(sp, 24.)*mix(.10, .13, uDark) + cLamp*pow(sp, 60.)*k*.55;      // lacquer shines where the wood does not
  float rim = top || back ? 0. : n0.z > .5 ? 1. : .35; col = mix(col, markC()*1.3, c.z*rim*.9); col = mix(col, vec3(.85, .05, .03), h.b.w*rim*.85);
  return mix(call(col*mix(1., 1.14, uDark)*mix(.38, 1., clamp(h.b.z, 0., 1.))*(1. + .18*max(h.b.z - 1., 0.))*(1. - .45*sunk), P.xy, px), ground, sunk*sunk);
}
vec3 air(vec3 ro, vec3 rd, float T){ if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.; return vec3(0.); }
`;
  function atlas() {
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = CELL*8; c.height = CELL*6; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = g.strokeStyle = '#fff'; g.lineJoin = 'round';
    ['hanja', 'hangul'].forEach((set, k) => { for (const [t, d] of Object.entries(window.SHOGI_GLYPHS?.[set] || {})) { g.setTransform(INK/100, 0, 0, INK/100, (t % 8 + .5)*CELL, (k*2 + Math.floor(t/8) + .5)*CELL); const p = new Path2D(d); g.fill(p); g.lineWidth = k ? 2.4 : 1.8; g.stroke(p); } });
    cry.paint(g, CELL); return c;
  }

  // forty pieces, each always the same one
  const all = []; for (const [t, n] of [[8, 2], [7, 2], [6, 2], [5, 4], [4, 4], [3, 4], [2, 4], [1, 18]]) for (let i = 0; i < n; i++) all.push({ base: t, t, c: 0, cell: -1, x: 0, y: 0, z: 0, s: 0, up: 0, rim: 0, warn: 0, glow: 1, turn: 0, next: 31, go: null, come: null, out: null });
  const kindOf = v => { const t = v & 15; return t === 8 ? 8 : t & 7; }, faceOf = v => v === 24 ? 0 : v & 15, cells = Array.from({ length: 81 }, () => [0, 0, 0, 0]), want = cells.map(() => [0, 0, 0, 0]);      // the king of the second side is a 玉
  let st = null, hushT = 0, guest = null;
  const ease = u => u < .5 ? 4*u*u*u : 1 - Math.pow(-2*u + 2, 3)/2, set = (m, v) => { m.t = faceOf(v); m.c = v >> 4; m.v = v; }, spare = (k, c, x, y) => all.filter(m => m.base === k && m.cell === -1 && m !== guest).sort((a, b) => (a.out ? 1 : 0) - (b.out ? 1 : 0) || (a.c === c ? 0 : 1) - (b.c === c ? 0 : 1) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];

  function apply(g, calm, t) {
    const prev = st, S = StageScene, Lm = g.last; st = g; const by = new Map(all.filter(m => m.cell >= 0).map(m => [m.cell, m])), fast = !!g.fast && !S.still; let land = null;
    if (fast) { hushT = 0; for (const m of all) { if (m.out && m.out.t0 > t) m.out.t0 = t; if (m.go) { set(m, m.v); m.turn = 0; } m.go = m.come = null; } }
    let one = !!(prev && Lm && !calm && !fast && !S.still && g.b !== prev.b && !g.b[Lm.f]); if (one) { const v = Lm.f < 0 ? Lm.k + g.b[Lm.t] - (g.b[Lm.t] & 15) : prev.b[Lm.f] + (Lm.up ? 8 : 0); if (Lm.f >= 0 && !by.has(Lm.f)) one = false; for (let s = 0; s < 81 && one; s++) one = g.b[s] === (s === Lm.f ? 0 : s === Lm.t ? v : prev.b[s]); }
    if (one) {
      const [tx, ty] = at(Lm.t), v = g.b[Lm.t], cap = by.get(Lm.t) || null, drop = Lm.f < 0, held = !!prev.drag; let m = drop ? guest || spare(Lm.k, v >> 4, tx, ty) : by.get(Lm.f);
      if (m) {
        if (drop) { if (m !== guest) { m.x = tx*.6; m.y = (v >> 4 ? -1 : 1)*318; m.z = 26; } set(m, v); m.s = 1; m.up = 0; m.turn = 0; m.next = 31; }
        const d = Math.hypot(tx - m.x, ty - m.y); m.cell = Lm.t; m.come = m.out = null; m.v = v; if (Lm.up) m.next = faceOf(v);
        m.go = { fx: m.x, fy: m.y, fz: m.z, tx, ty, t0: t, dur: held && d < 40 ? (Lm.up ? 300 : 130) : (drop ? 300 : 240) + Math.min(230, d*.62) + (Lm.up ? 110 : 0), lift: Lm.up ? 46 : held ? 0 : drop ? 52 : cap ? 38 : 28, up: Lm.up };
        land = t + m.go.dur; if (cap) { cap.cell = -1; cap.go = cap.come = null; cap.out = { t0: Math.max(t, land - (held && !Lm.up ? 130 : 190)) }; } hushT = land + 130; if (guest === m) guest = null;
      } else one = false;
    }
    if (!one && (!prev || g.b !== prev.b)) {
      const need = new Map(); for (let s = 0; s < 81; s++) if (g.b[s]) need.set(s, g.b[s]);
      for (const m of all) if (m.cell >= 0) { if (need.get(m.cell) === m.v) need.delete(m.cell); else m.cell = -2; }
      for (const [s, v] of need) {
        const [x, y] = at(s), k = kindOf(v), m = all.filter(m => m.base === k && m.cell < 0 && m !== guest).sort((a, b) => a.cell - b.cell || (a.c === v >> 4 ? 0 : 1) - (b.c === v >> 4 ? 0 : 1) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]; if (!m) continue;
        const stood = m.cell === -2 && m.c === v >> 4; m.cell = s; m.out = null; m.turn = 0; m.next = 31; set(m, v); if (fast) { if (!stood) { m.x = x; m.y = y; m.z = 0; m.s = 0; } } else if (stood && !S.still) m.go = { fx: m.x, fy: m.y, fz: m.z, tx: x, ty: y, t0: t, dur: calm ? 620 : 300, lift: 22, soft: true }; else { m.go = null; m.x = x; m.y = y; m.s = S.still ? 1 : 0; m.z = 0; m.rise = !calm && !!prev; m.come = S.still ? null : t + (calm ? Math.hypot(x, y)*1.1 : 0); }
      }
      for (const m of all) if (m.cell === -2) { m.cell = -1; m.go = m.come = null; m.out = { t0: t }; }
    }
    // a piece out of the hand, under the finger
    const dk = g.drag?.k || 0; if (guest && guest.base !== dk) { guest.out = { t0: t }; guest = null; } if (dk && !guest && (guest = spare(dk, g.turn, g.drag.x, g.drag.y))) { set(guest, dk + 16*(g.seat || 0)); Object.assign(guest, { x: g.drag.x, y: g.drag.y, z: 20, s: .4, go: null, come: null, out: null, turn: 0, next: 31 }); }
    cry.apply(g, t, land, g.flip);
    const win = g.win; if (win != null && (!prev || prev.win !== win)) for (const m of all) m.hop = m.cell >= 0 && m.c === win ? t + (one ? 900 : 200) + Math.hypot(m.x, m.y)*1.3 : 0;
    for (const w of want) w.fill(0); if (Lm) { if (Lm.f >= 0) want[Lm.f][2] = .55; want[Lm.t][2] = 1; } for (const s of g.dots || []) want[s][0] = s === g.hot ? 1.01 : .92; for (const s of g.hits || []) want[s][1] = s === g.hot ? 1.01 : .92; if (g.sel >= 0) want[g.sel][3] = 1;
    for (const m of all) { m.wup = m.cell >= 0 && m.cell === g.sel ? 1 : 0; m.wwarn = m.cell >= 0 && m.cell === g.check ? 1 : 0; }
  }
  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/70), k2 = S.still ? 1 : 1 - Math.exp(-dt/260), kd = 1 - Math.exp(-dt/28), go = (v, to, k = k1) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return v + d*k; };
    for (const m of all) {
      const drag = m === guest ? st.drag : st?.drag && m.cell >= 0 && st.drag.s === m.cell ? st.drag : null;
      if (m === guest) { m.s = go(m.s, 1); m.up = go(m.up, 2.2); m.x = go(m.x, drag.x, kd); m.y = go(m.y, drag.y, kd); m.z = 13*m.up; }
      else if (m.come != null) { busy = true; const u = (t - m.come)/300; if (u >= 0) { const v = Math.min(1, u); m.s = m.rise ? 1 : Math.min(1, u*2.5); m.z = m.rise ? -(H[m.base] + 1)*Math.pow(1 - v, 2) : (1 - v*v)*46; if (v >= 1) { m.come = null; m.z = 0; m.s = 1; } } }
      else if (m.go) {
        const g = m.go, u = Math.min(1, (t - g.t0)/g.dur), e = 1 - Math.pow(1 - Math.pow(Math.min(1, u/.84), 1.6), 2.6), fall = Math.max(0, (u - .74)/.26); busy = true;
        m.x = g.fx + (g.tx - g.fx)*e; m.y = g.fy + (g.ty - g.fy)*e; m.z = (g.fz + (g.lift + 2 - g.fz*.5)*Math.sin(Math.PI/2*Math.min(1, u/.4)))*(1 - fall*fall); if (g.up) m.turn = Math.PI*ease(Math.max(0, Math.min(1, (u - .16)/.62)));
        if (u >= 1) { m.go = null; m.x = g.tx; m.y = g.ty; m.z = 0; m.up = 0; if (m.turn) { set(m, m.v); m.turn = 0; m.next = 31; } if (!g.soft) { S.onland?.('koma', 0); if (g.up) S.onland?.('promote', 0); } }
      } else if (m.out) {
        if (t >= m.out.t0 && !m.out.asked) { m.out.asked = true; if (m.s > .5 && S.ontake?.(m.x, m.y)) { m.out = null; m.s = m.z = 0; busy = true; continue; } }
        const u = Math.max(0, (t - m.out.t0)/200); busy = true; m.s = Math.min(m.s, 1); m.z = Math.min(m.z, 0, -(H[m.base] + 1)*u*u*(3 - 2*u)); if (u >= 1 || S.still) { m.out = null; m.s = 0; m.z = 0; }
      } else if (m.cell >= 0) {
        const [x, y] = at(m.cell); m.s = go(m.s, 1); m.up = go(m.up, drag ? 2.2 : m.wup); m.x = go(m.x, drag ? drag.x : x, drag ? kd : k1); m.y = go(m.y, drag ? drag.y : y, drag ? kd : k1); const z = 13*m.up; m.z = !m.hop && m.z > z + .5 ? go(m.z, z) : z;
        if (m.hop) { const v = (t - m.hop)/440; busy = true; if (v >= 1 || S.still) m.hop = 0; else if (v > 0) m.z += Math.sin(Math.PI*v)*26; }
      } else m.s = 0;
      m.rim = go(m.rim, m === guest ? 1 : m.wup || 0); m.warn = go(m.warn, t < hushT ? 0 : m.wwarn || 0, k2); if (m.wwarn && t < hushT) busy = true; const w = st?.win; m.glow = go(m.glow, st?.quit === m.c ? .4 : w == null || w === -1 ? 1 : w === m.c ? 1.5 : .3, k2);
    }
    want.forEach((w, s) => { const c = cells[s]; for (let i = 0; i < 4; i++) if (c[i] !== w[i]) { if (i === 2 && w[i] > c[i] && t < hushT - 90 && s === st.last?.t) { busy = true; continue; } c[i] = go(c[i], w[i]); } });
    if (cry.step(t, S)) busy = true; return busy;
  }
  function fill(data, clock) {
    data.fill(0); let top = 14;
    all.forEach((m, i) => { const s = m.s, h = H[m.base]*s; data.set([m.x, m.y, m.z, s], i*4); data.set([m.t + 32*m.next, m.c, m.glow, m.warn], (N + i)*4); data.set([L[m.base]*s, h, m.rim, m.turn], (2*N + i)*4); if (s > .01) top = Math.max(top, m.z + (m.turn ? L[m.base] + 8 : h) + 1); });
    cells.forEach((c, s) => data.set(c, ((3 + Math.floor(s/N))*N + s % N)*4)); data[(CR*N + 39)*4] = art.set; if (cry.fill(data, clock)) top = Math.max(top, 15); return top;
  }
  const boxes = (d, put) => { for (let i = 0; i < 32; i++) if (d[i*4 + 3] >= .01) { const r = d[(2*N + i)*4], a = d[(2*N + i)*4 + 3], z = d[i*4 + 2]; put(i, d[i*4], d[i*4 + 1], r*1.02, z - (a ? r : 0), z + (a ? r + 8 : d[(2*N + i)*4 + 1])); } };
  function reach(a, b, add) {
    const differ = k => { for (let e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; }; cry.reach(a, b, add); if (differ((CR*N + 39)*4)) add(0, 0, 262, 20);
    for (let i = 0; i < N; i++) if (differ(i*4) || differ((N + i)*4) || differ((2*N + i)*4)) for (const d of [a, b]) if (d[i*4 + 3] >= .01) add(d[i*4], d[i*4 + 1], 122, d[i*4 + 2] + d[(2*N + i)*4 + 1] + (d[(2*N + i)*4 + 3] ? 30 : 0));
    for (let s = 0; s < 81; s++) if (differ(((3 + Math.floor(s/N))*N + s % N)*4)) add(...at(s), 34);
  }
  // a still yard under snow at dusk, a lantern somewhere at its edge. While a king is in check the snow comes down thicker
  let near = 0, when = 0, fall = 0;
  const sky = { mood() { const now = performance.now(), dt = Math.min(100, now - when); when = now; near += ((st && st.check >= 0 && st.win == null ? 1 : 0) - near)*(1 - Math.exp(-dt/900)); fall = (fall + dt/1000*(1 + 1.4*near)) % 4000; return [near, fall]; }, frag: `
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.08); vec2 p = (ro + rd*((-160. - ro.z)/dz)).xy; float d = noise(p*.0032 + 6.)*.7 + noise(p*.0085)*.3, lamp = exp(-dot(p - vec2(330., -430.), p - vec2(330., -430.))/190000.);
  vec3 night = mix(vec3(.024, .027, .042), vec3(.046, .050, .070), d) + vec3(.075, .040, .014)*lamp, day = mix(vec3(.80, .82, .86), vec3(.91, .92, .95), d) + vec3(.05, .02, -.02)*lamp, col = mix(day, night*(1. - .18*uPool.x), uDark);
  for (int i = 0; i < 3; i++) {                              // flakes, large and soft, straight down
    float f = float(i), cell = 118. - 18.*f; vec2 q = (ro + rd*((-60. - 60.*f - ro.z)/dz)).xy; q += vec2(12.*sin(uT*.35 + q.y*.008 + f*2.), -uPool.y*(24. - 5.*f)); vec2 c = floor(q/cell), u = q/cell - c; float h1 = hash(c + f*19.); if (h1 > .30 + .34*uPool.x) continue;
    float r = length(u - .3 - .4*vec2(hash(c + 3.), hash(c + 8.)))*cell/(4.6 - .7*f); col += exp(-r*r)*mix(vec3(.10), vec3(.085, .088, .105), uDark)*(1. - .22*f);
  }
  return col*(1. - .25*uHush);
}` };
  window.ShogiScene = Object.assign(art, { sky, glsl: { both, view, grid: false }, n: N, rows: CR + cry.rows + 1, cries: true, loose: { n: N, r: 24, most: 4.5, turn: .20, carry: true, set(d, i, x, y, a) { d[i*4] += x; d[i*4 + 1] += y; d[((CR + cry.rows)*N + i)*4] = a; } }, apply, step, fill, boxes, reach, atlas, pace: 1250, lobby: { roll: -.42, zoom: .92 }, at, PX, PY, L });
})();
