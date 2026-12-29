// What stands on the reversi board (see stage-scene.js): smooth pebbles with two faces, blue and pale, on shallow still water. A new stone
// sends one ring over the water, on past the board. It hangs for a moment, drops, and the rows it closes snap over one after another, quicker and quicker, away from where it hit.
//   state: {b: [64] -1 empty | 0 | 1 (the player's colour), last: cell, dots: [cells], hot: cell, turn: 0 | 1, will: [cells], win: 0 | 1 | -1, flip}
(() => {
  'use strict';
  // C: squares a side; cut: a table of ten without the three squares in each corner
  const make = (C, cut) => {
  const N = C*C, PITCH = 496/C, Q = PITCH/62, DR = 24.5*Q, DH = 6.2*Math.min(1.12, Q), f = v => v.toFixed(3), mid = (C - 1)/2;
  const both = `
const float PITCH = ${f(PITCH)}, TH = ${f(PITCH/2 - 2.5)}, NC = ${C}.;
/*GRID*/
const float DR = ${f(DR)}, DH = ${f(DH)};
float tone(vec2 id){ return 0.; }                 // how much lighter a tile is than its neighbours
// D(0, 4) = the ring on the water: x y, how far it has got, how strong
// D(k, 0) = lift, angle, axis, size | D(k, 1) = colour of the upper face, glow, how solid, colour share of the light | D(k, 2) = tile: strength, rim, colour, dot | D(k, 3) = pushed askew: x y
vec4 light(vec2 p){
  vec2 q = floor(p/PITCH + NC*.5); vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > NC - 1.) continue;
    int k = int(c.y*NC + c.x); vec2 at = (c - NC*.5 + .5)*PITCH; vec4 a = D(k, 0), t = D(k, 2);
    if (t.w > .01) { float d = length(p - at); s[t.z > .5 ? 1 : 0] += t.w*exp(-d*d/150.)*.2; }
    if (a.w < .01) continue; at += D(k, 3).xy;
    vec4 b = D(k, 1); float up = max(a.x, 0.), d = length(p - at), R = DR*a.w, e = max(d - R, 0.);
    float li = b.y*b.z*a.w*(exp(-e/6.)*.20 + exp(-e/26.)*.05)/(1. + up*.03);
    s.x += li*(1. - b.w)*.8; s.y += li*b.w*.10;
    vec2 u = dn*(up + DH*2.); float m = clamp(dot(p - at - dn*up, u - dn*up)/max(dot(u - dn*up, u - dn*up), 1.), 0., 1.), w = 1.4 + up*.16;
    s.z *= mix(1., mix(.08, 1., smoothstep(-w, w, length(p - at - mix(dn*up, u, m)) - R)), b.z);
    s.w *= 1. - .55*exp(-e/5.)*exp(-up/14.)*b.z*a.w;
  }
  return s;
}
`;
  const view = `

// a puck: a short cylinder with a rounded edge, turned by an angle about a level axis; q: the point in its own frame
bool puck(vec3 ro, vec3 rd, vec2 at, vec4 a, out float t, out vec3 n, out vec3 q){
  float cs = cos(a.y), sn = sin(a.y), R = DR*a.w, H = DH*a.w, r = 3.2*a.w; vec3 u = vec3(cos(a.z), sin(a.z), 0), v = vec3(-u.y, u.x, 0), e2 = v*cs + vec3(0, 0, sn), e3 = -v*sn + vec3(0, 0, cs);
  vec3 p = ro - vec3(at, DH*a.w + a.x), o = vec3(dot(p, u), dot(p, e2), dot(p, e3)), d = vec3(dot(rd, u), dot(rd, e2), dot(rd, e3));
  float A = dot(d.xy, d.xy), B = dot(o.xy, d.xy), C = dot(o.xy, o.xy) - R*R, h = B*B - A*C; if (h < 0.) return false;
  h = sqrt(h); float t0 = (-B - h)/max(A, 1e-7), t1 = (-B + h)/max(A, 1e-7), z0 = (-sign(d.z)*H - o.z)/d.z, z1 = (sign(d.z)*H - o.z)/d.z;
  t = max(t0, min(z0, z1)); float te = min(t1, max(z0, z1)); if (t > te || te < 0.) return false;
  for (int i = 0; i < 12; i++) { q = o + d*t; vec2 w = vec2(length(q.xy) - R + r, abs(q.z) - H + r); float s = length(max(w, 0.)) + min(max(w.x, w.y), 0.) - r; if (s < .04) break; t += s; if (t > te) return false; }
  vec2 w = max(vec2(length(q.xy) - R + r, abs(q.z) - H + r), 0.); w = w.x + w.y < 1e-4 ? vec2(0, 1) : normalize(w);
  vec3 l = vec3(q.xy/max(length(q.xy), 1e-3)*w.x, sign(q.z)*w.y); n = u*l.x + e2*l.y + e3*l.z; q /= a.w; return true;
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  vec2 A = (ro + rd*((uTop - ro.z)/rd.z)).xy/PITCH + NC*.5, B = (ro + rd*(-ro.z/rd.z)).xy/PITCH + NC*.5, dir = B - A, c = floor(A), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(A - c, c + 1. - A, step(0., dir))*inv;
  if (D(1, 4).x > .5) {      // scattered: a puck reaches over the edge of its square, so all those along the ray are looked at
    ivec2 lo = ivec2(clamp(floor(min(A, B) - .12), 0., NC - 1.)), hi = ivec2(clamp(floor(max(A, B) + .12), 0., NC - 1.));
    for (int y = lo.y; y <= hi.y; y++) for (int x = lo.x; x <= hi.x; x++) {
      int k = y*${C} + x; vec4 a = D(k, 0); if (a.w < .01) continue; float t; vec3 n, q;
      if (puck(ro, rd, (vec2(x, y) - NC*.5 + .5)*PITCH + D(k, 3).xy, a, t, n, q) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4(q, a.y); h.b = D(k, 1); }
    }
    return;
  }
  for (int i = 0; i < ${2*C + 2}; i++) {
    if (min(c.x, c.y) >= 0. && max(c.x, c.y) <= NC - 1.) {
      int k = int(c.y*NC + c.x); vec4 a = D(k, 0);
      if (a.w > .01) { float t; vec3 n, q; if (puck(ro, rd, (c - NC*.5 + .5)*PITCH + D(k, 3).xy, a, t, n, q) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4(q, a.y); h.b = D(k, 1); return; } }
    }
    if (min(tm.x, tm.y) > 1.) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
}
vec3 top(vec3 P, vec3 rd, int m, vec3 N){
  vec2 id = clamp(floor(P.xy/PITCH + NC*.5), 0., NC - 1.); vec4 t = D(int(id.y*NC + id.x), 2);
  vec3 c = uPal[t.z > .5 ? 1 : 0], col = stone(P, rd, m, N, shine(P.xy), t, c); float d = length(P.xy - cellAt(id));
  if (m == 11) col *= mix(vec3(.95, 1.0, 1.005), vec3(.86, 1.06, 1.10), uDark)*(.965 + .07*noise(P.xy*.022 + 5.));
  { vec4 w = D(0, 4); if (w.w > .004) { float u = length(P.xy - w.xy) - w.z, k = sin(u*.17)*exp(-u*u/900.)*w.w; col *= 1. + .12*k; } }
  return m == 11 && t.w > .01 ? mark(col, c, t.w*smoothstep(7., 5.4, d)*mix(.62, .85, uDark)) : col;      // a square to play on
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t;
  if (h.m != 20) return top(P, rd, h.m, h.n);
  // a smooth, matt pebble: one plain colour a side
  vec3 q = h.a.xyz, N = h.n; float rad = length(q.xy)/DR; bool one = (q.z > 0.) == (h.b.x < .5);      // the upper half in one colour, the lower half in the other, lying flat too
  float top2 = smoothstep(.72, .98, abs(q.z)/DH), n = noise(P.xy*.5 + q.z)*.6 + noise(P.xy*1.9)*.4, dif = max(dot(N, uKey), 0.);
  vec3 c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, .98, uDark);
  vec3 col = c*(.95 + .10*n)*(amb()*1.05 + cLamp*dif*1.25);
  col += c*(one ? .26 : .05)*h.b.y*uDark;                              // the blue ones carry a little light of their own
  col += (1. - top2)*pow(max(dot(N, uKey), 0.), 3.)*mix(.16, .30, uDark);   // the cut edge catches the lamp
  col *= 1. - smoothstep(1.1, .3, abs(q.z))*.55;                      // the seam between the two faces
  col *= mix(1., mix(.45, 1., clamp(h.b.y, 0., 1.)), .8);
  float rim = 1. - top2;
  if (h.b.z < .99) { float t = -ro.z/rd.z; vec3 G = ro + rd*t; Hit g; g.t = 1e6; table(ro, rd, t, g); col = mix(top(G, rd, g.m, g.n), col, h.b.z*(.62 + .38*rim)); }   // a puck that is only shown: the stone shines through
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){ if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.; return vec3(0.); }
`;

  const disc = Array.from({ length: N }, () => ({ on: false, c: 0, z: 0, a: 0, ax: 0, s: 0, glow: 1, solid: 1, share: 0 }));
  const tile = Array.from({ length: N }, () => ({ a: 0, rim: 0, c: 0, dot: 0, want: 0, wrim: 0, wdot: 0 }));
  const xy = k => [((k % C) - mid)*PITCH, (Math.floor(k/C) - mid)*PITCH];
  let st = null, will = new Set(), hot = -1, tilt = new Float32Array(N), born = -1e9, wave1 = null;      // wave1: the ring on the water
  const out = (q, p = 3) => 1 - Math.pow(1 - q, p), inout = q => q < .5 ? 2*q*q : 1 - Math.pow(-2*q + 2, 2)/2;

  const aim = d => d.next ? d.next.to : d.turn ? d.turn.to : d.c;      // the colour it will show when it lies still
  function apply(g, calm, t) {
    const prev = st, fast = !!g.fast && !StageScene.still; st = g; let from = -1; const turned = [], fresh = [];
    for (let k = 0; k < N; k++) { const d = disc[k], c = g.b[k]; if (c >= 0 && !d.on) fresh.push(k); else if (c >= 0 && d.on && aim(d) !== c) turned.push(k); else if (fast && c >= 0) { if (d.turn && !d.turn.fast) { const to = aim(d); d.next = null; d.turn = { ...d.turn, from: d.a, t0: t, dur: 170, to, goal: d.c === to ? 0 : Math.PI, fast }; } if (d.come && !d.come.fast) d.come = { t0: t, hold: 0, dur: 140, drop: d.z, fast }; } else if (c < 0 && d.on) { d.on = false; d.out = t; d.turn = d.next = d.come = null; } }
    if (fresh.length === 1) from = fresh[0]; else if (g.last >= 0) from = g.last;
    const [fx, fy] = from >= 0 ? xy(from) : [0, 0], one = fresh.length === 1 && prev && !fast;
    const mine = one && hot === from;      // it was under the finger already: no wait in the air
    for (const k of fresh) {
      const d = disc[k], [x, y] = xy(k); d.on = true; d.c = g.b[k]; d.a = 0; d.turn = d.next = null; d.hop = null; d.s = calm && !prev ? 1 : mine ? 1 : d.s;
      d.come = fast ? { t0: t, hold: 0, dur: 140, drop: 14, fast } : one ? { t0: t, hold: mine ? 0 : 170, dur: mine ? 105 : 150, drop: mine ? 34 : 96, one } : { t0: t + Math.hypot(x, y)*(calm ? .9 : .4), hold: 0, dur: 460, drop: 26 };
    }
    const hit = one ? (mine ? 105 : 320) : 0, wave = i => i*64 - i*(i - 1)*2.6;      // when the i-th stone of a row starts: the gaps shrink
    let longest = 0;
    for (const k of turned) {
      const d = disc[k], [x, y] = xy(k), i = Math.max(Math.abs(x - fx), Math.abs(y - fy))/PITCH; longest = Math.max(longest, i);
      d.come = fast ? null : d.come; if (fast) { d.s = 1; d.next = null; } const goal = d.c === g.b[k] ? 0 : Math.PI;      // caught half way round: it turns back
      const turn = fast ? { t0: t, i, dur: 170, ax: Math.atan2(y - fy, x - fx) + Math.PI/2, from: d.a, to: g.b[k], goal, fast } : { goal, t0: t + hit + (one ? wave(i) - 40 : Math.hypot(x - fx, y - fy)*.8), i, dur: one ? 290 : calm ? 620 : 420, ax: Math.atan2(y - fy, x - fx) + Math.PI/2, from: d.turn || Math.abs(d.a) > .01 ? d.a : 0, to: g.b[k] }; if (d.turn && !fast) d.next = d.turn.to === g.b[k] ? null : { ...turn, goal: Math.PI, from: 0 }; else d.turn = turn;      // still on its way round from the move before: that one first
      if (StageScene.still) { d.c = g.b[k]; d.turn = d.next = null; d.a = 0; }
    }
    // the end: the winner's stones leap in a wave
    if (g.win === 0 || g.win === 1) { if (!prev || prev.win !== g.win) for (let k = 0; k < N; k++) if (g.b[k] === g.win) { const [x, y] = xy(k); disc[k].hop = { t0: t + hit + wave(longest) + 520 + Math.hypot(x - fx, y - fy)*1.5 }; } }
    if (one) born = t;
    will = new Set(g.will || []); hot = g.hot ?? -1;
    const dots = new Set(g.dots || []);
    for (let k = 0; k < N; k++) { const q = tile[k]; q.wdot = dots.has(k) ? (k === hot ? 0 : 1) : 0; q.want = k === g.last ? .16 : k === hot ? .16 : 0; q.wrim = k === g.last ? 1.2 : k === hot ? 2 : 0; if (q.wdot) q.c = g.turn; if (q.want) q.c = k === hot ? g.turn : g.b[k]; if (q.wdot && one) q.wait = t + hit + wave(longest) + 230; }
  }
  // how high a stone turned by a must be so that its edge just clears the board
  const clear = a => DR*Math.abs(Math.sin(a)) + DH*Math.abs(Math.cos(a)) - DH;
  function step(t, dt, S) {
    // from above height only reads as size, so stones may fly high; from the side they stay low and roll over on the spot
    const side = S.side, low = (high, z) => high + (z - high)*side;
    let busy = false; const k1 = S.still ? 1 : 1 - Math.exp(-dt/110), go = (v, to, k = k1) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return v + d*k; };
    for (let k = 0; k < N; k++) {
      const d = disc[k], q = tile[k];
      if (d.on) {
        if (d.come) {
          const age = t - d.come.t0, u = S.still ? 1 : Math.max(0, Math.min(1, (age - d.come.hold)/d.come.dur)); busy = true;
          d.s = Math.max(d.s, S.still ? 1 : Math.max(0, Math.min(1, age/(d.come.one ? 90 : 160)))); d.z = low(d.come.drop, Math.min(d.come.drop, 34))*(d.come.one ? (1 + .10*Math.sin(Math.min(1, age/(d.come.hold || 1))*Math.PI))*(1 - u*u*u) : 1 - out(u, 3.2));
          if (u >= 1 && d.come.one) { const [x, y] = xy(k); S.ring({ x, y, c: d.c, size: 160, amp: .2, dur: 700 }); S.onland?.('pebble', k); if (!S.still) wave1 = { x, y, t0: t, at: performance.now() }; }
          if (u >= 1) { d.come = null; d.z = 0; d.s = 1; }
        }
        if (d.turn) {
          const u = (t - d.turn.t0)/d.turn.dur; busy = true;
          if (u >= 0) {
            const v = Math.min(1, u), e = 1 - Math.pow(1 - Math.pow(v, 1.5), 2.4); if (!d.turn.said) { d.turn.said = true; S.onland?.('turn', d.turn.i); }      // off with a snap, round, and flat again
            tilt[k] = 0; d.ax = d.turn.ax; d.a = d.turn.from + (d.turn.goal - d.turn.from)*e; d.z = low(Math.sin(Math.PI*Math.pow(v, .8))*36, clear(d.a) + 1.5*Math.sin(Math.PI*v));
            if (u >= 1) { d.c = d.turn.to; d.a = 0; d.z = 0; d.turn = d.next; d.next = null; if (d.turn && d.turn.t0 < t) d.turn.t0 = t; }
          }
        } else if (!d.come) {                      // the ones a move would turn lean towards it
          const w = will.has(k) ? 1 : 0; tilt[k] = go(tilt[k], w); if (w && hot >= 0) { const [x, y] = xy(k), [hx, hy] = xy(hot); d.ax = Math.atan2(y - hy, x - hx) + Math.PI/2; }
          d.a = tilt[k]*.46; d.z = tilt[k]*10;
          if (d.hop) { const v = (t - d.hop.t0)/420; busy = true; if (v >= 1 || S.still) d.hop = null; else if (v > 0) { d.z = Math.sin(Math.PI*v)*low(26, 5); d.a = Math.sin(Math.PI*v)*low(.25, 0); } }
        }
        const win = st.win; d.glow = go(d.glow, win === undefined || win === null ? 1 : win === -1 ? .9 : d.c === win ? 1.75 : .12, S.still ? 1 : 1 - Math.exp(-dt/420));
      } else if (d.s > 0) { d.s = S.still ? 0 : Math.max(0, d.s - dt/170); d.a = 0; d.z = 0; tilt[k] = 0; busy = true; }
      const late = q.wait && t < q.wait; if (late) busy = true;
      q.a = go(q.a, q.want); q.rim = go(q.rim, q.wrim); q.dot = go(q.dot, late ? 0 : q.wdot);
    }
    if (wave1) { const v = (t - wave1.t0)/1500; if (v >= 1) wave1 = null; else { busy = true; wave1.r = 640*v; wave1.a = Math.min(1, v*12)*(1 - v)*(1 - v); } }
    return busy;
  }
  let ghost = 0, ghostAt = -1;
  function fill(data) {
    let top = 2*DH + 1; data.fill(0, 3*N*4);
    for (let k = 0; k < N; k++) {
      const d = disc[k], q = tile[k], share = d.c ? 1 : 0, half = (1 - Math.cos(d.a))/2;
      data.set([d.z, d.a, d.ax, d.s], k*4); data.set([d.c, d.glow, 1, share + (1 - 2*share)*half], (N + k)*4); data.set([q.a, q.rim, q.c, q.dot], (2*N + k)*4);
      if (d.s > 0) top = Math.max(top, d.z + DH + Math.max(DH, Math.abs(Math.sin(d.a))*DR + DH) + 1);
    }
    data.set(wave1 && wave1.a ? [wave1.x, wave1.y, wave1.r, wave1.a] : [0, 0, 0, 0], 4*N*4);
    if (st && hot >= 0 && st.b[hot] < 0) { data.set([0, 0, 0, 1], hot*4); data.set([st.turn, .9, .55, st.turn], (N + hot)*4); }   // where the finger is: a puck not laid yet
    return top;
  }
  // for the renderer: a disc gives light and shadow to the two tiles around its own, a tile only changes itself
  function reach(a, b, add) {
    const w = 4*N*4; if (a[w + 2] !== b[w + 2] || a[w + 3] !== b[w + 3]) for (const d of [a, b]) if (d[w + 3] > 0) { const R = d[w + 2] + 80; add(d[w], d[w + 1], R, 1); }
    for (let k = 0; k < N; k++) {
      const [x, y] = xy(k), p = k*4, q = (N + k)*4, r = (2*N + k)*4, d = i => a[i] !== b[i];
      if (d(p) || d(p + 1) || d(p + 2) || d(p + 3) || d(q) || d(q + 1) || d(q + 2) || d(q + 3) || d(p + 3*N*4) || d(p + 3*N*4 + 1)) add(x, y, 2.5*PITCH + 3, Math.max(a[p], b[p]) + DR + 2*DH);
      else if (d(r + 3) || d(r + 2)) add(x, y, 2.5*PITCH + 3, 2*DH); else if (d(r) || d(r + 1)) add(x, y, PITCH/2 + 2);
    }
  }
  // the corners that are not there belong to the frame
  const gone = cut ? { rim: `{ vec2 a = abs(p); float u = min(box2(a - vec2(${f(4*PITCH + 102)}, ${f(3*PITCH + 102)}), vec2(100.), 6.), box2(a - vec2(${f(3*PITCH + 102)}, ${f(4*PITCH + 102)}), vec2(100.), 6.)); in2 = max(in2, -u); }`, hole: `{ vec2 a = min(id, NC - 1. - id); if (a.x + a.y < 1.5) return 9.; }` } : null;
  return { glsl: { both, view, grid: true, ...gone }, n: N, rows: 5, loose: { most: 11, each(put) { disc.forEach((d, k) => { if (d.s > .5) put(k, ...xy(k), DR); }); }, set(d, k, x, y) { d[(3*N + k)*4] = x; d[(3*N + k)*4 + 1] = y; const v = Math.hypot(x, y); if (v > .05) { d[(4*N + 1)*4] = 1; d[k*4] += v*.5; d[k*4 + 1] += v*.026; d[k*4 + 2] = Math.atan2(-x, y); } } }, apply, step, fill, reach, pace: 1100, lobby: { roll: -.5 },
    // the shallows around the board, plain and still; the ring of the last stone runs on over them. mood: how far it has got (0 = none), where it began
    sky: { mood() { const w = wave1; if (!w) return [0, 0]; const v = (performance.now() - w.at)/2600; return v >= 1 ? [0, 0] : [Math.max(.001, v), Math.round(w.x/PITCH + mid) + C*Math.round(w.y/PITCH + mid)]; }, frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-60. - ro.z)/min(rd.z, -.08))).xy, w = vec2(0.); float lit = 0.;
  if (uPool.x > 0.) { vec2 c = (vec2(mod(uPool.y, ${C}.), floor(uPool.y/${C}.)) - ${f(mid)})*${f(PITCH)}, o = p - c; float u = length(o) - uPool.x*1100., k = exp(-u*u/2600.)*(1. - uPool.x); lit = sin(u*.075)*k; w = normalize(o + .01)*lit*2.5; }
  vec2 q = p + w; float s = noise(q*.011 + vec2(uT*.02, 4.))*.6 + noise(q*.027 - vec2(uT*.03, 0.))*.4, near = exp(-dot(p, p)/700000.); s = smoothstep(.2, .8, s);
  vec3 night = mix(vec3(.009, .027, .032), vec3(.014, .038, .044), s)*(.55 + .45*near), day = mix(vec3(.74, .835, .835), vec3(.80, .885, .88), s);
  return mix(day + .015*lit, night*(1. + .22*lit), uDark)*(1. - .25*uHush);
}` } };
  };
  const made = {}, of = (C, cut) => made[C + (cut ? 'x' : '')] ||= make(C, cut); window.ReversiScene = Object.assign(of(8), { of });
})();
