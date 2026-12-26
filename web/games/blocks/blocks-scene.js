// What lies on the Blokus tray (see stage-scene.js): blocks of clear resin with a light in them, in four colours, on a dark tray of small pockets.
// A piece hangs over its place, drops in, and where it meets its own kind corner to corner a spark jumps over and the light runs on from piece to piece.
//   state: {n: cells a side, home: my colour, foe: the colour of the other light, pieces: [{p, cells: [[row, col]]}] in the order they were laid,
//           ghost: {p, cells, ok, turned: a count, way: 1 | -1 a turn, 0 turned over} | null, dots: [cells], starts: [[cell, colour]], recent: how many of the last pieces stand out, out: [bool], won: colour | -1 | null}
(() => {
  'use strict';
  const MAX = 400, HEAD = MAX, COLS = 408, ROWS = 8, ITEMS = 32, BITS = 24, SPAN = 504, pitch = n => SPAN/n, tall = n => 6 + pitch(n)*.16;
  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
// D(${HEAD}, 0) = pitch, cells a side, height of a block, pieces in the air | D(${HEAD} + 1 + c, 0) = colour c | D(${HEAD} + 5, 0) = sparks, my colour, the other light
// D(k, 0) = whose block (0: none), how high it stands, its light, which sides go on (1 right, 2 left, 4 near, 8 far) | D(k, 1).w = dot | D(k, 2) = colour of the dot, start, colour of the start, the last one
// D(i, 3) = a block in the air: its middle, colour | D(i, 4) = turn, turned over, light, sides | D(i, 5) = may it lie here, how solid
// D(i, 6) = a spark: place, size | D(i, 7) = strength, colour
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1), G = D(${HEAD}, 0), E = D(${HEAD} + 5, 0); vec2 dn = -uKey.xy/uKey.z, q = floor(p/G.x + G.y*.5); int n = int(G.y);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > G.y - 1.) continue; vec4 a = D(int(c.y)*n + int(c.x), 0); if (a.x < .5 || a.y < -G.z*.9) continue;
    vec2 l = p - (c - G.y*.5 + .5)*G.x; float h = max(G.z + a.y, 0.), d = box2(l, vec2(G.x*.47), 3.), f = box2(l - dn*h*.6, vec2(G.x*.47), 3.); s.z = min(s.z, mix(.34, 1., smoothstep(-2., 2. + h*.35, f))); s.w = min(s.w, mix(.62, 1., smoothstep(0., G.x*.42, d)));
    float w = a.z*exp(-max(d, 0.)/(G.x*.8))*.26; if (abs(a.x - 1. - E.y) < .5) s.x = max(s.x, w); else if (abs(a.x - 1. - E.z) < .5) s.y = max(s.y, w);
  }
  int m = int(G.w + .5);
  for (int i = 0; i < m; i++) { vec4 a = D(i, 3), b = D(i, 4); float co = cos(b.x), si = sin(b.x), up = max(a.z, 0.); vec2 l = p - a.xy - dn*up; l = vec2(co*l.x + si*l.y, -si*l.x + co*l.y); float so = 2. + up*.22; s.z = min(s.z, mix(mix(.30, .62, min(up/90., 1.)), 1., smoothstep(-so, so, box2(l, vec2(G.x*.48*max(abs(cos(b.y)), .15), G.x*.48), 2.)))); }
  return s;
}
`;
  const view = `
