// The mancala table (see stage-scene.js): two rows of six long hollows and a store at either end, carved into a block of wood that lies on wind-blown sand, and
// forty-eight seeds of honey glass, blue glass and stone. A seed is always the same seed: the handful is lifted out of its hollow and travels
// round the table, dropping one after another, a little faster each time. In a store a seed takes the colour of its owner.
//   state: {b: [14], sown: {s, steps, cap, sweep} | null (what led here from the position before), can: [pits], hot: pit | -1,
//           ways: [pits its seeds would reach], end: the last of them, turn: 0 | 1 (colours), win, flip, swap: the second side is the blue one}
//   pits as the page numbers them: 0..5 the first player's row (at the bottom, left to right), 6 their store (right), 7..12 the other row back, 13 its store
(() => {
  'use strict';
  const N = 48, R = 11.5, W = 26, DEEP = 18, BOWL = (W*W + DEEP*DEEP)/(2*DEEP), PX = 65, PY = 110, PL = 68, SX = 226, SL = 178, LABEL = 230;
  const seat = k => k < 7 ? 0 : 1, store = k => k % 7 === 6, pit = k => k === 6 ? [SX, 0] : k === 13 ? [-SX, 0] : k < 6 ? [(k - 2.5)*PX, PY] : [(9.5 - k)*PX, -PY];
  const label = k => store(k) ? [k === 6 ? SX : -SX, k === 6 ? LABEL : -LABEL] : [pit(k)[0], k < 6 ? LABEL : -LABEL];
  // where seed number i of a hollow lies: two staggered lines, from the middle outwards (a store fills from its owner's edge), then the next layer in the gaps.
  // Each layer is then shaken a little and pushed apart again, so that they lie as they were dropped and never in one another
  const GAP = 11.9, RISE = 18, LOW = 15, HIGH = 7;
  function plain(k, i) {
    if (store(k)) { const m = k < 7 ? 1 : -1; if (i < 31) return [i & 1 ? 12.3 : -12.3, m*(SL - i*GAP), 0]; return [0, m*(SL - GAP/2 - Math.min(i - 31, 16)*22), RISE]; }
    const q = Math.min(i, 2*LOW + 2*HIGH - 1), lay = q < LOW ? 0 : q < LOW + HIGH ? 1 : q < 2*LOW + HIGH ? 2 : 3, j = q - [0, LOW, LOW + HIGH, 2*LOW + HIGH][lay], up = (j & 1 ? 1 : -1)*Math.ceil(j/2);
    return lay & 1 ? [0, up*23.4, lay*RISE] : [up & 1 ? 12.3 : -12.3, up*GAP, lay*RISE];
  }
  const beds = Array.from({ length: 14 }, (_, k) => {
    const L = store(k) ? SL : PL, all = Array.from({ length: store(k) ? N : 2*(LOW + HIGH) }, (_, i) => plain(k, i)), odd = i => { const v = Math.sin((k*57 + i)*127.1)*43758.5; return v - Math.floor(v) - .5; };
    all.forEach((p, i) => { p[0] += odd(i*2)*(p[2] % (2*RISE) ? 5 : 9); p[1] += odd(i*2 + 1)*9; });
    for (let n = 0; n < 60; n++) {
      for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) { const a = all[i], b = all[j]; if (a[2] !== b[2]) continue; const x = a[0] - b[0], y = a[1] - b[1], d = Math.hypot(x, y) || 1, over = (2*R*1.01 - d)/2; if (over > 0) { a[0] += x/d*over; a[1] += y/d*over; b[0] -= x/d*over; b[1] -= y/d*over; } }
      for (const p of all) { const e = Math.max(-L, Math.min(L, p[1])), x = p[0], y = p[1] - e, d = Math.hypot(x, y), most = W - R + 1.2; if (d > most) { p[0] = x/d*most; p[1] = e + y/d*most; } }
    }
    return all;
  });
  function slot(k, i) { const [cx, cy] = pit(k), [x, y, z] = beds[k][Math.min(i, beds[k].length - 1)]; return [cx + x, cy + y, z]; }

  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 22.); }
