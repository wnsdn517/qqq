// The Quoridor board as a lit scene (WebGL2, no library): stone tiles, walls that rise out of the grooves and two pawns
// that give off light. The walls block that light, so a glance shows what they close off. The page's SVG board stays on
// top for input, move dots and previews; without WebGL2 (or with 입체 효과 off) the SVG draws everything as before.
//
//   QScene.mount({board, tint})   board: the element the SVG fills; tint(): {p1, p2, bg} as css colours
//   QScene.on                     true while the scene draws the board
//   QScene.sync(game)             game = {pawns:[{r,c},{r,c}], h:[][], v:[][], flip, colors:[0|1,0|1], lead, winner,
//                                         last: the wall just placed {r,c,o,color}, tiles: lit cells [{r,c,color,a,rim}]}
//   QScene.show(walls)            previews as see-through walls; QScene.refit(): the page may have moved the board
//   QScene.view(name)             'lobby' (tilted, the demo plays by itself) | 'play' (straight above, matches the SVG) | 'end'
//   QScene.demo(states, from)     the positions the lobby walks through from number `from` on, same shape as sync's game
//   QScene.foe(level)             0..1: how bright the opponent's light burns in the lobby
//   QScene.enable(bool)           the 입체 효과 setting
//   QScene.hush(0..1, ms)         the lamp goes down (somebody is thinking), within about ms; .slow(rate, ms): the table's time runs slower for a while
//   QScene.ontap = f(x)           the table was tapped before a game; x: where, -1 left .. 1 right
//   QScene.weight(0..1)           how far the wall about to stand sends the other side round: the light of its landing runs further; .refuse(): the light under the finger shakes its head
//
//   QScene.onland = f(kind)       called when a wall lands ('wall') or a pawn does ('pawn'); QScene.onpawn = f(seat, x, y, z): where a pawn is, every frame it moves
// It draws only while something moves, then sharpens the still picture over a few frames and stops.
(() => {
  'use strict';
  const HALF = 262, STEP = 56, MAXW = 24, SAMPLES = 8, TILE = 5, CELLS = 20, SPAN = 28;      // 2^TILE pixels: the squares of the screen, SPAN units: the squares of the table, that know which walls matter to them
  const less = matchMedia('(prefers-reduced-motion: reduce)'), still = { get matches() { return less.matches || !!window.Boot?.back; } };      // Boot.back: a game goes on, so everything is in its place at once

  const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
  const FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;      // int: a wall is one bit of a number; without this a phone keeps 16 bits, and the 17th wall on was never seen
uniform vec2 uRes, uC, uJit, uTilt, uRoll;      // canvas px, board centre px, sub-pixel shift, (cos, sin) pairs
uniform float uF, uH, uDark;                     // focal length px, camera distance, 1 = dark theme
uniform vec4 uW[${MAXW}];                        // wall rectangles x0 y0 x1 y1, board centre = 0
uniform vec4 uX[${MAXW}], uY[${MAXW}];            // per wall: top, underside, how much glass, how solid | glint along its edge (< 0: none), its colour while falling, how much of its owner's colour it shows, owner
uniform vec3 uPal[2], uTrailC[2]; uniform vec4 uTrail[2];   // the owners' colours; the ways the pawns came
uniform vec3 uL[2], uCol[2], uGoal[2], uKey;     // orbs, their light, goal line colours, direction to the lamp
uniform float uI[2];
uniform vec3 cTile, cGroove, cWall, cFloor, cLamp, cSky, uWaveC[4];
uniform vec4 uMk[2], uHi[6], uGh[3], uGhC[3];    // outlines of the last walls; lit tiles (x y strength rim); see-through walls and their colours (rgb, opacity)
uniform vec3 uMkC[2], uHiC[6];
uniform vec4 uWave[4];                           // rings of light running out from landings: x y radius strength
uniform vec4 uTouch; uniform vec3 uTouchC;       // the light under the finger: x y radius strength
uniform float uCut;                              // 1: what is not the board gets one colour (cut)
uniform float uHush, uOn;                        // how far the lamp is down; the picture coming out of the dark
uniform highp usampler2D uTiles, uNear;          // the walls a square of the screen can show | a square of the table: whose shadow reaches it, which stand between it and the one orb, the other
out vec4 o;
int low(inout uint m){ uint b = m & (0u - m); m ^= b; return int(floatBitsToUint(float(b)) >> 23) - 127; }      // the lowest bit, taken out
uvec4 near(vec2 p){ return texelFetch(uNear, clamp(ivec2(floor(p/${SPAN}.)) + ${CELLS/2}, 0, ${CELLS - 1}), 0); }
const float GD = 7., SLAB = 30.;

float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
float box2(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
// distance to the nearest tile (< 0 inside), with the direction out of it
float tileSd(vec2 p, out vec2 id, out vec2 g){
  vec2 q = p + 248.; id = clamp(floor((q + 4.)/56.), 0., 8.);
  vec2 l = q - id*56. - 24., d = abs(l) - 17., m = max(d, 0.);
  g = sign(l)*(d.x > 0. && d.y > 0. ? normalize(m) : d.x > d.y ? vec2(1,0) : vec2(0,1));
  return length(m) + min(max(d.x, d.y), 0.) - 7.;
}
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
float rimSd(vec2 p){ return max(slabSd(p), -box2(p, vec2(251.), 9.)); }

// how much of an orb (a disc of light, radius R) a point sees past the walls standing on the board
float seen(vec2 P, vec2 L, float z, uint m){
  vec2 D = L - P; float d = length(D); if (d < 1.) return 1.;
  vec2 u = D/d, v = vec2(-u.y, u.x); float occ = 0.; const float R = 8.;
  while (m != 0u) {
    int i = low(m);
    if (uX[i].x < z + 2. || uX[i].y > 12.) continue;
    vec4 w = uW[i]; vec2 c = (w.xy + w.zw)*.5, h = (w.zw - w.xy)*.5, ax = h.x > h.y ? vec2(h.x - 1., 0) : vec2(0, h.y - 1.);
    vec2 A = c - ax - P, B = c + ax - P;
    float a = dot(A, u), b = dot(B, u), p = dot(A, v), q = dot(B, v);
    if (max(a, b) < .5 || min(a, b) > d) continue;
    if (a < .5) { p = mix(p, q, (.5 - a)/(b - a)); a = .5; } else if (b < .5) { q = mix(q, p, (.5 - b)/(a - b)); b = .5; }
    if (a > d) { p = mix(p, q, (d - a)/(b - a)); a = d; } else if (b > d) { q = mix(q, p, (d - b)/(a - b)); b = d; }
    float ka = d/a, kb = d/b, lo = min((p - 3.)*ka, (q - 3.)*kb), hi = max((p + 3.)*ka, (q + 3.)*kb);
    occ += max(0., min(hi, R) - max(lo, -R))/(2.*R) * smoothstep(z + 2., z + 14., uX[i].x);
  }
  return clamp(1. - occ, 0., 1.);
}
vec3 orbs(vec3 P, vec3 N, float wrap){
  vec3 s = vec3(0.); uvec4 at = near(P.xy);
  for (int k = 0; k < 2; k++) {
    if (uI[k] < .01) continue;
    vec3 D = uL[k] + vec3(0, 0, 26.) - P; float d2 = dot(D, D), nl = max(mix(dot(N, D)/sqrt(d2), 1., wrap), 0.);
    float e = uI[k]*nl/(1. + d2/8200.);
    if (e > .004) s += uCol[k]*e*seen(P.xy + N.xy*1.5, uL[k].xy, P.z, k == 0 ? at.g : at.b);
  }
  return s;
}
// the lamp above the board: soft shadows of the walls, and the darkening where they meet the stone
vec2 lamp(vec2 P){
  float sh = 1., ao = 1.; uint m = near(P).r;
  while (m != 0u) {
    int i = low(m);
    if (uX[i].x < 1.) continue;
    float up = max(uX[i].y, 0.); vec2 dn = -uKey.xy/uKey.z; vec4 w = uW[i]; vec2 c = (w.xy + w.zw)*.5, h = (w.zw - w.xy)*.5, off = dn*(uX[i].x - up), q = P - c - dn*up;
    float s = clamp(h.x > h.y ? q.y/off.y : q.x/off.x, 0., 1.), b = mix(1.2, 6., s) + up*.07;   // how far down the wall the shadow's edge comes from: measured across it, so it runs along its whole length
    sh *= mix(.25 + .5*min(up/300., 1.), 1., smoothstep(-b, b, box2(q - s*off, h, 2.)));
    if (up < 4.) ao *= 1. - .34*exp(-max(box2(q, h, 2.), 0.)/6.);
  }
  return vec2(sh, ao);
}
vec3 mirror(vec3 P, vec3 rd, vec3 N, float amt){
  vec3 R = reflect(rd, N), s = vec3(0.);
  for (int k = 0; k < 2; k++) { vec3 D = uL[k] - P; float t = max(dot(D, R), 0.), b = length(D - R*t); s += uCol[k]*uI[k]*(exp(-b/9.)*1.2 + exp(-b/34.)*.16)*step(1., t); }
  return s*amt;
}

void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) + uJit;
  vec3 ro = vec3(0, 0, uH), rd = vec3((px - uC)/uF, -1.);
  ro = vec3(ro.x, ro.y*uTilt.x + ro.z*uTilt.y, ro.z*uTilt.x - ro.y*uTilt.y);
  rd = vec3(rd.x, rd.y*uTilt.x + rd.z*uTilt.y, rd.z*uTilt.x - rd.y*uTilt.y);
  ro.xy = mat2(uRoll.x, uRoll.y, -uRoll.y, uRoll.x)*ro.xy; rd.xy = mat2(uRoll.x, uRoll.y, -uRoll.y, uRoll.x)*rd.xy;
  rd = normalize(rd);
  float T = 1e6; vec3 col = cSky, N = vec3(0, 0, 1), P; int mat = 0; int wi = -1;
  // the ground plane, the slab's side, the tiles and the grooves between them
  if (rd.z < -.001) {
    float t0 = -ro.z/rd.z; vec3 A = ro + rd*t0;
    float tf = -(ro.z + SLAB)/rd.z; vec3 F = ro + rd*tf;
    if (slabSd(A.xy) < 0.) {
      vec2 id, g; float s = tileSd(A.xy, id, g), r = rimSd(A.xy);
      if (min(s, r) < 0.) { T = t0; P = A; mat = s < r ? 1 : 2; }
      else {
        float t1 = -(ro.z + GD)/rd.z; vec3 B = ro + rd*t1; vec2 g2; float s1 = tileSd(B.xy, id, g2);
        if (min(s1, rimSd(B.xy)) < 0.) { T = mix(t0, t1, .5); P = ro + rd*T; mat = 3; N = normalize(vec3(g2, .25)); }
        else { T = t1; P = B; mat = 4; }
      }
    } else {
      vec3 Q = A; float len = length(F - A), run = 0.; bool side = false; vec3 dir = (F - A)/max(len, 1e-3);
      for (int i = 0; i < 12; i++) { float s = slabSd(Q.xy); if (s < .15) { side = true; break; } run += s/max(length(dir.xy), .05); if (run > len) break; Q = A + dir*run; }
      if (side) { T = t0 + run; P = Q; mat = 5; vec2 e = vec2(.5, 0); N = normalize(vec3(slabSd(Q.xy + e.xy) - slabSd(Q.xy - e.xy), slabSd(Q.xy + e.yx) - slabSd(Q.xy - e.yx), 0.)); }
      else { T = tf; P = F; mat = 6; }
    }
  }
  vec3 inv = 1./rd; uint all = texelFetch(uTiles, ivec2(gl_FragCoord.xy) >> ${TILE}, 0).r;
  while (all != 0u) {
    int i = low(all);
    if (uX[i].x < -GD + .5) continue;
    vec3 a = (vec3(uW[i].xy, max(-GD, uX[i].y)) - ro)*inv, b = (vec3(uW[i].zw, uX[i].x) - ro)*inv, lo = min(a, b), hi = max(a, b);
    float t = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
    if (t < f && t > 0. && t < T) { T = t; mat = 7; wi = i; N = -sign(rd)*(lo.x > lo.y && lo.x > lo.z ? vec3(1,0,0) : lo.y > lo.z ? vec3(0,1,0) : vec3(0,0,1)); P = ro + rd*t; }
  }
  int orb = -1;
  for (int k = 0; k < 2; k++) {
    vec3 q = ro - uL[k]; float b = dot(q, rd), c = dot(q, q) - 225., h = b*b - c;
    if (h > 0. && -b - sqrt(h) < T) { T = -b - sqrt(h); orb = k; P = ro + rd*T; N = (P - uL[k])/15.; }
  }

  vec3 amb = mix(vec3(.82, .86, .95), vec3(.17, .185, .22), uDark)*(1. - mix(.16, .34, uDark)*uHush), under = vec3(0.);
  bool glass = orb < 0 && mat == 7 && uX[wi].w*(1. - uX[wi].z) < .995; vec2 id0, g0; float s0 = 0.;
  if (mat == 1 || mat == 2 || mat == 4) { s0 = tileSd(P.xy, id0, g0); if (orb < 0 && mat == 1) N = normalize(vec3(g0*smoothstep(-4., 0., s0)*.75, 1.)); }
  // the orbs' light on what is seen, and through glass on the stone below as well. One place in the program for all of them: every other copy costs the driver seconds to compile
  vec3 lit = vec3(0.), low0 = vec3(0.), A0 = ro + rd*(-ro.z/rd.z); int jobs = orb >= 0 || mat == 0 || mat == 5 || mat == 6 ? 0 : glass ? 2 : 1;
  for (int j = 0; j < jobs; j++) {
    if (j == 0 && mat == 7 && N.z > .5) continue;
    vec3 e = orbs(j == 1 ? vec3(A0.xy, 0.) : P, j == 1 ? vec3(0, 0, 1) : N, j == 1 || mat < 3 ? .12 : mat == 3 ? .2 : .1); if (j == 1) low0 = e; else lit = e;
  }
  vec2 l = orb < 0 && (mat == 1 || mat == 2 || mat == 4) ? lamp(P.xy) : vec2(1.);
  if (glass) {                                             // roughly the stone below, seen through the glass
    vec2 id, g; float s = min(tileSd(A0.xy, id, g), rimSd(A0.xy)); under = mix(cGroove*.55, cTile, smoothstep(.6, -.6, s))*(amb*1.1 + cLamp*.8 + low0*mix(1.6, 4.6, uDark));
  }
  if (orb >= 0) {
    float f = max(dot(N, -rd), 0.), on = clamp(uI[orb]*1.3, .12, 1.);
    vec3 c = uCol[orb];
    col = (c*(.75 + 1.7*f*f) + vec3(1., .985, .97)*pow(f, 7.)*.85)*on + c*.08;
    col += pow(max(dot(reflect(rd, N), uKey), 0.), 90.)*.5;
  } else if (mat == 1 || mat == 2) {
    vec2 id = id0, g = g0; float s = s0, n = noise(P.xy*.11)*.6 + noise(P.xy*.45)*.3 + noise(P.xy*1.7)*.1;
    vec3 base = mat == 1 ? cTile*(1. + (hash(id + 3.) - .5)*.13) : cGroove*1.25;
    base *= .9 + .2*n;
    col = base*(amb*l.y + cLamp*max(dot(N, uKey), 0.)*l.x*l.y + lit*mix(1.6, 4.6, uDark)*l.y);
    col += mirror(P, rd, normalize(N + vec3((n - .5)*.03)), mix(.10, .22, uDark))*l.y;
    // the goal lines glow at their edge and on the first tiles
    for (int k = 0; k < 2; k++) {
      float y = k == 0 ? 255. - P.y : P.y + 255.;
      float side = smoothstep(249., 240., abs(P.x));
      col += uGoal[k]*side*(mat == 2 ? smoothstep(2.4, 1.2, abs(y))*1.25 : 0.) + uGoal[k]*side*base*exp(-max(y, 0.)/17.)*1.5*mix(.35, 1., uDark);
    }
  } else if (mat == 3) {
    col = cTile*.42*(amb + lit*1.6);
  } else if (mat == 4) {
    float s = s0, deep = .5 + .5*smoothstep(0., 4., s);
    col = cGroove*deep*(amb*.8 + cLamp*.45*l.x + lit*mix(1., 3., uDark))*l.y;
  } else if (mat == 5) {
    col = cGroove*(.75 + .25*smoothstep(-SLAB, 0., P.z))*(amb*.7 + cLamp*max(dot(N, uKey), 0.)*.7);
  } else if (mat == 6) {
    float s = slabSd(P.xy), far = smoothstep(300., 1500., length(P.xy - vec2(ro.x, ro.y)*.35));
    float drop = 1. - mix(.42, .7, uDark)*exp(-max(slabSd(P.xy + uKey.xy/uKey.z*SLAB) + 6., 0.)/30.);
    vec3 li = vec3(0.);
    for (int k = 0; k < 2; k++) { vec3 D = uL[k] - P; li += uCol[k]*uI[k]/(1. + dot(D, D)/26000.); }
    col = cFloor*(amb*1.05 + cLamp*.5)*drop + cFloor*li*mix(.7, 3.2, uDark)*(1. - exp(-s/50.));
    col = mix(col, cSky, far);
  } else if (mat == 7) {
    vec4 w = uW[wi]; vec2 e = min(P.xy - w.xy, w.zw - P.xy);
    float top = N.z, n = noise(P.xy*.23 + P.z*.2), rim = smoothstep(2.4, .4, top > .5 ? min(e.x, e.y) : uX[wi].x - P.z);
    vec3 base = mix(cWall, uPal[int(uY[wi].w + .5)]*mix(1., .85, uDark) + mix(.02, .10, uDark), uY[wi].z*.78)*(.93 + .14*n);
    float foot = mix(mix(.5, 1., smoothstep(-GD, 15., P.z - max(uX[wi].y, -GD) - GD)), 1., top);
    vec3 thru = vec3(0.);                                   // light seeping through the stone near an orb
    for (int k = 0; k < 2; k++) { vec3 D = uL[k] - P; thru += uCol[k]*uI[k]/(1. + dot(D, D)/2600.); }
    col = base*(amb*foot + cLamp*max(dot(N, uKey), 0.)*1.05*foot + (top > .5 ? thru*.75 : lit*mix(1.4, 2.6, uDark) + thru*.3));
    col += base*rim*(cLamp*.3 + thru*.4);
    vec4 X = uX[wi], Y = uY[wi]; vec3 own = uPal[int(Y.y + .5)];
    if (X.w*(1. - X.z) < .995) {                             // being lowered: glass in its owner's colour turning into stone
      col = mix(col, own*(.34 + rim*1.5) + rim*.25, X.z);
      col = mix(under, col, X.w*mix(1., .62 + .38*rim, X.z));
    }
    if (Y.x >= 0.) {                                         // a glint runs along its top edge from the middle to both ends
      vec4 k = uW[wi]; vec2 h2 = (k.zw - k.xy)*.5, m2 = P.xy - (k.xy + k.zw)*.5; float along = h2.x > h2.y ? abs(m2.x)/h2.x : abs(m2.y)/h2.y;
      col += (vec3(1., .98, .96)*.9 + own*.5)*exp(-pow((along - Y.x*2.1)*4.5, 2.))*(rim*1.5 + top*.35)*smoothstep(1., .75, Y.x);
    }
  }
  // where the last wall went in: a line of light on the floor around it, so the wall itself hides what is behind it
  if (orb < 0 && (mat == 1 || mat == 2 || mat == 4)) for (int k = 0; k < 2; k++) if (dot(uMkC[k], uMkC[k]) > 1e-5) {
    float d = box2(P.xy - (uMk[k].xy + uMk[k].zw)*.5, (uMk[k].zw - uMk[k].xy)*.5 + 1.6, 3.);
    col += uMkC[k]*(smoothstep(1.3, .3, abs(d))*.62 + exp(-max(d, 0.)/10.)*.2)*(mat == 4 ? .8 : 1.);
  }
  if (mat != 6 && mat != 7) for (int k = 0; k < 2; k++) if (dot(uTrailC[k], uTrailC[k]) > 1e-5) {
    vec2 a = uTrail[k].xy, e = uTrail[k].zw - a; float q = clamp(dot(P.xy - a, e)/max(dot(e, e), 1.), 0., 1.), d = length(P.xy - a - e*q);
    col += uTrailC[k]*exp(-d*d/70.)*(.25 + .75*q);
  }
  if (orb < 0 && (mat == 1 || mat == 2 || mat == 4 || mat == 3)) {
    vec2 id, g; float e = tileSd(P.xy, id, g);
    if (mat == 1) for (int k = 0; k < 6; k++) if (uHi[k].z > .002 && max(abs(P.x - uHi[k].x), abs(P.y - uHi[k].y)) < 27.) col += uHiC[k]*uHi[k].z*(.42 + uHi[k].w*smoothstep(-4.5, -2.5, e)*1.6);
    float edge = mat == 1 ? smoothstep(-3.4, -.4, e) : mat == 2 ? .15 : mat == 3 ? .9 : .24;
    for (int k = 0; k < 4; k++) if (uWave[k].w > .001) {       // only edges and grooves catch it
      vec2 to = uWave[k].xy - P.xy; float d = length(to), r = (d - uWave[k].z)/(15. + uWave[k].z*.06), face = mat == 1 ? max(dot(g, to/max(d, .01)), 0.)*.8 + .35 : 1.;   // the side turned to the source shines more
      col += mix(uWaveC[k], vec3(1., .97, .95), .35)*exp(-r*r*(d < uWave[k].z ? .35 : 1.))*uWave[k].w*(edge*face*.95 + .035);
    }
    if (uTouch.w > .001) { vec2 to = uTouch.xy - P.xy; float d = length(to), face = mat == 1 ? max(dot(g, to/max(d, .01)), 0.)*.8 + .35 : 1.; col += uTouchC*exp(-d*d/(uTouch.z*uTouch.z))*uTouch.w*(edge*face*.8 + .05); }
  }
  // previews: walls of coloured glass, hidden by whatever stands in front of them
  for (int k = 0; k < 3; k++) {
    if (uGhC[k].a < .01) continue;
    vec3 a = (vec3(uGh[k].xy, -GD) - ro)*inv, b = (vec3(uGh[k].zw, 26.) - ro)*inv, lo = min(a, b), hi = max(a, b);
    float t = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
    if (t >= f || t < 0. || t > T) continue;
    vec3 Q = ro + rd*t; vec2 e = min(Q.xy - uGh[k].xy, uGh[k].zw - Q.xy); bool top = lo.z > lo.x && lo.z > lo.y;
    float rim = smoothstep(2., .3, top ? min(e.x, e.y) : min(26. - Q.z, max(e.x, e.y)));
    col = mix(col, uGhC[k].rgb*(top ? .95 : .55) + uGhC[k].rgb*rim*.7 + rim*.12, uGhC[k].a*(.72 + .28*rim));
  }
  // the air around the orbs
  for (int k = 0; k < 2; k++) {
    vec3 D = uL[k] - ro; float t = clamp(dot(D, rd), 0., T + 12.), b = length(D - rd*t);
    col += uCol[k]*uI[k]*(exp(-b/15.)*.34 + exp(-b/62.)*.07)*mix(.55, 1., uDark)*(orb == k ? .2 : 1.);
  }
  col = 1. - exp(-mix(cSky, col, uOn)*1.25);
  col = pow(col, vec3(1./2.2));
  col += (hash(gl_FragCoord.xy + uJit*17.) - .5)/200.;
  if (uCut > 1.5) { o = vec4(mat == 7 ? float(wi + 1)/255. : 0., 0, 0, 1); return; }      // which wall is seen here (check)
  if (uCut > .5 && orb < 0 && (mat == 0 || mat == 6)) { o = vec4(1, 0, 1, 1); return; }
  o = vec4(col, 1.);
}`;

  let cv = null, gl = null, prog = null, U = {}, board = null, tint = null, on = false, wanted = true, name = 'lobby';
  let walls = new Map();                                // key -> {rect, z, from, to, t0, dur}
  const orb = [0, 1].map(() => ({ x: 0, y: 0, z: 17, i: 0, fx: 0, fy: 0, tx: 0, ty: 0, t0: -1e9, dur: 1, ti: 1, hop: 0, set: false }));
  let cam = null, camFrom = null, camTo = null, camT = -1e9, camDur = 1, camWay = t => ease(t);
  let colors = null, game = null, live = null, demo = [], demoAt = 0, demoFrom = 0, demoNext = 0, foe = .5, lobbySince = 0;
  let ghosts = [], hand = null; const eye = { m: null, x: 0, y: 0, f: 1, h: 1 };      // hand: its light, and how far it has turned the table (UI.hand); eye: the camera of the last picture
  let heft = 0, T = 1000, rate = 1, slowTill = 0, pace = 1, hush = 0, hushTo = 0, hushMs = 900, lamp = [0, 0, 0], woke = -1e9, att = null;      // the table's clock; the lamp, when it was lit; how the table stood in the last picture, with sway and hand
  let waves = [];                                       // {x, y, t0, dur, size, amp, c}
  const ring = w => { waves.push(w); if (waves.length > 4) waves.shift(); };
  let raf = 0, sample = 0, waiting = 0, waits = 0, tiles = null, tilesTex = null, nearTex = null, shade = 0, was = '', nearWas = '', last = 0, scale = 1, slow = 0, seenFrames = 0, onLost = null;

  const now = () => performance.now(), FALL = 560, DROP = 120;   // a wall is lowered for this long (ms) from this height
  let trails = [], badAt = -1e9;
  const lit = new Map(), rims = new Map();               // tiles and wall outlines, easing in and out
  const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2, out = t => 1 - Math.pow(1 - t, 3), dive = t => ease(Math.pow(t, .74));      // dive: down to the table, quick off the mark
  // a css colour as linear light; the stone and the room are --sc-tile … of quoridor.css
  const rgb = css => UI.rgb(css).map(v => Math.pow(v, 2.2)), TABLE = { cTile: 'tile', cGroove: 'groove', cWall: 'wall', cFloor: 'floor', cSky: 'sky' }; let stone = [0, 0, 0];

  // handed to the driver, which works on it beside the page; asking how it went would wait for it
  let shaders = [];
  function compile() {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram(); shaders = [sh(gl.VERTEX_SHADER, VS), sh(gl.FRAGMENT_SHADER, FS)]; for (const s of shaders) gl.attachShader(prog, s); gl.linkProgram(prog);
  }
  function program() {
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(shaders.map(s => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(prog) || 'link');
    gl.useProgram(prog); tiles = null; was = nearWas = '';
    tilesTex = gl.createTexture(); nearTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, nearTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, CELLS, CELLS, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tilesTex); for (const u of [1, 0]) { gl.activeTexture(gl.TEXTURE0 + u); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); }
    gl.uniform1i(gl.getUniformLocation(prog, 'uTiles'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'uNear'), 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    U = new Proxy({}, { get: (t, k) => k in t ? t[k] : (t[k] = gl.getUniformLocation(prog, k)) });   // looked up once by name
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
  }

  function mount(o) {
    board = o.board; tint = o.tint; onLost = o.lost || null;
    hand = UI.hand({ board, wake, at: () => ({ on, name, tilt: cam?.tilt, eye: on && eye.m ? eye : null, px: on ? cv.width/innerWidth : 1, mine: !!live?.mine }), tap(p, x) { ring({ x: p[0], y: p[1], t0: T, dur: 1300, size: 330, amp: .85, c: 0 }); window.QScene.ontap?.(x); } });
    try { wanted = localStorage.getItem('qqq-q-scene') !== '0'; } catch { }
    if (wanted) start();
    addEventListener('resize', () => { if (on) { place(true); wake(); } });
    addEventListener('scroll', () => { if (on && name !== 'lobby') { place(true); wake(); } }, { passive: true });
    new ResizeObserver(() => { if (on) { place(name === 'play' && now() - camT > camDur); wake(); } }).observe(board);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => repaint());
    document.addEventListener('visibilitychange', () => { if (!document.hidden && on) { was = ''; wake(); } });
    return on;
  }
  // Waking the graphics card holds the whole page up for a second or so: the settings are shown first, then it begins (UI.shown). Until then it counts as waiting
  function start() {
    const my = ++waits; waiting = my; document.body.classList.add('scene-wait'); const gone = () => { waiting = 0; document.body.classList.remove('scene-wait'); };
    if (!UI.shown(() => { if (waiting === my && !begin()) { gone(); onLost?.(); } })) return true;
    if (begin()) return true; gone(); return false;
  }
  function begin() {
    try {
      cv = document.createElement('canvas'); cv.id = 'scene'; cv.setAttribute('aria-hidden', 'true');
      gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !/[?&]scene=1/.test(location.search) });
      if (!gl) throw Error('no webgl2');
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); onLost?.(); });
      compile();
    } catch (e) { return fail(e); }
    // the first time on a device the shaders take the driver seconds: the page goes on with the flat board and changes over when they are ready
    const ext = gl.getExtension('KHR_parallel_shader_compile'), ready = () => !ext || gl.isContextLost() || passed() && gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR);
    // asking how a shader is getting on waits for everything handed over before it; the state of a fence does not, so that comes first
    let fence = ext && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    const passed = () => { if (!fence || gl.isContextLost()) return true; if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return false; gl.deleteSync(fence); fence = null; return true; };
    const my = waiting;
    const again = () => { if (waiting !== my) return; if (!ready()) return setTimeout(again, fence ? 16 : 60); waiting = 0; document.body.classList.remove('scene-wait'); if (open() && live) sync(live); onLost?.(); }; setTimeout(again, 16);
    return true;
  }
  function fail(e) { cv = gl = null; on = false; window.QSceneError = String(e && e.message || e); return false; }
  function open() {
    try { program(); } catch (e) { return fail(e); }
    document.body.prepend(cv); on = true; document.body.classList.add('scene');
    repaint(); cam = null; place(true); lobbySince = woke = now(); if (still.matches || document.querySelector('.board-wrap > .held')) woke = -1e9; hand.rest(true); wake();
    return true;
  }
  function stop() {
    tell(false);
    on = false; waiting = 0; document.body.classList.remove('scene-wait'); cancelAnimationFrame(raf); raf = 0; cv?.remove(); cv = gl = null; eye.m = null; document.body.classList.remove('scene', 'scene-fly', 'scene-held');
  }
  function enable(v) {
    wanted = v; try { localStorage.setItem('qqq-q-scene', v ? '1' : '0'); } catch { }
    if (v && !on && !waiting) { if (start() && on && game) { const g = game; game = null; sync(g); } } else if (!v && (on || waiting)) stop();
    return on;
  }
  // the theme or the players' colours changed
  function repaint() {
    if (!on) return;
    const t = tint(), night = rgb(t.bg).reduce((x, y) => x + y) < 1;
    colors = { p: [rgb(t.p1), rgb(t.p2)], dark: night ? 1 : 0 }; stone = rgb('var(--sc-wall)'); lamp = night ? [.42, .42, .43] : [.70, .70, .69];
    for (const k in TABLE) gl.uniform3fv(U[k], rgb(`var(--sc-${TABLE[k]})`)); gl.uniform1f(U.uDark, colors.dark);
    shade++; wake();
  }

  // ---------- where the camera stands ----------
  function shot(which) {
    const W = innerWidth, H = innerHeight, r = board.getBoundingClientRect(), wide = W >= 900;   // offsetWidth below: the size without a running css animation
    if (which === 'play') { const S = board.offsetWidth/524; return { S, H: 1400, tilt: 0, roll: flip() ? Math.PI : 0, x: r.left + r.width/2, y: r.top + r.height/2 }; }
    if (which === 'end') { const S = board.offsetWidth/524; return { S: S*(wide ? .88 : .83), H: 1050, tilt: .74, roll: (flip() ? Math.PI : 0) + .16, x: r.left + r.width*(wide ? .47 : .48), y: r.top + r.height*.47 }; }
    // the lobby: the free space beside (desktop) or above (phone) the settings
    const side = document.getElementById('lobbyFree')?.getBoundingClientRect(), fx = side && side.width ? side : { left: 0, top: 0, width: wide ? W - 440 : W, height: wide ? H : H*.42 };
    const S = wide ? Math.min(fx.width/600, H/640) : Math.min(fx.width/540, fx.height/330);
    return { S, H: 1150, tilt: .93, roll: Math.PI - .5, x: fx.left + fx.width/2, y: fx.top + fx.height*(wide ? .53 : .56) };
  }
  const flip = () => !!(live && live.flip);
  function place(jump) {
    const to = shot(name);
    if (jump || !cam) { cam = { ...to }; camTo = to; camT = -1e9; return; }
    camFrom = { ...cam };
    while (to.roll - camFrom.roll > Math.PI) camFrom.roll += 2*Math.PI;
    while (camFrom.roll - to.roll > Math.PI) camFrom.roll -= 2*Math.PI;
    camTo = to; camT = now();
  }
  function view(v) {
    if (v === name) return;
    const from = name; name = v;
    if (!on) return;
    camDur = still.matches ? 1 : v === 'play' && from === 'lobby' ? 1280 : 1000; camWay = v === 'play' && from === 'lobby' ? dive : ease;
    document.body.classList.toggle('scene-fly', true); document.body.classList.remove('scene-held');
    if (cam && att) Object.assign(cam, att); hand.rest();      // on from the way the table stands now, turned by hand or swaying
    if (v === 'lobby') { lobbySince = now(); demoNext = now() + 900; } else if (live) apply(live, from === 'lobby');
    place(false); wake();
  }

  // ---------- what stands on the board ----------
  function apply(g, calm) {
    game = g;
    const t = T, keep = new Set(), fast = !!g.fast && !still.matches, rise = calm ? 700 : fast ? 170 : 420, fresh = [];
    if (fast) { trails = []; for (const q of orb) if (t < q.t0 + q.dur) q.chase = q.landed = true; for (const w of walls.values()) if (w.fall) { w.fall = false; w.from = Math.min(w.z, 26); w.t0 = t; w.dur = rise; } }      // stepped through quickly: whatever is on its way goes straight to its place
    for (const [grid, o] of [[g.h, 'H'], [g.v, 'V']]) for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (grid[r][c]) {
      const k = r + ',' + c + o; keep.add(k);
      let w = walls.get(k);
      if (!w) { const x = -248 + c*STEP, y = -248 + r*STEP, L = 104; walls.set(k, w = { rect: o === 'H' ? [x, y + 48, x + L, y + 56] : [x + 48, y, x + 56, y + L], z: -8, b: -8, from: -8, to: -8, t0: 0, dur: rise }); }
      if (w.to !== 26) {
        fresh.push(w); w.from = w.z; w.to = 26; w.t0 = t; w.dur = still.matches ? 1 : rise; w.fall = false;
      }
    }
    // one new wall is a move: it falls in from above and lands hard.  Many at once (another position) rise out of the floor
    if (fresh.length === 1 && !calm && !fast && !still.matches) {
      const w = fresh[0], seen = ghosts.some(q => q.kind !== 'bad' && q.kind !== 'no' && String(slot(q)) === String(w.rect));     // it was standing there as a preview: it only settles and turns to stone
      w.fall = true; w.landed = false; w.color = g.last ? g.last.color : g.colors[g.by ?? 0]; w.drop = seen ? 30 : DROP; w.shown = seen;
    }
    for (const [k, w] of walls) if (!keep.has(k) && w.to === 26) { w.fall = false; w.glint = null; w.from = Math.min(w.z, 26); w.to = -8; w.t0 = t + (calm ? Math.random()*250 : 0); w.dur = still.matches ? 1 : rise*.8; }
    g.pawns.forEach((p, i) => {
      const q = orb[i], x = -248 + p.c*STEP + 24, y = -248 + p.r*STEP + 24;
      if (!q.set) { q.x = q.tx = x; q.y = q.ty = y; q.set = true; }
      if (q.tx !== x || q.ty !== y) { q.fx = q.x; q.fy = q.y; q.tx = x; q.ty = y; q.t0 = t; q.dur = still.matches ? 1 : calm ? 900 : 460; q.hop = calm ? 26 : 20; q.landed = calm || fast; q.chase = fast;
        if (!calm && !fast && !still.matches) { trails = trails.filter(z => z.q !== q); trails.push({ x0: q.fx, y0: q.fy, q, t0: t, dur: 950, c: g.colors[i] }); } }
      // the side ahead burns brighter; at the end the winner floods the maze and the other light goes out
      const mine = i === 0 ? g.lead ?? .5 : 1 - (g.lead ?? .5);
      q.ti = g.winner === i ? 2.3 : g.winner === 1 - i ? .06 : .55 + .95*mine;
    });
    wake();
  }
  const cell = v => -248 + v*STEP + 24, slot = w => { const x = -248 + w.c*STEP, y = -248 + w.r*STEP; return w.o === 'H' ? [x, y + 48, x + 104, y + 56] : [x + 48, y, x + 56, y + 104]; };
  const RED = [.80, .10, .16], GREEN = [.06, .62, .20];
  // see-through walls: [{r, c, o, kind: 'stone' | 'bad' (it shakes) | 'no' | 'good' | 0 | 1 (a player's colour), a: opacity}]
  function show(list) { const sig = JSON.stringify(list); if (sig === ghosts.sig) return; if (list.some(q => q.kind === 'bad') && !ghosts.some(q => q.kind === 'bad')) badAt = now(); ghosts = list.slice(0, 3); ghosts.sig = sig; if (on && name === 'play') wake(); }
  function sync(g) { live = g; if (on && name !== 'lobby') { const f = camTo && Math.abs(Math.cos(camTo.roll) - (g.flip ? -1 : 1)) > 1; apply(g); if (f) { camWay = ease; camDur = still.matches ? 1 : 450; place(false); tell(name === 'play'); } } }

  // ---------- drawing ----------
  // one loop only: a wake-up during a frame (inside step) is picked up by that frame's own end
  function wake() { if (!raf && !drawing && on && !document.hidden) { last = now(); raf = requestAnimationFrame(frame); } }
  // lit tiles and the outline of the last wall fade over into the next ones instead of jumping
  function settle(dt) {
    const G = name === 'play' && live ? live : {}, want = new Map((G.tiles || []).map(q => [q.r + ',' + q.c, q])), P = colors.p, k = still.matches ? 1 : 1 - Math.exp(-dt/150); let busy = false;
    for (const [key, q] of want) { const l = lit.get(key) || { r: q.r, c: q.c, a: 0 }; l.to = q.a; l.rim = q.rim || 0; l.col = q.color === 'good' ? GREEN : P[q.color]; lit.set(key, l); }
    for (const [key, l] of lit) { if (!want.has(key)) l.to = 0; const d = l.to - l.a; if (Math.abs(d) > .003) { l.a += d*k; busy = true; } else l.a = l.to; if (!l.a && !l.to) lit.delete(key); }
    const L = G.last, id = L && String(slot(L)), wall = L && walls.get(L.r + ',' + L.c + L.o);
    if (id && !rims.has(id)) rims.set(id, { rect: slot(L), a: 0 }); if (id) rims.get(id).col = P[L.color];
    for (const [key, m] of rims) { const w = key === id ? wall : null, to = key !== id || w && w.fall && !w.landed ? 0 : 1 + (w?.glint ? 1.3*Math.pow(Math.max(0, 1 - (T - w.glint)/900), 2) : 0), d = to - m.a; if (Math.abs(d) > .004) { m.a += d*(still.matches ? 1 : 1 - Math.exp(-dt/(d > 0 ? 60 : 260))); busy = true; } else m.a = to; if (key !== id && m.a < .01) rims.delete(key); }
    return busy;
  }
  // the page's own layer (letters, dots, taps) turns with the table: its angle on every frame of a turn, then null
  let turning = false;
  function tell(on) { if (!on && !turning) return; turning = on; window.QScene.onturn?.(on ? cam.roll : null); }
  function step(t0, dt) {
    let busy = hand.step(t0, dt, scale === 1 && t0 - camT > camDur*.6); const want = t0 < slowTill ? rate : 1; pace += (want - pace)*(1 - Math.exp(-dt/(want < pace ? 40 : 260))); if (Math.abs(1 - pace) < .004) pace = 1; else busy = true; const t = T += dt*pace;
    if (Math.abs(hushTo - hush) > .004) { hush += (hushTo - hush)*(1 - Math.exp(-dt/(hushTo > hush ? hushMs : 160))); busy = true; } else hush = hushTo;
    if (t0 - woke < WAKE) busy = true;
    const k = Math.min(1, (t0 - camT)/camDur);
    if (k < 1 && camFrom) { const e = camWay(Math.max(0, k)); for (const f in camTo) cam[f] = camFrom[f] + (camTo[f] - camFrom[f])*e; busy = true; tell(name === 'play'); }
    else if (camTo) { Object.assign(cam, camTo); tell(false); if (name !== 'lobby') document.body.classList.toggle('scene-fly', name === 'end'); }
    if (k > .72 && name === 'play') document.body.classList.remove('scene-fly');
    for (const [key, w] of walls) {
      const own = name === 'play' ? game?.own?.[key] : undefined, tone = own === undefined ? 0 : 1; if (own !== undefined) w.own = own;
      if (Math.abs(tone - (w.tone || 0)) > .01) { w.tone = still.matches ? tone : (w.tone || 0) + (tone - (w.tone || 0))*(1 - Math.exp(-dt/160)); busy = true; } else w.tone = tone;
      if (w.fall) {
        // glass at first, stone by the time it stands: lowered by a sure hand, quick to come and slow to touch down
        const u = Math.min(1, (t - w.t0)/FALL), e = 1 - Math.pow(1 - u, 3.2), lift = w.drop*(1 - e);
        w.b = lift - 8; w.z = lift + 26; w.glass = 1 - Math.min(1, Math.max(0, (u - .28)/.62)); w.seen = w.shown ? 1 : Math.min(1, u/.22);
        if (u > .7 && !w.landed) {
          w.landed = true; w.glint = t; ring({ x: (w.rect[0] + w.rect[2])/2, y: (w.rect[1] + w.rect[3])/2, t0: t, dur: 1250*(1 + .35*heft), size: 300*(1 + .8*heft), amp: 1 + .3*heft, c: w.color }); window.QScene.onland?.('wall');
        }
        busy = true; if (u >= 1) w.fall = false;
        continue;
      }
      const q = Math.max(0, Math.min(1, (t - w.t0)/w.dur)); w.b = -8; w.z = w.from + (w.to - w.from)*(w.to > w.from ? out(q)*(1 + .16*Math.sin(Math.PI*q)) : q*q);
      if (q < 1) busy = true; else if (w.to < 0) { walls.delete(key); proved.delete(key); }
    }
    for (const o of orb) {
      const q = Math.min(1, (t - o.t0)/o.dur), e = ease(q);
      if (o.chase) { const f = 1 - Math.exp(-dt/70); o.x += (o.tx - o.x)*f; o.y += (o.ty - o.y)*f; busy = true; if (Math.hypot(o.tx - o.x, o.ty - o.y) < .2) { o.chase = false; o.t0 = -1; } }
      else { o.x = o.fx + (o.tx - o.fx)*e; o.y = o.fy + (o.ty - o.fy)*e; } if (o.t0 < 0) { o.x = o.tx; o.y = o.ty; }
      o.z = 17 + o.hop*Math.sin(Math.PI*q)*(q < 1 && !o.chase ? 1 : 0); if (q < 1) busy = true;
      else if (!o.landed && o.t0 > 0) { o.landed = true; o.flash = t; ring({ x: o.tx, y: o.ty, t0: t, dur: 900, size: 135, amp: .7, c: game.colors[orb.indexOf(o)] }); window.QScene.onland?.('pawn'); }
      if (o.x !== o.sx || o.y !== o.sy || o.z !== o.sz) { o.sx = o.x; o.sy = o.y; o.sz = o.z; window.QScene.onpawn?.(orb.indexOf(o), HALF + o.x, HALF + o.y, o.z); }
      o.glow = 1 + .45*Math.pow(Math.max(0, 1 - (t - (o.flash ?? -1e9))/700), 2); if (o.glow > 1.001) busy = true;
      const d = o.ti - o.i; if (Math.abs(d) > .004) { o.i += still.matches ? d : d*(1 - Math.exp(-dt/260)); busy = true; } else o.i = o.ti;
    }
    waves = still.matches ? [] : waves.filter(w => t < w.t0 + w.dur); trails = trails.filter(z => t - z.t0 < z.dur);
    for (const w of walls.values()) if (w.glint) { if (t - w.glint > 1100) w.glint = null; else busy = true; }
    if (waves.length || trails.length || t0 - badAt < 460) busy = true;
    if (settle(dt)) busy = true;
    if (name === 'lobby' && demo.length) {
      const idle = still.matches || t0 - lobbySince > 240000;   // after four minutes the lobby rests
      if (!game || !demo.includes(game) || (!idle && t0 > demoNext)) {
        if (demo.includes(game)) demoAt = demoAt + 1 < demo.length ? demoAt + 1 : demoFrom;
        apply(demo[demoAt], demoAt === demoFrom); demoNext = t0 + (demoAt === demo.length - 1 ? 4200 : demoAt === demoFrom ? 2400 : 1150);
        orb[1].ti *= .6 + .9*foe;
        busy = true;
      }
      if (!idle) busy = true;
    }
    return busy;
  }
  function fit() {
    // at most about 1.5 M pixels while the lobby keeps moving, 3 M over a game (still most of the time)
    const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2), cap = name === 'lobby' ? 1.3e6 : 3e6;
    const s = Math.min(d, Math.sqrt(cap/(W*H)))*scale, w = Math.round(W*s), h = Math.round(H*s);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
    return w/W;
  }
  const JIT = [[0, 0], [.27, -.38], [-.36, .18], [.12, .41], [-.17, -.29], [.43, .09], [-.44, -.07], [.05, -.13]];
  let skip = false, drawing = false;
  function frame(t) {
    raf = 0; if (!on || document.hidden) return;
    // 30 pictures a second are enough for the slow lobby
    const lazy = name !== 'play' && t - camT > camDur && t - woke > WAKE && !hand.held && !hand.v && !hand.a; skip = lazy && !skip;
    if (skip) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.max(0, Math.min(100, t - last)); last = t; drawing = true;
    const busy = step(t, dt); drawing = false;
    if (busy) {
      // a device that cannot keep up gets fewer pixels, and in the end the plain board
      if (++seenFrames > 6 && dt > (lazy ? 62 : 42)) { if (++slow > 7) { slow = 0; if (scale > .5) scale *= .78; else if (dt > 90) { stop(); onLost?.(); return; } } } else if (slow) slow -= .25;
    }
    draw(fit(), busy); if (!busy && sample >= SAMPLES) check();
    if (busy || sample < SAMPLES) raf = requestAnimationFrame(frame);
  }
  // Once a wall stands, one pixel in its middle is asked which wall it shows. Where a graphics chip leaves one out, the page draws the walls itself, over the scene (blind)
  let blind = false; const proved = new Set();
  function check() {
    if (blind || name !== 'play' || !cam || cam !== camTo && Math.abs(cam.tilt) > .01 || hand.held || hand.v || hand.a > .01 || hand.yaw || hand.lean) return; let i = -1; const ask = [];
    for (const [k, w] of walls) { i++; if (w.to !== 26 || w.fall || proved.has(k)) continue; const s = cv.width/innerWidth, x = (w.rect[0] + w.rect[2])/2, y = (w.rect[1] + w.rect[3])/2, c = Math.cos(cam.roll), q = Math.sin(cam.roll), m = cam.S*cam.H/(cam.H - 26); ask.push([k, i, Math.floor((cam.x + (x*c + y*q)*m)*s), cv.height - 1 - Math.floor((cam.y + (y*c - x*q)*m)*s)]); }
    if (!ask.length) return; const px = new Uint8Array(4), each = f => { for (const a of ask) { gl.scissor(a[2], a[3], 1, 1); f(a); } }, one = () => gl.drawArrays(gl.TRIANGLES, 0, 3); let lost = 0;
    gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.uniform1f(U.uCut, 2); each(one); each(a => { if (a[2] < 0 || a[3] < 0 || a[2] >= cv.width || a[3] >= cv.height) return; gl.readPixels(a[2], a[3], 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (px[0] === a[1] + 1) proved.add(a[0]); else lost++; }); gl.uniform1f(U.uCut, 0); each(one); gl.disable(gl.SCISSOR_TEST);
    if (lost) { blind = true; window.QScene.onblind?.(); }
  }
  const buf = new Float32Array(MAXW*4), wx = new Float32Array(MAXW*4), wy = new Float32Array(MAXW*4);
  // the walls a square of the screen can show: each wall's corners as this camera sees them
  function sort(s, n, lr, lt) {
    const w = (cv.width >> TILE) + 1, h = (cv.height >> TILE) + 1, fresh = !tiles || tiles.w !== w || tiles.h !== h; if (fresh) tiles = Object.assign(new Uint32Array(w*h), { w, h }); else tiles.fill(0);
    const c = Math.cos(lt), z = Math.sin(lt), p = Math.cos(lr), q = Math.sin(lr), F = cam.S*cam.H*s, X0 = cam.x*s, Y0 = cam.y*s;
    for (let i = 0; i < n; i++) {
      let a = 1e9, b = 1e9, e = -1e9, f = -1e9;
      for (let k = 0; k < 8; k++) {
        const X = buf[i*4 + (k & 1 ? 2 : 0)], Y = buf[i*4 + (k & 2 ? 3 : 1)], Z = k & 4 ? wx[i*4] : Math.max(-7, wx[i*4 + 1]), u = X*p + Y*q, y1 = -X*q + Y*p, v = y1*c - Z*z, d = y1*z + Z*c, m = F/Math.max(1, cam.H - d);
        a = Math.min(a, X0 + u*m); e = Math.max(e, X0 + u*m); b = Math.min(b, Y0 + v*m); f = Math.max(f, Y0 + v*m);
      }
      a = Math.max(0, Math.floor(a) - 2); b = Math.max(0, Math.floor(b) - 2); e = Math.min(cv.width, Math.ceil(e) + 2); f = Math.min(cv.height, Math.ceil(f) + 2); if (e <= a || f <= b) continue;
      for (let v = (cv.height - f) >> TILE, y2 = (cv.height - b) >> TILE; v <= y2; v++) for (let u = a >> TILE, x2 = e >> TILE; u <= x2; u++) tiles[v*w + u] |= 1 << i;
    }
    gl.activeTexture(gl.TEXTURE0); if (fresh) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, w, h, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, tiles); else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED_INTEGER, gl.UNSIGNED_INT, tiles);
  }
  // the walls that matter to the light of a square of the table: a shadow of the lamp or the dark at a foot (nothing left of it 50 away), and those between it and an orb
  const mask = new Uint32Array(CELLS*CELLS*4);
  function sortLight(n, key) {
    const kx = -key[0]/key[2], ky = -key[1]/key[2], half = SPAN/2 + 3, L = orb.map(o => [o.x, o.y]); mask.fill(0);
    for (let i = 0; i < n; i++) {
      const top = wx[i*4], up = Math.max(wx[i*4 + 1], 0), x0 = buf[i*4], y0 = buf[i*4 + 1], x1 = buf[i*4 + 2], y1 = buf[i*4 + 3], r = up < 4 ? 50 : 18 + up*.07, bit = 1 << i;
      const ax = Math.min(x0 + kx*up, x0 + kx*top) - r, bx = Math.max(x1 + kx*up, x1 + kx*top) + r, ay = Math.min(y0 + ky*up, y0 + ky*top) - r, by = Math.max(y1 + ky*up, y1 + ky*top) + r, mx = (x0 + x1)/2, my = (y0 + y1)/2, wx2 = (x1 - x0)/2 + 5, wy2 = (y1 - y0)/2 + 5;
      for (let v = 0; v < CELLS; v++) for (let u = 0; u < CELLS; u++) {
        const X = (u - CELLS/2 + .5)*SPAN, Y = (v - CELLS/2 + .5)*SPAN, at = (v*CELLS + u)*4; if (X + half > ax && X - half < bx && Y + half > ay && Y - half < by) mask[at] |= bit;
        for (let k = 0; k < 2; k++) {
          const lx = L[k][0], ly = L[k][1]; if (Math.max(X + half, lx + 10) < mx - wx2 || Math.min(X - half, lx - 10) > mx + wx2 || Math.max(Y + half, ly + 10) < my - wy2 || Math.min(Y - half, ly - 10) > my + wy2) continue;
          const dx = lx - X, dy = ly - Y, d = Math.hypot(dx, dy); if (d > 1) { const nx = Math.abs(dy/d), ny = Math.abs(dx/d), off = Math.abs((mx - X)*-dy/d + (my - Y)*dx/d); if (off > Math.max(half, 10)*(nx + ny) + wx2*nx + wy2*ny) continue; }
          mask[at + 1 + k] |= bit;
        }
      }
    }
    gl.activeTexture(gl.TEXTURE1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CELLS, CELLS, gl.RGBA_INTEGER, gl.UNSIGNED_INT, mask); gl.activeTexture(gl.TEXTURE0);
  }
  // the numbers the picture is made of: the same ones again need no new picture
  let seen = []; const V = (f, at, v) => { if (typeof v === 'number') seen.push(v); else for (const x of v) seen.push(x); gl[f](at, v); };
  const WAKE = 1900;
  // the board alone, out of its room and seen from the side, as in stage-scene.js
  function cut(use) {
    if (!on || !live || !cam) return false; const old = cam; cam = { ...cam, tilt: .62, S: cam.S*.88 }; was = ''; gl.uniform1f(U.uCut, 1);
    try { draw(fit(), true); use(cv); } finally { cam = old; was = ''; gl.uniform1f(U.uCut, 0); wake(); } return true;
  }
  function draw(s, busy) {
    const sway = name === 'lobby' && !still.matches ? Math.sin((last - lobbySince)/9000)*.22*Math.min(1, Math.max(0, (last - camT - camDur*.4)/3000 || 1)) : name === 'end' ? hand.drift : 0, roll = cam.roll + sway + hand.yaw, lit3 = UI.dawn((last - woke)/WAKE, !!colors.dark);
    const face = Math.max(0, 1 - Math.abs(cam.tilt - .93)*3), lr = roll + hand.sx*.13*face + hand.px*.3, lt = cam.tilt + hand.lean - hand.sy*.07*face + hand.py;   // full in the lobby, gone by the time the camera is overhead
    let n = 0; for (const w of walls.values()) {
      if (n === MAXW) break;
      buf.set(w.rect, n*4); wx.set([w.z, w.b, w.fall ? w.glass : 0, w.fall ? w.seen : 1], n*4); wy.set([w.glint ? ease(Math.min(1, (T - w.glint)/1100)) : -1, w.color || 0, w.tone || 0, w.own || 0], n*4); n++;
    }
    seen = [cv.width, cv.height, shade]; gl.uniform2f(U.uRes, cv.width, cv.height);
    V('uniform2fv', U.uC, [cam.x*s, cam.y*s]); V('uniform1f', U.uF, cam.S*cam.H*s); V('uniform1f', U.uH, cam.H);
    { const p = Math.cos(lr), q = Math.sin(lr), c = Math.cos(lt), z = Math.sin(lt); Object.assign(eye, { m: [p, q, 0, -q*c, p*c, -z, -q*z, p*z, c], x: cam.x*s, y: cam.y*s, f: cam.S*cam.H*s, h: cam.H }); att = { roll: lr, tilt: lt }; }
    V('uniform1f', U.uHush, hush); V('uniform1f', U.uOn, lit3[0]); V('uniform3fv', U.cLamp, lamp.map(v => v*(1 - .5*hush)*lit3[2]));
    { const g = hand.glow(last), c = name === 'play' && live?.mine && !hand.shakes(last) ? colors.p[live.colors[live.turn]] : null; if (g[3] < .004) g.fill(0); V('uniform4fv', U.uTouch, g); V('uniform3fv', U.uTouchC, c ? c.map((v, i) => v*.6 + [.92, .96, 1][i]*.4) : [.70, .76, .88]); }
    V('uniform2fv', U.uTilt, [Math.cos(lt), Math.sin(lt)]); V('uniform2fv', U.uRoll, [Math.cos(lr), Math.sin(lr)]);
    buf.fill(0, n*4); wx.fill(0, n*4); wy.fill(0, n*4); V('uniform4fv', U.uW, buf); V('uniform4fv', U.uX, wx); V('uniform4fv', U.uY, wy);
    const [a, b] = game ? game.colors : [0, 1], P = colors.p, C = [P[a], P[b]];
    V('uniform3fv', U.uL, [orb[0].x, orb[0].y, orb[0].z, orb[1].x, orb[1].y, orb[1].z]);
    V('uniform3fv', U.uCol, [...C[0], ...C[1]]); gl.uniform3fv(U.uGoal, [...C[0], ...C[1]]); V('uniform1fv', U.uI, orb.map(o => o.i*(o.glow || 1)*lit3[1]));
    gl.uniform3fv(U.uPal, [...P[0], ...P[1]]);
    const tr = new Float32Array(8), tc = new Float32Array(6); trails.slice(-2).forEach((z, i) => { const k = 1 - (T - z.t0)/z.dur; tr.set([z.x0, z.y0, z.q.x, z.q.y], i*4); tc.set(P[z.c].map(v => v*.95*k*k), i*3); }); V('uniform4fv', U.uTrail, tr); V('uniform3fv', U.uTrailC, tc);
    // the lamp hangs at the upper left of the screen, whichever way the board is turned
    const kx = -.42, ky = -.52, c = Math.cos(lr), q = Math.sin(lr), l = Math.hypot(kx, ky, 1); const key = [(kx*c - ky*q)/l, (kx*q + ky*c)/l, 1/l]; V('uniform3fv', U.uKey, key);
    const wa = new Float32Array(16), wc = new Float32Array(12); waves.forEach((w, i) => { const u = (T - w.t0)/w.dur; if (u > 0 && u < 1) { wa.set([w.x, w.y, w.size*out(u), w.amp*Math.pow(1 - u, 1.6)*Math.min(1, u*9)], i*4); wc.set(P[w.c], i*3); } }); V('uniform4fv', U.uWave, wa); V('uniform3fv', U.uWaveC, wc);
    const hi = new Float32Array(24), hc = new Float32Array(18), gh = new Float32Array(12), gc = new Float32Array(12), mk = new Float32Array(8), mc = new Float32Array(6);
    [...lit.values()].sort((x, y) => y.a - x.a).slice(0, 6).forEach((l, i) => { hi.set([cell(l.c), cell(l.r), l.a, l.rim], i*4); hc.set(l.col, i*3); });
    [...rims.values()].slice(-2).forEach((m, i) => { mk.set(m.rect, i*4); mc.set(m.col.map(v => v*m.a), i*3); }); V('uniform4fv', U.uMk, mk); V('uniform3fv', U.uMkC, mc);
    if (name === 'play') ghosts.forEach((q, i) => { const r = slot(q); if (q.kind === 'bad') { const a = last - badAt, k = a < 460 ? 5*Math.exp(-a/140)*Math.sin(a/20) : 0, v = q.o === 'V' ? 0 : 1; r[v] += k; r[v + 2] += k; } gh.set(r, i*4); gc.set([...(q.kind === 'bad' || q.kind === 'no' ? RED : q.kind === 'good' ? GREEN : q.kind === 'stone' ? stone : P[q.kind]), q.a], i*4); });
    V('uniform4fv', U.uHi, hi); V('uniform3fv', U.uHiC, hc); V('uniform4fv', U.uGh, gh); V('uniform4fv', U.uGhC, gc);
    const now1 = seen.join(); if (now1 !== was) { was = now1; sample = 0; sort(s, n, lr, lt); } else if (busy || sample >= SAMPLES) return;
    const [jx, jy] = JIT[sample]; gl.uniform2f(U.uJit, jx, jy);
    if (!sample) { const k = [n, ...buf, ...wx, orb[0].x, orb[0].y, orb[1].x, orb[1].y, ...key].join(); if (k !== nearWas) { nearWas = k; sortLight(n, key); } }
    if (sample) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1/(sample + 1)); } else gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3); sample++;
  }

  window.QScene = {
    cut, mount, sync, view, enable, repaint, show, sources: () => [[VS, FS, true]],      // for warm.js; true: linked without bindAttribLocation
    refit() { if (!on) return; const to = shot(name); if (!camTo || Math.abs(to.x - camTo.x) + Math.abs(to.y - camTo.y) + Math.abs(to.S - camTo.S)*300 < .6) return; if (now() - camT <= camDur) camTo = to; else if (name === 'lobby') { camWay = ease; camDur = still.matches ? 1 : 420; place(false); } else place(true); wake(); },
    // the picture around a screen point, w x h css pixels of it, into a 2d canvas (the touch magnifier)
    peek(to, x, y, w, h) { if (!on) return; const s = cv.width/innerWidth, c = to.getContext('2d'); c.fillStyle = '#0d0f12'; c.fillRect(0, 0, to.width, to.height); c.drawImage(cv, (x - w/2)*s, (y - h/2)*s, w*s, h*s, 0, 0, to.width, to.height); },
    get blind() { return on && blind; }, onblind: null,      // blind: the graphics chip leaves walls out
    get on() { return on; }, get active() { return on || !!waiting; }, get sample() { return sample; }, again() { was = nearWas = ''; wake(); }, get wanted() { return wanted; }, get at() { return name; },
    demo(list, from = 0) { demo = list; demoFrom = demoAt = from; if (on && name === 'lobby') wake(); },
    get info() { return { cam, scale, px: cv && [cv.width, cv.height], frames: seenFrames }; },
    hush(v, ms) { hushTo = still.matches ? 0 : v; hushMs = ms || 900; if (on && hushTo !== hush) wake(); }, slow(r, ms) { if (still.matches) return; rate = r; slowTill = now() + ms; }, ontap: null, weight(v) { heft = v; }, refuse() { if (on) hand.refuse(); },
    foe(v) { foe = v; if (name === 'lobby' && game) { orb[1].ti = 1.02*(.6 + .9*v); wake(); } },
    // where a point `z` above the board shows, in board units (the SVG draws pawn rings there)
    lift: (v, z) => HALF + (v - HALF)*1400/(1400 - z),
  };
})();
