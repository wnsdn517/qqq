// What stands on the abalone board (see stage-scene.js): twenty-eight marbles in the hollows of a six-sided table, blue glass
// against pale stone. A push is drawn back, let go, and runs through the row; a marble with nothing behind it hangs on the rim
// for a moment, tips and drops into the sea the board stands in, and comes up beside it as a float. The hollows are lined with mother-of-pearl.
// The board is seen at a slant that never changes during play.
//   state: {b: [61] -1 empty | 0 | 1, last: {L: cells moved, run: cells pushed, d, off: bool, c}, sel: [cells], push: {L, run, d} (about to be moved),
//           marks: [{x, y, hot}], hits: [cells], turn: 0 | 1, win, flip}
//   cells as the page numbers them: rows r = -4..4, q from left to right; the first player's side is at the bottom
(() => {
  'use strict';
  const PITCH = 55, ROW = PITCH*Math.sqrt(3)/2, R = 23, REST = 16, FLOOR = -24, SEA = -34;
  const CELLS = []; for (let r = -4; r <= 4; r++) for (let q = Math.max(-4, -4 - r); q <= Math.min(4, 4 - r); q++) CELLS.push([q, r]);
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]], IDX = new Map(CELLS.map(([q, r], i) => [q + ',' + r, i]));
  const NB = CELLS.map(([q, r]) => DIRS.map(([a, b]) => IDX.get((q + a) + ',' + (r + b)) ?? -1));
  const spot = (q, r) => [-PITCH*(q + r/2), -ROW*r], at = i => spot(...CELLS[i]), way = d => { const [x, y] = spot(...DIRS[d]); return [x/PITCH, y/PITCH]; };
  const both = `
const float PITCH = 55., R = ${R}., CUP = 20., DEEP = 7., BOWL = 32.07;
// D(k, 0) = a cell, k = (r + 4)*9 + q + 4: strength, rim, colour | D(i, 1) = a marble: x y z size | D(i, 2) = its colour, glow | D(i, 3) = how it has turned | D(i, 4) = where a push may go: x y strength
float hexSd(vec2 p, float r){ const vec3 k = vec3(-.8660254, .5, .57735027); p = abs(p); p -= 2.*min(dot(k.xy, p), 0.)*k.xy; p -= vec2(clamp(p.x, -k.z*r, k.z*r), r); return length(p)*sign(p.y); }
float slabSd(vec2 p){ return hexSd(p, 202.) - 24.; }
// the cell a point lies in (its own coordinates), and the way from its middle
ivec2 cellOf(vec2 p, out vec2 l){
  float r = -p.y/(PITCH*.8660254), q = -p.x/PITCH - r*.5; vec3 c = vec3(q, -q - r, r), f = floor(c + .5), d = abs(f - c);
  if (d.x > d.y && d.x > d.z) f.x = -f.y - f.z; else if (d.y > d.z) f.y = -f.x - f.z; else f.z = -f.x - f.y;
  l = p - vec2(-PITCH*(f.x + f.z*.5), -PITCH*.8660254*f.z); return ivec2(int(f.x), int(f.z));
}
bool real(ivec2 c){ return max(max(abs(c.x), abs(c.y)), abs(c.x + c.y)) <= 4; }
float tileSd(vec2 l, out vec2 g){ vec2 a = abs(l); g = a.x > dot(a, vec2(.5, .8660254)) ? vec2(sign(l.x), 0.) : vec2(.5*sign(l.x), .8660254*sign(l.y)); return hexSd(l.yx, 19.) - 6.; }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB;
  for (int i = 0; i < 28; i++) {
    vec4 m = D(i, 1); if (m.w < .01) continue; vec4 c = D(i, 2); float z = m.z - base, r = R*m.w; vec2 sh = p - m.xy - dn*z; float d = length(p - m.xy), w = 1.5 + z*.07; if (d > 170.) continue;
    float k = smoothstep(-w, w, length(sh) - r*.94); s.z *= mix(c.x < .5 ? .30 : .12, 1., k);
    s.w *= 1. - .62*m.w*pow(r*r/(d*d + z*z), 1.6);
    float li = c.y*m.w; if (c.x < .5) s.x += li*(exp(-max(d - r, 0.)/26.)*.20 + (1. - k)*exp(-dot(sh, sh)/110.)*.55); else s.y += li*exp(-max(d - r, 0.)/18.)*.03;
  }
  for (int i = 0; i < 6; i++) { vec4 h = D(i, 4); if (h.z > .01) { vec2 q = p - h.xy; s[h.w > .5 ? 1 : 0] += h.z*exp(-dot(q, q)/150.)*.25; } }
  return s;
}
`;
  const view = `
// 31 a tile, 32 the frame, 33 the wall of a groove, 34 a hollow, 35 the bottom of a groove
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; vec2 l, g; ivec2 c = cellOf(A.xy, l); h.n = vec3(0, 0, 1); h.t = t0;
  if (!real(c)) { h.m = 32; return; }
  float s = tileSd(l, g);
  if (s < 0.) {
    if (dot(l, l) < CUP*CUP) { vec3 o = vec3(l, 0.) - vec3(0, 0, BOWL - DEEP); float b = dot(o, rd), k = b*b - dot(o, o) + BOWL*BOWL, t = -b + sqrt(max(k, 0.)); h.t = t0 + t; h.m = 34; h.n = -normalize(o + rd*t); return; }
    h.m = 31; return;
  }
  float t1 = -(ro.z + GD)/rd.z; vec3 B = ro + rd*t1; vec2 l2, g2; ivec2 c2 = cellOf(B.xy, l2);
  if (!real(c2) || tileSd(l2, g2) < 0.) { h.t = mix(t0, t1, .5); h.m = 33; h.n = normalize(vec3(g, .25)); } else { h.t = t1; h.m = 35; }
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  int k = -1;
  uint near1 = near(); while (near1 != 0u) { int i = low(near1); vec4 m = D(i, 1); float r = R*m.w; vec3 q = ro - m.xyz; float b = dot(q, rd), d = b*b - dot(q, q) + r*r; if (d > 0. && m.w > .01) { float t = -b - sqrt(d); if (t < h.t && t > 0.) { h.t = t; k = i; } } }
  if (k >= 0) { vec4 m = D(k, 1); h.m = 40; h.a = m; h.b = vec4(D(k, 2).xyz, float(k)); h.n = normalize(ro + rd*h.t - m.xyz); }
}
float sq(float x){ return x*x; }
// mother-of-pearl: its colour goes with where one looks from
vec3 nacre(vec2 p, vec3 rd, vec3 N){ float w = noise(p*.045)*2.2 + noise(p*.13 + 5.)*.9, a = w*2.6 + dot(rd.xy, vec2(3.2, 4.1)) + dot(N.xy, vec2(2.4, -1.8)); return mix(vec3(.80, .82, .80), .60 + .34*cos(vec3(.2, 2.0, 3.7) + a), .46)*(.86 + .22*noise(p*vec2(.05, .30) + w)); }
vec3 turn(vec3 v, vec4 q){ return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n;
  if (h.m == 40) {
    vec3 C = h.a.xyz; float r = R*h.a.w, f = max(dot(N, -rd), 0.), dif = max(dot(N, uKey), 0.); vec4 q = D(int(h.b.w), 3), L = lm(C.xy + N.xy*r*1.15); bool blue = h.b.x < .5;
    vec3 c = uPal[blue ? 0 : 1], sky = amb()*(.55 + .45*N.z)*mix(L.w, 1., .45 + .55*N.z), col, Rf = reflect(rd, N); float sp = max(dot(Rf, uKey), 0.), under = max(-N.z, 0.);
    if (blue) {                                              // glass: dark where one looks into it, bright where the lamp comes out again
      vec3 I = refract(rd, N, 1./1.45); float len = -2.*dot(I, N)*r; vec3 X = (P + I*len - C)/r, M = turn((P + I*len*.5 - C)/r, q);
      float far = max(dot(X, -uKey), 0.), vein = exp(-sq((M.x*cos(M.z*2.2) + M.y*sin(M.z*2.2))*5.5))*smoothstep(1., .5, length(M));
      vec3 deep = pow(c, vec3(1.5))*mix(.95, .85, uDark);
      col = deep*(sky*.55 + cLamp*(.22 + dif*.35)) + c*(pow(far, 3.)*cLamp*1.5 + h.b.y*mix(.05, .16, uDark)*(1. + f)) + c*vein*(.10 + .22*h.b.y)*mix(.5, 1., uDark);
      col += (.04 + pow(1. - f, 4.))*mix(vec3(.55, .6, .7), vec3(.10, .12, .16) + c*.20, uDark);
    } else {                                                 // stone: matt, with a faint grain that rolls along
      vec3 M = turn(N, q); float g = noise(M.xy*3.1 + M.z*2.3)*.6 + noise(M.yz*7. + M.x*5.)*.4;
      col = c*mix(.95, .80, uDark)*(.86 + .20*g)*(sky*1.1 + cLamp*dif*1.35 + shine(C.xy + N.xy*r*1.3)*under*2.) ;
      col += pow(1. - f, 3.)*mix(.05, .06, uDark);
    }
    col += pow(sp, 90.)*(blue ? .85 : .22) + pow(sp, 14.)*(blue ? .05 : .05);
    gA = min(.998, smoothstep(${SEA - 26}., ${SEA}., P.z));                  // what is under water fades
    return col*(blue ? 1. : mix(.55, 1., clamp(h.b.y, 0., 1.)));
  }
  vec2 l, g; ivec2 id = cellOf(P.xy, l); vec4 L = lm(P.xy), hi = real(id) ? D((id.y + 4)*9 + id.x + 4, 0) : vec4(0.); float s = real(id) ? tileSd(l, g) : 8.; vec3 lit = shine(P.xy), col, hc = uPal[hi.z > .5 ? 1 : 0];
  float n = noise(P.xy*.11)*.6 + noise(P.xy*.45)*.3 + noise(P.xy*1.7)*.1;
  if (h.m == 31 || h.m == 32 || h.m == 34) {
    vec3 base = (h.m == 32 ? cGroove*1.25 : cTile*(1. + (hash(vec2(id) + 7.) - .5)*.10))*(.9 + .2*n);
    if (h.m == 31) N = normalize(vec3(g*smoothstep(-4., 0., s)*.75 - normalize(l + 1e-4)*smoothstep(CUP + 3., CUP, length(l))*.5, 1.));
    float inlay = h.m == 32 ? smoothstep(1.1, .3, abs(slabSd(P.xy) + 9.) - 1.6) : 0.; if (h.m == 34) base = mix(base, nacre(P.xy, rd, N)*mix(.80, .30, uDark), .22)*mix(.94, .72, uDark); else if (inlay > 0.) base = mix(base, nacre(P.xy, rd, N)*mix(.85, .55, uDark), inlay);
    if (h.m == 32) { float e = slabSd(P.xy); vec2 q = vec2(.5, 0); if (e > -5.) N = normalize(vec3(vec2(slabSd(P.xy + q.xy) - slabSd(P.xy - q.xy), slabSd(P.xy + q.yx) - slabSd(P.xy - q.yx))*smoothstep(-5., 0., e)*1.1, 1.)); }
    float cup = h.m == 34 ? .62 + .38*smoothstep(0., -2., -P.z - DEEP + 2.) : 1.;
    col = base*(amb()*L.w*cup + cLamp*max(dot(N, uKey), 0.)*L.z*mix(L.w, 1., .3) + lit*mix(1.6, 4.6, uDark)*(.6 + .4*L.w));
    if (h.m == 34 || inlay > 0.) { vec3 Rf = reflect(rd, N); col += cLamp*nacre(P.xy, rd, N)*pow(max(dot(Rf, uKey), 0.), 10.)*L.z*.45*(h.m == 34 ? .12 : inlay); }
    if (hi.x > .002 && h.m != 32) col = mark(col, hc, hi.x*(.42 + hi.y*smoothstep(-5.4, -2.6, s)*mix(3., 1.6, uDark)));
    if (h.m != 32) for (int i = 0; i < 6; i++) { vec4 m = D(i, 4); if (m.z > .01) col = mark(col, uPal[m.w > .5 ? 1 : 0], m.z*smoothstep(7.4, 5.6, length(P.xy - m.xy))*mix(.66, .95, uDark)); }
  } else if (h.m == 33) col = cTile*.42*(amb() + lit*1.6);
  else col = cGroove*(.5 + .5*smoothstep(0., 3., s))*(amb()*.8 + cLamp*.45*L.z + lit*mix(1., 3., uDark))*L.w;
  float edge = h.m == 31 ? smoothstep(-3.4, -.4, s) : h.m == 34 ? smoothstep(CUP - 3., CUP, length(l))*.6 : h.m == 32 ? .04 : h.m == 33 ? .9 : .24;
  return col + waves(P.xy, h.m == 34 ? normalize(l + 1e-4) : g, edge, h.m == 31);
}
vec3 air(vec3 ro, vec3 rd, float T){ if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.; return vec3(0.); }
`;
  // the sea: a slow swell with the lamp in it, light that wanders over what lies below, and what a fallen marble does to it: a crown of water, drops, a jet where
  // the hole closes, foam, and rings that run out. uPool: how fresh it is, whose + 2 * where (128 x 128 places, 6 apart)
  const sea = `
float swell(vec2 p){ float t = uT; return noise(p*.0075 + vec2(t*.10, -t*.06))*1.1 + noise(p*.017 - vec2(t*.13, t*.09) + 7.)*.55 + noise(p*.032 + vec2(-t*.17, t*.21))*.10; }
// the water that is thrown up, s seconds after a marble went in at c: how much of it this look meets
float spray(vec3 ro, vec3 rd, vec2 c, float s){
  float w = 0.; if (s > 1.05) return 0.;
  for (int i = 0; i < 18; i++) {
    float a = float(i)*2.39996 + 1.3*hash(vec2(i, 3.)), out1 = 34. + 74.*hash(vec2(i, 7.)), up = 105. + 120.*hash(vec2(i, 11.)); vec3 P = vec3(c + vec2(cos(a), sin(a))*(10. + out1*s), ${SEA}. + up*s - 235.*s*s); if (P.z < ${SEA}.) continue;
    vec3 v = P - ro; float r = 1.3 + 2.5*hash(vec2(i, 5.))*hash(vec2(i, 13.)) + .5; w = max(w, smoothstep(r + .9, r - .9, length(v - rd*dot(v, rd)))*.9);
  }
  float e = sin(3.14159*clamp(s/.46, 0., 1.)); if (e > .01) for (int i = 0; i < 9; i++) {      // the crown, in nine heights
    float u = float(i)/8., z = 27.*e*u; vec2 q = (ro + rd*((${SEA}. + z - ro.z)/min(rd.z, -.05))).xy - c; float tear = noise(vec2(atan(q.y, q.x)*2.6, 4.)) ; w = max(w, smoothstep(3.6, 1., abs(length(q) - 15. - 52.*s - 7.*u))*(.72 - .30*u)*smoothstep(u - .25, u + .1, tear*.9 + .35)); }
  float h = 58.*sin(3.14159*clamp((s - .20)/.62, 0., 1.)); if (h > 1.) {
    vec2 f = rd.xy, o = c - ro.xy; float t = dot(o, f)/max(dot(f, f), 1e-5), z = clamp(ro.z + rd.z*t, ${SEA}., ${SEA}. + h); vec3 v = vec3(c, z) - ro; float k = (z - ${SEA}.)/h, r = mix(6.5, 1.7, sqrt(k)), q = length(v - rd*dot(v, rd)); w = max(w, smoothstep(r + 1., r - 1., q)*(.42 + .40*smoothstep(0., r, q))*smoothstep(1., .97, k)); v = vec3(c, ${SEA}. + h + 5.) - ro; w = max(w, smoothstep(3.6, 2., length(v - rd*dot(v, rd)))*.85); }
  return w*smoothstep(1.05, .75, s);
}
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.05); vec2 p = (ro + rd*((${SEA}. - ro.z)/dz)).xy; float e = 9., h = swell(p); vec2 g = vec2(swell(p + vec2(e, 0)) - h, swell(p + vec2(0, e)) - h)/e*7.;
  float shore = max(length(p*vec2(.97, 1.)) - 225., 0.), ring = 0., foam = 0., hole = 0., s = (1. - uPool.x)*2.6; vec2 c = vec2(0.);
  if (uPool.x > .002) {
    float k = floor(uPool.y*.5); c = (vec2(mod(k, 128.), floor(k/128.)) - 64.)*6.; vec2 v = p - c; float d = length(v), r = 16. + 165.*s, w = exp(-sq2((d - r*.70)/(12. + 52.*s)))*smoothstep(0., .10, s)*uPool.x*sqrt(uPool.x), a = (d - r)*.185;
    ring = sin(a)*w; g += v/max(d, 1.)*cos(a)*w*1.25; hole = exp(-d*d/330.)*exp(-s*7.);
    foam = smoothstep(0., .07, s)*exp(-s*1.9)*smoothstep(40. + 34.*s, 6., d + 26.*noise(v*.10 + s*1.5))*(.45 + .55*noise(v*.23 - s));
  }
  g += normalize(p + .01)*sin(shore*.10 - uT*1.1)*exp(-shore/60.)*.10;
  vec3 N = normalize(vec3(-g, 1.)), R = reflect(rd, N), key = normalize(vec3(-.35, -.62, .70)); float f = pow(1. - max(dot(N, -rd), 0.), 3.), far = exp(-dot(p, p)/900000.);
  vec2 q = p + rd.xy/dz*-190. + g*60.; float c1 = noise(q*.011 + uT*.09), c2 = noise(q*.015 - uT*.07 + 4.), net = pow(max(1. - abs(c1 - c2)*1.7, 0.), 6.);
  vec3 deep = mix(vec3(.16, .46, .50), vec3(.0015, .011, .017), uDark), lit = mix(vec3(.52, .84, .82), vec3(.008, .052, .062), uDark);
  vec3 col = mix(deep, lit, .30 + .32*net + .25*(h - .9))*mix(1., .35 + .85*far, uDark); col += mix(vec3(.50, .56, .58), vec3(.012, .022, .030), uDark)*f*1.4;
  col += mix(vec3(.55), vec3(.045, .075, .085), uDark)*pow(max(dot(R, key), 0.), 9.)*(.35 + .65*far)*(1. - .4*uHush); col *= 1. - mix(.22, .45, uDark)*exp(-shore/26.);
  if (uPool.x > .002) {
    vec3 white = mix(vec3(1.6, 1.9, 1.9), vec3(.34, .50, .53), uDark); col *= 1. - .75*hole - .30*max(-ring, 0.); col += white*pow(max(ring, 0.), 2.)*mix(.16, .22, uDark); col = mix(col, white*.62, foam*.8);
    col = mix(col, white, spray(ro, rd, c, s)*.9);
  }
  return col;
}`.replace('float swell', 'float sq2(float x){ return x*x; }\nfloat swell');


  const SLOT = [[236, 236], [-236, 236], [188, 237], [-188, 237], [236, 188], [-236, 188]];
  const all = Array.from({ length: 28 }, (_, i) => ({ c: i < 14 ? 0 : 1, cell: -1, slot: -1, x: 0, y: 0, z: REST, s: 0, q: [0, 0, 0, 1], glow: .5, up: 0, lx: 0, ly: 0, go: null }));
  const tile = Array.from({ length: 81 }, () => ({ a: 0, rim: 0, c: 0, want: 0, wrim: 0 }));
  let marks = [], st = null, marksAt = 0, splash = null;
  const mood = () => { const u = splash ? (performance.now() - splash.t)/2600 : 1; return u >= 1 ? [0, 0] : [1 - u, splash.c + 2*splash.at]; };
  const fine = () => !!splash && performance.now() - splash.t < 1150;
  const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2, slotAt = (c, i, flip) => { const k = (c === 1 ? 1 : -1)*(flip ? -1 : 1); return SLOT[i].map(v => v*k); };

  function roll(m, x, y) {      // it turns as far as it has come
    const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy); m.x = x; m.y = y; if (d < 1e-4) return;
    const a = -d/R/2, s = Math.sin(a), [ax, ay] = [-dy/d*s, dx/d*s], w = Math.cos(a), [qx, qy, qz, qw] = m.q;
    m.q = [w*qx + ax*qw + ay*qz, w*qy + ay*qw - ax*qz, w*qz + ax*qy - ay*qx, w*qw - ax*qx - ay*qy].map((v, _, l) => v/Math.hypot(...l));
  }
  function apply(g, calm, t) {
    const prev = st; st = g; const S = StageScene, L = g.last, by = new Map(all.filter(m => m.cell >= 0).map(m => [m.cell, m]));
    // one move further: the same marbles roll on. Any other position: each colour finds its nearest places
    const fast = !!g.fast && !S.still;
    if (fast) for (const m of all) if (m.cell >= 0 && (m.go || m.come != null)) { m.go = m.come = null; m.chase = true; }      // stepped through quickly: whatever is on its way runs straight to its place
    let one = !!(prev && L && !calm && !fast && !S.still) && [...L.L, ...L.run].every(x => by.has(x)) && g.b !== prev.b;
    if (one) { const want = prev.b.slice(), mv = [...L.L, ...L.run]; for (const x of mv) want[x] = -1; for (const x of mv) { const n = NB[x][L.d]; if (n >= 0) want[n] = prev.b[x]; } one = want.every((v, i) => v === g.b[i]); }
    if (one) {
      const [ux, uy] = way(L.d), wind = prev.push ? 0 : 95, inline = L.run.length > 0, dur = inline ? 165 : 150, touch = 24;
      for (const x of L.L) { const m = by.get(x), n = NB[x][L.d], [tx, ty] = at(n); m.go = { fx: m.x, fy: m.y, tx, ty, t0: t, wind, dur, ux, uy }; m.cell = n; }
      L.run.forEach((x, i) => {
        const m = by.get(x), n = NB[x][L.d], [ox, oy] = at(x), from = t + wind + 30 + i*touch;
        if (n >= 0) { const [tx, ty] = at(n); m.go = { fx: m.x, fy: m.y, tx, ty, t0: from, wind: 0, dur: dur - 12, ux, uy, hit: i }; m.cell = n; }
        else { const used = new Set(all.filter(q => q.c === m.c && q.slot >= 0).map(q => q.slot)); let k = 0; while (used.has(k)) k++; m.cell = -1; m.slot = k; m.go = { fx: m.x, fy: m.y, tx: ox + ux*46, ty: oy + uy*46, t0: from, wind: 0, dur: 190, ux, uy, hit: i, off: true }; }
      });
      const off = L.run.some(x => NB[x][L.d] < 0);
      st.off = off;
    } else {
      for (const c of [0, 1]) {
        const now = []; g.b.forEach((v, i) => { if (v === c) now.push(i); });
        const mine = all.filter(m => m.c === c), stay = mine.filter(m => m.cell >= 0 && now.includes(m.cell)), free = now.filter(i => !stay.some(m => m.cell === i)), rest = mine.filter(m => !stay.includes(m));
        for (const i of free) {
          const [x, y] = at(i); rest.sort((a, b) => (a.cell < 0) - (b.cell < 0) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)); const m = rest.shift(); if (!m) break;
          if (m.cell < 0 || S.still) { m.x = x; m.y = y; m.s = S.still ? 1 : 0; m.go = null; m.come = fast ? t : t + Math.hypot(x, y)*.7; } else if (fast) m.chase = true; else m.come = null, m.go = { fx: m.x, fy: m.y, tx: x, ty: y, t0: t, wind: 0, dur: calm ? 620 : 300, ux: 0, uy: 0 };
          m.cell = i; m.slot = -1; m.z = REST; m.drop = null;
        }
        rest.forEach((m, k) => { const moving = m.go || m.drop; m.cell = -1; m.go = null; m.drop = null; m.chase = false; if (m.slot !== k || moving) { m.slot = k; m.s = 0; m.come = t + (fast ? 0 : 200); } });
      }
    }
    const [bx, by2] = g.push ? way(g.push.d) : [0, 0];
    for (const m of all) { m.wup = m.cell >= 0 && (g.sel || []).includes(m.cell) ? 1 : 0; const k = !g.push || m.cell < 0 ? 0 : g.push.L.includes(m.cell) ? 11 : g.push.run.includes(m.cell) ? 4 : 0; m.wx = bx*k; m.wy = by2*k; }
    for (let k = 0; k < 81; k++) { const q = tile[k]; q.want = 0; q.wrim = 0; }
    const key = i => (CELLS[i][1] + 4)*9 + CELLS[i][0] + 4, put = (i, a, rim, c) => { const q = tile[key(i)]; if (a > q.want) { q.want = a; q.wrim = rim; q.c = c; } };
    if (L) { for (const x of L.L) { put(x, .06, .5, L.c); const n = NB[x][L.d]; if (n >= 0) put(n, .10, .9, L.c); } }
    for (const x of g.sel || []) put(x, .14, 1.8, g.turn); for (const x of g.hits || []) put(x, .12, 2.2, g.turn);
    const next = g.marks || []; if (next.length && !marks.some(m => m.want)) marksAt = one ? t + 380 : t; marks.forEach(m => { m.want = 0; });
    next.slice(0, 6).forEach(m => { const o = marks.find(q => q.x === m.x && q.y === m.y); if (o) { o.want = m.hot ? 1.35 : .85; } else marks.push({ x: m.x, y: m.y, a: 0, want: m.hot ? 1.35 : .85, c: g.turn }); });
    if (g.win != null && (!prev || prev.win !== g.win)) for (const m of all) m.hop = m.cell >= 0 && m.c === g.win ? t + (one ? 900 : 200) + Math.hypot(m.x, m.y)*1.4 : 0;
  }
  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/80), go = (v, to, k = k1) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return v + d*k; };
    for (const m of all) {
      if (m.come !== undefined && m.come !== null) {        // set down in its place
        busy = true; const u = (t - m.come)/260; if (u >= 0) { m.s = Math.min(1, u*2.2); const out = m.slot >= 0, [x, y] = out ? slotAt(m.c, m.slot, st?.flip) : [m.x, m.y]; if (out) { m.x = x; m.y = y; } const v = Math.min(1, u); m.z = out ? FLOOR - (1 - v)*(1 - v)*46 : REST + (1 - v*v)*40; if (v >= 1) { m.come = null; if (out) S.onland?.('tray', m.slot); } }
        if (S.still) { m.s = 1; m.come = null; }
      } else if (m.go) {
        const g = m.go, age = t - g.t0; busy = true;
        if (age < g.wind) { const u = g.wind && Math.sin(Math.PI/2*Math.max(0, age)/g.wind); roll(m, g.fx - g.ux*7*u, g.fy - g.uy*7*u); }
        else {
          const u = Math.min(1, (age - g.wind)/g.dur), e = g.dur > 250 ? ease(u) : 1 - Math.pow(1 - Math.pow(u, 1.5), 2.6), bx = g.wind ? g.fx - g.ux*7 : g.fx, by = g.wind ? g.fy - g.uy*7 : g.fy;
          if (u > 0 && g.hit !== undefined && !g.said) { g.said = true; S.onland?.('hit', g.hit); if (g.off) S.slow(.3, 330); }
          roll(m, bx + (g.tx - bx)*e, by + (g.ty - by)*e); m.z = REST + (g.off ? 7*e : 6.5*Math.sin(Math.PI*u));
          if (u >= 1) { m.go = null; if (g.off) { m.drop = { t0: t, x: m.x, y: m.y, ux: g.ux, uy: g.uy }; } else { if (g.hit === undefined && !g.quiet) S.onland?.('roll', 0); } }
        }
      } else if (m.drop) {                                   // on the rim: it rocks, tips over and is gone
        const g = m.drop, age = t - g.t0, hang = 300; busy = true;
        if (age < hang) { const u = age/hang, k = 6*Math.sin(Math.PI*u*2)*(1 - u) + 5*u*u; roll(m, g.x + g.ux*k, g.y + g.uy*k); m.z = REST + 7 - 3*u*u; }
        else {      // over: down past the edge, into the water
          // the water takes its speed: it goes on down slowly, swaying, until it is out of sight
          const v = (age - hang)/1000, sunk = g.wet ? (t - g.wet)/1000 : 0, k = g.wet ? g.k + 26*(1 - Math.exp(-4*sunk)) + 3*Math.sin(sunk*9)*sunk : 5 + 95*v; roll(m, g.x + g.ux*k, g.y + g.uy*k); m.z = g.wet ? SEA + 8 - 78*(1 - Math.exp(-2.6*sunk)) : REST + 4 - 620*v*v; if (!g.said) { g.said = true; S.onland?.('slip', 0); }
          if (!g.wet && m.z < SEA + 8) { g.wet = t; g.k = k; const n = v => Math.max(0, Math.min(127, Math.round(v/6) + 64)); splash = { t: performance.now(), at: n(m.x) + 128*n(m.y), c: m.c }; S.onland?.('splash', 0); S.ring({ x: g.x, y: g.y, c: 1 - m.c, size: 300, amp: .7, dur: 1200 }); }
          if (m.z < SEA - 60) { m.drop = null; m.s = 0; m.come = t + 380; }
        }
      } else if (m.slot >= 0) { const [x, y] = slotAt(m.c, m.slot, st?.flip); m.x = x; m.y = y; m.z = FLOOR; }
      else if (m.cell >= 0) {
        m.lx = go(m.lx, m.wx || 0); m.ly = go(m.ly, m.wy || 0); m.up = go(m.up, m.wup || 0); const [x, y] = at(m.cell); m.s = go(m.s, 1);
        if (m.chase) { roll(m, go(m.x, x), go(m.y, y)); if (Math.hypot(m.x - x, m.y - y) < .2) m.chase = false; } else roll(m, x + m.lx, y + m.ly);
        m.z = REST + 6*m.up + Math.min(1, Math.hypot(m.lx, m.ly)/11)*2;
        if (m.hop) { const v = (t - m.hop)/420; busy = true; if (v >= 1 || S.still) m.hop = 0; else if (v > 0) m.z += Math.sin(Math.PI*v)*30; }
      }
      if (m.go) m.chase = false; if (m.go || m.drop) { m.lx = m.ly = 0; }
      const w = st?.win; m.glow = go(m.glow, w == null ? .5 + .6*(m.wup || 0) : w === m.c ? 1.3 : .1, S.still ? 1 : 1 - Math.exp(-dt/200));
    }
    for (const q of tile) { q.a = go(q.a, q.want); q.rim = go(q.rim, q.wrim); }
    const wait = t < marksAt; if (wait) busy = true; for (const m of marks) m.a = go(m.a, wait ? 0 : m.want); marks = marks.filter(m => m.want || m.a > .01);
    return busy;
  }
  function fill(data) {
    data.fill(0); let top = 40;
    for (let k = 0; k < 81; k++) { const q = tile[k]; data.set([q.a, q.rim, q.c, 0], k*4); }
    all.forEach((m, i) => { data.set([m.x, m.y, m.z, m.s], (81 + i)*4); data.set([m.c, m.glow, 0, 0], (162 + i)*4); data.set(m.q, (243 + i)*4); });
    marks.slice(-6).forEach((m, i) => data.set([m.x, m.y, m.a, m.c], (324 + i)*4));
    return top;
  }
  // for the renderer: where a marble is, and what of the picture changes with it (its light and shadow end 170 away; another marble may mirror that)
  const boxes = (d, put) => { for (let i = 0; i < 28; i++) { const k = (81 + i)*4, r = R*d[k + 3]; if (d[k + 3] > .01) put(i, d[k], d[k + 1], r, d[k + 2] - r, d[k + 2] + r); } };
  function reach(a, b, add) {
    const differ = (i, r) => { for (let k = (r*81 + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = 0; i < 28; i++) if (differ(i, 1) || differ(i, 2) || differ(i, 3)) for (const d of [a, b]) { const k = (81 + i)*4; if (d[k + 3] >= .01) add(d[k], d[k + 1], 200, d[k + 2] + R); }
    for (let k = 0; k < 81; k++) if (differ(k, 0)) { const [x, y] = spot(k % 9 - 4, Math.floor(k/9) - 4); add(x, y, 33); }
    for (let i = 0; i < 6; i++) if (differ(i, 4)) for (const d of [a, b]) { const k = (324 + i)*4; if (d[k + 2] > .01) add(d[k], d[k + 1], 78, 2*R); }
  }
  window.AbaloneScene = { glsl: { both, view, grid: false }, n: 81, rows: 5, loose: { row: 1, n: 28, r: 20, most: 5, carry: true }, apply, step, fill, boxes, reach, pace: 1350, sky: { frag: sea, mood, fine }, lobby: { roll: -.35, zoom: 1.02 },
    play: { tilt: .50, zoom: .96, small: .955, H: 1300, y: .485 }, end: { tilt: .84, roll: .2 }, pick(o, d) { const t = (6 - o[2])/d[2]; return { x: o[0] + d[0]*t, y: o[1] + d[1]*t }; }, at, way, NB, CELLS, PITCH };
})();