const float R = ${R}, W = ${W}., DEEP = ${DEEP}., BOWL = ${BOWL}, AX = ${BOWL - DEEP};
// D(i, 0) = a seed: x y z size | D(i, 1) = its kind (0 honey glass, 1 stone, 2 blue glass), how far it is blue, how far it is pale, glow
// D(k, 2) = a hollow: strength of its light, rim, colour, the number shown | D(k, 3) = may be sown, how bright the number is | D(20, 2) = the board is turned, the second side is the blue one
// D(g, 4), D(g, 5) = the seeds of group g, up to six, each + 1
int potOf(vec2 p){ if (abs(p.x) > 194.25) return p.x > 0. ? 6 : 13; int c = int(clamp(floor(p.x/${PX}. + 3.), 0., 5.)); return p.y > 0. ? c : 12 - c; }
vec3 potAt(int k){ return k == 6 ? vec3(${SX}., 0., ${SL}.) : k == 13 ? vec3(-${SX}., 0., ${SL}.) : k < 6 ? vec3((float(k) - 2.5)*${PX}., ${PY}., ${PL}.) : vec3((9.5 - float(k))*${PX}., -${PY}., ${PL}.); }
float potSd(vec2 l, float L, out vec2 g){ vec2 q = l - vec2(0., clamp(l.y, -L, L)); float d = length(q); g = q/max(d, 1e-3); return d - W; }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z, g; bool on = slabSd(p) < 0.; int k = potOf(p); vec3 c = potAt(k); float sd = potSd(p - c.xy, c.z, g), base = !on ? -SLAB : sd < 0. ? -R : 0.;
  for (int i = 0; i < ${N}; i++) {
    vec4 m = D(i, 0); if (m.w < .01) continue; float z = max(m.z - base, 2.), r = R*m.w; vec2 sh = p - m.xy - dn*z; float d2 = dot(p - m.xy, p - m.xy); if (d2 > 8100.) continue;
    float w = 1.5 + z*.09; vec4 q = D(i, 1); s.z *= mix(q.x > .5 && q.x < 1.5 ? .26 : .46, 1., smoothstep(-w, w, length(sh) - r*.92)); s.w *= 1. - .46*m.w*pow(r*r/(d2 + z*z*.8 + 1.), 1.5);
    float li = q.w*m.w*(exp(-sqrt(d2)/15.)*.13); s.x += li*q.y; s.y += li*q.z*.10;
  }
  if (on) { vec4 h = D(k, 2); s[h.z > .5 ? 1 : 0] += h.x*exp(-max(sd, 0.)/9.)*(h.z > .5 ? .10 : .32); if (sd < 0.) s.w *= .62 + .38*smoothstep(-16., 0., sd); }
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
  } else if (s < 5.) h.n = normalize(vec3(-g*pow(smoothstep(5., 0., s), 1.4)*1.1, 1.));
  h.a = vec4(l, s, float(k));
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (h.m == 2 || h.m == 0) h.m = 30; else if (h.m == 1) h.m = 43;                       // the sand is painted behind (art.sky)
  int k = -1; uint groups = near();
  while (groups != 0u) { int g = low(groups); vec4 a = D(g, 4), b = D(g, 5);
    for (int j = 0; j < 6; j++) { int i = int((j < 4 ? a[j] : b[j - 4]) + .5) - 1; if (i < 0) break; vec4 m = D(i, 0); float r = R*m.w; vec3 q = ro - m.xyz; float f = dot(q, rd), d = f*f - dot(q, q) + r*r; if (d > 0.) { float t = -f - sqrt(d); if (t < h.t && t > 0.) { h.t = t; k = i; } } }
  }
  if (k >= 0) { vec4 m = D(k, 0); h.m = 50; h.a = m; h.b = D(k, 1); h.n = normalize(ro + rd*h.t - m.xyz); }
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n, col; if (h.m == 30) { gA = 0.; return vec3(0.); }
  if (h.m == 43) { float a = abs(N.x) > abs(N.y) ? P.y : P.x, n = noise(vec2(a*.02, P.z*.35))*.6 + noise(vec2(a*.05, P.z*1.3))*.4; return cTile*(.42 + .5*n)*(amb()*(.45 + .55*smoothstep(-SLAB, 0., P.z)) + cLamp*max(dot(N, uKey), 0.)*1.2 + shine(P.xy)*.8 + seats(P.xy, 120.)*mix(.1, .12, uDark)) + cTile*cLamp*smoothstep(-3., 0., P.z)*.35; }
  if (h.m == 50) {
    vec3 C = h.a.xyz; float r = R*h.a.w, f = max(dot(N, -rd), 0.), dif = max(dot(N, uKey), 0.), own = max(h.b.y, h.b.z), deep = smoothstep(-r*1.5, r*.3, P.z + (C.z > 8. ? r : 0.)); bool glass = abs(h.b.x - 1.) > .5;
    vec3 raw = h.b.x < .5 ? mix(vec3(.62, .30, .055), vec3(.93, .56, .15), 1. - uDark) : glass ? mix(vec3(.085, .17, .40), vec3(.20, .36, .68), 1. - uDark) : mix(vec3(.40, .345, .28), vec3(.74, .67, .57), 1. - uDark), c = mix(mix(raw, uPal[0]*mix(1.05, .92, uDark), h.b.y), uPal[1]*mix(1., .90, uDark), h.b.z);
    vec4 L = lm(C.xy + N.xy*r*1.1); float in1 = mix(mix(L.z, 1., .5), 1., smoothstep(4., 22., C.z)); vec3 sky = amb()*(.5 + .5*N.z)*mix(1., mix(L.w, 1., .4), .85)*mix(.45, 1., deep), R1 = reflect(rd, N); float sp = max(dot(R1, uKey), 0.);
    float turn = hash(vec2(r*7.13, r*3.7))*6.28; vec3 ax = vec3(cos(turn), sin(turn), .5);
    if (glass) {                                            // glass: dark where the lamp goes in, bright where it comes out on the far side, with a twist of another tone in it
      vec3 I = refract(rd, N, 1./1.5), X = (P - 2.*dot(I, N)*r*I - C)/r; float through = max(dot(X, -uKey), 0.), far = pow(through, 2.2), knot = pow(through, 14.), v = dot(X, ax), twist = smoothstep(.16, .0, abs(v*.6 + .22*sin(dot(X, ax.yzx)*4.) ));
      vec3 body = mix(c, pow(max(c, 1e-3), vec3(1.5))*1.25, smoothstep(.3, 1., f)), pale = mix(c, vec3(dot(c, vec3(.4))) + c, .55);
      col = mix(body, pale, twist*.55)*(sky*.70 + cLamp*in1*(.10 + far*2.3 + dif*.16)) + pale*cLamp*knot*in1*1.9 + shine(C.xy)*c*.5;
      col += (amb()*.9 + cLamp*.16)*pow(1. - f, 3.2)*mix(.45, .60, uDark);
    } else { float n = noise(N.xy*2.6 + turn)*.55 + noise(N.yx*7. + turn)*.45; col = c*(.74 + .46*n)*(sky*1.05 + cLamp*dif*in1*1.45); col += (amb()*.5)*pow(1. - f, 4.)*.4; }
    float win = smoothstep(.90, .955, sp)*(.55 + .45*smoothstep(.985, .955, abs(dot(R1, normalize(cross(uKey, vec3(.3, 1., 0.)))) - .0) ));      // the lamp itself, seen in the polish
    col += (win*(glass ? .55 : .10) + pow(sp, 90.)*(glass ? 1.1 : .22) + pow(sp, 10.)*.05)*in1*mix(.75, 1., uDark);
    col += c*max(h.b.w, 0.)*mix(.04, .20, uDark)*own;
    return col*(h.b.w < 0. ? 1. + h.b.w*.55 : 1.);
  }
  int k = int(h.a.w + .5); vec4 L = lm(P.xy), hi = D(k, 2), ex = D(k, 3); float s = h.a.z; vec2 g, l = h.a.xy; vec3 lit = shine(P.xy), hc = uPal[hi.z > .5 ? 1 : 0], own = uPal[(k > 6) != (D(20, 2).y > .5) ? 1 : 0]; potSd(l, potAt(k).z, g);
  // the wood: broad rings drawn out along the block, and fibres in them
  float bend = noise(P.xy*vec2(.0045, .011) + 7.)*7. + P.y*.036, ring = abs(fract(bend) - .5)*2., fib = noise(P.xy*vec2(.045, 1.1) + bend), pore = smoothstep(.70, .92, noise(P.xy*vec2(.06, 1.9) + 31.)), n = mix(.66, 1.22, smoothstep(.05, .95, ring))*(.84 + .30*fib)*(1. - .30*pore);
  if (h.m == 42) {
    float cup = .42 + .58*smoothstep(-DEEP, 0., P.z); col = mix(cGroove*mix(1.05, 1.5, uDark), cTile, .52)*mix(.95, n, .32)*(amb()*L.w*cup + cLamp*pow(max(dot(N, uKey), 0.), 1.5)*1.25*mix(L.z, 1., .10) + lit*mix(1.4, 3.6, uDark));
    if (hi.x > .002) col = mark(col, hc, hi.x*mix(.45, .26, uDark)*(.35 + .65*smoothstep(-W, 0., s)));
  } else {
    float o = slabSd(P.xy); if (o > -4.) { vec2 e = vec2(.6, 0.); N = normalize(vec3(vec2(slabSd(P.xy + e.xy) - slabSd(P.xy - e.xy), slabSd(P.xy + e.yx) - slabSd(P.xy - e.yx))*smoothstep(-4., 0., o)*.7, 1.)); }
    col = cTile*mix(1.02, 1.16, uDark)*n*(1. - .35*smoothstep(1.6, 0., s))*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*mix(L.z, 1., .1) + lit*mix(1.5, 4.2, uDark)); { vec3 R1 = reflect(rd, normalize(N + vec3(0., (fib - .5)*.10, 0.))); col += cLamp*(pow(max(dot(R1, uKey), 0.), 24.)*.22 + pow(max(dot(R1, uKey), 0.), 5.)*.035)*L.z; }
    // the edge of the hollows one may sow from, of the one held, of the last move
    float lip = exp(-max(s, 0.)/3.2)*smoothstep(-.4, .8, s), low1 = .35 + .65*smoothstep(-.2, 1., g.y*(k > 6 ? -1. : 1.)), rim = smoothstep(4.4, 3., s)*smoothstep(.2, 1.4, s);
    col = mark(col, own, (lip*.75 + exp(-max(s, 0.)/9.)*.10)*low1*ex.x*mix(.55, .46, uDark)); col = mark(col, hc, (rim*.62 + lip*.30)*hi.y);
    // how many lie in it
    vec2 at = k == 6 ? vec2(${SX}., ${LABEL}.) : k == 13 ? vec2(-${SX}., -${LABEL}.) : vec2(potAt(k).x, k < 6 ? ${LABEL}. : -${LABEL}.); float em = k == 6 || k == 13 ? 36. : 30.; vec2 u = (P.xy - at)/em; if (D(20, 2).x > .5) u = -u;
    if (max(abs(u.x), abs(u.y)) < .5) { float v = floor(hi.w + .5), ink = textureLod(uAtlas, (vec2(mod(v, 8.), floor(v/8.)) + u + .5)/vec2(8., 7.), max(0., log2(128./em*uH/uF))).r; col = mix(col, mix(own*.92, own*mix(.62, 1.05, clamp(ex.y, 0., 1.)) + own*max(ex.y - 1., 0.)*.5, uDark), ink*mix(.35, 1., clamp(ex.y, 0., 1.))); }
  }
  return col + waves(P.xy, g, h.m == 42 ? .35 : smoothstep(3.2, .3, s), false);
}
vec3 air(vec3 ro, vec3 rd, float T){ return vec3(0.); }
`;
  // the ground: sand in ripples under a low lamp, and veils of it that the wind carries over. Still under the table, never still around it.
  // uPool: the light at the end of the first and of the second player; + 10: the first one has the other colour
  const sand = `