vec3 tint(float c){ return D(${HEAD} + 1 + int(c + .5), 0).rgb; }
void table(vec3 ro, vec3 rd, float t0, inout Hit h){ h.t = t0; h.m = 11; h.n = vec3(0, 0, 1); vec3 A = ro + rd*t0; float s = slabSd(A.xy); vec2 e = vec2(.5, 0.); if (s > -5.) h.n = normalize(vec3(vec2(slabSd(A.xy + e.xy) - slabSd(A.xy - e.xy), slabSd(A.xy + e.yx) - slabSd(A.xy - e.yx))*smoothstep(-5., 0., s)*.8, 1.)); }
// the outline of a cell of a piece: rounded where the piece ends, straight on where it goes on
float edge(vec2 q, int m, float P, out vec2 g){
  float r = P*.17, a = P*.5 - max(.7, P*.032), b = P*.5 + r + 2.; vec2 hi = vec2((m & 1) != 0 ? b : a, (m & 4) != 0 ? b : a), lo = vec2((m & 2) != 0 ? b : a, (m & 8) != 0 ? b : a), l = q - (hi - lo)*.5, d = abs(l) - (hi + lo)*.5 + r, w = max(d, 0.);
  g = sign(l)*(d.x > 0. && d.y > 0. ? normalize(w) : d.x > d.y ? vec2(1, 0) : vec2(0, 1)); return length(w) + min(max(d.x, d.y), 0.) - r;
}
// a cell of a piece, H high round its middle: a box, its free corners rounded, its upper rim bevelled
bool cell(vec3 o, vec3 d, int m, float P, float H, inout float t, out vec3 n, out vec3 q){
  float a = P*.5 - max(.7, P*.032), b = P*.5 + .02, r = P*.17; vec3 hi = vec3((m & 1) != 0 ? b : a, (m & 4) != 0 ? b : a, H*.5), lo = -vec3((m & 2) != 0 ? b : a, (m & 8) != 0 ? b : a, H*.5);
  d += vec3(lessThan(abs(d), vec3(1e-5)))*1e-5; vec3 k = 1./d, x = (lo - o)*k, y = (hi - o)*k, u = min(x, y), v = max(x, y); float t0 = max(max(u.x, u.y), u.z), t1 = min(min(v.x, v.y), v.z); if (t0 >= t1 || t0 < 0. || t0 > t) return false;
  bool flat1 = u.z >= max(u.x, u.y); q = o + d*t0; vec2 g; float s = edge(q.xy, m, P, g);
  if (s > .02) {      // past a rounded corner: on to its curve
    vec2 c = vec2(q.x > 0. ? hi.x - r : lo.x + r, q.y > 0. ? hi.y - r : lo.y + r), w = o.xy - c; float A = dot(d.xy, d.xy), B = dot(w, d.xy), K = B*B - A*(dot(w, w) - r*r); if (K < 0.) return false; float t2 = (-B - sqrt(K))/A; if (t2 < t0 || t2 > t1 || t2 > t) return false; t0 = t2; q = o + d*t0; edge(q.xy, m, P, g); flat1 = false;
  }
  float e = P*.10, z = sign(q.z); n = flat1 ? normalize(vec3(g*smoothstep(-e, 0., s)*1.25, z)) : normalize(vec3(g, z*smoothstep(H*.5 - e*.7, H*.5, abs(q.z))*.8)); t = t0; return true;
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return; vec4 G = D(${HEAD}, 0); float P = G.x, N = G.y, H = G.z; int I = int(N); vec3 n, q;
  uint m = near(); while (m != 0u) {
    int i = low(m); vec4 a = D(i, 3), b = D(i, 4); if (a.w < .5) continue; float cy = cos(b.x), sy = sin(b.x), cf = cos(b.y), sf = sin(b.y); vec3 o = ro - a.xyz, d = rd; o.z -= H*.5;
    o.xy = vec2(cy*o.x + sy*o.y, -sy*o.x + cy*o.y); d.xy = vec2(cy*d.x + sy*d.y, -sy*d.x + cy*d.y); o.xz = vec2(cf*o.x - sf*o.z, sf*o.x + cf*o.z); d.xz = vec2(cf*d.x - sf*d.z, sf*d.x + cf*d.z);
    float t = h.t; if (cell(o, d, int(b.w + .5), P, H, t, n, q)) { n.xz = vec2(cf*n.x + sf*n.z, -sf*n.x + cf*n.z); n.xy = vec2(cy*n.x - sy*n.y, sy*n.x + cy*n.y); h.t = t; h.m = 21; h.n = n; h.a = vec4(q.xy, a.w - 1., b.z); h.b = vec4(b.w, D(i, 5).xy, q.z); }
  }
  float hi = min(uTop, H + 26.); vec2 A = (ro + rd*((hi - ro.z)/rd.z)).xy/P + N*.5, B = (ro + rd*(-ro.z/rd.z)).xy/P + N*.5, dir = B - A, c = floor(A), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(A - c, c + 1. - A, step(0., dir))*inv;
  for (int i = 0; i < 14; i++) {
    if (min(c.x, c.y) >= 0. && max(c.x, c.y) <= N - 1.) { int k = int(c.y)*I + int(c.x); vec4 a = D(k, 0); if (a.x > .5) { float t = h.t; vec3 o = ro - vec3((c - N*.5 + .5)*P, a.y + H*.5); if (cell(o, rd, int(a.w + .5), P, H, t, n, q) && (ro + rd*t).z > -.05) { h.t = t; h.m = 20; h.n = n; h.a = vec4(q.xy, a.x - 1., a.z); h.b = vec4(a.w, 1., 1., q.z); return; } } }
    if (min(tm.x, tm.y) > 1.) break; if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
}
vec3 top(vec3 P, vec3 rd, vec3 N0){
  vec4 G = D(${HEAD}, 0), L = lm(P.xy); int I = int(G.y); vec2 p = P.xy, u = p/G.x + G.y*.5, id = clamp(floor(u), 0., G.y - 1.), l = p - (id - G.y*.5 + .5)*G.x; bool in1 = max(abs(p.x), abs(p.y)) < ${SPAN/2}.;
  float n = noise(p*.05)*.5 + noise(p*.33)*.3 + noise(p*1.5)*.2, w = G.x*.5 - 1.1, d = in1 ? box2(l, vec2(w), G.x*.17) : 9.; vec2 g = abs(l.x) > abs(l.y) ? vec2(sign(l.x), 0.) : vec2(0., sign(l.y));
  // a shallow pocket for each cell: its walls catch the lamp, its floor is a little darker than the ribs between them
  float wall = smoothstep(-3.2, -.6, d)*(1. - smoothstep(-.6, .8, d)), rib = smoothstep(-.6, .8, d); vec3 N = normalize(N0 + vec3(-g*wall*.7, 0.)), base = mix(cGroove*mix(1.55, .96, 1. - uDark), cTile*mix(.62, 1., 1. - uDark), rib)*(.88 + .24*n);
  vec3 near1 = vec3(0.); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = floor(u) + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > G.y - 1.) continue; vec4 a = D(int(c.y)*I + int(c.x), 0); if (a.x < .5) continue; float e = max(box2(p - (c - G.y*.5 + .5)*G.x, vec2(G.x*.47), 3.), 0.); near1 = max(near1, tint(a.x - 1.)*a.z*exp(-e/(G.x*.24))*smoothstep(-G.z, 0., a.y)); }
  vec3 col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + near1*mix(1.1, 5.2, uDark)); vec3 R = reflect(rd, normalize(N + vec3((n - .5)*.05))); col += near1*mix(.02, .05, uDark);
  if (in1) {
    int k = int(id.y)*I + int(id.x); vec4 a = D(k, 1), b = D(k, 2); float r = length(l)/G.x;
    if (a.w > .01) { vec3 C = tint(b.x); col = mix(mix(col, C*.8, a.w*(1. - smoothstep(.09, .13, r))), col + C*a.w*(exp(-r*r*70.)*1.0 + exp(-r*r*12.)*.10), uDark); }
    if (b.y > .01) { vec3 C = tint(b.z); float ring = exp(-pow((d + G.x*.10)/(G.x*.055), 2.)); col = mix(mix(col, C*.85, b.y*ring), col + C*b.y*(ring*.9 + exp(-r*r*9.)*.22), uDark); }
  }
  return col + waves(p, g, wall + rib*.3, in1);
}
vec3 resin(vec3 P, vec3 rd, vec3 N, vec4 a, vec4 b){
  float W = D(${HEAD}, 0).x, H = D(${HEAD}, 0).z; int m = int(b.x + .5); vec3 C = tint(a.z); float on = a.w, dead = 1. - b.y; vec2 q = a.xy; C = mix(C, mix(vec3(dot(C, vec3(.3, .5, .2))), C, .35)*1.1 + cTile*.35, dead); on = on*b.y + dead*.34;
  vec2 g0; float in1 = max(-edge(q, m, W, g0), 0.), line = 9.; if ((m & 1) != 0) line = min(line, W*.5 - q.x); if ((m & 2) != 0) line = min(line, W*.5 + q.x); if ((m & 4) != 0) line = min(line, W*.5 - q.y); if ((m & 8) != 0) line = min(line, W*.5 + q.y);
  float cut = 1. - smoothstep(.25, W*.05, line), flat1 = smoothstep(.6, .95, N.z), n = noise(P.xy*.045 + a.z*9.); vec3 M = normalize(N + vec3(q/W*.10*flat1, 0.)), deep = C*mix(vec3(1.), C, .55); float dif = max(dot(M, uKey), 0.), shade1 = mix(.7, 1., smoothstep(-H*.5, H*.3, b.w));
  // lamp on the skin, light in the body: brightest along the rim, as in a sheet of acrylic lit from its edge
  vec3 col = deep*(amb()*mix(.85, .70, uDark) + cLamp*dif*mix(.72, .50, uDark))*shade1*(.94 + .12*n);
  float rim = exp(-in1/(W*.075)), glow1 = exp(-in1/(W*.26)); col += on*(C*(.10*mix(1., 2.2, uDark) + .50*glow1*mix(.5, 1., uDark) + .75*rim*flat1*mix(.3, 1., uDark) + .40*(1. - flat1)) + mix(C, vec3(1.), .45)*rim*rim*flat1*mix(.12, .30, uDark));
  col *= 1. - cut*mix(.20, .34, uDark)*flat1; vec3 R = reflect(rd, M); float s = max(dot(R, uKey), 0.); col += (pow(s, 90.)*.55 + pow(s, 12.)*.07)*(1. - .7*dead)*cLamp + mix(vec3(.5), vec3(.10, .12, .16), uDark)*pow(1. - max(dot(N, -rd), 0.), 4.)*.35; return col;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; if (h.m == 11) return top(P, rd, h.n); vec3 col = resin(P, rd, h.n, h.a, h.b); if (h.m == 20) return col + waves(P.xy, vec2(0.), .12, false)*.5;
  if (h.b.z < .99) col = mix(top(ro + rd*(-ro.z/rd.z), rd, vec3(0, 0, 1)), col, h.b.z); return col;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); int n = int(D(${HEAD} + 5, 0).x + .5); for (int i = 0; i < n; i++) { vec4 q = D(i, 6), k = D(i, 7); vec3 d = q.xyz - ro; float t = min(dot(d, rd), T + q.w), b = dot(d - rd*t, d - rd*t)/(q.w*q.w); if (b < 9.) s += k.x*mix(tint(k.y), vec3(1.), .30*exp(-b*3.))*(exp(-b*2.2)*.8 + exp(-b*.5)*.16); }
  return s*mix(.55, 1., uDark);
}
`;

  let st = null, n = 20, P = pitch(20), H = tall(20), men = [], ghost = null, bits = [], since = 0, over = 0, dye = [], dyeKey = '', out = [], wonWas = null;
  const cells = Array.from({ length: MAX }, () => ({ dot: 0, dc: 0, start: 0, sc: 0 })), X = c => (c - n/2 + .5)*P, clamp = v => Math.max(0, Math.min(1, v)), smooth = v => v*v*(3 - 2*v), key = q => q.p + ':' + q.cells.join(';');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  function dyes() { const k = (document.documentElement.dataset.theme || 'auto') + dark.matches; if (k === dyeKey) return; dyeKey = k; dye = [0, 1, 2, 3].map(i => UI.rgb(`var(--b${i})`).map(v => Math.pow(v, 2.2))); }
  // which sides of each cell the piece goes on at
  const sides = list => { const has = new Set(list.map(([r, c]) => r*64 + c)); return list.map(([r, c]) => (has.has(r*64 + c + 1) ? 1 : 0) | (has.has(r*64 + c - 1) ? 2 : 0) | (has.has((r + 1)*64 + c) ? 4 : 0) | (has.has((r - 1)*64 + c) ? 8 : 0)); };
  function middle(list) { let a = 99, b = -99, c = 99, d = -99; for (const [r, k] of list) { a = Math.min(a, r); b = Math.max(b, r); c = Math.min(c, k); d = Math.max(d, k); } return [X((c + d)/2), X((a + b)/2)]; }
  const make = q => { const [x, y] = middle(q.cells); return { key: key(q), p: q.p, cells: q.cells, mask: sides(q.cells), x, y, z: 0, glow: 0, yaw: 0, over: 0, fly: null, rise: null, sink: null, flash: 0, amp: 0, hop: 0, wide: Math.max(...q.cells.map(([, c]) => Math.abs(X(c) - x))) }; };
  // the corners at which a piece meets others of its own colour
  function meets(m) {
    const at = new Map(), got = []; for (const o of men) if (o !== m && o.p === m.p && !o.sink) for (const [r, c] of o.cells) at.set(r*64 + c, o);
    for (const [r, c] of m.cells) for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const o = at.get((r + i)*64 + c + j); if (o) got.push({ o, x: X(c) + j*P/2, y: X(r) + i*P/2 }); } return got;
  }
  // the light runs on from corner to corner; how many pieces away it is still seen
  function run(m, t, S) {
    const seen = new Map([[m, 0]]); let row = [m]; m.flash = t; m.amp = .95;
    for (let d = 1; row.length && d < 9; d++) { const more = []; for (const a of row) for (const { o, x, y } of meets(a)) { if (d === 1 || !seen.has(o)) if (bits.length < BITS) bits.push({ x, y, z: H + 1, r: P*(d === 1 ? .62 : .42), a: d === 1 ? 1.15 : .6*Math.exp(-d*.2), c: m.p, t0: t + (d - 1)*105, life: d === 1 ? 900 : 560 }); if (seen.has(o)) continue; seen.set(o, d); o.flash = t + d*105; o.amp = .85*Math.exp(-d*.24); o.say = d < 6 ? d : 0; more.push(o); } row = more; }
  }

  function apply(g, calm, t) {
    const S = window.StageScene, was = st, fresh = !was || was.n !== g.n; st = g; if (fresh) { n = g.n; P = pitch(n); H = tall(n); men = []; bits = []; ghost = null; over = 0; for (const q of cells) q.dot = q.start = 0; }
    const want = g.pieces.map(q => [key(q), q]), have = new Map(men.filter(m => !m.sink).map(m => [m.key, m])), names = new Set(want.map(q => q[0])), add = want.filter(([k]) => !have.has(k)), gone = [...have.values()].filter(m => !names.has(m.key));
    const one = !calm && !S.still && !fresh && add.length === 1 && !gone.length && add[0][0] === want[want.length - 1][0] && !g.fast; since = t;
    for (const m of gone) { if (S.still) men.splice(men.indexOf(m), 1); else m.sink = { t0: t, dur: 260 }; m.fly = null; }
    add.forEach(([, q], i) => {
      const m = make(q); men.push(m);
      if (one) {
        const mine = ghost && ghost.p === q.p && ghost.ok;
        if (mine) m.fly = { t0: t, mine, from: [ghost.x, ghost.y, ghost.z], yaw: ghost.yaw, near: 0, hang: 110, drop: 95 };
        else { const edge1 = g.n === 14 ? [m.x*.8, -340] : [[-330, -330], [330, -330], [330, 330], [-330, 330]][q.p]; m.fly = { t0: t, from: [edge1[0], edge1[1], 95], yaw: (m.x > 0 ? -1 : 1)*1.35, near: 430, hang: 120, drop: 95 }; }
        since = t + m.fly.near + m.fly.hang + m.fly.drop;
      } else if (S.still) m.glow = .6; else { m.z = -H - 1; m.rise = { t0: t + (add.length > 1 ? Math.min(i*(calm ? 22 : 8), 900) : 0), dur: calm ? 420 : 200 }; }
    });
    const late = new Set(want.slice(want.length - (g.recent || 0)).map(q => q[0])); for (const m of men) m.late = late.has(m.key);
    const h = g.ghost; if (!h) ghost = null; else {
      const [x, y] = middle(h.cells), had = ghost && ghost.p === h.p && ghost.id === h.id; if (!had) ghost = { x, y: y + (S.still ? 0 : 26), z: S.still ? 9 : 34, yaw: 0, over: 0, glow: .2, solid: 0, turned: h.turned }; const q = ghost;
      if (q.turned !== h.turned) { q.turned = h.turned; if (!S.still) { if (h.way) { q.yaw -= h.way*Math.PI/2; } else q.over = Math.PI; } } Object.assign(q, { id: h.id, p: h.p, ok: h.ok, tx: x, ty: y, off: h.cells.map(([r, c]) => [X(c) - x, X(r) - y]), mask: sides(h.cells) });
    }
    const dots = new Set(g.dots || []), begin = new Map(g.starts || []); dyes();
    for (let k = 0; k < n*n; k++) { const q = cells[k]; q.wd = dots.has(k) ? 1 : 0; if (q.wd) q.dc = g.home; q.ws = begin.has(k) ? 1 : 0; if (q.ws) q.sc = begin.get(k); }
    if (g.won != null && wonWas == null && !fresh && !calm) { over = since + 320; for (const m of men) if ((g.two ? m.p % 2 : m.p) === g.won) m.hop = over + Math.hypot(m.x, m.y)*1.5; } else if (g.won == null) over = 0; wonWas = g.won ?? null; out = g.out || [];
  }

  function step(t, dt, S) {
    let busy = false; const low = 1 - .35*S.side, go = (v, to, ms = 120) => { const d = to - v; if (Math.abs(d) < .003) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
    const won = st && st.won != null && t >= (over || 0) ? st.won : null;
    for (const m of men.slice()) {
      let base = won !== null && won >= 0 ? ((st?.two ? m.p % 2 : m.p) === won ? 1.0 : .14) : m.late ? 1.05 : out[m.p] ? .20 : .50; if (m.flash) { const a = t - m.flash; busy = true; if (a >= 0) { if (m.say) { if (st && (st.two ? m.p % 2 === st.home % 2 : m.p === st.home) && S.at !== 'lobby') S.onland?.('turn', m.say + 1); m.say = 0; } base += m.amp*Math.exp(-a/300); } if (a > 1700) m.flash = 0; }
      if (m.sink) { const u = clamp((t - m.sink.t0)/m.sink.dur); busy = true; m.z = -(H + 1)*u*u; if (u >= 1) men.splice(men.indexOf(m), 1); continue; }
      if (m.rise) { const u = clamp((t - m.rise.t0)/m.rise.dur); busy = true; m.z = -(H + 1)*Math.pow(1 - u, 3); if (u >= 1) { m.rise = null; m.z = 0; } }
      if (m.fly) {
        const f = m.fly, a = t - f.t0; busy = true; base = .75; m.fx = m.x; m.fy = m.y; m.yaw = 0;
        if (a < f.near) { const u = a/f.near, e = 1 - Math.pow(1 - u, 2.6); m.fx = f.from[0] + (m.x - f.from[0])*e; m.fy = f.from[1] + (m.y - f.from[1])*e; m.z = 24*low + (f.from[2]*low - 24*low)*(1 - e); m.yaw = f.yaw*Math.pow(1 - u, 2.2); }
        else if (a < f.near + f.hang) { const u = smooth((a - f.near)/f.hang); if (f.mine) { m.fx = f.from[0] + (m.x - f.from[0])*u; m.fy = f.from[1] + (m.y - f.from[1])*u; m.z = f.from[2] + (24*low - f.from[2])*u; m.yaw = f.yaw*(1 - u); } else m.z = (24 + 5*u)*low; base = .75 + .3*u; }
        else { const u = clamp((a - f.near - f.hang)/f.drop); m.z = (f.mine ? 24 : 29)*low*(1 - u*u); if (u >= 1) { m.fly = null; m.z = 0; S.ring({ x: m.x, y: m.y, c: m.p === st.home ? 0 : 1, size: 90 + P*m.cells.length, amp: .42, dur: 760 }); S.onland?.('resin', m.cells.length); run(m, t, S); } }
      }
      if (m.hop) { const u = (t - m.hop)/360; busy = true; if (u >= 1) { m.hop = 0; m.z = 0; } else if (u > 0) m.z = 11*Math.sin(Math.PI*u)*low; }
      m.glow = go(m.glow, base, m.flash ? 55 : 190);
    }
    if (ghost) { const q = ghost; q.x = go(q.x, q.tx, 38); q.y = go(q.y, q.ty, 38); q.yaw = go(q.yaw, 0, 62); q.over = go(q.over, 0, 72); q.z = go(q.z, q.ok ? 9 : 14, 70); q.glow = go(q.glow, q.ok ? .95 : 0, 70); q.lit = go(q.lit ?? 1, q.ok ? 1 : 0, 60); q.solid = go(q.solid, q.ok ? .92 : .82, 60); }
    for (let k = 0; k < n*n; k++) { const q = cells[k]; if (t < since && !S.still) busy = true; else q.dot = go(q.dot, q.wd || 0, 130); q.start = go(q.start, q.ws || 0, 160); }
    if (over && t < over + 1600) busy = true; bits = bits.filter(b => t < b.t0 + b.life); if (bits.length) busy = true;
    return busy;
  }
  function fill(data, t) {
    data.fill(0); dyes(); const row = r => r*COLS*4; let top = H + 1, i = 0;
    for (let k = 0; k < n*n; k++) { const q = cells[k]; data[row(1) + k*4 + 3] = q.dot; data.set([q.dc, q.start, q.sc], row(2) + k*4); }
    const put = (x, y, z, p, yaw, over1, glow, mask, ok, solid) => { if (i >= ITEMS) return; data.set([x, y, z, p + 1], row(3) + i*4); data.set([yaw, over1, glow, mask], row(4) + i*4); data.set([ok, solid], row(5) + i*4); i++; top = Math.max(top, z + H + (over1 ? P*3 : 1)); };
    for (const m of men) if (m.fly && m.fx !== undefined) { const co = Math.cos(m.yaw), si = Math.sin(m.yaw); m.cells.forEach(([r, c], j) => { const a = X(c) - m.x, b = X(r) - m.y; put(m.fx + a*co - b*si, m.fy + a*si + b*co, m.z, m.p, m.yaw, 0, m.glow, m.mask[j], 1, 1); }); }
      else if (!m.fly) { m.cells.forEach(([r, c], j) => data.set([m.p + 1, m.z, m.glow, m.mask[j]], (r*n + c)*4)); top = Math.max(top, m.z + H + 1); }
    if (ghost) { const q = ghost, co = Math.cos(q.yaw), si = Math.sin(q.yaw), cf = Math.cos(q.over), sf = Math.sin(q.over); q.off.forEach(([a, b], j) => put(q.x + a*cf*co - b*si, q.y + a*cf*si + b*co, q.z - a*sf + Math.abs(sf)*P*2.2, q.p, q.yaw, q.over, q.glow, q.mask[j], q.lit ?? 1, q.solid)); }
    data.set([P, n, H, i], HEAD*4); dye.forEach((c, j) => data.set(c, (HEAD + 1 + j)*4)); let b = 0;
    for (const q of bits) { const u = (t - q.t0)/q.life; if (u < 0) continue; data.set([q.x, q.y, q.z + 3, q.r*(.7 + .6*u)], row(6) + b*4); data.set([q.a*Math.pow(1 - u, 1.8)*Math.min(1, u*14), q.c], row(7) + b*4); b++; } data.set([b, st ? st.home : 0, st ? st.foe : 1], (HEAD + 5)*4); return top;
  }
  const boxes = (d, put) => { for (let i = 0; i < d[HEAD*4 + 3]; i++) { const a = (3*COLS + i)*4, f = Math.abs(Math.sin(d[(4*COLS + i)*4 + 1])) > .01, r = P*(f || d[(4*COLS + i)*4] ? .74 : .52); put(i, d[a], d[a + 1], r, d[a + 2] - (f ? r : 1), d[a + 2] + H + (f ? r : 1)); } };
  function reach(a, b, add) {
    const differ = (r, i) => { for (let k = (r*COLS + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = 0; i < 5; i++) if (differ(0, HEAD + i) && (i || a[HEAD*4] !== b[HEAD*4])) return add(0, 0, 264, 60); if (a[(HEAD + 5)*4 + 1] !== b[(HEAD + 5)*4 + 1] || a[(HEAD + 5)*4 + 2] !== b[(HEAD + 5)*4 + 2]) return add(0, 0, 264, 60);
    for (let k = 0; k < n*n; k++) { const x = X(k % n), y = X(Math.floor(k/n)); if (differ(0, k)) add(x, y, P*2.4, Math.max(0, a[k*4 + 1], b[k*4 + 1]) + H + 1); else if (differ(1, k) || differ(2, k)) add(x, y, P*1.6, 0); }
    for (let i = 0; i < ITEMS; i++) if (differ(3, i) || differ(4, i) || differ(5, i)) for (const d of [a, b]) { const q = (3*COLS + i)*4; if (d[q + 3]) add(d[q], d[q + 1], P*1.5 + Math.max(0, d[q + 2])*1.1, Math.max(0, d[q + 2]) + H + P); }
    for (let i = 0; i < BITS; i++) if (differ(6, i) || differ(7, i)) for (const d of [a, b]) { const q = (6*COLS + i)*4; if (d[q + 3]) add(d[q], d[q + 1], d[q + 3]*3.2, d[q + 2] + 6); }
  }
  window.BlocksScene = { glsl: { both, view, grid: false }, n: COLS, rows: ROWS, apply, step, fill, boxes, reach, pace: 520, lamp: [.50, .74], lobby: { roll: -.62, tilt: .90, zoom: .86 }, end: { tilt: .62, roll: .20, zoom: .86, small: .76 } };
})();
