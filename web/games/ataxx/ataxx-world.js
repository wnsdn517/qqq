// Where ataxx is played (men-scene.js, world): shallow wells in a plate of clear glass over a dim light table; the men are drops that take in what they touch.
window.AtaxxWorld = {
  above: true, land: 'drop', bits: 'vec3(0.)',
  ground: `if (m == 11) { float e = box2(l, vec2(TH*.80), TH*.42); col *= mix(1.05, .90, smoothstep(4., -10., e)); col += cTile*.12*exp(-e*e/3.)*lm(P.xy).z; }`,
  skin: `{
    float in1 = 1. - smoothstep(.0, 1., rad); vec2 hl = q.xy/R - normalize(uKey.xy)*.46; float gl = exp(-dot(hl, hl)*26.);
    col *= mix(.90, 1.10, smoothstep(-.7, .8, dot(q.xy/R, -normalize(uKey.xy)))); col += c*.10*in1 + gl*mix(.30, .34, uDark)*(upper ? 1. : 0.); }`,
  sky: { mood: () => [0, 0], frag: `
vec3 sky(vec3 ro, vec3 rd){
  float dz = min(rd.z, -.08); vec2 p = (ro + rd*((-120. - ro.z)/dz)).xy; float near = exp(-dot(p, p)/520000.); vec3 col = mix(mix(vec3(.80, .79, .84), vec3(.93, .93, .96), near), mix(vec3(.011, .010, .017), vec3(.040, .036, .054), near), uDark);
  for (int i = 0; i < 2; i++) {                              // drops lying on the table, slowly growing and drying up
    float f = float(i), cell = 260. - 80.*f; vec2 v = p/cell + f*3.3, k = floor(v); float h1 = hash(k + f*7.); if (h1 > .5) continue; vec2 o = v - k - .35 - .3*vec2(hash(k + 2.), hash(k + 5.)); float R = (.10 + .13*h1)*(.85 + .15*sin(uT*.25 + h1*50.)), d = length(o)/R, in1 = smoothstep(1.04, .92, d);
    col += in1*(mix(-.025, .006, uDark) + mix(.05, .022, uDark)*smoothstep(.4, 1., d)*smoothstep(-.6, .9, dot(o, vec2(.6, .7))/R));
  }
  return col*(1. - .25*uHush);
}` },
};
