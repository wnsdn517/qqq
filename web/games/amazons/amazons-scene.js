// What stands on the amazons board (see stage-scene.js): one sheet of clear ice with snow blown over its edges, eight archers in crested
// helmets, and the spikes that burst out of the ice where their arrows strike. What is closed stands up: it is seen at a glance.
//   state: {b: [100] -1 empty | 0 | 1 (an archer of that colour) | 2 a spike, own: {cell: 0|1} whose arrow raised it (shown in a past position),
//           last: {from, to, arrow, c}, sel: cell, dots: [cells], shot: bool (the dots are for the arrow), hot: cell, turn: 0 | 1, win, flip}
//   a cell is rank * 10 + file, rank 0 at the bottom
//   AmazonsScene is seen at a slant; AmazonsScene.above is the same from straight above (위에서 보기)
(() => {
  'use strict';
  const N = 100, PITCH = 50, COLS = 112, MEN = 100, BOLT = 108, BITS = 18, TALL = 47, SPIKE = 40, SIZE = 1.18, TAU = 2*Math.PI;
  const both = `
const float PITCH = 50., NC = 10., SPIKE = 40.;
// D(k, 0) = a cell: how far its spike is out (1: all of it), its owner's colour (how much, whose), how it is turned | D(k, 1) = tile: strength, rim, colour, dot (+2: a dot for the arrow)
// D(100 + i, 0) = an archer: x y z size | D(100 + i, 1) = colour, glow, where he looks, light on his edge | D(100 + i, 2) = how far he tips, which way, light at his feet
// D(108, 0) = the arrow in flight: x y z size, D(108, 1) = colour, how it points down, where to | D(i, 2) = a splinter: x y z size, D(i, 3) = strength
// D(20..21, 2) = ways: from, to, D(20..21, 3) = colour, strength | D(22, 2) = how many splinters
float slabSd(vec2 p){ return box2(p, vec2(260.), 22.) + (noise(p*.035) - .5)*5.; }
vec2 cellAt(vec2 id){ return (id - NC*.5 + .5)*PITCH; }
int cellNo(vec2 id){ return int((9. - id.y)*10. + id.x); }        // row 0 of the picture is the far rank
const vec2 DISC[6] = vec2[6](vec2(15.5, 2.), vec2(10.5, 9.), vec2(6.5, 18.), vec2(8., 27.), vec2(5.5, 37.), vec2(4., 44.));      // an archer's shadow: radius, height
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB;
  for (int i = 100; i < 108; i++) {
    vec4 a = D(i, 0), b = D(i, 1); if (a.w < .01) continue; vec2 l = p - a.xy; float d2 = dot(l, l); if (d2 > 14000.) continue; float e = max(sqrt(d2) - 15.*a.w, 0.), dark = 0.;
    s[b.x > .5 ? 1 : 0] += D(i, 2).z*(exp(-e/9.)*.34 + exp(-e/34.)*.10) + b.w*exp(-e/8.)*.6;
    for (int j = 0; j < 6; j++) { float h = DISC[j].y*a.w + a.z - base, w = 1.4 + h*.13; dark = max(dark, smoothstep(w, -w, length(l - dn*h) - DISC[j].x*a.w)); }
    s.z *= 1. - .86*dark; s.w *= 1. - .55*exp(-e/6.)*exp(-a.z/14.);
  }
  vec2 q = floor(p/PITCH + 5.);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > 9.) continue; float up = clamp(D(cellNo(c), 0).x, 0., 1.); if (up < .02) continue;
    vec2 l = p - cellAt(c); float H = SPIKE*.8*up, t = clamp(dot(l, dn)/dot(dn, dn), 0., H), w = 1.5 + t*.12; s.z *= 1. - .62*smoothstep(w, -w, length(l - dn*t) - mix(14., 2., t/H)); s.w *= 1. - .45*up*exp(-max(length(l) - 13., 0.)/6.);
  }
  for (int k = 20; k < 22; k++) { vec4 w = D(k, 2), c = D(k, 3); if (c.y < .01) continue; vec2 e = w.zw - w.xy; float m = clamp(dot(p - w.xy, e)/max(dot(e, e), 1.), 0., 1.), d = length(p - w.xy - e*m); s[c.x > .5 ? 1 : 0] += c.y*exp(-d*d/60.)*(.2 + .8*m); }
  return s;
}
`;
  const view = `
void table(vec3 ro, vec3 rd, float t0, inout Hit h){ h.t = t0; h.m = 11; h.n = vec3(0, 0, 1); }
void pieces(vec3 ro, vec3 rd, inout Hit h){ if (h.m == 1) h.m = 31; if (h.m == 2 || h.m == 0) { h.m = 30; h.t = 1e5; } }
vec3 snowC(){ return mix(vec3(.82, .89, .95), vec3(.210, .275, .345), uDark); }
// how far from a break in the ice: the borders between plates that once froze together
float rift(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), c = g + .1 + .8*vec2(hash(i + g), hash(i + g + 37.)) - f; float d = dot(c, c); if (d < a) { b = a; a = d; } else b = min(b, d); } return sqrt(b) - sqrt(a); }
// where one can go, where the arrow can go
float dotAt(vec4 t, vec2 l){ return t.w < .01 ? 0. : t.w > 1.5 ? (t.w - 2.)*smoothstep(1.5, .5, abs(abs(l.x) + abs(l.y) - 8.5) - .7) : t.w*smoothstep(6.6, 5.2, length(l)); }
vec3 ice(vec3 P, vec3 rd){
  vec2 id = clamp(floor(P.xy/PITCH + 5.), 0., 9.), l = P.xy - cellAt(id); int no = cellNo(id); vec4 t = D(no, 1), L = lm(P.xy); vec3 C = uPal[t.z > .5 ? 1 : 0], lit = shine(P.xy);
  vec3 r = refract(rd, vec3(0, 0, 1), 1./1.31); vec2 in1 = r.xy/max(-r.z, .2), a = P.xy + in1*9., b = P.xy + in1*34.;
  // the deep, then what is frozen into it: veils of old cracks, bubbles, and frost on the top
  float d = noise(b*.0075 + 2.)*.65 + noise(b*.021)*.35; vec3 base = mix(mix(vec3(.30, .56, .74), vec3(.52, .76, .88), d), mix(vec3(.006, .034, .070), vec3(.016, .086, .140), d), uDark), pale = mix(vec3(.90, .97, 1.), vec3(.20, .34, .44), uDark);
  base *= 1. + (mod(id.x + id.y, 2.) - .5)*mix(.13, .34, uDark);
  float c1 = rift(a*.0088 + 3.), fade = smoothstep(.34, .62, noise(a*.013 + 20.)); base = mix(base, pale, (smoothstep(.020, .0, c1)*.55 + smoothstep(.13, .0, c1)*.16)*fade);
  vec2 g = b/17., gi = floor(g); float hs = hash(gi + 5.); if (hs > .90) base = mix(base, pale, smoothstep(.17, .05, length(fract(g) - .3 - .4*vec2(hash(gi), hash(gi + 11.))))*.30);
  base = mix(base, pale, .05*noise(P.xy*.35) + .05*noise(P.xy*.05));
  // the squares are only scored into it, as by a blade
  vec2 e = PITCH*.5 - abs(l + (vec2(noise(P.yx*.09), noise(P.xy*.09 + 7.)) - .5)*1.1); float s = min(e.x, e.y), line = smoothstep(1.25, .35, s)*(.72 + .28*noise(P.xy*.2)), dip = smoothstep(3.4, 1.0, s)*(1. - line);
  base = mix(base*(1. - .20*dip), mix(vec3(1.), vec3(.42, .60, .70), uDark), line*mix(.80, .52, uDark));
  // around a spike the sheet is broken: dark water, a bright ragged edge, cracks running out
  float up = clamp(D(no, 0).x, 0., 1.);
  if (up > .02) { float an = atan(l.y, l.x), jag = (noise(vec2(an*2.4 + id.x*7.1, id.y*5.3)) - .5)*7., q = length(l) - 18.*min(1., up*1.6) - jag, ray = pow(abs(sin(an*3.5 + id.x*3. + id.y)), 40.)*smoothstep(24., 15., length(l)); vec3 water = mix(vec3(.05, .19, .33), vec3(.002, .009, .018), uDark); base = mix(base, water, smoothstep(1., -1., q)*.85); base = mix(base, pale*1.3, (exp(-abs(q)/1.1)*.8 + ray*.35)*up); }
  vec3 col = base*(amb()*1.15*L.w + cLamp*uKey.z*1.15*L.z*L.w + lit*mix(1.0, 4.2, uDark)*L.w);
  vec3 R = reflect(rd, normalize(vec3((noise(P.xy*.06) - .5)*.05, (noise(P.xy*.06 + 30.) - .5)*.05, 1.))); float f = .03 + .97*pow(1. - max(-rd.z, 0.), 5.);
  col += mix(vec3(.75, .88, 1.), vec3(.10, .24, .30), uDark)*(f*1.1 + .025)*L.w + cLamp*pow(max(dot(R, uKey), 0.), 26.)*mix(.10, .16, uDark)*L.z + shine(P.xy + R.xy/max(R.z, .25)*14.)*mix(.03, .10, uDark);
  float edge = line*.9 + dip*.25; col += waves(P.xy, sign(l)*(e.x < e.y ? vec2(1, 0) : vec2(0, 1)), edge, true);
  if (t.x > .002) col = mark(col, C, t.x*(.55*smoothstep(1.2, 4., s) + t.y*smoothstep(1.6, .6, abs(s - 3.))*mix(2.4, 1.7, uDark)));
  return mark(col, C, dotAt(t, l)*mix(.74, .95, uDark));
}
float drift(vec2 p){ return noise(p*.09)*3. + noise(p*.30)*.7; }
vec3 snow(vec3 P){
  vec4 L = lm(P.xy); vec2 e = vec2(1.2, 0); float o = slabSd(P.xy), h = drift(P.xy); vec3 n = normalize(vec3(h - drift(P.xy + e.xy), h - drift(P.xy + e.yx), 1.6));
  return snowC()*(amb()*1.1*L.w + cLamp*max(dot(n, uKey), 0.)*1.05*L.z*L.w + shine(P.xy)*mix(.8, 2.4, uDark))*(1. - .22*smoothstep(-6., 0., o)) + seats(P.xy, 90.)*.10;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; if (h.m == 30) { gA = 0.; return vec3(0.); }
  if (h.m == 31) {
    float an = atan(P.y, P.x), cap = smoothstep(-9., -4., P.z + (noise(vec2(an*24., 3.)) - .5)*7.), v = noise(vec2(an*40., P.z*.05)); vec3 wall = mix(mix(vec3(.34, .62, .80), vec3(.70, .88, .96), v), mix(vec3(.012, .050, .085), vec3(.050, .140, .190), v), uDark)*(.6 + .4*smoothstep(-30., 0., P.z));
    return mix(wall, snowC(), cap)*(amb()*.9 + cLamp*max(dot(h.n, uKey), 0.)*1.1 + seats(P.xy, 130.)*mix(.2, 1.2, uDark));
  }
  float b = box2(P.xy, vec2(251.5), 5.) + (noise(P.xy*.055) - .5)*6. + (noise(P.xy*.21) - .5)*2.; vec3 col = b < 1.5 ? ice(P, rd) : vec3(0.); return b > -2.5 ? mix(col, snow(P), smoothstep(-2.5, 1.5, b)) : col;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); int n = int(D(22, 2).x + .5); for (int i = 0; i < n; i++) { vec4 q = D(i, 2); vec3 d = q.xyz - ro; float t = min(dot(d, rd), T + 2.), b = dot(d - rd*t, d - rd*t)/(q.w*q.w); if (b < 8.) s += vec3(.55, .82, 1.)*D(i, 3).x*exp(-b*1.6); }
  return s*mix(.6, 1., uDark);
}
`;
  const mesh = {
    vert: `
void pose(int i, vec3 p, vec3 n, out vec3 P, out vec3 N, out mat3 M){
  vec4 a = D(i, 0), b = D(i, 1);
  if (i < 100) { float c = cos(a.w), s = sin(a.w), w = mix(.7, 1., min(a.x*1.4, 1.)); M = mat3(c, s, 0., -s, c, 0., 0., 0., 1.); P = vec3((float(i % 10) - 4.5)*50., (4.5 - float(i/10))*50., (a.x - 1.)*44.) + M*(p*vec3(w, w, 1.)); N = M*n; return; }
  float c = cos(b.z), s = sin(b.z); mat3 Y = mat3(c, s, 0., -s, c, 0., 0., 0., 1.);
  if (i == 108) { float u = cos(b.y), v = sin(b.y); M = Y*mat3(u, 0., -v, 0., 1., 0., v, 0., u); P = a.xyz + M*p*a.w; N = M*n; return; }
  vec4 e = D(i, 2); float ca = cos(e.x), sa = sin(e.x); vec2 f = vec2(cos(e.y), sin(e.y)), g = vec2(-f.y, f.x);
  M = mat3(vec3(f.x*f*ca + g.x*g, -f.x*sa), vec3(f.y*f*ca + g.y*g, -f.y*sa), vec3(f*sa, ca))*Y; P = a.xyz + M*p*a.w; N = M*n;
}`,
    frag: `
vec3 body(int i, vec3 q, float code, mat3 M, vec3 P, vec3 N, vec3 ro, vec3 rd){
  int k = int((code + .01)*.5); float ao = clamp(code - 2.*float(k), 0., 1.), nv = max(dot(N, -rd), 0.), dif = max(dot(N, uKey), 0.); vec4 L = lm(P.xy); vec3 R = reflect(rd, N), H = normalize(uKey - rd); float sp = max(dot(N, H), 0.);
  if (k == 3) {                                             // ice: dark at the root, light at the point, its edges catch the lamp
    vec4 a = D(i, 0); float h = clamp(P.z/40., 0., 1.), rim = pow(ao, 7.), n = noise(q.xz*.16 + q.y*.2 + a.w); vec3 root = mix(vec3(.015, .16, .40), vec3(.030, .200, .330), uDark), high = mix(vec3(.16, .52, .84), vec3(.56, .90, 1.05), uDark), c = mix(root, high, clamp(h*1.05 + (n - .5)*.35, 0., 1.)); c = mix(c, uPal[a.z > .5 ? 1 : 0]*.8, a.y*.30*(1. - h));
    vec3 col = c*(amb()*1.25 + cLamp*(.30 + 1.05*dif)) + c*cLamp*pow(max(dot(-N, uKey)*.5 + .5, 0.), 2.)*.35;      // some of it comes through
    col += mix(vec3(1.), vec3(.55, .82, .95), uDark)*rim*mix(.34, .20, uDark)*(.35 + .65*h) + cLamp*pow(sp, 60.)*1.3; col += mix(vec3(.80, .92, 1.), vec3(.16, .34, .42), uDark)*pow(1. - nv, 3.)*.55 + (uPal[0]*L.x + uPal[1]*L.y)*exp(-P.z/14.)*mix(.2, 1.1, uDark); return col;
  }
  bool bolt = i == 108; vec4 b = D(i, 1); vec3 C = uPal[b.x > .5 ? 1 : 0], sky = amb(), under = mix(vec3(.45, .68, .82), vec3(.030, .085, .125), uDark)*(sky + cLamp*.5*L.z)*.9; float on = bolt ? 1. : clamp(b.y, 0., 1.5);
  vec3 base = k == 0 ? C*(C*.30 + .70)*mix(.90, 1.08, uDark) : k == 1 ? mix(vec3(.80, .84, .90), vec3(.62, .68, .76), uDark) : mix(vec3(.42, .27, .16), vec3(.78, .60, .38), uDark);
  if (k == 1 && !bolt && q.z > 32.5 && q.x > 1.5) { float eyes = smoothstep(1.35, .85, abs(q.z - 38.3 - abs(q.y)*.18))*smoothstep(4.2, 3.6, abs(q.y)), slit = smoothstep(1.05, .65, abs(q.y))*smoothstep(38.6, 38., q.z); base *= 1. - .94*max(eyes, slit); }      // the helmet's opening
  if (k == 0 && !bolt && q.z < 5.2 && q.z > .6) base *= .72;
  float shut = ao*ao*(1.5 - .5*ao); vec3 col = base*(mix(under, sky*1.2, N.z*.5 + .5)*shut + cLamp*1.45*dif*mix(.45, 1., ao));
  float metal = k == 1 ? 1. : k == 0 ? .35 : .25; col += (cLamp*(pow(sp, 48.)*1.5 + pow(sp, 9.)*.14) + sky*pow(1. - nv, 4.)*.5 + under*max(-R.z, 0.)*.25)*metal*shut; if (k == 1) col += sky*.25*smoothstep(.1, .9, R.z)*shut;
  col += mix(vec3(.6, .8, 1.), vec3(.35, .75, .85), uDark)*pow(1. - nv, 3.)*max(dot(N, normalize(vec3(-uKey.xy, .3))), 0.)*mix(.12, .34, uDark)*ao;      // the sky behind draws his edge
  if (!bolt) { col *= mix(.34, 1., min(on, 1.)); col += C*max(on - 1., 0.)*.25 + (C*mix(.9, 1.5, uDark) + .04)*b.w*(pow(1. - nv, 2.)*1.1 + smoothstep(9., 0., q.z)*.30)*shut; }
  // a mark on the ice shines through whoever stands before it
  float z = -ro.z/rd.z; vec3 F = ro + rd*z; vec2 id = floor(F.xy/PITCH + 5.); if (!bolt && min(id.x, id.y) >= 0. && max(id.x, id.y) < 10.) { vec4 m = D(cellNo(id), 1); vec2 o = cellAt(id); if (m.w > .01 && distance(o, D(i, 0).xy) > 25.) col = mark(col, uPal[m.z > .5 ? 1 : 0], dotAt(m, F.xy - o)*.75); }
  return col;
}`,
    build, list(d, put) { for (let k = 0; k < N; k++) if (d[k*4] > .02) put(2 + (k*7 + Math.floor(k/10)*3) % 3, k); for (let i = 0; i < 8; i++) if (d[(MEN + i)*4 + 3] > .01) put(0, MEN + i); if (d[BOLT*4 + 3] > .01) put(1, BOLT); },
  };

  // ---------- the shapes ----------
  // A corner carries its shade (0..1) and, in steps of two, what it is made of: 0 the player's colour, 1 pale metal, 2 wood, 3 ice (there the shade says how near an edge it is)
  let made = null;
  function build() {
    if (made) return made;
    const V = [], I = [], parts = []; let first = 0;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]], dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v/l); }, mix = (a, b, u) => a.map((v, i) => v + (b[i] - v)*u), cl = v => Math.max(0, Math.min(1, v));
    const corner = (p, s, n) => { V.push(p[0], p[1], p[2], s, n[0], n[1], n[2], 0); return V.length/8 - 1; }, pos = i => [V[i*8], V[i*8 + 1], V[i*8 + 2]], nor = i => [V[i*8 + 4], V[i*8 + 5], V[i*8 + 6]];
    const tri = (a, b, c) => { const p = pos(a), w = cross(sub(pos(b), p), sub(pos(c), p)), n = nor(a).map((v, i) => v + nor(b)[i] + nor(c)[i]); if (Math.hypot(...w) < 1e-6) return; if (dot(w, n) > 0) I.push(a, c, b); else I.push(a, b, c); };
    const part = () => { parts.push([first, I.length - first]); first = I.length; };
    // a surface at(u, v), closed in u, around the line mid(v)
    function skin(at, mid, nu, nv, mat, ao) {
      const E = 1e-3, normal = (u, v) => { const a = Math.max(0, v - E), b = Math.min(1, v + E); return unit(cross(sub(at(u + E, v), at(u - E, v)), sub(at(u, b), at(u, a)))); }, sign = dot(normal(.13, .5), sub(at(.13, .5), mid(.5))) > 0 ? 1 : -1, rows = [];
      for (let j = 0; j <= nv; j++) { const v = j/nv, row = []; for (let i = 0; i <= nu; i++) { const u = i/nu, p = at(u, v), n = normal(u, Math.max(.002, Math.min(.998, v))).map(q => q*sign); row.push(corner(p, 2*mat + cl(ao(p, n)), n)); } rows.push(row); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { tri(rows[j][i], rows[j + 1][i], rows[j][i + 1]); tri(rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]); }
    }
    const spline = P => v => { const n = P.length - 1, x = Math.min(n - 1e-6, Math.max(0, v*n)), i = Math.floor(x), t = x - i, g = k => P[Math.max(0, Math.min(n, k))], [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return b.map((q, k) => .5*(2*q + (c[k] - a[k])*t + (2*a[k] - 5*q + 4*c[k] - d[k])*t*t + (3*q - a[k] - 3*c[k] + d[k])*t*t*t)); };
    const straight = P => v => { const n = P.length - 1, x = Math.min(n - 1e-6, v*n), i = Math.floor(x); return mix(P[i], P[i + 1], x - i); };
    // a tube along a line of [x, y, z, radius], its ends closed
    function tube(P, mat, ao, nu = 8, nv = 14, flat = 1) {
      const c = spline(P), way = v => unit(sub(c(Math.min(1, v + .01)), c(Math.max(0, v - .01))));
      skin((u, v) => { const p = c(v), t = way(v), a = unit(Math.abs(t[1]) > .9 ? cross(t, [1, 0, 0]) : cross(t, [0, 1, 0])), b = cross(t, a), r = Math.max(0, p[3])*Math.min(1, Math.sqrt(Math.max(0, Math.min(v, 1 - v)*nv*1.2))), x = Math.cos(u*TAU)*r, y = Math.sin(u*TAU)*r*flat; return [0, 1, 2].map(i => p[i] + a[i]*x + b[i]*y); }, v => c(v), nu, nv, mat, ao);
    }
    const from = z => p => .62 + .38*cl((p[2] - z)/16);

    // the archer looks along +x: a round foot, a robe in folds, a belt, a helmet with its crest, two arms, the bow and the quiver
    const foot = straight([[0, 0], [15.4, 0], [16, 1], [16, 2.8], [15.2, 3.8], [13, 4.6], [6, 4.7]]);
    skin((u, v) => { const [r, z] = foot(v), a = u*TAU; return [r*Math.cos(a), r*Math.sin(a), z]; }, () => [0, 0, 2.5], 40, 24, 0, (p, n) => n[2] > .7 ? .35 + .65*cl((Math.hypot(p[0], p[1]) - 10)/4) : .85);
    const robe = spline([[12.2, 4.2], [11, 8.4], [8.6, 14], [6, 19.4], [6.7, 24], [7.3, 28], [5.6, 31], [2.8, 32.6], [2.4, 35]]), slim = z => cl((z - 12)/12), wave = a => 9*a + .6*Math.sin(2*a);
    skin((u, v) => { const [r, z] = robe(v), a = u*TAU, fold = 1 + .085*Math.cos(wave(a))*cl((19 - z)/13); return [r*fold*Math.cos(a)*(1 - .16*slim(z)), r*fold*Math.sin(a)*(1 + .14*slim(z)), z]; }, v => [0, 0, robe(v)[1]], 72, 30, 0, p => (.55 + .45*cl((p[2] - 4)/9))*(1 - .30*cl((19 - p[2])/13)*(.5 - .5*Math.cos(wave(Math.atan2(p[1], p[0])))))*(p[2] > 31 ? .55 : 1));
    skin((u, v) => { const a = u*TAU, b = v*TAU, r = 6.3 + .9*Math.cos(b); return [r*Math.cos(a)*.95, r*Math.sin(a)*1.08, 19.6 + 1.2*Math.sin(b)]; }, () => [0, 0, 19.6], 36, 8, 2, () => .85);
    const head = [.5, 0, 37.8];
    skin((u, v) => { const a = u*TAU, b = (v - .5)*Math.PI, k = Math.cos(b), z = Math.sin(b); return [head[0] + 5.1*k*Math.cos(a)*(z < 0 ? 1 + .06*z : 1), 4.7*k*Math.sin(a), head[2] + (z < 0 ? 5.6 : 5.4)*z]; }, () => head, 32, 20, 1, p => .62 + .38*cl((p[2] - 33)/4));
    const arc = v => .30 + v*3.5;
    skin((u, v) => { const w = arc(v), a = u*TAU, end = Math.sqrt(Math.max(0, Math.min(1, Math.min(v, 1 - v)*9))), r = 7.4 + .4*Math.sin(v*Math.PI) + (3.1 + .5*v)*end*Math.cos(a); return [head[0] + r*Math.cos(w), 1.35*end*Math.sin(a), head[2] + r*Math.sin(w)]; }, v => { const w = arc(v); return [head[0] + 7.4*Math.cos(w), 0, head[2] + 7.4*Math.sin(w)]; }, 14, 40, 0, p => .72 + .28*cl((Math.hypot(p[0] - head[0], p[2] - head[2]) - 5)/4));
    tube([[0, 6.4, 29.4, 2.6], [4.4, 8.6, 27.4, 2.2], [9.4, 6.8, 27.4, 1.9], [14.4, 4.2, 28.6, 1.8]], 1, from(16)); tube([[0, -6.4, 29.4, 2.6], [-1.4, -10, 25.4, 2.2], [1.2, -10.6, 21.4, 1.9], [5.4, -8.4, 19, 1.8]], 1, from(16));
    tube([[9, 4, 47.4, .55], [12.6, 4, 43.6, .9], [15.6, 4, 36.4, 1.25], [14.6, 4, 28.7, 1.45], [15.6, 4, 21, 1.25], [12.6, 4, 13.8, .9], [9, 4, 10, .55]], 2, () => .95, 8, 36); tube([[9.2, 4, 47, .38], [9.2, 4, 28.7, .38], [9.2, 4, 10.4, .38]], 1, () => .9, 5, 4);
    tube([[-6, -4.6, 18, 1.9], [-7.4, -.6, 25.4, 2.1], [-8.6, 3.2, 32.4, 2.2]], 2, () => .8, 10, 10); for (const [x, y] of [[0, 0], [1.1, .9], [-.6, 1.2]]) tube([[-8.4 + x, 3 + y, 32, .5], [-9 + x, 4.4 + y, 35, .9], [-9.4 + x, 5.4 + y, 37.6, .4]], 0, () => .95, 5, 5);
    part();
    // the arrow points along +x
    tube([[-14, 0, 0, .75], [0, 0, 0, .75], [11, 0, 0, .75]], 2, () => 1, 7, 6); tube([[10, 0, 0, 1.2], [12, 0, 0, 2.3], [17.5, 0, 0, .3]], 1, () => 1, 8, 8);
    for (const up of [0, 1]) skin((u, v) => { const a = u*TAU, w = 2.7*Math.sqrt(Math.max(0, Math.sin(Math.PI*v)))*Math.cos(a), t = .3*Math.sin(a); return [-15.5 + 7.5*v, up ? t : w, up ? w : t]; }, v => [-15.5 + 7.5*v, 0, 0], 8, 8, 0, () => 1); part();
    // the spikes: six-sided columns that lean out of one root. Every face has a middle, so that its edges can be told
    const face = (P, inside) => { const c = P.reduce((a, p) => a.map((v, i) => v + p[i]/P.length), [0, 0, 0]); let n = unit(cross(sub(P[1], P[0]), sub(P[2], P[0]))); if (dot(n, sub(c, inside)) < 0) n = n.map(v => -v); const m = corner(c, 6, n), e = P.map(p => corner(p, 7, n)); e.forEach((k, i) => tri(m, k, e[(i + 1) % e.length])); };
    function column(x, y, lean, way, r, h, tip, turn) {
      const dx = Math.cos(way)*lean, dy = Math.sin(way)*lean, z1 = h - tip, off = i => 2.2*Math.sin(i % 6*2.1 + turn*3), at = (z, R, i, d = 0) => [x + dx*z + Math.cos(turn + i*TAU/6)*R, y + dy*z + Math.sin(turn + i*TAU/6)*R, z + d], top = [x + dx*h + Math.cos(turn)*r*.25, y + dy*h, h];
      for (let i = 0; i < 6; i++) { const j = i + 1, a = at(z1, r*.86, i, off(i)), b = at(z1, r*.86, j, off(j)); face([at(-6, r, i), at(-6, r, j), b, a], [x + dx*z1/2, y + dy*z1/2, z1/2]); face([a, b, top], [x + dx*z1, y + dy*z1, z1 - 4]); }
    }
    for (const [seed, n] of [[1, 6], [2, 5], [3, 7]]) {
      let q = seed*7919; const rnd = () => (q = q*16807 % 2147483647)/2147483647; column(0, 0, .05, seed*2, 7.4, SPIKE - seed % 2*3, 13, seed);
      for (let i = 0; i < n; i++) { const a = (i + .35*rnd())*TAU/n, r = 3.2 + 2.2*rnd(); column(Math.cos(a)*8.6, Math.sin(a)*8.6, .24 + .16*rnd(), a, r, 13 + 15*rnd(), 7 + 3*rnd(), a*3); } part();
    }
    return made = { at: new Float32Array(V), index: V.length/8 > 65535 ? new Uint32Array(I) : new Uint16Array(I), parts };
  }

  // ---------- what goes on ----------
  const at = k => [((k % 10) - 4.5)*PITCH, (4.5 - Math.floor(k/10))*PITCH], cl = v => Math.max(0, Math.min(1, v)), sm = v => v*v*(3 - 2*v), out = t => 1 - Math.pow(1 - t, 3), ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2;
  const spike = Array.from({ length: N }, (_, k) => ({ z: 0, to: 0, from: 0, t0: 0, dur: 1, own: 0, tint: 0, mix: 0, shot: false, yaw: (k*2.39996) % TAU }));
  const tile = Array.from({ length: N }, () => ({ a: 0, rim: 0, c: 0, dot: 0, shot: 0, want: 0, wrim: 0, wdot: 0 }));
  let men = [], st = null, ways = [], bolt = null, hot = -1, ghost = 0, bits = [];
  const home = y => (y > 0 ? -Math.PI/2 : Math.PI/2) + .85;      // half turned to the side, so that the bow is seen
  const nearest = (a, b) => { while (b - a > Math.PI) b -= TAU; while (a - b > Math.PI) b += TAU; return b; };

  function apply(g, calm, t) {
    const prev = st, S = StageScene, fast = !!g.fast && !S.still; st = g; hot = g.hot ?? -1;
    if (fast) {      // stepped through quickly: whatever is on its way goes straight to its place
      bolt = null; ways = []; bits = []; for (const o of men) if (!o.landed || t < o.t0 + (o.wind || 0) + o.dur) o.chase = o.landed = true;
      for (const q of spike) if (q.shot || t < q.t0) { q.from = q.z; q.t0 = t; q.dur = 180; q.shot = false; }
    }
    // the same archers as before, each to his new cell
    for (const c of [0, 1]) {
      const now = []; g.b.forEach((v, k) => { if (v === c) now.push(k); });
      const mine = men.filter(o => o.c === c), stay = mine.filter(o => now.includes(o.cell)), free = now.filter(k => !stay.some(o => o.cell === k)), move = mine.filter(o => !stay.includes(o));
      for (const k of free) {
        const [x, y] = at(k), o = move.sort((p, q) => Math.hypot(p.tx - x, p.ty - y) - Math.hypot(q.tx - x, q.ty - y)).shift();
        if (!o) { men.push({ c, cell: k, x, y, tx: x, ty: y, fx: x, fy: y, z: 0, i: 0, dim: 1, t0: -1e9, dur: 1, hop: 0, landed: true, up: 0, rim: 0, tip: 0, way: 0, yaw: home(y), face: home(y) }); continue; }
        o.fx = o.x; o.fy = o.y; o.tx = x; o.ty = y; o.cell = k; o.t0 = t; const far = Math.hypot(x - o.fx, y - o.fy); o.wind = calm || S.still ? 0 : 130; o.dur = S.still ? 1 : calm ? 900 : 190 + far*.62; o.hop = calm ? 26 : 8; o.calm = calm; o.landed = calm || fast; o.chase = fast; o.way = Math.atan2(y - o.fy, x - o.fx); o.face = calm ? home(y) : o.way;
        if (!calm && !fast) { ways = ways.filter(w => w.o !== o); ways.push({ o, x: o.fx, y: o.fy, t0: t + o.wind, dur: 900, c }); }
      }
      men = men.filter(o => o.c !== c || !move.includes(o));
    }
    // spikes: one new one is an arrow's; several at once (another position) come up together
    const fresh = [];
    for (let k = 0; k < N; k++) {
      const q = spike[k], stands = g.b[k] === 2; q.own = g.own?.[k] ?? q.own; q.tint = g.own ? 1 : 0;
      if (stands && !q.to) fresh.push(k);
      else if (!stands && q.to) { q.from = q.z; q.to = 0; q.t0 = t + (calm ? Math.random()*250 : 0); q.dur = S.still ? 1 : fast ? 180 : 320; q.shot = false; }
    }
    const one = fresh.length === 1 && prev && !fast && !S.still, mover = one && g.last ? men.find(o => o.cell === g.last.to) : null, wait = mover && t - mover.t0 < mover.dur ? mover.wind + mover.dur + 60 : 0;
    fresh.forEach(k => {
      const q = spike[k]; q.from = q.z; q.to = 1;
      if (one && g.last) {      // he turns, draws, the arrow flies, and the ice bursts up where it strikes
        const [x, y] = at(k), [x0, y0] = at(g.last.to), load = 260, fly = 70 + Math.hypot(x - x0, y - y0)*.42;
        bolt = { x0, y0, x, y, load: t + wait, t0: t + wait + load, dur: fly, c: g.last.c, k, yaw: Math.atan2(y - y0, x - x0), o: mover }; q.own = g.last.c; q.t0 = t + wait + load + fly; q.dur = 620; q.shot = true; q.said = false;
      } else { q.t0 = t + (calm ? 120 + Math.random()*260 : 0); q.dur = S.still ? 1 : fast ? 180 : 420; q.shot = false; }
    });
    const dots = new Set(g.dots || []), late = one ? 950 : prev && ways.some(w => w.t0 > t) ? 380 : 0;
    for (let k = 0; k < N; k++) {
      const q = tile[k], L = g.last; q.wdot = dots.has(k) && k !== hot ? 1 : 0; if (q.wdot) { q.shot = g.shot ? 1 : 0; q.c = g.turn; if (late && q.dot < .05) q.wait = t + late; }
      const own = k === hot || k === g.sel, to = k === hot ? [.34, 1.2] : own ? [.22, 1] : L && k === L.to ? [.20, .8] : L && k === L.from ? [.10, .5] : [0, 0]; q.want = to[0]; q.wrim = to[1]; if (to[0]) q.c = own ? g.turn : L.c;
    }
  }
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms = 110) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
    for (const o of men) {
      if (o.chase) { o.x = go(o.x, o.tx, 70); o.y = go(o.y, o.ty, 70); if (Math.hypot(o.x - o.tx, o.y - o.ty) < .2) { o.x = o.tx; o.y = o.ty; o.chase = false; o.t0 = -1e9; } }
      const age = t - o.t0 - (o.wind || 0), q = Math.min(1, age/o.dur), v = Math.max(0, q), on = st && st.sel === o.cell ? 1 : 0, e = o.calm ? ease(v) : 1 - Math.pow(1 - Math.pow(v, 1.6), 2.6), moving = q < 1 && !o.chase; let lean = 0;
      if (!o.chase) { o.x = q < 1 ? o.fx + (o.tx - o.fx)*e : o.tx; o.y = q < 1 ? o.fy + (o.ty - o.fy)*e : o.ty; } o.up = go(o.up, on, 80);
      if (moving && !o.calm) lean = age < 0 ? -.10*Math.sin(Math.PI*.5*(1 + age/o.wind)) : .17*Math.sin(TAU*Math.pow(v, .75)); o.z = (moving ? o.hop*Math.sin(Math.PI*v) : 0) + o.up*7;
      if (q < 1) busy = true; else if (!o.landed) { o.landed = true; S.ring({ x: o.tx, y: o.ty, c: o.c, size: 135, amp: .55, dur: 800 }); S.onland?.('orb', o.cell); }
      const b = bolt && bolt.o === o ? bolt : null; if (b && t >= b.load - 60) o.face = b.yaw; o.yaw = go(o.yaw, nearest(o.yaw, o.face), 75);
      if (b && t > b.load) { const u = (t - b.load)/(b.t0 - b.load), p = t - b.t0; o.way = b.yaw; lean = u < 1 ? -.13*sm(cl(u)) : .10*Math.exp(-p/90) - .23*Math.exp(-p/40); }      // he draws, and lets go
      o.tip = Math.abs(lean) > .001 ? lean : go(o.tip, 0, 80);
      const w = st?.win, lost = w != null && w !== o.c; o.i = go(o.i, w == null ? .55 + .35*on : lost ? .10 : 1.2, w == null ? 170 : 420); o.dim = go(o.dim, lost ? .25 : w != null ? 1.3 : 1, 420); o.rim = go(o.rim, on ? .8 : 0, 90);
    }
    ways = ways.filter(w => t - w.t0 < w.dur); if (ways.length) busy = true;
    if (bolt) { busy = true; if (t > bolt.load && !bolt.loud) { bolt.loud = true; S.onland?.('load', bolt.k); } if (t > bolt.t0 && !bolt.said) { bolt.said = true; S.onland?.('shot', bolt.k); } if (t > bolt.t0 + bolt.dur + 700) bolt = null; }
    for (let k = 0; k < N; k++) {
      const q = spike[k], u = cl((t - q.t0)/q.dur);
      if (q.z !== q.to || u < 1) {
        busy = true; if (t >= q.t0) q.z = q.to ? q.from + (1 - q.from)*(q.shot ? (v => v >= 1 ? 1 : 1 + 2.9*Math.pow(v - 1, 3) + 1.9*Math.pow(v - 1, 2))(Math.min(1, u*2.6)) : out(u)) : q.from*(1 - u*u);
        if (q.shot && u > .01 && !q.said) {
          q.said = true; const [x, y] = at(k); S.ring({ x, y, c: q.own, size: 200, amp: .5, dur: 850 }); S.onland?.('ice', k);
          for (let i = 0; i < BITS; i++) { const a = Math.random()*TAU, v = 30 + 90*Math.random(); bits.push({ x: x + Math.cos(a)*8, y: y + Math.sin(a)*8, z: 6, vx: Math.cos(a)*v, vy: Math.sin(a)*v, vz: 90 + 150*Math.random(), r: 1.1 + 1.5*Math.random(), t0: t, life: 420 + 380*Math.random() }); } bits = bits.slice(-BITS);
        }
        if (u >= 1) { q.z = q.to; q.shot = false; }
      }
      q.mix = go(q.mix, q.tint*.5);
      const m = tile[k], late = m.wait && t < m.wait; if (late) busy = true; m.a = go(m.a, m.want); m.rim = go(m.rim, m.wrim); m.dot = go(m.dot, late ? 0 : m.wdot);
    }
    ghost = go(ghost, st?.shot && hot >= 0 && st.b[hot] < 0 ? .5 : 0, 60);
    bits = bits.filter(b => t < b.t0 + b.life); for (const b of bits) { busy = true; const q = dt/1000; b.vz -= 620*q; b.x += b.vx*q; b.y += b.vy*q; b.z += b.vz*q; if (b.z < 1) { b.z = 1; b.vz *= -.3; b.vx *= .6; b.vy *= .6; } }
    return busy;
  }
  function fill(data, t) {
    data.fill(0); let top = 1; const set = (i, row, v) => data.set(v, (row*COLS + i)*4);
    for (let k = 0; k < N; k++) { const q = spike[k], m = tile[k]; set(k, 0, [q.z, q.mix, q.own, q.yaw]); set(k, 1, [m.a, m.rim, m.c, m.dot > .01 ? m.dot + 2*m.shot : 0]); if (q.z > .02) top = Math.max(top, SPIKE*1.15); }
    if (ghost > .02 && hot >= 0 && spike[hot].z < .02) { set(hot, 0, [ghost, .8, st.turn, spike[hot].yaw]); top = Math.max(top, SPIKE); }      // where the ice would burst
    men.slice(0, 8).forEach((o, i) => { set(MEN + i, 0, [o.x, o.y, o.z, SIZE]); set(MEN + i, 1, [o.c, o.dim, o.yaw, o.rim]); set(MEN + i, 2, [o.tip, o.way, o.i, 0]); top = Math.max(top, o.z + TALL*SIZE + 2); });
    ways.slice(-1).forEach(w => { const k = 1 - (t - w.t0)/w.dur; set(20, 2, [w.x, w.y, w.o.x, w.o.y]); set(20, 3, [w.c, k > 1 ? 0 : .45*k*k, 0, 0]); });
    if (bolt && t > bolt.load) {
      const { x0, y0, x, y, yaw } = bolt, c = Math.cos(yaw), s = Math.sin(yaw), sx = x0 + c*16, sy = y0 + s*16;
      if (t < bolt.t0) { const d = 9*sm(cl((t - bolt.load)/(bolt.t0 - bolt.load))); set(BOLT, 0, [sx - c*d, sy - s*d, 29*SIZE, 1.1]); set(BOLT, 1, [bolt.c, 0, yaw, 0]); }
      else {
        const u = (t - bolt.t0)/bolt.dur, v = Math.min(1, u), fade = Math.max(0, 1 - (t - bolt.t0 - bolt.dur)/600), px = sx + (x - sx)*v, py = sy + (y - sy)*v, far = Math.max(1, Math.hypot(x - sx, y - sy)), arc = far*.10, z = 29*SIZE - 26*v + arc*4*v*(1 - v), dz = -26 + arc*4*(1 - 2*v);
        set(21, 2, [sx, sy, px, py]); set(21, 3, [bolt.c, .7*Math.min(1, fade*fade), 0, 0]); if (u < 1) { set(BOLT, 0, [px, py, z, 1.1]); set(BOLT, 1, [bolt.c, -Math.atan2(dz, far), yaw, 0]); top = Math.max(top, z + 20); }
      }
    }
    bits.forEach((b, i) => { const u = (t - b.t0)/b.life; set(i, 2, [b.x, b.y, b.z, b.r]); set(i, 3, [(1 - u)*(1 - u), 0, 0, 0]); }); set(22, 2, [bits.length, 0, 0, 0]);
    return top;
  }
  // for the renderer: what of the picture changes with what
  function reach(a, b, add) {
    const differ = (i, r) => { for (let k = (r*COLS + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = MEN; i < MEN + 8; i++) if (differ(i, 0) || differ(i, 1) || differ(i, 2)) for (const d of [a, b]) if (d[i*4 + 3] > .01) add(d[i*4], d[i*4 + 1], 122, d[i*4 + 2] + TALL*SIZE + 3);
    for (const d of [a, b]) {
      const k = BOLT*4; if ((differ(BOLT, 0) || differ(BOLT, 1)) && d[k + 3] > .01) add(d[k], d[k + 1], 26, d[k + 2] + 22);
      for (const i of [20, 21]) if ((differ(i, 2) || differ(i, 3)) && d[(3*COLS + i)*4 + 1] > .005) { const w = (2*COLS + i)*4; add(d[w], d[w + 1], 40, TALL); add(d[w + 2], d[w + 3], 40, TALL); }
      for (let i = 0; i < BITS; i++) { const w = (2*COLS + i)*4; if ((differ(i, 2) || differ(i, 3)) && d[w + 3] > .01) add(d[w], d[w + 1], 9, d[w + 2] + 9); }
    }
    for (let k = 0; k < N; k++) { const [x, y] = at(k); if (differ(k, 0)) add(x, y, 64, SPIKE*1.2); if (differ(k, 1)) add(x, y, 27, 2); }
  }
  // the cell a finger means: a place to go to where it touches the ice, else the archer it touches, else the ice
  function pick(o, d) {
    const t = -o[2]/d[2], x = o[0] + d[0]*t, y = o[1] + d[1]*t, f = Math.floor(x/PITCH + 5), r = Math.floor(5 - y/PITCH), k = f < 0 || r < 0 || f > 9 || r > 9 ? -1 : r*10 + f; if (k >= 0 && (k === hot || st?.dots?.includes(k))) return { x, y };
    let best = null; for (const m of men) for (const [q, z] of [[16, 2], [11, 10], [9, 20], [10, 29], [8, 40]]) { const s = (z*SIZE - o[2])/d[2], w = Math.hypot(o[0] + d[0]*s - m.tx, o[1] + d[1]*s - m.ty)/(q*SIZE); if (w < 1 && (!best || s < best.s)) best = { s, m }; }
    return best ? { x: best.m.tx, y: best.m.ty } : { x, y };
  }
  const art = { glsl: { both, view, grid: false }, mesh, n: COLS, rows: 4, apply, step, fill, reach, pace: 1700, lamp: [.62, .74], lobby: { roll: -.5 },
    loose: { carry: true, most: 5, turn: .5, each(put) { men.slice(0, 8).forEach((o, i) => put(i, o.x, o.y, 17)); }, set(d, i, x, y, a) { d[(MEN + i)*4] += x; d[(MEN + i)*4 + 1] += y; d[(COLS + MEN + i)*4 + 2] += a; } },
    // the snowed-over lake all around, the light of the northern sky going over it
    sky: { mood: () => [0, 0], frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-60. - ro.z)/min(rd.z, -.08))).xy, q = vec2(p.x*.8 + p.y*.6, p.y*.8 - p.x*.6); float n = noise(q*vec2(.0022, .0050) + 3.)*.6 + noise(q*vec2(.006, .013) + 8.)*.28 + noise(q*.03)*.12, bare = smoothstep(.40, .62, n), near = exp(-dot(p, p)/900000.);
  float w = q.x*.0016 + 1.6*noise(q*.0010 + vec2(uT*.020, -uT*.012)), a = pow(.5 + .5*sin(w*5. + uT*.10), 3.), b = pow(.5 + .5*sin(w*3.1 - uT*.07 + 2.), 4.);
  vec3 night = mix(vec3(.003, .012, .024), vec3(.013, .032, .054), bare) + (vec3(.002, .052, .046)*a + vec3(.004, .020, .050)*b)*(.45 + .55*bare), day = mix(vec3(.52, .72, .84), vec3(.86, .92, .97), bare) - vec3(.05, .0, .01)*a;
  return mix(day, night*(.5 + .5*near), uDark)*(1. - .25*uHush);
}` } };
  window.AmazonsScene = { ...art, pick, above: art, play: { tilt: .66, zoom: .97, small: .945, H: 2400, y: .50 }, end: { tilt: .86, roll: .28, zoom: .84, small: .78 } };
})();
