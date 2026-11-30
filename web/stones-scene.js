// Boards of crossing lines (gomoku, connect6, pente, go): what stands on the table (see stage-scene.js) and what the four pages share.
// A slab of stone with engraved lines and low lens-shaped stones, blue and pale. The size of the board is part of the data, so one
// scene shows 9, 15 or 19 lines.
//   state: {size, b: [size*size] -1 empty | 0 | 1 (the player's colour), last: [cells], hot: cell, cross: is a finger aiming, turn: 0 | 1,
//           will: [cells the hot stone would take], ban: [cells], own: [size*size] -1 | 0 | 1 (whose ground), dead: [cells], line: [cells of the winning row], win: 0 | 1 | -1}
(() => {
  'use strict';
  const MAX = 361, HEAD = MAX, ROWS = 3, HALF = 262;
  const pitch = n => Math.min(54, 488/(n - .5)), radius = n => pitch(n)*.47, height = n => pitch(n)*.15;      // height: half of it
  const stars = n => { const a = n > 12 ? 3 : 2, m = (n - 1)/2, at = [a, m, n - 1 - a], out = []; for (const r of at) for (const c of at) if (n > 18 || (r === m) === (c === m)) out.push(r*n + c); return out; };

  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
// D(${HEAD}, 0) = pitch, lines, stone radius, half its height | D(${HEAD}, 1) = where the finger aims, how strongly, colour | D(${HEAD + 1}, 0) = the winning row from .. to | D(${HEAD + 1}, 1) = strength, colour
// D(k, 0) = lift, size, how solid, colour | D(k, 1) = glow, last move | D(k, 2) = mark on the board: strength, colour, kind (1 ground, 2 forbidden)
float segD(vec2 p, vec2 a, vec2 b){ vec2 u = b - a; return length(p - a - u*clamp(dot(p - a, u)/max(dot(u, u), 1.), 0., 1.)); }
vec4 light(vec2 p){
  vec4 B = D(${HEAD}, 0), W = D(${HEAD + 1}, 0), w = D(${HEAD + 1}, 1); int N = int(B.y); vec4 s = vec4(0, 0, 1, 1); vec2 q = floor(p/B.x + B.y*.5), dn = -uKey.xy/uKey.z;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > B.y - 1.) continue;
    int k = int(c.y)*N + int(c.x); vec4 a = D(k, 0); if (a.y < .01) continue;
    vec2 at = (c - (B.y - 1.)*.5)*B.x; float up = max(a.x, 0.), d = length(p - at), R = B.z*a.y, e = max(d - R, 0.), g = D(k, 1).x;
    float li = g*a.z*a.y*(exp(-e/(B.z*.28))*.34 + exp(-e/B.z)*.09)/(1. + up*.03);
    s.x += li*(1. - a.w)*.8; s.y += li*a.w*.09;
    vec2 u = dn*(up + B.w*1.5); float m = clamp(dot(p - at - dn*up, u - dn*up)/max(dot(u - dn*up, u - dn*up), .5), 0., 1.), soft = 1.3 + up*.16;
    s.z *= mix(1., mix(.10, 1., smoothstep(-soft, soft, length(p - at - mix(dn*up, u, m)) - R*.96)), a.z);
    s.w *= 1. - .55*exp(-e/(B.z*.22))*exp(-up/12.)*a.z*a.y;
  }
  if (w.x > .01) { float d = segD(p, W.xy, W.zw); s[w.y > .5 ? 1 : 0] += w.x*(exp(-d/5.)*.7 + exp(-d/26.)*.22)*(w.y > .5 ? .5 : 1.); }
  return s;
}
`;
  const view = `
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; float s = slabSd(A.xy); vec2 e = vec2(.5, 0.); h.t = t0; h.m = 11; h.n = vec3(0, 0, 1);
  if (s > -5.) h.n = normalize(vec3(vec2(slabSd(A.xy + e.xy) - slabSd(A.xy - e.xy), slabSd(A.xy + e.yx) - slabSd(A.xy - e.yx))*smoothstep(-5., 0., s)*.8, 1.));
}
bool lens(vec3 ro, vec3 rd, vec3 c, float R, float H, out float t, out vec3 n){
  vec3 k = vec3(R, R, H), o = (ro - c)/k, d = rd/k; float a = dot(d, d), b = dot(o, d), h = b*b - a*(dot(o, o) - 1.); if (h < 0.) return false;
  t = (-b - sqrt(h))/a; n = normalize((o + d*t)/k); return t > 0.;
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  vec4 G = D(${HEAD}, 0); float N = G.y; int I = int(N);
  vec2 A = (ro + rd*((uTop - ro.z)/rd.z)).xy/G.x + N*.5, B = (ro + rd*(-ro.z/rd.z)).xy/G.x + N*.5, dir = B - A, c = floor(A), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(A - c, c + 1. - A, step(0., dir))*inv;
  for (int i = 0; i < 26; i++) {
    if (min(c.x, c.y) >= 0. && max(c.x, c.y) <= N - 1.) {
      int k = int(c.y)*I + int(c.x); vec4 a = D(k, 0);
      if (a.y > .01) { float t; vec3 n, at = vec3((c - (N - 1.)*.5)*G.x, a.x + G.w*a.y); if (lens(ro, rd, at, G.z*a.y, G.w*a.y, t, n) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4((ro + rd*t - at)/(G.z*a.y), a.w); h.b = vec4(D(k, 1).xy, a.z, 0); return; } }
    }
    if (min(tm.x, tm.y) > 1.) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
}
// how deep the engraving is at p: the lines and the star points
float cut(vec2 p, vec4 G){
  float N = G.y, w = max(.62, G.x*.021); vec2 q = p/G.x + (N - 1.)*.5, i = clamp(floor(q + .5), 0., N - 1.), d = abs(q - i)*G.x, over = max(abs(q - (N - 1.)*.5) - (N - 1.)*.5, 0.)*G.x;
  float l = max(1. - smoothstep(w - .45, w + .45, max(d.x, over.y)), 1. - smoothstep(w - .45, w + .45, max(d.y, over.x)));
  float m = (N - 1.)*.5, a = N > 12. ? 3. : 2.; vec2 f = abs(i - m); bool X = f.x < .1 || abs(f.x - m + a) < .1, Y = f.y < .1 || abs(f.y - m + a) < .1;
  if (X && Y && (N > 18. || (f.x < .1) == (f.y < .1))) l = max(l, 1. - smoothstep(-.5, .5, length(d) - max(2.5, G.x*.095)));
  return l;
}
vec3 top(vec3 P, vec3 rd, vec3 N){
  vec4 G = D(${HEAD}, 0), F = D(${HEAD}, 1), L = lm(P.xy); vec2 p = P.xy, id = clamp(floor(p/G.x + G.y*.5), 0., G.y - 1.), c = (id - (G.y - 1.)*.5)*G.x, l = p - c;
  vec4 t = D(int(id.y)*int(G.y) + int(id.x), 2); float n = noise(p*.05)*.5 + noise(p*.33)*.3 + noise(p*1.5)*.2, g = cut(p, G), lip = max(cut(p + normalize(uKey.xy)*.9, G) - g, 0.);
  vec3 lit = shine(p), base = mix(cTile*(.88 + .22*n), cGroove*.9, g*.86);
  vec3 col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + lit*mix(1.5, 4.2, uDark)*(.6 + .4*L.w)); col += cTile*lip*.16*L.z;
  vec3 R = reflect(rd, normalize(N + vec3((n - .5)*.05))); col += shine(p + R.xy/max(R.z, .25)*9.)*mix(.03, .05, uDark)*L.w;
  if (F.z > .01) { vec2 d = abs(p - F.xy); float e = (G.y - 1.)*.5*G.x + 1.; if (max(abs(p.x), abs(p.y)) < e) col = mark(col, uPal[F.w > .5 ? 1 : 0], F.z*(1. - smoothstep(.7, 1.7, min(d.x, d.y)))*.8); }
  if (t.x > .01) {
    float k; vec3 C = uPal[t.y > .5 ? 1 : 0];
    if (t.z < 1.5) k = 1. - smoothstep(-.5, .5, box2(l, vec2(G.x*.15), G.x*.04)); else { vec2 r = vec2(l.x + l.y, l.x - l.y)*.7071; C = cWall; k = (1. - smoothstep(.6, 1.6, min(abs(r.x), abs(r.y))))*(1. - smoothstep(G.x*.17, G.x*.17 + 1., max(abs(r.x), abs(r.y))))*.62; }
    col = mark(col, C, k*t.x*mix(.8, .75, uDark));
  }
  return col + waves(p, vec2(0.), g, false);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; if (h.m != 20) return top(P, rd, h.n);
  vec3 N = h.n; bool one = h.a.w < .5; float n = noise(P.xy*.6)*.6 + noise(P.xy*2.1)*.4, dif = max(dot(N, uKey), 0.), r = length(h.a.xy);
  vec3 c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, .74, uDark), col = c*(.96 + .08*n)*(amb()*1.05 + cLamp*dif*1.25);
  col += c*(one ? .24 : .04)*h.b.x*uDark;
  col += pow(max(dot(reflect(rd, N), uKey), 0.), 14.)*mix(.05, .07, uDark);
  col *= mix(.62, 1., smoothstep(-.1, .75, N.z)); col *= mix(1., mix(.42, 1., clamp(h.b.x, 0., 1.)), .85);
  if (h.b.y > .01) { float k = h.b.y*(1. - smoothstep(.055, .10, abs(r - .40))); col = mix(col, one ? vec3(.92, .96, 1.) : mix(vec3(.95), uPal[0]*.55, uDark), k*.9); }
  if (h.b.z < .99) { float t = -ro.z/rd.z; vec3 G = ro + rd*t; col = mix(top(G, rd, vec3(0, 0, 1)), col, h.b.z*(.66 + .34*smoothstep(.72, .98, r))); }
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){ return vec3(0.); }
`;

  // ---------- the stones ----------
  const blank = () => ({ on: false, c: 0, z: 0, s: 0, glow: 1, solid: 1, last: 0, lift: 0, come: null, gone: null, hop: null });
  const disc = Array.from({ length: MAX }, blank), tile = Array.from({ length: MAX }, () => ({ a: 0, want: 0, c: 0, kind: 1 }));
  let st = null, n = 19, P = pitch(19), aim = 0, beam = 0, beamAt = 0, ends = [0, 0, 0, 0], beamC = 0, will = new Set(), dead = new Set(), last = new Set(), row = new Set(), aimAt = [0, 0];
  const xy = k => [((k % n) - (n - 1)/2)*P, (Math.floor(k/n) - (n - 1)/2)*P];

  function apply(g, calm, t) {
    const S = window.StageScene, fast = !!g.fast && !S.still; let prev = st; st = g;
    if (g.size !== n) { n = g.size; P = pitch(n); prev = null; for (let k = 0; k < MAX; k++) { Object.assign(disc[k], blank()); tile[k].a = tile[k].want = 0; } beam = 0; }
    const N = n*n, fresh = [], gone = [];
    for (let k = 0; k < N; k++) { const d = disc[k], c = g.b[k]; if (c >= 0 && (!d.on || d.c !== c)) fresh.push(k); else if (c < 0 && d.on) gone.push(k); }
    const one = fresh.length === 1 && !!prev && !fast, mine = one && prev.hot === fresh[0], [fx, fy] = fresh.length === 1 ? xy(fresh[0]) : [0, 0], hit = !one ? 0 : mine ? 95 : 270;
    for (const k of fresh) {
      const d = disc[k], [x, y] = xy(k); Object.assign(d, { on: true, c: g.b[k], gone: null, hop: null, lift: 0, glow: 1 }); if (mine || fast) d.s = 1;
      d.come = S.still ? null : fast ? { t0: t, hold: 0, dur: 130, drop: 10 } : one ? { t0: t, hold: mine ? 0 : 130, dur: mine ? 95 : 140, drop: mine ? 24 : 74, one } : { t0: t + Math.hypot(x, y)*(calm ? 1.1 : .3), hold: 0, dur: 380, drop: 22 };
      if (S.still) { d.s = 1; d.z = 0; }
    }
    const taken = one && gone.length > 0; gone.sort((a, b) => { const [ax, ay] = xy(a), [bx, by] = xy(b); return Math.hypot(ax - fx, ay - fy) - Math.hypot(bx - fx, by - fy); });
    gone.forEach((k, i) => { const d = disc[k]; d.on = false; d.come = d.hop = null; d.gone = taken ? { t0: t + hit + 60 + Math.min(i, 14)*38, dur: 300, up: 1, i } : { t0: t, dur: 130, up: 0, i }; });
    will = new Set(g.will || []); dead = new Set(g.dead || []); last = new Set(g.last || []); row = new Set(g.line || []);
    // the row that wins lights up stone by stone, then a line of light runs through it
    if (g.line && g.line.length > 1) {
      if (!prev || !prev.line) { g.line.forEach((k, i) => { disc[k].hop = { t0: t + hit + 260 + i*95, i }; }); beamAt = t + hit + 260 + g.line.length*95; }
      ends = [...xy(g.line[0]), ...xy(g.line[g.line.length - 1])]; beamC = g.b[g.line[0]];
    }
    const ban = new Set(g.ban || []);
    for (let k = 0; k < N; k++) { const q = tile[k], o = g.own ? g.own[k] : -1; q.want = ban.has(k) || o >= 0 ? 1 : 0; if (q.want) { q.kind = o >= 0 ? 1 : 2; q.c = Math.max(0, o); } }
    if (g.hot >= 0) aimAt = xy(g.hot);
  }
  function step(t, dt, S) {
    const side = S.side, low = (high, z) => high + (z - high)*side; let busy = false;
    const go = (v, to, ms = 110) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
    const N = n*n, win = st ? st.win : null;
    for (let k = 0; k < N; k++) {
      const d = disc[k], q = tile[k]; q.a = go(q.a, q.want, 160);
      if (d.on) {
        if (d.come) {
          const c = d.come, age = t - c.t0, u = Math.max(0, Math.min(1, (age - c.hold)/c.dur)); busy = true;
          d.s = Math.max(d.s, Math.max(0, Math.min(1, age/(c.one ? 90 : 160)))); d.z = low(c.drop, Math.min(c.drop, 22))*(1 - u*u*u);
          if (u >= 1) { d.come = null; d.z = 0; d.s = 1; if (c.one) { const [x, y] = xy(k); S.ring({ x, y, c: d.c, size: 40 + P*3, amp: .36, dur: 700 }); S.onland?.('put', k); } }
        } else {
          d.lift = go(d.lift, will.has(k) ? 1 : 0); d.z = d.lift*low(12, 5);
          if (d.hop) { const v = (t - d.hop.t0)/340; busy = true; if (v >= 0 && !d.hop.said) { d.hop.said = true; S.onland?.('turn', d.hop.i + 1); } if (v >= 1) d.hop = null; else if (v > 0) d.z = Math.sin(Math.PI*v)*low(22, 5); }
        }
        const lit = row.size ? (row.has(k) ? (d.hop && t < d.hop.t0 ? 1 : 1.7) : .3) : win === 0 || win === 1 ? (d.c === win ? 1.15 : .62) : 1;
        d.glow = go(d.glow, dead.has(k) ? .2 : lit, 260); d.solid = go(d.solid, dead.has(k) ? .42 : will.has(k) ? .72 : 1, 160); d.last = go(d.last, last.has(k) && !row.size && !d.come ? 1 : 0, 90);
      } else if (d.gone) {
        const u = (t - d.gone.t0)/d.gone.dur; busy = true;
        if (u >= 0) { if (d.gone.up && !d.gone.said) { d.gone.said = true; if (d.gone.i < 5) S.onland?.('tray', k); } const e = Math.min(1, u); d.z = d.gone.up*low(58, 10)*(1 - (1 - e)*(1 - e)); d.s = 1 - e*e*e; if (u >= 1 || S.still) { Object.assign(d, blank()); } }
      }
    }
    aim = go(aim, st && st.cross && st.hot >= 0 ? 1 : 0, 70);
    const w = row.size > 1; if (w && t < beamAt) busy = true; beam = go(beam, w && t >= beamAt ? 1 : 0, w ? 200 : 60);
    return busy;
  }
  function fill(data) {
    const N = n*n, H = height(n); let top = 2*H + 1; data.fill(0);
    for (let k = 0; k < N; k++) {
      const d = disc[k], q = tile[k];
      if (d.s > 0) { data.set([d.z, d.s, d.solid, d.c], k*4); data.set([d.glow, d.last], (Table.n + k)*4); top = Math.max(top, d.z + 2*H + 1); }
      if (q.a > 0) data.set([q.a, q.c, q.kind], (2*Table.n + k)*4);
    }
    if (st && st.hot >= 0 && st.b[st.hot] < 0 && !disc[st.hot].on) { data.set([0, 1, .55, st.turn], st.hot*4); data.set([.9, 0], (Table.n + st.hot)*4); }      // where the hand is: a stone not laid yet
    data.set([P, n, radius(n), H], HEAD*4); data.set([aimAt[0], aimAt[1], aim, st ? st.turn : 0], (Table.n + HEAD)*4); data.set(ends, (HEAD + 1)*4); data.set([beam, beamC], (Table.n + HEAD + 1)*4);
    return top;
  }
  const Table = window.StonesScene = { glsl: { both, view, grid: false }, n: MAX + 2, rows: ROWS, apply, step, fill, pace: 620, lobby: { roll: -.5, zoom: .88 } };

  // ---------- what the pages share: the flat board, the pictures, the names of the points, the hand ----------
  Table.board = (size, LET = 'abcdefghijklmnopqrs') => {
    const p = pitch(size), R = radius(size), N = size*size, half = (size - 1)/2, at = k => [((k % size) - half)*p, (Math.floor(k/size) - half)*p], svg = k => at(k).map(v => +(v + HALF).toFixed(2)), a = +(HALF - half*p).toFixed(2), z = +(HALF + half*p).toFixed(2);
    let d = ''; for (let i = 0; i < size; i++) { const v = +(a + i*p).toFixed(2); d += `M${v} ${a}V${z}M${a} ${v}H${z}`; }
    const lines = `<path class="ln" d="${d}"/>` + stars(size).map(k => { const [x, y] = svg(k); return `<circle class="star" cx="${x}" cy="${y}" r="${Math.max(2.6, p*.1).toFixed(1)}"/>`; }).join('');
    const point = q => Math.max(Math.abs(q.x), Math.abs(q.y)) > HALF + 6 ? -1 : [q.y, q.x].reduce((k, v) => k*size + Math.max(0, Math.min(size - 1, Math.round(v/p + half))), 0);
    const name = k => LET[k % size] + (size - Math.floor(k/size));
    return {
      size, N, pitch: p, at, name,
      point,
      say: k => ({ at: [[...at(k), p]] }),
      coords: Array.from({ length: size }, (_, i) => `<text${size > 9 ? ' class="tiny"' : ''} x="${(a + i*p).toFixed(1)}" y="${size > 9 ? 519.5 : 517}">${LET[i]}</text><text${size > 9 ? ' class="tiny"' : ''} x="${size > 9 ? 6.5 : 10}" y="${(a + i*p + 3.2).toFixed(1)}">${size - i}</text>`).join(''),
      flat(g) {
        const C = (k, r, cls) => { const [x, y] = svg(k); return `<circle class="${cls}" cx="${x}" cy="${y}" r="${r.toFixed(1)}"/>`; }, dead = new Set(g.dead || []), row = new Set(g.line || []), will = new Set(g.will || []); let o = '<rect class="bed cell" x="4" y="4" width="516" height="516" rx="18"/>' + lines;
        if (g.cross && g.hot >= 0) { const [x, y] = svg(g.hot); o += `<path class="aim c${g.turn}" d="M${x} ${a}V${z}M${a} ${y}H${z}"/>`; }
        for (let k = 0; k < N; k++) {
          const c = g.b[k], [x, y] = svg(k); if (c >= 0) o += C(k, R, `pc c${c}${dead.has(k) || will.has(k) || (row.size && !row.has(k)) ? ' dim' : ''}`);
          if (g.own && g.own[k] >= 0) o += `<rect class="own c${g.own[k]}" x="${(x - p*.15).toFixed(1)}" y="${(y - p*.15).toFixed(1)}" width="${(p*.3).toFixed(1)}" height="${(p*.3).toFixed(1)}" rx="2"/>`;
        }
        for (const k of g.last || []) if (g.b[k] >= 0 && !row.size) o += C(k, R*.4, `last c${g.b[k]}`);
        for (const k of g.ban || []) { const [x, y] = svg(k), w = p*.13; o += `<path class="ban" d="M${x - w} ${y - w}l${2*w} ${2*w}m0 ${-2*w}l${-2*w} ${2*w}"/>`; }
        if (row.size > 1) { const [x1, y1] = svg(g.line[0]), [x2, y2] = svg(g.line[g.line.length - 1]); o += `<path class="row" d="M${x1} ${y1}L${x2} ${y2}"/>`; }
        if (g.hot >= 0 && g.b[g.hot] < 0) o += C(g.hot, R, `pc ghost c${g.turn}`);
        return o;
      },
      // the end of a game as a small picture. b: [cells] 0 | 1 | -1, from the home side
      picture(b, S) {
        const u = S/(size + .4), m = (S - (size - 1)*u)/2, r = +(u*.45).toFixed(2), e = +(S - m).toFixed(1), f = +m.toFixed(1), q = ['', '']; let l = '';
        for (let i = 0; i < size; i++) { const v = (m + i*u).toFixed(1); l += `M${v} ${f}V${e}M${f} ${v}H${e}`; }
        for (let k = 0; k < N; k++) if (b[k] >= 0) q[b[k]] += `M${(m + (k % size)*u - r).toFixed(1)} ${(m + Math.floor(k/size)*u).toFixed(1)}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 -${2*r} 0`;
        return { under: `<rect class="sq" width="${S}" height="${S}" rx="7"/><path class="ln" d="${l}"/>`, over: `<g class="pcs"><path class="pc c0" d="${q[0]}"/><path class="pc c1" d="${q[1]}"/></g>` };
      },
      // Mouse: the stone is shown where it would go, a click lays it. Finger: a short tap on a small board only aims (the lines of
      // the point light up) and a second tap lays the stone; holding shows the place in a glass above the finger, letting go lays it.
      // rules: can(state, k) -> may it be played, why(state, k) -> said when not, look(state, k) -> {b, turn} for the glass
      hand(api, rules) {
        let hot = -1, pin = -1, down = null, sure = false, held = 0, glass = null; const board = () => document.getElementById('board').getBoundingClientRect(), dense = () => board().width*p/524 < 31, near = (q, k) => { const [x, y] = at(k); return Math.hypot(q.x - x, q.y - y) < Math.max(p*1.15, 24*524/board().width); };
        const aim = k => { const was = hot; hot = k >= 0 && rules.can(api.state, k) ? k : -1; return was !== hot; };
        function show(q) {
          if (!q || hot < 0) { if (glass) glass.hidden = true; return; }
          if (!glass) { glass = document.createElement('div'); glass.className = 'glass'; document.querySelector('.board-wrap').append(glass); }
          const g = rules.look(api.state), [x, y] = svg(hot), w = p*2.7; let o = lines; for (let k = 0; k < N; k++) if (g.b[k] >= 0) { const [cx, cy] = svg(k); if (Math.abs(cx - x) < w + p && Math.abs(cy - y) < w + p) o += `<circle class="pc c${g.b[k]}" cx="${cx}" cy="${cy}" r="${R}"/>`; }
          glass.innerHTML = `<svg class="flat" viewBox="${x - w} ${y - w} ${2*w} ${2*w}">${o}<circle class="pc ghost c${g.turn}" cx="${x}" cy="${y}" r="${R}"/></svg>`; glass.hidden = false;
          const b = board(), px = (q.x + HALF)/524*b.width, py = (q.y + HALF)/524*b.height; glass.style.left = Math.max(48, Math.min(b.width - 48, px)) + 'px'; glass.style.top = (py > 96 ? py - 92 : py + 100) + 'px';
        }
        const lay = k => { if (api.play(k)) { hot = pin = -1; return true; } return false; };
        return {
          down(q) {
            const k = point(q); sure = false; clearTimeout(held); down = { x: q.x, y: q.y, t: performance.now(), k };
            if (!q.touch) return void aim(k);
            if (pin >= 0 && near(q, pin)) { hot = pin; sure = true; } else { pin = -1; if (aim(k) && hot >= 0) api.sound('pick'); }
            if (dense()) held = setTimeout(() => { if (down) { show(q); } }, 170);
          },
          move(q, pressed) {
            const k = point(q); if (!q.touch) return aim(k); if (!pressed || !down) return false;
            if (Math.hypot(q.x - down.x, q.y - down.y) < p*.55 && !down.slid) return false; down.slid = true; sure = false; pin = -1; const c = aim(k); if (dense()) show(q); return c;
          },
          up(q) {
            clearTimeout(held); show(null); const d = down, k = point(q); down = null; if (!d) return;
            if (!q.touch) { aim(k); if (hot >= 0) lay(hot); else if (k >= 0) this.no(k); return; }
            if (hot < 0) { pin = -1; if (k >= 0) this.no(k); return; }
            if (sure || !dense() || d.slid || performance.now() - d.t > 240) { if (!lay(hot)) hot = pin = -1; } else pin = hot;
          },
          no(k) { const w = rules.why?.(api.state, k); if (w) { api.bad(); Stage.say(w); } },
          leave() { clearTimeout(held); show(null); if (pin < 0) hot = -1; down = null; }, clear() { clearTimeout(held); show(null); hot = pin = -1; down = null; },
          ui: () => ({ hot, cross: pin >= 0 || !!(down && hot >= 0 && dense()) }), hint: () => pin >= 0 ? '한 번 더 누르면 놓아요' : '',
        };
      },
    };
  };
})();
