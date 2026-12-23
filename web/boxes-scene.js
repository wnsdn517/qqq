// What stands on the dots and boxes table (see stage-scene.js): 49 posts, the low walls drawn between them and the tiles
// they close. A new wall comes up out of the groove; when it is the fourth side, light pours from it into the box and stays
// in there, held by the walls. Boxes closed by the same line fill one after the other.
//   state: {b: [84] -1 not drawn | 0 | 1 who drew it, own: [36] -1 | 0 | 1 whose box, last: line, hot: line, will: [boxes], run: boxes taken
//           in a row before this move (its sound climbs), turn: 0 | 1, win}
//   a line is 0..41 across (row * 6 + column), 42..83 down (row * 7 + column), rows from the top; a box is row * 6 + column
(() => {
  'use strict';
  const L = 84, B = 36, P = 49, PITCH = 80, HALF = 262, UP = 12, DOWN = -8;
  const both = `
const float PITCH = 80., TH = 33., NC = 6.;
/*GRID*/
// D(l, 0) = a wall: top, colour in it, how solid, whose | D(k, 1) = a tile: light, rim, colour + 2 * the side the light came from, how far it has come | D(p, 2) = a post: light, colour
float tone(vec2 id){ return 0.; }
const vec2 WH = vec2(35., 5.2);                       // half a wall, seen from above
const float PR = 7.6, PT = 14.;                        // a post: radius, top
vec2 postAt(vec2 c){ return (c - 3.)*PITCH; }
bool flatLine(vec2 c){ return c.x >= 0. && c.x < 6. && c.y >= 0. && c.y < 7.; }
bool tallLine(vec2 c){ return c.x >= 0. && c.x < 7. && c.y >= 0. && c.y < 6.; }
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z, q = floor(p/PITCH + 3.); bool onTable = slabSd(p) < 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > 5.) continue;
    vec4 t = D(int(c.y*6. + c.x), 1); if (t.x < .005) continue;
    float d = max(box2(p - cellAt(c), vec2(TH + 3.), 6.), 0.);                         // the walls hold most of it in
    s[mod(t.z, 2.) > .5 ? 1 : 0] += t.x*t.w*(.17*exp(-d/4.) + .035*exp(-d/22.))*smoothstep(60., 30., d);
  }
  if (!onTable) return s;
  for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
    vec2 c = q + vec2(i, j);
    for (int k = 0; k < 2; k++) {
      bool across = k == 0; if (across ? !flatLine(c) : !tallLine(c)) continue;
      vec4 a = D(across ? int(c.y*6. + c.x) : 42 + int(c.y*7. + c.x), 0); if (a.x < .5) continue;
      vec2 o = p - postAt(c) - (across ? vec2(PITCH*.5, 0) : vec2(0, PITCH*.5)), h = across ? WH : WH.yx, off = dn*a.x;
      float m = clamp(across ? o.y/off.y : o.x/off.x, 0., 1.), w = mix(1.2, 4., m), d = max(box2(o, h, 2.), 0.);
      s.z *= mix(1., mix(.3, 1., smoothstep(-w, w, box2(o - off*m, h, 2.))), a.z); s.w *= 1. - .34*exp(-d/6.)*a.z;
      if (a.y > .01) s[a.w > .5 ? 1 : 0] += a.y*a.z*.20*exp(-d/10.)*smoothstep(48., 24., d);
    }
    if (min(c.x, c.y) < 0. || max(c.x, c.y) > 6.) continue;
    vec2 o = p - postAt(c), off = dn*PT; float m = clamp(dot(o, off)/dot(off, off), 0., 1.), d = max(length(o) - PR, 0.);
    s.z *= mix(.35, 1., smoothstep(-2., 3.5, length(o - off*m) - PR)); s.w *= 1. - .30*exp(-d/5.);
    vec4 g = D(int(c.y*7. + c.x), 2); if (g.x > .01) s[g.y > .5 ? 1 : 0] += g.x*.30*exp(-d/8.)*smoothstep(40., 20., d);
  }
  return s;
}
`;
  const view = `
void wall(vec3 ro, vec3 rd, vec2 at, vec2 w, vec4 a, inout Hit h){
  if (a.x < -GD + .5) return;
  vec3 b = vec3(w, (a.x + GD)*.5), o = ro - vec3(at, a.x - b.z), m = 1./rd, k = abs(m)*b, n1 = -m*o - k, n2 = -m*o + k; float t = max(max(n1.x, n1.y), n1.z), te = min(min(n2.x, n2.y), n2.z);
  if (t > te || t < 0. || t > h.t) return;
  vec3 q = o + rd*t, e = max(abs(q) - b + 2.2, 0.);                               // the edges are broken, so they catch the lamp
  h.t = t; h.m = 30; h.n = normalize(sign(q)*e*e + 1e-5); h.a = a; h.b = vec4(w.x > w.y ? q.xy : q.yx, q.z, b.z);     // h.b.xy: along the wall, across it
}
void post(vec3 ro, vec3 rd, vec2 at, vec4 g, inout Hit h){
  vec2 o = ro.xy - at; float t = (PT - ro.z)/rd.z; vec2 q = o + rd.xy*t; float r = length(q);
  if (r < PR) { if (t < h.t) { h.t = t; h.m = 31; h.n = normalize(vec3(q/max(r, .01)*smoothstep(PR - 2.6, PR, r)*1.1, 1.)); h.a = g; h.b = vec4(q, 1., r); } return; }
  float A = dot(rd.xy, rd.xy), B = dot(o, rd.xy), C = dot(o, o) - PR*PR, d = B*B - A*C; if (d < 0. || A < 1e-7) return;
  t = (-B - sqrt(d))/A; float z = ro.z + rd.z*t; if (t < 0. || z > PT || z < -GD || t > h.t) return;
  q = o + rd.xy*t; h.t = t; h.m = 31; h.n = vec3(q/PR, 0.); h.a = g; h.b = vec4(q, 0., PR);
}
// from post to post: the cells of the walk are centred on the posts
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  float ta = (uTop - ro.z)/rd.z, tb = -(ro.z + GD)/rd.z; vec2 A = (ro + rd*ta).xy/PITCH + 3.5, Z = (ro + rd*tb).xy/PITCH + 3.5, dir = Z - A, c = floor(A), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(A - c, c + 1. - A, step(0., dir))*inv;
  for (int i = 0; i < 8; i++) {
    vec2 at = postAt(c), s = vec2(PITCH*.5, 0);
    if (min(c.x, c.y) >= 0. && max(c.x, c.y) <= 6.) {
      post(ro, rd, at, D(int(c.y*7. + c.x), 2), h);
      if (c.x < 6.) wall(ro, rd, at + s, WH, D(int(c.y*6. + c.x), 0), h);
      if (c.x > 0.) wall(ro, rd, at - s, WH, D(int(c.y*6. + c.x) - 1, 0), h);
      if (c.y < 6.) wall(ro, rd, at + s.yx, WH.yx, D(42 + int(c.y*7. + c.x), 0), h);
      if (c.y > 0.) wall(ro, rd, at - s.yx, WH.yx, D(35 + int(c.y*7. + c.x), 0), h);
    }
    float out1 = min(tm.x, tm.y); if (out1 > 1. || h.t < mix(ta, tb, out1)) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
}
vec3 ground(vec3 P, vec3 rd, int m, vec3 N){
  vec2 id = clamp(floor(P.xy/PITCH + 3.), 0., 5.); vec4 t = D(int(id.y*6. + id.x), 1); float side = floor(t.z*.5); vec2 q = (P.xy - cellAt(id))/TH;
  float way = (side < 1. ? q.y : side < 2. ? -q.x : side < 3. ? -q.y : q.x)*.5 + .5;       // 0 at the wall that closed it
  t.x *= mix(1.75, 1., uDark)*smoothstep(way - .22, way + .06, t.w*1.24 - .1); t.z = mod(t.z, 2.);
  return stone(P, rd, m, N, shine(P.xy), t, uPal[t.z > .5 ? 1 : 0]);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t, N = h.n; if (h.m < 30) return ground(P, rd, h.m, N);
  float n = noise(P.xy*.23 + P.z*.2), up = smoothstep(.4, .95, N.z), foot = mix(.45 + .55*smoothstep(-5., 14., P.z), 1., up); bool isPost = h.m == 31;
  vec3 base = cWall*(.88 + .12*n)*(isPost ? mix(.80, .56, uDark) : mix(1., .74, uDark)), near2 = shine(P.xy + N.xy*7.);
  vec3 col = base*(amb()*foot + cLamp*max(dot(N, uKey), 0.)*1.05*foot + near2*mix(.9, 2.4, uDark)*(1. - up*.55));
  vec4 a = h.a; vec3 own = uPal[(isPost ? a.y : a.w) > .5 ? 1 : 0];
  if (isPost) return mix(col, own*mix(.95, 1.15, uDark) + .06, clamp(a.x, 0., 1.)*mix(.55, .9, up));
  float rim = smoothstep(2.4, .4, WH.y - abs(h.b.y))*up;
  col += base*(cLamp*.16)*rim;
  if (a.y > .01) col = mix(col, own*(mix(.72, .62, uDark) + rim*mix(.12, .75, uDark)) + rim*.08, a.y);
  if (a.z < .99) { float t = -ro.z/rd.z; vec3 G = ro + rd*t; Hit g; g.t = 1e6; g.m = 0; g.n = vec3(0, 0, 1); table(ro, rd, t, g); col = mix(ground(G, rd, g.m, g.n), col, a.z); }      // a wall that is only shown
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){ return vec3(0.); }
`;

  // where a line, a box and a post are, board centre = 0
  const line = l => { const a = l < 42, k = a ? l : l - 42, w = a ? 6 : 7, r = Math.floor(k/w), c = k % w; return { a, r, c, x: (c - 3 + (a ? .5 : 0))*PITCH, y: (r - 3 + (a ? 0 : .5))*PITCH, p: r*7 + c, q: a ? r*7 + c + 1 : (r + 1)*7 + c }; };
  const box = k => [((k % 6) - 2.5)*PITCH, (Math.floor(k/6) - 2.5)*PITCH], post = p => [((p % 7) - 3)*PITCH, (Math.floor(p/7) - 3)*PITCH];
  const sidesOf = k => { const r = Math.floor(k/6), c = k % 6; return [r*6 + c, 42 + r*7 + c + 1, (r + 1)*6 + c, 42 + r*7 + c]; };      // top, right, bottom, left

  const wall = Array.from({ length: L }, () => ({ z: DOWN, from: DOWN, to: DOWN, t0: 0, dur: 1, c: 0, tint: 0, hold: 0 }));
  const tile = Array.from({ length: B }, () => ({ on: false, c: 0, side: 0, a: 0, k: 0, t0: 0, dur: 1, rim: 0, will: 0 })), ends = Array.from({ length: P }, () => ({ a: 0, c: 0, want: 0 }));
  let st = null, hot = -1;

  function apply(g, calm, t) {
    const prev = st, was = hot, fast = !!g.fast && !StageScene.still, now = StageScene.still; st = g; hot = g.hot ?? -1;
    const fresh = []; for (let l = 0; l < L; l++) if (g.b[l] >= 0 && wall[l].to < 0) fresh.push(l);
    const one = prev && fresh.length === 1 && !fast && !now ? fresh[0] : -1;
    for (let l = 0; l < L; l++) {
      const w = wall[l], up = g.b[l] >= 0; if (up) w.c = g.b[l];
      if (up && w.to < 0) {
        w.to = UP; w.said = l !== one;
        if (l === one && was === l) { w.z = UP + 5; w.tint = 1; }      // it was shown there already: it only has to set down
        w.from = w.z; w.t0 = t + (one < 0 && calm && !now ? 80 + Math.random()*260 : 0); w.dur = now ? 1 : fast ? 150 : was === l ? 130 : calm ? 480 : 260; if (l === one) w.tint = 1;
      } else if (!up && w.to > 0) { w.from = w.z; w.to = DOWN; w.t0 = t; w.dur = now ? 1 : fast ? 130 : 240; w.said = true; }
    }
    const hit = one < 0 ? 0 : was === one ? 110 : 230, closed = []; for (let k = 0; k < B; k++) { const q = tile[k], c = g.own[k]; if (c >= 0 && (!q.on || q.c !== c)) closed.push(k); else if (c < 0 && q.on) { q.on = false; q.t0 = t; } }
    closed.forEach((k, i) => {
      const q = tile[k]; q.on = true; q.c = g.own[k]; q.said = one < 0; q.step = (g.run || 0) + i + 1; q.k = 0; q.side = Math.max(0, sidesOf(k).indexOf(one >= 0 ? one : g.last));
      q.t0 = now ? t : one >= 0 ? t + hit + i*190 : t + (calm ? 200 + Math.random()*320 : 0); q.dur = now ? 1 : fast ? 130 : one >= 0 ? 380 : 420;
    });
    if (fast) for (const q of tile) if (q.on && q.k < 1 && !closed.includes(tile.indexOf(q))) { q.t0 = t - q.dur; q.said = true; }
    const will = new Set(g.will || []); for (let k = 0; k < B; k++) tile[k].wants = will.has(k) ? 1 : 0;
    for (const p of ends) p.want = 0; if (hot >= 0) { const h = line(hot); for (const p of [h.p, h.q]) { ends[p].want = .9; ends[p].c = g.turn; } }
  }
  const out = u => 1 - Math.pow(1 - u, 3);
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms) => { const d = to - v; if (Math.abs(d) < .004 || S.still) return to; busy = true; return v + d*(1 - Math.exp(-dt/ms)); };
    for (let l = 0; l < L; l++) {
      const w = wall[l], u = Math.max(0, Math.min(1, (t - w.t0)/w.dur));
      if (w.z !== w.to) { if (u >= 1) w.z = w.to; else { busy = true; w.z = w.from + (w.to - w.from)*(w.to > w.from ? out(u) : u*u); } }
      if (!w.said && u >= .8) { w.said = true; S.onland?.('put', l); }
      if (!w.said) busy = true; w.tint = go(w.tint, st && st.last === l && (st.win ?? null) === null ? .62 : 0, u < 1 ? 1e6 : 420);
    }
    const win = st?.win ?? null;
    for (let k = 0; k < B; k++) {
      const q = tile[k];
      if (q.on) {
        const u = Math.max(0, Math.min(1, (t - q.t0)/q.dur)); if (u < 1) busy = true; q.k = u; if (!q.said && u > 0) { q.said = true; S.onland?.('turn', q.step); }
        const full = win === null || win === -1 ? 1 : win === q.c ? 1.3 : .42; q.a = u <= 0 ? 0 : go(q.a || .01, full, u < 1 ? 60 : 380); q.rim = go(q.rim, u < 1 && u > 0 ? 1.1 : .25, 260);
      } else if (q.a > 0) { q.a = go(q.a, 0, 90); q.rim = 0; if (!q.a) q.k = 0; }
      q.will = go(q.will, q.wants || 0, 80);
    }
    for (const p of ends) p.a = go(p.a, p.want, 70);
    return busy;
  }
  function fill(data) {
    let top = 15; data.fill(0);
    for (let l = 0; l < L; l++) { const w = wall[l]; data.set([w.z, w.tint, 1, w.c], l*4); if (w.z > top) top = w.z + 1; }
    if (st && hot >= 0 && st.b[hot] < 0) data.set([UP, 1, .74, st.turn], hot*4);
    for (let k = 0; k < B; k++) { const q = tile[k]; data.set(q.a > .004 ? [q.a, q.rim, q.c + 2*q.side, q.k] : q.will > .004 ? [q.will*.36, .5, st.turn, 1] : [0, 0, 0, 0], (L + k)*4); }
    for (let p = 0; p < P; p++) data.set([ends[p].a, ends[p].c], (2*L + p)*4);
    return top;
  }
  // for the renderer: how far the light and the shadow of a wall, a tile, a post go (see light() above)
  function reach(a, b, add) {
    const differ = i => a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3];
    for (let l = 0; l < L; l++) if (differ(l*4)) { const q = line(l); add(q.x, q.y, 90, UP + 7); }
    for (let k = 0; k < B; k++) if (differ((L + k)*4)) { const [x, y] = box(k); add(x, y, 106, 20); }
    for (let p = 0; p < P; p++) if (differ((2*L + p)*4)) { const [x, y] = post(p); add(x, y, 54, 20); }
  }

  // ---------- the board without the lit table, the pictures of the records, the hand ----------
  const f = v => +v.toFixed(1), rect = (cls, x, y, w, h, r, more = '') => `<rect class="${cls}" x="${f(x - w/2)}" y="${f(y - h/2)}" width="${f(w)}" height="${f(h)}" rx="${r}"${more}/>`;
  const POSTS = Array.from({ length: P }, (_, p) => { const [x, y] = post(p); return `<circle class="post" cx="${x + HALF}" cy="${y + HALF}" r="8"/>`; }).join('');
  function flat(g) {
    let o = '<rect class="bed" x="4" y="4" width="516" height="516" rx="18"/>'; const will = new Set(g.will || []);
    for (let k = 0; k < B; k++) { const [x, y] = box(k), c = g.own[k]; o += rect('cell', x + HALF, y + HALF, 66, 66, 7); if (c >= 0) o += rect(`full c${c}`, x + HALF, y + HALF, 66, 66, 7, ` data-p="b${k}${c},${x + HALF},${y + HALF}"`); else if (will.has(k)) o += rect(`full will c${g.turn}`, x + HALF, y + HALF, 66, 66, 7); }
    for (let l = 0; l < L; l++) { const q = line(l), c = g.b[l]; if (c < 0 && l !== g.hot) continue; const w = q.a ? 74 : 10, h = q.a ? 10 : 74; o += rect(c < 0 ? `wall ghost c${g.turn}` : l === g.last ? `wall new c${c}` : 'wall', q.x + HALF, q.y + HALF, w, h, 3, c < 0 ? '' : ` data-p="l${l},${q.x + HALF},${q.y + HALF}"`); }
    return o + POSTS;
  }
  function picture(own, S) {
    const u = (S - 14)/6, q = ['', '']; let d = '';
    for (let k = 0; k < B; k++) { const x = 7 + (k % 6)*u, y = 7 + Math.floor(k/6)*u, s = f(u - 2.4); if (own[k] >= 0) q[own[k]] += `M${f(x + 1.2)} ${f(y + 1.2)}h${s}v${s}h-${s}z`; }
    for (let i = 0; i <= 6; i++) { const v = f(7 + i*u); d += `M${v} 7V${S - 7}M7 ${v}H${S - 7}`; }
    return { under: `<rect class="sq" width="${S}" height="${S}" rx="7"/><path class="ln" d="${d}"/>`, over: `<g class="pcs"><path class="pc c0" d="${q[0]}"/><path class="pc c1" d="${q[1]}"/></g>` };
  }
  const away = (q, l) => { const n = line(l), x = Math.abs(q.x - n.x), y = Math.abs(q.y - n.y), [along, across] = n.a ? [x, y] : [y, x]; return Math.hypot(Math.max(0, along - 26), across); };      // the ends of a line are shared with others, so its middle counts
  // The line nearest to the pointer that is still free is shown; a click draws it. A finger sees it before it lets go, may slide to another, and off the board to none.
  // can(state, line) -> may it be drawn
  function hand(api, can) {
    let hot = -1;
    const aim = q => {
      const was = hot, far = q.touch ? 52 : 40; if (Math.max(Math.abs(q.x), Math.abs(q.y)) > HALF + (q.touch ? 14 : 4)) { hot = -1; return was !== hot; }
      const keep = hot >= 0 && can(api.state, hot) ? away(q, hot) - (q.touch ? 6 : 2) : 1e9; let best = far, to = -1; for (let l = 0; l < L; l++) if (can(api.state, l)) { const d = away(q, l); if (d < best) { best = d; to = l; } }
      hot = keep < far && keep <= best ? hot : to; return was !== hot;
    };
    return {
      down(q) { hot = -1; aim(q); if (q.touch && hot >= 0) api.sound('pick'); },
      move(q, pressed) { return q.touch && !pressed ? false : aim(q); },
      up(q) { aim(q); const l = hot; if (q.touch) hot = -1; if (l >= 0) { hot = l; if (!api.play(l) || q.touch) hot = -1; } },
      leave() { hot = -1; }, clear() { hot = -1; }, ui: () => ({ hot }),
    };
  }
  window.BoxesScene = { glsl: { both, view, grid: true }, n: L, rows: 3, apply, step, fill, reach, pace: 560, lobby: { roll: -.5 }, line, box, flat, picture, hand };
})();
