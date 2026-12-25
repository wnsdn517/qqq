// What stands on the Pentago table (see stage-scene.js): a machined thing. Four plates of anodised titanium, whose blue goes over into violet and teal as
// they turn, lie flush in a dark case; the light of whoever is to move comes out of the seams between them. Glass marbles sit in their hollows.
// A plate that is turned comes up out of its well, goes round over its neighbours, hangs for a breath and drops back with a clunk; the marbles ride along.
// Far below thin rings of metal make their own quarter turns, one after another.
//   state: {b: [36] -1 | colour, pend: the cell of a marble laid but not yet played | -1, last: {cell, q, dir: 1 clockwise | -1, still: the plate was not turned, c} | null,
//           grip: {q, ang} | null: a plate under the finger, hot: cell | -1, line: [cells] | null, danger: is somebody one turn from winning, made, turn, win, settle}
//   a cell is row * 6 + column, plate q = 2 * (lower half) + (right half)
(() => {
  'use strict';
  const N = 64, P = 80, HQ = 122, Q = 126, R = 29.5, SEAT = 12.5, THICK = 26, UP = 64, MAX = 40;
  const both = `
const float PIT = ${P}., HQ = ${HQ}., Q = ${Q}., R = ${R}, THICK = ${THICK}.;
// D(i, 0) = marble i: x y z size | D(i, 1) = colour, light, how it is turned, how high over its plate
// D(48 + q, 0) = plate q: angle, lift, light on its rim, colour of that light | D(52, 0) = the hollow under the finger: x y strength colour | D(53, 0) = how many sparks, whose light is in the seams, how strong
// D(54, 0) = the row that won: from .. to | D(54, 1) = strength, colour, how far it has run | D(i, 2) = a spark: x y z size | D(i, 3) = strength, kind
vec2 mid(int q){ return vec2((q & 1) != 0 ? Q : -Q, q > 1 ? Q : -Q); }
float slabSd(vec2 p){ return box2(p, vec2(262.), 34.); }
float wellSd(vec2 p){ return box2(abs(p) - Q, vec2(HQ + 3.), 27.); }
vec2 turn(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(c*v.x + s*v.y, -s*v.x + c*v.y); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z;
  for (int i = 0; i < ${MAX}; i++) {
    vec4 q = D(i, 0); if (q.w < .05) continue; vec4 k = D(i, 1); vec2 d = p - q.xy; float d2 = dot(d, d), up = max(k.w, 0.); if (d2 > 26000.) continue;
    s[k.x > .5 ? 1 : 0] += k.y*(exp(-d2/1300.)*.40 + exp(-d2/6000.)*.10)*q.w; vec2 f = d - dn*(up + 13.); float far = length(f - dn*clamp(dot(f, dn)/dot(dn, dn), -9., 14.));
    s.z *= mix(1., mix(.26, 1., smoothstep(.72 - up*.004, 1.12 + up*.006, far/(R*q.w))), q.w); s.w *= 1. - .42*exp(-max(length(d) - 20., 0.)/6.)*exp(-up/16.)*q.w;
  }
  for (int q = 0; q < 4; q++) { vec4 a = D(48 + q, 0); if (a.y < 1.) continue; float f = box2(turn(p - mid(q) - dn*a.y, a.x), vec2(HQ), 26.), w = 3. + a.y*.35; s.z = min(s.z, mix(.30, 1., smoothstep(-w, w, f))); s.w *= mix(.72, 1., smoothstep(-30., 24., f)); }
  return s;
}
`;
  const view = `
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; float s = wellSd(A.xy); vec2 e = vec2(.6, 0.);
  if (s > 0.) { float o = slabSd(A.xy); h.t = t0; h.m = 11; vec2 g = vec2(0.); if (s < 5.) g -= vec2(wellSd(A.xy + e.xy) - s, wellSd(A.xy + e.yx) - s)/e.x*smoothstep(5., 0., s); if (o > -7.) g += vec2(slabSd(A.xy + e.xy) - o, slabSd(A.xy + e.yx) - o)/e.x*smoothstep(-7., 0., o); h.n = normalize(vec3(g*.9, 1.)); return; }
  float t1 = -(ro.z + THICK + 6.)/rd.z, t = t0, k = length(rd.xy); for (int i = 0; i < 9; i++) { s = -wellSd((ro + rd*t).xy); if (s < .4 || t > t1) break; t += s/max(k, .05); }
  if (t < t1) { h.t = t; h.m = 13; vec2 p = (ro + rd*t).xy; s = wellSd(p); h.n = -normalize(vec3(wellSd(p + e.xy) - s, wellSd(p + e.yx) - s, 0.)); } else { h.t = t1; h.m = 14; h.n = vec3(0, 0, 1); }
}
// a plate: a box with round corners and a bevelled rim, in its own turned frame
void plate(int q, vec3 ro, vec3 rd, inout Hit h){
  vec4 a = D(48 + q, 0); vec3 o = ro - vec3(mid(q), a.y - THICK*.5), d = rd; o.xy = turn(o.xy, a.x); d.xy = turn(d.xy, a.x); d += vec3(lessThan(abs(d), vec3(1e-5)))*1e-5;
  vec3 b = vec3(HQ, HQ, THICK*.5), k = 1./d, u = -o*k - abs(k)*b, v = -o*k + abs(k)*b; float t0 = max(max(u.x, u.y), u.z), t1 = min(min(v.x, v.y), v.z), r = 26.; if (t0 >= t1 || t0 < 0. || t0 > h.t) return;
  vec3 p = o + d*t0, n; bool top = u.z >= max(u.x, u.y); vec2 l = abs(p.xy) - HQ + r;
  if (min(l.x, l.y) > 0. && length(l) > r + .02) { vec2 c = sign(p.xy)*(HQ - r), w = o.xy - c; float A = dot(d.xy, d.xy), B = dot(w, d.xy), K = B*B - A*(dot(w, w) - r*r); if (K < 0.) return; float t2 = (-B - sqrt(K))/A; if (t2 < t0 || t2 > t1 || t2 > h.t) return; t0 = t2; p = o + d*t0; top = false; l = abs(p.xy) - HQ + r; }
  vec2 g = sign(p.xy)*(min(l.x, l.y) > 0. ? normalize(l) : l.x > l.y ? vec2(1, 0) : vec2(0, 1)); float s = box2(p.xy, vec2(HQ), r);
  n = top ? normalize(vec3(g*smoothstep(-5., 0., s)*1.1, 1.)) : normalize(vec3(g, smoothstep(6., 13., p.z)*.7)); n.xy = turn(n.xy, -a.x); h.t = t0; h.m = 21; h.n = n; h.a = vec4(p.xy, float(q), top ? 1. : 0.); h.b = vec4(a.yzw, s);
}
void ball(int i, vec3 ro, vec3 rd, inout Hit h){
  vec4 q = D(i, 0); if (q.w < .05) return; float r = R*q.w; vec3 o = ro - q.xyz; float b = dot(o, rd), k = b*b - dot(o, o) + r*r; if (k < 0.) return; float t = -b - sqrt(k); if (t < 0. || t > h.t) return;
  vec4 a = D(i, 1); h.t = t; h.n = (o + rd*t)/r; h.m = 22; h.a = a; h.b = vec4(i, q.z, r, 0);
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (h.m == 1) h.m = 31; if (h.m == 2 || h.m == 0) { h.m = 30; h.t = 1e5; }
  if (rd.z > -.001) return; for (int q = 0; q < 4; q++) plate(q, ro, rd, h);
  uint m = near(); while (m != 0u) { int i = low(m); ball(i, ro, rd, h); if (i < ${MAX - 32}) ball(i + 32, ro, rd, h); }
}
const vec3 ALLOY = vec3(.132, .142, .165), STEEL = vec3(.030, .034, .043), PALE = vec3(.52, .545, .59);
vec3 alloy(){ return mix(vec3(.300, .345, .560), vec3(.052, .058, .112), uDark); }
// the colours of an oxide skin: blue, violet, rose, teal
vec3 oxide(float t){ t = fract(t)*4.; vec3 a = vec3(.05, .20, 1.), b = vec3(.42, .10, .95), c = vec3(.88, .22, .66), d = vec3(.02, .62, .74); return t < 1. ? mix(a, b, smoothstep(0., 1., t)) : t < 2. ? mix(b, c, smoothstep(1., 2., t)) : t < 3. ? mix(c, d, smoothstep(2., 3., t)) : mix(d, a, smoothstep(3., 4., t)); }
vec3 seamC(){ return uPal[D(53, 0).y > .5 ? 1 : 0]*D(53, 0).z; }
vec3 metal(){ return mix(PALE, STEEL, uDark); }
// how a brushed metal shines: a streak across the way it was brushed
float brushed(vec3 rd, vec3 N, vec3 T, float k){ vec3 H = normalize(uKey - rd); float a = dot(T, H); return pow(max(1. - a*a, 0.), k)*max(dot(N, uKey), 0.); }
// the glow that marbles throw on a face at z over the table
vec3 thrown(vec3 P, float lift){ return lift > 4. ? vec3(0.) : shine(P.xy); }
vec3 steel(vec3 P, vec3 rd, vec3 N){
  vec4 L = lm(P.xy); float n = noise(P.xy*1.9), s = wellSd(P.xy), o = -slabSd(P.xy); vec3 base = metal()*(.95 + .08*n), lit = shine(P.xy);
  vec3 col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + lit*mix(1.2, 3.8, uDark)*L.w) + (base + .012)*cLamp*pow(max(dot(reflect(rd, N), uKey), 0.), 14.)*L.z*.9; col += shine(P.xy + reflect(rd, N).xy*10.)*mix(.05, .10, uDark);
  col += seamC()*(exp(-s/2.2)*.9 + exp(-s/13.)*.13)*mix(.55, 1., uDark); return col + waves(P.xy, N.xy, smoothstep(5., 0., s)*.8 + smoothstep(7., 0., o)*.5, false);
}
// the turntable under a plate, seen when the plate is up
vec3 well(vec3 P, int q, float ang, float up){
  vec2 p = turn(P.xy - mid(q), -ang); float r = length(p), a = atan(p.y, p.x), ring = smoothstep(1., -1., abs(r - 96.) - 7.), thin = smoothstep(1., -1., abs(r - 78.) - 1.), hub = smoothstep(1., -1., r - 34.), tick = smoothstep(1., -1., abs(r - 96.) - 4.)*smoothstep(.93, .96, cos(a*4.)), open = smoothstep(2., 50., up);
  vec3 col = mix(metal()*.45, alloy()*.75, max(ring, hub)); col = mix(col, alloy()*1.3, thin); return col*(amb()*.8 + cLamp*.9)*mix(.14, .9, open) + seamC()*.35 + uPal[D(48 + q, 0).w > .5 ? 1 : 0]*open*(.10 + 1.5*ring + 2.2*thin + .8*hub + 2.*tick + .8*exp(-r*r/5200.))*mix(.55, 1., uDark);
}
vec3 plateTop(vec3 P, vec3 rd, Hit h){
  int q = int(h.a.z + .5); float ang = D(48 + q, 0).x, lift = h.b.x; vec2 p = h.a.xy, c = clamp(floor(p/PIT + 1.5), 0., 2.) - 1., l = p - c*PIT; float r = length(l), px = max(fwidth(p.x), .15);
  vec4 L = lm(P.xy); if (lift > 4.) { float k = smoothstep(4., 30., lift); L.z = mix(L.z, 1., k); L.w = mix(L.w, 1., k); }
  // satin metal, finely brushed one way, so that its sheen goes over as the plate turns; the hollows are polished
  float fine = (noise(vec2(p.x*.035, p.y*2.6)) - .5)*smoothstep(1.5, .6, px), bowl = smoothstep(27.6, 26.2, r), lip = smoothstep(31., 28.2, r)*(1. - bowl); vec2 dirl = l/max(r, 1.), ln = mix(vec2(0., fine*.05) - dirl*lip*.55, -l/26.*.92, bowl);
  vec3 N = normalize(h.n + vec3(turn(ln, -ang), 0.)), T = vec3(turn(vec2(1, 0), -ang), 0.), base = alloy()*(1. + .10*fine)*mix(1., .62, bowl), lit = thrown(P, lift);
  // the skin: its colour depends on how the brushing lies to the lamp and the eye, and drifts a little across the plate
  vec3 hv = normalize(uKey - rd); float slant = dot(T, hv), film1 = slant*.95 + p.x*.00072 + p.y*.00045 + float(q)*.045 + .06 + lift*.0016, sheen = (.40 + .60*pow(max(1. - slant*slant*1.6, 0.), 3.))*(1. - bowl*.55); vec3 skin = oxide(film1);
  float ao = mix(1., mix(.40, .86, smoothstep(2., 26., r)), bowl), mk = smoothstep(.7, -.7, length(p - vec2(HQ - 11., 11. - HQ)) - 3.2);      // a small light at one corner, so that a turn can be told
  vec3 col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w*.85 + lit*mix(1.6, 7., uDark)*L.w)*ao; col = mix(col, col*.55 + skin*(amb()*.55 + cLamp*max(dot(N, uKey), 0.)*L.z*.75)*L.w*ao*mix(.80, .52, uDark), sheen*mix(.62, .92, uDark)*(1. + .25*fine));
  col += (base*1.2 + .015)*cLamp*L.z*L.w*(brushed(rd, h.n, T, 3.)*(1. - bowl)*mix(.10, .42, uDark) + pow(max(dot(reflect(rd, N), uKey), 0.), mix(10., 30., bowl))*mix(.5, 1.3, uDark)); col += skin*lip*(cLamp*.30*L.z + .05)*mix(.5, 1., uDark); col = mix(col, vec3(.86, .93, 1.), mk);
  if (lift < 4.) col += seamC()*exp(h.b.w/3.2)*.5*mix(.4, 1., uDark);
  vec4 H = D(52, 0); if (H.z > .01 && lift < 4.) { float d = length(P.xy - H.xy); vec3 C = uPal[H.w > .5 ? 1 : 0]; col = mix(mix(col, C*.8, H.z*smoothstep(27., 24., d)*.55), col + C*H.z*(exp(-d*d/420.)*.45 + exp(-pow((d - 28.)/1.6, 2.))*.9), uDark); }
  if (h.b.y > .01) col += uPal[h.b.z > .5 ? 1 : 0]*h.b.y*smoothstep(6., 0., -h.b.w)*mix(.5, 1.3, uDark);
  vec4 W = D(54, 0), w = D(54, 1); if (w.x > .01) { vec2 u = W.zw - W.xy; float len = length(u); u /= len; float x = dot(P.xy - W.xy, u), d = abs(dot(P.xy - W.xy, vec2(-u.y, u.x))), on = step(-20., x)*smoothstep(w.z*len + 14., w.z*len - 10., x); col += uPal[w.y > .5 ? 1 : 0]*w.x*on*(exp(-d*d/170.)*.45 + exp(-d*d/1400.)*.12)*mix(.6, 1., uDark); }
  return col + (lift > 4. ? vec3(0.) : waves(P.xy, turn(dirl, -ang), lip*.9 + .08, false));
}
// a cat's eye: clear glass, a bent ribbon of colour in the middle of it, and the lamp gathered at its far side
vec3 glass(vec3 P, vec3 rd, Hit h){
  bool one = h.a.x < .5; vec3 N = h.n, C = uPal[one ? 0 : 1]; float on = h.a.y, f = clamp(dot(N, -rd), 0., 1.); vec3 rr = refract(rd, N, 1./1.5), q = N + rr*max(-dot(N, rr), 0.), v = q; v.xy = turn(v.xy, h.a.z); float id = h.b.x;
  float tw = v.y + .34*sin(v.x*2.6 + id) + .22*v.z*sin(id*2.1), rib = exp(-tw*tw*mix(26., 15., f)), rib2 = exp(-pow(tw - .30, 2.)*60.)*.6, wisp = noise(v.xy*5. + id*3.)*.6 + noise(v.xz*9. + id)*.4;
  vec3 deep = one ? pow(C, vec3(1.35))*.85 : C*vec3(.98, 1., 1.)*1.15, inner = one ? mix(C, vec3(1., .90, .62), .50)*1.15 : mix(vec3(.55, .66, .80), C, .35);
  float gather = pow(max(dot(normalize(rr + N*.15), -uKey), 0.), 5.), dif = max(dot(N, uKey), 0.); vec3 body = deep*(amb()*1.0 + cLamp*(.18 + .30*dif + 1.15*gather))*(.80 + .35*wisp); body = mix(body, inner*(amb()*.8 + cLamp*(.35 + .55*gather + .25*dif)), clamp(rib*.85 + rib2*.55, 0., 1.)*smoothstep(.05, .55, f)*(one ? .85 : .70));
  body += C*on*(.16 + .95*pow(f, 2.5))*mix(.35, 1., uDark) + inner*on*on*rib*.5*uDark; body += alloy()*(amb() + cLamp*.4)*mix(.30, 1.1, uDark)*pow(1. - f, 2.2)*smoothstep(.2, -.7, N.z)*.8;
  vec3 R1 = reflect(rd, N); float s = max(dot(R1, uKey), 0.); body *= .55 + .45*smoothstep(-.75, .15, N.z); body += cLamp*(pow(s, 420.)*2.6 + pow(s, 26.)*.09); vec2 win = R1.xy/max(R1.z, .2) - vec2(-.9, .55); body += mix(.32, .10, uDark)*smoothstep(.34, .24, max(abs(win.x), abs(win.y)))*step(.2, R1.z)*uOn.z;
  return body + mix(vec3(.75, .80, .86), vec3(.17, .19, .23), uDark)*pow(1. - f, 4.)*.45;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; if (h.m == 30) { gA = 0.; return vec3(0.); } if (h.m == 11) return steel(P, rd, h.n); int q = (P.x > 0. ? 1 : 0) + (P.y > 0. ? 2 : 0); vec4 a = D(48 + q, 0);
  if (h.m == 13) return seamC()*mix(.5, 1.1, uDark)*smoothstep(-34., -2., P.z) + metal()*.55*(amb()*.6 + cLamp*max(dot(h.n, uKey), 0.)*.8)*mix(.25, 1., smoothstep(0., 40., a.y))*smoothstep(-40., 2., P.z);
  if (h.m == 14) return well(P, q, a.x, a.y);
  if (h.m == 31) { float band = smoothstep(1.0, .3, abs(P.z + 7.)); vec3 base = mix(metal(), alloy()*1.2, band); return base*(amb()*.8 + cLamp*max(dot(h.n, uKey), 0.)*1.1 + seats(P.xy, 150.)*mix(.2, 1.4, uDark))*mix(.45, 1., smoothstep(-30., -2., P.z)); }
  if (h.m == 22) return glass(P, rd, h); if (h.a.w > .5) return plateTop(P, rd, h);
  return alloy()*(amb()*.85 + cLamp*max(dot(h.n, uKey), 0.)*1.25);
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); int n = int(D(53, 0).x + .5); for (int i = 0; i < n; i++) { vec4 q = D(i, 2), k = D(i, 3); vec3 d = q.xyz - ro; float t = min(dot(d, rd), T + q.w*.5), b = dot(d - rd*t, d - rd*t)/(q.w*q.w); if (b < 9.) s += k.x*(k.y < .5 ? vec3(.62, .78, 1.) : k.y < 1.5 ? vec3(1.) : uPal[int(k.y) - 2])*(exp(-b*2.)*.8 + exp(-b*.5)*.12); }
  // light wells up from under a plate that is raised
  for (int q = 0; q < 4; q++) { vec4 a = D(48 + q, 0); if (a.y < 2.) continue; vec3 d = vec3(mid(q), 2.) - ro; float t = min(dot(d, rd), T + 30.), b = dot(d - rd*t, d - rd*t); s += uPal[a.w > .5 ? 1 : 0]*smoothstep(0., 50., a.y)*exp(-b/8000.)*.24; }
  s *= mix(.45, 1., uDark); return s*s/(s + .07);      // a faint glow ends softly over the depth
}
`;
  // the depth below: thin rings round one far point and another, that make a quarter turn now and then, one after the other
  const sky = `
float ring(vec2 p, float r, float w, float cut, float a, float soft){ float l = length(p), t = abs(mod(atan(p.y, p.x) + a + 3.14159, 6.28318) - 3.14159); return smoothstep(soft, -soft, abs(l - r) - w)*smoothstep(-soft, soft, (t - cut)*l); }
vec3 oxide2(float t){ t = fract(t)*3.; vec3 a = vec3(.10, .30, 1.), b = vec3(.50, .16, 1.), d = vec3(.04, .70, .80); return t < 1. ? mix(a, b, t) : t < 2. ? mix(b, d, t - 1.) : mix(d, a, t - 2.); }
float quarter(float t, float wait){ float f = t/wait; return (floor(f) + smoothstep(0., .30, fract(f)))*1.5708; }
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.10); vec3 sum = vec3(0.), pal = uPal[uPool.y > .5 ? 1 : 0]; float see = 1.;
  for (int k = 0; k < 3; k++) {
    float fk = float(k), z = -190. - 260.*fk, soft = 2.5 + 5.*fk; vec2 q = (ro + rd*((z - ro.z)/dz)).xy, A = vec2(150. - 260.*fk, -90. + 210.*fk*(fk - 1.4)); vec2 p = q - A; float r = exp(-dot(q, q)/900000.), g = 0.;
    vec3 glow = vec3(0.);
    for (int i = 0; i < 4; i++) {
      float fi = float(i), R0 = (130. + 118.*fi)*(1. + .28*fk), sgn = mod(fi + fk, 2.) < .5 ? 1. : -1., cut = .34 + .16*fi, a = quarter(uT + fi*2.3 + fk*3.1, 7.4)*sgn + fi*1.9, m = ring(p, R0, 13. - 2.5*fi, cut, a, soft); g = max(g, m*(1. - .13*fi));
      float from = mod((atan(p.y, p.x) + a - cut)*1. + 12.56637, 6.28318), tail = exp(-from*1.15); vec3 hue = oxide2(fi*.21 + fk*.17 + uT*.012); glow += hue*m*tail*(1.5 - .22*fi); vec2 e = vec2(cos(-a + cut), sin(-a + cut))*R0; glow += hue*exp(-dot(p - e, p - e)/(420. + 700.*fk))*1.1;
    }
    float lit = .55 + .45*dot(normalize(p + .01), vec2(-.63, -.78)); vec3 c = mix(vec3(.60, .64, .76), vec3(.034, .038, .066), uDark)*mix(1., .5 + lit, uDark);
    sum += see*(g*c*mix(1., .4 + .8*r, uDark) + glow*mix(.16, .20, uDark)*(.35 + .75*r)*(1. - .22*fk) + pal*uPool.x*r*g*mix(.10, .06, uDark)); see *= 1. - g*.9;
    float haze = mix(.20, .16, uDark); sum += see*haze*(mix(vec3(.80, .83, .92), vec3(.0068, .0074, .0160), uDark) + pal*uPool.x*r*mix(.16, .10, uDark)); see *= 1. - haze;
  }
  return (sum + see*mix(vec3(.68, .72, .84), vec3(.0018, .0018, .0048), uDark))*(1. - .30*uHush*uDark);
}`;

  const at = k => { const r = Math.floor(k/6), c = k % 6; return [(c > 2 ? Q : -Q) + (c % 3 - 1)*P, (r > 2 ? Q : -Q) + (r % 3 - 1)*P]; }, plateOf = k => (Math.floor(k/6) > 2 ? 2 : 0) + (k % 6 > 2 ? 1 : 0), hub = q => [q & 1 ? Q : -Q, q > 1 ? Q : -Q];
  // where a cell goes when its plate makes a quarter turn
  const round = (k, dir) => { const r = Math.floor(k/6), c = k % 6, R0 = r > 2 ? 3 : 0, C0 = c > 2 ? 3 : 0, i = r - R0, j = c - C0; return dir > 0 ? (R0 + j)*6 + C0 + 2 - i : (R0 + 2 - j)*6 + C0 + i; };
  const rnd = (a, b) => a + Math.random()*(b - a), cl = v => Math.max(0, Math.min(1, v)), sm = v => v*v*(3 - 2*v);
  let st = null, men = [], act = null, bits = [], hot = { x: 0, y: 0, a: 0, c: 0 }, over = 0, pool = 0, poolC = 0, alarm = null, row = { a: 0, run: 0 }, seam = { a: 0, c: 0 }; const plates = [0, 1, 2, 3].map(() => ({ base: 0, ang: 0, up: 0, glow: 0, c: 0, shake: 0 }));
  const born = (k, c) => ({ cell: k, c, z: 0, s: 0, i: .5, yaw: rnd(0, 6.28), come: null, go: false, hop: 0, h: 0, wx: 0, wy: 0 }), puff = (t, o) => { if (bits.length < 26) bits.push({ vx: 0, vy: 0, vz: 0, r: 4, a: 1, kind: 0, born: t, life: 500, fall: 520, ...o }); };
  // the plate has come round: its marbles stand on other cells now, and it lies as it did, a quarter further
  function settleTurn() { if (!act) return; const p = plates[act.q]; p.base += act.dir*Math.PI/2; p.ang = p.up = 0; for (const m of men) if (!m.go && plateOf(m.cell) === act.q) { m.cell = round(m.cell, act.dir); m.yaw -= act.dir*Math.PI/2; } act = null; }
  function match(g, t, calm, still) {      // any other position: marbles come and go
    const have = new Map(men.filter(m => !m.go).map(m => [m.cell, m])); for (const [k, m] of have) if (g.b[k] !== m.c) { m.go = true; m.left = t; }
    g.b.forEach((v, k) => { const m = have.get(k); if (v < 0 || m && !m.go) return; const n = born(k, v); men.push(n); if (still) n.s = 1; else { const [x, y] = at(k); n.come = { t0: t + (calm ? Math.hypot(x, y)*1.1 : 0), dur: calm ? 420 : 200, z: calm ? 90 : 40, quiet: true }; } }); if (still) men = men.filter(m => !m.go);
  }
  function apply(g, calm, t) {
    const S = window.StageScene, prev = st, fast = !!g.fast && !S.still, L = g.last; st = g; const same = prev && prev.made === g.made && prev.b.join() === g.b.join();
    if (!same) {
      const forward = prev && L && !calm && !fast && !S.still && (g.made === prev.made + 1 || g.made === undefined); settleTurn(); let end = t; over = 0;
      if (forward) {
        let m = men.find(q => !q.go && q.cell === L.cell); if (m && m.c !== L.c) { m.go = true; m.left = t; m = null; }
        if (!m) { m = born(L.cell, L.c); men.push(m); m.come = { t0: t, dur: 430, z: 170, far: L.c !== (g.near ?? 0) ? -1 : 1 }; end = t + 430; }
        for (const q of men) if (!q.go && q.cell !== L.cell && prev.b[q.cell] < 0) { q.go = true; q.left = t; }
        if (!L.still) { const p = plates[L.q], up0 = p.up, a0 = p.ang, wait = end > t ? 150 : 0, dur = 180 + 300*Math.min(1, Math.abs(L.dir*Math.PI/2 - a0)/1.57); act = { q: L.q, dir: L.dir, t0: end + wait, a0, up0, lift: up0 > UP*.8 ? 0 : 170, dur, hang: g.line ? 430 : 110, drop: 120, c: L.c }; end = act.t0 + act.lift + act.dur + act.hang + act.drop; }
        if (g.win != null) over = end + (g.line ? 180 : 60);
      } else { for (const p of plates) if (!g.grip) p.ang = 0; match(g, t, calm, S.still || fast); if (g.win != null) over = t; }
      row = { a: 0, run: 0 }; alarm = forward && g.danger && g.win == null ? { from: end + 160, till: end + 160 + 4000, beat: 0 } : null;
      if (g.line && g.win >= 0) { const [a, b] = [at(g.line[0]), at(g.line[4])]; row = { a: 0, run: 0, from: a, to: b, c: g.win }; g.line.forEach((k, i) => { row['h' + k] = over + 60 + i*95; }); poolC = g.win; }
    }
    if (g.hot >= 0) { const [x, y] = at(g.hot); Object.assign(hot, { x, y, c: g.turn }); } hot.want = g.hot >= 0 && g.b[g.hot] < 0 ? .8 : 0;
  }
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms = 110, eps = .004) => { const d = to - v; if (Math.abs(d) < eps) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); }, low = 1 - .25*(1 - S.side), won = over && t >= over ? st.win : null; if (over && t < over + 1700) busy = true;
    plates.forEach((p, q) => {
      const g = st?.grip?.q === q && !act ? st.grip : null, mine = act?.q === q;
      if (mine) {
        const a = act, u = t - a.t0; busy = true;
        if (u >= 0) {
          if (!a.said) { a.said = true; if (a.lift) S.onland?.('unlatch', q); } const l = a.lift ? cl(u/a.lift) : 1; let up = a.up0 + (UP - a.up0)*sm(l); const v = cl((u - a.lift*.7)/a.dur), e = v < .5 ? 2*v*v : 1 - Math.pow(-2*v + 2, 2.4)/2; if (v > .02 && !a.ran) { a.ran = true; S.onland?.('gear', Math.round(5*Math.abs(a.dir*Math.PI/2 - a.a0)/1.57)); }
          p.ang = a.a0 + (a.dir*Math.PI/2 - a.a0)*e; const w = (u - a.lift*.7 - a.dur - a.hang)/a.drop; if (w > 0) up *= 1 - Math.min(1, w)*Math.min(1, w); else if (v >= 1) up += 4*Math.sin((u - a.lift - a.dur)/a.hang*Math.PI)*(a.hang > 200 ? 1 : 0); p.up = up; p.glow = go(p.glow, .5, 90); p.c = a.c;
          if (w >= 1) {
            const [x, y] = hub(q), c = a.c, hard = a.hang > 200; settleTurn(); S.ring({ x, y, c, size: hard ? 330 : 210, amp: hard ? .9 : .55, dur: hard ? 1100 : 820 }); S.onland?.('seat', q); for (const m of men) if (!m.go) { const [mx, my] = at(m.cell), own = plateOf(m.cell) === q, far = Math.hypot(mx - x, my - y); m.hop = t + (own ? rnd(0, 30) : 20 + far*.25); m.h = own ? rnd(5, 8) : 90/Math.max(40, far)*1.4; }
            for (let i = 0; i < 12; i++) { const e2 = i % 4, v2 = rnd(-HQ, HQ), sx = e2 < 2 ? v2 : (e2 === 2 ? HQ : -HQ), sy = e2 < 2 ? (e2 ? HQ : -HQ) : v2, d = Math.hypot(sx, sy); puff(t, { x: x + sx, y: y + sy, z: 2, vx: sx/d*rnd(20, 90), vy: sy/d*rnd(20, 90), vz: rnd(60, 170), r: rnd(1.8, 3), a: .9, life: rnd(260, 520) }); }
          }
        }
      } else { p.up = go(p.up, g ? UP : 0, g ? 60 : 80, .3); p.ang = g ? S.still ? g.ang : p.ang + (g.ang - p.ang)*(1 - Math.exp(-dt/22)) : go(p.ang, 0, 70); if (g && Math.abs(p.ang - g.ang) > .002) busy = true; if (p.was && !g && p.up < 1) { p.was = false; S.onland?.('seat', q); } if (g) p.was = true; p.glow = go(p.glow, g ? .6 : 0, 120); if (g) p.c = st.turn; }
      if (mine) p.was = false;
    });
    for (const m of men.slice()) {
      if (m.go) { m.s = go(m.s, 0, 60); m.z += dt*.10; if (m.s < .03) men.splice(men.indexOf(m), 1); busy = true; continue; } let z = 0, lit = m.cell === st?.pend ? .62 : .34; m.wx = m.wy = 0;
      if (m.come) { const c = m.come, u = (t - c.t0)/c.dur; busy = true; if (u < 0) { m.s = 0; m.z = c.z; continue; } m.s = Math.min(1, u*3.5 + .2); const v = cl(u); if (c.far) { const e = Math.pow(1 - v, 1.7); m.wy = c.far*300*e; m.wx = Math.sin(m.yaw)*24*e; m.yaw += dt*.010*(1 - v); } z = c.z*low*(1 - v*v*(c.far ? v : 1)); if (u >= 1) { m.come = null; m.s = 1; if (!c.quiet) { const [x, y] = at(m.cell); m.hop = t; m.h = 7; S.ring({ x, y, c: m.c, size: 120, amp: .5, dur: 620 }); S.onland?.('hit', m.cell); } else if (st?.pend === m.cell) { const [x, y] = at(m.cell); m.hop = t; m.h = 5; S.ring({ x, y, c: m.c, size: 100, amp: .42, dur: 560 }); S.onland?.('hit', m.cell); } } } else m.s = go(m.s, 1);
      if (m.hop) { const u = (t - m.hop)/230; busy = true; if (u >= 1.5) m.hop = 0; else if (u > 0) z += m.h*(u < 1 ? Math.sin(Math.PI*u) : .28*Math.sin(Math.PI*(u - 1)*2)); }
      if (won !== null && won !== undefined) { const h = row['h' + m.cell]; if (h) { const u = (t - h)/380; if (u > 0) { lit = 1.15; if (!m.sung) { m.sung = true; S.onland?.('turn', st.line.indexOf(m.cell) + 2); } if (u < 1) { z += 26*Math.sin(Math.PI*u); busy = true; } } } else lit = .10; } else m.sung = false;
      if (alarm && t > alarm.from && t < alarm.till) busy = true; m.z = z; m.i = go(m.i, lit, 150);
    }
    if (alarm) { if (t > alarm.till || st?.win != null) alarm = null; else { busy = true; if (t > alarm.from && Math.floor((t - alarm.from)/500) >= alarm.beat) { S.onland?.(alarm.beat % 2 ? 'tock' : 'tick', 0); alarm.beat++; } } }      // somebody is one turn from winning: a clock is heard
    if (row.from) { row.a = go(row.a, won !== null ? 1 : 0, 160); if (won !== null) { row.run = Math.min(1, (t - over)/480); if (row.run < 1) busy = true; } }
    { const w = won !== null && won >= 0 ? won : st ? st.turn : 0, quiet = act && t >= act.t0 - 60; if (seam.c !== w && !quiet) { seam.a = go(seam.a, 0, 90); if (seam.a < .03) seam.c = w; } else seam.a = go(seam.a, quiet ? .22 : won !== null ? 1.2 : st?.pend >= 0 ? .85 : .55, quiet ? 110 : 260); }
    hot.a = go(hot.a, hot.want || 0, 80); pool = go(pool, won !== null && won >= 0 ? .9 : 0, 600); if (won !== null && won >= 0) poolC = won;
    bits = bits.filter(b => t < b.born + b.life); for (const b of bits) { busy = true; const q = dt/1000; b.vz -= b.fall*q; b.x += b.vx*q; b.y += b.vy*q; b.z = Math.max(1, b.z + b.vz*q); } return busy;
  }
  function fill(data, t) {
    data.fill(0); let top = SEAT + R + 2, i = 0; const r = k => k*N*4;
    for (const m of men) { if (i >= MAX || m.s < .05) continue; const q = plateOf(m.cell), p = plates[q], [x, y] = at(m.cell), [hx, hy] = hub(q), c = Math.cos(p.ang), s = Math.sin(p.ang), a = x - hx, b = y - hy, z = SEAT + m.z + p.up; data.set([hx + a*c - b*s + m.wx, hy + a*s + b*c + m.wy, z, m.s], i*4); data.set([m.c, m.i, m.yaw + p.ang, m.z], r(1) + i*4); i++; top = Math.max(top, z + R + 2); }
    plates.forEach((p, q) => { data.set([p.base + p.ang, p.up, p.glow, p.c], (48 + q)*4); top = Math.max(top, p.up + 2); }); data.set([hot.x, hot.y, hot.a, hot.c], 52*4);
    if (row.from && row.a > .01) { data.set([...row.from, ...row.to], 54*4); data.set([row.a, row.c, row.run], r(1) + 54*4); }
    let n = 0; for (const b of bits) { const u = (t - b.born)/b.life; if (u < 0) continue; data.set([b.x, b.y, b.z, b.r], r(2) + n*4); data.set([b.a*(1 - u)*(1 - u), b.kind], r(3) + n*4); n++; } data.set([n, seam.c, seam.a], 53*4); return top;
  }
  const boxes = (d, put) => { for (let i = 0; i < MAX; i++) if (d[i*4 + 3] > .05) { const s = R*d[i*4 + 3]; put(i % 32, d[i*4], d[i*4 + 1], s + .5, d[i*4 + 2] - s, d[i*4 + 2] + s); } };
  // the point of the table under a line of sight, and the cell there
  const loc = (x, y) => { const q = (y > 0 ? 2 : 0) + (x > 0 ? 1 : 0), [hx, hy] = hub(q), c = Math.round((x - hx)/P) + 1, r = Math.round((y - hy)/P) + 1, on = Math.max(Math.abs(x - hx), Math.abs(y - hy)) < HQ + 3; return { x, y, q: on ? q : -1, cell: on && c >= 0 && r >= 0 && c < 3 && r < 3 ? (r + (q > 1 ? 3 : 0))*6 + c + (q & 1 ? 3 : 0) : -1 }; };
  const pick = (o, d) => { const z = 8, t = (z - o[2])/d[2]; return loc(o[0] + d[0]*t, o[1] + d[1]*t); };
  window.PentagoScene = { glsl: { both, view, grid: false }, n: N, rows: 4, apply, step, fill, boxes, pick, loc, at, hub, round, plateOf, P, Q, HQ, R, pace: 1700, lamp: [.62, .74], sky: { frag: sky, mood: () => [pool, poolC] },
    play: { tilt: .46, roll: 0, zoom: .85, small: .93, H: 1250, y: .475 }, lobby: { roll: -.55, tilt: .98, zoom: .84, right: .02 }, end: { tilt: .84, roll: .30, zoom: .86, small: .78 } };
})();
