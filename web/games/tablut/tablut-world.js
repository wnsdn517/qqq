// Where tablut is played (men-scene.js, world): a hall of old planks out in a snowstorm, men carved from bone, the king with the warmth of a hearth in him.
// The closer the king is hemmed in, the harder the storm blows.
window.TablutWorld = (() => {
  let storm = 0, phase = 0, at = 0;
  return {
    land: 'bone', bits: 'mix(vec3(.16, .15, .12), vec3(.34, .40, .48), uDark)',
    puff: hard => ({ out: (hard ? 50 : 26) + Math.random()*(hard ? 70 : 24), up: 10 + Math.random()*(hard ? 46 : 16), fall: 40, drag: 2.6, r0: hard ? 5 : 3.5, r1: hard ? 15 : 9, a: hard ? .55 : .32, life: 480 + Math.random()*420 }),
    ground: `{
      vec4 L = lm(P.xy); float far = -slabSd(P.xy), keep = 1. - clamp(t.x*3., 0., .75);
      if (m == 11 || m == 12) {                              // planks, two rows of squares to a board, with snow blown in from the edges
        float row = floor(P.y/PITCH*2. + 40.), g = noise(vec2(P.x*.018 + row*7.3, P.y*.42))*.6 + noise(vec2(P.x*.05 + row*3.1, P.y*1.3))*.4, ring = abs(fract(noise(vec2(P.x*.009 + row*5., P.y*.10))*5.) - .5)*2.;
        float v = dot(col, vec3(.30, .45, .25)); vec3 wood = v*mix(vec3(1.22, 1.0, .80), vec3(1.55, 1.02, .66), uDark)*(.70 + .42*g + .20*ring); wood *= 1. - .40*smoothstep(1.2, .3, (.5 - abs(fract(P.y/PITCH*2.) - .5))*PITCH*.5);
        col = mix(col, wood, keep*.92);
        float sn = noise(P.xy*.020 + 3.)*.55 + noise(P.xy*.062)*.30 + noise(P.xy*.16)*.15 + .42*exp(-max(far, 0.)/26.) - .10, a = smoothstep(.54, .86, sn); vec3 white = mix(vec3(.90, .94, .98), vec3(.52, .60, .70), uDark);
        col = mix(col, white*(amb()*L.w + cLamp*uKey.z*L.z*L.w*.8) + shine(P.xy)*.5, a*.86*keep);
      } else col *= mix(vec3(1.), vec3(1.15, .95, .78), .7);
    }`,
    skin: `{
      bool king = h.b.z > .5; float g = noise(q.xy*vec2(.07, .30) + float(i)*2.3)*.7 + noise(q.xy*vec2(.16, .7) + float(i))*.3, cut = smoothstep(1.1, .4, abs(rad*R - R*.74)*1.3)*step(.5, face), pore = 0.;
      vec3 bone = mix(vec3(.93, .87, .74), vec3(.80, .72, .58), uDark), b2 = one ? mix(c, c*bone*1.25, .45) : mix(c*1.9 + vec3(.05, .035, .02), bone, uDark); b2 *= .80 + .30*g; b2 = mix(b2, b2*.42, max(cut*.8, pore*.45)); float ao = mix(.55, 1., smoothstep(-H, H*.4, q.z));
      vec3 lit2 = amb()*1.05*ao + cLamp*dif*1.2; col = b2*lit2 + pow(1. - max(dot(N, -rd), 0.), 3.)*b2*.18; if (one) col += c*.20*h.b.y*uDark;
      if (king) col += vec3(1., .56, .20)*h.b.y*(mix(.05, .15, uDark) + .22*k*uDark);
      col = mix(col, (king ? mix(vec3(1., .80, .44), vec3(1., .74, .36), uDark) : sign1*lit2), k*.9);
      float cap = smoothstep(.62, .80, noise(q.xy*.13 + float(i)*7.) + .22*smoothstep(.5, 1., rad))*face*(upper ? 1. : 0.)*(king ? 0. : mix(.12, .5, uDark)); col = mix(col, mix(vec3(.95), vec3(.55, .62, .70), uDark)*lit2, cap);
    }`,
    sky: {
      mood(st, ms) {
        const t = performance.now(), dt = Math.min(100, t - at)/1000; at = t; const near = st && st.win == null ? Math.min(1, (st.alarm >= 0 ? .55 : 0) + (1 - (st.dim ?? 1))/.45) : 0, to = Math.min(1, near + .35*Math.exp(-ms/900));
        storm += (to - storm)*(1 - Math.exp(-dt/.9)); phase = (phase + dt*(1 + 2.6*storm)) % 4000; return [storm, phase];
      },
      frag: `
float gust(vec2 q, float f){ return noise(vec2(q.x*.0042 - uPool.y*(.55 + .18*f), q.y*.011 + f*9.))*.6 + noise(vec2(q.x*.011 - uPool.y*(1.0 + .3*f), q.y*.027 + f*4.))*.4; }
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.08), see = 1.; vec3 sum = vec3(0.), hi = mix(vec3(.96, .98, 1.), vec3(.110, .150, .200), uDark), lo = mix(vec3(.55, .64, .73), vec3(.004, .009, .017), uDark);
  for (int i = 0; i < 4; i++) {
    float f = float(i), z = -70. - 150.*f; vec2 p = (ro + rd*((z - ro.z)/dz)).xy, q = vec2(dot(p, vec2(.90, .43)), dot(p, vec2(-.43, .90))); q.y += 26.*sin(q.x*.006 + uT*.3 + f); float near = exp(-dot(p, p)/640000.);
    float g = gust(q, f), a = smoothstep(.34 - .10*uPool.x, .92, g)*(.32 + .34*uPool.x); sum += see*a*mix(lo, hi, .35 + .65*g)*mix(1., .45 + .75*near, uDark); see *= 1. - a;
    vec2 s = vec2(q.x*.55 - uPool.y*(70. + 34.*f), q.y), c = floor(s/(62. + 12.*f)), u = fract(s/(62. + 12.*f)); float h1 = hash(c + f*17.); if (h1 < .42 + .25*uPool.x) { vec2 o = vec2(.3 + .4*hash(c + 3.), .3 + .4*hash(c + 8.)); float d = length((u - o)*vec2(1. - .35*uPool.x, 1.))*(62. + 12.*f)/(6. + f); sum += see*exp(-d*d)*mix(vec3(.16), vec3(.13, .16, .20), uDark)*(1. - .18*f); }
  }
  return (sum + see*lo)*(1. - .3*uHush);
}`,
    },
  };
})();
