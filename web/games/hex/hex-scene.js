// What stands on the hex board (see stage-scene.js), and what the page draws with it: a diamond table of 11 x 11 six-sided tiles, low
// cut stones, blue and pale, and a line of light along each side in the colour of the player who has to join it. The table stands on its
// corner in the square, so its two pairs of sides look alike and the cells are as large as they can be.
// A cell is r*11 + c; the first player joins row 0 to row 10, the second column 0 to column 10. The mirror of the swap is the long diagonal.
//   state: {b: [121] -1 empty | 0 | 1 (the player's colour), goal: [colour of the first player's sides, of the second's], last: cell, hot: cell,
//           cross: is a finger aiming, turn: 0 | 1, to: the cell a swap would lead to | -1, swap: {from, to, a, b} the move just made (colours) | null,
//           line: [cells of the winning chain] | null, win: 0 | 1 | -1 | null}
(() => {
  'use strict';
  const N = 11, NN = 121, HW = 35, HR = HW/Math.sqrt(3), ROT = Math.PI/12, CO = Math.cos(ROT), SI = Math.sin(ROT), A = 14.6, H = 8, EDGE = 28, RIM = 36;
  const HEAD = NN, HALF = 262, f = v => (+v).toFixed(4);
  const wd = (x, y) => [x*CO - y*SI, x*SI + y*CO], spot = (c, r) => wd((c + r/2 - 7.5)*HW, (r - 5)*1.5*HR), at = k => spot(k % N, Math.floor(k/N));

  const both = `
const float HW = ${f(HW)}, HR = ${f(HR)}, A = ${f(A)}, H = ${f(H)};
// D(k, 0) = a stone: lift, size, how solid, colour | D(k, 1) = glow, last move | D(k, 2) = a mark on the tile: strength, colour | D(k, 3) = pushed askew: x y (board's axes), turn
// D(${HEAD}, 0) = the sides: strength and colour of the first pair, of the second | D(${HEAD}, 1) = the stone being swapped: x y z size | D(${HEAD}, 2) = its turn (cos, sin), colour above, colour below
vec2 cn(vec2 p){ return vec2(p.x*${f(CO)} + p.y*${f(SI)}, p.y*${f(CO)} - p.x*${f(SI)}); }      // from the room to the board's own axes, and back
vec2 wd(vec2 p){ return vec2(p.x*${f(CO)} - p.y*${f(SI)}, p.y*${f(CO)} + p.x*${f(SI)}); }
float hexSd(vec2 p, float r){ const vec3 k = vec3(-.8660254, .5, .57735027); p = abs(p.yx); p -= 2.*min(dot(k.xy, p), 0.)*k.xy; p -= vec2(clamp(p.x, -k.z*r, k.z*r), r); return length(p)*sign(p.y); }
const vec2 LEAN = vec2(2.5*HW, 7.5*HR);      // half the way from the first row to the last
float slabSd(vec2 q){
  vec2 p = cn(q), w; if (p.y < 0.) p = -p; w = p - LEAN; w.x -= clamp(w.x, -5.*HW, 5.*HW); vec2 d = vec2(dot(w, w), -w.y); float s = p.x*LEAN.y - p.y*LEAN.x; if (s < 0.) p = -p;
  vec2 v = p - vec2(5.*HW, 0.); v -= LEAN*clamp(dot(v, LEAN)/dot(LEAN, LEAN), -1., 1.); d = min(d, vec2(dot(v, v), 5.*HW*LEAN.y - abs(s))); return sqrt(d.x)*sign(-d.y) - ${f(RIM)};
}
// how far a point (board's axes) is from the line of the first pair of sides, and of the second
vec2 goals(vec2 p){
  vec2 a = p.y < 0. ? -p : p, n = normalize(vec2(LEAN.y, -LEAN.x)), e = normalize(LEAN), b = dot(p, n) < 0. ? -p : p; b.x -= 5.*HW;
  return vec2(length(vec2(max(abs(a.x - LEAN.x) - 5.*HW - 1., 0.), a.y - LEAN.y - ${f(EDGE)})), length(vec2(max(abs(dot(b, e)) - length(LEAN) - 1., 0.), dot(b, n) - ${f(EDGE)})));
}
ivec2 cellOf(vec2 p){ float r = p.y/(1.5*HR) + 5., q = p.x/HW + 7.5 - r*.5; vec3 c = vec3(q, -q - r, r), g = floor(c + .5), d = abs(g - c); if (d.x > d.y && d.x > d.z) g.x = -g.y - g.z; else if (d.y <= d.z) g.z = -g.x - g.y; return ivec2(int(g.x), int(g.z)); }
vec2 mid(ivec2 c){ return vec2((float(c.x) + float(c.y)*.5 - 7.5)*HW, (float(c.y) - 5.)*1.5*HR); }
bool real(ivec2 c){ return min(c.x, c.y) >= 0 && max(c.x, c.y) < ${N}; }
vec4 light(vec2 w){
  vec4 s = vec4(0, 0, 1, 1), E = D(${HEAD}, 0), T = D(${HEAD}, 1); vec2 p = cn(w), dn = cn(-uKey.xy/uKey.z); ivec2 q = cellOf(p);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    ivec2 c = q + ivec2(i, j); if (!real(c)) continue; int k = c.y*${N} + c.x; vec4 a = D(k, 0); if (a.y < .01) continue;
    vec2 l = p - mid(c) - D(k, 3).xy; float up = max(a.x, 0.), R = A*a.y, e = max(hexSd(l, R), 0.), g = D(k, 1).x;
    float li = g*a.z*a.y*(exp(-e/4.6)*.34 + exp(-e/17.)*.09)/(1. + up*.03); s.x += li*(1. - a.w)*.8; s.y += li*a.w*.09;
    vec2 u = dn*(up + H*.9); float m = clamp(dot(l - dn*up, u - dn*up)/max(dot(u - dn*up, u - dn*up), .5), 0., 1.), soft = 1.2 + up*.16;
    s.z *= mix(1., mix(.10, 1., smoothstep(-soft, soft, hexSd(l - mix(dn*up, u, m), R*.97))), a.z); s.w *= 1. - .5*exp(-e/3.6)*exp(-up/12.)*a.z*a.y;
  }
  if (T.w > .01) { vec4 t = D(${HEAD}, 2); float up = max(T.z - H*.5, 0.), soft = 2. + up*.16; vec2 l = p - T.xy; s.z *= mix(.14, 1., smoothstep(-soft, soft, length((l - dn*up)*vec2(1.)) - A*.95)); float e = max(length(l) - A, 0.), li = exp(-e/20.)*.12/(1. + up*.03), one = t.x > 0. ? t.z : t.w; s.x += li*(1. - one); s.y += li*one*.1; }
  vec2 g = goals(p); s[E.y > .5 ? 1 : 0] += E.x*(exp(-g.x/3.4)*.55 + exp(-g.x/20.)*.13)*(E.y > .5 ? .34 : 1.); s[E.w > .5 ? 1 : 0] += E.z*(exp(-g.y/3.4)*.55 + exp(-g.y/20.)*.13)*(E.w > .5 ? .34 : 1.);
  return s;
}
`;
  const view = `
float tileSd(vec2 l, out vec2 g){ vec2 a = abs(l); g = wd(a.x > dot(a, vec2(.5, .8660254)) ? vec2(sign(l.x), 0.) : vec2(.5*sign(l.x), .8660254*sign(l.y))); return hexSd(l, HW*.5 - 4.2) - 2.8; }
// 31 a tile, 32 the frame, 33 the wall of a groove, 35 its bottom
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec2 p = cn((ro + rd*t0).xy), g; ivec2 c = cellOf(p); h.n = vec3(0, 0, 1); h.t = t0; if (!real(c)) { h.m = 32; return; } if (tileSd(p - mid(c), g) < 0.) { h.m = 31; return; }
  float t1 = -(ro.z + GD*.6)/rd.z; vec2 q = cn((ro + rd*t1).xy); ivec2 c2 = cellOf(q); if (!real(c2) || tileSd(q - mid(c2), g) < 0.) { h.t = mix(t0, t1, .5); h.m = 33; h.n = normalize(vec3(g, .25)); } else { h.t = t1; h.m = 35; }
}
// one more face of a cut stone: the ray (o, d) goes in or out through the plane n.p = w
bool face(vec3 o, vec3 d, vec3 n, float w, inout float a, inout float b, inout vec3 m){ float v = dot(n, d), s = w - dot(n, o); if (abs(v) < 1e-6) return s >= 0.; s /= v; if (v < 0.) { if (s > a) { a = s; m = n; } } else b = min(b, s); return a < b; }
const vec2 WAY[3] = vec2[3](vec2(1., 0.), vec2(.5, .8660254), vec2(-.5, .8660254));
// a six-sided stone, cut off along its upper edges (and the lower ones when it turns over): r its size, z from lo to hi
bool gem(vec3 o, vec3 d, float r, bool two, out float t, out vec3 n){
  float b = 1e9, hi = two ? H*.5 : H, lo = two ? -H*.5 : 0.; t = -1e9; n = vec3(0, 0, 1);
  if (!face(o, d, vec3(0, 0, 1), hi, t, b, n) || !face(o, d, vec3(0, 0, -1), -lo, t, b, n)) return false;
  for (int i = 0; i < 3; i++) for (float s = -1.; s < 2.; s += 2.) { vec2 w = WAY[i]*s; if (!face(o, d, vec3(w, 0.), r, t, b, n) || !face(o, d, vec3(w, 1.05), r + 1.05*(hi - 3.), t, b, n) || (two && !face(o, d, vec3(w, -1.05), r + 1.05*(hi - 3.), t, b, n))) return false; }
  return t > 0.;
}
const vec3 AX = vec3(.8660254, .5, 0.), AY = vec3(-.5, .8660254, 0.);      // the long diagonal, and across it
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  vec3 o = vec3(cn(ro.xy), ro.z), d = vec3(cn(rd.xy), rd.z), n; float t = (uTop - o.z)/d.z, end = -o.z/d.z, u; ivec2 c = cellOf((o + d*t).xy);
  for (int i = 0; i < 28; i++) {
    vec2 C = mid(c);
    if (real(c)) { int k = c.y*${N} + c.x; vec4 a = D(k, 0); vec4 w = D(k, 3); mat2 M = mat2(cos(w.z), -sin(w.z), sin(w.z), cos(w.z)); vec3 e = o - vec3(C + w.xy, a.x), f = d; e.xy = M*e.xy; f.xy = M*f.xy; if (a.y > .01 && gem(e, f, A*a.y, false, u, n) && u < h.t) { h.t = u; vec2 n1 = n.xy; n.xy = n.xy*M; h.n = vec3(wd(n.xy), n.z); h.n = normalize(h.n); h.m = 20; h.a = vec4((e.xy + f.xy*u)/a.y, n.z > .99 && n1.x == 0. ? 1. : 0., a.w); h.b = vec4(D(k, 1).xy, a.z, 0); break; } }
    float far = 1e9; ivec2 go = ivec2(0);
    for (int j = 0; j < 3; j++) { float v = dot(d.xy, WAY[j]), s = v < 0. ? -1. : 1.; if (abs(v) < 1e-6) continue; float w = (HW*.5 - s*dot(o.xy - C, WAY[j]))/abs(v); if (w < far) { far = w; go = (j == 0 ? ivec2(1, 0) : j == 1 ? ivec2(0, 1) : ivec2(-1, 1))*int(s); } }
    if (far > end) break; c += go;
  }
  vec4 T = D(${HEAD}, 1); if (T.w > .01) {
    vec4 s = D(${HEAD}, 2); vec3 e2 = AY*s.x + vec3(0, 0, s.y), e3 = vec3(0, 0, s.x) - AY*s.y, q = o - T.xyz; mat3 M = mat3(AX, e2, e3), B = mat3(AX, AY, vec3(0, 0, 1));
    if (gem(B*(q*M), B*(d*M), A*T.w, true, u, n) && u < h.t) { vec3 l = B*((q + d*u)*M), w = M*(n*B); h.t = u; h.m = 20; h.n = normalize(vec3(wd(w.xy), w.z)); h.a = vec4(l.xy, abs(n.z) > .99 && n.x == 0. ? 1. : 0., l.z > 0. ? s.z : s.w); h.b = vec4(1, 0, 1, 0); }
  }
}
vec3 ground(vec3 P, vec3 rd, int m, vec3 N){
  vec2 p = cn(P.xy), g = vec2(0.); ivec2 id = cellOf(p); bool in1 = real(id); vec2 l = p - mid(id); float s = in1 ? tileSd(l, g) : 8.; vec4 L = lm(P.xy), hi = in1 ? D(id.y*${N} + id.x, 2) : vec4(0.); vec3 lit = shine(P.xy), col;
  float n = noise(P.xy*.11)*.6 + noise(P.xy*.45)*.3 + noise(P.xy*1.7)*.1;
  if (m == 31 || m == 32) {
    vec3 base = m == 32 ? cGroove*1.25*(.96 + .08*n) : cTile*(1. + (hash(vec2(id) + 5.) - .5)*.06)*mix(1.12, .90, smoothstep(0., -HW*.45, s));      // panes of thick glass: clear and dark in the middle, lighter where the edge is ground if (m == 31) N = normalize(vec3(g*smoothstep(-3.4, 0., s)*.75, 1.));
    col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + lit*mix(1.6, 4.2, uDark)*(.6 + .4*L.w));
    vec3 R = reflect(rd, normalize(N + vec3((n - .5)*.05))); col += shine(P.xy + R.xy/max(R.z, .25)*9.)*mix(.03, .05, uDark)*L.w;
    if (m == 31 && hi.x > .002) col = mark(col, uPal[hi.y > .5 ? 1 : 0], hi.x*(hi.z > .5 ? smoothstep(.7, -.7, abs(hexSd(l, 7.)) - 1.)*.75 : .10 + smoothstep(-3.6, -1.6, s)*.55));
    if (m == 32) { vec2 e = goals(p); vec4 E = D(${HEAD}, 0); float a = 1. - smoothstep(1.3, 2.3, e.x), b = 1. - smoothstep(1.3, 2.3, e.y); col = mix(col, uPal[E.y > .5 ? 1 : 0]*mix(.92, .10 + .72*E.x, uDark), a*mix(clamp(.72 + E.x*.33, 0., 1.), 1., uDark)); col = mix(col, uPal[E.w > .5 ? 1 : 0]*mix(.92, .10 + .72*E.z, uDark), b*mix(clamp(.72 + E.z*.33, 0., 1.), 1., uDark)); }
  } else if (m == 33) col = cTile*.42*(amb() + lit*1.6);
  else col = cGroove*(.5 + .5*smoothstep(0., 1.6, s))*(amb()*.8 + cLamp*.45*L.z + lit*mix(1., 3., uDark))*L.w;
  return col + waves(P.xy, g, m == 31 ? smoothstep(-3.2, -.4, s) : m == 32 ? .04 : m == 33 ? .9 : .24, m == 31);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; if (h.m != 20) return ground(P, rd, h.m, h.n);
  vec3 N = h.n; bool one = h.a.w < .5; float n = noise(P.xy*.35)*.6 + noise(P.xy*1.6)*.4, dif = max(dot(N, uKey), 0.), r = hexSd(h.a.xy, A);
  vec3 c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, .98, uDark), col = c*(.98 + .04*n)*(amb()*(.75 + .30*N.z) + cLamp*dif*1.25);
  col += c*(one ? .24 : .04)*h.b.x*uDark*(one ? .75 + .5*smoothstep(0., -A, r) : 1.);      // the light inside a blue one gathers in the middle
  col += pow(max(dot(reflect(rd, N), uKey), 0.), 22.)*mix(.10, .12, uDark);
  if (h.a.z > .5) col += c*smoothstep(-4.6, -3.3, r)*.10;
  col *= mix(1., mix(.42, 1., clamp(h.b.x, 0., 1.)), .85);
  if (h.b.y > .01 && h.a.z > .5) col = mix(col, one ? vec3(.92, .96, 1.) : mix(vec3(.95), uPal[0]*.55, uDark), h.b.y*(1. - smoothstep(-.6, .6, hexSd(h.a.xy, 3.6)))*.9);
  if (h.b.z < .99) { vec3 G = ro - rd*(ro.z/rd.z); vec2 g; vec2 q = cn(G.xy); ivec2 id = cellOf(q); col = mix(ground(G, rd, !real(id) ? 32 : tileSd(q - mid(id), g) < 0. ? 31 : 35, vec3(0, 0, 1)), col, h.b.z*(.72 + .28*smoothstep(-3., -.6, r))); }
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){ if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.; return vec3(0.); }
`;

  // ---------- the stones ----------
  const blank = () => ({ on: false, c: 0, z: 0, s: 0, glow: 1, last: 0, come: null, gone: null, hop: null });
  const disc = Array.from({ length: NN }, blank), tile = Array.from({ length: NN }, () => ({ a: 0, want: 0, c: 0, kind: 0, run: 0, p: 0, pc: 0 })), goal = [{ a: .5, c: 0, run: 0 }, { a: .5, c: 1, run: 0 }];
  let st = null, last = -1, row = new Set(), lit = 0, trip = null;
  const mirror = k => (k % N)*N + Math.floor(k/N), ease = u => u < .5 ? 2*u*u : 1 - (2 - 2*u)*(2 - 2*u)/2;

  // a light runs from the stone just laid through all that is joined with it, and into the side they reach
  function run(k, t0) {
    const c = st.b[k], far = new Map([[k, 0]]), list = [k];
    for (const q of list) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) { const x = q % N + a, y = Math.floor(q/N) + b, n = y*N + x; if (x >= 0 && y >= 0 && x < N && y < N && st.b[n] === c && !far.has(n)) { far.set(n, far.get(q) + 1); list.push(n); } }
    if (list.length > 1) for (const q of list) Object.assign(tile[q], { run: t0 + far.get(q)*45, pc: c });
    goal.forEach((q, i) => { const ends = st.goal[i] === c ? list.filter(k => [0, N - 1].includes(i ? k % N : Math.floor(k/N))) : []; if (ends.length) q.run = t0 + 40 + Math.min(...ends.map(k => far.get(k)))*45; });
  }
  function apply(g, calm, t) {
    const S = window.StageScene, fast = !!g.fast && !S.still, prev = st, fresh = [], gone = []; st = g;
    for (let k = 0; k < NN; k++) { const d = disc[k], c = g.b[k]; if (c >= 0 && (!d.on || d.c !== c)) fresh.push(k); else if (c < 0 && d.on) gone.push(k); }
    const w = g.swap, turned = w && prev && !fast && !calm && !S.still && fresh.length === 1 && fresh[0] === w.to && prev.b[w.from] === w.a && prev.b.every((v, k) => k === w.from || v < 0);
    if (trip && (!w || trip.to !== w.to || fresh.length || gone.length)) trip = null;
    const one = fresh.length === 1 && !!prev && !fast && !turned, mine = one && prev.hot === fresh[0], hit = !one ? 0 : mine ? 95 : 270;
    if (turned) {      // the first stone goes over the long diagonal like a page and comes down in the other colour
      const x = w.from % N, y = Math.floor(w.from/N); trip = { t0: t + 60, dur: 640, to: w.to, a: w.a, b: w.b, off: (y - x)*HW/2, along: (x + y - 10)*HW*.8660254 }; Object.assign(disc[w.from], blank()); Object.assign(disc[w.to], blank(), { on: true, c: w.b, wait: true });
    } else {
      for (const k of fresh) {
        const d = disc[k], [x, y] = at(k); Object.assign(d, { on: true, c: g.b[k], gone: null, hop: null, wait: false, glow: 1 }); if (mine || fast) d.s = 1;
        d.come = S.still ? null : fast ? { t0: t, hold: 0, dur: 130, drop: 10 } : one ? { t0: t, hold: mine ? 0 : 130, dur: mine ? 95 : 140, drop: mine ? 24 : 74, one } : { t0: t + Math.hypot(x, y)*(calm ? 1.1 : .3), hold: 0, dur: 380, drop: 22 };
        if (S.still) { d.s = 1; d.z = 0; }
      }
      for (const k of gone) { const d = disc[k]; Object.assign(d, { on: false, wait: false, come: null, hop: null, gone: { t0: t } }); }
    }
    last = g.last ?? -1; row = new Set(g.line || []);
    // the chain that wins lights up cell by cell, from one side to the other
    if (g.line) { if (!prev || !prev.line) { const pace = Math.min(75, 1000/g.line.length); g.line.forEach((k, i) => { disc[k].hop = { t0: t + hit + 240 + i*pace, i: i*6/g.line.length }; }); lit = t + hit + 240 + g.line.length*pace; } } else for (const d of disc) d.hop = null;
    if (one && !calm && !S.still && !g.line) run(fresh[0], t + hit); for (const q of tile) q.want = 0;
    if (g.to >= 0) Object.assign(tile[g.to], { want: 1, c: g.turn, kind: 1 });
    if (g.cross && g.hot >= 0) Object.assign(tile[g.hot], { want: 1, c: g.turn, kind: 0 });
    goal.forEach((q, i) => { q.c = g.goal[i]; });
  }
  function step(t, dt, S) {
    const low = (high, z) => high + (z - high)*S.side; let busy = false;
    const go = (v, to, ms = 110) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
    const win = st ? st.win : null, told = win === 0 || win === 1;
    if (trip) {
      const u = Math.max(0, Math.min(1, (t - trip.t0)/trip.dur)), a = Math.PI*ease(u); busy = true; trip.a1 = a; trip.z = H/2 + low(Math.min(22 + Math.abs(trip.off)*.45, 62), 20)*Math.sin(a);
      if (u >= 1 || S.still) { const d = disc[trip.to]; d.wait = false; d.s = 1; d.z = 0; const [x, y] = at(trip.to); S.ring({ x, y, c: d.c, size: 145, amp: .36, dur: 700 }); S.onland?.('pane', trip.to); trip = null; }
    }
    disc.forEach((d, k) => {
      const q = tile[k]; q.a = go(q.a, q.want, 90); q.p = 0; if (q.run) { const v = (t - q.run)/560; busy = true; if (v >= 1 || S.still || !d.on) q.run = 0; else if (v > 0) q.p = v < .16 ? v/.16 : Math.pow(1 - (v - .16)/.84, 1.7); }
      if (d.on && !d.wait) {
        if (d.come) {
          const c = d.come, age = t - c.t0, u = Math.max(0, Math.min(1, (age - c.hold)/c.dur)); busy = true; d.s = Math.max(d.s, Math.max(0, Math.min(1, age/(c.one ? 90 : 160)))); d.z = low(c.drop, Math.min(c.drop, 22))*(1 - u*u*u);
          if (u >= 1) { d.come = null; d.z = 0; d.s = 1; if (c.one) { const [x, y] = at(k); S.ring({ x, y, c: d.c, size: 145, amp: .36, dur: 700 }); S.onland?.('pane', k); } }
        } else if (d.hop) { const v = (t - d.hop.t0)/320; busy = true; if (v >= 0 && !d.hop.said) { d.hop.said = true; if (d.hop.i - Math.floor(d.hop.i) < 6/row.size + 1e-6) S.onland?.('turn', Math.floor(d.hop.i) + 1); } if (v >= 1 || S.still) { d.hop = null; d.z = 0; } else if (v > 0) d.z = Math.sin(Math.PI*v)*low(12, 4); }
        else d.z = 0;
        d.glow = go(d.glow, row.size ? row.has(k) ? d.hop && t < d.hop.t0 ? .8 : 1.8 : .3 : 1, row.has(k) ? 110 : 300); d.last = go(d.last, k === last && !row.size && !d.come ? 1 : 0, 90);
      } else if (d.gone) { const u = (t - d.gone.t0)/130; busy = true; d.s = Math.max(0, 1 - u); if (u >= 1 || S.still) Object.assign(d, blank()); }
    });
    if (told && t < lit) busy = true;
    goal.forEach(q => { const c = st ? q.c : 0, on = q.run && t >= q.run; if (q.run) { busy = true; if (t > q.run + 260) q.run = 0; } q.a = go(q.a, !st ? .5 : on && !told ? 1.3 : told ? c === win ? t >= lit ? 1.35 : .7 : .16 : c === st.turn ? .85 : .42, 220); });
    return busy;
  }
  function fill(data) {
    let top = H + 1; data.fill(0);
    disc.forEach((d, k) => { const q = tile[k]; if (d.s > 0 && !d.wait) { data.set([d.z, d.s, 1, d.c], k*4); data.set([d.glow, d.last], (W + k)*4); top = Math.max(top, d.z + H + 1); } const p = q.p*.95; if (q.a > 0 || p > 0) data.set(p > q.a ? [p, q.pc, 0] : [q.a, q.c, q.kind], (2*W + k)*4); });
    if (st && st.hot >= 0 && st.b[st.hot] < 0 && !disc[st.hot].on) { data.set([0, 1, .55, st.turn], st.hot*4); data.set([.9, 0], (W + st.hot)*4); }      // where the hand is: a stone not laid yet
    data.set([goal[0].a, goal[0].c, goal[1].a, goal[1].c], HEAD*4);
    if (trip) { const a = trip.a1 || 0, s = trip.off < 0 ? -1 : 1, v = trip.off*Math.cos(a), z = trip.z || H/2; data.set([.8660254*trip.along - .5*v, .5*trip.along + .8660254*v, z, 1], (W + HEAD)*4); data.set([Math.cos(a), Math.sin(a)*s, trip.a, trip.b], (2*W + HEAD)*4); top = Math.max(top, z + A + 2); }
    return top;
  }
  const W = NN + 1, differ = (a, b, i) => { for (let k = i*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
  // what of the picture changes with the data: a stone's light ends two cells away
  function reach(a, b, add) {
    if (differ(a, b, HEAD)) return add(0, 0, HALF + 60, H);
    for (let k = 0; k < NN; k++) if (differ(a, b, k) || differ(a, b, W + k) || differ(a, b, 2*W + k) || differ(a, b, 3*W + k)) { const [x, y] = at(k), z = Math.max(a[k*4], b[k*4]); add(x, y, 92 + z*.8, z + H); }
    if (differ(a, b, W + HEAD) || differ(a, b, 2*W + HEAD)) for (const d of [a, b]) { const i = (W + HEAD)*4; if (d[i + 3] > .01) add(...wd(d[i], d[i + 1]), 110 + d[i + 2]*.8, d[i + 2] + A); }
  }

  // ---------- the flat board, the pictures, the names of the cells, the hand ----------
  const six = (x, y, r) => 'M' + [0, 1, 2, 3, 4, 5].map(i => { const a = ROT + Math.PI/6 + i*Math.PI/3; return `${(x + r*Math.cos(a)).toFixed(1)} ${(y + r*Math.sin(a)).toFixed(1)}`; }).join('L') + 'z';
  const svg = k => at(k).map(v => v + HALF), wide = r => r*2/Math.sqrt(3), CELL = wide(HW/2 - 1.3), STONE = wide(A), name = k => 'abcdefghijk'[k % N] + (Math.floor(k/N) + 1);
  const corners = [[0, 0], [10, 0], [10, 10], [0, 10]].map(q => spot(...q)), out = (a, b, off) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (b[1] - a[1])/d*off, y = -(b[0] - a[0])/d*off; return [a[0] + x, a[1] + y, b[0] + x, b[1] + y].map(v => +(v + HALF).toFixed(1)); };
  const sides = [0, 1, 2, 3].map(i => { const [a, b, c, d] = out(corners[i], corners[(i + 1) % 4], EDGE); return `M${a} ${b}L${c} ${d}`; }), lines = c => sides.map((d, i) => `<path class="goal c${c[i % 2]}" d="${d}"/>`).join('');
  const slab = 'M' + corners.map(p => p.map(v => (v + HALF).toFixed(1)).join(' ')).join('L') + 'z', cells = '<path class="cell" d="' + Array.from({ length: NN }, (_, k) => six(...svg(k), CELL)).join('') + '"/>', base = c => `<path class="bed" d="${slab}"/>` + lines(c) + cells;
  const point = q => {      // the cell a point lies in; a little way out over the side still counts
    const x = q.x*CO + q.y*SI, y = q.y*CO - q.x*SI, r = y/(1.5*HR) + 5, c = x/HW + 7.5 - r/2; let a = Math.round(c), b = Math.round(r), m = Math.round(-c - r); const da = Math.abs(a - c), db = Math.abs(b - r), dm = Math.abs(m + c + r); if (da > db && da > dm) a = -b - m; else if (db > dm) b = -a - m;
    const u = Math.max(0, Math.min(10, a)), v = Math.max(0, Math.min(10, b)), [px, py] = spot(u, v); return Math.hypot(px - q.x, py - q.y) < HW*.75 ? v*N + u : -1;
  };
  let turnedAt = null;      // a swap on the flat board: when it was first drawn
  function flat(g) {
    let o = base(g.goal); const C = (k, r, cls, man) => `<path class="${cls}"${man ? ` data-p="${g.b[k]},${svg(k).map(v => v.toFixed(1))}"` : ''} d="${six(...svg(k), r)}"/>`, on = new Set(g.line || []);
    if (g.swap && !g.fast && !matchMedia('(prefers-reduced-motion: reduce)').matches) { if (turnedAt?.to !== g.swap.to || turnedAt.b !== g.swap.b) turnedAt = { to: g.swap.to, b: g.swap.b, t: performance.now() }; } else turnedAt = null;
    if (g.to >= 0) o += C(g.to, 9, `to c${g.turn}`);
    for (let k = 0; k < NN; k++) if (g.b[k] >= 0) {
      const p = C(k, STONE, `pc c${g.b[k]}${on.size && !on.has(k) ? ' dim' : ''}`, true), age = turnedAt?.to === k ? performance.now() - turnedAt.t : 1e9;
      if (age < 460) { const [x, y] = at(k), [u, v] = at(g.swap.from); o += `<g class="over" style="--dx:${(u - x).toFixed(1)}px;--dy:${(v - y).toFixed(1)}px;animation-delay:-${Math.round(age)}ms">${p}</g>`; } else o += p;
    }
    if (g.last >= 0 && !on.size) o += C(g.last, 5.4, `last c${g.b[g.last]}`);
    if (g.line) o += `<path class="row" d="M${g.line.map(k => svg(k).map(v => v.toFixed(1)).join(' ')).join('L')}"/>`;
    if (g.hot >= 0 && g.b[g.hot] < 0) { if (g.cross) o += C(g.hot, CELL, 'aim c' + g.turn); o += C(g.hot, STONE, `pc ghost c${g.turn}`); }
    return o;
  }
  // the end of a game as a small picture. b: [cells] 0 | 1 | -1, from the home side
  function picture(b, S, c) {
    const q = ['', '']; b.forEach((v, k) => { if (v >= 0) q[v] += six(...svg(k), STONE); }); const g = `<g transform="scale(${S/524})">`;
    return { under: `${g}<path class="sq" d="${slab}"/>${lines(c)}<path class="hole" d="${Array.from({ length: NN }, (_, k) => six(...svg(k), CELL)).join('')}"/></g>`, over: `<g class="pcs">${g}<path class="pc c0" d="${q[0]}"/><path class="pc c1" d="${q[1]}"/></g></g>` };
  }
  const label = (k, x, y, t) => { const [a, b] = at(k), [u, v] = wd(x, y); return `<text class="tiny" x="${(a + u + HALF).toFixed(1)}" y="${(b + v + HALF + 3).toFixed(1)}">${t}</text>`; };
  const coords = Array.from({ length: N }, (_, i) => label(i, 0, -44, 'abcdefghijk'[i]) + label(i*N, -44*.8660254, 44*.5, i + 1)).join('');

  // Mouse: the stone is shown where it would go, a click lays it. Finger: a short tap on a small board only aims and a second tap lays the
  // stone; holding shows the place in a glass above the finger, letting go lays it. rules: can(state, k), look(state) -> {b, turn, goal}
  function hand(api, rules) {
    let hot = -1, pin = -1, down = null, sure = false, held = 0, glass = null; const board = () => document.getElementById('board').getBoundingClientRect(), dense = () => board().width*HW/524 < 31, near = (q, k) => { const [x, y] = at(k); return Math.hypot(q.x - x, q.y - y) < Math.max(HW*.8, 22*524/board().width); };
    const aim = k => { const was = hot; hot = k >= 0 && rules.can(api.state, k) ? k : -1; return was !== hot; }, lay = k => { if (api.play(k)) { hot = pin = -1; return true; } return false; };
    function show(q) {
      if (!q || hot < 0) { if (glass) glass.hidden = true; return; }
      if (!glass) { glass = document.createElement('div'); glass.className = 'glass'; document.querySelector('.board-wrap').append(glass); }
      const g = rules.look(api.state), [x, y] = svg(hot), w = HW*2.3; let o = base(g.goal); for (let k = 0; k < NN; k++) if (g.b[k] >= 0) o += `<path class="pc c${g.b[k]}" d="${six(...svg(k), STONE)}"/>`;
      glass.innerHTML = `<svg class="flat" viewBox="${x - w} ${y - w} ${2*w} ${2*w}">${o}<path class="pc ghost c${g.turn}" d="${six(x, y, STONE)}"/></svg>`; glass.hidden = false;
      const b = board(), px = (q.x + HALF)/524*b.width, py = (q.y + HALF)/524*b.height; glass.style.left = Math.max(48, Math.min(b.width - 48, px)) + 'px'; glass.style.top = (py > 96 ? py - 92 : py + 100) + 'px';
    }
    return {
      down(q) {
        const k = point(q); sure = false; clearTimeout(held); down = { x: q.x, y: q.y, t: performance.now() }; if (!q.touch) return void aim(k);
        if (pin >= 0 && near(q, pin)) { hot = pin; sure = true; } else { pin = -1; if (aim(k) && hot >= 0) api.sound('pick'); }
        if (dense()) held = setTimeout(() => { if (down) show(q); }, 170);
      },
      move(q, pressed) {
        const k = point(q); if (!q.touch) return aim(k); if (!pressed || !down) return false;
        if (Math.hypot(q.x - down.x, q.y - down.y) < HW*.45 && !down.slid) return false; down.slid = true; sure = false; pin = -1; const c = aim(k); if (dense()) show(q); return c;
      },
      up(q) {
        clearTimeout(held); show(null); const d = down; down = null; if (!d) return; if (!q.touch) { aim(point(q)); if (hot >= 0) lay(hot); return; }
        if (hot < 0) { pin = -1; return; } if (sure || !dense() || d.slid || performance.now() - d.t > 240) { if (!lay(hot)) hot = pin = -1; } else pin = hot;
      },
      leave() { clearTimeout(held); show(null); if (pin < 0) hot = -1; down = null; }, clear() { clearTimeout(held); show(null); hot = pin = -1; down = null; },
      ui: () => ({ hot, cross: pin >= 0 || !!(down && hot >= 0 && dense()) }), hint: () => pin >= 0 ? '한 번 더 누르면 놓아요' : '',
    };
  }
  // a glasshouse late at night: large leaves out of focus under the table, the moon coming through the roof in broad soft bands
  const sky = { mood: () => [0, 0], frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-120. - ro.z)/min(rd.z, -.08))).xy; float leaf = 0., near = exp(-dot(p, p)/800000.);
  for (int i = 0; i < 2; i++) { float f = float(i), cell = 330. - 90.*f; vec2 q = p/cell + f*4.3, c = floor(q); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = c + vec2(x, y), o = q - g - .5 - .3*vec2(hash(g + f) - .5, hash(g + 7.) - .5); float a = hash(g + 13.)*6.28 + .05*sin(uT*.4 + hash(g)*20.); o = vec2(cos(a)*o.x + sin(a)*o.y, cos(a)*o.y - sin(a)*o.x); float w = .20*(1. - o.x*o.x*2.6), e = abs(o.y) - w; leaf = max(leaf, smoothstep(.10, -.12, e)*smoothstep(.62, .40, abs(o.x))*(.55 + .45*hash(g + 21.))*(1. - .25*f)); } }
  float moon = .5 + .5*sin((p.x*.8 + p.y*.6)*.0085 + uT*.03); moon = smoothstep(.35, .95, moon);
  vec3 night = vec3(.010, .010, .021) + vec3(.008, .030, .026)*leaf + vec3(.018, .019, .036)*moon*(.6 + .4*leaf), day = vec3(.86, .87, .91) - vec3(.13, .07, .11)*leaf + .05*moon;
  return mix(day, night*(.6 + .4*near), uDark)*(1. - .25*uHush);
}` };
  window.HexScene = { sky, glsl: { both, view, grid: false }, n: W, rows: 4, loose: { most: 2.6, turn: .20, each(put) { disc.forEach((d, k) => { if (d.s > .5 && !d.wait) put(k, ...at(k), A); }); }, set(d, k, x, y, a) { d.set([x*CO + y*SI, y*CO - x*SI, a], (3*W + k)*4); } }, apply, step, fill, reach, pace: 620, lobby: { roll: .62, zoom: .9 }, at, mirror, name, flat, picture, coords, hand, PITCH: HW };
})();
