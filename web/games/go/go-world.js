// Where go is played (stones-scene.js, StonesWorld): a thick board of honey-coloured wood in a quiet room, the shade of leaves moving over the floor.
window.StonesWorld = {
  land: 'goban', line: 'mix(vec3(.20, .125, .065), vec3(.022, .012, .006), uDark)',
  wood: `float w = noise(vec2(p.x*.030, p.y*.0035))*2.6 + p.x*.012, ring = .5 + .5*sin(w*9.), fine = noise(vec2(p.x*.9, p.y*.022));
    return mix(vec3(.80, .60, .36), vec3(.30, .180, .082), uDark)*(.95 + .055*ring + .05*fine);`,
  sky: { mood: () => [0, 0], frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-70. - ro.z)/min(rd.z, -.08))).xy, sway = vec2(sin(uT*.23), cos(uT*.17))*9.; float near = exp(-dot(p, p)/700000.);
  float leaf = noise((p + sway)*.0046 + 2.)*.8 + noise((p + sway*1.6)*.011)*.2, sun = smoothstep(.10, .95, leaf), grain = noise(vec2(p.x*.010, p.y*.10));
  vec3 night = vec3(.014, .017, .013)*(.9 + .2*grain) + vec3(.017, .018, .011)*sun, day = vec3(.70, .70, .62)*(.97 + .05*grain) + vec3(.13, .125, .10)*sun;
  return mix(day, night*(.5 + .5*near), uDark)*(1. - .25*uHush);
}` },
};
