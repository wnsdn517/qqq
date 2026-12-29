// What stands on the Quoridor table (see stage-scene.js): stone tiles with grooves, walls that rise out of them and two pawns
// that give off light. The walls block that light, so a glance shows what they close off.
//   state: {pawns: [{r,c},{r,c}], h: [][], v: [][], flip, colors: [0|1,0|1], lead: how the first pawn stands 0..1, winner: seat | null,
//           n: cells a side (9), goals: per pawn where it has to get, a rectangle [x0, y0, x1, y1] on the table (-255..255; a line at the edge, or a cell); up to four pawns, colours 5 and 6 for the third and fourth
//           last: the wall just placed {r,c,o,color}, tiles: lit cells [{r,c,color: 0|1|'good',a,rim}], own: {'r,cH': colour}: walls that show who built them}
//   QuoridorScene.show(walls)          previews as see-through walls: [{r, c, o, kind: 'stone' | 'bad' (it shakes) | 'no' | 'good' | 0 | 1 (a player's colour), a: opacity}]
//   QuoridorScene.of(players)          the table for that many: it has more lights for three and four (one shader each, so two players pay nothing for it)
//   QuoridorScene.foe(0..1)            how bright the opponent's light burns in the lobby
//   QuoridorScene.onpawn = f(seat, x, y, z)   where a pawn is, every frame it moves
(() => {
  'use strict';
  const HALF = 262, MAXW = 24, FALL = 560, DROP = 120;      // a wall is lowered for this long (ms) from this height
  const make = NP => {
  const both = `
#define NC uGrid.x
#define PITCH uGrid.y
#define TH uGrid.z
const int NP = ${NP};
/*GRID*/
// D(i, 0..2) = wall i: its rectangle | top, underside, how much glass, how solid | glint along its edge (< 0: none), its colour while falling, how much of its owner's colour it shows, owner
// row 5: 0..3 the pawns (x y z light), 4..7 their colours, 8..11 where they have to get
// row 3: 4 5 the ways they came, 6 7 colour and strength of those, 8 9 outlines of the last walls, 10 11 colour and strength of those, 12 how many walls
// row 4: 0..5 lit tiles (x y strength rim), 6..11 their colours, 12..14 previews, 15..17 colour and opacity of those
float tone(vec2 id){ return 0.; }
int walls(){ return int(D(12, 3).x + .5); }
// how much of an orb (a disc of light, radius R) a point of the table sees past the walls standing on it
float seen(vec2 P, vec2 L, int n){
  vec2 D2 = L - P; float d = length(D2); if (d < 1.) return 1.;
  vec2 u = D2/d, v = vec2(-u.y, u.x); float occ = 0.; const float R = 8.;
  for (int i = 0; i < n; i++) {
    vec4 w = D(i, 0); vec2 c = (w.xy + w.zw)*.5, h = (w.zw - w.xy)*.5; if (abs(dot(c - P, v)) > h.x + h.y + 12.) continue;
    vec4 X = D(i, 1); if (X.x < 2. || X.y > 12.) continue;
    vec2 ax = h.x > h.y ? vec2(h.x - 1., 0) : vec2(0, h.y - 1.), A = c - ax - P, B = c + ax - P;
    float a = dot(A, u), b = dot(B, u), p = dot(A, v), q = dot(B, v);
    if (max(a, b) < .5 || min(a, b) > d) continue;
    if (a < .5) { p = mix(p, q, (.5 - a)/(b - a)); a = .5; } else if (b < .5) { q = mix(q, p, (.5 - b)/(a - b)); b = .5; }
    if (a > d) { p = mix(p, q, (d - a)/(b - a)); a = d; } else if (b > d) { q = mix(q, p, (d - b)/(a - b)); b = d; }
    float ka = d/a, kb = d/b, lo = min((p - 3.)*ka, (q - 3.)*kb), hi = max((p + 3.)*ka, (q + 3.)*kb);
    occ += max(0., min(hi, R) - max(lo, -R))/(2.*R)*smoothstep(2., 14., X.x);
  }
  return clamp(1. - occ, 0., 1.);
}
float orbAt(vec4 o, vec3 P, vec3 N, float wrap){ vec3 q = o.xyz + vec3(0, 0, 26.) - P; float d2 = dot(q, q); return o.w*max(mix(dot(N, q)/sqrt(d2), 1., wrap), 0.)/(1. + d2/8200.); }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); float out1 = slabSd(p); int n = walls();
  for (int k = 0; k < 2; k++) {
    vec4 q = D(k, 5); if (q.w < .01) continue; float e;
    if (out1 > 0.) { vec3 to = q.xyz - vec3(p, -SLAB); e = q.w/(1. + dot(to, to)/26000.)*(1. - exp(-out1/50.))*.77; }
    else { e = orbAt(q, vec3(p, 0.), vec3(0, 0, 1), .12); if (e > .004) e *= seen(p, q.xy, n); }
    s[D(4 + k, 5).x > .5 ? 1 : 0] += e;
  }
  if (out1 > 0.) return s;
  // the lamp above the board: soft shadows of the walls, and the darkening where they meet the stone
  for (int i = 0; i < n; i++) {
    vec4 X = D(i, 1); if (X.x < 1.) continue;
    float up = max(X.y, 0.); vec2 dn = -uKey.xy/uKey.z; vec4 w = D(i, 0); vec2 c = (w.xy + w.zw)*.5, h = (w.zw - w.xy)*.5, off = dn*(X.x - up), q = p - c - dn*up;
    float t = clamp(h.x > h.y ? q.y/off.y : q.x/off.x, 0., 1.), b = mix(1.2, 6., t) + up*.07;   // how far down the wall the shadow's edge comes from: measured across it, so it runs along its whole length
    s.z *= mix(.25 + .5*min(up/300., 1.), 1., smoothstep(-b, b, box2(q - t*off, h, 2.)));
    if (up < 4.) s.w *= 1. - .34*exp(-max(box2(q, h, 2.), 0.)/6.);
  }
  return s;
}
`;
  const view = `
float gOrb = -1.;
vec3 ink(float k){ return k < .5 ? uPal[0] : k < 1.5 ? uPal[1] : k < 2.5 ? vec3(.06, .62, .20) : k < 3.5 ? vec3(.80, .10, .16) : k < 4.5 ? cWall : k < 5.5 ? vec3(.07, .58, .27) : vec3(.48, .17, .92); }
vec3 orbInk(int k){ return ink(D(4 + k, 5).x); }
// the third and fourth light: the map of light has room for two colours, so these two fall on the stone without shadows
vec3 more(vec3 P, vec3 N, float wrap){ vec3 s = vec3(0.); for (int k = 2; k < NP; k++) s += orbInk(k)*orbAt(D(k, 5), P, N, wrap)*.7; return s; }
void pieces(vec3 ro, vec3 rd, inout Hit h){
  vec3 inv = 1./rd; uint all = near();
  while (all != 0u) {
    int i = low(all); vec4 X = D(i, 1); if (X.x < -GD + .5) continue; vec4 w = D(i, 0);
    vec3 a = (vec3(w.xy, max(-GD, X.y)) - ro)*inv, b = (vec3(w.zw, X.x) - ro)*inv, lo = min(a, b), hi = max(a, b);
    float t = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z);
    if (t < f && t > 0. && t < h.t) { h.t = t; h.m = 31; h.a.x = float(i); h.n = -sign(rd)*(lo.x > lo.y && lo.x > lo.z ? vec3(1,0,0) : lo.y > lo.z ? vec3(0,1,0) : vec3(0,0,1)); }
  }
  for (int k = 0; k < NP; k++) {
    vec3 c = D(k, 5).xyz, q = ro - c; float b = dot(q, rd), e = b*b - dot(q, q) + 225.;
    if (e > 0. && -b - sqrt(e) < h.t) { h.t = -b - sqrt(e); h.m = 32; h.a.x = float(k); h.n = (ro + rd*h.t - c)/15.; }
  }
}
vec3 mirror(vec3 P, vec3 rd, vec3 N){
  vec3 R = reflect(rd, N), s = vec3(0.);
  for (int k = 0; k < NP; k++) { vec4 q = D(k, 5); vec3 to = q.xyz - P; float t = max(dot(to, R), 0.), b = length(to - R*t); s += orbInk(k)*q.w*uOn.y*(exp(-b/9.)*1.2 + exp(-b/34.)*.16)*step(1., t); }
  return s;
}
vec3 ground(vec3 P, vec3 rd, int m, vec3 N){
  if (m == 13) return cTile*.42*(amb() + shine(P.xy)*1.6);
  vec2 id, g; float s = tileSd(P.xy, id, g), n = noise(P.xy*.11)*.6 + noise(P.xy*.45)*.3 + noise(P.xy*1.7)*.1; vec4 L = lm(P.xy); vec3 lit = uPal[0]*L.x + uPal[1]*L.y + more(vec3(P.xy, 0.), vec3(0, 0, 1), .12);
  if (m == 14) return cGroove*(.5 + .5*smoothstep(0., 4., s))*(amb()*.8 + cLamp*.45*L.z + lit*mix(1., 3., uDark))*L.w;
  if (m == 11) N = normalize(vec3(g*smoothstep(-4., 0., s)*.75, 1.));
  vec3 base = (m == 11 ? cTile*(1. + (hash(id + 3.) - .5)*.13) : cGroove*1.25)*(.9 + .2*n);
  vec3 col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + lit*mix(1.6, 4.6, uDark)*L.w) + mirror(P, rd, normalize(N + vec3((n - .5)*.03)))*mix(.10, .22, uDark)*L.w;
  for (int k = 0; k < NP; k++) {                           // the goal lines glow at their edge and on the first tiles
    vec4 w = D(8 + k, 5); vec2 h = (w.zw - w.xy)*.5, q = abs(P.xy - (w.xy + w.zw)*.5) - h; float y = length(max(q, 0.)), side = h.x > h.y + 1. ? smoothstep(4., -5., q.x) : h.y > h.x + 1. ? smoothstep(4., -5., q.y) : 1.; vec3 c = orbInk(k);
    col += c*side*(m == 12 ? smoothstep(2.4, 1.2, y)*1.25 : 0.) + c*side*base*exp(-y/17.)*1.5*mix(.35, 1., uDark);
  }
  return col;
}
// what lies on the stone as light: the outline of the last wall, the way of a pawn, lit tiles, rings
vec3 marks(vec3 P, int m){
  vec3 s = vec3(0.); vec2 id, g; float e = tileSd(P.xy, id, g);
  for (int k = 0; k < 2; k++) {
    vec4 c = D(10 + k, 3);                                 // a line on the floor around it, so the wall itself hides what is behind it
    if (c.y > .003 && m != 13) { vec4 w = D(8 + k, 3); float d = box2(P.xy - (w.xy + w.zw)*.5, (w.zw - w.xy)*.5 + 1.6, 3.); s += ink(c.x)*c.y*(smoothstep(1.3, .3, abs(d))*.62 + exp(-max(d, 0.)/10.)*.2)*(m == 14 ? .8 : 1.); }
    c = D(6 + k, 3); if (c.y > .003) { vec4 w = D(4 + k, 3); vec2 to = w.zw - w.xy; float q = clamp(dot(P.xy - w.xy, to)/max(dot(to, to), 1.), 0., 1.), d = length(P.xy - w.xy - to*q); s += ink(c.x)*c.y*exp(-d*d/70.)*(.25 + .75*q); }
  }
  if (m == 11) for (int k = 0; k < 6; k++) { vec4 h = D(k, 4); if (h.z > .002 && max(abs(P.x - h.x), abs(P.y - h.y)) < TH + 3.) s += ink(D(6 + k, 4).x)*h.z*(.42 + h.w*smoothstep(-4.5, -2.5, e)*1.6); }
  return s + waves(P.xy, g, m == 11 ? smoothstep(-3.4, -.4, e) : m == 12 ? .15 : m == 13 ? .9 : .24, m == 11);
}
vec3 wall(vec3 ro, vec3 rd, vec3 P, Hit h){
  int i = int(h.a.x + .5); vec4 w = D(i, 0), X = D(i, 1), Y = D(i, 2); vec3 N = h.n; vec2 e = min(P.xy - w.xy, w.zw - P.xy);
  float top = N.z, n = noise(P.xy*.23 + P.z*.2), rim = smoothstep(2.4, .4, top > .5 ? min(e.x, e.y) : X.x - P.z), foot = mix(mix(.5, 1., smoothstep(-GD, 15., P.z - max(X.y, -GD) - GD)), 1., top);
  vec3 base = mix(cWall, ink(Y.w)*mix(1., .85, uDark) + mix(.02, .10, uDark), Y.z*.78)*(.93 + .14*n), thru = vec3(0.), lit = top > .5 ? vec3(0.) : more(P, N, .1);
  vec4 L = lm(P.xy + N.xy*4.);
  for (int k = 0; k < 2; k++) {                            // the orbs on its sides, as far as they reach the floor in front of it (over the other walls near its top), and light seeping through the stone
    vec4 q = D(k, 5); q.w *= uOn.y; vec3 c = orbInk(k), to = q.xyz - P; thru += c*q.w/(1. + dot(to, to)/2600.); if (top > .5) continue;
    float all = orbAt(q, vec3(P.xy + N.xy*4., 0.), vec3(0, 0, 1), .12), see = clamp((D(4 + k, 5).x > .5 ? L.y : L.x)/max(all, .002), 0., 1.); lit += c*orbAt(q, P, N, .1)*mix(1., see, smoothstep(P.z + 2., P.z + 14., 26.));
  }
  vec3 col = base*(amb()*foot + cLamp*max(dot(N, uKey), 0.)*1.05*foot + (top > .5 ? thru*.75 : lit*mix(1.4, 2.6, uDark) + thru*.3)) + base*rim*(cLamp*.3 + thru*.4), own = ink(Y.y);
  if (X.w*(1. - X.z) < .995) {                             // being lowered: glass in its owner's colour turning into stone; roughly the stone below is seen through it
    vec3 A = ro + rd*(-ro.z/rd.z); vec2 id, g; vec3 under = mix(cGroove*.55, cTile, smoothstep(.6, -.6, min(tileSd(A.xy, id, g), rimSd(A.xy))))*(amb()*1.1 + cLamp*.8 + shine(A.xy)*mix(1.6, 4.6, uDark));
    col = mix(col, own*(.34 + rim*1.5) + rim*.25, X.z); col = mix(under, col, X.w*mix(1., .62 + .38*rim, X.z));
  }
  if (Y.x >= 0.) {                                         // a glint runs along its top edge from the middle to both ends
    vec2 h2 = (w.zw - w.xy)*.5, m2 = P.xy - (w.xy + w.zw)*.5; float along = h2.x > h2.y ? abs(m2.x)/h2.x : abs(m2.y)/h2.y;
    col += (vec3(1., .98, .96)*.9 + own*.5)*exp(-pow((along - Y.x*2.1)*4.5, 2.))*(rim*1.5 + top*.35)*smoothstep(1., .75, Y.x);
  }
  return col;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n, col, inv = 1./rd;
  if (h.m == 32) {
    int k = int(h.a.x + .5); gOrb = h.a.x; float f = max(dot(N, -rd), 0.), on = clamp(D(k, 5).w*uOn.y*1.3, .12, 1.); vec3 c = orbInk(k);
    col = (c*(.75 + 1.7*f*f) + vec3(1., .985, .97)*pow(f, 7.)*.85)*on + c*.08 + pow(max(dot(reflect(rd, N), uKey), 0.), 90.)*.5;
  } else col = h.m == 31 ? wall(ro, rd, P, h) : ground(P, rd, h.m, N) + marks(P, h.m);
  for (int k = 0; k < 3; k++) {                            // previews: walls of coloured glass, hidden by whatever stands in front of them
    vec4 c = D(15 + k, 4); if (c.y < .01) continue; vec4 w = D(12 + k, 4);
    vec3 a = (vec3(w.xy, -GD) - ro)*inv, b = (vec3(w.zw, 26.) - ro)*inv, lo = min(a, b), hi = max(a, b); float t = max(max(lo.x, lo.y), lo.z), f = min(min(hi.x, hi.y), hi.z); if (t >= f || t < 0. || t > h.t) continue;
    vec3 Q = ro + rd*t, q = ink(c.x); vec2 e = min(Q.xy - w.xy, w.zw - Q.xy); bool top = lo.z > lo.x && lo.z > lo.y; float rim = smoothstep(2., .3, top ? min(e.x, e.y) : min(26. - Q.z, max(e.x, e.y)));
    col = mix(col, q*(top ? .95 : .55) + q*rim*.7 + rim*.12, c.y*(.72 + .28*rim));
  }
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.);
  for (int k = 0; k < NP; k++) { vec4 q = D(k, 5); vec3 to = q.xyz - ro; float t = clamp(dot(to, rd), 0., T + 12.), b = length(to - rd*t); s += orbInk(k)*q.w*uOn.y*(exp(-b/15.)*.34 + exp(-b/62.)*.07)*mix(.55, 1., uDark)*(gOrb == float(k) ? .2 : 1.); }
  return s;
}
`;

  const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2, out = t => 1 - Math.pow(1 - t, 3), INK = { good: 2, bad: 3, no: 3, stone: 4 }, ink = k => INK[k] ?? k;
  const walls = new Map(), lit = new Map(), rims = new Map();      // key -> {rect, z, from, to, t0, dur}; tiles and wall outlines, easing in and out
  const orb = Array.from({ length: NP }, () => ({ x: 0, y: 0, z: 17, i: 0, fx: 0, fy: 0, tx: 0, ty: 0, t0: -1e9, dur: 1, ti: 1, hop: 0, set: false }));
  const LINES = [[-244, 255, 244, 255], [-244, -255, 244, -255]];      // the usual goals: the edge across
  let N = 9, STEP = 56, TILE = 48, st = null, foe = .5, ghosts = [], trails = [], badAt = -1e9;
  const cell = v => -248 + v*STEP + TILE/2, slot = w => { const x = -248 + w.c*STEP, y = -248 + w.r*STEP, L = STEP + TILE; return w.o === 'H' ? [x, y + TILE, x + L, y + STEP] : [x + TILE, y, x + STEP, y + L]; };

  function apply(g, calm, t) {
    if ((g.n || 9) !== N) { N = g.n || 9; STEP = 496/(N - 1/7); TILE = STEP*6/7; walls.clear(); lit.clear(); rims.clear(); trails = []; for (const q of orb) q.set = false; }
    st = g; const still = StageScene.still, keep = new Set(), fast = !!g.fast && !still, rise = calm ? 700 : fast ? 170 : 420, fresh = [];
    if (fast) { trails = []; for (const q of orb) if (t < q.t0 + q.dur) q.chase = q.landed = true; for (const w of walls.values()) if (w.fall) { w.fall = false; w.from = Math.min(w.z, 26); w.t0 = t; w.dur = rise; } }      // stepped through quickly: whatever is on its way goes straight to its place
    for (let i = g.pawns.length; i < NP; i++) { orb[i].ti = orb[i].i = 0; orb[i].z = -900; orb[i].set = false; }
    for (const [grid, o] of [[g.h, 'H'], [g.v, 'V']]) for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) if (grid[r][c]) {
      const k = r + ',' + c + o; keep.add(k); let w = walls.get(k); if (!w) walls.set(k, w = { rect: slot({ r, c, o }), z: -8, b: -8, from: -8, to: -8, t0: 0, dur: rise });
      if (w.to !== 26) { fresh.push(w); w.from = w.z; w.to = 26; w.t0 = t; w.dur = still ? 1 : rise; w.fall = false; }
    }
    // one new wall is a move: it falls in from above and lands hard. Many at once (another position) rise out of the floor
    if (fresh.length === 1 && !calm && !fast && !still) {
      const w = fresh[0], seen = ghosts.some(q => q.kind !== 'bad' && q.kind !== 'no' && String(slot(q)) === String(w.rect));     // it was standing there as a preview: it only settles and turns to stone
      w.fall = true; w.landed = false; w.color = g.last ? g.last.color : g.colors[0]; w.drop = seen ? 30 : DROP; w.shown = seen;
    }
    for (const [k, w] of walls) if (!keep.has(k) && w.to === 26) { w.fall = false; w.glint = null; w.from = Math.min(w.z, 26); w.to = -8; w.t0 = t + (calm ? Math.random()*250 : 0); w.dur = still ? 1 : rise*.8; }
    g.pawns.slice(0, NP).forEach((p, i) => {
      const q = orb[i], x = cell(p.c), y = cell(p.r); if (!q.set) { q.x = q.tx = x; q.y = q.ty = y; q.set = true; }
      if (q.tx !== x || q.ty !== y) {
        if (g.wrap && !calm && Math.abs(q.tx - x) > STEP*(N - 2)) q.x = x + Math.sign(x)*STEP;      // out at one side, in again at the other
        q.fx = q.x; q.fy = q.y; q.tx = x; q.ty = y; q.t0 = t; q.dur = still ? 1 : calm ? 900 : 460; q.hop = calm ? 26 : 20; q.landed = calm || fast; q.chase = fast;
        if (!calm && !fast) { trails = trails.filter(z => z.q !== q); trails.push({ x0: q.fx, y0: q.fy, q, t0: t, dur: 950, c: g.colors[i] }); }
      }
      // the side ahead burns brighter; at the end the winner floods the maze and the other light goes out
      const mine = i === 0 ? g.lead ?? .5 : 1 - (g.lead ?? .5); q.ti = g.winner === i ? 2.3 : g.winner != null && g.winner < 4 ? .06 : (.55 + .95*mine)*(NP > 2 && g.turn !== undefined ? g.turn === g.colors[i] ? 1.15 : .72 : 1);
    });
    if (StageScene.at === 'lobby') orb[1].ti *= .6 + .9*foe;
  }
  // lit tiles and the outline of the last wall fade over into the next ones instead of jumping
  function settle(t, dt) {
    const G = StageScene.at === 'play' && st || {}, still = StageScene.still, want = new Map((G.tiles || []).map(q => [q.r + ',' + q.c, q])), k = still ? 1 : 1 - Math.exp(-dt/150); let busy = false;
    for (const [key, q] of want) { const l = lit.get(key) || { r: q.r, c: q.c, a: 0 }; l.to = q.a; l.rim = q.rim || 0; l.col = ink(q.color); lit.set(key, l); }
    for (const [key, l] of lit) { if (!want.has(key)) l.to = 0; const d = l.to - l.a; if (Math.abs(d) > .003) { l.a += d*k; busy = true; } else l.a = l.to; if (!l.a && !l.to) lit.delete(key); }
    const L = G.last, id = L && String(slot(L)), wall = L && walls.get(L.r + ',' + L.c + L.o);
    if (id && !rims.has(id)) rims.set(id, { rect: slot(L), a: 0 }); if (id) rims.get(id).col = L.color;
    for (const [key, m] of rims) { const w = key === id ? wall : null, to = key !== id || w && w.fall && !w.landed ? 0 : 1 + (w?.glint ? 1.3*Math.pow(Math.max(0, 1 - (t - w.glint)/900), 2) : 0), d = to - m.a; if (Math.abs(d) > .004) { m.a += d*(still ? 1 : 1 - Math.exp(-dt/(d > 0 ? 60 : 260))); busy = true; } else m.a = to; if (key !== id && m.a < .01) rims.delete(key); }
    return busy;
  }
  function step(t, dt, S) {
    let busy = false; const play = S.at === 'play';
    for (const [key, w] of walls) {
      const own = play ? st?.own?.[key] : undefined, tone = own === undefined ? 0 : 1; if (own !== undefined) w.own = own;
      if (Math.abs(tone - (w.tone || 0)) > .01) { w.tone = S.still ? tone : (w.tone || 0) + (tone - (w.tone || 0))*(1 - Math.exp(-dt/160)); busy = true; } else w.tone = tone;
      if (w.glint) { if (t - w.glint > 1100) w.glint = null; else busy = true; }
      if (w.fall) {
        // glass at first, stone by the time it stands: lowered by a sure hand, quick to come and slow to touch down
        const u = Math.min(1, (t - w.t0)/FALL), e = 1 - Math.pow(1 - u, 3.2), lift = w.drop*(1 - e);
        w.b = lift - 8; w.z = lift + 26; w.glass = 1 - Math.min(1, Math.max(0, (u - .28)/.62)); w.seen = w.shown ? 1 : Math.min(1, u/.22);
        if (u > .7 && !w.landed) { w.landed = true; w.glint = t; S.ring({ x: (w.rect[0] + w.rect[2])/2, y: (w.rect[1] + w.rect[3])/2, dur: 1250, size: 300, amp: 1, c: w.color }); S.onland('wall'); }
        busy = true; if (u >= 1) w.fall = false; continue;
      }
      const q = Math.max(0, Math.min(1, (t - w.t0)/w.dur)); w.b = -8; w.z = w.from + (w.to - w.from)*(w.to > w.from ? out(q)*(1 + .16*Math.sin(Math.PI*q)) : q*q);
      if (q < 1) busy = true; else if (w.to < 0) walls.delete(key);
    }
    orb.forEach((o, k) => {
      const q = Math.min(1, (t - o.t0)/o.dur), e = 1 - Math.pow(1 - Math.pow(q, 1.6), 2.6);      // off with a push, and it rolls out
      if (o.chase) { const f = 1 - Math.exp(-dt/70); o.x += (o.tx - o.x)*f; o.y += (o.ty - o.y)*f; busy = true; if (Math.hypot(o.tx - o.x, o.ty - o.y) < .2) { o.chase = false; o.t0 = -1; } }
      else { o.x = o.fx + (o.tx - o.fx)*e; o.y = o.fy + (o.ty - o.fy)*e; } if (o.t0 < 0) { o.x = o.tx; o.y = o.ty; }
      o.z = 17 + o.hop*Math.sin(Math.PI*q)*(q < 1 && !o.chase ? 1 : 0); if (q < 1) busy = true;
      else if (!o.landed && o.t0 > 0) { o.landed = true; o.flash = t; S.ring({ x: o.tx, y: o.ty, dur: 900, size: 135, amp: .7, c: st.colors[k] }); S.onland('pawn'); }
      if (o.x !== o.sx || o.y !== o.sy || o.z !== o.sz) { o.sx = o.x; o.sy = o.y; o.sz = o.z; window.QuoridorScene.onpawn?.(k, HALF + o.x, HALF + o.y, o.z); }
      o.glow = 1 + .45*Math.pow(Math.max(0, 1 - (t - (o.flash ?? -1e9))/700), 2); if (o.glow > 1.001) busy = true;
      const d = o.ti - o.i; if (Math.abs(d) > .004) { o.i += S.still ? d : d*(1 - Math.exp(-dt/260)); busy = true; } else o.i = o.ti;
    });
    trails = trails.filter(z => t - z.t0 < z.dur); if (trails.length || t - badAt < 460) busy = true;
    return settle(t, dt) || busy;
  }
  function fill(data, t) {
    data.fill(0); const put = (i, row, ...v) => data.set(v, (row*MAXW + i)*4); let n = 0, top = 34;
    for (const w of walls.values()) {
      if (n === MAXW) break; put(n, 0, ...w.rect); put(n, 1, w.z, w.b, w.fall ? w.glass : 0, w.fall ? w.seen : 1); put(n, 2, w.glint ? ease(Math.min(1, (t - w.glint)/1100)) : -1, w.color || 0, w.tone || 0, w.own || 0); n++; top = Math.max(top, w.z);
    }
    put(12, 3, n); orb.forEach((o, k) => { const w = st?.goals ? st.goals[k] : LINES[k]; put(k, 5, o.x, o.y, o.z, o.i*(o.glow || 1)); put(4 + k, 5, st ? st.colors[k] ?? 4 : k); if (w) put(8 + k, 5, ...w); else put(8 + k, 5, 9999, 9999, 9999, 9999); });
    trails.slice(-2).forEach((z, i) => { const k = 1 - (t - z.t0)/z.dur; put(4 + i, 3, z.x0, z.y0, z.q.x, z.q.y); put(6 + i, 3, z.c, .95*k*k); });
    [...rims.values()].slice(-2).forEach((m, i) => { put(8 + i, 3, ...m.rect); put(10 + i, 3, m.col, m.a); });
    [...lit.values()].sort((x, y) => y.a - x.a).slice(0, 6).forEach((l, i) => { put(i, 4, cell(l.c), cell(l.r), l.a, l.rim); put(6 + i, 4, l.col); });
    if (StageScene.at === 'play') ghosts.forEach((q, i) => { const r = slot(q); if (q.kind === 'bad') { const a = t - badAt, k = a < 460 ? 5*Math.exp(-a/140)*Math.sin(a/20) : 0, v = q.o === 'V' ? 0 : 1; r[v] += k; r[v + 2] += k; } put(12 + i, 4, ...r); put(15 + i, 4, ink(q.kind), q.a); });
    return top;
  }
  // the space each wall stands in
  function boxes(data, put) { for (let i = 0, n = data[(3*MAXW + 12)*4]; i < n; i++) { const p = i*4, q = (MAXW + i)*4; put(i, (data[p] + data[p + 2])/2, (data[p + 1] + data[p + 3])/2, (data[p + 2] - data[p])/2, Math.max(-7, data[q + 1]), data[q], (data[p + 3] - data[p + 1])/2); } }

  const art = {
    glsl: { both, view, grid: true }, grid: () => [N, STEP, TILE/2], n: MAXW, rows: 6, apply, step, fill, boxes, lobby: { roll: Math.PI - .5 }, seats: false, flip: 450, lm: 640, onpawn: null,
    show(list) { const sig = JSON.stringify(list); if (sig === ghosts.sig) return; if (list.some(q => q.kind === 'bad') && !ghosts.some(q => q.kind === 'bad')) badAt = StageScene.clock; ghosts = list.slice(0, 3); ghosts.sig = sig; if (StageScene.at === 'play') StageScene.wake(); },
    foe(v) { foe = v; if (StageScene.at === 'lobby' && st) { orb[1].ti = 1.02*(.6 + .9*v); StageScene.wake(); } },
  };
  return art;
  };
  const two = make(2); let four = null; window.QuoridorScene = Object.assign(two, { of: np => np > 2 ? four ||= make(4) : two });
})();
