// Where gomoku is played (stones-scene.js, StonesWorld): a dark walnut board with pale inlaid lines, late, by a window with rain on it.
// While a row is one stone short of five the lights outside go down.
window.StonesWorld = (() => {
  let near = 0, at = 0;
  return {
    land: 'goban', line: 'mix(vec3(.26, .17, .11), vec3(.360, .275, .190), uDark)',
    wood: `float w = noise(vec2(p.y*.022 + 3., p.x*.0030))*3.0 + p.y*.009, ring = .5 + .5*sin(w*8.), fine = noise(vec2(p.y*.8, p.x*.020));
      return mix(vec3(.74, .57, .43), vec3(.098, .058, .038), uDark)*(.94 + .07*ring + .06*fine);`,
    sky: {
      mood(st) { const t = performance.now(), dt = Math.min(100, t - at); at = t; near += ((st && st.win == null && st.rows?.length ? 1 : 0) - near)*(1 - Math.exp(-dt/700)); return [near, 0]; },
      frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-90. - ro.z)/min(rd.z, -.08))).xy; float fall = exp(-dot(p, p)/800000.); vec3 far = vec3(0.);
  for (int i = 0; i < 2; i++) { float f = float(i), cell = 300. - 80.*f; vec2 q = p/cell + f*3.7, c = floor(q); for (int y = 0; y <= 1; y++) for (int x = 0; x <= 1; x++) { vec2 g = c + vec2(x, y) - .5 + floor(fract(q) + .5) - .5, o = g + .5 + .5*vec2(hash(g + f), hash(g + 7.)); float h1 = hash(g + 13.), d = length(q - o); far += mix(vec3(1., .62, .30), vec3(.45, .62, 1.), step(.55, h1))*exp(-d*d*14.)*step(.35, h1)*(.8 + .2*sin(uT*.4 + h1*40.)); } }
  vec2 r = vec2(p.x/7., p.y/150. + uT*.55); r.y += hash(vec2(floor(r.x), 2.))*9.; float streak = step(.86, hash(floor(r)))*smoothstep(0., .5, fract(r.y))*smoothstep(1., .6, fract(r.y))*smoothstep(.5, .1, abs(fract(r.x) - .5));
  vec3 night = vec3(.011, .013, .020) + far*.030*(1. - .75*uPool.x) + vec3(.011, .014, .020)*streak, day = vec3(.76, .79, .83) + (far - .3)*.05*(1. - .7*uPool.x) - .020*streak - .06*uPool.x;
  return mix(day, night*(.55 + .45*fall), uDark)*(1. - .25*uHush);
}`,
    },
  };
})();
