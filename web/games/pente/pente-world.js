// Where pente is played (stones-scene.js, StonesWorld): a slab of limestone on the sand after sunset, the edge of a wave coming up the beach and going back.
window.StonesWorld = {
  land: 'put', line: 'mix(vec3(.19, .145, .125), vec3(.030, .024, .026), uDark)',
  wood: `float a = noise(p*vec2(.012, .034)), b = noise(p*.30), c = noise(p*.95 + 4.);
    return mix(vec3(.83, .80, .755), vec3(.170, .148, .140), uDark)*(.94 + .09*a + .04*b)*(1. - .10*smoothstep(.76, .84, c));`,
  sky: { mood: () => [0, 0], frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-70. - ro.z)/min(rd.z, -.08))).xy; float sand = noise(p*vec2(.0045, .012)), come = 250. + 95.*sin(uT*.30), edge = p.y*.94 + p.x*.34 + 46.*noise(vec2(p.x*.007, uT*.05)) + 18.*noise(vec2(p.x*.021, 4.)) - come;
  float sea = smoothstep(-10., 26., edge), wet = smoothstep(-190., 10., edge), foam = exp(-pow((edge - 6.)/15., 2.)) + .35*exp(-pow((edge - 74.)/24., 2.));
  vec3 night = mix(mix(vec3(.052, .037, .038), vec3(.068, .049, .047), sand)*(1. - .30*wet), vec3(.022, .032, .050), sea) + vec3(.045, .042, .046)*foam, day = mix(mix(vec3(.86, .80, .74), vec3(.91, .86, .80), sand)*(1. - .07*wet), vec3(.70, .80, .84), sea) + .09*foam;
  return mix(day, night, uDark)*(1. - .25*uHush);
}` },
};
