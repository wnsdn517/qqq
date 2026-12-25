// A place of its own for the games on the shared table (stage-scene.js, art.sky): the board stands over a deep room that drifts by itself, far below.
// The floor stays near the table, where taken pieces lie, and thins out into the drop. A landing sends a soft light through the depth in its colour, and when a game is nearly
// decided the depth beats slowly in the colour of the side in danger. The table and the camera never move for it. Shobu, Santorini, YINSH, mancala and abalone bring their own place.
// Loaded after stage-scene.js; the game is known by its address.
(() => {
  'use strict';
  // kind: 0 mist, 1 water, 2 snow, 3 sparks, 4 lights of a town, 5 northern lights, 6 a far storm, 7 panes of coloured glass. night / day: [the deep, the bright]; wind: how fast it goes by
  const v = (...a) => `vec3(${a.map(x => x.toFixed(4)).join(', ')})`;
  const PLACE = {
    reversi: { kind: 1, night: [[.001, .006, .010], [.030, .150, .170]], day: [[.30, .50, .54], [.80, .95, .95]], wind: 1 },
    amazons: { kind: 5, night: [[.001, .003, .009], [.030, .170, .130]], day: [[.46, .56, .66], [.92, .98, .97]], wind: .8 },
    ataxx: { kind: 3, night: [[.004, .003, .011], [.080, .060, .190]], day: [[.50, .47, .62], [.95, .93, 1.]], wind: .9, spark: [.55, .60, 1.] },
    blocks: { kind: 7, night: [[.002, .003, .008], [.050, .060, .105]], day: [[.50, .55, .64], [.95, .96, .99]], wind: .6 },
    boxes: { kind: 4, night: [[.002, .003, .008], [.040, .055, .110]], day: [[.50, .55, .62], [.95, .96, .98]], wind: .5, spark: [1., .74, .40] },
    breakthrough: { kind: 6, night: [[.002, .003, .007], [.070, .090, .150]], day: [[.42, .48, .57], [.93, .95, .98]], wind: 1.5 },
    checkers: { kind: 3, night: [[.006, .004, .002], [.120, .075, .035]], day: [[.60, .53, .45], [.99, .95, .89]], wind: 1, spark: [1., .62, .24] },
    chess: { kind: 6, night: [[.002, .002, .006], [.075, .080, .130]], day: [[.44, .47, .54], [.94, .95, .98]], wind: 1.1 },
    connect6: { kind: 3, night: [[.001, .005, .004], [.030, .100, .070]], day: [[.42, .54, .48], [.92, .98, .93]], wind: .6, spark: [.72, 1., .45] },
    go: { kind: 0, night: [[.002, .005, .005], [.090, .140, .130]], day: [[.46, .56, .54], [.95, .98, .97]], wind: .6 },
    gomoku: { kind: 2, night: [[.002, .004, .009], [.060, .085, .130]], day: [[.50, .58, .67], [.95, .97, 1.]], wind: .7, spark: [.80, .88, 1.] },
    hex: { kind: 5, night: [[.002, .002, .010], [.110, .070, .230]], day: [[.50, .48, .64], [.95, .93, 1.]], wind: 1 },
    janggi: { kind: 0, night: [[.004, .004, .004], [.130, .125, .110]], day: [[.55, .55, .50], [.98, .97, .93]], wind: 1 },
    konane: { kind: 1, night: [[.001, .003, .010], [.022, .095, .175]], day: [[.34, .50, .60], [.86, .95, .97]], wind: 1.2 },
    loa: { kind: 4, night: [[.001, .004, .007], [.025, .080, .110]], day: [[.44, .54, .60], [.93, .97, .99]], wind: .6, spark: [.55, .90, 1.] },
    pente: { kind: 2, night: [[.005, .003, .006], [.110, .070, .100]], day: [[.60, .51, .56], [1., .95, .97]], wind: .9, spark: [1., .72, .82] },
    shogi: { kind: 3, night: [[.005, .003, .005], [.105, .065, .085]], day: [[.58, .51, .53], [.99, .95, .95]], wind: .7, spark: [1., .76, .50] },
    tablut: { kind: 2, night: [[.002, .004, .008], [.055, .090, .125]], day: [[.48, .57, .64], [.94, .97, 1.]], wind: 1.7, spark: [.86, .93, 1.] },
  };
  const frag = p => `
const int KIND = ${p.kind}; const float WIND = ${(p.wind || 1).toFixed(3)};
const vec3 N0 = ${v(...p.night[0])}, N1 = ${v(...p.night[1])}, D0 = ${v(...p.day[0])}, D1 = ${v(...p.day[1])}, SP = ${v(...(p.spark || [1, 1, 1]))};
float bank(vec2 q){ return noise(q)*.55 + noise(q*2.1 + 17.3)*.30 + noise(q*4.3 + 5.1)*.15; }
// soft points of one layer; up: 0 they lie still, 1 they pass by
float dots(vec2 q, float cell, float size, float part, vec2 go){
  q += go*uT; vec2 i = floor(q/cell), f = q/cell - i; float h = hash(i + cell); if (h > part) return 0.;
  vec2 o = vec2(hash(i + 7.1), hash(i + 3.7))*.5 + .25 + .10*vec2(sin(uT*.5 + h*90.), cos(uT*.4 + h*70.)); float d = length(f - o)*cell/size;
  return exp(-d*d)*(.55 + .45*sin(uT*(.6 + h*4.) + h*400.));
}
// a square of glass here and there, far out of focus, turning slowly
vec4 pane(vec2 q, float cell, vec2 go){
  q += go*uT; vec2 i = floor(q/cell), f = q/cell - i - .5; float h = hash(i + 3.3); if (h > .46) return vec4(0.); float a = h*40. + uT*(h - .23)*.10, c = cos(a), s = sin(a); f = vec2(c*f.x + s*f.y, -s*f.x + c*f.y); float e = max(abs(f.x), abs(f.y)), u = fract(h*37.);
  return vec4(u < .25 ? vec3(.22, .42, 1.) : u < .5 ? vec3(1., .56, .16) : u < .75 ? vec3(.16, .82, .50) : vec3(.60, .36, 1.), (1. - smoothstep(.16, .30, e))*(.55 + .45*sin(uT*(.25 + h) + h*300.)));
}
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.10), t = uT*WIND, near = 0.; vec3 sum = vec3(0.), pal = uPal[uPool.y > .5 ? 1 : 0]; float see = 1.;
  for (int k = 0; k < 4; k++) {                          // four depths, the nearest first
    float z = -110. - 210.*float(k), fk = float(k); vec2 q = (ro + rd*((z - ro.z)/dz)).xy; float r = exp(-dot(q, q)/520000.), deep = fk/3.;
    vec2 w = q*.0034 + vec2(t*.022, -t*.013)*(1.25 - .25*fk) + fk*11.7; float n = bank(w + .55*vec2(noise(w*1.3 + t*.03), noise(w*1.3 + 9. - t*.025))), a, up = n;
    if (KIND == 1) { vec2 c = q*.010 + fk*5.; float x = noise(c + t*.11), y = noise(c*1.4 - vec2(t*.09, t*.07) + 4.); up = pow(1. - abs(x - y)*1.4, 5.)*.55*(1. - .55*deep) + n*.32; a = .30 + .18*deep; }
    else if (KIND == 5) { float s = q.x*.0042 + q.y*.0016 + 1.6*noise(q*.0022 + t*.03 + fk*3.), y = pow(.5 + .5*sin(s*3.1 + t*.10 + fk*1.9), 5.); up = y*(.55 + .6*noise(vec2(q.x*.020 + t*.06, fk))) + n*.18; a = .34; }
    else a = smoothstep(.40 - .08*deep, .74, n)*(.42 + .25*deep);
    vec3 c = mix(mix(D0, D1, clamp(up*1.25, 0., 1.)), mix(N0*2., N1, up*up*1.9)*(.35 + .85*r)*(1. - .30*uHush), uDark);
    c += pal*uPool.x*r*(.25 + up)*mix(.20, .26, uDark);
    if (KIND == 6) { float beat = floor(uT*.21 + fk*.37), f = fract(uT*.21 + fk*.37), on = step(.62, hash(vec2(beat, fk + 2.))); vec2 o = (vec2(hash(vec2(beat, 5.)), hash(vec2(beat, 8.))) - .5)*900.; c += on*exp(-f*9.)*smoothstep(0., .05, f)*exp(-dot(q - o, q - o)/60000.)*mix(vec3(.10), vec3(.16, .20, .32), uDark)*(.4 + up); }
    float p = 0.;
    if (KIND == 2) p = dots(q + 24.*sin(uT*.3 + fk), 92. + 14.*fk, 7. + 1.5*fk, .55, vec2(9. + 3.*fk, -22. + 3.*fk)*WIND);
    else if (KIND == 3) p = dots(q, 150. + 20.*fk, 8. + 2.*fk, .42, vec2(5. - 3.*fk, 8.)*WIND);
    else if (KIND == 4 && k > 1) p = dots(q, 58. + 9.*fk, 7., .50, vec2(1.2, .5)*WIND)*1.2;
    if (KIND == 7) { vec4 g = pane(q + fk*340., 190. + 46.*fk, vec2(6. - 3.*fk, 4. + fk)*WIND); sum += see*g.rgb*g.a*mix(.16, .085, uDark)*(1. - .55*deep)*(.35 + .65*r); }
    sum += see*a*c; if (p > .003) sum += see*p*mix(SP*.10 + (KIND == 2 ? .10 : 0.), SP*(KIND == 2 ? .10 : .20), uDark)*(1. - .4*deep)*(.4 + .6*r); see *= 1. - a;
  }
  return sum + see*mix(D0*.96, N0, uDark);
}`;
  // the floor thins out a little way from the table
  const thin = view => view.replace(/vec3 air\(vec3 ro, vec3 rd, float T\)/, 'vec3 airOf(vec3 ro, vec3 rd, float T)') + `
vec3 air(vec3 ro, vec3 rd, float T){
  vec3 P = ro + rd*T; if (uCut < .5 && P.z < .6 - SLAB) { float s = max(slabSd(P.xy), 0.); gA = T > 1e5 ? 0. : mix(.55, .80, uDark)*exp(-s*s/2600.)*(.72 + .56*noise(P.xy*.021)); gA = min(gA, 1.); }
  vec3 g = airOf(ro, rd, T); return gA < .999 && uCut < .5 ? g*max(g, 0.)/(abs(g) + .03) : g;      // a faint glow ends softly over the drop
}
`;
  const p = PLACE[location.pathname.split('/').filter(Boolean).pop()?.replace(/\.html$/, '')], S = window.StageScene; if (!p || !S) return;
  let light = 0, whose = 0, at = 0, share = .5, near = 0, over = false; const done = new WeakSet();
  const mood = () => {
    const t = performance.now(), dt = Math.min(100, t - at); at = t; light *= Math.exp(-dt/850); const edge = S.at === 'play' && !over ? Math.max(0, Math.abs(share - .5) - .36)/.14 : 0;
    if (light > .06 || !edge) return [light, whose]; const u = t/1300*2*Math.PI, beat = Math.pow(Math.max(0, Math.sin(u)), 3) + .5*Math.pow(Math.max(0, Math.sin(u - 1.1)), 5); return [edge*beat*.42, share < .5 ? near : 1 - near];
  };
  const give = a => { if (a && a.glsl && !a.sky && !a.glsl.own && !done.has(a)) { done.add(a); a.glsl = { ...a.glsl, view: thin(a.glsl.view) }; a.sky = { frag: frag(p), mood }; } return a; };
  const { mount, use, sync, lead, ring } = S;
  S.mount = o => { give(o.art); return mount.call(S, o); }; S.use = a => use.call(S, give(a));
  S.sync = g => { if (g) { near = g.near ?? 0; over = (g.win ?? null) !== null; } return sync.call(S, g); }; S.lead = x => { share = x ?? .5; return lead.call(S, x); };
  S.ring = w => { if (S.at === 'play' || S.at === 'end') { light = Math.min(1.5, Math.max(light, (w.amp ?? .8)*.5)); whose = w.c ? 1 : 0; } return ring.call(S, w); };
})();
