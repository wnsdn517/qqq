// What stands on the Santorini board (see stage-scene.js): a paved island in the sea, white houses that grow a storey at a time and
// light their windows, blue domes, and two lit figures a side that climb them. The board leans back during play: heights are the game.
//   state: {h: [25] storeys 0..3, d: [25] a dome, w: [4] cell of each worker or -1 (0, 1 of seat 0; 2, 3 of seat 1), c: [4] their colours,
//           sel: worker, dots: [cells], shot: bool (the dots are for building), hot: cell, last: {from, to, build, c}, turn, win}
//   a cell is row * 5 + column, row 0 at the far side
(() => {
  'use strict';
  const N = 32, HALF = [40, 32.5, 25], FOOT = [0, 27, 51], HEAD = [27, 51, 73], DOME = 23, TALL = 54;
  const both = `
const float PITCH = 100., TH = 46., NC = 5.;
/*GRID*/
const float HALF3[3] = float[3](40., 32.5, 25.), FOOT3[3] = float[3](0., 27., 51.), HEAD3[3] = float[3](27., 51., 73.);
// D(k, 0) = storeys, a dome, light in the windows, how far the last piece still hangs above its place | D(k, 1) = tile: strength, rim, colour, dot (+2: a dot for building)
// D(k, 2) = size of the last piece, how far the house is pressed together, turn of the last piece, light in its windows
// D(25 + i, 0) = a worker: x y, height of the feet, size | D(25 + i, 1) = colour, light, raised | D(25 + i, 2) = lean x y, pressed together
// D(i, 3) = dust, sparks, lanterns: x y z size | D(i, 4) = strength, kind (0 dust, 1 a lantern, 2 and 3 a spark of either colour) | D(31, 0) = how many of them
// D(29, 0) = time of the sea, ... | D(29, 1) = the storey to come: x y foot half | D(29, 2) = its height, a dome, strength, colour | D(30, 0) = the winner's beam: x y z strength, D(30, 1) = colour
float tone(vec2 id){ return mod(id.x + id.y, 2.)*.10 - .05; }
bool inBoard(vec2 c){ return min(c.x, c.y) >= 0. && max(c.x, c.y) <= 4.; }
// half width, foot and head of storey l; the last one may still be on its way
vec3 storey(vec4 a, float size, int l){ bool last = a.y < .5 && l == int(a.x + .5) - 1; return vec3(HALF3[l]*(last ? size : 1.), FOOT3[l] + (last ? a.w : 0.), (last ? mix(FOOT3[l], HEAD3[l], size) + a.w : HEAD3[l])); }
// how much of the lamp a point sees past the houses and the workers
float sun(vec3 P){
  vec2 k = uKey.xy/uKey.z, b = floor(P.xy/PITCH + 2.5); float s = 1.;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 c = b + vec2(i, j)*sign(k); if (!inBoard(c)) continue; int n = int(c.y*5. + c.x + .5); vec4 a = D(n, 0); if (a.x < .5) continue; vec4 w1 = D(n, 2); float z1 = w1.x; vec2 q = P.xy - cellAt(c);
    for (int l = 0; l < 3; l++) {
      if (float(l) > a.x - .5) break; vec3 t = storey(a, z1, l); t.yz *= w1.y; if (t.z < P.z + 1.5) continue;
      float z0 = max(t.y, P.z); vec2 u = q + k*(z0 - P.z), e = k*(t.z - z0); float w = clamp(-dot(u, e)/max(dot(e, e), 1e-3), 0., 1.); s = min(s, smoothstep(-2.5, 3.5 + (z0 - P.z)*.12, box2(u + e*w, vec2(t.x), 4.)));
    }
    if (a.y > .5) { float z = 82. + a.w - P.z; if (z > 0.) s = min(s, smoothstep(-4., 7., length(q + k*z) - ${DOME - 2}.*z1)); }
  }
  for (int i = 25; i < 29; i++) { vec4 q = D(i, 0); if (q.w < .01 || q.z + 49. < P.z) continue; float z0 = max(q.z, P.z); vec2 u = P.xy - q.xy + k*(z0 - P.z), e = k*(q.z + 47. - z0); float w = clamp(-dot(u, e)/max(dot(e, e), 1e-3), 0., 1.); s = min(s, smoothstep(-2., 4., length(u + e*w) - mix(10.5, 6., w)*q.w)); }
  return s;
}
// how much of a worker's light reaches a point of the ground
float seen(vec2 p, vec2 q, float z){
  vec2 to = q - p, inv = 1./(abs(to) + 1e-4)*sign(to + 1e-6), a = p/PITCH + 2.5, c = floor(a), st = sign(to), dir = to/PITCH, iv = 1./max(abs(dir), 1e-5), tm = mix(a - c, c + 1. - a, step(0., dir))*iv; float occ = 0.;
  for (int i = 0; i < 9; i++) {
    if (inBoard(c)) {
      int n = int(c.y*5. + c.x + .5); vec4 h = D(n, 0); vec2 o = cellAt(c) - p;
      for (int l = 0; l < 3; l++) {
        if (float(l) > h.x - .5) break; vec3 t = storey(h, D(n, 2).x, l); t.yz *= D(n, 2).y; vec2 n1 = (o - t.x*st)*inv, n2 = (o + t.x*st)*inv; float t0 = max(max(n1.x, n1.y), 0.), t1 = min(min(n2.x, n2.y), 1.);
        occ = max(occ, smoothstep(0., .10, t1 - t0)*smoothstep(-2., 9., t.z - t0*z));
      }
    }
    if (min(tm.x, tm.y) > 1.) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += iv.x; } else { c.y += st.y; tm.y += iv.y; }
  }
  return 1. - occ;
}
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); bool on = slabSd(p) < 0.;
  for (int i = 25; i < 29; i++) {
    vec4 q = D(i, 0), w = D(i, 1); if (q.w < .01) continue; float d2 = dot(q.xy - p, q.xy - p), e = w.y*30./sqrt(d2 + 900.)/(1. + d2/6400.)*smoothstep(62000., 15000., d2);
    if (e > .002) s[w.x > .5 ? 1 : 0] += e*(on ? seen(p, q.xy, q.z + 30.) : .8);
    if (on && q.z < 4.) s.w *= 1. - .36*exp(-max(length(p - q.xy) - 9., 0.)/6.);
  }
  if (on) s.z = sun(vec3(p, 0.)); vec2 b = floor(p/PITCH + 2.5);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = b + vec2(i, j); if (!inBoard(c)) continue; int n = int(c.y*5. + c.x + .5); vec4 a = D(n, 0); if (a.x < .5) continue; float d = max(box2(p - cellAt(c), vec2(HALF3[0]*(a.x < 1.5 ? D(n, 2).x : 1.), 0.).xx, 4.), 0.), low = a.x < 1.5 ? exp(-a.w/30.) : 1.; s.w *= 1. - .48*exp(-d/8.)*low; s.xy += vec2(.050, .092)*uDark*a.z*exp(-d/19.)*low; }
  return s;
}
`;
  const view = `
const vec3 WARM = vec3(1., .74, .46);
void house(int i, vec3 ro, vec3 rd, inout Hit h){
  vec4 a = D(i, 0), w = D(i, 2); if (a.x < .5) return; vec2 C = cellAt(vec2(i % 5, i/5)), cs = vec2(cos(w.z), sin(w.z)); vec3 o = vec3(ro.xy - C, ro.z/w.y), d = vec3(rd.xy, rd.z/w.y);
  for (int l = 0; l < 3; l++) {
    if (float(l) > a.x - .5) break; bool turned = a.y < .5 && l == int(a.x + .5) - 1; vec3 s = storey(a, w.x, l), p = o, q = d; if (turned) { p.xy = vec2(dot(o.xy, cs), dot(o.xy, vec2(-cs.y, cs.x))); q.xy = vec2(dot(d.xy, cs), dot(d.xy, vec2(-cs.y, cs.x))); }
    vec3 m = 1./(q + 1e-6), k = abs(m)*vec3(s.x, s.x, (s.z - s.y)*.5), e = m*(vec3(0, 0, (s.y + s.z)*.5) - p), n1 = e - k, n2 = e + k; float t = max(max(n1.x, n1.y), n1.z);
    if (t < min(min(n2.x, n2.y), n2.z) && t > 0. && t < h.t) { h.t = t; h.m = 22; h.n = -sign(q)*step(n1.yzx, n1.xyz)*step(n1.zxy, n1.xyz); h.a = vec4(p.xy + q.xy*t, l, s.x); h.b = vec4(p.z + q.z*t - s.y, s.z - s.y, i, 0); }
  }
  if (a.y > .5) for (int l = 0; l < 2; l++) {        // the dome and the knob on it
    float r = l == 0 ? ${DOME}.*w.x : 3.2*w.x; vec3 p = o - vec3(0, 0, 72.5 + a.w + (l == 0 ? 0. : ${DOME}.*w.x + 1.8)); float A = dot(d, d), b = dot(p, d), k = b*b - A*(dot(p, p) - r*r), t = (-b - sqrt(max(k, 0.)))/A; vec3 q = p + d*t;
    if (k > 0. && t < h.t && (l > 0 || q.z > -1.)) { h.t = t; h.m = 23 + l; h.n = q/r; h.a = vec4(q, r); h.b = vec4(0, 0, i, 0); }
  }
}
// a figure: a body that narrows upwards and a head
vec4 body(vec3 o, vec3 rd, float ra, float rb, float z0, float z1){
  vec3 oa = o - vec3(0, 0, z0), ob = o - vec3(0, 0, z1); float ba = z1 - z0, rr = ra - rb, m0 = ba*ba, m1 = ba*oa.z, m2 = ba*rd.z, m3 = dot(rd, oa), m5 = dot(oa, oa), m6 = dot(ob, rd), m7 = dot(ob, ob);
  float d2 = m0 - rr*rr, k2 = d2 - m2*m2, k1 = d2*m3 - m1*m2 + m2*rr*ra, k0 = d2*m5 - m1*m1 + m1*rr*ra*2. - m0*ra*ra, q = k1*k1 - k0*k2; if (q < 0.) return vec4(-1);
  float t = (-sqrt(q) - k1)/k2, y = m1 - ra*rr + t*m2; if (y > 0. && y < d2) return vec4(t, normalize(d2*(oa + t*rd) - vec3(0, 0, ba)*y));
  float h1 = m3*m3 - m5 + ra*ra, h2 = m6*m6 - m7 + rb*rb; vec4 r = vec4(1e6, 0, 0, 1); if (max(h1, h2) < 0.) return vec4(-1);
  if (h1 > 0.) { t = -m3 - sqrt(h1); r = vec4(t, (oa + t*rd)/ra); } if (h2 > 0.) { t = -m6 - sqrt(h2); if (t < r.x) r = vec4(t, (ob + t*rd)/rb); } return r;
}
void figure(int i, vec3 ro, vec3 rd, inout Hit h){
  vec4 q = D(i, 0), L = D(i, 2); if (q.w < .02) return; float s = q.w, w = sqrt(L.z); vec3 o = ro - q.xyz, d = rd;      // as if it stood upright and unpressed
  o = vec3((o.xy - L.xy*o.z)*w, o.z/L.z); d = vec3((d.xy - L.xy*d.z)*w, d.z/L.z); float len = length(d); d /= len; vec3 n = vec3(0.); bool head = false; float best = h.t*len;
  vec4 b = body(o, d, 12.5*s, 5.8*s, 10.*s, 29.*s); if (b.x > 0. && b.x < best && o.z + d.z*b.x > -1.) { best = b.x; n = b.yzw; }
  vec3 c = o - vec3(0, 0, 43.*s); float r = 9.8*s, m = dot(c, d), k = m*m - dot(c, c) + r*r; if (k > 0.) { float t = -m - sqrt(k); if (t > 0. && t < best) { best = t; n = (c + d*t)/r; head = true; } }
  if (best < h.t*len) { h.t = best/len; h.n = normalize(vec3(n.xy*w, n.z/L.z - dot(L.xy, n.xy)*w)); h.m = 21; h.a = vec4(q.xyz, head ? 1. : 0.); h.b = D(i, 1); }
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (h.m == 2) h.m = 30;                                // no floor here: the sea
  uint m = near(); while (m != 0u) { int i = low(m); if (i < 25) house(i, ro, rd, h); else if (i < 29) figure(i, ro, rd, h); }
}
// ---------- the sky and the sea ----------
vec3 sky(vec3 d){
  float up = max(d.z, 0.); vec3 c = mix(mix(vec3(.80, .86, .90), vec3(.30, .52, .72), smoothstep(0., .55, up)), mix(vec3(.040, .062, .098), vec3(.006, .009, .018), smoothstep(0., .5, up)), uDark);
  if (uDark > .5 && d.z > .01) { vec2 q = d.xy/(d.z + .35)*46., i = floor(q); float r = hash(i), s = length(fract(q) - .5 - (vec2(hash(i + 7.), hash(i + 19.)) - .5)*.6); c += vec3(.75, .84, 1.)*step(.90, r)*smoothstep(.11, .02, s)*(r - .88)*6.*smoothstep(.02, .22, d.z); }
  return c;
}
vec3 sea(vec3 P, vec3 rd, float far){
  float t = D(29, 0).x, s = slabSd(P.xy), calm = exp(-far/2600.), n0 = noise(P.xy*.011 + t*.05), n = noise(P.xy*.055 + vec2(t*.14, -t*.1)); vec2 g = vec2(0.), p = P.xy + (n0 - .5)*70.; float f = 0.;
  for (int i = 0; i < 6; i++) { float a = float(i)*2.4 + .5, w = .030*pow(1.62, float(i)); vec2 d = vec2(cos(a), sin(a)); float q = dot(p, d)*w + t*(1.1 + .35*float(i)) + n*2.6 + f; g += d*cos(q); f += sin(q)*.42; }      // six swells, each bent by the ones before
  vec3 N = normalize(vec3(-g*.085*calm*(.45 + n0), 1.)), R = reflect(rd, N); R.z = abs(R.z); float F = .025 + .975*pow(1. - max(dot(N, -rd), 0.), 5.), near = exp(-max(s, 0.)/85.);
  vec3 deep = mix(vec3(.085, .225, .315), vec3(.0045, .0105, .019), uDark), shoal = mix(vec3(.21, .47, .53), vec3(.012, .036, .048), uDark), hor = mix(vec3(.80, .86, .90), vec3(.040, .062, .098), uDark);
  vec3 col = mix(deep, shoal, near)*(.92 + f*.10)*(1. - .4*uHush*uDark) + mix(hor, hor*mix(vec3(.40, .62, .80), vec3(.16), uDark), smoothstep(0., .5, R.z))*F;
  float m = max(dot(R, normalize(vec3(uKey.xy*1.5, .62*uKey.z))), 0.); col += mix(vec3(1., .97, .90), vec3(.62, .74, .95), uDark)*(pow(m, 190.)*mix(.55, .20, uDark) + pow(m, 40.)*mix(.10, .055, uDark));
  col += shine(P.xy + R.xy/max(R.z, .22)*28.)*mix(.10, 1.05, uDark)*(.35 + F*3.);                              // the lights of the island, drawn out towards whoever looks
  // foam at the edge, two slow lines of it
  float line = smoothstep(.20, .0, abs(s*.055 - .42 - n*.55))*.55 + smoothstep(.10, 0., abs(s*.040 - 1.05 - n*.7 - .12*sin(t*.5)))*.28, edge = smoothstep(9., 0., s - n*5.), drop = 1. - mix(.45, .6, uDark)*exp(-max(slabSd(P.xy + uKey.xy/uKey.z*SLAB) + 4., 0.)/26.);
  col = col*drop + mix(vec3(.92, .96, .98), vec3(.20, .245, .29), uDark)*(edge*.75 + line*smoothstep(.35, .7, n))*.66*drop + waves(P.xy, N.xy, .17, false);
  return mix(col, hor, smoothstep(900., 5200., far));
}
// ---------- the ground, the houses, the figures ----------
// a place to step to, a place to build on
float spotAt(vec2 q, bool build){ float r = length(q), b = abs(box2(q, vec2(17.), 4.)); return build ? max(smoothstep(2.3, .9, b), smoothstep(-1., -7., box2(q, vec2(17.), 4.))*.20) : max(smoothstep(10., 8., r), smoothstep(2., .7, abs(r - 16.))*.62); }
vec3 marks(vec3 col, vec2 q, vec4 t){ if (t.w < .01) return col; bool b = t.w > 1.5; return mark(col, uPal[t.z > .5 ? 1 : 0], min(b ? t.w - 2. : t.w, 1.)*spotAt(q/(.30 + .70*(b ? t.w - 2. : t.w)), b)*mix(.80, .95, uDark)); }
vec3 street(vec3 P, vec3 rd, int m, vec3 N){
  vec2 id = clamp(floor(P.xy/PITCH + 2.5), 0., 4.), q = P.xy - cellAt(id); vec4 t = D(int(id.y*5. + id.x + .5), 1); vec3 col = stone(P, rd, m, N, shine(P.xy), t, uPal[t.z > .5 ? 1 : 0]);
  if (m == 11) { // slabs laid across the square
    vec2 u = vec2(q.x + (mod(floor(q.y/15.4 + 50.), 2.) - .5)*15.4, q.y), g = abs(fract(vec2(u.x/30.8, u.y/15.4) + .5) - .5)*vec2(30.8, 15.4); col *= 1. - .13*smoothstep(1.2, .2, min(g.x, g.y))*smoothstep(46., 40., max(abs(q.x), abs(q.y))); col *= .95 + .10*hash(floor(vec2(u.x/30.8 + .5, u.y/15.4 + .5)) + id*17.);
    col = marks(col, q, t); }
  return col;
}
// a wall or a roof, before any light but its own: colour in rgb, how open it is to the room in a; own: what shines by itself
vec4 wall(vec3 P, vec3 rd, Hit h, inout vec3 N, out vec3 own){
  int l = int(h.a.z + .5), i = int(h.b.z + .5); vec4 a = D(i, 0), t = D(i, 1); float R1 = h.a.w, z = h.b.x, H = h.b.y, n = noise(P.xy*.21 + P.z*.17)*.6 + noise(P.xy*.7 + P.z*.6)*.4; own = vec3(0.);
  vec2 q = h.a.xy; bool top = N.z > .5, east = abs(N.x) > .5, last = l == int(a.x + .5) - 1, roof = last && a.y < .5; vec2 f = vec2(east ? q.y*N.x : -q.x*N.y, z); float e = R1 - max(abs(q.x), abs(q.y)), k = top ? e : min(H - z, R1 - abs(f.x)), open = 1.;
  vec3 c = cWall*vec3(1., .988, .965)*(.90 + .12*n);
  if (top) {
    c *= mix(vec3(1.), mix(vec3(.93, .94, .955), vec3(.76, .80, .87), uDark), smoothstep(3.4, 4.6, e)); open = 1. - .30*smoothstep(3.6, 5., e)*smoothstep(11., 5., e);
    if (!roof) { float w = l < 2 ? HALF3[l + 1] : ${DOME}., up = a.x > float(l) + 1.5 && float(l) + 2.5 > a.x && a.y < .5 || l == 2 ? a.w : 0.; open *= 1. - .52*exp(-max(l < 2 ? box2(q, vec2(w), 4.) : length(q) - w, 0.)/6.)*exp(-up/24.); }
    else { vec3 o = vec3(0.); if (t.x > .002) o = mark(o, uPal[t.z > .5 ? 1 : 0], t.x*(.40 + t.y*smoothstep(4.4, 1.4, e)*1.6)); own = marks(o, q, t); }
    N = normalize(vec3((abs(q.x) > abs(q.y) ? vec2(sign(q.x), 0.) : vec2(0., sign(q.y)))*smoothstep(3.4, 0., e)*.8, 1.));
  } else {      // a door and windows, arched; some of them lit
    float r = hash(vec2(float(i)*3.7 + (east ? N.x : N.y*2.), float(l)*5.1 + 2.)), x0 = l == 0 ? 23.*clamp(floor(f.x/23. + .5), -1., 1.) : l == 1 ? (f.x > 0. ? 13. : -13.) : 0.; bool door = l == 0 && abs(x0 - 23.*(floor(r*3.) - 1.)) < 1.;
    float w = door ? 6. : 4.5, y0 = door ? -2. : l == 0 ? 9. : 7.5, y1 = door ? 12. : l == 0 ? 15.5 : 14.5, d = z > y1 ? length(vec2(f.x - x0, z - y1)) - w : max(abs(f.x - x0) - w, y0 - z), in1 = smoothstep(.5, -.5, d), dice = hash(vec2(x0 + float(i)*1.9, r*31. + float(l))), lit = last ? D(i, 2).w : a.z, on = step(.24, dice)*(smoothstep(dice*.8 - .1, dice*.8 + .06, lit) + max(lit - 1., 0.));
    open = (l == 0 ? .52 + .48*smoothstep(-2., 13., z) : .62 + .38*smoothstep(-1., 8., z))*(1. - .10*smoothstep(H - 5., H - 1.5, z)); c *= 1. - .30*smoothstep(2.6, .4, d)*(1. - in1);
    float bar = door ? 0. : smoothstep(.9, .3, min(abs(f.x - x0), abs(z - 12.5))); c = mix(c, door ? mix(vec3(.05, .19, .36), vec3(.045, .13, .27), uDark) : mix(vec3(.055, .105, .15), vec3(.02, .03, .045), uDark), in1);
    if (!door) own = WARM*on*(in1*mix(.22, 1.7, uDark)*(.75 + .25*smoothstep(20., 6., z))*(1. - .6*bar) + (1. - in1)*uDark*exp(-max(d, 0.)/3.2)*.20);
    N = normalize(N + vec3((east ? vec2(0., sign(q.y)) : vec2(sign(q.x), 0.))*smoothstep(3.4, 0., R1 - abs(f.x)), smoothstep(3.4, 0., H - z))*.8);
  }
  return vec4(c*(1. + .16*smoothstep(3.6, .8, k)), open);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n;
  if (h.m == 30) return sea(P, rd, h.t);
  if (h.m > 10 && h.m < 20) return street(P, rd, h.m, N);
  if (h.m == 21) {      // a figure, lit from within
    float f = max(dot(N, -rd), 0.), on = clamp(h.b.y*1.25, .10, 1.1), head = h.a.w; vec3 c = uPal[h.b.x > .5 ? 1 : 0]; float k = max(dot(N, uKey), 0.);
    vec3 col = c*(.40 + 1.30*f*f + .50*k)*mix(.85, 1., head)*on + vec3(1., .985, .97)*pow(f, 6.)*mix(.30, .80, head)*on*mix(.6, 1., uDark) + c*.10; return col*(.62 + .38*smoothstep(0., 12., P.z - h.a.z)) + pow(max(dot(reflect(rd, N), uKey), 0.), 70.)*.45;
  }
  vec3 own = vec3(0.), F = N; vec4 c; float gloss = 0.;
  if (h.m == 22) c = wall(P, rd, h, N, own);
  else if (h.m == 23) { c = vec4(mix(vec3(.050, .215, .45), vec3(.060, .185, .42), uDark)*(1. - .10*smoothstep(.10, .0, abs(fract(atan(N.y, N.x)*1.273) - .5)*N.z)), .55 + .45*smoothstep(-2., 12., h.a.z)); gloss = 1.; own = mix(vec3(.80, .86, .90), vec3(.04, .06, .10), uDark)*(.04 + .5*pow(1. - max(dot(N, -rd), 0.), 4.)); }
  else { c = vec4(.9, .9, .9, 1.); own = WARM*uDark*(.4 + D(int(h.b.z + .5), 0).z); }
  float k = max(dot(N, uKey), 0.), s = k > .01 ? sun(P + F*3.5) : 0.; vec3 near = vec3(0.);
  for (int i = 25; i < 29; i++) { vec4 q = D(i, 0), w = D(i, 1); if (q.w < .01) continue; vec3 d = q.xyz + vec3(0, 0, 26) - P; float r2 = dot(d, d); near += uPal[w.x > .5 ? 1 : 0]*w.y*max(dot(N, d)/sqrt(r2) + .25, 0.)/(1. + r2/1500.); }
  return c.rgb*(amb()*mix(1., 1.35, uDark)*c.a + cLamp*k*s*1.3*mix(c.a, 1., .4) + near*mix(.55, 1.2, uDark)*c.a + shine(P.xy + F.xy*7.)*(1. - F.z)*exp(-P.z/46.)*mix(.7, 1.7, uDark)) + own + pow(max(dot(reflect(rd, N), uKey), 0.), 60.)*s*gloss*.6;
}
// the storey that would be built, as light only
vec3 ghost(vec3 ro, vec3 rd, float T){
  vec4 g = D(29, 1), k = D(29, 2); if (k.z < .01) return vec3(0.); vec3 b = vec3(g.w, g.w, k.x*.5*(.15 + .85*k.z)), o = ro - vec3(g.xy, g.z + b.z), m = 1./rd, u = abs(m)*b, n1 = -m*o - u, n2 = -m*o + u; float t = max(max(n1.x, n1.y), n1.z), te = min(min(n2.x, n2.y), n2.z), a = 0.;
  if (t >= te || t > T) return vec3(0.); vec3 q = abs(o + rd*t)/b, w = b*(1. - q); float edge = min(max(w.x, w.y), min(max(w.y, w.z), max(w.x, w.z))); a = .16 + .95*smoothstep(2.2, .5, edge);
  vec3 c = uPal[k.w > .5 ? 1 : 0]; return (uDark > .5 ? c*1.25 : (c - 1.)*.8)*a*k.z;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); if (T > 9e5) s += sky(rd) - cSky;
  for (int i = 25; i < 29; i++) { vec4 q = D(i, 0), w = D(i, 1); if (q.w < .01) continue; vec3 d = q.xyz + vec3(0, 0, 24) - ro; float t = clamp(dot(d, rd), 0., T + 10.), b = length(d - rd*t); s += uPal[w.x > .5 ? 1 : 0]*w.y*(exp(-b/15.)*.20 + exp(-b/52.)*.05)*mix(.35, 1., uDark); }
  if ((near() & (1u << 29)) != 0u) { int n = int(D(31, 0).x + .5); for (int i = 0; i < n; i++) {
    vec4 q = D(i, 3), k = D(i, 4); vec3 d = q.xyz - ro; float t = clamp(dot(d, rd), 0., T + q.w*.4), b2 = dot(d - rd*t, d - rd*t), g = exp(-b2/(q.w*q.w)); int j = int(k.y + .5);
    s += k.x*(j == 0 ? g*(uDark > .5 ? vec3(.34, .35, .38) : vec3(-.26, -.27, -.30)) : j == 1 ? WARM*(g*mix(.9, .35, uDark < .5 ? 1. : 0.) + exp(-b2/(q.w*q.w*9.))*.13) : uPal[j - 2]*(g + exp(-b2/(q.w*q.w*7.))*.2)*mix(.6, 1., uDark)); } }
  vec4 v = D(30, 0); if (v.w > .01) { vec2 o = ro.xy - v.xy; float t = clamp(-dot(o, rd.xy)/max(dot(rd.xy, rd.xy), 1e-4), 0., T), b = length(o + rd.xy*t), z = ro.z + rd.z*t - v.z; s += uPal[D(30, 1).x > .5 ? 1 : 0]*v.w*smoothstep(-14., 10., z)*exp(-max(z, 0.)/210.)*(exp(-b*b/70.)*.52 + exp(-b/24.)*.26); }
  return s + ghost(ro, rd, T);
}
`;

  const X = k => (k % 5 - 2)*100, Y = k => (Math.floor(k/5) - 2)*100, headOf = v => v > 0 ? HEAD[Math.min(3, v) - 1] : 0, far = (a, b) => Math.hypot(X(a) - X(b), Y(a) - Y(b))/100;
  const house = Array.from({ length: 25 }, () => ({ v: 0, to: 0, off: 0, size: 1, turn: 0, zs: 1, lit: 0, top: 0, drop: null, lift: null, fold: null, hit: -1e9, a: 0, rim: 0, c: 0, dot: 0, shot: 0, want: 0, wrim: 0, wdot: 0 }));      // v: storeys shown (4: with a dome), to: as they should be
  const men = Array.from({ length: 4 }, () => ({ k: -1, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, t0: -1e9, dur: 1, hop: 0, size: 0, landed: true, i: 0, up: 0, c: 0, climb: 0, lx: 0, ly: 0, sq: 1, hit: -1e9, amp: 0 }));
  let st = null, sea = 0, tide = 1, hot = -1, ghost = 0, gk = 0, gc = 0, gv = 1, plan = null, beam = 0, wonAt = 0, hero = -1, bits = [], lamps = 0;
  const ease = t => t < .5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2)/2, back = t => t >= 1 ? 1 : 1 + 2.6*Math.pow(t - 1, 3) + 1.6*Math.pow(t - 1, 2), rnd = (a, b) => a + Math.random()*(b - a);
  // what springs back after a knock: 0 long after it
  const spring = (t, at, amp, fall = 10, turn = 32) => { const v = (t - at)/1000; return v < 0 || v > .7 ? 0 : amp*Math.exp(-v*fall)*Math.cos(v*turn); };
  const puff = (x, y, z, o) => { if (bits.length < 32) bits.push({ x, y, z, vx: 0, vy: 0, vz: 0, drag: 3, r0: 6, r1: 16, a: 1, kind: 0, born: 0, life: 600, ...o }); };
  function dust(t, x, y, z, n, reach, big = 1) { for (let i = 0; i < n; i++) { const a = (i + Math.random()*.7)/n*2*Math.PI, v = rnd(.7, 1.15)*reach; puff(x + Math.cos(a)*reach*.92, y + Math.sin(a)*reach*.92, z + 4, { vx: Math.cos(a)*(40 + v*1.7), vy: Math.sin(a)*(40 + v*1.7), vz: rnd(14, 40), drag: 3.6, r0: 5*big, r1: 17*big, a: rnd(.6, 1), born: t, life: rnd(520, 860) }); } }

  function apply(g, calm, t) {
    const S = window.StageScene, prev = st, fast = !!g.fast && !S.still, quick = S.still ? 1 : 0, live = !calm && !fast && !quick; st = g; hot = g.hot ?? -1; let busy = 0;
    // the figures: the same ones as before, each to its cell; what they stand on is what the game says, not what is still falling
    g.w.forEach((k, i) => {
      const m = men[i]; m.c = g.c[i]; const z = k < 0 ? 0 : headOf(g.h[k] + (g.d[k] ? 1 : 0)); if (k === m.k && (k < 0 || Math.abs(z - m.tz) < .1)) { if (m.t0 + m.dur > t && !m.landed) busy = Math.max(busy, m.t0 + m.dur - t); return; }
      if (k < 0) { m.k = -1; m.off = true; return; }
      const came = m.k < 0; m.off = false; Object.assign(m, { k, tx: X(k), ty: Y(k), tz: z, fx: came ? X(k) : m.x, fy: came ? Y(k) : m.y, fz: came ? z + 170 : m.z, landed: calm || fast, climb: came ? 0 : z - m.z, fell: came }); if (came) { m.x = m.tx; m.y = m.ty; m.z = m.fz; }
      m.wind = live && !came ? 95 : 0; m.t0 = t + m.wind + (came && calm ? i*90 : 0); m.dur = quick ? 1 : fast ? 150 : came ? 380 : calm ? 760 : 370 + Math.min(130, Math.abs(m.climb)*2.4); m.hop = came ? 0 : 22 + Math.abs(m.climb)*.34; if (live) busy = Math.max(busy, m.dur + m.wind);
    });
    // the houses: one more storey is drawn in light and falls into the drawing; several at once (another position) fold up out of the ground
    const up = [], down = []; for (let k = 0; k < 25; k++) { const v = g.h[k] + (g.d[k] ? 1 : 0), q = house[k]; if (v > q.to) up.push(k); else if (v < q.to) down.push(k); q.next = v; }
    const one = up.length === 1 && prev && live && house[up[0]].next === house[up[0]].to + 1, less = down.length === 1 && !up.length && live && house[down[0]].next === house[down[0]].to - 1, mid = up.length + down.length > 1 ? 12 : -1;
    for (const k of up) {
      const q = house[k], was = q.to; q.to = q.next; q.lift = null; if (one) { const wait = busy ? busy + 90 : 0; if (q.v !== was) { q.v = was; q.fold = null; q.zs = 1; } q.drop = { t0: t + wait + (ghost > .5 && gk === k ? 60 : 210), dur: q.to > 3 ? 500 : 410, h: q.to > 3 ? 170 : 250 }; plan = { k, from: t + wait*.8, till: q.drop.t0 + q.drop.dur, c: g.last?.c ?? 0 }; }
      else { q.drop = null; q.off = q.turn = 0; q.size = 1; if (quick) { q.v = q.to; q.zs = 1; q.fold = null; } else q.fold = { t0: t + (fast ? 0 : far(k, mid)*70 + 40), dur: fast ? 190 : 560, from: q.v ? q.zs : .02, to: 1, v: q.to }; }
    }
    for (const k of down) {
      const q = house[k]; q.to = q.next; q.drop = null; if (plan?.k === k) plan = null; if (quick || fast) { q.v = q.to; q.off = q.turn = 0; q.size = q.zs = 1; q.lift = q.fold = null; }
      else if (less) { q.fold = null; q.zs = 1; q.lift = { t0: t, dur: 340 }; } else { q.lift = null; q.fold = { t0: t + far(k, 12)*60, dur: 320, from: q.zs, to: q.to ? 1 : .02, v: q.to, sink: !q.to }; }
    }
    const dots = new Set(g.dots || []), L = g.last, heart = g.sel >= 0 && g.w[g.sel] >= 0 ? g.w[g.sel] : 12;
    for (let k = 0; k < 25; k++) {
      const q = house[k], had = q.wdot; q.wdot = dots.has(k) && !(g.shot && k === hot) ? 1 : 0; if (q.wdot) { const other = q.shot !== (g.shot ? 1 : 0); q.shot = g.shot ? 1 : 0; q.dc = g.turn; if (!had || other) q.pop = t + (busy ? busy*.75 : 0) + ((Math.atan2(Y(k) - Y(heart), X(k) - X(heart))/Math.PI + 1)*.5)*170; }      // they open one after another, round the figure
      const to = k === hot ? [.20, 2] : L && k === L.to ? [.12, .9] : L && k === L.build ? [.10, .7] : L && k === L.from ? [.07, .5] : [0, 0]; q.want = to[0]; q.wrim = to[1]; if (to[0]) q.mc = k === hot ? g.turn : L.c;
    }
    if (prev && g.sel >= 0 && g.sel !== prev.sel && live) Object.assign(men[g.sel], { hit: t, amp: -.10 });
    const w = g.win; if (w !== null && w !== undefined && w >= 0) { if (!prev || prev.win !== w) { wonAt = t + busy + 160; lamps = 0; hero = g.w.findIndex((k, i) => g.c[i] === w && k >= 0 && g.h[k] === 3 && !g.d[k]); } } else { wonAt = 0; hero = -1; if (bits.some(b => b.kind === 1)) bits = bits.filter(b => b.kind !== 1); }
  }
  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/110), go = (v, to, k = k1, eps = .004) => { const d = to - v; if (Math.abs(d) < eps) return to; busy = true; return v + d*k; }, party = wonAt && t >= wonAt && !S.still;
    men.forEach((m, i) => {
      const age = t - m.t0, u = Math.max(0, Math.min(1, age/m.dur)), dx = m.tx - m.fx, dy = m.ty - m.fy, d = Math.hypot(dx, dy) || 1; if (m.off) { m.size = go(m.size, 0, S.still ? 1 : 1 - Math.exp(-dt/70)); if (m.size < .02) { m.size = 0; m.off = false; } } else if (m.k >= 0) m.size = go(m.size, 1, S.still ? 1 : 1 - Math.exp(-dt/60));
      let sq = 1, lean = 0;
      if (u < 1) {
        busy = true; if (m.fell) { m.x = m.tx; m.y = m.ty; m.z = m.fz + (m.tz - m.fz)*u*u; sq = 1 + .16*u; }
        else if (age < 0) { const w = 1 + age/m.wind, e = Math.sin(w*Math.PI/2); m.x = m.fx; m.y = m.fy; m.z = m.fz; sq = 1 - .22*e; lean = -.16*e; }      // it crouches and leans back
        else { const e = ease(u), rise = m.tz > m.fz ? 1 - Math.pow(1 - u, 2.6) : Math.pow(u, 2.2); m.x = m.fx + dx*e; m.y = m.fy + dy*e; m.z = m.fz + (m.tz - m.fz)*rise + m.hop*Math.sin(Math.PI*u); sq = 1 + .20*Math.cos(Math.PI*u)**2*(u < .5 ? 1 : .8); lean = .34*Math.sin(Math.PI*Math.min(1, u*1.25))*(1 - u*.3); }
      } else { m.x = m.tx; m.y = m.ty; m.z = m.tz; if (!m.landed) { m.landed = true; if (m.k >= 0) { m.hit = t; m.amp = m.fell ? .34 : .28; if (!S.still) dust(t, m.x, m.y, m.z, m.fell ? 8 : 6, 13, .75); S.ring({ x: m.x, y: m.y, c: m.c, size: 130, amp: .5, dur: 700 }); const lv = HEAD.findIndex(z => Math.abs(z - m.tz) < 1) + 1; S.onland?.(m.climb > 2 ? 'turn' : 'step', m.climb > 2 ? lv*2 + (lv === 3 ? 1 : 0) : m.k); } } }
      if (t - m.hit < 700) { busy = true; sq -= spring(t, m.hit, m.amp); }
      const w = st?.win, over = w !== undefined && w !== null && t > wonAt;
      if (party && i === hero && m.landed) { const v = t - wonAt - 260, n = Math.floor(v/430), q = v/430 - n; if (v > 0 && n < 4) { busy = true; const h = [34, 30, 22, 12][n]; m.z = m.tz + h*4*q*(1 - q); sq += .16*Math.cos(2*Math.PI*q)*(q > .9 || q < .1 ? -1 : .5); } }      // the winner jumps for joy
      const sad = over && w !== m.c && m.k >= 0 ? 1 : 0; m.sad = go(m.sad || 0, sad, S.still ? 1 : 1 - Math.exp(-dt/300)); m.lx = lean*dx/d; m.ly = lean*dy/d + m.sad*.22; m.sq = Math.max(.55, sq - m.sad*.10);
      m.up = go(m.up, st && st.sel === i ? 1 : 0); m.i = go(m.i, m.k < 0 ? 0 : over ? (w === m.c ? 1.15 : .07) : .50 + .42*m.up, S.still ? 1 : 1 - Math.exp(-dt/(over ? 420 : 170)));
    });
    for (let k = 0; k < 25; k++) {
      const q = house[k];
      if (q.drop) {
        const D = q.drop, u = (t - D.t0)/D.dur; busy = true;
        if (u >= 0) {
          const f = Math.min(1, u), dome = q.to > 3; q.v = q.to; q.top = 0; q.size = Math.min(1, .55 + u*2.2); q.off = D.h*(1 - (dome ? f*f*(1.6 - .6*f) : Math.pow(f, 2.3))); q.turn = dome ? 0 : .85*Math.pow(1 - f, 1.7)*(k % 2 ? 1 : -1);
          if (u >= 1) {
            q.off = q.turn = 0; q.size = 1; q.drop = null; q.hit = t; const z = q.to > 3 ? HEAD[2] : FOOT[q.to - 1], c = st?.last?.c ?? 0; S.ring({ x: X(k), y: Y(k), c, size: dome ? 210 : 290, amp: dome ? .5 : .75, dur: 950 }); S.onland?.(dome ? 'dome' : 'block', k);
            if (dome) for (let i = 0; i < 9; i++) { const a = i/9*2*Math.PI; puff(X(k) + Math.cos(a)*24, Y(k) + Math.sin(a)*24, z + 6, { vx: -Math.sin(a)*46, vy: Math.cos(a)*46, vz: rnd(46, 74), drag: 1.6, r0: 3.6, r1: 1.4, a: 1, kind: 2 + c, born: t + i*22, life: 720 }); }
            else dust(t, X(k), Y(k), z, 11, HALF[q.to - 1] + 8, 1.15);
            for (const m of men) if (m.k >= 0 && m.landed && far(m.k, k) < 1.5) { m.hit = t + 30; m.amp = .10; }      // those who stand beside it feel it
          }
        }
      } else if (q.lift) { const u = Math.min(1, (t - q.lift.t0)/q.lift.dur); busy = true; q.off = 130*u*u; q.turn = -.7*u*u; q.size = 1 - u*u*u; if (u >= 1 || S.still) { q.v = q.to; q.lift = null; q.off = q.turn = 0; q.size = 1; } }
      else if (q.fold) { const F = q.fold, u = (t - F.t0)/F.dur; busy = true; if (u >= 0) { const f = Math.min(1, u); if (F.sink) q.zs = Math.max(.02, F.from*(1 - f*f)); else { if (q.v !== F.v) { q.v = F.v; q.top = q.lit; } q.zs = F.from + (1 - F.from)*back(f); } if (u >= 1) { q.v = q.to; q.zs = 1; q.fold = null; } } }
      const press = spring(t, q.hit, q.v > 3 ? .035 : .085, 11, 38), wave = party ? spring(t, wonAt + (hero >= 0 ? far(k, st.w[hero]) : 2)*130, -.075, 6, 17) : 0; if (t - q.hit < 700 || (party && t - wonAt < 1700)) busy = true; q.press = 1 - press - wave;
      const glad = party && t > wonAt + (hero >= 0 ? far(k, st.w[hero]) : 2)*130 ? .35 : 0, on = q.v > 0 && !(q.drop && q.v === 1) ? 1 + glad : 0; q.lit = go(q.lit, on, S.still ? 1 : 1 - Math.exp(-dt/(on > q.lit ? 420 : 200))); q.top = q.v > 0 && !q.drop && t - q.hit > 120 ? (q.top > 1 || S.still ? go(q.top, on) : q.top < Math.min(1, on) ? (busy = true, Math.min(1.001, q.top + dt/820)) : go(q.top, on)) : q.drop && q.v === q.to ? 0 : q.top;
      const late = q.wdot && t < q.pop; if (late) busy = true; q.a = go(q.a, q.want); q.rim = go(q.rim, q.wrim); if (q.wdot) { const u = S.still ? 1 : Math.max(0, Math.min(1, (t - q.pop)/300)); q.dot = back(u); if (u < 1) busy = true; } else q.dot = go(q.dot, 0, S.still ? 1 : 1 - Math.exp(-dt/55));
    }
    // the drawing of the storey to come: under the hand, or of a move just made until the storey fills it
    const mine = st && st.shot && hot >= 0, due = plan && t >= plan.from && t < plan.till; if (plan && t >= plan.till) plan = null; if (plan && !due) busy = true; if (mine) { gk = hot; gc = st.turn; gv = Math.min(4, house[hot].to + 1); } else if (due) { gk = plan.k; gc = plan.c; gv = house[gk].to; } ghost = go(ghost, mine || due ? 1 : 0, S.still ? 1 : 1 - Math.exp(-dt/(due ? 80 : 55)));
    if (wonAt && t < wonAt) busy = true; beam = go(beam, wonAt && t >= wonAt && hero >= 0 ? 1 : 0, S.still ? 1 : 1 - Math.exp(-dt/380));
    // lanterns let go over the town, one after another
    if (party && lamps < 20 && t > wonAt + 500 + lamps*230) { const from = house.map((q, k) => q.v ? k : -1).filter(k => k >= 0), k = from[Math.floor(Math.random()*from.length)] ?? 12; lamps++; puff(X(k) + rnd(-20, 20), Y(k) + rnd(-20, 20), headOf(house[k].v) + 12, { vx: rnd(-7, 7), vy: rnd(-7, 7), vz: rnd(44, 70), drag: 0, r0: 5.5, r1: 7.5, a: rnd(.8, 1.1), kind: 1, born: t, life: rnd(5200, 7000), sway: rnd(0, 6) }); } if (party && lamps < 20) busy = true;
    bits = bits.filter(b => t < b.born + b.life); for (const b of bits) { busy = true; if (t < b.born) continue; const q = dt/1000, f = Math.exp(-b.drag*q); b.vx *= f; b.vy *= f; if (b.kind !== 1) b.vz *= f; b.x += b.vx*q + (b.kind === 1 ? Math.sin(t/900 + b.sway)*9*q : 0); b.y += b.vy*q; b.z += b.vz*q; }
    // the water moves while anything does, and comes to rest a little after it
    const flow = S.still ? 0 : S.at === 'lobby' || busy ? 1 : 0; tide += (flow - tide)*(1 - Math.exp(-dt/(flow ? 240 : 700))); if (tide > .03) busy = true; else tide = 0; sea += dt*tide*.0011; clockT = t;
    return busy;
  }
  let clockT = 0;
  function fill(data) {
    let top = 1; data.fill(0); const row = r => r*N*4, t = clockT;
    for (let k = 0; k < 25; k++) {
      const q = house[k]; data.set([Math.min(3, q.v), q.v > 3 ? 1 : 0, q.lit*Math.min(1, q.zs), q.off], k*4); data.set([q.a, q.rim, q.dot > .01 ? q.dc : q.mc || 0, q.dot > .01 ? Math.min(1.2, q.dot) + 2*q.shot : 0], row(1) + k*4); data.set([q.size, Math.max(.02, q.zs*(q.press ?? 1)), q.turn, q.v > 3 ? q.lit : q.top], row(2) + k*4);
      if (q.v) top = Math.max(top, (q.v > 3 ? 102 : headOf(q.v)) + q.off);
    }
    men.forEach((m, i) => { data.set([m.x, m.y, m.z + m.up*7, m.size], (25 + i)*4); data.set([m.c, m.i, m.up, 0], row(1) + (25 + i)*4); data.set([m.lx, m.ly, m.sq, 0], row(2) + (25 + i)*4); if (m.size) top = Math.max(top, m.z + TALL + 14); });
    data[29*4] = sea; { const v = gv, l = Math.min(2, v - 1); data.set([X(gk), Y(gk), v > 3 ? 73 : FOOT[l], v > 3 ? 19 : HALF[l]], row(1) + 29*4); data.set([v > 3 ? 22 : HEAD[l] - FOOT[l], v > 3 ? 1 : 0, ghost, gc], row(2) + 29*4); }
    if (beam > .01 && hero >= 0) { const w = men[hero]; data.set([w.x, w.y, w.z + 30, beam], 30*4); data.set([w.c], row(1) + 30*4); }
    let n = 0; for (const b of bits) { if (t < b.born) continue; const u = (t - b.born)/b.life, a = b.kind === 1 ? Math.min(1, u*8)*Math.min(1, (1 - u)*3) : (1 - u)*(1 - u); data.set([b.x, b.y, b.z, b.r0 + (b.r1 - b.r0)*(1 - (1 - u)*(1 - u))], row(3) + n*4); data.set([b.a*a, b.kind], row(4) + n*4); n++; } data[31*4] = n;
    return top;
  }
  const boxes = (d, put) => {
    for (let k = 0; k < 25; k++) if (d[k*4] > .5) { const turn = Math.abs(d[(2*N + k)*4 + 2]) > .001; put(k, X(k), Y(k), turn ? 57 : 41, -5, ((d[k*4 + 1] > .5 ? 104 : headOf(d[k*4])) + d[k*4 + 3])*Math.max(1, d[(2*N + k)*4 + 1]) + 1); }
    for (let i = 25; i < 29; i++) if (d[i*4 + 3] > .01) { const l = (2*N + i)*4; put(i, d[i*4], d[i*4 + 1], 16 + 52*Math.max(Math.abs(d[l]), Math.abs(d[l + 1])), d[i*4 + 2] - 3, d[i*4 + 2] + 55*Math.max(1, d[l + 2])); }
    for (let i = 0; i < d[31*4]; i++) { const p = (3*N + i)*4, r = d[p + 3]*(d[(4*N + i)*4 + 1] > .5 ? 7 : 2.4); put(29, d[p], d[p + 1], r, d[p + 2] - r, d[p + 2] + r); }
  };
  // what a line of sight meets first: a figure, a house, the ground -> its cell
  function pick(o, d) {
    let best = 1e9, k = -1; const box = (x, y, r, z0, z1, c) => { let a = -1e9, b = 1e9; for (const [p, v, l, h] of [[o[0], d[0], x - r, x + r], [o[1], d[1], y - r, y + r], [o[2], d[2], z0, z1]]) { const i = 1/(v || 1e-9), m = (l - p)*i, n = (h - p)*i; a = Math.max(a, Math.min(m, n)); b = Math.min(b, Math.max(m, n)); } if (a < b && a > 0 && a < best) { best = a; k = c; } };
    if (st) { for (let c = 0; c < 25; c++) { const v = st.h[c] + (st.d[c] ? 1 : 0); for (let l = 0; l < Math.min(3, v); l++) box(X(c), Y(c), HALF[l], FOOT[l], HEAD[l], c); if (v > 3) box(X(c), Y(c), 20, 73, 95, c); } for (const m of men) if (m.k >= 0) box(m.tx, m.ty, 15, m.tz, m.tz + 55, m.k); }
    const t = -o[2]/d[2]; if (t < best) { const c = Math.floor(o[0]/100 + t*d[0]/100 + 2.5), r = Math.floor(o[1]/100 + t*d[1]/100 + 2.5); k = c < 0 || r < 0 || c > 4 || r > 4 ? -1 : r*5 + c; } return { cell: k, x: k < 0 ? 999 : X(k), y: k < 0 ? 999 : Y(k) };
  }
  window.TowerScene = { glsl: { both, view, grid: true }, n: N, rows: 5, apply, step, fill, boxes, pick, X, Y, headOf, pace: 1700,
    theme: { dark: { cTile: '#4b515c', cGroove: '#191d24', cWall: '#f1f3f7', cSky: '#0b0f16', cLamp: [.60, .62, .68] }, light: { cTile: '#eceae4', cGroove: '#b3aea3', cWall: '#f4f5f7', cSky: '#dfe8ee', cLamp: [.80, .77, .70] } },
    play: { tilt: .66, roll: -.07, zoom: .92, small: .885, H: 1250, y: .54 }, lobby: { roll: -.62, tilt: 1.13, zoom: .92, right: .03 }, end: { tilt: 1.0, roll: -.42 } };
})();
