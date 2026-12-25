// What stands on the amazons board (see stage-scene.js): eight orbs of light on a frozen lake, and the holes their arrows
// break in the ice. The ice is kept quiet and light, the water black: what is closed is seen at a glance.
//   state: {b: [100] -1 empty | 0 | 1 (an orb of that colour) | 2 a hole, own: {cell: 0|1} whose arrow raised it (shown in a past position),
//           last: {from, to, arrow, c}, sel: cell, dots: [cells], shot: bool (the dots are for the arrow), hot: cell, turn: 0 | 1, win, flip}
//   a cell is rank * 10 + file, rank 0 at the bottom
(() => {
  'use strict';
  const N = 100, PITCH = 50, REST = 16, TOP = 21;
  const both = `
const float PITCH = 50., TH = 22.6, NC = 10.;
/*GRID*/
// D(k, 0) = how far open (21 = all of it), how much of its owner's colour, how solid, whose | D(k, 1) = tile: strength, rim, colour, dot (+2: a dot for the arrow)
// D(i, 2) = an orb: x y z light | D(i, 3) = its colour | D(8..9, 2) = ways: from, to | D(8..9, 3) = colour, strength | D(10, 2) = the arrow in flight: x y z light, D(10, 3) = colour
float tone(vec2 id){ return mod(id.x + id.y, 2.)*.13 - .065; }        // two shades, so the diagonals can be read
bool inBoard(vec2 c){ return min(c.x, c.y) >= 0. && max(c.x, c.y) <= 9.; }
vec4 stoneAt(vec2 c){ return D(int((9. - c.y)*10. + c.x), 0); }        // row 0 of the picture is the far rank
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; bool onTable = slabSd(p) < 0.;
  for (int i = 0; i < 8; i++) {
    vec4 q = D(i, 2); if (q.w < .01) continue; float d2 = dot(q.xy - p, q.xy - p), e = q.w*26./sqrt(d2 + 676.)*1.0/(1. + d2/5200.)*smoothstep(52000., 15000., d2);
    if (e > .002) s[D(i, 3).x > .5 ? 1 : 0] += e*.62;
    float d = length(p - q.xy - dn*(q.z - 4.)*.8); if (onTable) s.w *= 1. - .3*exp(-max(length(p - q.xy) - 9., 0.)/6.)*exp(-(q.z - 16.)/20.);
  }
  for (int k = 8; k < 10; k++) { vec4 w = D(k, 2), c = D(k, 3); if (c.y < .01) continue; vec2 e = w.zw - w.xy; float m = clamp(dot(p - w.xy, e)/max(dot(e, e), 1.), 0., 1.), d = length(p - w.xy - e*m); s[c.x > .5 ? 1 : 0] += c.y*exp(-d*d/70.)*(.25 + .75*m); }
  { vec4 q = D(10, 2); if (q.w > .01) { float d2 = dot(q.xy - p, q.xy - p); s[D(10, 3).x > .5 ? 1 : 0] += q.w*1.2/(1. + d2/700.); } }
  return s;
}
`;
  const view = `
void pieces(vec3 ro, vec3 rd, inout Hit h){
  uint m = near(); while (m != 0u) { int i = low(m); vec4 p = D(i, 2); if (p.w < -.5) continue; vec3 q = ro - p.xyz; float b = dot(q, rd), c = dot(q, q) - 256., k = b*b - c; if (k > 0. && -b - sqrt(k) < h.t) { h.t = -b - sqrt(k); h.m = 21; h.n = (ro + rd*h.t - p.xyz)/16.; h.a = p; h.b = D(i, 3); } }
}
vec3 ground(vec3 P, vec3 rd, int m, vec3 N){
  vec2 id = clamp(floor(P.xy/PITCH + 5.), 0., 9.); vec4 t = D(int((9. - id.y)*10. + id.x), 1); vec3 c = uPal[t.z > .5 ? 1 : 0], col = stone(P, rd, m, N, shine(P.xy), t, c); vec2 q = P.xy - cellAt(id);
  if (m != 11) return col;
  col = mix(col, dot(col, vec3(.30, .45, .25))*mix(vec3(.94, 1.0, 1.05), vec3(.86, 1.42, 1.98), uDark), .78)*(.97 + .06*noise(P.xy*.045));      // clear ice
  vec4 a0 = stoneAt(id);
  if (a0.x > .3) {                                          // broken: black water in a ragged edge of ice
    float open = clamp(a0.x/21., 0., 1.), an = atan(q.y, q.x), jag = (noise(vec2(an*2.6 + id.x*7.1, id.y*5.3)) - .5)*3.4 + (noise(vec2(an*7. + id.y*3.7, id.x*9.1)) - .5)*1.2, e = box2(q, vec2(20.6), 7.) + jag + (1. - open)*22.;
    float px = 1.2, in1 = smoothstep(px, -px, e), wall = smoothstep(px, -px, box2(q - normalize(uKey.xy)*2.8, vec2(20.6), 7.) + jag + (1. - open)*22.); vec3 own = uPal[a0.w > .5 ? 1 : 0];
    vec3 deep = mix(vec3(.085, .165, .225), vec3(.0035, .009, .015), uDark), rim = mix(vec3(.60, .76, .84), vec3(.36, .50, .60), uDark); rim = mix(rim, own, min(a0.y, .7));
    col = mix(col, mix(rim, deep, wall), in1*a0.z); col += rim*.35*exp(-abs(e)/1.3)*(1. - in1)*a0.z;
  }
  if (t.w < .01) return col; bool shot = t.w > 1.5; float a = shot ? t.w - 2. : t.w;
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
  return ground(P, rd, h.m, h.n);
}
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 s = vec3(0.); if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.;
  if (gA < .5) return s;
  for (int i = 0; i < 11; i++) { if (i == 8 || i == 9) continue; vec4 q = D(i, 2); if (q.w < .01) continue; vec3 d = q.xyz - ro; float t = clamp(dot(d, rd), 0., T + 12.), b = length(d - rd*t); s += uPal[D(i, 3).x > .5 ? 1 : 0]*q.w*(exp(-b/11.)*.20 + exp(-b/48.)*.018) + (i == 10 ? vec3(1.)*q.w*exp(-b*b/14.) : vec3(0.)); }
  return s*mix(.5, 1., uDark);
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
        if (q.shot && u > .02 && !q.said) { q.said = true; const [x, y] = at(k); S.ring({ x, y, c: q.own, size: 190, amp: .45, dur: 800 }); S.onland?.('ice', k); }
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
      const q = block[k], m = tile[k]; data.set([Math.max(0, Math.min(TOP, q.z)), Math.max(q.glass, q.mix || 0), 1, q.own], k*4); data.set([m.a, m.rim, m.c, m.dot > .01 ? m.dot + 2*m.shot : 0], (N + k)*4);
    }
    if (st?.shot && hot >= 0 && st.b[hot] < 0) { data.set([TOP, 1, .62, st.turn], hot*4); }      // where the arrow would break the ice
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
  window.AmazonsScene = { glsl: { both, view, grid: true }, n: N, rows: 4, loose: { carry: true, most: 5, each(put) { orbs.slice(0, 8).forEach((o, i) => { if (o) put(i, o.x, o.y, 18); }); }, set(d, i, x, y) { d[(2*N + i)*4] += x; d[(2*N + i)*4 + 1] += y; } }, apply, step, fill, boxes, reach, pace: 1500, lobby: { roll: -.5 },
    // snow on the lake around the board, with a slow green light of the sky on it
    sky: { mood: () => [0, 0], frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-60. - ro.z)/min(rd.z, -.08))).xy, q = vec2(p.x*.8 + p.y*.6, p.y*.8 - p.x*.6); float d = noise(q*vec2(.0030, .0085) + 3.)*.65 + noise(q*vec2(.008, .022))*.35, near = exp(-dot(p, p)/700000.);
  float a = smoothstep(.35, .85, noise(vec2(q.x*.0016 + uT*.018, q.y*.0011 - uT*.010)));
  vec3 night = mix(vec3(.007, .014, .024), vec3(.040, .062, .088), d) + vec3(.004, .042, .032)*a*(.5 + .5*d), day = mix(vec3(.74, .81, .87), vec3(.93, .96, .98), d) - vec3(.05, .0, .015)*a;
  return mix(day, night*(.55 + .45*near), uDark)*(1. - .25*uHush);
}` } };
})();
