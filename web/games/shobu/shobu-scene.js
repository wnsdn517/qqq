// What stands on the Shobu table (see stage-scene.js): four boards that are the tops of four pillars of rock over a misty drop, a rope between the two halves, and
// polished stones lit from within. A stone that is pushed too far teeters on the edge and falls into the mist. The board leans back during play.
//   state: {b: [64] 0 empty | 1 a stone of side 0 | 2 of side 1, c: [2] their colours, sel: cell, calm: cell the quiet stone has gone to, dots: [cells], from: way,
//           arms: [[from cell, to cell, hit cell | -1]] the stones that can make the same step, hot: cell, last: {q: [from, to], p: [from, to], hit, end, c}, lit: [4] boards in use, turn, win}
//   a cell is board * 16 + row * 4 + column; board = 2 * half + colour, half 0 far, colour 0 dark
(() => {
  'use strict';
  const N = 64, P = 58, BX = 130, BY = 136, R = 21.5, T = 8.6, FLOOR = -900;
  const both = `
const float CELL = ${P}., BX = ${BX}., BY = ${BY}.;
// D(i, 0) = stone i: x y z size | D(i, 1) = colour, light, how far it has tipped, its own turn | D(i, 2) = which way it tips: x y | D(k, 3) = cell k: strength, rim, colour, dot
// D(40 + b, 0) = board b: light on it, alarm, flash, colour of the flash | D(44, 0) = time of the mist, light in the mist, its colour | D(48 + i, 0) = an arrow from .. to, D(48 + i, 1) = strength, colour, head
// D(i, 4) = sparks, dust, glows: x y z size | D(i, 5) = strength, kind | D(45, 0) = how many arrows, how many sparks
float slabSd(vec2 p){ return box2(vec2(abs(p.x) - BX, abs(p.y) - BY), vec2(122.), 7.); }
vec2 home(vec2 p){ return vec2(p.x < 0. ? -BX : BX, p.y < 0. ? -BY : BY); }
int boardAt(vec2 p){ return (p.y < 0. ? 0 : 2) + (p.x < 0. ? 0 : 1); }
vec2 shape(int i){ float h = fract(float(i)*.618); return vec2(${R}, ${R}*(.90 + .10*h)); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); bool on = slabSd(p) < 0.; vec2 dn = -uKey.xy/uKey.z;
  for (int i = 0; i < 32; i++) {
    vec4 q = D(i, 0); if (q.w < .05) continue; vec4 k = D(i, 1); vec2 d = p - q.xy; float d2 = dot(d, d), sink = smoothstep(-60., 0., q.z);
    s[k.x > .5 ? 1 : 0] += k.y*(exp(-d2/1500.)*.46 + exp(-d2/7000.)*.10)*sink; if (!on || q.z < -12.) continue;
    s.z *= mix(.24, 1., smoothstep(.74, 1.22, length(d - dn*(q.z + 3.))/(${R}*q.w))); s.w *= 1. - .40*exp(-max(length(d) - 15., 0.)/5.)*exp(-max(q.z - ${T}, 0.)/9.);
  }
  return s;
}
`;
  const view = `
// the top of a pillar
void table(vec3 ro, vec3 rd, float t0, inout Hit h){ h.t = t0; h.m = 11; h.n = vec3(0, 0, 1); }
void stoneHit(int i, vec3 ro, vec3 rd, inout Hit h){
  vec4 q = D(i, 0); if (q.w < .05) return; vec4 k = D(i, 1); vec2 g = D(i, 2).xy, u = vec2(cos(k.w), sin(k.w)), f = shape(i)*q.w; float ca = cos(k.z), sa = sin(k.z);
  vec3 o = ro - q.xyz, d = rd, x = vec3(g*ca, -sa), y = vec3(-g.y, g.x, 0), z = vec3(g*sa, ca);          // tipped over the way it is pushed
  o = vec3(dot(o, x), dot(o, y), dot(o, z)); d = vec3(dot(d, x), dot(d, y), dot(d, z)); o.xy = vec2(dot(o.xy, u), dot(o.xy, vec2(-u.y, u.x))); d.xy = vec2(dot(d.xy, u), dot(d.xy, vec2(-u.y, u.x)));
  vec3 r = vec3(f, ${T}*q.w), a = o/r, b = d/r; float A = dot(b, b), B = dot(a, b), K = B*B - A*(dot(a, a) - 1.); if (K < 0.) return; float t = (-B - sqrt(K))/A; if (t < 0. || t > h.t) return;
  vec3 n = normalize((a + b*t)/r); n.xy = n.x*u + n.y*vec2(-u.y, u.x); h.t = t; h.m = 21; h.n = normalize(n.x*x + n.y*y + n.z*z); h.a = vec4(k.x, k.y, i, 0); h.b = vec4(a + b*t, 0);
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (h.m == 1) h.m = 31;                                   // the rock below the edge
  if (h.m == 2 || h.m == 0) {                               // past the edge: down along the pillars
    float t = max(-(ro.z + SLAB)/min(rd.z, -.02), 0.); vec3 Q = ro + rd*t; bool hit = false; h.m = 30;
    for (int i = 0; i < 26; i++) { float s = slabSd(Q.xy); if (s < .4) { hit = true; break; } t += s/max(length(rd.xy), .06); Q = ro + rd*t; if (Q.z < ${FLOOR}.) break; }
    if (hit && Q.z > ${FLOOR}.) { vec2 e = vec2(.6, 0); h.t = t; h.m = 31; h.n = normalize(vec3(slabSd(Q.xy + e.xy) - slabSd(Q.xy - e.xy), slabSd(Q.xy + e.yx) - slabSd(Q.xy - e.yx), 0.)); }
    else h.t = (${FLOOR}. - ro.z)/min(rd.z, -.02);
  }
  // the rope between the halves
  { vec2 o = ro.yz - vec2(0., 5.), d = rd.yz; float a = dot(d, d), b = dot(o, d), k = b*b - a*(dot(o, o) - 10.); if (k > 0.) { float t = (-b - sqrt(k))/a; if (t > 0. && t < h.t) { h.t = t; h.m = 25; h.n = vec3(0., (o + d*t)/3.16); } } }
  uint m = near(); while (m != 0u) { int i = low(m); stoneHit(i, ro, rd, h); }
}
vec3 mist(vec3 P, vec3 rd){
  float t = D(44, 0).x, n = noise(P.xy*.0042 + vec2(t*.09, -t*.05))*.62 + noise(P.xy*.012 + vec2(-t*.13, t*.10))*.38; vec4 g = D(44, 0);
  float far = length(P.xy), glow = exp(-far*far/1600000.); vec3 c = mix(mix(vec3(.50, .59, .68), vec3(.90, .93, .96), n*n*1.3), mix(vec3(.0022, .0032, .0055), vec3(.026, .037, .055), n*n*n*2.2)*(.35 + .65*glow), uDark)*(1. - .35*uHush*uDark);
  return c + uPal[g.z > .5 ? 1 : 0]*g.y*(.25 + n)*mix(.25, .55, uDark)*exp(-dot(P.xy, P.xy)/900000.);
}
float spotlight(vec2 p){ return mix(1., mix(.42, 1.12, exp(-dot(p, p)/62000.)), uDark); }
vec3 shine2(vec3 P, vec3 N){ return shine(P.xy + N.xy*9.); }
float arrowSd(vec2 p, vec2 a, vec2 b, out float along){
  vec2 u = b - a; float L = length(u); u /= max(L, 1.); vec2 q = vec2(dot(p - a, u), abs(dot(p - a, vec2(-u.y, u.x)))); along = q.x/L; float shaft = max(max(24. - q.x, q.x - (L - 13.)), q.y - 2.6), w = L - q.x; return min(shaft, max(max(-w, w - 17.), q.y - w*.72));
}
vec3 top(vec3 P, vec3 rd){
  int b = boardAt(P.xy); vec4 B = D(40 + b, 0); bool pale = P.x > 0.; vec2 q = P.xy - home(P.xy), c = q/CELL + 2., id = clamp(floor(c), 0., 3.), f = abs(fract(c) - .5)*CELL; bool in4 = max(abs(q.x), abs(q.y)) < 2.*CELL;
  float n = noise(P.xy*.09)*.5 + noise(P.xy*.37)*.3 + noise(P.xy*1.6)*.2, vein = pale ? smoothstep(.035, .0, abs(noise(P.xy*.021 + 9.) + noise(P.xy*.06)*.35 - .66)) : 0., edge = -slabSd(P.xy), line = in4 || max(abs(q.x), abs(q.y)) < 2.*CELL + 1.2 ? CELL*.5 - max(f.x, f.y) : 9.;
  vec3 base = mix(mix(vec3(.105, .118, .140), vec3(.155, .178, .212), 1. - uDark), mix(vec3(.50, .53, .575), vec3(.92, .925, .935), 1. - uDark), pale ? 1. : 0.)*(.84 + .30*n)*(1. - .16*vein); vec4 L = lm(P.xy);
  vec2 g = f.x > f.y ? vec2(sign(fract(c.x) - .5), 0.) : vec2(0., sign(fract(c.y) - .5)); vec3 N = normalize(vec3(-g*smoothstep(2.6, .6, line)*smoothstep(-.4, .6, line)*.55 + (edge < 5. ? normalize(max(abs(q) - 114., 0.)*sign(q) + 1e-4)*smoothstep(5., 0., edge)*.8 : vec2(0.)), 1.));
  float lamp = mix(.30, 1., B.x)*spotlight(P.xy); vec3 lit = shine(P.xy); vec3 col = base*(amb()*L.w*mix(.62, 1., B.x) + cLamp*max(dot(N, uKey), 0.)*L.z*L.w*lamp + lit*mix(1.0, pale ? 1.5 : 3.6, uDark)*L.w);
  col *= 1. - .62*smoothstep(1.3, .2, line)*(in4 ? 1. : .0); vec3 R1 = reflect(rd, normalize(N + vec3((n - .5)*.04))); col += shine(P.xy + R1.xy/max(R1.z, .25)*9.)*mix(.05, .10, uDark)*L.w;
  if (in4) {
    int k = b*16 + int(id.y*4. + id.x + .5); vec4 t = D(k, 3); vec3 pc = uPal[t.z > .5 ? 1 : 0]; vec2 l = q - (id - 1.5)*CELL; float r = length(l);
    if (t.x > .002) col = mark(col, pc, t.x*(.40 + t.y*smoothstep(4.6, 2.2, line)*smoothstep(1.0, 2.0, line)*mix(2.8, 1.5, uDark)));
    if (t.w > .01) col = mark(col, pc, min(t.w, 1.)*max(smoothstep(8.2, 6.6, r/(.3 + .7*t.w)), smoothstep(1.7, .6, abs(r/(.3 + .7*t.w) - 13.))*.6)*mix(.85, .95, uDark));
  }
  int na = int(D(45, 0).x + .5); for (int i = 0; i < na; i++) { vec4 a = D(48 + i, 0), k = D(48 + i, 1); float u, d = arrowSd(P.xy, a.xy, a.zw, u); if (d < 6.) col = mark(col, uPal[k.y > .5 ? 1 : 0], k.x*smoothstep(.7, -.7, d)*mix(.45, 1., smoothstep(0., .9, u))*.9); }
  if (B.z > .01) col += uPal[B.w > .5 ? 1 : 0]*B.z*(.10 + smoothstep(9., 0., edge)*1.1);
  if (B.y > .01) col += uPal[B.w > .5 ? 1 : 0]*B.y*smoothstep(7., 0., edge)*.55;
  return col + waves(P.xy, g, in4 ? smoothstep(4., 1., line) : .25, in4);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n;
  if (h.m == 11) return top(P, rd);
  if (h.m == 30) { gA = 0.; return uCut > .5 ? mist(P, rd) : vec3(0.); }
  if (h.m == 31) {
    vec2 a = vec2(abs(N.x) > abs(N.y) ? P.y : P.x, P.z); float n = noise(vec2(a.x*.035, a.y*.012))*.5 + noise(a*vec2(.10, .05))*.3 + noise(a*.33)*.2, crack = smoothstep(.22, .0, abs(fract(a.x*.031 + noise(vec2(a.x*.02, a.y*.006) + 4.)*1.6) - .5))*.8, deep = exp(P.z/170.)*spotlight(P.xy); bool pale = P.x > 0.; vec4 B = D(40 + boardAt(P.xy), 0);
    vec3 base = mix(mix(vec3(.085, .096, .115), vec3(.150, .170, .200), 1. - uDark), mix(vec3(.30, .32, .35), vec3(.80, .81, .83), 1. - uDark), pale ? 1. : 0.)*(.62 + .62*n)*(1. - .38*crack);
    N = normalize(N + vec3((n - .5)*.5, (noise(a*.12 + 3.) - .5)*.5, .12)); vec3 col = base*(amb()*(.35 + .65*deep) + cLamp*max(dot(N, uKey), 0.)*1.2*deep*mix(.4, 1., B.x) + shine2(P, h.n)*mix(.5, 1.6, uDark)*exp(P.z/26.)) + base*smoothstep(-3., 0., P.z)*cLamp*.35*mix(.4, 1., B.x);
    gA = exp(P.z/mix(190., 170., uDark))*smoothstep(${FLOOR + 60}., ${FLOOR + 420}., P.z); return uCut > .5 ? mix(mist(ro + rd*((${FLOOR}. - ro.z)/min(rd.z, -.02)), rd), col, gA) : col;
  }
  if (h.m == 25) { float w = sin(P.x*.55 + atan(N.z, N.y)*2.)*.5 + .5; vec3 c = mix(vec3(.30, .27, .235), vec3(.52, .48, .43), w)*mix(.55, 1., 1. - uDark); return c*(amb() + cLamp*max(dot(N, uKey), 0.)*1.1 + shine(P.xy)*1.4)*(.55 + .45*w); }
  // a polished stone with a light in it
  vec3 c = pow(uPal[h.a.x > .5 ? 1 : 0], vec3(mix(1.0, 1.28, uDark))); float f = max(dot(N, -rd), 0.), on = h.a.y, k = max(dot(N, uKey), 0.), deep = smoothstep(-300., 0., P.z), n = noise(h.b.xy*2.6 + h.a.z*7.)*.6 + noise(h.b.xy*7. + h.a.z*3.)*.4; vec4 B = D(40 + boardAt(P.xy), 0); float lamp = (P.z > -5. ? mix(.45, 1., B.x) : deep)*spotlight(P.xy);
  vec3 R1 = reflect(rd, N), col = c*(mix(.34, .10, uDark) + cLamp*k*mix(.95, .62, uDark)*lamp)*(.86 + .26*n) + c*on*(.14 + 1.25*pow(f, 3.))*(.70 + .60*n)*mix(.35, 1., uDark) + vec3(1., .985, .96)*on*on*pow(f, 9.)*mix(.08, .50, uDark);
  col += (pow(max(dot(R1, uKey), 0.), 260.)*1.5 + pow(max(dot(R1, uKey), 0.), 22.)*.10)*lamp + mix(vec3(.80, .86, .92), vec3(.16, .20, .26), uDark)*pow(1. - f, 3.5)*.55; col *= .60 + .40*smoothstep(-1., .4, h.b.z);
  if (P.z < -20.) gA = exp((P.z + 20.)/190.); return col;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); int n = int(D(45, 0).y + .5);
  for (int i = 0; i < n; i++) { vec4 q = D(i, 4), k = D(i, 5); vec3 d = q.xyz - ro; float t = clamp(dot(d, rd), 0., T + q.w*.4), b = dot(d - rd*t, d - rd*t)/(q.w*q.w); if (b > 12.) continue; int j = int(k.y + .5); s += k.x*(j == 0 ? exp(-b)*(uDark > .5 ? vec3(.30, .32, .35) : vec3(-.24)) : j == 3 ? vec3(1.)*exp(-b) : uPal[j - 1]*(exp(-b) + exp(-b*.25)*.25)*mix(.6, 1., uDark)); }
  return s;
}
`;

  // the drop: banks of mist at every depth, that drift, curl round the pillars and thin out where the lamp reaches down. A line of sight is followed through them
  const drop = `
float n3(vec3 p){ float i = floor(p.z), f = p.z - i; f = f*f*(3. - 2.*f); return mix(noise(p.xy + i*vec2(37.2, 17.7)), noise(p.xy + (i + 1.)*vec2(37.2, 17.7)), f); }
float pillar(vec2 p){ return box2(vec2(abs(p.x) - ${BX}., abs(p.y) - ${BY}.), vec2(122.), 7.); }
float dens(vec3 p){
  float s = pillar(p.xy), deep = smoothstep(-60., -560., p.z), a0 = uT*.05 + p.z*.004; vec2 v = p.xy + vec2(-p.y, p.x)*.22*sin(a0), wind = vec2(uT*.30, -uT*.17)*(1. + .7*sin(p.z*.011));
  vec3 q = vec3(v*.0034 + wind*.55, p.z*.0062 + uT*.05); float a = n3(q), b = n3(q*vec3(2.3, 3.1, 2.) + vec3(wind*.8, a*2.6));
  float n = a*.68 + b*.32 + .10*exp(-max(s, 0.)/60.); return smoothstep(.52 - .10*deep, .78 - .06*deep, n)*(.45 + .55*deep)*smoothstep(-24., -150., p.z);
}
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.09), t = -(ro.z + 24.)/dz, step1 = 36./-dz, see = 1.; vec3 sum = vec3(0.), pal = uPal[uPool.y > .5 ? 1 : 0];
  for (int i = 0; i < 22; i++) {
    vec3 p = ro + rd*t; t += step1; float d = dens(p); if (d < .004) continue;
    float up = clamp((d - dens(p + vec3(-46., -58., 52.)))*1.15 + .42, 0., 1.), high = exp(p.z/230.), r = exp(-dot(p.xy, p.xy)/420000.), a = 1. - exp(-d*.42);
    vec3 dark = mix(vec3(.0022, .0036, .0075), vec3(.230, .310, .420), up*up*high)*(.22 + 1.05*r)*(1. - .35*uHush), day = mix(vec3(.40, .51, .62), vec3(.98, .99, 1.), up*.8 + .2*high);
    sum += see*a*(mix(day, dark, uDark) + pal*uPool.x*mix(.22, .30, uDark)*r*(.4 + up)); see *= 1. - a; if (see < .03) break;
  }
  return sum + see*mix(vec3(.38, .48, .59), vec3(.0008, .0012, .0026), uDark);
}`;

  const X = k => ((k >> 4 & 1) ? BX : -BX) + ((k & 3) - 1.5)*P, Y = k => ((k >> 5) ? BY : -BY) + ((k >> 2 & 3) - 1.5)*P, rnd = (a, b) => a + Math.random()*(b - a);
  // a push from a to b that meets the stone on h and drives it out: the cells it still slides over, and the side (or corner) of the board it leaves by
  const brink = (a, b, h) => { const dx = Math.sign((b & 3) - (a & 3)), dy = Math.sign((b >> 2 & 3) - (a >> 2 & 3)), off = v => v < 0 || v > 3; let c = (h & 3) + dx, r = (h >> 2 & 3) + dy, room = 0; while (!off(c) && !off(r)) { room++; c += dx; r += dy; } const ox = off(c) ? dx : 0, oy = off(r) ? dy : 0, d = Math.hypot(ox, oy); return { dx, dy, room, gx: ox/d, gy: oy/d, inX: ox && ox > 0 === !(h >> 4 & 1), inY: oy && oy > 0 === !(h >> 5) }; };
  let stones = [], st = null, bits = [], arrows = [], haze = 0, pool = 0, poolC = 0, over = 0, clockT = 0, alarmed = 0; const cells = Array.from({ length: 64 }, () => ({ a: 0, rim: 0, c: 0, dot: 0, want: 0, wrim: 0, wdot: 0, pop: 0 })), boards = Array.from({ length: 4 }, () => ({ on: 1, alarm: 0, flash: 0, c: 0 }));
  const ease = t => t < .5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2)/2, out = t => 1 - Math.pow(1 - t, 3), back = t => t >= 1 ? 1 : 1 + 2.6*Math.pow(t - 1, 3) + 1.6*Math.pow(t - 1, 2);
  const puff = (t, o) => { if (bits.length < 32) bits.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 3, fall: 0, r0: 4, r1: 12, a: 1, kind: 0, born: t, life: 600, ...o }); };
  // a pushed stone on its way: the one behind it never gets closer than touching
  const ahead = (s, a, e) => { const x = a.tx - a.fx, y = a.ty - a.fy, d = Math.hypot(x, y) || 1, w = Math.min(d, Math.max(d*e, ((a.by.x - a.fx)*x + (a.by.y - a.fy)*y)/d + 2*R)); s.x = a.fx + x*w/d; s.y = a.fy + y*w/d; };
  const make = (k, c, side) => ({ k, c, side, x: X(k), y: Y(k), z: T, size: 0, tip: 0, gx: 1, gy: 0, turn: rnd(0, 6.28), i: 0, up: 0, act: null, born: 0 });
  const free = () => { for (let i = 0; i < 32; i++) if (!stones[i]) return i; return stones.findIndex(s => s && s.gone); };

  function apply(g, calm, t) {
    const S = window.StageScene, prev = st, fast = !!g.fast && !S.still, live = !calm && !fast && !S.still && !!prev; st = g; let busy = 0; const L = g.last, now = new Map(), want = []; for (const s of stones) if (s && !s.gone) now.set(s.k, s);
    g.b.forEach((v, k) => { if (v) want.push(k); }); const fresh = want.filter(k => !now.has(k) || now.get(k).side !== g.b[k] - 1), left = [...now.values()].filter(s => !g.b[s.k] || g.b[s.k] !== s.side + 1);
    for (const s of now.values()) s.c = g.c[s.side];
    const slide = (s, k, o) => { const x = X(k), y = Y(k), d = Math.hypot(x - s.x, y - s.y); if (d > .5) { s.gx = (x - s.x)/d; s.gy = (y - s.y)/d; } s.k = k; s.act = { fx: s.x, fy: s.y, tx: x, ty: y, ...o }; };
    const take = (k, side) => { const i = left.findIndex(s => s.k === k && (side === undefined || s.side === side)); return i < 0 ? null : left.splice(i, 1)[0]; }, goes = k => { const i = fresh.indexOf(k); if (i >= 0) fresh.splice(i, 1); return i >= 0; };
    if (live && g.calm >= 0 && prev.calm !== g.calm && prev.sel >= 0) { const s = take(g.sel ?? prev.sel); if (s && goes(g.calm)) { slide(s, g.calm, { t0: t, dur: 330, kind: 'calm' }); busy = 330; } }
    else if (live && L && L.p && (left.length || fresh.length) && !(g.calm >= 0)) {
      // a whole turn: the quiet step first, unless it has been seen already, then the blow
      const q = take(L.q[0], L.side); if (q && goes(L.q[1])) { slide(q, L.q[1], { t0: t + 60, dur: 330, kind: 'calm' }); busy = 480; }
      const p = take(L.p[0], L.side), h = L.hit >= 0 ? take(L.hit, 1 - L.side) : null;
      if (p && goes(L.p[1])) {
        const wind = 170, t0 = t + busy, d = Math.hypot(X(L.p[1]) - p.x, Y(L.p[1]) - p.y), first = h ? Math.max(0, Math.hypot(h.x - p.x, h.y - p.y) - 2*R + 1) : d; slide(p, L.p[1], { t0, wind, dur: h ? 230 : 300, kind: 'blow', first }); const at = t0 + wind + (h ? 230*Math.pow(Math.min(1, first/d), .42) : 300); busy = at - t;
        if (h) {
          const lost = L.end < 0, o = lost ? brink(L.p[0], L.p[1], L.hit) : null, far = lost ? o.room + 2*R/P : 0; if (!lost) goes(L.end); h.gx = lost ? o.gx : p.gx; h.gy = lost ? o.gy : p.gy;
          h.act = { fx: h.x, fy: h.y, tx: lost ? X(L.hit) + o.dx*P*far : X(L.end), ty: lost ? Y(L.hit) + o.dy*P*far : Y(L.end), t0: at, dur: lost ? 260 + o.room*200 : 380, kind: lost ? 'fall' : 'hit', c: p.c, by: p, o };
          if (lost) { h.gone = true; h.k = -1; } else h.k = L.end; p.act.meet = at; busy += lost ? 900 + o.room*200 : 380;
        }
      }
    }
    // another position: the nearest stones of the same side go to the new places, the rest come up or sink
    for (const k of fresh.slice()) { const side = g.b[k] - 1; let best = null; for (const s of left) if (s.side === side && s.k >> 4 === k >> 4 && (!best || Math.hypot(s.x - X(k), s.y - Y(k)) < Math.hypot(best.x - X(k), best.y - Y(k)))) best = s; if (best) { left.splice(left.indexOf(best), 1); goes(k); if (S.still) { best.k = k; best.x = X(k); best.y = Y(k); best.act = null; } else slide(best, k, { t0: t, dur: fast ? 150 : calm ? 520 : 260, kind: 'go' }); } }
    for (const s of left) { s.gone = true; s.act = { kind: 'sink', t0: t, dur: S.still ? 1 : 240 }; }
    fresh.forEach((k, n) => { const i = free(); if (i < 0) return; const s = make(k, g.c[g.b[k] - 1], g.b[k] - 1); s.act = { kind: 'come', t0: t + (S.still || fast ? 0 : ((k & 3) + (k >> 4)*2)*45), dur: S.still ? 1 : 420 }; stones[i] = s; });
    // cells, arrows, the light on the boards
    const dots = new Set(g.dots || []), hot = g.hot ?? -1; for (let k = 0; k < 64; k++) { const q = cells[k], had = q.wdot, to = k === hot && dots.has(k) ? [.22, 2] : L && L.p && (k === L.q[1] || k === L.p[1]) ? [.13, .8] : L && L.p && (k === L.q[0] || k === L.p[0]) ? [.07, .45] : [0, 0]; q.wdot = dots.has(k) ? 1 : 0; if (q.wdot && !had) q.pop = t + busy*.6 + rnd(0, 90); q.want = to[0]; q.wrim = to[1]; if (to[0]) q.c = k === hot ? g.turn : L.c; if (q.wdot) q.dc = g.turn; }
    arrows = (g.arms || []).map(([a, b, h, end], i) => { const was = arrows.find(q => q.a === a && q.b === b); return { a, b, h, end, c: g.turn, s: was ? was.s : 0, t0: was ? was.t0 : t + busy*.8 + i*45, hot: hot === a || hot === b || hot === h }; });
    const few = [0, 1].map(s => [0, 1, 2, 3].map(b => { let n = 0; for (let c = 0; c < 16; c++) if (g.b[b*16 + c] === s + 1) n++; return n; })); boards.forEach((q, b) => { q.want = g.lit ? g.lit[b] : 1; q.risk = g.plain ? -1 : few[0][b] === 1 ? 0 : few[1][b] === 1 ? 1 : -1; if (!g.plain && few[0][b] === 1 && few[1][b] === 1) q.risk = 2; if (q.risk >= 0 && q.risk < 2) q.c = g.c[q.risk]; });
    const risk = boards.map(q => q.risk).join(); if (live && risk !== alarmed.key && boards.some(q => q.risk >= 0)) alarmed = { key: risk, from: t + busy, till: t + busy + 5200, beat: 0 }; else if (!boards.some(q => q.risk >= 0)) alarmed = { key: risk, till: 0 };
    const w = g.win; if (w !== null && w !== undefined && w >= 0) { if (!over) { over = t + busy - (busy ? 420 : 0); const b = few.findIndex(r => r.includes(0)); poolC = w; if (b >= 0) { const k = few[b].indexOf(0); boards[k].burst = over; boards[k].c = w; } } } else over = 0;
  }
  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/110), go = (v, to, k = k1, eps = .004) => { const d = to - v; if (Math.abs(d) < eps) return to; busy = true; return v + d*k; }, won = over && t >= over;
    stones.forEach((s, i) => {
      if (!s) return; const a = s.act; let lift = 0, glow = 0; s.tip = go(s.tip, 0, 1 - Math.exp(-dt/80));
      if (a) {
        const u = Math.max(0, Math.min(1, (t - a.t0)/a.dur)); busy = true;
        if (a.kind === 'come') { s.size = back(u); s.z = T + 60*(1 - u)*(1 - u); if (u >= 1) { s.act = null; s.z = T; } }
        else if (a.kind === 'sink') { s.size = 1 - u*u; if (u >= 1) stones[i] = null; return; }
        else if (a.kind === 'go' || a.kind === 'calm') { const e = ease(u); s.x = a.fx + (a.tx - a.fx)*e; s.y = a.fy + (a.ty - a.fy)*e; lift = a.kind === 'calm' ? 5*Math.sin(Math.PI*u) : 8*Math.sin(Math.PI*u); s.tip = a.kind === 'calm' ? .10*Math.sin(Math.PI*u) : 0; if (a.kind === 'calm' && u > .05 && !a.said) { a.said = true; S.onland?.('slide', s.k); } if (u >= 1) { s.act = null; if (a.kind === 'calm') S.ring({ x: s.x, y: s.y, c: s.c, size: 70, amp: .35, dur: 520 }); } }
        else if (a.kind === 'blow') {
          const w = t - a.t0; if (w < a.wind) { const e = Math.sin(Math.max(0, w)/a.wind*Math.PI/2); s.x = a.fx - s.gx*11*e; s.y = a.fy - s.gy*11*e; lift = 7*e; s.tip = -.16*e; glow = .5*e; }
          else { const v = Math.min(1, (w - a.wind)/a.dur), e = Math.pow(v, 2.4), x0 = a.fx - s.gx*11, y0 = a.fy - s.gy*11; s.x = x0 + (a.tx - x0)*e; s.y = y0 + (a.ty - y0)*e; lift = 7*(1 - v)*(1 - v); s.tip = .20*Math.sin(Math.PI*v); glow = .6;
            if (a.meet && t >= a.meet && !a.hit) { a.hit = true; const x = s.x + s.gx*R, y = s.y + s.gy*R; S.ring({ x, y, c: s.c, size: 190, amp: .95, dur: 760 }); S.onland?.('clash', s.k); puff(t, { x, y, z: 12, r0: 20, r1: 34, a: 1.1, kind: 3, life: 170 }); for (let n = 0; n < 9; n++) { const q = Math.atan2(s.gy, s.gx) + rnd(-1.3, 1.3), f = rnd(90, 230); puff(t, { x, y, z: 10, vx: Math.cos(q)*f, vy: Math.sin(q)*f, vz: rnd(40, 150), fall: 420, drag: 1.4, r0: 3.4, r1: 1.2, a: 1, kind: 1 + (n % 2 ? s.c : 1 - s.c), life: rnd(300, 620) }); } }
            if (v >= 1) { s.act = null; s.x = a.tx; s.y = a.ty; if (!a.meet) { S.ring({ x: s.x, y: s.y, c: s.c, size: 110, amp: .5, dur: 620 }); S.onland?.('put', s.k); } for (let n = 0; n < 5; n++) { const q = n/5*6.28 + rnd(0, 1); puff(t, { x: s.x + Math.cos(q)*R, y: s.y + Math.sin(q)*R, z: 3, vx: Math.cos(q)*40, vy: Math.sin(q)*40, vz: 14, r0: 4, r1: 11, a: .6, life: 480 }); } } }
        } else if (a.kind === 'hit') { if (t >= a.t0) { ahead(s, a, out(u)); s.tip = .26*Math.sin(Math.PI*u)*(1 - u*.4); lift = 5*Math.sin(Math.PI*u); s.turn += dt*.004*(1 - u); if (u >= 1) s.act = null; } }
        else if (a.kind === 'fall') {      // it slides over what is left of the board and out past the edge, hangs there for a moment, tips and is gone
          const w = t - a.t0, hang = 430, o = a.o, kx = o.inX ? 0 : o.dx*P, ky = o.inY ? 0 : o.dy*P, tight = o.inX || o.inY;      // tight: down the gap between two pillars, on its side
          if (w < 0) { /* not touched yet */ }
          else if (w < a.dur) { const v = w/a.dur; ahead(s, a, out(v)); s.tip = .12*v; glow = .4; }
          else if (w < a.dur + hang) { const v = (w - a.dur)/hang; s.x = a.tx + kx*.05*v; s.y = a.ty + ky*.05*v; s.tip = .12 + .15*Math.sin(v*Math.PI*3)*(1 - v*.5) + .42*v*v*v; lift = -3*v*v; glow = .4 + .3*Math.sin(v*20); if (!a.teeter) { a.teeter = true; S.onland?.('teeter', i); } }
          else { const v = (w - a.dur - hang)/1000; s.x = a.tx + kx*(.05 + v*1.3); s.y = a.ty + ky*(.05 + v*1.3); s.z = T - 3 - 520*v*v; s.tip = tight ? Math.min(Math.PI/2, .54 + v*6.5) : .54 + v*6.5; s.size = tight ? Math.max(.9, 1 - v) : 1; if (!a.gone) { a.gone = true; S.onland?.('fall', i); } s.i = go(s.i, 1.1, 1 - Math.exp(-dt/140)); if (s.z < -430) { puff(t, { x: s.x, y: s.y, z: -400, r0: 26, r1: 130, a: 1.0, kind: 1 + s.c, life: 1100, drag: 0 }); puff(t, { x: s.x, y: s.y, z: -380, r0: 20, r1: 90, a: .7, kind: 0, life: 1300, drag: 0, vz: 24 }); stones[i] = null; } return; }
        }
      } else if (!s.gone) { s.x = X(s.k); s.y = Y(s.k); s.size = go(s.size, 1); }
      const sel = st && (st.calm >= 0 ? st.calm === s.k : st.sel === s.k), arm = st && st.arms && st.arms.some(q => q[0] === s.k); s.up = go(s.up, sel ? 1 : arm ? .45 : 0); s.z = (a && a.kind === 'come' ? s.z : T) + lift + s.up*7;
      const q = boards[s.k >> 4] || boards[0], alone = q.risk === s.side || q.risk === 2 ? 1 : 0, beat = alone && alarmed.till > t && t > alarmed.from ? .55*Math.pow(Math.max(0, Math.sin((t - alarmed.from)/1040*2*Math.PI)), 3) + .35*Math.pow(Math.max(0, Math.sin((t - alarmed.from)/1040*2*Math.PI - 1.1)), 5) : alone*.18; if (alone && alarmed.till > t) busy = true;
      const want = won ? (st.win === s.c ? 1.0 : t > over + 250 + (s.k & 15)*55 ? .03 : .5) : (.42 + .42*s.up)*(q.want < .6 && !sel ? .62 : 1) + glow + beat; s.i = go(s.i, want, S.still ? 1 : 1 - Math.exp(-dt/(glow || beat ? 60 : won ? 260 : 150)));
      if (won && st.win === s.c && !S.still) { const v = (t - over - 300 - Math.hypot(s.x, s.y)*1.1)/420; if (v > 0 && v < 2) { busy = true; s.z += 20*Math.abs(Math.sin(Math.PI*v))*(v < 1 ? 1 : .45); } if (v < 2) busy = true; } if (won && t < over + 1500) busy = true;
    });
    if (alarmed.till > t && t > alarmed.from && Math.floor((t - alarmed.from)/1040) >= alarmed.beat && alarmed.beat < 3) { alarmed.beat++; S.onland?.('heart', 0); }
    for (let k = 0; k < 64; k++) { const q = cells[k]; q.a = go(q.a, q.want); q.rim = go(q.rim, q.wrim); if (q.wdot) { const u = S.still ? 1 : Math.max(0, Math.min(1, (t - q.pop)/280)); q.dot = back(u); if (u < 1) busy = true; } else q.dot = go(q.dot, 0, S.still ? 1 : 1 - Math.exp(-dt/55)); }
    for (const q of arrows) { if (t < q.t0) busy = true; else q.s = go(q.s, q.hot ? 1.15 : .62, S.still ? 1 : 1 - Math.exp(-dt/90)); }
    boards.forEach((q, b) => { q.on = go(q.on, q.want ?? 1, S.still ? 1 : 1 - Math.exp(-dt/200)); q.alarm = go(q.alarm, q.risk >= 0 && !won ? (alarmed.till > t && t > alarmed.from ? .45 + .55*Math.pow(Math.max(0, Math.sin((t - alarmed.from)/1040*2*Math.PI)), 3) : .45) : 0, 1 - Math.exp(-dt/90)); q.flash = go(q.flash, q.burst && won && t < q.burst + 260 ? 1.4 : 0, 1 - Math.exp(-dt/(q.burst && t < q.burst + 260 ? 60 : 620))); if (!over) q.burst = 0; });
    pool = go(pool, won ? .9 : 0, S.still ? 1 : 1 - Math.exp(-dt/600));
    bits = bits.filter(b => t < b.born + b.life); for (const b of bits) { busy = true; const q = dt/1000, f = Math.exp(-b.drag*q); b.vx *= f; b.vy *= f; b.vz = b.vz*f - b.fall*q; b.x += b.vx*q; b.y += b.vy*q; b.z += b.vz*q; }
    clockT = t; return busy;
  }
  function fill(data) {
    data.fill(0); const row = r => r*N*4, t = clockT; let top = 12;
    stones.forEach((s, i) => { if (!s) return; data.set([s.x, s.y, s.z, s.size], i*4); data.set([s.c, s.i, s.tip, s.turn], row(1) + i*4); data.set([s.gx, s.gy], row(2) + i*4); top = Math.max(top, s.z + 24); });
    cells.forEach((q, k) => data.set([q.a, q.rim, q.dot > .01 && q.a < .01 ? q.dc : q.a > .01 ? q.c : q.dc || 0, Math.min(1.2, q.dot)], row(3) + k*4));
    boards.forEach((q, b) => data.set([q.on, q.alarm, q.flash, q.c], (40 + b)*4)); data.set([haze, pool, poolC], 44*4);
    let na = 0; for (const q of arrows) { if (q.s < .01 || na > 14) continue; data.set([X(q.a), Y(q.a), X(q.b), Y(q.b)], (48 + na)*4); data.set([Math.min(1, q.s), q.c], row(1) + (48 + na)*4); na++; }
    let n = 0; for (const b of bits) { const u = Math.max(0, (t - b.born)/b.life); data.set([b.x, b.y, b.z, b.r0 + (b.r1 - b.r0)*(1 - (1 - u)*(1 - u))], row(4) + n*4); data.set([b.a*(1 - u)*(1 - u), b.kind], row(5) + n*4); n++; } data.set([na, n], 45*4); return top;
  }
  const boxes = (d, put) => { for (let i = 0; i < 32; i++) if (d[i*4 + 3] > .05) { const tip = Math.abs(d[(N + i)*4 + 2]) > .02, r = 22.5*Math.max(1, d[i*4 + 3]); put(i, d[i*4], d[i*4 + 1], r, d[i*4 + 2] - (tip ? r : 9.5), d[i*4 + 2] + (tip ? r : 9.5)); } };
  // a line of sight meets the top of the stones' layer: the cell under it
  function pick(o, d) { const at = z => { const t = (z - o[2])/d[2]; return [o[0] + d[0]*t, o[1] + d[1]*t]; }, cell = ([x, y]) => { const c = Math.floor((x - (x < 0 ? -BX : BX))/P + 2), r = Math.floor((y - (y < 0 ? -BY : BY))/P + 2); return c < 0 || r < 0 || c > 3 || r > 3 ? -1 : (y < 0 ? 0 : 32) + (x < 0 ? 0 : 16) + r*4 + c; }; const a = cell(at(8)), k = a >= 0 && st && st.b[a] ? a : cell(at(0)); return { cell: k, x: k < 0 ? 999 : X(k), y: k < 0 ? 999 : Y(k) }; }
  window.ShobuScene = { glsl: { both, view, grid: false }, n: N, rows: 6, loose: { n: 32, r: R, most: 5.5, turn: .5, carry: true, set(d, i, x, y, a) { d[i*4] += x; d[i*4 + 1] += y; d[(N + i)*4 + 3] += a; } }, apply, step, fill, boxes, pick, X, Y, P, pace: 1900,
    lamp: [.69, .74], sky: { frag: drop, mood: () => [pool, poolC] },
    play: { tilt: .50, roll: 0, zoom: .93, small: .95, H: 1200, y: .51 }, lobby: { roll: -.52, tilt: 1.0, zoom: .95, right: .02 }, end: { tilt: .92, roll: .34 } };
})();
