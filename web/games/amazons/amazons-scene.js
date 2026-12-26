// What stands on the amazons board (see stage-scene.js): eight orbs of light and the stones their arrows raise. The stones
// block the light, so the bright ground around an orb is the ground it can still reach. Far below the same goes on in a dark hall: two lights wander
// among its pillars, one of each colour, and the shadows of the pillars turn with them. The light of whoever is to move is the brighter one.
//   state: {b: [100] -1 empty | 0 | 1 (an orb of that colour) | 2 a stone, own: {cell: 0|1} whose arrow raised it (shown in a past position),
//           last: {from, to, arrow, c}, sel: cell, dots: [cells], shot: bool (the dots are for the arrow), hot: cell, turn: 0 | 1, win, flip}
//   a cell is rank * 10 + file, rank 0 at the bottom
(() => {
  'use strict';
  const N = 100, PITCH = 50, REST = 16, TOP = 21;
  const both = `
const float PITCH = 50., TH = 22.6, NC = 10.;
/*GRID*/
// D(k, 0) = top, glass, how solid, whose | D(k, 1) = tile: strength, rim, colour, dot (+2: a dot for the arrow)
// D(i, 2) = an orb: x y z light | D(i, 3) = its colour | D(8..9, 2) = ways: from, to | D(8..9, 3) = colour, strength | D(10, 2) = the arrow in flight: x y z light, D(10, 3) = colour
float tone(vec2 id){ return mod(id.x + id.y, 2.)*.13 - .065; }        // two shades, so the diagonals can be read
bool inBoard(vec2 c){ return min(c.x, c.y) >= 0. && max(c.x, c.y) <= 9.; }
vec4 stoneAt(vec2 c){ return D(int((9. - c.y)*10. + c.x), 0); }        // row 0 of the picture is the far rank
// how much of an orb a point sees past the stones
float seen(vec2 P, vec2 L, float z){
  vec2 to = L - P; float len = length(to); if (len < 1.) return 1.;
  vec2 u = to/len, v = vec2(-u.y, u.x), a = P/PITCH + 5., dir = to/PITCH, c = floor(a), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(a - c, c + 1. - a, step(0., dir))*inv;
  float occ = 0., proj = 21.5*(abs(v.x) + abs(v.y)) - 5.;
  for (int i = 0; i < 12; i++) {
    if (inBoard(c)) { vec4 s = stoneAt(c); if (s.x > z + 2.) { vec2 o = cellAt(c) - P; float pen = proj - abs(dot(o, v)), far = clamp(dot(o, u)/len, .05, 1.), w = 2.5 + 9.*(1. - far)/far*.35; occ = max(occ, smoothstep(-w*.4, w, pen)*smoothstep(z + 2., z + 13., s.x)); } }
    if (min(tm.x, tm.y) > 1.) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
  return 1. - occ;
}
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; bool onTable = slabSd(p) < 0.;
  for (int i = 0; i < 8; i++) {
    vec4 q = D(i, 2); if (q.w < .01) continue; float d2 = dot(q.xy - p, q.xy - p), e = q.w*26./sqrt(d2 + 676.)*1.0/(1. + d2/5200.)*smoothstep(52000., 15000., d2);
    if (e > .002) s[D(i, 3).x > .5 ? 1 : 0] += e*(onTable ? seen(p, q.xy, 0.) : .7);
    float d = length(p - q.xy - dn*(q.z - 4.)*.8); if (onTable) s.w *= 1. - .3*exp(-max(length(p - q.xy) - 9., 0.)/6.)*exp(-(q.z - 16.)/20.);
  }
  for (int k = 8; k < 10; k++) { vec4 w = D(k, 2), c = D(k, 3); if (c.y < .01) continue; vec2 e = w.zw - w.xy; float m = clamp(dot(p - w.xy, e)/max(dot(e, e), 1.), 0., 1.), d = length(p - w.xy - e*m); s[c.x > .5 ? 1 : 0] += c.y*exp(-d*d/70.)*(.25 + .75*m); }
  { vec4 q = D(10, 2); if (q.w > .01) { float d2 = dot(q.xy - p, q.xy - p); s[D(10, 3).x > .5 ? 1 : 0] += q.w*1.2/(1. + d2/700.); } }
  if (onTable) {
    vec2 q = floor(p/PITCH + 5.);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = q + vec2(i, j); if (!inBoard(c)) continue; vec4 a = stoneAt(c); if (a.x < 1.) continue; vec2 o = p - cellAt(c), off = dn*a.x;
      float m = clamp(dot(o, off)/dot(off, off), 0., 1.);
      s.z *= mix(1., mix(.18, 1., smoothstep(-2., 4., box2(o - off*m, vec2(21.), 5.))), a.z); s.w *= 1. - .42*exp(-max(box2(o, vec2(21.5), 5.), 0.)/6.)*a.z;
    }
  }
  return s;
}
`;
  const view = `
void pieces(vec3 ro, vec3 rd, inout Hit h){
  uint m = near(); while (m != 0u) { int i = low(m); vec4 p = D(i, 2); if (p.w < -.5) continue; vec3 q = ro - p.xyz; float b = dot(q, rd), c = dot(q, q) - 256., k = b*b - c; if (k > 0. && -b - sqrt(k) < h.t) { h.t = -b - sqrt(k); h.m = 21; h.n = (ro + rd*h.t - p.xyz)/16.; h.a = p; h.b = D(i, 3); } }
  if (rd.z > -.001) return;
  vec2 A = (ro + rd*((uTop - ro.z)/rd.z)).xy/PITCH + 5., B = (ro + rd*(-ro.z/rd.z)).xy/PITCH + 5., dir = B - A, c = floor(A), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(A - c, c + 1. - A, step(0., dir))*inv;
  for (int i = 0; i < 9; i++) {
    if (inBoard(c)) {
      vec4 a = stoneAt(c);
      if (a.x > -GD + .5) {
        vec3 b = vec3(21.6, 21.6, (a.x + 12.)*.5), o = ro - vec3(cellAt(c), a.x - b.z), m = 1./rd, k = abs(m)*b, n1 = -m*o - k, n2 = -m*o + k; float t = max(max(n1.x, n1.y), n1.z), te = min(min(n2.x, n2.y), n2.z);
        if (t < te && t > 0.) {
          vec3 q; bool ok = false;
          for (int s = 0; s < 7; s++) { q = o + rd*t; vec3 e = max(abs(q) - b + 4.5, 0.); float d = length(e) - 4.5; if (d < .05) { ok = true; break; } t += d; if (t > te) break; }
          if (ok && t < h.t) { vec3 e = max(abs(q) - b + 4.5, 0.); h.t = t; h.m = 22; h.n = normalize(sign(q)*e + 1e-5); h.a = a; h.b = vec4(q.xy, cellAt(c)); return; }
        }
      }
    }
    if (min(tm.x, tm.y) > 1.) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
}
vec3 ground(vec3 P, vec3 rd, int m, vec3 N){
  vec2 id = clamp(floor(P.xy/PITCH + 5.), 0., 9.); vec4 t = D(int((9. - id.y)*10. + id.x), 1); vec3 c = uPal[t.z > .5 ? 1 : 0], col = stone(P, rd, m, N, shine(P.xy), t, c);
  if (m != 11 || t.w < .01) return col;
  vec2 q = P.xy - cellAt(id); bool shot = t.w > 1.5; float a = shot ? t.w - 2. : t.w;
  float k = shot ? smoothstep(1.7, .7, abs(box2(q, vec2(7.5), 2.5))) : smoothstep(6., 4.6, length(q));                // a place to go to; a place for the stone
  return mark(col, c, a*k*mix(.66, .95, uDark));
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t;
  if (h.m == 21) {
    float f = max(dot(h.n, -rd), 0.), on = clamp(h.a.w*1.3, .12, 1.); vec3 c = uPal[h.b.x > .5 ? 1 : 0];
    vec3 col = (c*(.75 + 1.7*f*f) + vec3(1., .985, .97)*pow(f, 7.)*.85)*on + c*.08;
    return col + pow(max(dot(reflect(rd, h.n), uKey), 0.), 90.)*.5;
  }
  if (h.m != 22) return ground(P, rd, h.m, h.n);
  vec4 a = h.a; vec3 N = h.n; float topk = smoothstep(.5, .95, N.z), n = noise(P.xy*.23 + P.z*.2), e = 21.6 - max(abs(h.b.x), abs(h.b.y)), rim = smoothstep(5., 1., topk > .5 ? e : a.x - P.z);
  vec3 own = uPal[a.w > .5 ? 1 : 0], base = cWall*(.86 + .14*n)*mix(1., .8, uDark), thru = vec3(0.);
  for (int i = 0; i < 8; i++) { vec4 q = D(i, 2); if (q.w < .01) continue; vec3 d = q.xyz - P; thru += uPal[D(i, 3).x > .5 ? 1 : 0]*q.w/(1. + dot(d, d)/1700.); }
  float foot = mix(.5 + .5*smoothstep(-4., 14., P.z), 1., topk); vec2 way = h.b.zw + normalize(h.b.xy + 1e-4)*(abs(h.b.x) + abs(h.b.y) > 1. ? 26. : 0.);
  vec3 side = shine(P.xy + N.xy*4.5);
  vec3 col = base*(amb()*foot + cLamp*max(dot(N, uKey), 0.)*1.05*foot + thru*.5*topk + side*(1. - topk)*mix(1.2, 2.6, uDark));
  col += base*rim*(cLamp*.22 + thru*.3);
  if (a.y > .01 || a.z < .99) {                             // raised by an arrow: coloured glass at first, then stone
    col = mix(col, own*(.30 + rim*1.2) + rim*.22, a.y);
    if (a.z < .99) { float t = -ro.z/rd.z; vec3 G = ro + rd*t; Hit g; g.t = 1e6; table(ro, rd, t, g); col = mix(ground(G, rd, g.m, g.n), col, a.z*(.6 + .4*rim)); }
  }
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); if (uCut < .5 && (ro + rd*T).z < .6 - SLAB) gA = 0.;
  for (int i = 0; i < 11; i++) { if (i == 8 || i == 9) continue; vec4 q = D(i, 2); if (q.w < .01) continue; vec3 d = q.xyz - ro; float t = clamp(dot(d, rd), 0., T + 12.), b = length(d - rd*t); s += uPal[D(i, 3).x > .5 ? 1 : 0]*q.w*(exp(-b/13.)*.30 + exp(-b/48.)*.045) + (i == 10 ? vec3(1.)*q.w*exp(-b*b/14.) : vec3(0.)); }
  s *= mix(.5, 1., uDark); return gA < .5 ? s*s*s/(s*s + .035) : s;
}
`;

  const at = k => [((k % 10) - 4.5)*PITCH, (4.5 - Math.floor(k/10))*PITCH];
  const block = Array.from({ length: N }, () => ({ z: -8, to: -8, from: -8, t0: 0, dur: 1, glass: 0, own: 0, tint: 0 }));
  const tile = Array.from({ length: N }, () => ({ a: 0, rim: 0, c: 0, dot: 0, shot: 0, want: 0, wrim: 0, wdot: 0 }));
  let orbs = [], st = null, ways = [], bolt = null, hot = -1;
  const out = t => 1 - Math.pow(1 - t, 3), ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2;

  function apply(g, calm, t) {
    const prev = st, fast = !!g.fast && !StageScene.still; st = g; hot = g.hot ?? -1;
    if (fast) {      // stepped through quickly: whatever is on its way goes straight to its place
      bolt = null; ways = []; for (const o of orbs) if (!o.landed || t < o.t0 + (o.wind || 0) + o.dur) o.chase = o.landed = true;
      for (const q of block) if (q.shot || t < q.t0) { q.from = q.z; q.t0 = t; q.dur = 180; q.shot = false; }
    }
    // the same orbs as before, each to its new cell
    for (const c of [0, 1]) {
      const now = []; g.b.forEach((v, k) => { if (v === c) now.push(k); });
      const mine = orbs.filter(o => o.c === c), stay = mine.filter(o => now.includes(o.cell)), free = now.filter(k => !stay.some(o => o.cell === k)), move = mine.filter(o => !stay.includes(o));
      for (const k of free) {
        const [x, y] = at(k); let o = move.sort((p, q) => Math.hypot(p.tx - x, p.ty - y) - Math.hypot(q.tx - x, q.ty - y)).shift();
        if (!o) { orbs.push(o = { c, cell: k, x, y, tx: x, ty: y, fx: x, fy: y, z: REST, i: 0, t0: -1e9, dur: 1, hop: 0, landed: true, up: 0, glow: 1 }); continue; }
        o.fx = o.x; o.fy = o.y; o.tx = x; o.ty = y; o.cell = k; o.t0 = t; const far = Math.hypot(x - o.fx, y - o.fy); o.wind = calm || StageScene.still ? 0 : 120; o.dur = StageScene.still ? 1 : calm ? 900 : 130 + far*.40; o.hop = calm ? 22 : 9; o.calm = calm; o.landed = calm || fast; o.chase = fast;
        if (!calm && !fast) { ways = ways.filter(w => w.o !== o); ways.push({ o, x: o.fx, y: o.fy, t0: t + o.wind, dur: 800, c }); }
      }
      orbs = orbs.filter(o => o.c !== c || !move.includes(o));
    }
    // stones: one new one is an arrow's; several at once (another position) come up together
    const fresh = [];
    for (let k = 0; k < N; k++) {
      const q = block[k], stands = g.b[k] === 2; q.own = g.own?.[k] ?? q.own; q.tint = g.own ? 1 : 0;
      if (stands && q.to < 0) fresh.push(k);
      else if (!stands && q.to > 0) { q.from = q.z; q.to = -8; q.t0 = t + (calm ? Math.random()*250 : 0); q.dur = StageScene.still ? 1 : fast ? 180 : 300; q.shot = false; }
    }
    const one = fresh.length === 1 && prev && !fast && !StageScene.still, mover = one && g.last ? orbs.find(o => o.cell === g.last.to) : null, wait = mover && t - mover.t0 < mover.dur ? mover.wind + mover.dur + 60 : 0;
    fresh.forEach(k => {
      const q = block[k]; q.from = q.z; q.to = TOP;
      if (one && g.last) {
        const [x, y] = at(k), [x0, y0] = at(g.last.to), load = 210, fly = 45 + Math.hypot(x - x0, y - y0)*.27;
        bolt = { x0, y0, x, y, load: t + wait, t0: t + wait + load, dur: fly, c: g.last.c, k }; q.own = g.last.c; q.t0 = t + wait + load + fly; q.dur = 900; q.shot = true; q.said = false;      // light gathers, flies, and the stone bursts up where it strikes
      } else { q.t0 = t + (calm ? 120 + Math.random()*260 : 0); q.dur = StageScene.still ? 1 : fast ? 180 : 420; q.shot = false; }
    });
    const dots = new Set(g.dots || []), late = one ? 900 : prev && ways.some(w => w.t0 > t) ? 330 : 0;
    for (let k = 0; k < N; k++) {
      const q = tile[k], L = g.last; q.wdot = dots.has(k) && k !== hot ? 1 : 0; if (q.wdot) { q.shot = g.shot ? 1 : 0; q.c = g.turn; if (late && q.dot < .05) q.wait = t + late; }
      const to = k === hot ? [.17, 2] : L && k === L.to ? [.14, .9] : L && k === L.from ? [.07, .5] : [0, 0]; q.want = to[0]; q.wrim = to[1]; if (to[0]) q.c = k === hot ? g.turn : L.c;
    }
  }
  function step(t, dt, S) {
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/110), go = (v, to, k = k1) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return v + d*k; };
    const k2 = 1 - Math.exp(-dt/70);
    for (const o of orbs) {
      if (o.chase) { o.x = go(o.x, o.tx, k2); o.y = go(o.y, o.ty, k2); if (Math.hypot(o.x - o.tx, o.y - o.ty) < .2) { o.chase = false; o.t0 = -1e9; } }
      const age = t - o.t0 - (o.wind || 0), q = Math.min(1, age/o.dur), pull = o.wind && age < 0 ? Math.sin(Math.PI*.5*(1 + age/o.wind)) : 0, v = Math.max(0, q), up = st && st.sel === o.cell ? 1 : 0;
      const e = o.calm ? ease(v) : (1 - Math.pow(1 - Math.pow(v, 1.7), 3.4)) - pull*11/Math.max(50, Math.hypot(o.tx - o.fx, o.ty - o.fy));      // drawn back a little, then gone
      if (!o.chase) o.x = q < 1 ? o.fx + (o.tx - o.fx)*e : o.tx; if (!o.chase) o.y = q < 1 ? o.fy + (o.ty - o.fy)*e : o.ty; o.up = go(o.up, up);
      o.z = REST + (q < 1 && !o.chase ? o.hop*Math.sin(Math.PI*v) - pull*3 : 0) + o.up*9; if (q < 1) busy = true; else if (!o.landed) { o.landed = true; S.ring({ x: o.tx, y: o.ty, c: o.c, size: 135, amp: .7, dur: 800 }); S.onland?.('orb', o.cell); }
      const w = st?.win, want = w === undefined || w === null ? (.46 + .40*o.up)*(st && st.dim === o.c ? .8 : 1) : w === o.c ? 1.1 : .05; o.i = go(o.i, want, S.still ? 1 : 1 - Math.exp(-dt/(w == null ? 170 : 420)));
    }
    ways = ways.filter(w => t - w.t0 < w.dur); if (ways.length) busy = true;
    if (bolt) { busy = true; if (t > bolt.load && !bolt.loud) { bolt.loud = true; S.onland?.('load', bolt.k); } if (t > bolt.t0 && !bolt.said) { bolt.said = true; S.onland?.('shot', bolt.k); } if (t > bolt.t0 + bolt.dur + 700) bolt = null; }
    for (let k = 0; k < N; k++) {
      const q = block[k], u = Math.max(0, Math.min(1, (t - q.t0)/q.dur));
      if (q.z !== q.to || u < 1) {
        busy = busy || u < 1; q.z = q.to > 0 ? q.from + (q.to - q.from)*(q.shot ? (v => v >= 1 ? 1 : 1 + 2.9*Math.pow(v - 1, 3) + 1.9*Math.pow(v - 1, 2))(Math.min(1, u*3.6)) : out(u)) : q.from + (q.to - q.from)*u*u;
        if (q.shot && u > .02 && !q.said) { q.said = true; const [x, y] = at(k); S.ring({ x, y, c: q.own, size: 260, amp: .75, dur: 950 }); S.onland?.('stone', k); }
        q.glass = q.shot ? 1 - Math.max(0, Math.min(1, (u - .28)/.7)) : 0; if (u >= 1) { q.z = q.to; q.glass = 0; q.shot = false; }
      }
      q.mix = go(q.mix || 0, q.tint*.34);
      const m = tile[k], late = m.wait && t < m.wait; if (late) busy = true; m.a = go(m.a, m.want); m.rim = go(m.rim, m.wrim); m.dot = go(m.dot, late ? 0 : m.wdot);
    }
    return busy;
  }
  function fill(data, t) {
    let top = 1; data.fill(0);
    for (let k = 0; k < N; k++) {
      const q = block[k], m = tile[k]; data.set([q.z, Math.max(q.glass, q.mix || 0), 1, q.own], k*4); data.set([m.a, m.rim, m.c, m.dot > .01 ? m.dot + 2*m.shot : 0], (N + k)*4); top = Math.max(top, q.z + 1);
    }
    if (st?.shot && hot >= 0 && st.b[hot] < 0) { data.set([TOP, 1, .62, st.turn], hot*4); top = Math.max(top, TOP + 1); }      // where the arrow would raise a stone
    for (let i = 0; i < 8; i++) { const o = orbs[i]; data.set(o ? [o.x, o.y, o.z, o.i] : [0, 0, 0, -1], (2*N + i)*4); if (o) data.set([o.c, 0, 0, 0], (3*N + i)*4); }
    ways.slice(-1).forEach(w => { const k = 1 - (t - w.t0)/w.dur; data.set([w.x, w.y, w.o.x, w.o.y], (2*N + 8)*4); data.set([w.c, .55*k*k, 0, 0], (3*N + 8)*4); });
    if (bolt && t > bolt.load && t <= bolt.t0) { const u = (t - bolt.load)/(bolt.t0 - bolt.load); data.set([bolt.x0, bolt.y0, 22 + 14*u, .15 + 1.25*u*u], (2*N + 10)*4); data.set([bolt.c, 0, 0, 0], (3*N + 10)*4); top = Math.max(top, 40); }
    if (bolt && t > bolt.t0) {
      const u = Math.min(1, (t - bolt.t0)/bolt.dur), x = bolt.x0 + (bolt.x - bolt.x0)*u, y = bolt.y0 + (bolt.y - bolt.y0)*u, fade = Math.max(0, 1 - (t - bolt.t0 - bolt.dur)/600);
      data.set([bolt.x0, bolt.y0, x, y], (2*N + 9)*4); data.set([bolt.c, 1.1*fade*fade, 0, 0], (3*N + 9)*4);
      if (u < 1) { data.set([x, y, 34 - 20*u, 1.6], (2*N + 10)*4); data.set([bolt.c, 0, 0, 0], (3*N + 10)*4); }
    }
    return top;
  }
  // for the renderer: where an orb is, and what of the picture changes with what. The light of an orb ends 228 away, its haze is below a step of colour at 300;
  // a stone that rises can stand in the light of any orb; the arrow in flight lights everything
  const boxes = (d, put) => { for (let i = 0; i < 8; i++) { const k = (2*N + i)*4; if (d[k + 3] >= -.5) put(i, d[k], d[k + 1], 16, d[k + 2] - 16, d[k + 2] + 16); } };
  function reach(a, b, add) {
    const differ = (i, r) => { for (let k = (r*N + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = 0; i < 11; i++) if (differ(i, 2) || differ(i, 3)) for (const d of [a, b]) {
      const k = (2*N + i)*4, on = i === 8 || i === 9 ? d[(3*N + i)*4 + 1] >= .01 : d[k + 3] >= -.5; if (!on) continue;
      if (i === 10) { if (d[k + 3] > .01) add(0, 0, 400, 40); } else if (i > 7) { add(d[k], d[k + 1], 44, TOP); add(d[k + 2], d[k + 3], 44, TOP); } else add(d[k], d[k + 1], 300, d[k + 2] + 16);
    }
    for (let k = 0; k < N; k++) { const [x, y] = at(k); if (a[k*4] !== b[k*4]) add(x, y, 300, TOP + 12); else if (differ(k, 0)) add(x, y, 82, TOP + 12); if (differ(k, 1)) add(x, y, 27); }
  }
  // the hall: how bright each player's light is there
  let glow = [.6, .6], when = 0;
  function mood() {
    const t = performance.now(), dt = Math.min(100, t - when), w = st?.win; when = t;
    glow = glow.map((v, i) => { const to = !st ? .6 : w != null ? (w === i ? 1.25 : .06) : st.turn === i ? 1 : .42; return v + (to - v)*(1 - Math.exp(-dt/900)); }); return glow;
  }
  const sky = { mood, frag: `
const vec3 PILLAR[12] = vec3[12](vec3(-330., -560., 62.), vec3(-60., -640., 54.), vec3(255., -520., 66.), vec3(-420., -150., 58.), vec3(420., -90., 60.), vec3(-400., 260., 64.), vec3(-215., 610., 58.), vec3(95., 560., 66.), vec3(390., 420., 56.), vec3(820., -330., 70.), vec3(-850., -20., 72.), vec3(830., 300., 66.));
// one light over the floor at p, behind the pillars that stand in its way
float beam(vec2 p, vec2 l, float reach){
  vec2 d = l - p; float len = max(length(d), 1.), s = 1./(1. + dot(d, d)/(reach*reach)); vec2 u = d/len;
  for (int i = 0; i < 12; i++) { vec2 c = PILLAR[i].xy - p; float t = dot(c, u); if (t < 0. || t > len) continue; float w = 6. + 34.*t/len; s *= smoothstep(-w, w, abs(c.x*u.y - c.y*u.x) - PILLAR[i].z*.86); }
  return s;
}
vec3 sky(vec3 ro, vec3 rd){
  vec3 dir = rd/min(rd.z, -.10); vec2 p = (ro + dir*(-430. - ro.z)).xy; float t = uT;
  vec2 A = vec2(210.*sin(t*.070 + .6), 455. + 95.*sin(t*.053)), B = vec2(-190.*sin(t*.061 + 1.1), -430. + 100.*cos(t*.047)); A.x += 130.*sin(t*.031); B.x += 150.*cos(t*.037);
  float la = uPool.x*(1. + .05*sin(t*1.7)), lb = uPool.y*(1. + .05*sin(t*1.9 + 2.)), a = beam(p, A, 215.)*la, b = beam(p, B, 215.)*lb;
  // large worn slabs, every second row set off by half
  float row = floor(p.y/260.); vec2 q = vec2(p.x + 130.*mod(row, 2.), p.y)/260., f = abs(fract(q) - .5); float joint = smoothstep(.470, .498, max(f.x, f.y)), n = noise(p*.013)*.6 + noise(p*.045)*.4, tone = hash(floor(q) + 3.);
  vec3 stoneN = vec3(.052, .055, .070)*(.70 + .42*n + .10*tone)*(1. - .32*joint), stoneD = vec3(1.10, 1.07, 1.12)*(.90 + .10*n + .06*tone)*(1. - .07*joint), ca = uPal[0], cb = uPal[1];
  vec3 night = stoneN*(.07 + (ca*a + cb*b)*2.1), day = stoneD*(1. - .16*(1. - clamp(a*1.3 + b*1.3, 0., 1.))) * mix(vec3(1.), ca*.7 + .45, min(a*.55, .5)) * mix(vec3(1.), cb*.7 + .45, min(b*.55, .5));
  // the pillars, seen from above: their heads are dark, the side towards a light is lit
  for (int i = 0; i < 12; i++) {
    vec3 k = PILLAR[i]; vec2 h = (ro + dir*(-250. - ro.z)).xy - k.xy; float r = length(h), in1 = smoothstep(3., -3., r - k.z); vec2 g = (ro + dir*(-340. - ro.z)).xy - k.xy; float body = smoothstep(3., -3., min(length(g), r) - k.z*.90);
    vec2 da = A - k.xy, db = B - k.xy, m = normalize(g + .01); float fa = la*max(dot(m, normalize(da)), 0.)/(1. + dot(da, da)/90000.), fb = lb*max(dot(m, normalize(db)), 0.)/(1. + dot(db, db)/90000.); vec3 lit = ca*fa + cb*fb;
    night = mix(night, vec3(.0022, .0024, .0042) + lit*.075, body); day = mix(day, vec3(.72, .70, .78) + lit*.10, body); float ring = smoothstep(9., 2., abs(r - k.z + 8.)); night = mix(night, vec3(.0030, .0033, .0056) + lit*.02 + (ca*la + cb*lb)*.0022*ring, in1); day = mix(day, vec3(1.22, 1.19, 1.25) - .10*ring, in1);
  }
  // mist drifting through, bright where a light is in it
  vec2 w = p*.0030 + vec2(t*.020, -t*.012); float mist = smoothstep(.36, .80, noise(w + .6*noise(w*1.9 - t*.02))*.65 + noise(w*2.7 + 9.)*.35); float ga = la/(1. + dot(p - A, p - A)/52000.), gb = lb/(1. + dot(p - B, p - B)/52000.);
  night += (ca*ga + cb*gb)*(.012 + .062*mist) + vec3(.0028, .0030, .0060)*mist; day = mix(day, vec3(1.5, 1.46, 1.5), mist*.30) - (1. - ca)*ga*.34 - (1. - cb)*gb*.34;
  return mix(day, night, uDark)*(1. - .22*uHush);
}` };
  window.AmazonsScene = { sky, glsl: { both, view, grid: true }, n: N, rows: 4, apply, step, fill, boxes, reach, pace: 1500, lobby: { roll: -.5 } };
})();
