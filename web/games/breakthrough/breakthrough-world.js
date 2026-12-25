// Where breakthrough is played (men-scene.js, world): sandstone slabs in a desert, the wind drawing ripples over the dunes. The nearer a man is to the far side, the harder it blows.
window.BreakthroughWorld = (() => {
  let wind = 0, phase = 0, at = 0;
  return {
    above: true, land: 'put', bits: 'mix(vec3(.06, .04, .0), vec3(.150, .110, .070), uDark)',
    puff: hard => ({ out: (hard ? 46 : 20) + Math.random()*(hard ? 60 : 20), up: 8 + Math.random()*(hard ? 34 : 10), fall: 50, drag: 2.8, r0: hard ? 4 : 3, r1: hard ? 13 : 8, a: hard ? .5 : .22, life: 420 + Math.random()*360 }),
    ground: `if (m == 11 || m == 12) { float g = noise(P.xy*vec2(.010, .060) + id*3.1)*.6 + noise(P.xy*vec2(.05, .30))*.4; col = mix(col, dot(col, vec3(.30, .45, .25))*mix(vec3(1.06, 1.0, .90), vec3(1.42, 1.06, .74), uDark), .80)*(.95 + .10*g); }`,
    skin: 'if (!one) col *= mix(1., 1.22, uDark);',
    sky: {
      mood(st) {
        const t = performance.now(), dt = Math.min(100, t - at)/1000; at = t;
        let far = 0; if (st?.b && st.win == null) { const rows = [0, 0], n = [0, 0]; st.b.forEach((v, k) => { if (v >= 0) { rows[v & 1] += k >> 3; n[v & 1]++; } }); if (n[0] && n[1]) { const down = rows[0]/n[0] < rows[1]/n[1] ? 0 : 1; st.b.forEach((v, k) => { if (v >= 0) far = Math.max(far, (v & 1) === down ? k >> 3 : 7 - (k >> 3)); }); } }
        wind += (Math.max(0, Math.min(1, (far - 3)/3)) - wind)*(1 - Math.exp(-dt/1.4)); phase = (phase + dt*(1 + 1.8*wind)) % 4000; return [wind, phase];
      },
      frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-110. - ro.z)/min(rd.z, -.08))).xy; float dune = noise(p*.0024 + 5.)*.75 + noise(p*.0062)*.25, a = p.y*.92 + p.x*.38 + 70.*dune, rip = .5 + .5*sin(a*.085 + 1.6*noise(p*.011) - uPool.y*.12), near = exp(-dot(p, p)/800000.);
  float blow = smoothstep(.52, .92, noise(vec2(p.x*.0035 - uPool.y*.16, p.y*.013 + 2.)))*(.25 + .75*uPool.x);
  vec3 night = mix(vec3(.026, .020, .018), vec3(.058, .043, .034), dune)*(.90 + .16*rip)*(.6 + .4*near) + vec3(.034, .026, .019)*blow, day = mix(vec3(.80, .71, .58), vec3(.92, .85, .73), dune)*(.975 + .035*rip) + .05*blow;
  return mix(day, night, uDark)*(1. - .25*uHush);
}`,
    },
  };
})();
