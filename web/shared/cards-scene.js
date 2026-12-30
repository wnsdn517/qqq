// A table of cards (WebGL2, no library), for holdem.html and gostop.html. During play it is seen from straight above, so a place on the table is a place on the screen, in css pixels; cards
// rise, turn and bend on their way and throw soft shadows. In the lobby the same table is seen leaning, and may be turned by hand.
//
//   CardsScene.mount({ atlas: canvas, cols, rows, world: { glsl, night, day }, lost })   glsl: `vec3 ground(vec2 p, float d)` the cloth at p (d: how far inside the table), `vec3 sky(vec2 q)`, and `vec3 over(vec2 p, vec3 c)`: what drifts above it all
//   CardsScene.set(id, { x, y, z, w, h, rot, face, back, up, glow, dim, alpha, kind }, { ms, delay, lift, spin, face })   puts or moves (m.face with up: -1: once around, and it is that card); up: 1 the face, 0 the back; kind 1: a chip (face: its colour). -> promise
//   mount({ solid: true }): the things are thick tiles, true rounded boxes with an edge, and not cards: { lean } turns one up from the table (radians), thick, layer (what lies over what), kind 0 a tile, 1 smooth plastic (a rack)
//   two: the tiles are black (faces 0..12, bare 26) and white (13..25, 27)
//   CardsScene.project(x, y, z) -> { x, y, k } the place on the screen of a place on the table seen leaning, and how large it is there; onTable(x, y, z) the way back
//   CardsScene.drop(id, move), clear(), has(id), at(id), pick(x, y, test) -> id        CardsScene.table({ x, y, w, h, r })   the table's edge
//   CardsScene.lamp(x, y, rgb, strength)   the light that goes to whoever is to play; ring(x, y, rgb)   a soft wave; view('lobby' | 'play' | 'end'); tone(rgb, x?, y?)   the colour of the world; with a place it runs out from there
(() => {
'use strict';
const less = matchMedia('(prefers-reduced-motion: reduce)'), D = Math.round(window.CARDS_FAR || 1500), SEG = 10, MAX = 420, N = 16;
const VS = `#version 300 es
precision highp float; layout(location=0) in vec3 a; layout(location=1) in vec4 P; layout(location=2) in vec4 S; layout(location=3) in vec4 F; layout(location=4) in vec4 G;
uniform vec4 uV; uniform vec3 uL; uniform vec2 uAsp; out vec2 u; flat out vec4 f; flat out vec4 g; flat out vec2 s; flat out float part; out float lit; out float side; flat out float zz; flat out vec3 hull;
mat2 r2(float t){ float c = cos(t), d = sin(t); return mat2(c, d, -d, c); }
void main(){
  part = a.z; vec2 q = a.xy; float dim = mod(G.w, 4.); float turn = S.z*3.14159265, z = P.z; vec3 p; side = 1.; lit = 1.; u = q; s = S.xy; f = F; g = vec4(G.rgb, dim); zz = P.z;
  if (part < .5) { float weak = floor(G.w/4.)/100.; g.a = 0.; f.w *= 1. - weak; float up = P.z + max(0., F.z > .5 ? F.z - 1. : F.z)*200., b = (5. + up*.42 + 14.*step(.01, max(G.r, max(G.g, G.b))))*step(-.5, F.z)*step(F.z, 1.6); vec2 e = b > 0. ? S.xy + 2.*b : vec2(0.); p = vec3(q*e, 0.); p.xy = r2(P.w)*p.xy + P.xy + (max(G.r, max(G.g, G.b)) > .01 ? vec2(0.) : vec2(.16, -.30)*up + vec2(0., -1.)); p.z = 0.; zz = up; u = q*e; lit = b; }
  else if (F.z > .5) {      // a chip is a low cylinder: its side is what lies between the top and where the bottom is seen
    float h = S.x*.19, ct = cos(uV.x), st = sin(uV.x); hull = vec3(-vec2(sin(uV.y), cos(uV.y))*(h*st/max(ct, .3) + h*.95*(1. - smoothstep(0., .35, uV.x))), P.w);
    if (part < 1.5) { vec2 e = S.xy + 2.*length(hull.xy) + 3.; u = q*e; p = vec3(P.xy + u, P.z + h); } else { u = q*1.06; p = vec3(r2(P.w)*u*S.xy + P.xy, P.z + h); }
  } else {
    vec3 c = vec3(q*S.xy, 0.); if (F.z < .5) { c.z = S.w*(q.x*q.x*4. - .4)*S.x*.22 ; float cs = cos(turn), sn = sin(turn); float nx = -S.w*q.x*1.7; c = vec3(c.x*cs + c.z*sn, c.y, -c.x*sn + c.z*cs); side = cs; vec3 nrm = normalize(vec3(nx*cs + sn, 0., cs - nx*sn)); if (nrm.z < 0.) nrm = -nrm; nrm.xy = r2(P.w)*nrm.xy; lit = dot(nrm, normalize(vec3(-.35, .5, 1.)))*1.19; }
    p = vec3(r2(P.w)*c.xy + P.xy, P.z + c.z); if (part < 1.5) p += vec3(0., -1.7, 0.);
  }
  vec2 o = p.xy - uL.xy; o = r2(uV.y)*o; float ct = cos(uV.x), st = sin(uV.x); vec3 v = vec3(o.x, o.y*ct + p.z*st, p.z*ct - o.y*st)*uL.z; float w = 1. - v.z/${D}.; gl_Position = vec4((v.xy + vec2(0., uV.w)*w)*2./vec2(uV.z, uAsp.y), 0., w);
}`;
const FS = `#version 300 es
precision highp float; precision highp int; in vec2 u; flat in vec4 f; flat in vec4 g; flat in vec2 s; flat in float part; in float lit; in float side; flat in float zz; flat in vec3 hull; uniform sampler2D uA; uniform vec4 uG; uniform float uDark, uPx, uT; out vec4 o;
float box(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
vec3 chip(float k){ return k < .5 ? vec3(.93, .95, 1.) : k < 1.5 ? vec3(1., .36, .33) : k < 2.5 ? vec3(.20, .55, 1.) : k < 3.5 ? vec3(.10, .72, .52) : k < 4.5 ? vec3(.16, .17, .24) : vec3(1., .74, .12); }
void main(){
  bool c = f.z > .5; float R = c ? s.x*.5 : min(s.x, s.y)*uG.w, gl = max(g.r, max(g.g, g.b));
  if (part < .5) { float d = box(u, s*.5, R), b = lit; float k = 1. - smoothstep(-b, b, d), a = k*k*(3. - 2.*k)*mix(.30, .46, uDark)/(1. + zz*.012); vec3 col = vec3(0.); if (gl > .01) { float h = exp(-max(d, 0.)/3.2)*(.85 + .15*sin(uT*3.)); col = g.rgb*h; a = max(a*(1. - h), h*.9); } o = vec4(col*f.w, a*f.w*step(.0, 1.)); if (gl > .01) o = vec4(g.rgb*exp(-max(d, 0.)/3.2)*f.w*.9, a*f.w); return; }
  if (c && part < 1.5) {
    float L = length(hull.xy), R1 = s.x*.5; vec2 e = hull.xy/L, n = vec2(-e.y, e.x); float d = length(u - e*clamp(dot(u, e), 0., L)) - R1, aa = max(.7/uPx, .75*fwidth(d)), al = 1. - smoothstep(-aa, aa, d); if (al <= 0.) discard;
    float x = clamp(dot(u, n)/R1, -1., 1.), y = sqrt(1. - x*x), t = clamp((dot(u, e) - y*R1)/L, 0., 1.); vec2 w = n*x + e*y; float an = atan(w.y, w.x) - hull.z, sp = sin(an*6. + .6), wide = fwidth(sp) + .02; vec3 k = chip(f.x); k *= k;
    vec3 col = mix(k, f.x < .5 ? vec3(.10, .17, .50) : vec3(.92, .94, 1.), smoothstep(-wide, wide, sp - .25)); float lit = .30 + .62*pow(max(dot(normalize(vec3(w, .35)), normalize(vec3(-.62, -.28, .6))), 0.), .8) + .10*y;
    col *= lit*mix(.35, 1., smoothstep(1., .72, t))*mix(1.45, 1., smoothstep(0., .22, t)); col *= 1. - .60*g.a; o = vec4(sqrt(col)*al*f.w, al*f.w); return;
  }
  vec2 q = u*s; float d = box(q, s*.5, R), aa = max(.7/uPx, .75*fwidth(d)), al = 1. - smoothstep(-aa, aa, d); if (al <= 0.) discard;
  vec3 col;
  if (c) {
    // the top: spots at the edge, a sunk ring, a raised middle; light from the upper left
    float r = length(q)/(s.x*.5), an = atan(q.y, q.x), sp = sin(an*6. + .6), wide = fwidth(sp) + .02; vec3 k = chip(f.x); k *= k; vec3 mark = f.x < .5 ? vec3(.10, .17, .50) : vec3(.92, .94, 1.); float ew = fwidth(r) + .015;
    col = mix(k*.78, mix(k, mark, smoothstep(-wide, wide, sp - .25)), smoothstep(.70 - ew, .70 + ew, r)); col = mix(k*1.12 + .02, col, smoothstep(.54 - ew, .54 + ew, r)); col = mix(col, mark, .55*(1. - smoothstep(.02, .02 + ew, abs(r - .60))));
    vec2 w = mat2(cos(hull.z), sin(hull.z), -sin(hull.z), cos(hull.z))*(q/(s.x*.5)); float up = dot(normalize(w + 1e-4), normalize(vec2(-.6, .8))); col *= .92 + .10*dot(w, vec2(-.6, .8)) - .22*up*(1. - smoothstep(0., .06, abs(r - .55))) + .30*up*smoothstep(.90, .97, r); col += .10*pow(max(0., 1. - length(w - vec2(-.35, .45))*1.1), 2.);
    if (f.y > .5) { vec2 t = vec2(u.x, -u.y)*1.75 + .5; if (all(lessThan(abs(t - .5), vec2(.498)))) { vec4 m = texture(uA, (vec2(mod(f.y, uG.x), floor(f.y/uG.x)) + t)/uG.xy); col = mix(col, m.rgb*m.rgb, m.a); } }      // back: a picture that lies on it
  } else {
    float face = side > 0. ? f.x : f.y; vec2 t = vec2(side > 0. ? u.x : -u.x, -u.y) + .5; vec2 cell = vec2(mod(face, uG.x), floor(face/uG.x)); t = (cell + clamp(t, .004, .996))/uG.xy; col = texture(uA, t).rgb; col *= col; float w = clamp(lit, .25, 1.25); col *= mix(.55, 1., w) + .5*pow(max(lit - .97, 0.)*4., 2.);
    col = mix(col, vec3(1.), smoothstep(1.6, .2, -d)*.16*step(0., side)); if (part < 1.5) col = side > 0. ? vec3(.60, .58, .56)*.55 : col*.45; }
  col *= 1. - .60*g.a; o = vec4(sqrt(col)*al*f.w, al*f.w);
}`;
// ----- thick tiles: each is a rounded box, found by going along the ray through every pixel of the frame around it -----
const SVS = `#version 300 es
precision highp float; layout(location=0) in vec3 a; layout(location=1) in vec4 P; layout(location=2) in vec4 S; layout(location=3) in vec4 F; layout(location=4) in vec4 G;
uniform vec4 uV; uniform vec3 uL; uniform vec2 uAsp; uniform float uPart; out vec2 u; flat out vec4 f; flat out vec4 g; flat out vec3 b; flat out mat3 A; flat out mat3 M; flat out vec3 ro; flat out float low; flat out float high; flat out vec2 s;
mat3 rz(float t){ float c = cos(t), d = sin(t); return mat3(c, d, 0., -d, c, 0., 0., 0., 1.); } mat3 rx(float t){ float c = cos(t), d = sin(t); return mat3(1., 0., 0., 0., c, d, 0., -d, c); } mat3 ry(float t){ float c = cos(t), d = sin(t); return mat3(c, 0., -d, 0., 1., 0., d, 0., c); }
void main(){
  mat3 V = rx(-uV.x)*rz(uV.y); M = rz(P.w)*rx(S.w)*ry(S.z*3.14159265); b = vec3(S.xy, F.y)*.5; f = F; s = S.xy; g = vec4(G.rgb, mod(G.w, 4.)); low = P.z;
  vec3 e = abs(M[0])*b.x + abs(M[1])*b.y + abs(M[2])*b.z, c = vec3(P.xy, P.z + e.z) - vec3(uL.xy, 0.); high = P.z + e.z;
  if (uPart < .5) {      // the shadow on the table, turned as the tile is, away from the light, wider and paler the higher the thing is
    float gl = step(.01, max(G.r, max(G.g, G.b))), up = P.z + F.y*.5, k = 5. + up*.42 + 12.*gl; low = k; f.w *= mix(1./(1. + max(up - 8., 0.)*.014), 1., gl); mat3 Q = rx(S.w)*ry(S.z*3.14159265); vec2 h = (abs(Q[0])*b.x + abs(Q[1])*b.y + abs(Q[2])*b.z).xy, q = a.xy*(2.*h + 4.*k); u = q; s = 2.*h; vec3 v = V*vec3(c.xy + (rz(P.w)*vec3(q, 0.)).xy + vec2(.16, -.30)*up*(1. - gl) + vec2(0., -1.), 0.)*uL.z; float w = 1. - v.z/${D}.; gl_Position = vec4((v.xy + vec2(0., uV.w)*w)*2./vec2(uV.z, uAsp.y), 0., w); return;
  }
  vec2 lo = vec2(1e6), hi = vec2(-1e6); for (int i = 0; i < 8; i++) { vec3 k = vec3(i & 1, (i >> 1) & 1, (i >> 2) & 1)*2. - 1., v = V*(c + M*(k*b))*uL.z; vec2 q = v.xy/(1. - v.z/${D}.); lo = min(lo, q); hi = max(hi, q); }
  u = mix(lo - 2., hi + 2., a.xy + .5); gl_Position = vec4((u + vec2(0., uV.w))*2./vec2(uV.z, uAsp.y), 0., 1.);
  A = transpose(M)*transpose(V); ro = A*vec3(0., 0., ${D}./uL.z) - transpose(M)*c;
}`;
const SFS = `#version 300 es
precision highp float; precision highp int; in vec2 u; flat in vec4 f; flat in vec4 g; flat in vec3 b; flat in mat3 A; flat in mat3 M; flat in vec3 ro; flat in float low; flat in float high; flat in vec2 s; uniform sampler2D uA; uniform vec4 uG; uniform float uDark, uPx, uT, uPart; out vec4 o;
float box(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
float R, E; float sd(vec3 p){ vec2 w = vec2(box(p.xy, b.xy, R), abs(p.z) - b.z) + E; return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - E; }
vec3 ink(vec2 t, float face){ vec2 cell = vec2(mod(face, uG.x), floor(face/uG.x)); vec3 c = texture(uA, (cell + clamp(t, .006, .994))/uG.xy).rgb; return c*c; }
void main(){
  float gl = max(g.r, max(g.g, g.b)); bool rack = f.z > .5;
  if (uPart < .5) { float d = box(u, s*.5, min(s.x, s.y)*.16), k = 1. - smoothstep(-low, low, d), a = k*k*(3. - 2.*k)*mix(.34, .50, uDark); if (gl > .01) { float h = exp(-max(d, 0.)/3.4)*(.80 + .20*sin(uT*3.)); o = vec4(g.rgb*h*f.w, max(a, h*.9)*f.w); return; } o = vec4(0., 0., 0., a*f.w); return; }
  R = rack ? min(b.x, b.y)*.5 : b.x*.30; R = min(R, f.z > 1.5 && f.z < 2.5 ? 22. : 13.); E = min(b.z*.55, rack ? 3. : b.x*.13);
  vec3 rd = A*vec3(u, -${D}.); rd = normalize(rd); vec3 m = 1./rd, n = m*ro, k = abs(m)*(b + 1.); vec3 t1 = -n - k; float t = max(max(t1.x, t1.y), t1.z), far = min(min(k.x - n.x, k.y - n.y), k.z - n.z); if (t > far) discard;
  float near = 1e3, d = 0.; for (int i = 0; i < 26; i++) { d = sd(ro + rd*t); near = min(near, d); if (d < .012 || t > far) break; t += d; } float al = 1. - smoothstep(.0, 1.15/uPx, near); if (al <= 0.) discard;
  vec3 p = ro + rd*t, h = vec3(.05, 0., 0.), N = normalize(vec3(sd(p + h.xyy) - sd(p - h.xyy), sd(p + h.yxy) - sd(p - h.yxy), sd(p + h.yyx) - sd(p - h.yyx))), W = M*N, V = -(M*rd), L = normalize(vec3(-.42, .10, 1.05)), H = normalize(L + V);
  vec3 col; float gloss = .30;
  if (rack) { col = f.z > 2.5 ? mix(vec3(.10, .30, .95), vec3(.055, .20, .80), uDark) : f.z > 1.5 ? vec3(.010, .016, .060) : vec3(.020, .036, .125); gloss = f.z > 2.5 ? .30 : f.z > 1.5 ? .0 : .05; }      // 1 the back of a row, 2 the body of a rack, 3 the ledge the tiles stand on
  else {
    float blank = f.x > 26.5 || f.x > 12.5 && f.x < 25.5 ? 27. : 26., face = p.z > 0. ? f.x : uG.z > .5 ? blank : 106.; vec2 q = vec2(p.z > 0. ? p.x : -p.x, -p.y)/(2.*b.xy) + .5; float on = smoothstep(.55, .92, abs(N.z)); vec3 body = uG.z < .5 ? vec3(.955, .905, .785) : blank > 26.5 ? vec3(.91, .92, .95) : vec3(.022, .024, .034), c = ink(q, face); col = mix(body, c, on); gloss = mix(.30, .05, on);
    vec2 a = vec2(-.011, -.010); float cut = dot(ink(q + a, face) - ink(q - a, face), vec3(.33)); col += on*clamp(cut, -1., 1.)*vec3(.16);      // the number is pressed into the tile: its rim takes the light
  }
  float dif = max(dot(W, L), 0.), z = (M*p).z + high, foot = smoothstep(-1., 9., z); col *= (.26 + .10*W.z + .44*dif + .30*max(dot(W, V), 0.))*mix(.62, 1., foot);
  col += gloss*pow(max(dot(W, H), 0.), 70.)*vec3(1., .98, .92) + .10*pow(1. - max(dot(W, V), 0.), 3.)*vec3(.55, .85, .9);
  if (gl > .01) col = mix(col, g.rgb*g.rgb, (.05 + .55*pow(1. - abs(N.z), 1.5))*(uG.z > .5 ? .35 : .8)); col *= 1. - .60*g.a; o = vec4(sqrt(max(col, 0.))*al*f.w, al*f.w);
}`;
const GVS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = a; gl_Position = vec4(a, 0., 1.); }`;
const GFS = w => `#version 300 es
precision highp float; precision highp int; in vec2 v; uniform vec4 uV, uTab, uLampAt, uRing; uniform vec3 uL, uLampC, uRingC, uTone, uTone0, uFlow; uniform vec2 uR; uniform float uTr, uT, uDark, uHush; out vec4 o;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
float box(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
vec3 toneAt(vec2 p){ return mix(uTone, uTone0, smoothstep(uFlow.z - 70., uFlow.z + 70., length(p - uFlow.xy))); }      // the new colour runs out from a place over the old one
${w}
void main(){
  // back from the screen to the table: the same camera as the cards'
  vec2 n = (v*uR*.5 - vec2(0., uV.w))/uL.z; float ct = cos(uV.x), st = sin(uV.x), K = ${D}./uL.z; vec2 oy; oy.y = n.y*K/(ct*K - n.y*st); float w = 1. + oy.y*st/K; oy.x = n.x*w; float cr = cos(uV.y), sr = sin(uV.y); vec2 p = vec2(cr*oy.x + sr*oy.y, -sr*oy.x + cr*oy.y) + uL.xy;
  float d = box(p - uTab.xy, uTab.zw*.5, uTr), px = 1.2; bool far = ct*K - n.y*st <= 0.; vec3 c, back = sky(v*uR/min(uR.x, uR.y));
  // the table is a thick thing over a floor: its side shows where it leans to us, and its shadow lies below
  vec2 low = vec2(sr, cr)*st/max(ct, .3); float side = box(p + low*22. - uTab.xy, uTab.zw*.5, uTr), sh = box(p + low*95. - uTab.xy + vec2(-14., 10.), uTab.zw*.5, uTr), floor2 = 1. - mix(.34, .60, uDark)*(1. - smoothstep(-60., 90., sh));
  if (far || d > 26.) c = far ? back : back*floor2; else {
    vec3 g = ground(p, -d); vec2 l = p - uLampAt.xy; g += g*uLampC*uLampAt.z*exp(-dot(l, l)/(2.*uLampAt.w*uLampAt.w))*2.2 + uLampC*uLampAt.z*exp(-dot(l, l)/(2.*uLampAt.w*uLampAt.w))*.035; float rr = length(p - uRing.xy), e = (rr - uRing.z)/34.; g += (g*2.4 + .02)*uRingC*uRing.w*exp(-e*e);
    float rim = smoothstep(0., 2., d); vec3 edge = mix(vec3(.62, .66, .74), vec3(.030, .034, .048), uDark)*(1.25 - .9*abs(d - 10.)/16.); c = mix(g*(1. - .55*exp(min(d, 0.)/10.)), edge, rim); c = mix(c, back*.7, smoothstep(24., 26., d)); }
  if (!far && d > 24. && side < 26.) { vec3 k = mix(vec3(.40, .43, .50), vec3(.012, .014, .022), uDark)*(.65 + .35*smoothstep(26., 0., side)); c = mix(k, c, smoothstep(24.5, 26., d)*smoothstep(24.5, 26., side)); }
  c = over(v*uR/min(uR.x, uR.y), c)*(1. - .38*uHush); c += (hash(gl_FragCoord.xy + fract(uT)) - .5)/420.; o = vec4(sqrt(max(c, 0.)), 1.);
}`;
let cv, gl, pc, pg, vao, gvao, buf, tex, o = null, on = false, W = 1, H = 1, px = 1, raf = 0, timer = 0, order = 0, dirty = false, t00 = performance.now(), lastAt = 0;
const items = new Map(), data = new Float32Array(MAX*N), tab = { x: 0, y: 0, w: 300, h: 500, r: 60 }, cam = { tilt: 0, roll: 0, zoom: 1, x: 0, y: 0, up: 0 }; let still = false, camA = null, camB = null, camT = 0, camMs = 0, name = 'play', spin = 0, spinV = 0, held = null;
const lamp = { x: 0, y: 0, s: 0, c: [1, 1, 1] }, lampTo = { x: 0, y: 0, s: 0, c: [1, 1, 1] }, rings = []; let tone = [1, 1, 1], toneTo = [1, 1, 1], tone0 = [1, 1, 1], flow = null, hush = 0, hushTo = 0;
const now = () => performance.now(), ease = t => 1 - Math.pow(1 - t, 3), soft = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2, mix = (a, b, k) => a + (b - a)*k;
const KEYS = ['x', 'y', 'z', 'w', 'h', 'rot', 'up', 'dim', 'alpha', 'gr', 'gg', 'gb', 'lean'];

function program(vs, fs) { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); p.sh = (p.sh || []).concat(h); } gl.linkProgram(p); return p; }
const linked = p => { if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(p.sh.map(h => gl.getShaderInfoLog(h)).join('') || 'link'); return new Proxy({}, { get: (t, k) => k in t ? t[k] : (t[k] = gl.getUniformLocation(p, k)) }); };
function mount(x) {
  o = x; cv = document.createElement('canvas'); cv.id = 'scene'; cv.style.visibility = 'hidden'; cv.setAttribute('aria-hidden', 'true');
  try {
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' }); if (!gl) throw Error('no webgl2');
    pc = o.solid ? program(SVS, SFS) : program(VS, FS); pg = program(GVS, GFS(o.world.glsl)); pc.u = linked(pc); pg.u = linked(pg);
    const v = []; const quad = (z, n) => { for (let i = 0; i < n; i++) { const a = i/n - .5, b = (i + 1)/n - .5; v.push(a, -.5, z, b, -.5, z, b, .5, z, a, -.5, z, b, .5, z, a, .5, z); } }; quad(0, 1); quad(1, SEG); quad(2, SEG); mount.n = v.length/3;
    vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(1 + k); gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, N*4, k*16); gl.vertexAttribDivisor(1 + k, 1); }
    gvao = gl.createVertexArray(); gl.bindVertexArray(gvao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const at = gl.getAttribLocation(pg, 'a'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o.atlas); gl.generateMipmap(gl.TEXTURE_2D); for (const [k, w] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, w);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4); o.atlas.width = o.atlas.height = 1; o.atlas = null;
  } catch (e) { window.CardsSceneError = String(e.message || e); gl = null; o.lost?.(); return false; }
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); on = false; o.lost?.(); });
  document.body.prepend(cv); on = true; document.body.classList.add('scene'); size(); addEventListener('resize', () => { size(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', wake);
  // before a game the table can be turned by hand
  addEventListener('pointerdown', e => { if (name !== 'lobby' || e.target.closest?.('.rail, header, .dlg, .op-sheet, button, a')) return; held = { x: e.clientX, s: spin }; });
  addEventListener('pointermove', e => { if (!held) return; const s = held.s + (e.clientX - held.x)*.006; spinV = s - spin; spin = s; wake(); }, { passive: true }); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { held = null; });
  wake(); return true;
}
// the room there is. A keyboard that comes up for a line of text makes some browsers' page half as high: the table stays as it is, behind it
let room = { w: 0, h: 0 }; const box = () => { const w = innerWidth, h = innerHeight, types = document.activeElement?.matches?.('textarea, [contenteditable], input:not([type=range]):not([type=checkbox])'); if (!(types && w === room.w && h < room.h*.86)) room = { w, h }; return room; };
function size() { ({ w: W, h: H } = box()); cv.style.height = H + 'px'; px = Math.min(devicePixelRatio || 1, 2.25); const w = Math.round(W*px), h = Math.round(H*px); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } wake(); }
const wake = () => { dirty = true; if (!raf && on && !document.hidden) { clearTimeout(timer); raf = requestAnimationFrame(frame); } };

function set(id, x, m = {}) {
  let it = items.get(id); const g = x.glow; x = { ...x, ...(g !== undefined ? { gr: g ? g[0] : 0, gg: g ? g[1] : 0, gb: g ? g[2] : 0 } : null) }; delete x.glow;
  if (!it) { it = { id, x: 0, y: 0, z: 0, w: 60, h: 90, rot: 0, up: 0, dim: 0, alpha: 1, gr: 0, gg: 0, gb: 0, bend: 0, lean: 0, thick: 0, layer: 0, face: 0, back: 0, kind: 0, n: ++order, a: null, ...(m.from || null) }; it.base = it.z; items.set(id, it); if (!m.from) { Object.assign(it, x); it.base = it.z; wake(); return Promise.resolve(); } }
  for (const k of ['face', 'back', 'kind', 'thick', 'layer']) if (x[k] !== undefined) it[k] = x[k]; const to = {}, base = it.a ? it.a.to : it; let any = false; for (const k of KEYS) if (x[k] !== undefined) { to[k] = x[k]; if (Math.abs(base[k] - x[k]) > 1e-4) any = true; }
  if (!any) return it.a ? it.a.p : Promise.resolve(); if (it.a) for (const k in it.a.to) if (!(k in to)) to[k] = it.a.to[k]; it.a?.ok();
  const rest = to.z ?? (it.a ? it.a.b1 : it.base); delete to.z; const ms = still || less.matches || document.hidden ? 0 : m.ms ?? 380; if (m.order !== false && (to.x !== undefined && Math.abs(to.x - it.x) > 1 || to.y !== undefined && Math.abs(to.y - it.y) > 1)) it.n = ++order; if (!ms) { it.a = null; Object.assign(it, to); it.z = it.base = rest; if (m.face !== undefined) { it.face = m.face; it.up = 1; } wake(); return Promise.resolve(); }
  const from = {}; for (const k in to) from[k] = it[k]; let ok; const p = new Promise(r => { ok = r; }), far = Math.hypot((to.x ?? it.x) - it.x, (to.y ?? it.y) - it.y); const lift = m.lift ?? Math.min(90, far*.22), fly = lift > 12 && (far > 24 || !!it.a?.fly && far > 5) || lift >= 40; it.a = { from, to, fly, on: false, t: now() + (m.delay || 0), ms, b0: it.base, b1: rest, over: it.z - it.base, face: m.face, lift, turn: (m.spin || 0)*Math.PI*2, bend: Math.min(1, far/420), p, ok, e: m.ease || 'soft', land: m.land }; wake(); return p;
}
function step(t) {
  let busy = false;
  for (const it of items.values()) { const a = it.a; if (!a) continue; const k = (t - a.t)/a.ms; if (k < 0) { busy = true; continue; } if (k >= 1) { Object.assign(it, a.to); it.z = it.base = a.b1; if (a.face !== undefined) { it.face = a.face; it.up = 1; } it.bend = 0; it.a = null; a.land?.(); a.ok(); if (it.gone) items.delete(it.id); busy = true; continue; }
    const e = a.e === 'out' ? ease(k) : a.e === 'even' ? .5 - .5*Math.cos(Math.PI*k) : soft(k); for (const q in a.to) it[q] = mix(a.from[q], a.to[q], e); a.on = a.fly && e < .93; it.base = mix(a.b0, a.b1, e); it.z = it.base + a.over*(1 - e) + Math.sin(Math.PI*e)*a.lift; if (a.face !== undefined && e >= .5) it.face = a.face; if (a.turn) it.rot = mix(a.from.rot ?? it.rot, a.to.rot ?? it.rot, e) + a.turn*(1 - e); it.bend = Math.sin(Math.PI*k)*a.bend*(it.kind ? 0 : .55); busy = true; }
  return busy;
}
// where the camera stands. In the lobby the table takes the part of the screen the card leaves free
function view(to, ms = 1100) { name = to; const wide = W >= 900, V = o.views?.[to]?.(W, H) || (to === 'lobby' ? wide ? { tilt: .92, roll: .42, zoom: .92, x: 0, y: 0, dx: -230, dy: 10 } : { tilt: .86, roll: .38, zoom: .78, x: 0, y: 0, dx: 0, dy: H*.27 } : { tilt: 0, roll: 0, zoom: 1, x: 0, y: 0, dx: 0, dy: 0 }); const c = now(); camA = { ...cam }; camB = V; camT = c; camMs = less.matches ? 1 : ms; if (to !== 'lobby') { spin = ((spin + Math.PI) % (2*Math.PI) + 2*Math.PI) % (2*Math.PI) - Math.PI; } wake(); }
function frame(t) {
  raf = 0; if (!on || !tab.set || document.hidden) return; if (cv.style.visibility) cv.style.visibility = ''; t = now(); const dt = Math.min(60, t - (lastAt || t)); lastAt = t; let busy = step(t);
  if (camB) { const k = Math.min(1, (t - camT)/camMs), e = soft(k); for (const q of ['tilt', 'roll', 'zoom', 'x', 'y', 'dx', 'dy']) cam[q] = mix(camA[q] || 0, camB[q] || 0, e); if (k >= 1) camB = null; busy = true; }
  if (name === 'lobby') { if (!held) { spin += less.matches ? 0 : dt*.00006 + spinV; spinV *= .93; } } else if (spin) { spin *= Math.pow(.992, dt); if (Math.abs(spin) < .0005) spin = 0; busy = true; }
  const near = Math.min(1, dt*.0065); let moving = 0; for (const k of ['x', 'y', 's']) { const d = lampTo[k] - lamp[k]; lamp[k] += d*near; moving = Math.max(moving, Math.abs(d)*(k === 's' ? 300 : 1)); } for (let i = 0; i < 3; i++) { lamp.c[i] = mix(lamp.c[i], lampTo.c[i], near); if (!flow) tone[i] = mix(tone[i], toneTo[i], near*.35); } if (flow) { busy = true; if (t - flow.t > flow.ms) flow = null; } hush = mix(hush, hushTo, near); if (moving > 1.5 || Math.abs(hush - hushTo) > .01) busy = true;
  const r = rings[0]; let ring = [0, 0, 0, 0], rc = [0, 0, 0]; if (r) { const k = (t - r.t)/r.ms; if (k >= 1) rings.shift(); else { ring = [r.x - W/2, H/2 - r.y, 20 + ease(k)*r.size, (1 - k)*(1 - k)*r.s]; rc = r.c; } busy = true; }
  draw(t, ring, rc); dirty = false; if (busy) raf = requestAnimationFrame(frame); else if (!less.matches) timer = setTimeout(() => { if (!raf && on && !document.hidden) raf = requestAnimationFrame(frame); }, name === 'lobby' ? 16 : 48);
}
// which lies over which: by where a card rests, not by how high it is at this moment, or two in the air would change places on the way. What flies is over all that lies
const rank = it => it.a?.on ? 1000 + it.a.b1 : it.base;
function draw(t, ring, rc) {
  const night = getComputedStyle(document.documentElement).colorScheme === 'light' || document.documentElement.dataset.theme === 'light' ? 0 : document.documentElement.dataset.theme === 'auto' || !document.documentElement.dataset.theme ? +matchMedia('(prefers-color-scheme: dark)').matches : 1, time = (t - t00)/1000 % 4000;
  gl.viewport(0, 0, cv.width, cv.height); const V = [cam.tilt, cam.roll + (name === 'lobby' || spin ? spin : 0), W, (cam.dy || 0)], cx = tab.x + tab.w/2 - W/2, cy = H/2 - tab.y - tab.h/2, L = [name === 'lobby' || camB ? mix(0, cx, Math.min(1, cam.tilt/.8)) : 0, name === 'lobby' || camB ? mix(0, cy, Math.min(1, cam.tilt/.8)) : 0, cam.zoom || 1];
  const shared = u => { gl.uniform4f(u.uV, V[0], V[1], V[2], V[3]); gl.uniform3f(u.uL, ...L); gl.uniform1f(u.uDark, night); gl.uniform1f(u.uT, time); };
  const dx = Math.round((cam.dx || 0)*px); gl.viewport(0, 0, cv.width, cv.height); gl.disable(gl.BLEND); gl.useProgram(pg); shared(pg.u); if (dx) gl.viewport(dx, 0, cv.width, cv.height); const u = pg.u; if (dx < 0) { gl.viewport(dx, 0, cv.width - dx*1, cv.height); } gl.uniform2f(u.uR, W - (dx < 0 ? dx/px : 0), H); gl.uniform4f(u.uV, V[0], V[1], W - (dx < 0 ? dx/px : 0), V[3]);
  gl.uniform4f(u.uTab, cx, cy, tab.w, tab.h); gl.uniform1f(u.uTr, tab.r); gl.uniform4f(u.uLampAt, lamp.x - W/2, H/2 - lamp.y, lamp.s, Math.min(W, H)*.26 + 40); gl.uniform3f(u.uLampC, ...lamp.c); gl.uniform4f(u.uRing, ...ring); gl.uniform3f(u.uRingC, ...rc); gl.uniform3f(u.uTone, ...tone); gl.uniform3f(u.uTone0, ...tone0); { const k = flow ? (t - flow.t)/flow.ms : 1; gl.uniform3f(u.uFlow, flow ? flow.x - W/2 : 0, flow ? H/2 - flow.y : 0, k < 1 ? k*k*(3 - 2*k)*(Math.hypot(W, H) + 140) - 70 : 1e6); } gl.uniform1f(u.uHush, hush); gl.bindVertexArray(gvao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (o.solid) return solids(V, dx, shared);
  // the cards, from the lowest up
  const list = [...items.values()].filter(i => i.alpha > .004).sort((a, b) => rank(a) - rank(b) || a.n - b.n).slice(-MAX); let k = 0;
  // a pile throws one shadow, as high as the pile, and not one for each thing in it onto the others
  const piles = new Map(); for (const i of list) { if (i.a && i.kind) continue; const q = Math.round(i.w) + '|' + i.kind, l = piles.get(q) || piles.set(q, []).get(q), at = l.find(j => Math.abs(j.x - i.x) < 5 && Math.abs(j.y - i.y) < (i.kind ? 46 : 5) && Math.abs(j.ty - i.y) < 6 && Math.abs(j.top - i.z) < 16); if (at) { at.top = i.z; at.ty = i.y; i.pile = -1; } else { const j = { it: i, x: i.x, y: i.y, ty: i.y, z: i.z, top: i.z }; l.push(j); i.pile = 0; } } for (const l of piles.values()) for (const j of l) j.it.pile = Math.min(.45, (j.top - j.z)/200);
  // cards close over one another darken the cloth once: the nearer a card is to one below it, the less of a shadow it adds
  const low = []; for (const i of list) { i.weak = 0; if (i.kind) continue; let near = 26; for (const j of low) if (Math.abs(j.z - i.z) < 16) near = Math.min(near, Math.hypot(j.x - i.x, j.y - i.y)); i.weak = 1 - near/26; low.push(i); }
  for (const i of list) { const pile = i.a && i.kind ? 0 : i.kind ? i.pile : Math.max(0, i.pile), kind = pile < 0 ? i.kind ? 2 : -1 : i.kind + pile; data.set([i.x - W/2, H/2 - i.y, i.z, -i.rot, i.w, i.h, 1 - i.up, i.bend, i.face, i.back, kind, i.alpha, i.gr, i.gg, i.gb, i.dim + 4*Math.round(i.weak*100)], k); k += N; }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(pc); shared(pc.u); gl.uniform4f(pc.u.uV, V[0], V[1], W - (dx < 0 ? dx/px : 0), V[3]); gl.uniform4f(pc.u.uG, o.cols, o.rows, 0, o.corner ?? .08); gl.uniform1f(pc.u.uPx, px*(cam.zoom || 1)); gl.uniform2f(pc.u.uAsp, W, H); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, k)); gl.drawArraysInstanced(gl.TRIANGLES, 0, mount.n, k/N);
}
// thick tiles: first the shadows of all that lies, then the tiles from the far ones to the near ones; what is in the air comes after, with its shadow on them
function solids(V, dx, shared) {
  const u = pc.u, cr = Math.cos(V[1]), sr = Math.sin(V[1]), list = [...items.values()].filter(i => i.alpha > .004); for (const i of list) { i.far = (i.x - W/2)*sr + (H/2 - i.y)*cr; i.lay = i.a?.on ? 90 : i.layer; }
  list.sort((a, b) => a.lay - b.lay || b.far - a.far + (a.z - b.z)*6 || a.n - b.n); const l = list.slice(-MAX), cut = l.findIndex(i => i.lay >= 50), low = cut < 0 ? l.length : cut; let k = 0;
  for (const i of l) { data.set([i.x - W/2, H/2 - i.y, i.z, -i.rot, i.w, i.h, 1 - i.up, i.lean, i.face, i.thick || i.w*.22, i.kind, i.alpha, i.gr, i.gg, i.gb, i.dim], k); k += N; }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(pc); shared(u); gl.uniform4f(u.uV, V[0], V[1], W - (dx < 0 ? dx/px : 0), V[3]); gl.uniform4f(u.uG, o.cols, o.rows, o.two ? 1 : 0, 0); gl.uniform1f(u.uPx, px*(cam.zoom || 1)); gl.uniform2f(u.uAsp, W, H); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, k));
  const run = (part, from, n) => { if (n <= 0) return; for (let q = 0; q < 4; q++) gl.vertexAttribPointer(1 + q, 4, gl.FLOAT, false, N*4, from*N*4 + q*16); gl.uniform1f(u.uPart, part); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n); };
  const flat = l.findIndex(i => i.lay >= 10), lying = flat < 0 ? l.length : flat; run(0, 0, Math.min(lying, low)); run(1, 0, low); run(0, low, l.length - low); run(1, low, l.length - low);
}
// between the table and the screen, for the camera as it will rest
const eye = () => { const c = camB || cam; return { ct: Math.cos(c.tilt), st: Math.sin(c.tilt), q: c.zoom || 1, dy: c.dy || 0 }; };
function project(x, y, z = 0) { const { ct, st, q, dy } = eye(), Y = H/2 - y, k = q/(1 - (z*ct - Y*st)*q/D); return { x: W/2 + (x - W/2)*k, y: H/2 - (Y*ct + z*st)*k - dy, k }; }
function onTable(x, y, z = 0) { const { ct, st, q, dy } = eye(), a = (H/2 - y - dy)/q, Y = (a - a*q*z*ct/D - z*st)/(ct - a*q*st/D), k = q/(1 - (z*ct - Y*st)*q/D); return { x: W/2 + (x - W/2)/k, y: H/2 - Y }; }
const S = window.CardsScene = {
  project, onTable,
  mount, set, view, box, still(v) { still = v; }, get on() { return on; }, get at() { return name; }, has: id => items.has(id), get: id => items.get(id), wake,
  drop(id, x, m) { const it = items.get(id); if (!it) return Promise.resolve(); if (!x) { it.a?.ok(); items.delete(id); wake(); return Promise.resolve(); } it.gone = false; return set(id, x, m).then(() => { if (items.get(id) === it) { items.delete(id); wake(); } }); },
  clear() { for (const i of items.values()) i.a?.ok(); items.clear(); wake(); }, table(t) { Object.assign(tab, t, { set: true }); wake(); },
  lamp(x, y, c, s = .5) { Object.assign(lampTo, { x, y, c, s }); wake(); }, ring(x, y, c, s = .8, size = 320, ms = 1000) { if (less.matches || still) return; rings.length = 0; rings.push({ x, y, c, s, size, ms, t: now() }); wake(); }, tone(c, x, y) { if (x !== undefined && c.every((v, i) => v === toneTo[i])) return; toneTo = c; if (x === undefined || less.matches || still) { if (x !== undefined) { tone = [...c]; flow = null; } wake(); return; } tone0 = [...tone]; tone = [...c]; flow = { x, y, t: now(), ms: 720 }; wake(); }, hush(v) { hushTo = v; wake(); },
  pick(x, y, test) { let best = null; for (const i of items.values()) { if (i.kind || !test(i.id)) continue; const c = Math.cos(-i.rot), s = Math.sin(-i.rot), a = i.a ? { ...i, ...i.a.to } : i, dx = x - a.x, dy = y - a.y, u = c*dx - s*dy, v = s*dx + c*dy; if (Math.abs(u) <= a.w/2 + 2 && Math.abs(v) <= a.h/2 + 3 && (!best || a.z > best.z || a.z === best.z && i.n > best.n)) best = { id: i.id, z: a.z, n: i.n }; } return best?.id ?? null; },
};
})();
