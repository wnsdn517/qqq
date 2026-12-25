// Boards of crossing lines (gomoku, connect6, pente, go): what stands on the table (see stage-scene.js) and what the four pages share.
// A slab of stone with engraved lines and low lens-shaped stones, blue and pale. The size of the board is part of the data, so one
// scene shows 9, 15 or 19 lines. A stone rocks when it is set down; the other side's comes in from their edge; stones taken leave one
// after another over the edge of the side that took them; a light runs through a row that is about to win.
//   state: {size, b: [size*size] -1 empty | 0 | 1 (the player's colour), last: [cells], hot: cell, cross: is a finger aiming, turn: 0 | 1,
//           will: [cells the hot stone would take], ban: [cells], own: [size*size] -1 | 0 | 1 (whose ground), dead: [cells], line: [cells of the winning row], win: 0 | 1 | -1,
//           rows: [{c, at: [cells of a row one move short of winning, in order], end: [the points that finish it]}], alarm: [stones the last move threatens],
//           sweep: the stones that go are carried off, as after a taking move, made: how many moves were made (fewer than before: moves are taken back)}
//   window.StonesWorld, set before this file: a page with a board and a place of its own: {wood: glsl of a colour from `vec2 p`, line: glsl colour of the engraving, sky: {frag, mood(state)}, land: the sound of a stone}
(() => {
  'use strict';
  const W = window.StonesWorld || null;
  const MAX = 361, BEAMS = 3, FREE = 32, HEAD = MAX, BEAM = HEAD + 1, MEN = BEAM + BEAMS, COLS = MEN + FREE, ROWS = 3, HALF = 262;
  const pitch = n => Math.min(54, 488/(n - .5)), radius = n => pitch(n)*.47, height = n => pitch(n)*.15;      // height: half of it
  const stars = n => { const a = n > 12 ? 3 : 2, m = (n - 1)/2, at = [a, m, n - 1 - a], out = []; for (const r of at) for (const c of at) if (n > 18 || (r === m) === (c === m)) out.push(r*n + c); return out; };

  const both = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
// D(${HEAD}, 0) = pitch, lines, stone radius, half its height | D(${HEAD}, 1) = where the finger aims, how strongly, colour | D(${HEAD}, 2) = how many stones are on their way
// D(k, 0) = lift, size, how solid, colour | D(k, 1) = glow, last move, slope | D(k, 2) = mark on the board: strength, colour, kind (1 ground, 2 forbidden, 3 wins here)
// D(${BEAM} + i, 0) = a row of light from .. to | D(${BEAM} + i, 1) = strength, colour, has it won
// D(${MEN} + i, 0) = a stone on its way: place, colour | D(${MEN} + i, 1) = size, glow | D(${MEN} + i, 2) = slope, last move. A stone pushed askew is one of these for a while
float segD(vec2 p, vec2 a, vec2 b){ vec2 u = b - a; return length(p - a - u*clamp(dot(p - a, u)/max(dot(u, u), 1.), 0., 1.)); }
// the light and the shadow of a stone at c; a = lift, size, how solid, colour
void falls(inout vec4 s, vec2 p, vec2 c, vec4 B, vec4 a, float glow){
  vec2 dn = -uKey.xy/uKey.z; float up = max(a.x, 0.), d = length(p - c), R = B.z*a.y, e = max(d - R, 0.);
  float li = glow*a.z*a.y*(exp(-e/(B.z*.28))*.34 + exp(-e/B.z)*.09)/(1. + up*.03);
  s.x += li*(1. - a.w)*.8; s.y += li*a.w*.09;
  vec2 u = dn*(up + B.w*1.5); float m = clamp(dot(p - c - dn*up, u - dn*up)/max(dot(u - dn*up, u - dn*up), .5), 0., 1.), soft = 1.3 + up*.16;
  s.z *= mix(1., mix(.10, 1., smoothstep(-soft, soft, length(p - c - mix(dn*up, u, m)) - R*.96)), a.z);
  s.w *= 1. - .55*exp(-e/(B.z*.22))*exp(-up/12.)*a.z*a.y;
}
vec4 light(vec2 p){
  vec4 B = D(${HEAD}, 0), s = vec4(0, 0, 1, 1); int N = int(B.y), F = int(D(${HEAD}, 2).x); vec2 q = floor(p/B.x + B.y*.5);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > B.y - 1.) continue;
    int k = int(c.y)*N + int(c.x); vec4 a = D(k, 0); if (a.y > .01) falls(s, p, (c - (B.y - 1.)*.5)*B.x, B, a, D(k, 1).x);
  }
  for (int i = ${MEN}; i < ${MEN} + F; i++) { vec4 a = D(i, 0), b = D(i, 1); falls(s, p, a.xy, B, vec4(a.z, b.x, 1, a.w), b.y); }
  for (int i = ${BEAM}; i < ${MEN}; i++) {
    vec4 W = D(i, 0), w = D(i, 1); if (w.x < .01) continue;
    float d = segD(p, W.xy, W.zw); s[w.y > .5 ? 1 : 0] += w.x*(exp(-d/5.)*.7 + exp(-d/26.)*.22)*(w.y > .5 ? .5 : 1.);
  }
  return s;
}
`;
  const view = `
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; float s = slabSd(A.xy); vec2 e = vec2(.5, 0.); h.t = t0; h.m = 11; h.n = vec3(0, 0, 1);
  if (s > -5.) h.n = normalize(vec3(vec2(slabSd(A.xy + e.xy) - slabSd(A.xy - e.xy), slabSd(A.xy + e.yx) - slabSd(A.xy - e.yx))*smoothstep(-5., 0., s)*.8, 1.));
}
// a stone at c, higher on one side by the slope v
bool lens(vec3 ro, vec3 rd, vec3 c, float R, float H, vec2 v, out float t, out vec3 n){
  vec3 k = vec3(R, R, H), o = ro - c, d = rd; o.z -= dot(v, o.xy); d.z -= dot(v, d.xy); o /= k; d /= k;
  float a = dot(d, d), b = dot(o, d), h = b*b - a*(dot(o, o) - 1.); if (h < 0.) return false;
  t = (-b - sqrt(h))/a; n = (o + d*t)/k; n = normalize(vec3(n.xy - v*n.z, n.z)); return t > 0.;
}
void pieces(vec3 ro, vec3 rd, inout Hit h){
  if (rd.z > -.001) return;
  vec4 G = D(${HEAD}, 0); float N = G.y, t; int I = int(N); vec3 n;
  uint m = near(); while (m != 0u) { int i = ${MEN} + low(m); vec4 a = D(i, 0), b = D(i, 1); vec3 at = vec3(a.xy, a.z + G.w*b.x); if (lens(ro, rd, at, G.z*b.x, G.w*b.x, D(i, 2).xy, t, n) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4((ro + rd*t - at)/(G.z*b.x), a.w); h.b = vec4(b.y, D(i, 2).z, 1, length(D(i, 2).xy)); } }
  vec2 A = (ro + rd*((uTop - ro.z)/rd.z)).xy/G.x + N*.5, B = (ro + rd*(-ro.z/rd.z)).xy/G.x + N*.5, dir = B - A, c = floor(A), st = sign(dir), inv = 1./max(abs(dir), 1e-5), tm = mix(A - c, c + 1. - A, step(0., dir))*inv;
  for (int i = 0; i < 26; i++) {
    if (min(c.x, c.y) >= 0. && max(c.x, c.y) <= N - 1.) {
      int k = int(c.y)*I + int(c.x); vec4 a = D(k, 0);
      if (a.y > .01) { vec4 b = D(k, 1); vec3 at = vec3((c - (N - 1.)*.5)*G.x, a.x + G.w*a.y); if (lens(ro, rd, at, G.z*a.y, G.w*a.y, b.zw, t, n) && t < h.t) { h.t = t; h.n = n; h.m = 20; h.a = vec4((ro + rd*t - at)/(G.z*a.y), a.w); h.b = vec4(b.xy, a.z, length(b.zw)); return; } }
    }
    if (min(tm.x, tm.y) > 1.) break;
    if (tm.x < tm.y) { c.x += st.x; tm.x += inv.x; } else { c.y += st.y; tm.y += inv.y; }
  }
}
// how deep the engraving is at p: the lines and the star points. gPx: how wide a pixel is on the board; a line is never thinner than that, else some of them vanish in a coarse picture
float gPx = .7;
float cut(vec2 p, vec4 G){
  float N = G.y, w = max(max(.62, G.x*.021), gPx*.52), so = max(.45, gPx*.5); vec2 q = p/G.x + (N - 1.)*.5, i = clamp(floor(q + .5), 0., N - 1.), d = abs(q - i)*G.x, over = max(abs(q - (N - 1.)*.5) - (N - 1.)*.5, 0.)*G.x;
  float l = max(1. - smoothstep(w - so, w + so, max(d.x, over.y)), 1. - smoothstep(w - so, w + so, max(d.y, over.x)));
  float m = (N - 1.)*.5, a = N > 12. ? 3. : 2.; vec2 f = abs(i - m); bool X = f.x < .1 || abs(f.x - m + a) < .1, Y = f.y < .1 || abs(f.y - m + a) < .1;
  if (X && Y && (N > 18. || (f.x < .1) == (f.y < .1))) l = max(l, 1. - smoothstep(-.5, .5, length(d) - max(2.5, G.x*.095)));
  return l;
}
${W ? `vec3 wood(vec2 p){ ${W.wood} }` : ''}
vec3 top(vec3 P, vec3 rd, vec3 N){
  vec4 G = D(${HEAD}, 0), F = D(${HEAD}, 1), L = lm(P.xy); vec2 p = P.xy, id = clamp(floor(p/G.x + G.y*.5), 0., G.y - 1.), c = (id - (G.y - 1.)*.5)*G.x, l = p - c;
  vec4 t = D(int(id.y)*int(G.y) + int(id.x), 2); float n = noise(p*.05)*.5 + noise(p*.33)*.3 + noise(p*1.5)*.2, g = cut(p, G), lip = max(cut(p + normalize(uKey.xy)*.9, G) - g, 0.);
  vec3 lit = shine(p), base = ${W ? `mix(wood(p), ${W.line}, g*.92)` : 'mix(cTile*(.88 + .22*n), cGroove*.9, g*.86)'};
  vec3 col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + lit*mix(1.5, ${W ? '1.0' : '4.2'}, uDark)*(.6 + .4*L.w)); col += cTile*lip*.16*L.z;
  vec3 R = reflect(rd, normalize(N + vec3((n - .5)*.05))); col += shine(p + R.xy/max(R.z, .25)*9.)*mix(.03, .05, uDark)*L.w${W ? '*.3' : ''};
  if (F.z > .01) { vec2 d = abs(p - F.xy); float e = (G.y - 1.)*.5*G.x + 1.; if (max(abs(p.x), abs(p.y)) < e) col = mark(col, uPal[F.w > .5 ? 1 : 0], F.z*(1. - smoothstep(.7, 1.7, min(d.x, d.y)))*.8); }
  // by day light does not show on the pale stone: the row is drawn in the player's colour
  if (uDark < .5) for (int i = ${BEAM}; i < ${MEN}; i++) { vec4 W = D(i, 0), w = D(i, 1); if (w.x > .01) { float b = max(1.1, G.x*(.05 + .06*w.z)); col = mark(col, uPal[w.y > .5 ? 1 : 0], w.x*(1. - smoothstep(b - .6, b + .6, segD(p, W.xy, W.zw)))*.75); } }
  if (t.x > .01) {
    float k; vec3 C = uPal[t.y > .5 ? 1 : 0];
    if (t.z < 1.5) k = 1. - smoothstep(-.5, .5, box2(l, vec2(G.x*.15), G.x*.04));
    else if (t.z < 2.5) { vec2 r = vec2(l.x + l.y, l.x - l.y)*.7071; C = cWall; k = (1. - smoothstep(.6, 1.6, min(abs(r.x), abs(r.y))))*(1. - smoothstep(G.x*.17, G.x*.17 + 1., max(abs(r.x), abs(r.y))))*.62; }
    else { float r = length(l); k = 1. - smoothstep(-.6, .6, r - max(2.4, G.x*.11)) + exp(-r/(G.x*.15))*.4*uDark; }
    col = mark(col, C, k*t.x*mix(.8, .75, uDark));
  }
  return col + waves(p, vec2(0.), g, false);
}
vec3 shade(vec3 ro, vec3 rd, Hit h){
  vec3 P = ro + rd*h.t; gPx = h.t/uF; if (h.m != 20) return top(P, rd, h.n);
  vec3 N = h.n; bool one = h.a.w < .5; float n = noise(P.xy*.6)*.6 + noise(P.xy*2.1)*.4, dif = max(dot(N, uKey), 0.), r = length(h.a.xy);
  vec3 c = one ? uPal[0]*mix(.95, .80, uDark) : uPal[1]*mix(.95, ${W ? '.98' : '.74'}, uDark), col = c*(.96 + .08*n)*(amb()*1.05 + cLamp*dif*1.25);
  ${W ? 'if (!one) { float a = h.a.x*.6 + h.a.y*.8; col *= 1. - .05*uDark*smoothstep(.35, .5, abs(fract(a*4.5 + noise(h.a.xy*2.)*.5) - .5)); }' : ''}      // the growth lines of shell
  col += c*(one ? .24 : .04)*h.b.x*uDark;
  col += pow(max(dot(reflect(rd, N), uKey), 0.), 14.)*(mix(.05, .07, uDark) + h.b.w*1.3);      // a rocking stone catches the lamp
  col *= mix(.62, 1., smoothstep(-.1, .75, N.z)); col = mix(mix(cTile*(amb() + cLamp*uKey.z), col, .36), col, mix(clamp(h.b.x, 0., 1.), 1., uDark)); col *= mix(1., mix(.507, 1., clamp(h.b.x, 0., 1.)), uDark);      // without its light it sinks into the table: paler by day, darker by night
  if (h.b.y > .01) { float k = h.b.y*(1. - smoothstep(.055, .10, abs(r - .40))); col = mix(col, one ? vec3(.92, .96, 1.) : mix(vec3(.95), uPal[0]*.55, uDark), k*.9); }
  if (h.b.z < .99) { float t = -ro.z/rd.z; vec3 G = ro + rd*t; col = mix(top(G, rd, vec3(0, 0, 1)), col, h.b.z*(.66 + .34*smoothstep(.72, .98, r))); }
  return col;
}
vec3 air(vec3 ro, vec3 rd, float T){ ${W ? 'if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.;' : ''} return vec3(0.); }
`;

  // ---------- the stones ----------
  const blank = () => ({ on: false, c: 0, z: 0, s: 0, glow: 1, solid: 1, last: 0, lift: 0, tx: 0, ty: 0, flash: 0, fear: 0, come: null, gone: null, hop: null, rock: null });
  const disc = Array.from({ length: MAX }, blank), tile = Array.from({ length: MAX }, () => ({ a: 0, want: 0, c: 0, kind: 1, wait: 0, beat: 0, tick: false })), beam = Array.from({ length: BEAMS }, () => ({ key: '', v: 0, on: false, c: 0, o: [0, 0], a: [0, 0], z: [0, 0], ea: [0, 0], ez: [0, 0], t0: 0, pace: 1, run: 0, win: false }));
  let st = null, n = 19, P = pitch(19), aim = 0, men = [], will = new Set(), dead = new Set(), last = new Set(), row = new Set(), aimAt = [0, 0], close = null, since = 0;
  const xy = k => [((k % n) - (n - 1)/2)*P, (Math.floor(k/n) - (n - 1)/2)*P], cl = v => Math.max(0, Math.min(1, v)), sm = v => v*v*(3 - 2*v), far = (a, b) => { const [ax, ay] = xy(a), [bx, by] = xy(b); return Math.hypot(ax - bx, ay - by); };
  const around = k => { const x = k % n, y = Math.floor(k/n), out = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && x + i >= 0 && x + i < n && y + j >= 0 && y + j < n) out.push([k + j*n + i, i, j]); return out; };
  // a stone rocks about the way (x, y) and comes to rest; set: it begins leaning, as it was set down
  const rock = (k, t0, a, x, y, set, w = .056, fade = 105) => { const l = Math.hypot(x, y) || 1; disc[k].rock = { t0, a, x: x/l, y: y/l, set, w, fade }; };

  function apply(g, calm, t) {
    const S = window.StageScene, fast = !!g.fast && !S.still; let prev = st; st = g;
    if (g.size !== n) { n = g.size; P = pitch(n); prev = null; men = []; for (let k = 0; k < MAX; k++) { Object.assign(disc[k], blank()); tile[k].a = tile[k].want = 0; } for (const b of beam) b.on = false, b.v = 0; }
    const N = n*n, fresh = [], gone = [], live = !!prev && !fast && !S.still, back = !!prev && g.made < prev.made;
    for (let k = 0; k < N; k++) { const d = disc[k], c = g.b[k]; if (c >= 0 && (!d.on || d.c !== c)) fresh.push(k); else if (c < 0 && d.on) gone.push(k); }
    // one: a move was played; the stone comes from the hand that held it over the board, or from the other side of the table
    const f = fresh.length === 1 ? fresh[0] : -1, one = live && !back && f >= 0 && !!g.last && g.last.includes(f), mine = one && prev.hot === f, hit = !one ? 0 : mine ? 95 : 250;
    for (const k of fresh) {
      const d = disc[k], c = g.b[k], [x, y] = xy(k), up = c ? -1 : 1; Object.assign(d, blank(), { on: true, c, last: 0 });
      if (S.still) d.s = 1;
      else if (one && !mine && men.length < FREE) men.push({ k, c, t0: t, dur: hit, from: [x*.94, y + up*Math.min(150, 60 + P*2)], to: [x, y], up, x, y, z: 60, s: 0, glow: 1, tx: 0, ty: 0 });
      else { if (mine || fast) d.s = 1; d.come = fast ? { t0: t, dur: 130, drop: 10 } : one ? { t0: t, dur: 95, drop: 24, one } : { t0: t + Math.hypot(x, y)*(calm ? 1.1 : .3), dur: 380, drop: 22 }; }
    }
    // the stones taken lose their light at once and leave one after another, the nearest first; a finished board is wiped from one corner
    const taken = live && !back && gone.length > 0 && (one || !!g.sweep), swept = live && !fresh.length && gone.length > 8 && !taken; if (one) gone.sort((a, b) => far(a, f) - far(b, f));
    const gap = Math.max(20, Math.min(38, 1500/gone.length)), t1 = t + hit + (one ? 60 : 120);
    gone.forEach((k, i) => {
      const d = disc[k], [x, y] = xy(k); d.on = false; d.come = d.hop = d.rock = null; d.gone = taken ? { t0: t1 + i*gap, dur: 300, up: 1, i, off: 1 - d.c } : { t0: swept ? t + (x + y + 524)*.32 : t, dur: swept || back ? 210 : 130, up: swept || back ? .4 : 0, i: 9 };
      if (taken && one) for (const [q, i2, j] of around(k)) if (disc[q].on && q !== f && disc[q].c !== d.c) rock(q, t + hit + 20, .11, -i2, -j);      // what closed it in leans on it
    });
    will = new Set(g.will || []); dead = new Set(g.dead || []); last = new Set(g.last || []); row = new Set(g.line || []); if (one) since = t + hit; else if (fresh.length || gone.length) since = 0;
    if (one && g.alarm) for (const k of g.alarm) { const [x, y] = xy(k), [a, b] = xy(f); rock(k, t + hit + 90 + far(k, f)*.7, .2, x - a, y - b, false, .075, 170); disc[k].fear = t + hit + 90 + far(k, f)*.7; }

    // rows of light: one that wins runs both ways from the stone that closed it and stays; one that needs one more move shows where
    const line = g.line && g.line.length > 1 ? g.line : null, rows = line ? [{ c: g.b[line[0]], at: line, end: [], win: true }] : (g.rows || []).slice(0, BEAMS), points = new Map();
    for (const b of beam) if (b.on && !b.off && !rows.some(r => key(r) === b.key)) b.off = t + hit;
    for (const r of rows) {
      const id = key(r), a = r.at[0], z = r.at[r.at.length - 1]; let b = beam.find(q => q.on && !q.off && q.key === id);
      if (!b) {
        b = beam.filter(q => !q.on).sort((p, q) => p.v - q.v)[0]; if (!b) continue; const from = one && r.at.includes(f) ? f : r.at[r.at.length >> 1], pace = r.win ? 95 : 42, run = Math.max(far(from, a), far(from, z))/Math.hypot(...xy(a).map((v, i) => v - xy(r.at[1])[i]))*pace, old = !live || back;
        Object.assign(b, { on: true, off: 0, key: id, c: r.c, win: !!r.win, o: xy(from), a: xy(a), z: xy(z), pace: far(a, r.at[1])/pace, run, t0: old ? t - 9999 : t + hit + (r.win ? 180 : 60), v: 0 }); b.ea = b.o; b.ez = b.o;
        // every stone of the row answers as the light goes under it
        const step = far(a, r.at[1]); let said = 0; if (!old) for (const k of r.at) if (g.b[k] >= 0) { const i = Math.round(far(k, from)/step), at = b.t0 + i*pace; if (r.win) disc[k].hop = { t0: at, i, say: i >= said }; else { rock(k, at, .10, xy(z)[0] - xy(a)[0], xy(z)[1] - xy(a)[1]); disc[k].flash = at; } said = Math.max(said, i + 1); }
        if (r.win && !old) close = { t0: b.t0 + run + 120, x: (b.a[0] + b.z[0])/2, y: (b.a[1] + b.z[1])/2, c: r.c, size: 300, amp: .62 }; else if (!old) close = { t0: b.t0, tone: true };
      }
      for (const k of r.end) if (!points.has(k)) points.set(k, { c: r.c, at: b.t0 + Math.hypot(xy(k)[0] - b.o[0], xy(k)[1] - b.o[1])/b.pace });
    }

    // the marks on the board: forbidden points, the points that win, the ground (it fills in from the stones around it, and once more when the game is counted)
    const ban = new Set(g.ban || []), done = live && !!g.own && won(g) && !won(prev), later = taken && g.sweep ? 260 + gone.length*gap : 0, deep = g.own ? depth(g) : null; let rings = 0;
    for (let k = 0; k < N; k++) {
      const q = tile[k], o = g.own ? g.own[k] : -1, p = points.get(k), was = q.want ? q.kind + 9*q.c : 0; q.want = o >= 0 ? 1 : ban.has(k) ? 1 : p ? .8 : 0; if (!q.want) continue;
      q.kind = o >= 0 ? 1 : ban.has(k) ? 2 : 3; q.c = o >= 0 ? o : p ? p.c : 0; if (q.kind === 2 || was === q.kind + 9*q.c && !done) continue;
      if (!live) { q.wait = q.beat = 0; continue; }
      if (was !== q.kind + 9*q.c) q.a = 0; const [x, y] = xy(k), i = q.kind === 3 ? 0 : done ? Math.round(Math.hypot(x, y)/P) : deep[k]; q.wait = q.kind === 3 ? p.at : t + later + (done ? 320 + i*46 : 60 + i*75); q.beat = 1; q.tick = q.kind === 1 && i === rings && i < 7; if (q.tick) rings++;
    }
    if (done) close = { t0: t + later + 520, x: 0, y: 0, c: g.win, size: 360, amp: .6 };
    if (g.hot >= 0) aimAt = xy(g.hot);
  }
  const won = g => g.win === 0 || g.win === 1, key = r => (r.win ? 'w' : 'r') + r.c + ':' + r.at.join();
  // how many steps the ground at each point lies behind the stones that hold it
  function depth(g) {
    const N = n*n, out = new Array(N).fill(0), next = k => around(k).filter(([, i, j]) => !i || !j).map(q => q[0]); let ring = [];
    for (let k = 0; k < N; k++) if (g.own[k] >= 0) { out[k] = -1; if (next(k).some(q => g.b[q] === g.own[k] && g.own[q] < 0)) ring.push(k); }
    for (let i = 0; ring.length; i++) { const more = []; for (const k of ring) if (out[k] < 0) { out[k] = i; more.push(...next(k).filter(q => out[q] < 0)); } ring = more; }
    return out.map(v => Math.max(0, v));
  }
  function land(k, t, S) {
    const d = disc[k], [x, y] = xy(k); S.ring({ x, y, c: d.c, size: 40 + P*3, amp: W ? .16 : .36, dur: 700 }); S.onland?.(W?.land || 'put', k);
    for (const [q, i, j] of around(k)) if (disc[q].on && !disc[q].rock) rock(q, t + 12, i && j ? .035 : .06, i, j);      // the ones beside it feel it
  }
  function step(t, dt, S) {
    const side = S.side, low = (high, z) => high + (z - high)*side; let busy = false;
    const go = (v, to, ms = 110) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
    const N = n*n, down = t >= since, win = st && down ? st.win : null, lined = row.size > 0 && down; if (!down) busy = true;
    for (let k = 0; k < N; k++) {
      const d = disc[k], q = tile[k];
      if (q.beat && q.want) { busy = true; if (t >= q.wait) { q.beat = 0; q.a = q.want*1.9; if (q.tick) S.onland?.('tray', k); } else if (q.a > q.want) q.a = q.want; } else q.a = go(q.a, q.want, q.a > q.want && q.want ? 260 : 160);
      if (d.on) {
        if (d.come) {
          const c = d.come, age = t - c.t0, u = cl(age/c.dur), [x, y] = xy(k); busy = true; d.s = Math.max(d.s, cl(age/(c.one ? 90 : 160))); d.z = low(c.drop, Math.min(c.drop, 22))*(1 - u*u*u);
          if (c.one) { const a = k*2.4; d.tx = Math.cos(a)*.14; d.ty = Math.sin(a)*.14; }
          if (u >= 1) { d.come = null; d.z = 0; d.s = 1; if (c.one) { rock(k, t, .14, Math.cos(k*2.4), Math.sin(k*2.4), true); land(k, t, S); } }
        } else if (d.s) {
          d.lift = go(d.lift, will.has(k) ? 1 : 0); d.z = d.lift*low(12, 5);
          if (d.hop) { const v = (t - d.hop.t0)/340; busy = true; if (v >= 0 && !d.hop.said) { d.hop.said = true; if (d.hop.say) S.onland?.('turn', d.hop.i + 1); } if (v >= 1) { d.hop = null; rock(k, t, .09, 1, .4); } else if (v > 0) d.z = Math.sin(Math.PI*v)*low(22, 5); }
          if (d.rock) { const r = d.rock, a = t - r.t0, v = a < 0 ? 0 : r.a*Math.exp(-a/r.fade)*(r.set ? Math.cos(a*r.w) : Math.sin(a*r.w)); busy = true; d.tx = r.x*v; d.ty = r.y*v; if (a > r.fade*4.5) { d.rock = null; d.tx = d.ty = 0; } }
        }
        const lit = lined ? (row.has(k) ? (d.hop && t < d.hop.t0 ? 1 : 1.7) : .3) : win === 0 || win === 1 ? (d.c === win ? 1.15 : .62) : 1; let fl = 0; if (d.flash) { const a = t - d.flash; busy = true; if (a > 700) d.flash = 0; else if (a > 0) fl = Math.exp(-a/220)*1.1; }
        if (d.fear) { const a = t - d.fear; busy = true; if (a > 760) d.fear = 0; else if (a > 0) fl = -.95*Math.exp(-a/420)*sm(.5 - .5*Math.cos(a*.0251)); }      // it loses its light, twice
        d.glow = go(d.glow, dead.has(k) ? .2 : Math.max(.1, lit + fl), fl > .3 ? 60 : d.fear ? 40 : 260); d.solid = go(d.solid, dead.has(k) ? .42 : will.has(k) ? .72 : 1, 160); d.last = go(d.last, last.has(k) && !row.size && d.s && !d.come ? 1 : 0, 90);
      } else if (d.gone) {
        const c = d.gone, u = (t - c.t0)/c.dur; busy = true; if (c.up === 1) { d.glow = go(d.glow, .45, 120); d.solid = go(d.solid, 1, 60); }
        if (S.still) Object.assign(d, blank());
        else if (u >= 0 && c.off !== undefined && d.s && men.length < FREE) {
          const [x, y] = xy(k), up = c.off ? -1 : 1; men.push({ k, c: d.c, t0: t, dur: 440 + Math.abs(up*(HALF + 14) - y)*.3, from: [x, y], to: [172 + (c.i*7 % 5)*10, up*(HALF + 15)], up, out: true, i: c.i, x, y, z: 0, s: 1, glow: d.glow, tx: 0, ty: 0 }); Object.assign(d, blank());
        } else if (u >= 0) { const e = Math.min(1, u); d.z = c.up*low(34, 10)*(1 - (1 - e)*(1 - e)); d.s = 1 - e*e*e; if (u >= 1) Object.assign(d, blank()); }
      }
    }
    men = men.filter(m => {
      const u = cl((t - m.t0)/m.dur), [ax, ay] = m.from, [bx, by] = m.to; busy = true;
      if (!m.out) {
        const d = disc[m.k]; if (!d.on) return false; const e = 1 - Math.pow(1 - u, 2.4), v = .14 + .16*(1 - u); m.x = ax + (bx - ax)*e; m.y = ay + (by - ay)*e; m.z = low(46, 24)*(1 - u*u*u*u); m.s = cl(.35 + u*4); m.ty = m.up*v;
        if (u < 1) return true; d.s = 1; d.glow = 1; rock(m.k, t, .14, 0, m.up, true); land(m.k, t, S); return false;
      }
      // up, over the table and down behind its edge
      const e = sm(cl((u - .06)/.9)), l = Math.hypot(bx - ax, by - ay) || 1, w = Math.sin(Math.PI*e)*Math.min(46, l*.17), over = cl((u - .86)/.14); m.x = ax + (bx - ax)*e - (by - ay)/l*w*m.up; m.y = ay + (by - ay)*e + (bx - ax)/l*w*m.up;
      m.z = low(30, 15)*sm(cl(u/.22))*(1 - sm(cl((u - .74)/.26))) - 24*over*over; m.s = 1 - .75*over*over; m.ty = -m.up*.2*Math.sin(Math.PI*e); m.glow = .45;
      if (over > .2 && !m.said) { m.said = true; if (m.i < 6) S.onland?.('tray', m.k); } return u < 1;
    });
    for (const b of beam) {
      const a = t - b.t0; if (b.off) { busy = true; if (t >= b.off) { b.on = false; b.off = 0; } } if (b.on && a < b.run + 1800) busy = true; b.v = go(b.v, !b.on || a < 0 ? 0 : b.win ? 1 : .4 + .7*Math.exp(-Math.max(0, a - b.run)/380), b.on ? 70 : 110);
      if (b.on) for (const [e, to] of [['ea', b.a], ['ez', b.z]]) { const l = Math.hypot(to[0] - b.o[0], to[1] - b.o[1]) || 1, v = Math.min(1, Math.max(0, a)*b.pace/l); b[e] = [b.o[0] + (to[0] - b.o[0])*v, b.o[1] + (to[1] - b.o[1])*v]; }
    }
    if (close) { busy = true; if (t >= close.t0) { if (close.tone) { S.onland?.('turn', 3); S.onland?.('turn', 5); } else S.ring({ ...close, t0: t, dur: 1200 }); close = null; } }
    aim = go(aim, st && st.cross && st.hot >= 0 ? 1 : 0, 70);
    return busy;
  }
  function fill(data) {
    const N = n*n, H = height(n); let top = 2*H + 1; data.fill(0);
    for (let k = 0; k < N; k++) {
      const d = disc[k], q = tile[k];
      if (d.s > 0) { data.set([d.z, d.s, d.solid, d.c], k*4); data.set([d.glow, d.last, d.tx, d.ty], (COLS + k)*4); top = Math.max(top, d.z + 2*H + 1 + Math.hypot(d.tx, d.ty)*radius(n)); }
      if (q.a > 0) data.set([q.a, q.c, q.kind], (2*COLS + k)*4);
    }
    if (st && st.hot >= 0 && st.b[st.hot] < 0 && !disc[st.hot].on) { data.set([0, 1, .55, st.turn], st.hot*4); data.set([.9, 0], (COLS + st.hot)*4); }      // where the hand is: a stone not laid yet
    data.set([P, n, radius(n), H], HEAD*4); data.set([aimAt[0], aimAt[1], aim, st ? st.turn : 0], (COLS + HEAD)*4); data[(2*COLS + HEAD)*4] = men.length;
    beam.forEach((b, i) => { if (b.v > 0) { data.set([...b.ea, ...b.ez], (BEAM + i)*4); data.set([b.v, b.c, b.win ? 1 : 0], (COLS + BEAM + i)*4); } });
    men.forEach((m, i) => { data.set([m.x, m.y, m.z, m.c], (MEN + i)*4); data.set([m.s, m.glow], (COLS + MEN + i)*4); data.set([m.tx, m.ty], (2*COLS + MEN + i)*4); });
    return top;
  }
  const boxes = (d, put) => { const H = height(n); for (let i = 0; i < d[(2*COLS + HEAD)*4]; i++) { const p = (MEN + i)*4, s = d[(COLS + MEN + i)*4], v = Math.abs(d[(2*COLS + MEN + i)*4 + 1])*radius(n); put(i, d[p], d[p + 1], radius(n)*s, d[p + 2] - v, d[p + 2] + 2*H*s + v); } };
  // what of the picture changes with the data: a stone's light ends about three stones away
  function reach(a, b, add) {
    const R = radius(n), H = height(n), wide = 4.6*R + 6, differ = (i, r) => { for (let k = (r*COLS + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    if (differ(HEAD, 0) || differ(HEAD, 1)) add(0, 0, HALF + 2, 60);      // the whole table; what flies past its edge and the light on the floor come on top
    for (let k = 0; k < n*n; k++) { const [x, y] = xy(k); if (differ(k, 0) || differ(k, 1)) { const z = Math.max(a[k*4], b[k*4]); add(x, y, wide + z*.9, z + 3*H); } else if (differ(k, 2)) add(x, y, P*.7, 0); }
    for (let i = 0; i < FREE; i++) if (differ(MEN + i, 0) || differ(MEN + i, 1) || differ(MEN + i, 2)) for (const d of [a, b]) if (i < d[(2*COLS + HEAD)*4]) { const p = (MEN + i)*4; add(d[p], d[p + 1], wide + Math.max(0, d[p + 2])*.9, d[p + 2] + 3*H); }
    for (let i = 0; i < BEAMS; i++) if (differ(BEAM + i, 0) || differ(BEAM + i, 1)) for (const d of [a, b]) if (d[(COLS + BEAM + i)*4] > 0) { const p = (BEAM + i)*4; add((d[p] + d[p + 2])/2, (d[p + 1] + d[p + 3])/2, Math.max(Math.abs(d[p] - d[p + 2]), Math.abs(d[p + 1] - d[p + 3]))/2 + 96, 2*H); }
  }
  const Table = window.StonesScene = { glsl: { both, view, grid: false }, n: COLS, rows: ROWS, loose: { get most() { return Math.max(4.2, P*.16); }, each(put) { for (let k = 0; k < n*n; k++) if (disc[k].s > .9) put(k, ...xy(k), radius(n)); },
    set(d, k, x, y) { const p = k*4, q = (COLS + k)*4, h = (2*COLS + HEAD)*4, i = d[h]; if (d[p + 1] < .5 || i >= FREE) return; const [u, v] = xy(k), m = MEN + i; d.set([u + x, v + y, d[p], d[p + 3]], m*4); d.set([d[p + 1], d[q]], (COLS + m)*4); d.set([d[q + 2] - x*.028, d[q + 3] - y*.028, d[q + 1]], (2*COLS + m)*4); d[p + 1] = 0; d[h] = i + 1; } }, apply, step, fill, boxes, reach, pace: 620, lobby: { roll: -.5, zoom: .88 } };
  if (W) Table.sky = { frag: W.sky.frag, mood: () => W.sky.mood(st) };

  // ---------- what the pages share: the rows about to win, the flat board, the pictures, the names of the points, the hand ----------
  // b[k] = 1 | -1 | 0, wins(k, p): the cells of the row that a stone of p at k would finish, or null. The rows of the last stone come first
  Table.threats = (b, wins, last = -1) => {
    const all = new Map(), out = [];
    for (const p of [1, -1]) for (let k = 0; k < b.length; k++) if (!b[k]) { const at = wins(k, p); if (!at) continue; const id = p + ':' + at.filter(q => q !== k).join(), r = all.get(id) || { p, at: new Set(), end: [] }; for (const q of at) r.at.add(q); r.end.push(k); all.set(id, r); }
    for (const r of all.values()) out.push({ c: r.p > 0 ? 0 : 1, at: [...r.at].sort((x, y) => x - y), end: r.end, new: r.at.has(last) });
    return out.sort((x, y) => y.new - x.new);
  };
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