float dune(vec2 p){ vec2 w = p*.0026; float a = noise(w + 3.) + noise(w*2.3)*.4, v = p.y*.125 + p.x*.028 + a*6.5 + noise(p*.012)*1.3; float s = sin(v)*.5 + .5; return pow(s, 1.5)*(.55 + .45*noise(p*.005 + 11.)) + a*2.2; }
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.05), t = -(ro.z + 30.)/dz; vec2 p = (ro + rd*t).xy, e = vec2(4., 0.); float h = dune(p), far = length(p);
  vec3 n = normalize(vec3(h - dune(p + e.xy), h - dune(p + e.yx), .62)); float sun = max(dot(n, normalize(vec3(-.52, -.62, .58))), 0.);
  float d = box2(p - vec2(13., 17.), vec2(262.), 24.), under = mix(.18, 1., smoothstep(-8., 74., d)), pool = exp(-far*far/420000.);
  vec2 wind = vec2(uT*.34, uT*.06); vec2 q = p*vec2(.0021, .0052) - wind; float v = noise(q + noise(q*1.7 + uT*.03)*1.4)*.62 + noise(q*vec2(2.7, 2.2) - wind*.9)*.38; v = smoothstep(.46, .86, v);
  vec3 night = vec3(.036, .025, .017)*(.08 + 1.4*sun*sun)*(.22 + .95*pool)*(1. - .35*uHush), day = mix(vec3(.60, .49, .37), vec3(.98, .90, .78), sun*1.1);
  vec3 col = mix(day, night, uDark)*mix(mix(1., under, .75), under, uDark);
  float sw = uPool.x > 9. ? 1. : 0.; vec2 k = vec2(uPool.x - 10.*sw, uPool.y), a = vec2(p.x*.6, p.y - 330.)/190., b = vec2(p.x*.6, p.y + 330.)/190.; vec3 c0 = uPal[sw > .5 ? 1 : 0]*k.x*exp(-dot(a, a)), c1 = uPal[sw > .5 ? 0 : 1]*k.y*exp(-dot(b, b));
  col = mix(col*(1. - .22*min(k.x*exp(-dot(a, a)) + k.y*exp(-dot(b, b)), 1.)) + (c0 + c1)*.13, col + (c0 + c1)*(.020 + .085*sun*sun)*under, uDark);
  return mix(col, mix(vec3(.97, .92, .84), vec3(.034, .026, .020)*(.3 + .8*pool) + (c0 + c1)*.05, uDark), v*mix(.34, .42, uDark));
}`;
  const ends = [0, 0]; let endT = 0;
  function mood() {
    const t = performance.now(), k = 1 - Math.exp(-Math.min(200, t - endT)/320), w = st?.win; endT = t;
    for (const i of [0, 1]) { const mine = i ^ (st?.swap ? 1 : 0), to = !st ? 0 : w != null ? w < 0 ? .5 : w === mine ? 1.7 : 0 : st.turn === mine ? 1 : .12; ends[i] += (to - ends[i])*k; }
    return [ends[0] + (st?.swap ? 10 : 0), ends[1]];
  }

  // the numbers 0 to 48, white on black
  function atlas() {
    const c = document.createElement('canvas'), g = c.getContext('2d'), z = 128; c.width = z*8; c.height = z*7; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${z*.74}px Pretendard, 'Pretendard Variable', system-ui, 'Segoe UI', sans-serif`;
    for (let v = 0; v <= N; v++) g.fillText(String(v), (v % 8 + .5)*z, (Math.floor(v/8) + .54)*z); return c;
  }

  const LIFT = 190, FALL = 115, ease = u => u < .5 ? 4*u*u*u : 1 - Math.pow(-2*u + 2, 3)/2, soft = u => u*u*(3 - 2*u);
  // k, n: the hollow and the place in it that are its home; at: the hollow it is counted in now (-1 in the air); go: the ways still before it
  const all = Array.from({ length: N }, (_, i) => ({ i, kind: [0, 2, 0, 1, 0, 2, 1][(i*5 + (i >> 3)) % 7], big: .93 + (i*37 % 11)/150, jx: 0, jy: 0, k: -1, n: 0, at: -1, x: 0, y: 0, z: 0, s: 0, t0: 0, t1: 0, glow: 0, up: 0, go: [] }));
  const pots = Array.from({ length: 14 }, () => ({ a: 0, wa: 0, rim: 0, wr: 0, c: 0, can: 0, num: 1, pop: 0, count: 0 }));
  let st = null, till = 0, hand = null; const hue = k => seat(k) ^ (st?.swap ? 1 : 0);
  const lie = m => { const [x, y, z] = slot(m.k, m.n); return [x, y, z]; };
  const inPot = k => all.filter(m => m.k === k).sort((a, b) => a.n - b.n);

  // one sowing: the times at which each seed is dropped, what is captured, what is swept up at the end
  function sow(w, t) {
    const from = inPot(w.s), n = from.length, own = seat(w.s) ? 13 : 6, fill = {}, put = (m, k) => { m.k = -2; fill[k] ??= all.filter(q => q.k === k).length; m.k = k; m.n = fill[k]++; return lie(m); };
    from.forEach(m => { m.k = -2; }); let at = t + LIFT + 110; const pts = [{ x: pit(w.s)[0], y: pit(w.s)[1], t: t + LIFT*.8 }];
    from.reverse().forEach((m, j) => {
      const to = put(m, w.steps[j]), a = (j + 1)*2.4, r = n === 1 ? 0 : 5.2*Math.sqrt(j + .6); if (j) at += Math.max(64, 158 - 11*j) + (j === n - 1 ? w.cap || w.extra ? 230 : 70 : 0);      // the last one counts: the hand waits over it
      pts.push({ x: to[0], y: to[1], t: at }); m.go = [{ how: 'sow', t0: t, at, end: at + FALL, to, k: m.k, ox: Math.cos(a)*r, oy: Math.sin(a)*r, oz: 58 + (n - j)*1.6, last: j === n - 1, say: ['turn', Math.min(7, j + 1)], ring: j === n - 1 && m.k === own }];
    });
    hand = pts; let end = at + FALL;
    const fly = (list, gap, dur, high, say) => { list.forEach(([m]) => { m.k = -2; }); list.forEach(([m, k], i) => { const t0 = end + i*gap, to = put(m, k); m.go.push({ how: 'hop', t0, end: t0 + dur, to, k, high, say, first: !i && say === 'tray' }); }); end += (list.length - 1)*gap + dur; };
    if (w.cap) { end += 380; fly([...inPot(w.cap.pit), ...inPot(w.cap.opp)].map(m => [m, own]), 42, 430, 96, 'tray'); }
    if (w.sweep?.length) { end += 260; fly(w.sweep.flatMap(q => inPot(q.pit).map(m => [m, q.st])), 38, 420, 70, 'roll'); }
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
  const along = t => { const p = hand; if (t <= p[0].t) return p[0]; for (let i = 1; i < p.length; i++) if (t < p[i].t) { const a = p[i - 1], b = p[i], u = soft((t - a.t)/(b.t - a.t)); return { x: a.x + (b.x - a.x)*u, y: a.y + (b.y - a.y)*u, z: Math.min(20, Math.hypot(b.x - a.x, b.y - a.y)*.13)*Math.sin(Math.PI*u) }; } return p[p.length - 1]; };
  // a seed that drops in shoves the ones it touches; they roll back
  function shove(m, x, y) { if (window.StageScene.still) return; for (const q of all) if (q !== m && q.k === m.k && !q.go.length) { const a = q.x - x, b = q.y - y, d = Math.hypot(a, b) || 1; if (d < 34) { const p = 3.4*(1 - d/40); q.jx += a/d*p; q.jy += b/d*p; } } }
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms = 90) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); }, done = t >= till, win = done && st ? st.win : null; if (!done) busy = true;
    for (const m of all) {
      if (m.k < 0) continue; const g = m.go[0], home = lie(m); m.up = go(m.up, g ? 0 : m.wup || 0, 70);
      if (g && t >= g.t0) {
        busy = true; m.chase = false; const [tx, ty, tz] = g.to; if (!g.on) { g.on = [m.x, m.y, m.z]; m.at = -1; if (g.first) { S.ring({ x: m.x, y: m.y, c: hue(g.k), size: 260, amp: .9, dur: 900 }); S.onland?.('hit', 0); } } let [fx, fy, fz] = g.on;
        if (g.how === 'come') { const v = Math.min(1, (t - g.t0)/260); m.s = Math.min(1, v*2.4); m.x = tx; m.y = ty; m.z = tz + (1 - v*v)*44; }
        else if (g.how === 'hop') { const u = Math.min(1, (t - g.t0)/(g.end - g.t0)), e = ease(u); m.x = fx + (tx - fx)*e; m.y = fy + (ty - fy)*e; m.z = fz + (tz - fz)*e + Math.sin(Math.PI*u)*g.high; }
        else {      // in the handful, then straight down
          const c = along(Math.min(t, g.at)), e = ease(Math.min(1, (t - g.t0)/LIFT)), u = Math.min(1, Math.max(0, (t - g.at)/FALL)), turn = (Math.min(t, g.at) - g.t0)*.0034, co = Math.cos(turn), si = Math.sin(turn), x = fx + (c.x + g.ox*co - g.oy*si - fx)*e, y = fy + (c.y + g.ox*si + g.oy*co - fy)*e, z = fz + (g.oz + (c.z || 0) - fz)*e;
          m.x = x + (tx - x)*soft(u); m.y = y + (ty - y)*soft(u); m.z = z + (tz - z)*u*u;
        }
        if (g.how !== 'come') m.s = go(m.s, 1);
        if (t >= g.end) { [m.x, m.y, m.z] = g.to; m.at = g.k; pots[g.k].pop = 1; m.go.shift(); shove(m, tx, ty); m.b0 = t; m.bh = g.last ? 11 : 7; if (g.say) S.onland?.(...[g.say].flat()); if (g.ring) S.ring({ x: tx, y: ty, c: hue(g.k), size: 260, amp: .85, dur: 950 }); }
      } else if (g) busy = true;
      else {
        const [hx, hy, hz] = home; if (m.chase) { m.x = go(m.x, hx, 55); m.y = go(m.y, hy, 55); m.z = go(m.z, hz, 55); if (Math.hypot(m.x - hx, m.y - hy, m.z - hz) < .3) m.chase = false; } else { m.jx = go(m.jx, 0, 75); m.jy = go(m.jy, 0, 75); m.x = hx + m.jx; m.y = hy + m.jy; m.z = hz + 9*m.up; const b = (t - (m.b0 ?? -1e9))/330; if (b < 1 && !S.still) { m.z += m.bh*Math.abs(Math.sin(b*Math.PI*2))*(1 - b)*(1 - b); busy = true; } } m.s = go(m.s, 1);
      }
      const side = m.at >= 0 && store(m.at) ? hue(m.at) : g?.how === 'hop' && store(g.k) && t > g.t0 - 330 && !S.still ? hue(g.k) : -1;      // what is taken takes the taker's colour before it flies
      m.t0 = go(m.t0, side === 0 ? 1 : 0, 150); m.t1 = go(m.t1, side === 1 ? 1 : 0, 150); m.glow = go(m.glow, win == null || win < 0 ? .5 + (m.wup || 0)*.5 : hue(m.k) === win ? 1.5 : -.75, 240);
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
  window.MancalaScene = { glsl: { both, view, grid: false }, n: N, rows: 6, loose: { n: N, r: R + 3, most: 6 }, sky: { frag: sand, mood }, apply, step, fill, boxes, reach, atlas, pace: 2300, lobby: { roll: -.38, zoom: .82 }, play: { tilt: .50, zoom: .95, small: .955, H: 1250, y: .475 }, end: { tilt: .84, roll: .2 }, pick(o, d) { const t = -o[2]/d[2]; return { x: o[0] + d[0]*t, y: o[1] + d[1]*t }; }, pit, slot, label, left, R, W, PL, SL, PX };
})();
