// Boards of squares with pieces that travel (checkers, breakthrough, loa, tablut, ataxx, chess): what stands on the table (see
// stage-scene.js) and what the pages share. A piece is a low cut stone, blue or pale, with a sign inlaid in its top.
//
//   const M = MenScene.make({n, turned, tone, deco, glyphs, kinds, face, press, chain, name, size, pace, lobby})
//     n        squares a side; turned: square 0 lies at the lower right (the first player's men stand on row 0)
//     sizes    true: n is the largest of several boards; the one on the table is `size` in the state. at, point, flat … then come from a make() of each size
//     tone     glsl: how much lighter a tile is than its neighbours, from `vec2 id` (column, row on the screen), e.g. 'mod(id.x + id.y, 2.)*.2 - .1'
//     deco     glsl statements that may change `col`, the stone of a tile: `vec2 id`, `vec2 l` (from its middle), `float px` (a pixel)
//     glyphs   [kind] -> null | an svg path in a 100 x 100 box | (ctx, colour 0 | 1) drawing in that box, white on black. size: how wide it is, of the piece's width
//     kinds    [kind] -> {r, h}: radius and half height, 1 = a plain stone (a tall one is drawn as two on top of each other)
//     face     'view' (signs always upright for the reader) | 'side' (each side's signs point away from it) | none
//     bare     true: no stone under a sign, the signs themselves are the pieces: white with a dark edge, black with a pale one (chess from above)
//     two      true: a stone has the other side's colour underneath (it is turned over, ataxx)
//     press    true: a piece is taken between two others, which close in on it (tablut)
//     chain    true: a light runs from the piece that has moved through all that is joined with it (loa)
//     name     square -> its name
//     world    a game with a place and materials of its own, seen at a slant that never changes: {ground, skin: glsl statements for `col` of the table and of a piece, bits: glsl colour of what flies up,
//              sky: {frag, mood(state, struck: ms since the last blow)}, land: the sound of a piece set down, slam: jumps go up high and come down hard, puff(kind) -> how the bits fly, above: seen from straight above after all}
//   M.art      for Stage.mount: art. The state:
//     {b: [n*n] -1 empty | colour + 2*kind, last: null | {path: [squares], takes: [[square, which hop]], clone: the first square keeps its piece,
//      jump: over other pieces, also: [from, to] of a second piece, fill: [squares that fill up after it]}, sel: square | -1, held: the square a selected piece has got to in a move half made, gone: [taken on the way],
//      drag: {s, x, y}, dots: [squares to go to], hits: [squares to take], hot: square, able: [pieces that may move], only: true: the others step back, warn: square | -1, turn, win, flip}
//   M.at(k), M.point(p), M.coords, M.flat(g), M.picture(b, S, flip), M.say(path), M.hand(api, rules)
//     rules    {from(state) -> [squares], to(state, path) -> Map(square -> move | null: the turn goes on from there | [moves]: ask choose(list, square, done)), why(state, square)}
(() => {
  'use strict';
  const CELL = 192, HALF = 262, LET = 'abcdefghijkl';
  function make(o) {
    const W = o.world || null, MAX = o.sizes ? Math.max(64, o.n*o.n) : 64, BEAM = MAX, BIT = MAX + 6, COLS = MAX + 17; let n, N, PITCH, TH, R0, H0; const fit = v => { n = v; N = n*n; PITCH = +(496/n).toFixed(3); TH = +(PITCH*.46).toFixed(3); R0 = PITCH*.385; H0 = PITCH*.085; }; fit(o.n);
    const kinds = o.kinds || [{ r: 1, h: 1 }], glyphs = o.glyphs || [], G = Math.max(1, glyphs.length), SIZE = o.size || .62;
    const radius = k => R0*(kinds[k]?.r ?? 1), high = k => H0*(kinds[k]?.h ?? 1);
    const both = `
${!o.sizes ? `const float PITCH = ${PITCH.toFixed(3)}, TH = ${TH.toFixed(3)}, NC = ${n}.;` : `
#define NC uGrid.x
#define PITCH uGrid.y
#define TH uGrid.z
`}
/*GRID*/
float tone(vec2 id){ return ${o.tone || '0.'}; }
// D(i, 0) = a piece: x y z size | D(i, 1) = colour, glow, kind, which way its sign stands | D(i, 2) = angle, axis, half height, radius | D(i, 4) = how solid, light on its rim, colour of that light
// D(${BEAM} + k, 0) = a beam of light over the stone: from x y, the way it goes; D(${BEAM} + k, 1) = how far it has got, strength, colour, its time
// D(k, 3) = a tile: strength, rim, colour, dot (+2: a ring around a piece to take)
const int BEAMS = ${o.beams ? 6 : 0};
// how bright a beam is at p: soft, weaker the further it gets, with streaks that run outwards
vec2 beam(int k, vec2 p){
  vec4 a = D(${BEAM} + k, 0), b = D(${BEAM} + k, 1); if (b.y < .004) return vec2(0.); vec2 q = p - a.xy; float u = dot(q, a.zw), v = abs(dot(q, vec2(-a.w, a.z))), on = smoothstep(-6., 26., u)*smoothstep(b.x + 8., b.x - 34., u); if (on <= 0. || v > 60.) return vec2(0.);
  float run = noise(vec2(u*.030 - b.w*3.2, v*.05 + float(k)*7.))*.65 + noise(vec2(u*.075 - b.w*6.4, v*.16 + 3.))*.35, tip = exp(-pow((u - b.x + 24.)/26., 2.))*exp(-v*v/260.);
  return vec2((exp(-v*v/210.)*(.07 + .24*run*run) + tip*.22)*on*mix(1., .55, smoothstep(0., 420., u)), exp(-v*v/900.)*on*.4)*b.y;
}
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB; vec2 q = floor(p/PITCH + NC*.5);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > NC - 1.) continue; vec4 t = D(int(c.y*NC + c.x), 3); if (t.w > .01 && t.w < 1.5) { vec2 o = p - cellAt(c); s[t.z > .5 ? 1 : 0] += t.w*exp(-dot(o, o)/150.)*.2; } }
  for (int i = 0; i < ${MAX}; i++) {
    vec4 a = D(i, 0); if (a.w < .01) continue; vec2 l = p - a.xy; if (dot(l, l) > 14000.) continue;
    vec4 b = D(i, 1), c = D(i, 2), e4 = D(i, 4); vec2 g = vec2(-sin(c.y), cos(c.y)); g *= c.w/(c.w*abs(cos(c.x)) + c.z*abs(sin(c.x))) - 1.; l += g*dot(l, vec2(-sin(c.y), cos(c.y))); float R = c.w*a.w${o.bare ? '*.62' : ''}, tall = 2.*c.z, up = max(a.z, 0.) - base, in1 = clamp(1. + a.z/tall, 0., 1.)*e4.x, d = length(l), e = max(d - R, 0.), share = b.x + (1. - 2.*b.x)*(1. - cos(c.x))*.5;
    float li = ${o.bare ? '0.*' : ''}b.y*in1*a.w*(exp(-e/7.)*.42 + exp(-e/30.)*.15)/(1. + up*.03); s.x += li*(1. - share)*.8; s.y += li*share*.10;
    s[e4.z > .5 ? 1 : 0] += e4.y*in1*exp(-e/9.)*(e4.z > .5 ? .22 : .5);
    vec2 u = dn*up, v = dn*(up + tall); float m = clamp(dot(l - u, v - u)/max(dot(v - u, v - u), 1.), 0., 1.), w = 1.4 + up*.13;
    ${o.bare ? 'in1 *= smoothstep(1., 12., a.z);      // lying flat a sign throws no shadow, only while it is carried\n    ' : ''}s.z *= mix(1., mix(.10, 1., smoothstep(-w, w, length(l - mix(u, v, m)) - R)), in1);
    s.w *= 1. - .55*exp(-e/5.)*exp(-up/14.)*in1;
  }
  for (int k = 0; k < BEAMS; k++) s[D(${BEAM} + k, 1).z > .5 ? 1 : 0] += beam(k, p).y*.16;
  return s;
}
`;
    const view = `
uniform sampler2D uAtlas;
// a low cylinder with a rounded edge, turned by an angle about a level axis; q: the point in its own frame
bool puck(vec3 ro, vec3 rd, vec4 a, vec4 c, out float t, out vec3 n, out vec3 q){
  float cs = cos(c.x), sn = sin(c.x), R = c.w*a.w, H = c.z, r = min(2.4, H*.5); vec3 u = vec3(cos(c.y), sin(c.y), 0), v = vec3(-u.y, u.x, 0), e2 = v*cs + vec3(0, 0, sn), e3 = -v*sn + vec3(0, 0, cs);
  vec3 p = ro - vec3(a.xy, H + a.z), o = vec3(dot(p, u), dot(p, e2), dot(p, e3)), d = vec3(dot(rd, u), dot(rd, e2), dot(rd, e3));
  float A = dot(d.xy, d.xy), B = dot(o.xy, d.xy), C = dot(o.xy, o.xy) - R*R, h = B*B - A*C; if (h < 0.) return false;
  h = sqrt(h); float t0 = (-B - h)/max(A, 1e-7), t1 = (-B + h)/max(A, 1e-7), z0 = (-sign(d.z)*H - o.z)/d.z, z1 = (sign(d.z)*H - o.z)/d.z;
  t = max(t0, min(z0, z1)); float te = min(t1, max(z0, z1)); if (t > te || te < 0.) return false;
  for (int i = 0; i < 7; i++) { q = o + d*t; vec2 w = vec2(length(q.xy) - R + r, abs(q.z) - H + r); float s = length(max(w, 0.)) + min(max(w.x, w.y), 0.) - r; if (s < .04) break; t += s; if (t > te) return false; }
  vec2 w = max(vec2(length(q.xy) - R + r, abs(q.z) - H + r), 0.); w = w.x + w.y < 1e-4 ? vec2(0, 1) : normalize(w);
  vec3 l = vec3(q.xy/max(length(q.xy), 1e-3)*w.x, sign(q.z)*w.y); n = u*l.x + e2*l.y + e3*l.z; vec2 g = u.xy*q.x + v.xy*q.y; q = vec3(g/a.w, q.z); return true;
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  uint m = near(); while (m != 0u) { int b = low(m); for (int k = 0; k < ${Math.ceil(MAX/32)}; k++) {
    int i = b + k*32; ${MAX % 32 ? `if (i >= ${MAX}) break;` : ''} vec4 a = D(i, 0); if (a.w < .01) continue; float t; vec3 n, q;
    if (puck(ro, rd, a, D(i, 2), t, n, q) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4(q, float(i)); h.b = D(i, 1); }
  } }
}
vec3 top(vec3 P, vec3 rd, int m, vec3 N, float px){
  vec2 id = clamp(floor(P.xy/PITCH + NC*.5), 0., NC - 1.), l = P.xy - cellAt(id); vec4 t = D(int(id.y*NC + id.x), 3); vec3 c = uPal[t.z > .5 ? 1 : 0], col = stone(P, rd, m, N, shine(P.xy), t, c); float d = length(l);
  ${W?.ground || ''}
  for (int k = 0; k < BEAMS; k++) { float b = beam(k, P.xy).x; if (b > .002) { vec3 w = uPal[D(${BEAM} + k, 1).z > .5 ? 1 : 0]; col = mix(mix(col, vec3(1.), min(b*.8, .85)), col*(1. + b*.6) + mix(w, vec3(.80, .90, 1.), .35)*b*.62, uDark); } }
  if (m != 11) return col;
  ${o.deco || ''}
  if (t.w > 1.5) return mark(col, c, (t.w - 2.)*(1. - smoothstep(.9, 1.9, abs(d - PITCH*.425)))*mix(.8, 1.1, uDark));
  return t.w > .01 ? mark(col, c, t.w*smoothstep(PITCH*.113, PITCH*.087, d)*mix(.62, .85, uDark)) : col;
}
float ink(vec2 uv, float k, float one, float lod){ uv = clamp(uv, .01, .99); return textureLod(uAtlas, (vec2(k, one) + uv)/vec2(${G}., 2.), lod).r; }
${o.bare ? `vec2 cutout(vec2 uv, float k, float lod){ uv = clamp(uv, .01, .99); return textureLod(uAtlas, (vec2(k, 0.) + uv)/vec2(${G}., 2.), lod).rg; }` : ''}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; float px = h.t/uF; if (h.m != 20) return top(P, rd, h.m, h.n, px);
  int i = int(h.a.w + .5); vec3 q = h.a.xyz, N = h.n; vec4 a = D(i, 0), g = D(i, 2), e = D(i, 4); float R = g.w, H = g.z, rad = length(q.xy)/R; bool one = ${o.two ? '(q.z > 0.) == (h.b.x < .5)' : 'h.b.x < .5'}, upper = q.z > 0.;
  float face = smoothstep(.90, .995, abs(q.z)/H), n = noise(P.xy*.5 + q.z)*.6 + noise(P.xy*1.9)*.4, k = 0., rim = 1. - face;
  vec3 c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, .74, uDark), sign1 = one ? vec3(.93, .96, 1.) : mix(vec3(.93, .95, 1.), vec3(.035, .05, .085), uDark);
  if (upper && face > .5) {                                  // the sign, let into the top
    float span = R*2.*${SIZE.toFixed(3)}, lod = max(0., log2(${CELL}.*px/span)), w = max(px*.7, .5)/span; vec2 uv = q.xy*h.b.w/span + .5;
    k = ink(uv, h.b.z, h.b.x, lod); vec2 s = vec2(ink(uv + vec2(w, 0), h.b.z, h.b.x, lod) - ink(uv - vec2(w, 0), h.b.z, h.b.x, lod), ink(uv + vec2(0, w), h.b.z, h.b.x, lod) - ink(uv - vec2(0, w), h.b.z, h.b.x, lod))*h.b.w;
    N = normalize(N + vec3(s*.55, 0.)); c = mix(c, sign1, k*.94);
  }
${!o.bare ? '' : `  {                                                          // no stone at all: the ground, and the sign on it
    float t = -ro.z/rd.z; vec3 F = ro + rd*t; Hit u; u.t = 1e6; table(ro, rd, t, u); vec3 under = top(F, rd, u.m, u.n, px); if (!upper || face < .5) return under;
    float span = R*2.*${(SIZE/.92).toFixed(3)};      // room for the edge: a sign that touches the end of its picture would smear beyond it
    vec2 s = cutout(q.xy*h.b.w/span + .5, h.b.z, max(0., log2(${CELL}.*px/span)));
    vec3 body = one ? vec3(.90, .89, .86) : vec3(.022, .024, .030), edge = one ? vec3(.018, .020, .026) : vec3(.56, .60, .68);
    vec3 up = mix(edge, body, s.x)*mix(1.05, .92, uDark)*(1. - .35*uHush*uDark)*mix(.45, 1., clamp(h.b.y, 0., 1.)) + uPal[e.z > .5 ? 1 : 0]*e.y*.35;
    return mix(under, up, s.y*e.x*(1. - smoothstep(.0, 1., -a.z/(2.*H))));
  }`}
  float dif = max(dot(N, uKey), 0.); vec3 col = c*(.95 + .10*n)*(amb()*1.05 + cLamp*dif*1.25);
  col += c*(one ? .26 : .05)*h.b.y*uDark;                              // the blue ones carry a little light of their own
  col += rim*pow(max(dot(N, uKey), 0.), 3.)*mix(.16, .30, uDark);      // the cut edge catches the lamp
  ${W?.skin || ''}
  if (H > ${o.sizes ? 'PITCH*.12325' : (H0*1.45).toFixed(2)}) col *= 1. - smoothstep(1.2, .3, abs(q.z))*.6;      // two stones, one on the other
  col *= mix(1., mix(.42, 1., clamp(h.b.y, 0., 1.)), .85);
  col = mix(col, uPal[e.z > .5 ? 1 : 0]*1.15 + .12, e.y*max(rim, smoothstep(.86, .94, rad))*.85);
  float sunk = smoothstep(.0, 1., -a.z/(2.*H)); col *= 1. - .5*sunk;
  if (e.x < .99) { float t = -ro.z/rd.z; vec3 F = ro + rd*t; Hit u; u.t = 1e6; table(ro, rd, t, u); col = mix(top(F, rd, u.m, u.n, px), col, e.x*(.70 + .30*rim)); }
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.);${!W ? '' : `
  if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.;
  int n = int(D(${BIT + 10}, 0).x + .5); for (int i = ${BIT}; i < ${BIT} + n; i++) { vec4 q = D(i, 0); float a = D(i, 1).x; vec3 d = q.xyz - ro; float t = clamp(dot(d, rd), 0., T + q.w), b = dot(d - rd*t, d - rd*t)/(q.w*q.w); if (b < 14.) s += a*(${W.bits})*(exp(-b) + .22*exp(-b*.28)); }`}
  return s;
}
`;
    function atlas() {
      const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = CELL*G; c.height = CELL*2; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      for (let y = 0; y < 2; y++) glyphs.forEach((d, x) => { if (!d) return; g.save(); g.beginPath(); g.rect(x*CELL + 3, y*CELL + 3, CELL - 6, CELL - 6); g.clip(); g.translate(x*CELL + 4, y*CELL + 4); g.scale((CELL - 8)/100, (CELL - 8)/100); g.fillStyle = g.strokeStyle = '#fff'; if (typeof d === 'function') d(g, y); else if (o.bare) { g.translate(4, 4); g.scale(.92, .92); g.lineJoin = 'round'; g.lineWidth = 7; g.fillStyle = g.strokeStyle = '#0f0'; for (const q of d.match(/M[^M]*/g)) g.fill(new Path2D(q)); g.stroke(new Path2D(d)); g.fillStyle = '#ff0'; g.fill(new Path2D(d), 'evenodd'); } else g.fill(new Path2D(d), 'evenodd'); g.restore(); });
      return c;
    }

    // ---------- the pieces ----------
    const sg = o.turned ? -1 : 1, at = k => [((k % n) - (n - 1)/2)*PITCH*sg, (Math.floor(k/n) - (n - 1)/2)*PITCH*sg], spot = k => sg < 0 ? N - 1 - k : k;      // spot: the tile of a square as the shader counts them
    let bits = [], struck = -1e9; const puff = (t, x, y, hard) => { if (!W?.puff || StageScene.still) return; for (let i = 0; i < (hard ? 10 : 4); i++) { const b = W.puff(hard), a = Math.random()*6.283; if (bits.length > 9) bits.shift(); bits.push({ x: x + Math.cos(a)*R0*.9, y: y + Math.sin(a)*R0*.9, z: 3, vx: Math.cos(a)*b.out, vy: Math.sin(a)*b.out, vz: b.up, fall: b.fall, drag: b.drag, r0: b.r0, r1: b.r1, a: b.a, t0: t, life: b.life }); } };
    const all = [], tile = Array.from({ length: N }, () => ({ a: 0, rim: 0, c: 0, dot: 0, ring: 0, want: 0, wrim: 0, wdot: 0, wait: 0 })); let beams = [];
    let st = null, markT = 0, winT = 0, alarm = null, fell = 0;      // alarm: the man in danger beats like a heart for a while; fell: when the light of the last one goes out
    const colour = v => v & 1, kind = v => v >> 1, same = (a, b) => a === b || !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
    function born(v, x, y) { let m = all.find(q => q.cell < 0 && !q.out); if (!m) { if (all.length < MAX) all.push(m = {}); else if (!(m = all.find(q => q.cell < 0))) return null; }      // on a full board one on its way out makes room
      return Object.assign(m, { c: colour(v), k: kind(v), h: high(kind(v)), r: radius(kind(v)), cell: -1, x, y, z: 0, s: 0, a: 0, ax: 0, up: 0, rim: 0, glow: 1, solid: 1, turn: null, go: null, come: null, out: null, hop: 0, later: null, nudge: null, nx: 0, ny: 0, run: 0, lit: 0 }); }
    // to: the groove it is knocked into, else it goes down where it stands
    const drop = (m, t, to, hit) => { m.cell = -1; m.go = m.come = m.turn = m.nudge = null; m.hop = m.nx = m.ny = 0; m.out = { t0: t, to, hit, x: m.x, y: m.y }; };
    // the groove beside a piece that is pushed towards (px, py): that way, rather where nobody stands, else nearest the reader
    const groove = (x, y, px, py) => { let best = null; for (const [u, v] of [[0, st.flip ? -1 : 1], [1, 0], [-1, 0], [0, st.flip ? 1 : -1]]) { const bad = all.some(q => q.cell >= 0 && Math.hypot(at(q.cell)[0] - x - u*PITCH, at(q.cell)[1] - y - v*PITCH) < 9) - 1.5*(u*px + v*py); if (!best || bad < best.bad - 1e-6) best = { u, v, bad }; } return best; };
    // a stroke at a piece over the distance d, the two meet `gap` before its end: a breath back, the stroke, a moment where they meet, then on to the square. run(ms) -> [how far along, how high]
    function stroke(d, gap) {
      const A = 90, B = 90 + Math.min(120, d*.28), C = 34, E = 240, back = 5/d, far = Math.max(.1, 1 - gap/d), sm = u => u*u*(3 - 2*u);
      return { dur: A + B + C + E, hit: A + B, run: q => { if (q < A) return [-back*sm(q/A), 7*sm(q/A)]; if (q < A + B) return [-back + (far + back)*Math.pow((q - A)/B, 1.6), 7]; const u = Math.max(0, Math.min(1, (q - A - B - C)/E)); return [far + (1 - far)*(1 - Math.pow(1 - u, 2.2)), 7*(1 - u)*(1 - u)]; } };
    }
    // is this position one move further than the last: nothing changed but what the move touches
    function follows(prev, g, L) {
      const from = L.path[0], to = L.path[L.path.length - 1], a = prev.b[from], b = g.b[to]; if (a < 0 || b < 0 || colour(a) !== colour(b) || (to !== from && prev.b[to] >= 0 && colour(prev.b[to]) === colour(a))) return false;
      const may = new Set([from, to, ...(L.takes || []).map(q => q[0]), ...(L.also || []), ...(L.fill || [])]); for (let k = 0; k < N; k++) if (prev.b[k] !== g.b[k] && !may.has(k) && !(prev.b[k] >= 0 && g.b[k] >= 0 && kind(prev.b[k]) === kind(g.b[k]))) return false;
      return to === from || g.b[from] < 0 || !!L.clone || !!L.fill?.includes(from);
    }
    // another size of board: what stood on the old one is gone
    function resize(v) { fit(v); st = null; all.length = 0; beams = []; bits = []; alarm = null; winT = fell = 0; for (const q of tile) Object.assign(q, { a: 0, rim: 0, dot: 0, want: 0, wrim: 0, wdot: 0, wait: 0 }); }
    function apply(g, calm, t) {
      if (o.sizes && g.size && g.size !== n) resize(g.size);
      const S = StageScene, prev = st, L = g.last, fast = !!g.fast && !S.still, moved = !prev || !same(prev.b, g.b); st = g; let end = t;
      const by = new Map(all.filter(m => m.cell >= 0).map(m => [m.cell, m]));
      if (fast) for (const m of all) { m.go = null; m.come = null; if (m.out && m.out.t0 > t) m.out.t0 = t; if (m.turn && m.turn.t0 > t) m.turn.t0 = t; if (m.later) { Object.assign(m, m.later, { later: null }); } }
      const one = moved && prev && L && !calm && !fast && !S.still && by.has(L.path[0]) && follows(prev, g, L);
      if (one) {
        const from = L.path[0], to = L.path[L.path.length - 1], v = g.b[to], held = prev.drag && prev.drag.s === from, done = prev.held >= 0 ? Math.max(0, L.path.indexOf(prev.held)) : 0; let m = by.get(from);
        if (L.clone) { const src = m; m = born(v, src.x, src.y); if (!m) return; m.s = 1; } const gone = new Map(L.takes || []), foe = !L.jump && gone.has(to) && by.get(to); const hops = held ? [{ x: at(to)[0], y: at(to)[1], dur: 110, lift: 0 }] : L.path.slice(done + 1).map((k, i) => { const [x, y] = at(k), [px, py] = i ? at(L.path[done + i]) : [m.x, m.y], d = Math.max(1, Math.hypot(x - px, y - py)); return foe && k === to ? { x, y, lift: 7, ...stroke(d, (m.r + foe.r)*.98) } : { x, y, slam: !!(L.jump && W?.slam), dur: L.jump && W?.slam ? 330 + Math.min(150, d*.45) : L.jump ? 190 + Math.min(150, d*.45) : 170 + Math.min(230, d*.55), lift: L.jump && W?.slam ? 58 : L.jump ? 30 + Math.min(16, d*.06) : 5 }; });
        m.cell = to; m.come = null; m.go = { fx: m.x, fy: m.y, fz: m.z, t0: t, hops, i: 0 }; const T = hops.reduce((a, h) => a + h.dur, 0); end = t + T;
        const landed = i => { let a = t; for (let j = 0; j <= i - done && j < hops.length; j++) a += j < i - done ? hops[j].dur : hops[j].hit ?? hops[j].dur*(hops[j].slam ? .98 : .62); return a; };
        for (const [k, i] of gone) {
          const c = by.get(k); if (!c || c === m) continue; const [x0, y0] = at(L.path[i] ?? from), [x1, y1] = at(L.path[i + 1] ?? to), d = Math.hypot(x1 - x0, y1 - y0) || 1, between = !L.jump && k !== to, near = between ? end - 30 : i < done ? t : held ? t + 40 : landed(i);
          drop(c, near, between ? groove(c.x, c.y, 0, 0) : groove(c.x, c.y, (x1 - x0)/d, (y1 - y0)/d), k === to || between);
          if (o.press && between) for (const [q, s] of [[m, 1], [all.find(q => q.cell >= 0 && Math.hypot(at(q.cell)[0] - 2*c.x + x1, at(q.cell)[1] - 2*c.y + y1) < 9), -1]]) if (q && q.c === m.c) q.nudge = { t0: near - 10, u: s*(c.x - x1)/PITCH, v: s*(c.y - y1)/PITCH };
        }
        if (L.also) { const c = by.get(L.also[0]); if (c) { const [x, y] = at(L.also[1]); c.cell = L.also[1]; c.go = { fx: c.x, fy: c.y, fz: c.z, t0: t + T*.35, hops: [{ x, y, dur: 300, lift: 34 }], i: 0 }; end = Math.max(end, t + T*.35 + 300); } }
        if (kind(v) !== m.k) m.later = { k: kind(v), h: high(kind(v)), r: radius(kind(v)), at: t + T };      // crowned where it lands
        const [fx, fy] = at(to), turned = []; for (let k = 0; k < N; k++) { const c = by.get(k); if (!c || c === m || c.cell !== k || g.b[k] < 0) continue; const want = colour(g.b[k]); if (c.turn && c.turn.to !== want) { c.turn = null; c.a = 0; c.c = want; } else if (!c.turn && c.c !== want) turned.push(c); }      // one still turning from the move before goes straight to its colour
        turned.sort((a, b) => Math.atan2(a.y - fy, a.x - fx) - Math.atan2(b.y - fy, b.x - fx)).forEach((c, i) => { c.turn = { t0: end + 30 + i*55, dur: 300, ax: Math.atan2(c.y - fy, c.x - fx) + Math.PI/2, to: colour(g.b[c.cell]), i }; }); if (turned.length) end += 330 + turned.length*55;
        // what fills up besides (the rest of the board, at the end of ataxx)
        const have = new Set(all.filter(q => q.cell >= 0).map(q => q.cell)); let far = 0; for (let k = 0; k < N; k++) if (g.b[k] >= 0 && !have.has(k)) { const [x, y] = at(k), q = born(g.b[k], x, y); if (!q) continue; q.cell = k; const w = Math.hypot(x - fx, y - fy)*1.6; far = Math.max(far, w + 300); q.come = { t0: end + 120 + w, dur: 260, drop: 20 }; } end += far;
        for (const [k, q] of by) if (g.b[k] < 0 && q.cell === k) drop(q, t);
      } else if (moved) {
        const need = new Map(); for (let k = 0; k < N; k++) if (g.b[k] >= 0) need.set(k, g.b[k]); const free = [];
        for (const m of all) if (m.cell >= 0) { const v = need.get(m.cell); m.later = null; if (v !== undefined && kind(v) === m.k) { need.delete(m.cell); if (m.go) { const [x, y] = at(m.cell); m.go = { fx: m.x, fy: m.y, fz: m.z, t0: t, hops: [{ x, y, dur: 160, lift: 0 }], i: 0, quiet: true }; } const to = m.turn ? m.turn.to : m.c; if (to !== colour(v)) { if (S.still || m.turn) { m.a = 0; m.c = colour(v); m.turn = null; } else m.turn = { t0: t, dur: calm ? 420 : 240, ax: .8, to: colour(v), quiet: true }; } } else free.push(m); }
        for (const [k, v] of need) {
          const [x, y] = at(k); let best = -1; free.forEach((m, i) => { if (m.c === colour(v) && (m.k === kind(v) || kinds.length < 3) && (best < 0 || Math.hypot(m.x - x, m.y - y) < Math.hypot(free[best].x - x, free[best].y - y))) best = i; });
          let m; if (best >= 0) { m = free.splice(best, 1)[0]; if (m.k !== kind(v)) Object.assign(m, { k: kind(v), h: high(kind(v)), r: radius(kind(v)) }); if (S.still) { m.x = x; m.y = y; m.go = null; } else m.go = { fx: m.x, fy: m.y, fz: m.z, t0: t, hops: [{ x, y, dur: fast ? 150 : calm ? 560 : 280, lift: fast ? 0 : 14 }], i: 0, quiet: true }; m.turn = null; m.come = null; m.cell = k; }
          else { m = born(v, x, y); if (!m) continue; m.cell = k; if (S.still || fast) m.s = 1; else m.come = { t0: t + (prev && !calm ? 0 : Math.hypot(x, y)*.9), dur: prev && !calm ? 220 : 380, drop: prev && !calm ? 0 : 26 }; }
        }
        for (const m of free) drop(m, t);
      }
      if (moved) markT = end;
      if (moved) alarm = g.alarm >= 0 && g.win == null && !calm && !fast && !S.still ? { cell: g.alarm, from: end + 120, till: end + 120 + 1040*4, beat: 0 } : null;
      if (g.fell >= 0) { if (!prev || !(prev.fell >= 0)) fell = moved && !calm && !fast && !S.still ? end + 60 : -1e9; } else fell = 0;
      if (one && o.chain && g.win !== 0 && g.win !== 1) {
        const to = L.path[L.path.length - 1], c = colour(g.b[to]), far = new Map([[to, 0]]), list = [to]; for (const k of list) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const a = k % n + x, b = Math.floor(k/n) + y, q = b*n + a; if (a >= 0 && b >= 0 && a < n && b < n && g.b[q] >= 0 && colour(g.b[q]) === c && !far.has(q)) { far.set(q, far.get(k) + 1); list.push(q); } }
        if (list.length > 1) for (const m of all) if (far.has(m.cell)) m.run = end - 30 + far.get(m.cell)*70;
      }
      if (g.win === 0 || g.win === 1) { if (!prev || prev.win !== g.win) { winT = end; for (const m of all) m.hop = m.cell >= 0 && colour(g.b[m.cell]) === g.win ? end + 330 + Math.hypot(m.x, m.y)*1.3 : 0; } } else winT = 0;
      const lead = g.held >= 0 ? g.held : -1, gone = new Set(g.gone || []), able = new Set(g.able || []);
      for (const m of all) { const c = m.cell, on = c >= 0; m.wup = on && c === g.sel ? 1 : 0; m.to = on && c === g.sel && lead >= 0 ? at(lead) : null; m.wrim = on && c === g.warn ? 1.25 : on && c === g.sel ? .75 : on && able.has(c) ? g.only ? 1 : .42 : 0; m.rc = on && c === g.warn ? 1 - m.c : m.c; m.wsolid = on && gone.has(c) ? .3 : 1; m.dim = on && c === g.dimmed ? g.dim : on && g.only && !able.has(c) ? .42 : 1; m.fell = on && c === g.fell; }
      const dots = new Set(g.dots || []), hits = new Set(g.hits || []), put = (k, a, rim, c) => { if (k == null || k < 0) return; const q = tile[spot(k)]; q.want = a; q.wrim = rim; q.c = c; };
      for (const q of tile) { q.want = q.wrim = 0; q.wdot = 0; q.wait = one ? markT + 60 : 0; }
      // a way out: a beam of light runs along it from the one who may take it, and stays while it is open. g.beams: [[from, last square]]
      for (const q of beams) q.want = 0;
      for (const [f, e] of g.beams || []) { let q = beams.find(q => q.f === f && q.e === e); if (!q) { const [x, y] = at(f), [u, v] = at(e), d = Math.hypot(u - x, v - y) || 1; q = { f, e, x, y, dx: (u - x)/d, dy: (v - y)/d, len: d + PITCH*.5 + 40, a: 0, head: 0, t0: calm || fast || S.still ? t - 5000 : markT + 40 }; if (beams.length >= 6) beams.shift(); beams.push(q); } q.want = 1; q.c = g.wayc; }
      const mover = L ? colour(g.b[L.path[L.path.length - 1]] ?? 0) : 0; if (L) { L.path.forEach((k, i) => put(k, i === L.path.length - 1 ? .13 : .06, i === L.path.length - 1 ? 1 : .5, mover)); }
      if (g.sel >= 0) put(lead >= 0 ? lead : g.sel, .14, 1.6, g.turn);
      for (const k of dots) { const q = tile[spot(k)]; q.wdot = k === g.hot ? 0 : 1; q.ring = 0; q.dc = g.turn; } for (const k of hits) { const q = tile[spot(k)]; q.wdot = 1; q.ring = 1; q.dc = g.turn; }
      if (g.hot >= 0) put(g.hot, .2, 2, g.turn);
    }
    const clear = (r, h, a) => r*Math.abs(Math.sin(a)) + h*Math.abs(Math.cos(a)) - h, ease = u => u < .5 ? 4*u*u*u : 1 - Math.pow(-2*u + 2, 3)/2;
    function step(t, dt, S) {
      const side = S.side, low = (hi, lo) => W && !W.above ? hi : hi + (lo - hi)*side; let busy = false; const go = (v, to, ms = 80) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
      for (const m of all) {
        if (m.cell < 0 && !m.out) continue;
        if (m.later && (t >= m.later.at || S.still)) { const { at: _, ...q } = m.later; m.later = null; m.k = q.k; m.wantH = q.h; m.wantR = q.r; }
        if (m.wantH) { m.h = go(m.h, m.wantH, 120); m.r = go(m.r, m.wantR, 120); if (m.h === m.wantH && m.r === m.wantR) m.wantH = 0; }
        const drag = st?.drag && m.cell >= 0 && st.drag.s === m.cell ? st.drag : null;
        if (m.out) {                                         // taken
          const o = m.out, q = t - o.t0, u = q/(o.to ? 400 : 230), v = Math.min(1, u); busy = true;
          if (u >= 0 && !o.asked) { o.asked = true; if (S.ontake?.(m.x, m.y)) { if (o.hit) S.onland?.('hit', 0); if (o.hit && !W?.slam) { struck = performance.now(); puff(t, m.x, m.y, true); } m.out = null; m.s = m.z = m.a = 0; continue; } }      // it flies off to who took it (stage.js)
          if (u > 0 && o.to) {                               // struck: over to the groove, up on its edge, and down like a coin into a slot
            if (!o.said) { o.said = true; if (o.hit) S.onland?.('hit', 0); } const e = PITCH*.5*(1 - Math.pow(1 - Math.min(1, q/160), 3)), d = Math.max(0, (v - .32)/.68);
            m.a = 1.42*(1 - Math.pow(1 - Math.min(1, q/230), 1.7)); m.ax = Math.atan2(o.to.u, -o.to.v); m.x = o.x + o.to.u*e; m.y = o.y + o.to.v*e; m.z = clear(m.r, m.h, m.a) - 2*(m.r + m.h)*Math.pow(d, 1.7); if (d > .3 && !o.down) { o.down = true; S.onland?.('tray', 0); }
          } else if (u > 0) { m.z = -(2*m.h + 1)*v*v*(3 - 2*v); m.s = 1 - .22*v; }      // it goes down into the stone
          if (u >= 1 || S.still) { m.out = null; m.s = m.z = m.a = 0; } continue;
        }
        m.nx = m.ny = 0; if (m.nudge) { const v = (t - m.nudge.t0)/280; busy = true; if (v >= 1 || S.still) m.nudge = null; else if (v > 0) { const p = PITCH*.11*Math.sin(Math.PI*Math.pow(v, .7)); m.nx = m.nudge.u*p; m.ny = m.nudge.v*p; } }
        if (m.come) {
          const u = Math.max(0, Math.min(1, (t - m.come.t0)/m.come.dur)); busy = true; if (m.come.drop) { m.s = Math.min(1, u*2.4); m.z = low(m.come.drop, Math.min(18, m.come.drop))*(1 - u*u); } else { m.s = 1; m.z = -(2*m.h + 1)*(1 - u)*(1 - u); if (t < m.come.t0) m.s = 0; }
          if (u >= 1 || S.still) { m.come = null; m.z = 0; m.s = 1; }
        } else if (m.go) {
          const g = m.go; busy = true; let h = g.hops[g.i], u = (t - g.t0)/h.dur;
          while (u >= 1 && g.i < g.hops.length - 1) { land(m, h, g, S); g.fx = h.x; g.fy = h.y; g.fz = 0; g.t0 += h.dur; h = g.hops[++g.i]; u = (t - g.t0)/h.dur; }
          const v = Math.max(0, Math.min(1, u)), flat = h.lift < 10, hit = h.run?.(Math.max(0, t - g.t0)), e = hit ? hit[0] : flat ? 1 - Math.pow(1 - Math.pow(v, 1.5), 2.6) : ease(Math.min(1, v/.94)); m.s = 1; m.x = g.fx + (h.x - g.fx)*e; m.y = g.fy + (h.y - g.fy)*e; m.z = g.fz*(1 - v) + (hit ? hit[1] : low(h.lift, Math.min(h.lift, 20))*Math.sin(Math.PI*Math.pow(v, .9)));
          if (h.slam) { const a = Math.min(1, v/.62), e2 = 1 - Math.pow(1 - a, 2.2), f = Math.max(0, (v - .72)/.28), c = 1 - Math.pow(1 - Math.min(1, v/.8), 2); m.x = g.fx + (h.x - g.fx)*c; m.y = g.fy + (h.y - g.fy)*c; m.z = h.lift*e2*(1 - f*f*f); }      // up, it hangs over the square, and comes down
          if (u >= 1 || S.still) { land(m, h, g, S); m.go = null; m.x = h.x; m.y = h.y; m.z = 0; }
        } else {
          const [x, y] = m.to || at(m.cell); m.s = go(m.s, 1); m.up = go(m.up, drag ? 1.7 : m.wup || 0); m.x = go(m.x, drag ? drag.x : x, drag ? 28 : 80); m.y = go(m.y, drag ? drag.y : y, drag ? 28 : 80); m.z = m.up*low(9, 5);
          if (m.hop) { const v = (t - m.hop)/420; busy = true; if (v >= 1 || S.still) m.hop = 0; else if (v > 0) m.z += Math.sin(Math.PI*v)*low(24, 6); }
        }
        if (m.go) m.up = 0;
        if (m.turn) { const v = (t - m.turn.t0)/m.turn.dur; busy = true; if (v >= 1 || S.still) { m.c = m.turn.to; m.a = 0; m.turn = null; m.z = 0; } else if (v > 0) { const e = 1 - Math.pow(1 - Math.pow(v, 1.5), 2.4); if (!m.turn.said) { m.turn.said = true; if (!m.turn.quiet) S.onland?.('turn', m.turn.i + 1); } m.ax = m.turn.ax; m.a = Math.PI*e; m.z = Math.max(clear(m.r, m.h, m.a) + 1, low(30, 0)*Math.sin(Math.PI*v)); } }
        m.lit = 0; if (m.run) { const v = (t - m.run)/600; busy = true; if (v >= 1 || S.still) m.run = 0; else if (v > 0) m.lit = v < .18 ? v/.18 : Math.pow(1 - (v - .18)/.82, 1.7); }
        const w = st?.win, on = winT && t >= winT; if (winT && !on) busy = true; m.glow = go(m.glow, st?.quit === m.c ? .35 : !on ? m.fell ? .8 : m.dim ?? 1 : w === m.c ? 1.6 : .25, 260); m.rim = go(m.rim, t < markT ? 0 : m.wrim || 0, 90); if (m.wrim && t < markT) busy = true; m.solid = go(m.solid, m.wsolid ?? 1, 120);
      }
      if (alarm && t < alarm.till) { busy = true; if (t >= alarm.from && Math.floor((t - alarm.from)/1040) >= alarm.beat && alarm.beat < 3) { alarm.beat++; S.onland?.('beat', 0); } } else alarm = null;
      if (fell > 0 && t < fell + 1100) busy = true;
      for (const q of beams) { if (q.want && t < q.t0 + 7000) busy = true; if (t < q.t0) { if (!q.want) q.a = 0; continue; } q.a = go(q.a, q.want, q.want ? 60 : 150); const u = Math.min(1, (t - q.t0)/(200 + q.len*1.3)); q.head = q.len*(S.still ? 1 : 1 - Math.pow(1 - u, 2.2)); q.run = S.still ? 0 : Math.min(7000, t - q.t0)/1000; q.run -= Math.max(0, q.run - 5)*Math.max(0, q.run - 5)/4; }      // the streaks slow down and rest
      beams = beams.filter(q => q.want || q.a > .01);
      if (bits.length) { busy = true; const q = Math.min(dt, 50)/1000; bits = bits.filter(b => t < b.t0 + b.life); for (const b of bits) { const f = Math.exp(-b.drag*q); b.vx *= f; b.vy *= f; b.vz = b.vz*f - b.fall*q; b.x += b.vx*q; b.y += b.vy*q; b.z = Math.max(1, b.z + b.vz*q); } }
      for (const q of tile) { const late = t < q.wait; if (late) busy = true; q.a = go(q.a, q.want, 110); q.rim = go(q.rim, q.wrim, 110); q.dot = go(q.dot, late ? 0 : q.wdot, 90); if (q.dot > .01 && (q.wdot || !q.want) && q.dc !== undefined) q.c = q.dc; }
      return busy;
    }
    function land(m, h, g, S) { if (g.quiet || h.said) return; h.said = true; const hard = !!(h.run || h.slam); S.ring({ x: h.x, y: h.y, c: m.c, size: PITCH*(hard ? 3.4 : 2.6), amp: hard ? .6 : .42, dur: 720 }); S.onland?.(W?.land || 'put', m.cell); if (hard) struck = performance.now(); puff(g.t0 + h.dur, h.x, h.y, hard); }
    const pulse = (t, from) => { const a = (t - from)/1040*2*Math.PI; return t < from ? 0 : .62*Math.pow(Math.max(0, Math.sin(a)), 3) + .38*Math.pow(Math.max(0, Math.sin(a - 1.1)), 5); };
    function fill(data, clock) {
      data.fill(0); let top = 2*H0 + 1; const face = m => o.face === 'side' || st?.across ? (m.c ? -1 : 1)*(st?.flip ? -1 : 1) : o.face === 'view' && st?.flip ? -1 : 1;
      all.forEach((m, i) => { if (m.s < .01 || (m.cell < 0 && !m.out)) return; let glow = m.glow, rim = m.rim, r = m.r; if (alarm && m.cell === alarm.cell && clock < alarm.till) { const p = pulse(clock, alarm.from); glow += .75*p; rim += 1.1*p; r *= 1 + .07*p; }
        if (m.fell && fell) { const v = Math.max(0, Math.min(1, (clock - fell)/1000)), e = v < 1 && clock > fell ? Math.max(0, Math.sin(v*v*22 + 1.5))*(1 - v) : 0; glow = (m.glow*(1 - v) + .1*v) + 1.1*e; rim *= 1 - v; }      // it flares, flickers and goes out
        data.set([m.x + m.nx, m.y + m.ny, m.z, m.s], i*4); data.set([m.c, glow, m.k, face(m)], (COLS + i)*4); data.set([m.a, m.ax, m.h, r], (2*COLS + i)*4); data.set([m.solid, Math.max(rim, m.lit*.9), m.lit*.9 > rim ? m.c : m.rc || 0, 0], (4*COLS + i)*4); top = Math.max(top, m.z + m.h + Math.max(m.h, Math.abs(Math.sin(m.a))*m.r + m.h) + 1); });
      tile.forEach((q, k) => data.set([q.a, q.rim, q.c, q.dot > .01 ? q.dot + 2*q.ring : 0], (3*COLS + k)*4));
      beams.forEach((q, k) => { data.set([q.x, q.y, q.dx, q.dy], (BEAM + k)*4); data.set([q.head, q.a, q.c, q.run || 0], (COLS + BEAM + k)*4); });
      bits.forEach((b, i) => { const u = Math.max(0, Math.min(1, (clock - b.t0)/b.life)); data.set([b.x, b.y, b.z, b.r0 + (b.r1 - b.r0)*u], (BIT + i)*4); data.set([b.a*(1 - u)*(1 - u), 0], (COLS + BIT + i)*4); }); data[(BIT + 10)*4] = bits.length;
      return top;
    }
    const boxes = (d, put) => { for (let i = 0; i < MAX; i++) if (d[i*4 + 3] >= .01) { const a = Math.abs(Math.sin(d[(2*COLS + i)*4])), R = d[(2*COLS + i)*4 + 3], H = d[(2*COLS + i)*4 + 2], z = d[i*4 + 2]; put(i % 32, d[i*4], d[i*4 + 1], R + 1, z - a*R, z + 2*H + a*R); } };
    function reach(a, b, add) {
      const differ = (i, r) => { for (let k = (r*COLS + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
      for (let i = 0; i < MAX; i++) if (differ(i, 0) || differ(i, 1) || differ(i, 2) || differ(i, 4)) for (const d of [a, b]) if (d[i*4 + 3] >= .01) add(d[i*4], d[i*4 + 1], 122, d[i*4 + 2] + 2*d[(2*COLS + i)*4 + 2] + R0);
      for (let k = BEAM; k < BIT; k++) if (differ(k, 0) || differ(k, 1)) for (const d of [a, b]) if (d[(COLS + k)*4 + 1] > .004) for (let u = 0; u <= d[(COLS + k)*4] + 40; u += 60) add(d[k*4] + d[k*4 + 2]*u, d[k*4 + 1] + d[k*4 + 3]*u, 74, 2*H0);
      for (let k = BIT; k < BIT + 10; k++) if (differ(k, 0) || differ(k, 1)) for (const d of [a, b]) if (d[(COLS + k)*4] > .002) add(d[k*4], d[k*4 + 1], d[k*4 + 3]*7, d[k*4 + 2] + d[k*4 + 3]*7);
      for (let k = 0; k < N; k++) if (differ(k, 3)) add(((k % n) - (n - 1)/2)*PITCH, (Math.floor(k/n) - (n - 1)/2)*PITCH, a[(3*COLS + k)*4 + 3] === b[(3*COLS + k)*4 + 3] ? PITCH/2 + 2 : PITCH*2, 2*H0);
    }
    const art = { glsl: { both, view, grid: true }, n: COLS, rows: 5, loose: { n: MAX, get r() { return R0; }, get most() { return PITCH*.11; }, carry: true, set(d, i, x, y) { const v = Math.hypot(x, y), p = i*4, q = (2*COLS + i)*4; d[p] += x; d[p + 1] += y; if (v > .05 && Math.abs(Math.sin(d[q])) < .02) { d[p + 2] += v*.35; d[q] += v*.022; d[q + 1] = Math.atan2(-x, y); } } }, apply, step, fill, boxes, reach, atlas, ...(o.sizes ? { grid: () => [n, PITCH, TH] } : {}), pace: o.pace || 1050, lobby: { roll: -.5, ...o.lobby } };
    if (W) Object.assign(art, { sky: { frag: W.sky.frag, mood: () => W.sky.mood(st, performance.now() - struck) } }); if (W && !W.above) Object.assign(art, { play: { tilt: .28, zoom: .98, small: .97, H: 1500, y: .49 }, end: { tilt: .84, roll: .2 }, pick(a, d) { const t = (4 - a[2])/d[2]; return { x: a[0] + d[0]*t, y: a[1] + d[1]*t }; } });

    // ---------- the flat board, the pictures, the hand ----------
    const svg = k => at(k).map(v => +(v + HALF).toFixed(2)), R = +(R0*1.02).toFixed(1), name = o.name || (k => LET[k % n] + (n - Math.floor(k/n))), odd = k => (k % n + Math.floor(k/n)) & 1;
    const point = p => { const c = Math.floor(p.x*sg/PITCH + n/2), r = Math.floor(p.y*sg/PITCH + n/2); return c < 0 || r < 0 || c >= n || r >= n ? -1 : r*n + c; };
    const sign = (k, c, w, up) => { const d = glyphs[k]; return !d ? '' : typeof d === 'string' ? `<path class="gl c${c}" fill-rule="evenodd" d="${d}" transform="${up < 0 ? 'rotate(180) ' : ''}scale(${(w/100).toFixed(4)}) translate(-50 -50)"/>` : o.draw ? `<g class="gl c${c}" transform="${up < 0 ? 'rotate(180) ' : ''}scale(${(w/100).toFixed(4)}) translate(-50 -50)">${o.draw(k, c)}</g>` : ''; };
    const letters = (() => { let s = ''; for (let i = 0; i < n; i++) { const k = sg < 0 ? (n - 1 - i) : (n - 1)*n + i, q = sg < 0 ? N - 1 - i*n : i*n, nm = name(k), nq = name(q), x = HALF + (i - (n - 1)/2)*PITCH; if (o.numbers) continue; s += `<text x="${x.toFixed(1)}" y="521.500">${nm[0]}</text><text x="5" y="${(x + 4).toFixed(1)}">${nq.slice(1)}</text>`; } return s; })();
    function flat(g) {
      const w = PITCH*.93, last = g.last ? g.last.path[g.last.path.length - 1] : -1, been = new Set(g.last ? g.last.path : []), gone = new Set(g.gone || []), C = (k, r, cls) => { const [x, y] = svg(k); return `<circle class="${cls}" cx="${x}" cy="${y}" r="${r.toFixed(1)}"/>`; }; let s = '<rect class="bed" x="4" y="4" width="516" height="516" rx="16"/>';
      for (let k = 0; k < N; k++) { const [x, y] = svg(k), c = last >= 0 && g.b[last] >= 0 ? colour(g.b[last]) : 0; s += `<rect class="${k === g.hot ? `was c${g.turn}` : been.has(k) ? `was c${c}` : 'cell' + (o.plain?.(k) ?? odd(k) ? ' odd' : '')}" x="${(x - w/2).toFixed(1)}" y="${(y - w/2).toFixed(1)}" width="${w.toFixed(1)}" height="${w.toFixed(1)}" rx="6"/>`; if (o.mark) s += o.mark(k, x, y, PITCH); }
      for (let k = 0; k < N; k++) {
        const v = g.b[k]; if (v < 0) continue; const c = colour(v), drag = g.drag && g.drag.s === k ? g.drag : null, [x, y] = drag ? [drag.x + HALF, drag.y + HALF] : svg(k === g.sel && g.held >= 0 ? g.held : k), r = R*(kinds[kind(v)]?.r ?? 1), up = o.face === 'side' || g.across ? (c ? -1 : 1)*(g.flip ? -1 : 1) : g.flip && o.face === 'view' ? -1 : 1;
        s += `<g data-p="${v},${x},${y}"${gone.has(k) || (g.win >= 0 && g.win != null && c !== g.win) ? ' opacity=".35"' : ''}><g transform="translate(${x} ${y})">${o.bare ? '' : `<circle class="pc c${c}" data-p2 r="${r.toFixed(1)}"/><circle class="rim c${c}" r="${(r - 1.2).toFixed(1)}"/>`}${!o.bare && (kinds[kind(v)]?.h ?? 1) > 1.4 ? `<circle class="rim c${c}" r="${(r*.8).toFixed(1)}"/>` : ''}${sign(kind(v), c, r*2*SIZE, up)}${k === g.sel || k === g.warn ? `<circle class="pick" r="${(r + 1).toFixed(1)}"/>` : ''}</g></g>`;
      }
      for (const k of g.dots || []) if (k !== g.hot) s += C(k, PITCH*.11, `can c${g.turn}`); for (const k of g.hits || []) s += C(k, PITCH*.43, `rim c${g.turn}`); for (const k of g.able || []) if (k !== g.sel) s += C(k, R + 1.5, `rim c${g.turn}`);
      return s;
    }
    function picture(b, S, flip) {      // the end of a game, small; b as in the state
      const u = S/(n + .3), e = (u*.93).toFixed(1); let sq = '', p = ''; const pos = k => { const [x, y] = at(k), f = flip ? -1 : 1; return [S/2 + f*x/PITCH*u, S/2 + f*y/PITCH*u]; };
      for (let k = 0; k < N; k++) { const [x, y] = pos(k), v = b[k]; sq += `<rect class="sq${o.plain?.(k) ?? odd(k) ? ' odd' : ''}" x="${(x - e/2).toFixed(1)}" y="${(y - e/2).toFixed(1)}" width="${e}" height="${e}" rx="1.500"/>`; if (v >= 0) { const r = u*.4*(kinds[kind(v)]?.r ?? 1); p += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${o.bare ? '' : `<circle class="pc c${colour(v)}" r="${r.toFixed(1)}"/>`}${sign(kind(v), colour(v), r*2*SIZE, o.face === 'side' ? (colour(v) ? -1 : 1) : 1)}</g>`; } }
      return { under: sq, over: `<g class="pcs">${p}</g>` };
    }
    const say = path => { const p = path.map(at).map(q => W && StageScene.leans ? StageScene.spot(...q, 8) : q); return { at: [[...p[p.length - 1], PITCH]], ways: p.slice(1).map((q, i) => [...p[i], ...q]) }; };
    // Tap a piece and a light, or drag the piece there. A turn that goes on (a chain of jumps) is made square by square; 무르기 takes the last one back
    function hand(api, rules) {
      let path = [], held = null, drag = null, hot = -1, wait = false; const s = () => api.state, ways = () => path.length ? rules.to(s(), path) : new Map(), tip = () => path[path.length - 1], reset = () => { path = []; held = drag = null; hot = -1; wait = false; };
      function take(k) {
        const m = ways().get(k); if (m === undefined) return false; hot = -1;
        if (m === null) { path = [...path, k]; drag = null; api.sound('put'); return true; }
        const run = code => { wait = false; if (!api.play(code)) { reset(); api.bad(); } };
        if (Array.isArray(m)) { wait = true; drag = null; rules.choose(m, k, code => { if (code == null) reset(); else run(code); Stage.draw(); }); return true; }
        run(m); return true;
      }
      return {
        down(p) {
          if (wait) return; const k = point(p), can = rules.from(s()); held = null; if (k < 0) return; if (path.length && ways().has(k)) { hot = k; return; }
          if (path.length > 1) { if (k === tip()) held = { x: p.x, y: p.y, had: false }; return; }
          if (can.includes(k)) { held = { x: p.x, y: p.y, had: path[0] === k }; path = [k]; hot = -1; api.sound('pick'); }
        },
        move(p, pressed) {
          if (wait) return false; const k = point(p), was = hot, W = ways(); hot = W.has(k) ? k : -1;
          if (pressed && held) { if (!drag && Math.hypot(p.x - held.x, p.y - held.y) < 9) return was !== hot; held.moved = true; drag = { s: path[0], x: p.x, y: p.y }; return true; }
          return was !== hot;
        },
        up(p) {
          if (wait) return; const k = point(p), h = held; held = null;
          if (h && h.moved) { if (!take(k)) { drag = null; hot = -1; if (k !== tip()) api.bad(); } }
          else if (h) { if (h.had) path = []; }
          else if (!take(k)) { const why = k >= 0 && rules.why?.(s(), k); if (path.length < 2) path = []; if (why) { api.bad(); Stage.say(why); } }
          if (p.touch) hot = -1;
        },
        leave() { hot = -1; drag = null; held = null; }, clear: reset, half: () => path.length > 1, back() { if (path.length < 2) return false; path = path.slice(0, -1); return true; },
        hint: () => path.length > 1 ? '이어서 더 잡아야 해요' : '',
        ui: () => { const to = wait ? [] : [...ways().keys()]; return { sel: path.length ? path[0] : -1, path, held: path.length > 1 ? tip() : -1, drag, to, hot }; },
      };
    }
    return { art, at, point, name, PITCH, coords: letters, flat, picture, say, hand };
  }
  window.MenScene = { make };
})();
