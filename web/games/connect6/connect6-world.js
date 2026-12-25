// Where connect6 is played (stones-scene.js, StonesWorld): a slab of dark granite in a wood on a summer night, a few fireflies about it.
// While a row is about to win the fireflies go out one by one.
window.StonesWorld = (() => {
  let near = 0, at = 0;
  return {
    land: 'put', line: 'mix(vec3(.13, .15, .155), vec3(.200, .225, .235), uDark)',
    wood: `float a = noise(p*.030), b = noise(p*.62), c = noise(p*1.35 + 9.);
      return mix(vec3(.72, .745, .74), vec3(.046, .053, .058), uDark)*(.93 + .10*a + .08*b) + mix(-.035, .012, uDark)*smoothstep(.74, .86, c);`,
    sky: {
      mood(st) { const t = performance.now(), dt = Math.min(100, t - at); at = t; near += ((st && st.win == null && st.rows?.length ? 1 : 0) - near)*(1 - Math.exp(-dt/900)); return [near, 0]; },
      frag: `
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.08); vec2 p = (ro + rd*((-150. - ro.z)/dz)).xy; float leaf = noise(p*.0050 + vec2(uT*.010, 3.))*.7 + noise(p*.0125 - vec2(uT*.014, 0.))*.3, near = exp(-dot(p, p)/800000.);
  vec3 col = mix(mix(vec3(.72, .80, .72), vec3(.84, .90, .83), leaf), mix(vec3(.007, .014, .011), vec3(.017, .032, .023), leaf)*(.6 + .4*near), uDark);
  for (int i = 0; i < 2; i++) {
    float f = float(i), cell = 210. - 40.*f; vec2 q = (ro + rd*((-70. - 90.*f - ro.z)/dz)).xy/cell + f*5.1, c = floor(q); float h1 = hash(c + f*11.); if (h1 > .42) continue;
    vec2 o = .5 + .24*vec2(sin(uT*(.21 + h1*.3) + h1*50.), cos(uT*(.17 + h1*.4) + h1*90.)); float r = length(q - c - o)*cell/(5.2 - f), on = pow(max(0., sin(uT*(.5 + h1*.8) + h1*200.)), 2.)*step(uPool.x, .15 + 2.*h1);
    col += on*(exp(-r*r) + .16*exp(-r*.55))*mix(vec3(.02, .04, -.10), vec3(.150, .190, .040), uDark);
  }
  return col*(1. - .25*uHush);
}`,
    },
  };
})();
