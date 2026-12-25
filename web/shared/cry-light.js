// 장군 as something that happens on the board (used by janggi-scene.js and shogi-scene.js): an ember runs through the wood from the piece that gives
// check to the king, along the way it would take him, what is around the king glows, and the call is burnt into board and pieces in brush strokes for
// a moment. The answer puts the ember out with a cold light, from the place where it was stopped. The ember stays as long as the check does.
//   const cry = CryLight(row, n, {grid: [columns, rows], first: row of the atlas the calls stand in, set: names in CRY_GLYPHS, base(): from which of them on})
//     .rows          how many rows of the art's data it takes, from `row` on
//     .glsl          vec3 embers(vec3 col, vec2 p, float px): the wood with the ways of the check on it; float kingGlow(), vec3 kingC(): how much and in what light the
//                    game's own shape around the king shines, vec2 kingAt(); vec3 call(vec3 col, vec2 p, float px): any surface with the call on it. Needs uAtlas
//     .paint(g, cell) draws the calls into the atlas (each two cells wide)
//     .apply(state, t, land, flip)   state.ways: [[[x, y], ...], ...] from each piece that gives check to the king | none; state.king: [x, y]; state.cry: which calls (0 장군,
//                    1 멍군, 2 외통), one after another; state.to: where the last move went. land: when that move comes down, null when no move is being played (nothing is called then, and on another board what was called is gone)
//     .step(t, S) -> busy, .fill(data, t) -> true while a call is seen, .reach(a, b, add)
(() => {
  'use strict';
  const WAYS = 14, FROM = 4, ON = 210, HOLD = 860, OFF = 520, SPEED = 1.5;      // the ember runs 1.5 units a ms
  window.CryLight = (R, N, { grid, first, set, base = () => 0 }) => {
    const PER = grid[0] >> 1, glsl = `
// D(0, ${R}) = the call: which, burning in 0..1, heat, going out 0..1 | D(1, ${R}) = its middle, half its width, 1 or -1 (turned) | D(2, ${R}) = the king: x y glow kind | D(3, ${R}) = the kind of the call
// D(${FROM}.., ${R}) = a stretch of the way: from, to | D(.., ${R + 1}) = how far along it begins, how far the ember has come, strength, - | D(.., ${R + 2}) = put out: where, how wide, cold light left, -
const vec3 FIRE = vec3(1., .19, .012), COLD = vec3(.02, .40, .66);
vec2 kingAt(){ return D(2, ${R}).xy; }
float kingGlow(){ return D(2, ${R}).z; }
vec3 kingC(){ return mix(FIRE, COLD, D(2, ${R}).w); }
vec3 embers(vec3 col, vec2 p, float px){
  for (int i = ${FROM}; i < ${FROM + WAYS}; i++) {
    vec4 e = D(i, ${R + 1}); if (e.z <= 0.) break; if (e.y <= e.x) continue; vec4 a = D(i, ${R}), c = D(i, ${R + 2}); vec2 u = a.zw - a.xy, q = p - a.xy; float L = length(u); u /= L;
    float x = dot(q, u), m = clamp(x, 0., min(L, e.y - e.x)), d = length(q - u*m); if (d > 34.) continue; float s = e.x + m, w = max(px*.6, .5);
    float n = noise(p*.21)*.55 + noise(p*.83)*.45, wide = 1.1 + 1.5*n, hot = exp(-max(e.y - s, 0.)/26.)*step(e.y, e.x + L + 60.), core = smoothstep(w, -w, d - wide), glow = exp(-d/7.);
    float out1 = c.y > 0. ? smoothstep(c.y + 5., c.y - 5., abs(s - c.x)) : 0., live = e.z*(1. - out1), cold = out1*c.z; vec3 k = mix(FIRE, vec3(1., .62, .22), hot*.8);
    col *= 1. - .62*smoothstep(wide + 5., wide, d)*(live + cold*.5);      // the wood is charred beside it
    col = mix(col, k*(.55 + 1.1*n + 2.8*hot), core*min(1., live*1.5)); col += k*glow*live*(.16 + .75*hot)*mix(.7, 1., uDark);
    float edge = c.y > 0. ? exp(-abs(abs(s - c.x) - c.y)/9.)*c.z : 0.; col = mix(col, COLD*(1.1 + 2.2*edge), core*min(1., cold*1.4)); col += COLD*glow*(cold*.35 + edge*.8);
  }
  return col;
}
vec3 call(vec3 col, vec2 p, float px){
  vec4 w = D(0, ${R}); if (w.y <= 0.) return col; vec4 b = D(1, ${R}); vec2 q = (p - b.xy)*b.w/b.z; if (abs(q.x) > 1. || abs(q.y) > .5) return col;
  vec2 cell = vec2(1./${grid[0]}., 1./${grid[1]}.), at = vec2(mod(w.x, ${PER}.)*2., ${first}. + floor(w.x/${PER}. + .01)), uv = (at + vec2(q.x + 1., q.y + .5))*cell; vec2 lo = at*cell, hi = lo + vec2(2., 1.)*cell; uv = clamp(uv, lo + .004, hi - .004);
  float lod = max(0., log2(256.*px/b.z)), k = textureLod(uAtlas, uv, lod).r, soft = textureLod(uAtlas, uv, max(lod, 3.4)).r, side = textureLod(uAtlas, uv, max(lod, 1.8)).r;
  float n = noise(q*7. + 3.)*.5 + noise(q*23.)*.32 + noise(q*61.)*.18, along = clamp(q.x*.5 + .5, 0., 1.), g = w.y*1.9 - along*.62 - n*.28, z = w.w*1.3 - n*.95 - .05;      // it burns in as it is written, from left to right, and falls apart into sparks
  float on = smoothstep(0., .10, g)*(1. - smoothstep(0., .09, z)), front = exp(-g*g*90.) + exp(-z*z*170.)*step(.001, w.w), kind = D(3, ${R}).x; vec3 c = mix(FIRE, COLD, kind), top = mix(vec3(1., .74, .34), vec3(.72, 1., 1.), kind);
  col *= 1. - mix(.50, .62, uDark)*soft*on*(1. - w.w);
  float rim = 1. - smoothstep(.50, .92, side), hot2 = noise(vec2(q.x*11. + q.y*5., q.y*46. - q.x*9.))*.6 + noise(q*vec2(48., 70.))*.4; vec3 body = c*(.16 + 2.6*hot2*hot2 + .3*n) + top*rim*(.14 + .55*n) + top*2.4*w.z*(.35 + .8*n);
  if (uDark < .5) body = mix(vec3(.62, .030, .006), vec3(.006, .085, .26), kind)*(.42 + .75*hot2 + .25*n) + c*w.z*.8*n + top*rim*.05;      // by day it is lacquer, not light: light would be lost on pale wood
  col = mix(col, body, clamp(k*on, 0., 1.)); return col + top*k*front*mix(.5, 2.4, uDark)*step(.001, g + .06) + c*soft*(1. - k*.8)*on*(.26 + .55*w.z)*(1. - w.w)*mix(.12, 1., uDark);
}
`;
    const LONG = pts => pts.reduce((n, p, i) => i ? n + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0), near = (pts, [x, y]) => {      // how far along the way the nearest point of it is, and how near
      let best = [0, 1e9], s = 0; for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], u = pts[i][0] - a, v = pts[i][1] - b, L = Math.hypot(u, v), m = Math.max(0, Math.min(1, ((x - a)*u + (y - b)*v)/(L*L))), d = Math.hypot(x - a - u*m, y - b - v*m); if (d < best[1]) best = [s + L*m, d]; s += L; } return best;
    };
    let ways = [], calls = [], king = null, sign = 1, sig = '', heard = [], on = null;
    function apply(g, t, land, flip) {
      const now = (g.ways || []), id = JSON.stringify([now, g.king]), one = land != null; sign = flip ? -1 : 1; if (id === sig && !one && g.b === on) return; sig = id; on = g.b; calls = []; heard = [];
      if (!one) ways = [], king = null;
      // what burnt so far goes out from where the answer came down: on the way, where the piece stood that is gone, or where the king left
      for (const w of ways) if (!w.out) { const [s, d] = near(w.pts, g.to || w.pts[0]); w.out = { t: land, s: d < 12 ? s : w.long }; }
      if (king && !king.out) king.out = land;
      const answer = one && g.cry?.[0] === 1, at = one ? land + (answer && g.cry.length > 1 ? 560 : 0) : -1e6;
      for (const pts of now) ways.push({ pts, long: LONG(pts), t: at, out: null }); if (now.length) king = { at: g.king, t: at + (one ? 60 + LONG(now[0])/SPEED : 0), out: null, was: king?.out ? king : null };
      if (one && g.cry) g.cry.forEach((w, i) => { const t0 = w === 1 ? land + 40 : at + 70, short = i < g.cry.length - 1; calls.push({ w, t0, hold: short ? 190 : w === 2 ? 1000 : HOLD, off: short ? 220 : OFF }); }), heard = g.cry.map((w, i) => ({ t: w === 1 ? land : at, k: ['check', 'parry', 'mate'][w] }));
      else if (one && ways.some(w => w.out?.t === land)) heard = [{ t: land, k: 'parry' }];
    }
    function step(t, S) {
      let busy = false; if (S.still) { ways = ways.filter(w => !w.out); if (king?.out) king = null; calls = []; heard = []; return false; }
      while (heard.length && t >= heard[0].t) S.onland?.(heard.shift().k); if (heard.length) busy = true;
      ways = ways.filter(w => !w.out || t < w.out.t + 1000); calls = calls.filter(c => t < c.t0 + ON + c.hold + c.off); if (king?.out && t > king.out + 900) king = null;
      for (const w of ways) if (w.out || t < w.t + w.long/SPEED + 2600) busy = true; return busy || !!calls.length;
    }
    // strong while it is news, then low and steady until the check is answered
    const glowAt = (t, t0) => { const u = t - t0; return u < 0 ? 0 : .62 + .38*Math.exp(-u/900)*(1 + .35*Math.sin(u/130)); }, last = (t, t0, done) => t > t0 + done ? .62 : glowAt(t, t0);
    function fill(data, t) {
      const put = (i, r, ...v) => data.set(v, ((R + r)*N + i)*4), c = calls.find(q => t >= q.t0); let n = FROM;
      if (c) { const u = t - c.t0, z = Math.max(0, (u - ON - c.hold)/c.off); put(0, 0, c.w + base(), Math.min(1, u/ON*.9 + .02), Math.exp(-Math.max(0, u - ON*.6)/210), Math.min(1, z)); put(1, 0, 0, 0, c.w === 2 ? 196 : 176, sign); put(3, 0, c.w === 1 ? 1 : 0, 0, 0, 0); }
      if (king) { const k = king, out = k.out && t > k.out ? Math.max(0, 1 - (t - k.out)/800) : null; put(2, 0, k.at[0], k.at[1], out === null ? last(t, k.t, 2500) : out*.8, out === null ? 0 : 1); if (k.was && t < k.t) put(2, 0, k.was.at[0], k.was.at[1], Math.max(0, .8 - (t - k.was.out)/800), t > k.was.out ? 1 : 0); }
      for (const w of ways) {
        if (t < w.t) continue; const come = Math.min(w.long + 200, (t - w.t)*SPEED), out = w.out && t > w.out.t ? t - w.out.t : 0; let s = 0;
        for (let i = 1; i < w.pts.length && n < FROM + WAYS; i++) { const [a, b] = w.pts[i - 1], [x, y] = w.pts[i]; put(n, 0, a, b, x, y); put(n, 1, s, come, last(t, w.t, 2600), 0); put(n++, 2, w.out ? w.out.s : 0, out ? 4 + out*1.1 : 0, Math.max(0, 1 - out/950)*.9, 0); s += Math.hypot(x - a, y - b); }
      }
      return !!c;
    }
    function reach(a, b, add) {
      const at = (d, i, r, k) => d[((R + r)*N + i)*4 + k], differ = (i, r) => { for (let k = 0; k < 4; k++) if (at(a, i, r, k) !== at(b, i, r, k)) return true; return false; };
      if (differ(0, 0) || differ(1, 0)) for (const d of [a, b]) if (at(d, 0, 0, 1) > 0) { const w = at(d, 1, 0, 2); add(-w/2, 0, w/2 + 2, 44); add(w/2, 0, w/2 + 2, 44); }
      if (differ(2, 0)) for (const d of [a, b]) if (at(d, 2, 0, 2) > 0) add(at(d, 2, 0, 0), at(d, 2, 0, 1), 120);
      for (let i = FROM; i < FROM + WAYS; i++) if (differ(i, 0) || differ(i, 1) || differ(i, 2)) for (const d of [a, b]) if (at(d, i, 1, 2) > 0) for (const u of [0, .25, .5, .75, 1]) add(at(d, i, 0, 0)*(1 - u) + at(d, i, 0, 2)*u, at(d, i, 0, 1)*(1 - u) + at(d, i, 0, 3)*u, 36 + Math.max(Math.abs(at(d, i, 0, 0) - at(d, i, 0, 2)), Math.abs(at(d, i, 0, 1) - at(d, i, 0, 3)))/8);
    }
    const paint = (g, cell) => { g.save(); g.fillStyle = '#fff'; set.forEach((k, i) => { const d = window.CRY_GLYPHS?.[k]; if (!d) return; g.setTransform(cell*.0091, 0, 0, cell*.0091, (i % PER*2 + 1)*cell, (first + Math.floor(i/PER) + .5)*cell); g.fill(new Path2D(d)); }); g.restore(); };
    return { rows: 3, glsl, paint, apply, step, fill, reach };
  };
})();
