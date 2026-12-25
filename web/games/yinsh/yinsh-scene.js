// What stands on the 인쉬 board (see stage-scene.js): a round table of night-blue lacquer with silver lines let in, the light of an eclipse round its
// edge; ten rings of gold and silver, and discs with a sun on one face and a moon on the other. A ring leaves a disc behind and passes over the
// others, which turn over one after another in its wake. Five of a kind rise from the table and go out, and a ring goes to its owner's side.
//   state: {b: [121] 0 empty | 1 2 a disc showing the colour 0 1 | 3 4 a ring of it, out: [rings taken off by each colour], goal, near: the colour at the near side,
//           last: {k: 'put', to} | {k: 'move', from, to, jump: [cells]} | {k: 'take', ring, row: [cells], c} | null, sel: a ring | -1, marks: [cells to go to], hot: cell | -1, hits: [discs that would turn],
//           rows: [cells of the fives on the table], picks: [rings that may be taken off], drag: {x, y} | null (the ring sel), turn, win, flip}
//   a cell is (q + 5)*11 + r + 5, |q|, |r|, |q + r| <= 5 without the six corners
(() => {
  'use strict';
  const PITCH = 50, COL = PITCH*Math.sqrt(3)/2, N = 121, R = 18.4, MR = 13.4, MH = 5, FLOOR = -26.4, FAR = 288, ANG = [45, 36, 54].map(a => a*Math.PI/180);
  const ok = (q, r) => { const m = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); return m < 5 || m === 5 && q !== 0 && r !== 0 && q + r !== 0; }, CELLS = [];
  for (let k = 0; k < N; k++) if (ok(Math.floor(k/11) - 5, k % 11 - 5)) CELLS.push(k);
  const at = k => { const q = Math.floor(k/11) - 5, r = k % 11 - 5; return [COL*q, PITCH*(r + q/2)]; };
  function cellAt(x, y, near = 25) { let best = -1, d = near; for (const k of CELLS) { const [a, b] = at(k), e = Math.hypot(a - x, b - y); if (e < d) { d = e; best = k; } } return best; }
  const both = `
const float PITCH = ${PITCH}., COL = ${COL.toFixed(6)}, R = ${R}, MR = ${MR}, MH = ${MH}.;
const vec3 SUN = vec3(1., .50, .075), MOON = vec3(.50, .70, 1.);
// a cell k: D(k, 0) = its disc: height, size, turned over by, colour on top | D(k, 1) = way of its axis, glow, rim, brightness | D(k, 2) = the point: dot, hot, last move, colour | D(k, 5) = the disc pushed askew: x y
// D(i, 3) = a ring: x y z size, D(i, 4) = colour, rim, glow, brightness (i < 10) | D(10 + i, 3) = a line of light: from, to, D(10 + i, 4) = strength, colour, how far | D(120, 0) = how high discs are, rings to win
float slabSd(vec2 p){ return length(p) - 262.; }
ivec2 cellOf(vec2 p){ float q = p.x/COL, r = p.y/PITCH - q*.5; vec3 c = vec3(q, -q - r, r), f = floor(c + .5), d = abs(f - c); if (d.x > d.y && d.x > d.z) f.x = -f.y - f.z; else if (d.y <= d.z) f.z = -f.x - f.y; return ivec2(int(f.x), int(f.z)); }
bool real(ivec2 c){ int m = max(max(abs(c.x), abs(c.y)), abs(c.x + c.y)); return m < 5 || m == 5 && c.x != 0 && c.y != 0 && c.x + c.y != 0; }
int num(ivec2 c){ return (c.x + 5)*11 + c.y + 5; }
vec2 spot(ivec2 c){ return vec2(COL*float(c.x), PITCH*(float(c.y) + float(c.x)*.5)); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB; ivec2 c = cellOf(p);
  const ivec2 NB[7] = ivec2[7](ivec2(0), ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1), ivec2(1, -1), ivec2(-1, 1));
  for (int i = 0; i < 7; i++) {
    ivec2 k = c + NB[i]; if (!real(k)) continue; vec4 a = D(num(k), 0), b = D(num(k), 1), m = D(num(k), 2); vec2 l = p - spot(k);
    if (m.x > .01) s[m.w > .5 ? 1 : 0] += m.x*(1. + m.y)*exp(-dot(l, l)/170.)*.16;
    if (a.y < .01) continue; l -= D(num(k), 5).xy; float r = MR*a.y, z = a.x + MH*.5, w = 1.2 + z*.10; vec2 q = l - dn*z; float ca = abs(cos(a.z)); vec2 u = vec2(cos(b.x), sin(b.x)); q = vec2(dot(q, u), dot(q, vec2(-u.y, u.x))/max(ca, .22));
    s.z *= 1. - .80*a.y*smoothstep(w, -w, length(q) - r); s.w *= 1. - .42*a.y*exp(-max(length(l) - r, 0.)/4.)*exp(-a.x/9.);
    s[a.w > .5 ? 1 : 0] += b.y*a.y*exp(-max(length(l) - r, 0.)/15.)*.55;
  }
  for (int i = 0; i < 10; i++) {
    vec4 a = D(i, 3), b = D(i, 4); if (a.w < .01) continue; vec2 l = p - a.xy; if (dot(l, l) > 9000.) continue; float z = max(a.z - base, 0.) + 3.6, w = 1.2 + z*.09, e = abs(length(l) - R*a.w) - 3.6;
    s.z *= 1. - .78*a.w*smoothstep(w, -w, abs(length(l - dn*z) - R*a.w) - 3.6); s.w *= 1. - .40*a.w*exp(-max(e, 0.)/4.)*exp(-(z - 3.6)/9.);
    s[b.x > .5 ? 1 : 0] += (b.y*.20 + b.z*.5)*a.w*exp(-max(e, 0.)/12.);
  }
  return s;
}
`;
  const view = `
// 21 the table, 22 a disc: h.a = the point in its own frame, its number, h.b = the way out there, turned by; 23 a ring: h.a = its middle, its number
void table(vec3 ro, vec3 rd, float t0, inout Hit h){ h.t = t0; h.m = 21; h.n = vec3(0, 0, 1); }
vec3 about(vec3 v, vec2 u, float a){ vec3 w = vec3(u, 0.); float c = cos(a); return v*c + cross(w, v)*sin(a) + w*dot(w, v)*(1. - c); }
void disc(ivec2 c, vec3 ro, vec3 rd, inout Hit h){
  if (!real(c)) return; int k = num(c); vec4 a = D(k, 0); if (a.y < .01) return; vec4 b = D(k, 1); vec2 u = vec2(cos(b.x), sin(b.x));
  vec3 o = ro - vec3(spot(c) + D(k, 5).xy, a.x + MH*.5), d = rd; if (a.z > .001) { o = about(o, u, -a.z); d = about(d, u, -a.z); } float r = MR*a.y, H = MH*.5*a.y, t = -1.; vec3 n = vec3(0.);
  float zs = d.z < 0. ? 1. : -1., t1 = (zs*H - o.z)/(abs(d.z) < 1e-4 ? 1e-4 : d.z); vec2 q = o.xy + d.xy*t1; if (dot(q, q) < r*r) { t = t1; n = vec3(0, 0, zs); }
  else { float A = dot(d.xy, d.xy), B = dot(o.xy, d.xy), C = dot(o.xy, o.xy) - r*r, G = B*B - A*C; if (G > 0. && A > 1e-7) { float t2 = (-B - sqrt(G))/A; vec3 e = o + d*t2; if (abs(e.z) < H) { t = t2; n = vec3(e.xy/r, 0.); } } }
  if (t > 0. && t < h.t) { h.t = t; h.m = 22; vec3 e = o + d*t; float g = length(e.xy)/a.y; if (n.z != 0.) n = normalize(vec3(e.xy/max(length(e.xy), .01)*smoothstep(MR - 1.7, MR, g)*.9, n.z)); h.n = a.z > .001 ? about(n, u, a.z) : n; h.a = vec4(e/a.y, float(k)); h.b = vec4(n, a.z); }
}
float ringSd(vec3 q, float s){ vec2 e = abs(vec2(length(q.xy) - R*s, q.z)) - vec2(1.5, 1.2)*s; return length(max(e, 0.)) + min(max(e.x, e.y), 0.) - 2.3*s; }
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return; float zt = D(120, 0).x;
  if (zt > 0.) { vec2 A = (ro + rd*((zt - ro.z)/rd.z)).xy, B = (ro + rd*(-ro.z/rd.z)).xy; float n = clamp(ceil(length(B - A)/20.), 1., 6.); ivec2 was = ivec2(99); for (float i = 0.; i <= n; i++) { ivec2 c = cellOf(mix(A, B, i/n)); if (c != was) disc(c, ro, rd, h); was = c; } }
  uint m = near(); while (m != 0u) {
    int i = low(m); vec4 a = D(i, 3); if (a.w < .01) continue; float t = (a.z + 3.6*a.w - ro.z)/rd.z, end = min(h.t, (a.z - 3.6*a.w - ro.z)/rd.z); vec3 o = ro - a.xyz;
    for (int j = 0; j < 26; j++) { float d = ringSd(o + rd*t, a.w); if (d < .04) { vec3 q = o + rd*t; vec2 e = vec2(.12, 0); h.t = t; h.m = 23; h.a = vec4(a.xyz, float(i)); h.n = normalize(vec3(ringSd(q + e.xyy, a.w) - ringSd(q - e.xyy, a.w), ringSd(q + e.yxy, a.w) - ringSd(q - e.yxy, a.w), ringSd(q + e.yyx, a.w) - ringSd(q - e.yyx, a.w))); break; } t += d; if (t > end) break; }
  }
}
// how far the nearest of the let-in lines is
float lines(vec2 p){
  const vec2 U[3] = vec2[3](vec2(0, 1), vec2(.8660254, .5), vec2(.8660254, -.5)); const float HL[6] = float[6](4., 4.5, 4., 3.5, 3., 1.5); float d = 1e3;
  for (int i = 0; i < 3; i++) { vec2 u = U[i]; float k = dot(p, vec2(-u.y, u.x))/COL, f = clamp(floor(k + .5), -5., 5.); d = min(d, length(vec2((k - f)*COL, max(abs(dot(p, u)) - HL[int(abs(f))]*PITCH, 0.)))); }
  return d;
}
vec3 metal(vec3 c, vec3 N, vec3 rd, float s, float ao, vec3 lit){      // satin: a broad gleam and a narrow one, and the dark of the room in it
  vec3 Rf = reflect(rd, N); float dif = max(dot(N, uKey), 0.), sp = max(dot(Rf, uKey), 0.);
  return c*(amb()*(.45 + .85*max(N.z, 0.))*ao + cLamp*dif*s*1.45 + lit) + mix(c, vec3(1.), .35)*cLamp*s*(pow(sp, 14.)*.55 + pow(sp, 90.)*1.1) + c*amb()*smoothstep(.1, 1., Rf.z)*.25*ao;
}
vec3 own(float c){ return c > .5 ? MOON : SUN; }
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n; float px = h.t/uF; vec4 L = lm(P.xy);
  if (h.m == 22) {
    int k = int(h.a.w + .5); vec4 a = D(k, 0), b = D(k, 1); vec3 q = h.a.xyz; bool top = q.z > 0.; float side = top ? a.w : 1. - a.w, r = length(q.xy), w = max(px*.6, .22), cut = 0.; vec3 c = own(side);
    if (abs(h.b.z) > .3) {                                    // the sign let into the face: a sun with its rays, or the sickle of the moon
      if (side < .5) { float an = atan(q.y, q.x)*8./6.2831853, f = abs(fract(an) - .5)*6.2831853*r/8.; cut = max(smoothstep(w, -w, abs(r - 4.) - .62), smoothstep(w, -w, max(abs(f) - .62, abs(r - 8.1) - 1.9))); }
      else { vec2 m = q.xy*(top ? vec2(1, 1) : vec2(-1, 1)); cut = smoothstep(w, -w, max(length(m) - 8.4, 7.4 - length(m - vec2(4.2, -1.6)))); }
    }
    float shadow = mix(L.z, 1., smoothstep(0., 9., a.x)); vec3 col = metal(c*mix(1., .34, cut), N, rd, mix(shadow, 1., .25), mix(L.w, 1., .6), shine(P.xy)*.35);
    col += c*(b.y*(.55 + .5*cut) + b.z*.16); col = mix(col, mix(c, vec3(1.), .45)*1.2, b.z*smoothstep(MR - 2.4, MR - .8, r)*.8); return col*b.w;
  }
  if (h.m == 23) { int i = int(h.a.w + .5); vec4 b = D(i, 4); vec3 c = own(b.x); float in2 = length(P.xy - h.a.xy); vec3 col = metal(c, N, rd, 1., 1., shine(P.xy)*.25); col += mix(c, vec3(1.), .25)*(b.y*(.16 + .55*smoothstep(1.6, .2, abs(in2 - R))) + b.z*.7); return col*b.w; }
  // lacquer: deep, a little uneven, with the lamp lying softly in it
  float s = slabSd(P.xy), r = length(P.xy), n = noise(P.xy*.016 + 7.)*.6 + noise(P.xy*.05)*.3 + noise(P.xy*.9)*.1; ivec2 id = cellOf(P.xy); vec4 m = real(id) ? D(num(id), 2) : vec4(0.); vec2 l = P.xy - spot(id);
  if (s > -5.) N = normalize(vec3(P.xy/r*smoothstep(-5., 0., s)*1.1, 1.));
  vec3 col = cTile*(.62 + .75*n)*mix(1.25, .62, smoothstep(30., 255., r)), silver = mix(vec3(.62, .68, .80), vec3(.50, .56, .70), uDark); float w = max(px*.55, .32), d = lines(P.xy), line = smoothstep(w, -w, d - .62);
  line = max(line, smoothstep(w, -w, abs(r - 253.5) - .6)); col = mix(col, silver*.62, line*.85); if (real(id)) col = mix(col, silver*.8, smoothstep(w, -w, length(l) - 2.3)*.9);
  float gold = smoothstep(w, -w, abs(r - 257.6) - 1.5); col = mix(col, vec3(.80, .52, .20), gold*.9);
  col *= amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*mix(L.w, 1., .3)*1.1; col += (cTile*1.6 + silver*line*.5)*shine(P.xy)*mix(.9, 2.2, uDark);
  { vec3 Rf = reflect(rd, N); col += cLamp*pow(max(dot(Rf, uKey), 0.), 22.)*.09*L.z*(1. + 3.*max(line, gold)); }
  for (int i = 10; i < 14; i++) { vec4 q = D(i, 3), e = D(i, 4); if (e.x < .004) continue; vec2 v = q.zw - q.xy, o = P.xy - q.xy; float len = max(length(v), .01), k = dot(o, v)/len, f = clamp(k, 0., len*e.z), dd = length(o - v/len*f); vec3 c = own(e.y); col += c*e.x*(smoothstep(w, -w, dd - 1.1)*.75 + exp(-dd/5.)*.20); }
  if (real(id)) {
    float dl = length(l); vec3 c = own(m.w); col += c*m.z*exp(-dl*dl/260.)*.10; float big = 5.2 + 2.6*m.y, x = smoothstep(w, -w, dl - big); col = mix(col, mix(c, vec3(1.), .12)*1.05, x*min(m.x, 1.)*.94); col += c*m.x*exp(-max(dl - big, 0.)/5.)*(1. - x)*(.20 + .22*m.y);
  }
  return col + waves(P.xy, P.xy/max(r, 1.), max(line*.8, smoothstep(-5., -.5, s)), false);
}
// stars and the places for the rings that are won. By night the light round the eclipse drifts on a canvas behind (the sky below), by day it lies on the floor
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 P = ro + rd*T; if (P.z > .6 - SLAB) return vec3(0.); if (uDark > .5 && uCut < .5) gA = 0.; if (T > 1e5) return vec3(0.);
  vec2 p = P.xy; float s = slabSd(p), px = T/uF; vec3 col = uDark > .5 ? vec3(0.) : vec3(1., .80, .55)*(exp(-max(s, 0.)/9.)*.05 + exp(-max(s, 0.)/40.)*.03);
  if (uDark > .5) { vec2 g = p/34., i = floor(g), f = fract(g) - .5; float h1 = hash(i + 3.); if (h1 > .72) { vec2 o = (vec2(hash(i + 11.), hash(i + 23.)) - .5)*.7; float d = length(f - o)*34.; col += vec3(.75, .83, 1.)*exp(-d*d/(1.1 + px*px))*(h1 - .72)*1.5*smoothstep(10., 90., s)*smoothstep(1500., 500., length(p)); } }
  int goal = int(D(120, 0).y + .5); for (int k = 0; k < 2; k++) for (int i = 0; i < goal; i++) { float a = i == 0 ? ${ANG[0].toFixed(5)} : i == 1 ? ${ANG[1].toFixed(5)} : ${ANG[2].toFixed(5)}; vec2 o = vec2(cos(a), sin(a))*${FAR}.*(k == 0 ? 1. : -1.); float d = abs(length(p - o) - R); vec3 e = own(D(120, 0).z > .5 == (k == 0) ? 1. : 0.); col += mix(-.10*(1. - e), e*.22, uDark)*smoothstep(1.2 + px, .4, d); }
  return col*uOn.y;
}
`;
  // the room by night: a corona whose rays wander, and far below it clouds that drift. uPool: how much of it the winner has, who won + 2 when the near side is up
  const heaven = `
float cloud(vec2 p){ return noise(p)*.55 + noise(p*2.1 + 9.)*.3 + noise(p*4.3 + 31.)*.15; }
vec3 sky(vec3 ro, vec3 rd){
  if (uDark < .5) return cSky; float dz = min(rd.z, -.06); const vec3 SUN = vec3(1., .62, .26), MOON = vec3(.42, .60, 1.);
  vec3 F = ro + rd*(-(ro.z + 30.)/dz), Q = ro + rd*(-(ro.z + 520.)/dz), Z = ro + rd*(-(ro.z + 1100.)/dz); float r = length(F.xy), s = max(r - 262., 0.), up = uPool.y > 1.5 ? -1. : 1.; vec2 w = F.xy/max(r, 1.);
  float a = cloud(Q.xy*.0021 + vec2(uT*.018, -uT*.011) + 40.), b = cloud(Z.xy*.0015 - vec2(uT*.010, uT*.007) + a*.8); vec3 col = vec3(.0016, .0018, .0050)*(1. - .3*uHush) + vec3(.012, .010, .040)*pow(smoothstep(.36, .82, a), 1.6) + vec3(.003, .012, .026)*pow(smoothstep(.40, .85, b), 1.5);
  float n = noise(w*5.2 + vec2(uT*.045, 30.) + s*.0012)*.60 + noise(w*13. - vec2(uT*.07, 90.) + s*.0016)*.40, m = noise(w*2.1 + uT*.06); n = n*n; vec3 c = mix(SUN, MOON, smoothstep(-.75, .75, dot(w, vec2(-.6, -.8))*up)); c = mix(c, mod(uPool.y, 2.) > .5 ? MOON : SUN, min(uPool.x, 1.)*.85);
  float k = (1. + .55*uPool.x)*(1. - .35*uHush); return col + c*k*(exp(-s/8.)*.15 + exp(-s/(24. + 120.*n*(.5 + 1.*m)))*(.03 + .24*n) + exp(-s/220.)*.005);
}`;

  // ---------- what is where ----------
  const disc = Array.from({ length: N }, () => ({ s: 0, z: 0, c: 0, turn: 0, ax: 0, glow: 0, rim: 0, dim: 1, on: false, come: null, flip: null, out: null })), point = Array.from({ length: N }, () => [0, 0, 0, 0]), want = point.map(() => [0, 0, 0, 0]);
  const ring = Array.from({ length: 10 }, (_, i) => ({ c: i < 5 ? 0 : 1, cell: -1, slot: -1, x: 0, y: 0, z: 3.6, s: 0, up: 0, rim: 0, glow: 0, dim: 1, go: null, come: null, hop: 0 })), REST = 3.6;
  let pool = 0, rays = [], st = null, hold = 0, rowsAt = 0, said = true, dotsAt = 0;
  const ease = u => u < .5 ? 4*u*u*u : 1 - Math.pow(-2*u + 2, 3)/2, rush = u => u < .5 ? 8*u*u*u*u : 1 - Math.pow(-2*u + 2, 4)/2, when = e => { let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b)/2; if (ease(m) < e) a = m; else b = m; } return a; };
  const slotAt = (c, i, g) => { const k = ((c === (g?.near ?? 0)) ? 1 : -1)*(g?.flip ? -1 : 1), a = ANG[i]; return [Math.cos(a)*FAR*k, Math.sin(a)*FAR*k]; };
  const clean = d => Object.assign(d, { turn: 0, z: 0, come: null, flip: null, out: null });

  function apply(g, calm, t) {
    const prev = st, S = StageScene, L = g.last; st = g; const fast = !!g.fast && !S.still, by = new Map(ring.filter(r => r.cell >= 0).map(r => [r.cell, r])); let one = !!(prev && L && !calm && !fast && !S.still && g.b !== prev.b);
    const same = skip => g.b.every((v, k) => skip.has(k) || v === prev.b[k]);
    if (one && L.k === 'put') one = g.b[L.to] >= 3 && !prev.b[L.to] && same(new Set([L.to])); else if (one && L.k === 'move') one = by.has(L.from) && g.b[L.to] === prev.b[L.from] && !prev.b[L.to] && L.jump.every(k => prev.b[k] + g.b[k] === 3) && same(new Set([L.from, L.to, ...L.jump])); else if (one) one = by.has(L.ring) && L.row.every(k => prev.b[k] && !g.b[k]) && same(new Set([L.ring, ...L.row]));
    if (one && L.k === 'put') {
      const c = g.b[L.to] - 3, r = ring.find(r => r.c === c && r.cell < 0 && r.slot < 0) || ring.find(r => r.c === c && r.cell < 0), [x, y] = at(L.to), k = (c === (g.near ?? 0) ? 1 : -1)*(g.flip ? -1 : 1);
      Object.assign(r, { cell: L.to, slot: -1, s: 1, come: null, up: 0, go: { fx: x*.75, fy: k*330, fz: 34, tx: x, ty: y, t0: t, dur: 470, lift: 34, say: 'halo' } }); hold = t + 470;
    } else if (one && L.k === 'move') {
      const r = by.get(L.from), [x0, y0] = at(L.from), [x, y] = at(L.to), d = Math.hypot(x - x0, y - y0), held = !!prev.drag && Math.hypot(r.x - x, r.y - y) < 60, wait = held ? 0 : 120, dur = held ? 150 : 230 + Math.min(330, d*.95), e = disc[L.from], n = L.jump.length;
      Object.assign(clean(e), { on: true, c: r.c, s: 1, z: held ? 0 : 38, glow: .5 }); if (!held) e.come = { t0: t, dur: 130, z: 38 }; else S.onland?.('put', 0);
      r.cell = L.to; r.come = null; r.go = { fx: r.x, fy: r.y, fz: r.z, tx: x, ty: y, t0: t + wait, dur, lift: held ? 0 : n ? 30 : 17, say: 'halo', pass: true }; const from = held ? t + 30 : t + wait;
      L.jump.forEach((k, i) => { const [a, b] = at(k), f = Math.hypot(a - x0, b - y0)/d, q = disc[k]; clean(q); Object.assign(q, { on: true, s: 1, ax: Math.atan2(y - y0, x - x0) + Math.PI/2, to: g.b[k] - 1, flip: { t0: from + (held ? i*75 : when(f)*dur + 10), dur: 360, i } }); });
      const last = n ? disc[L.jump[n - 1]].flip.t0 + 360 : 0; hold = Math.max(t + wait + dur, last) + 90; ray(L.from, L.to, r.c, from, dur, true);
    } else if (one) {
      const t0 = Math.max(t, rowsAt ? rowsAt + 260 : 0, hold), r = by.get(L.ring); L.row.forEach((k, i) => { const q = disc[k]; if (q.flip) q.c = q.to; q.turn = 0; q.flip = q.come = null; q.on = false; q.out = { t0: t0 + i*55 }; });
      const slot = Math.max(0, Math.min(2, g.out[r.c] - 1)), [x, y] = slotAt(r.c, slot, g); r.cell = -1; r.slot = slot; r.go = { fx: r.x, fy: r.y, fz: r.z, tx: x, ty: y, tz: FLOOR, t0: t0 + 430, dur: 760, lift: 64, say: 'won', ring: true, late: true }; ray(L.row[0], L.row[4], r.c, t0, 260, false); hold = t0 + 1190; S.onland?.('rise', 0);
    } else if (!prev || g.b !== prev.b || g.goal !== prev.goal || g.flip !== prev.flip || g.near !== prev.near) {
      hold = 0; rays = [];
      for (let k = 0; k < N; k++) { const d = disc[k], v = g.b[k]; if (v === 1 || v === 2) { if (d.on && d.flip) { d.c = d.to; d.flip = null; d.turn = 0; } if (!d.on || S.still) { clean(d); d.s = S.still ? 1 : 0; } if (d.c !== v - 1) d.c = v - 1; d.on = true; d.z = 0; d.come = null; d.out = null; } else { d.on = false; d.out = null; d.come = null; if (d.flip) { d.c = d.to; d.flip = null; d.turn = 0; } } }
      for (const c of [0, 1]) {
        const now = CELLS.filter(k => g.b[k] === 3 + c), mine = ring.filter(r => r.c === c), stay = mine.filter(r => now.includes(r.cell)), rest = mine.filter(r => !stay.includes(r)), out = g.out[c]; for (const r of stay) { if (r.go && fast) { r.go = null; } r.slot = -1; }
        for (const k of now.filter(k => !stay.some(r => r.cell === k))) {
          const [x, y] = at(k); rest.sort((a, b) => (a.cell < 0) - (b.cell < 0) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)); const r = rest.shift(), stood = r.cell >= 0 && r.s > .5; r.cell = k; r.slot = -1; r.come = null;
          if (stood && !S.still && !fast) r.go = { fx: r.x, fy: r.y, fz: r.z, tx: x, ty: y, t0: t, dur: calm ? 620 : 320, lift: 22 }; else Object.assign(r, { go: null, x, y, z: REST, s: S.still ? 1 : 0, come: S.still ? null : t + (calm ? Math.hypot(x, y)*1.1 : 0) });
        }
        const kept = rest.filter(r => r.slot >= 0 && r.slot < out); rest.filter(r => !kept.includes(r)).forEach(r => { let i = 0; while (kept.some(q => q.slot === i)) i++; r.cell = -1; r.go = null; if (i < out) { r.slot = i; r.s = S.still ? 1 : 0; r.come = S.still ? null : t + 160; kept.push(r); } else { r.slot = -1; r.come = null; r.gone = true; } });
        for (const r of kept) if (!r.go) { const [x, y] = slotAt(c, r.slot, g); r.x = x; r.y = y; r.z = FLOOR; }
      }
    }
    const rows = g.rows || [], fresh = rows.length && !(prev?.rows || []).length; if (fresh) { rowsAt = one && L.k === 'move' ? hold : t; said = !one; } if (!rows.length && !(one && L.k === 'take')) rowsAt = 0;
    for (const w of want) w.fill(0); if (L && L.k === 'move') { want[L.to][2] = 1; want[L.to][3] = g.b[L.to] >= 3 ? g.b[L.to] - 3 : 0; want[L.from][2] = .6; want[L.from][3] = want[L.to][3]; } else if (L && L.k === 'put') { want[L.to][2] = 1; want[L.to][3] = (g.b[L.to] || 3) - 3; }
    if ((g.marks || []).length && !(prev?.marks || []).length) dotsAt = one ? hold : t; for (const k of g.marks || []) { want[k][0] = 1; want[k][1] = k === g.hot ? 1 : 0; want[k][3] = g.turn; }
    for (let k = 0; k < N; k++) { disc[k].wrim = (g.hits || []).includes(k) ? 1 : 0; disc[k].wglow = rows.includes(k) ? 1 : 0; } for (const r of ring) { r.wrim = r.cell >= 0 && (r.cell === g.sel || (g.picks || []).includes(r.cell)) ? r.cell === g.sel ? 1 : .6 : 0; r.wup = r.cell >= 0 && r.cell === g.sel ? 1 : 0; }
    const aim = g.sel >= 0 && g.hot >= 0 && !(g.picks || []).length ? [g.sel, g.hot] : null, now = rays.find(r => r.aim); if (now && (!aim || now.b !== aim[1] || now.a0 !== aim[0])) { now.aim = false; now.till = t; } if (aim && !rays.some(r => r.aim)) { const r = ray(aim[0], aim[1], g.turn, t, 130, false); r.aim = true; r.a0 = aim[0]; r.b = aim[1]; r.till = 1e12; }
    const win = g.win; if (win != null && (!prev || prev.win !== win)) for (const r of ring) r.hop = r.cell >= 0 && r.c === win ? Math.max(t, hold) + 200 + Math.hypot(r.x, r.y)*1.3 : 0;
  }
  function ray(a, b, c, t0, dur, stay) { const r = { p: [...at(a), ...at(b)], c, t0, dur, till: t0 + dur + 80, k: 0, stay }; rays.push(r); if (rays.length > 4) rays.shift(); return r; }

  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/70), k2 = S.still ? 1 : 1 - Math.exp(-dt/220), kd = S.still ? 1 : 1 - Math.exp(-dt/28), go = (v, to, k = k1) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return v + d*k; }, w = st?.win, dimOf = c => w == null || w === -1 ? 1 : w === c ? 1.15 : .42, lit = t >= rowsAt;
    if (st?.rows?.length && !lit) busy = true; if (rowsAt && lit && !said) { said = true; S.onland?.('five', 0); }
    for (const d of disc) {
      if (d.come) { busy = true; const u = Math.min(1, (t - d.come.t0)/d.come.dur); d.z = d.come.z*(1 - Math.pow(Math.max(0, u), 1.8)); if (u >= 1) { d.come = null; d.z = 0; S.onland?.('put', 0); } }
      else if (d.flip) { busy = true; const u = Math.min(1, (t - d.flip.t0)/d.flip.dur); if (u > 0) { if (!d.flip.said) { d.flip.said = true; S.onland?.('turn', d.flip.i + 1); } d.turn = Math.PI*ease(Math.min(1, u/.9)); d.z = 21*Math.pow(Math.sin(Math.PI*Math.min(1, u)), .75); d.glow = Math.max(d.glow, Math.sin(Math.PI*u)*.35); } if (u >= 1) { d.flip = null; d.c = d.to; d.turn = 0; d.z = 0; } }
      else if (d.out) { busy = true; const u = (t - d.out.t0)/620; if (u > 0) { d.z = 34*(1 - Math.pow(1 - Math.min(1, u/.75), 3)); d.glow = Math.min(2.2, 1 + 2*u); d.s = u < .55 ? 1 : Math.max(0, 1 - Math.pow((u - .55)/.45, 1.6)); } if (u >= 1 || S.still) { d.out = null; d.s = 0; d.z = 0; } }
      else { d.s = go(d.s, d.on ? 1 : 0); if (!d.on && d.s < .02) d.s = 0; if (d.z) d.z = go(d.z, 0); }
      if (!d.out) d.glow = go(d.glow, d.wglow && lit ? .8 : 0, k2); d.rim = go(d.rim, d.wrim || 0); d.dim = go(d.dim, dimOf(d.c), k2);
    }
    for (const r of ring) {
      const drag = st?.drag && r.cell >= 0 && r.cell === st.sel ? st.drag : null;
      if (r.come != null) { busy = true; const u = Math.min(1, (t - r.come)/300); if (u >= 0) { r.gone = false; r.s = Math.min(1, u*2.4); r.z = (r.slot >= 0 ? FLOOR : REST) + (1 - u*u)*36; if (u >= 1) { r.come = null; r.s = 1; } } }
      else if (r.go) {
        const g = r.go, u = Math.max(0, Math.min(1, (t - g.t0)/g.dur)), e = g.late ? rush(u) : ease(u), z1 = g.tz ?? REST; busy = true; r.gone = false;
        if (u > 0 || !g.late) { const up = Math.min(1, u/.32), down = Math.max(0, (u - .66)/.34); r.x = g.fx + (g.tx - g.fx)*e; r.y = g.fy + (g.ty - g.fy)*e; const peak = Math.max(g.fz, REST + g.lift), a = g.fz + (peak - g.fz)*Math.sin(Math.PI/2*up); r.z = a + (z1 - a)*down*down; r.glow = Math.max(r.glow, g.late ? .8*Math.sin(Math.PI*u) : 0); }
        if (u >= 1) { r.go = null; r.x = g.tx; r.y = g.ty; r.z = z1; r.up = 0; if (g.say) S.onland?.(g.say, 0); if (g.ring) S.ring({ x: g.tx*.72, y: g.ty*.72, c: r.c, size: 420, amp: 1, dur: 1500 }); else if (g.pass) S.ring({ x: r.x, y: r.y, c: r.c, size: 150, amp: .45, dur: 800 }); }
      } else if (r.cell >= 0) {
        const [x, y] = at(r.cell); r.gone = false; r.s = go(r.s, 1); r.up = go(r.up, drag ? 1.7 : r.wup || 0); r.x = go(r.x, drag ? drag.x : x, drag ? kd : k1); r.y = go(r.y, drag ? drag.y : y, drag ? kd : k1); r.z = REST + 9*r.up;
        if (r.hop) { const v = (t - r.hop)/460; busy = true; if (v >= 1 || S.still) r.hop = 0; else if (v > 0) r.z += Math.sin(Math.PI*v)*28; }
      } else if (r.slot < 0) r.s = go(r.s, 0);
      r.rim = go(r.rim, (r.wrim || 0)*(lit ? 1 : 0)); if (!r.go) r.glow = go(r.glow, w != null && w === r.c ? .22 : 0, k2); r.dim = go(r.dim, r.slot >= 0 ? 1 : dimOf(r.c), k2);
    }
    pool = go(pool, w != null && w >= 0 && t >= hold ? 1 : 0, S.still ? 1 : 1 - Math.exp(-dt/700));
    const wait = t < dotsAt; if (wait && st?.marks?.length) busy = true; want.forEach((v, k) => { const p = point[k]; if (v[0] || v[2]) p[3] = v[3]; p[0] = go(p[0], wait ? 0 : v[0]); p[1] = go(p[1], v[1]); p[2] = go(p[2], t < hold - 90 ? 0 : v[2], k2); if (v[2] && t < hold - 90) busy = true; });
    for (const r of rays) { const on = t < r.till; if (on && !r.aim) busy = true; r.k = go(r.k, t < r.t0 ? 0 : on ? r.aim ? .75 : .9 : 0, on ? k1 : 1 - Math.exp(-dt/300)); r.far = Math.min(1, Math.max(0, (t - r.t0)/r.dur)); if (r.stay) r.far = ease(r.far); if (r.far < 1) busy = true; } rays = rays.filter(r => t < r.till || r.k > .01);
    return busy;
  }
  function fill(data) {
    data.fill(0); let high = 0, top = 9;
    for (const k of CELLS) { const d = disc[k]; if (d.s > .01) { high = Math.max(high, d.z + MH*.5 + (d.turn ? Math.abs(Math.sin(d.turn))*MR + MH*.5 : MH*.5) + .2); data.set([d.z, d.s, d.turn, d.c], k*4); data.set([d.ax, d.glow, d.rim, d.dim], (N + k)*4); } data.set(point[k], (2*N + k)*4); }
    ring.forEach((r, i) => { const s = r.gone && r.cell < 0 && r.slot < 0 && r.s < .02 ? 0 : r.s; data.set([r.x, r.y, r.z, s], (3*N + i)*4); data.set([r.c, r.rim, r.glow, r.dim], (4*N + i)*4); if (s > .01) top = Math.max(top, r.z + 5); });
    rays.slice(0, 4).forEach((r, i) => { data.set(r.p, (3*N + 10 + i)*4); data.set([r.k, r.c, r.far, 0], (4*N + 10 + i)*4); }); data.set([high, st?.goal || 0, ((st?.near ?? 0) === 1) !== !!st?.flip ? 1 : 0, 0], 120*4); return Math.max(top, high + .5);
  }
  const boxes = (d, put) => { for (let i = 0; i < 10; i++) { const k = (3*N + i)*4; if (d[k + 3] > .01) put(i, d[k], d[k + 1], 23*d[k + 3], d[k + 2] - 4, d[k + 2] + 4); } };
  function reach(a, b, add) {
    const differ = k => { for (let e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (const k of CELLS) { const [x, y] = at(k); if (differ(k*4) || differ((N + k)*4) || differ((5*N + k)*4)) add(x, y, 74, Math.max(a[k*4], b[k*4]) + 20); if (differ((2*N + k)*4)) add(x, y, 52); }
    for (let i = 0; i < 10; i++) if (differ((3*N + i)*4) || differ((4*N + i)*4)) for (const d of [a, b]) { const k = (3*N + i)*4; if (d[k + 3] > .01) add(d[k], d[k + 1], 96, d[k + 2] + 5); }
    for (let i = 10; i < 14; i++) if (differ((3*N + i)*4) || differ((4*N + i)*4)) for (const d of [a, b]) { const k = (3*N + i)*4; if (d[(4*N + i)*4] > .004) add((d[k] + d[k + 2])/2, (d[k + 1] + d[k + 3])/2, Math.max(Math.abs(d[k] - d[k + 2]), Math.abs(d[k + 1] - d[k + 3]))/2 + 26); }
  }
  window.YinshScene = { glsl: { both, view, grid: false }, n: N, rows: 6, loose: { most: 4.5, carry: true, each(put) { for (const k of CELLS) if (disc[k].s > .5) put(k, ...at(k), MR); ring.forEach((r, i) => { if (r.s > .5 && r.cell >= 0) put(1000 + i, r.x, r.y, R); }); }, set(d, k, x, y) { const p = (k < 1000 ? 5*N + k : 3*N + k - 1000)*4; d[p] += x; d[p + 1] += y; } }, apply, step, fill, boxes, reach, pace: 1250, lobby: { roll: -.3, zoom: 1 }, sky: { frag: heaven, mood: () => [pool, (st?.win === 1 ? 1 : 0) + ((((st?.near ?? 0) === 1) !== !!st?.flip) ? 2 : 0)] }, at, cellAt, CELLS, PITCH, COL, slotAt };
})();
