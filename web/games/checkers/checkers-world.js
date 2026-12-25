// Where checkers is played (men-scene.js, world): a smithy at night. Men of hot iron against men of cold steel on hammered plates, over a bed of coals.
// A jump goes up, hangs over its square and comes down like a hammer; sparks fly and the coals flare.
window.CheckersWorld = {
  land: 'anvil', slam: true, bits: 'mix(vec3(.55, .10, -.25), vec3(1., .50, .14)*1.5, uDark)',
  puff: hard => hard ? { out: 60 + Math.random()*190, up: 70 + Math.random()*170, fall: 520, drag: 1.1, r0: 2.6, r1: 1.2, a: 1, life: 420 + Math.random()*380 } : { out: 30 + Math.random()*60, up: 30 + Math.random()*50, fall: 420, drag: 1.6, r0: 1.8, r1: 1, a: .6, life: 260 + Math.random()*160 },
  ground: `{
    bool plate = m == 11 && mod(id.x + id.y, 2.) < .5; float lz = lm(P.xy).z;
    if (plate || m == 12) {                                  // hammered iron
      vec2 u = P.xy*.13 + id*3.7, w = vec2(.35, 0.); float a = noise(u); vec2 g = vec2(noise(u + w) - a, noise(u + w.yx) - a); vec3 M = normalize(vec3(-g*.9, 1.)), Rf = reflect(rd, M);
      col *= .80 + .36*a; col += cLamp*lz*(pow(max(dot(Rf, uKey), 0.), 9.)*mix(.10, .085, uDark));
      if (plate) { vec2 r = abs(l) - TH*.76; float k = length(r); if (k < 4.6) { vec3 B = normalize(vec3(r*sign(l)/3.2, 1.1)); float on = smoothstep(3.6, 2.9, k); col = mix(col*mix(1., .55, smoothstep(4.6, 3.2, k)), cTile*1.5*(amb() + cLamp*max(dot(B, uKey), 0.)*lz*1.7), on); } }
    } else if (m == 11) col *= mix(vec3(1.), vec3(1.10, .97, .86), .8)*(.84 + .28*noise(P.xy*vec2(.05, .40) + id*9.));
    else col += vec3(1., .30, .06)*mix(.05, .13, uDark)*smoothstep(.42, .80, noise(P.xy*.022 + 4.))*uOn.z;                // the glow of the coals in the seams
  }`,
  skin: `{
    float heat = clamp(h.b.y, 0., 1.6), edge2 = smoothstep(.70, .98, rad);
    if (one) { vec2 w = q.xy + vec2(q.z*.7, 0.); float cr = noise(w*.15 + float(i)*3.1)*.72 + noise(w*.42 + float(i))*.28, open = smoothstep(.80, .18, cr); vec3 crust = mix(c*.62, c*.26 + .015, uDark)*(amb() + cLamp*dif*1.2);
      col = crust + uPal[0]*(mix(.20, .30, uDark) + .62*open + .26*edge2)*heat*mix(.62, .80, uDark) + vec3(1., .85, .5)*pow(open, 3.)*heat*.10; }
    else { col *= mix(vec3(.90, .93, .97), vec3(.66, .71, .79), uDark); float turn1 = .5 + .5*sin(rad*R*2.6), an = abs(dot(normalize(q.xy + 1e-3), normalize(uKey.xy))); col *= .90 + .10*turn1; col += cLamp*face*(pow(an, 10.) + .5*pow(1. - an, 14.))*smoothstep(.08, .5, rad)*mix(.10, .16, uDark)*(.8 + .2*turn1); col += vec3(1., .38, .10)*(1. - face)*.035*uDark; }
    col = mix(col, (one ? vec3(1., .93, .80) : mix(vec3(.95), vec3(.05, .055, .07), uDark))*(amb() + cLamp*dif), k*.92);
  }`,
  sky: {
    mood: (st, ms) => [Math.exp(-ms/700), 0],
    frag: `
// lumps of coal lying close: how much glow comes up between them; lump: how light the face of this one is
float coal(vec2 p, out float lump){
  p = p/84. + (vec2(noise(p*.02), noise(p*.02 + 7.)) - .5)*.9; vec2 c = floor(p), f = p - c; float a = 9., b = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = g + .15 + .7*vec2(hash(c + g), hash(c + g + 31.)) - f; float d = dot(o, o); if (d < a) { b = a; a = d; id = hash(c + g + 57.); } else if (d < b) b = d; }
  float gap = sqrt(b) - sqrt(a); lump = (.35 + .65*id)*smoothstep(.0, .5, gap)*(.75 + .5*noise(p*5.)); float on = smoothstep(.38, .74, noise(p*.42 + 11.)); return (exp(-gap*7.)*.62 + exp(-gap*2.2)*.30*id)*(.10 + .90*on);
}
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.08); vec2 p = (ro + rd*((-170. - ro.z)/dz)).xy; float lump, k = coal(p, lump), breath = .55 + .45*noise(p*.0045 + vec2(uT*.07, -uT*.05)) + .14*sin(uT*.55 + p.x*.004), near = exp(-dot(p, p)/560000.);
  float hot = k*breath*(.50 + .50*near)*(1. + 1.5*uPool.x); vec3 ember = mix(vec3(.80, .16, .02), vec3(1., .58, .16), clamp(hot*1.2, 0., 1.));
  vec3 night = vec3(.010, .0075, .0065)*(.4 + 1.4*lump) + ember*hot*.23 + vec3(.05, .016, .004)*near*breath*(1. + uPool.x), day = mix(vec3(.50, .47, .45), vec3(.82, .79, .76), lump) + (ember - .55)*hot*.42;
  vec3 col = mix(day, night, uDark);
  for (int i = 0; i < 3; i++) {                              // a few sparks that rise and go out
    float f = float(i), z = -120. + 30.*f; vec2 q = (ro + rd*((z - ro.z)/dz)).xy + vec2(sin(uT*.35 + f*2.)*22., uT*(16. + 9.*f)), cell = floor(q/190.), u = fract(q/190.); float h1 = hash(cell + f*13.); if (h1 > .45) continue;
    float d = length(u - vec2(.3 + .4*hash(cell + 5.), .3 + .4*hash(cell + 9.)))*190., on = max(0., sin(uT*(.5 + h1) + h1*60.)); col += mix(vec3(.10, -.02, -.10), vec3(.42, .17, .04), uDark)*exp(-d*d/70.)*on*(1. + uPool.x);
  }
  return col*(1. - .3*uHush);
}`,
  },
};
