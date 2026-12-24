// A lit board game table (WebGL2, no library): the room, the camera and the light of the Quoridor page (quoridor-scene.js)
// for boards with other pieces. What stands on the table comes from the game's own file (reversi-scene.js, amazons-scene.js,
// abalone-scene.js), called the `art` here. The page's SVG stays on top for input and draws everything where this is off.
//
//   StageScene.mount({board, tint, lost, art})   board: the element the SVG fills; tint(): {p1, p2, bg} as css colours
//   StageScene.on                                true while the scene draws the board
//   StageScene.sync(state)                       what to show; read by art.apply(state, calm, t)
//   StageScene.view(name)                        'lobby' (tilted, the demo plays by itself) | 'play' (straight above, matches the SVG) | 'end'
//   StageScene.demo(states, from)                the positions the lobby walks through, starting again from number `from`
//   StageScene.enable(bool)                      the 입체 효과 setting (shared with Quoridor)
//   StageScene.use(art)                          the same game drawn another way; .leans: play is seen at a slant, so the SVG lies over another picture
//   StageScene.ring({x, y, c, size, amp, dur})   a ring of light running out over the board
//   StageScene.side                              0 seen from straight above .. 1 seen from the side. During play the camera never moves: a board that heaves at every move is tiring
//   StageScene.hush(0..1)                        the lamp goes down (somebody is thinking); .slow(rate, ms): time runs slower for a while
// Pieces move on the table's own clock (the t of apply / step / fill), which slow() stretches.
//
// The art: {glsl: {both, view}, n, rows, apply(state, calm, t), step(t, dt, scene) -> busy, fill(data, t, key) -> highest point}      key: the way to the lamp
//   glsl.both   `float slabSd(vec2)` the outline of the table, `vec4 light(vec2 p)` = (light of player 1, of player 2, lamp, corners)
//               at a point of the table top; it is painted into a small picture first, so one lookup lights a pixel
//   glsl.view   `void table(vec3 ro, vec3 rd, float t0, inout Hit h)`, `void pieces(vec3 ro, vec3 rd, inout Hit h)`,
//               `vec3 shade(vec3 ro, vec3 rd, Hit h)`, `vec3 air(vec3 ro, vec3 rd, float T)`
//   atlas       optional: () -> a canvas, read in glsl.view through `uniform sampler2D uAtlas`; theme: {dark, light} colours over THEME
//   fill        writes n * rows * 4 numbers, read in the shader with D(i, row)
//   lobby, end  optional: {roll, zoom, tilt, turn, right} how the camera stands there (end: zoom and small are its size on a wide screen and on a phone). turn: seen from beside, for a board that stands upright
//   play        optional: {tilt, roll, zoom, H, y}: a game of heights is played leaning back (tower-scene.js). The SVG no longer matches the board then: the page
//               asks art.pick(from, to) for the cell under the finger, and StageScene.spot(x, y, z) for where a point of the board shows
//   boxes       optional: (data, put): put(i, x, y, r, z0, z1) = the space item i (0..31) stands in. The shader then asks `uint near()` which
//               items a pixel can meet at all, and takes them one by one with `low(m)`, lowest first
//   reach       optional: (was, data, add): add(x, y, r, top) = where the picture differs between two fills (a square of the table, up to a height).
//               While the camera stands still only that is drawn again (seen from straight above, or in a game with a `play` view)
//   mesh        optional: pieces made of triangles: {vert, frag, build(), list(data, put)}
//               build -> {at: Float32Array [x y z shade, nx ny nz -] a corner, index, parts: [[first, count]]}; list calls put(part, i) for each item i on the table
//               vert  `void pose(int i, vec3 p, vec3 n, out vec3 P, out vec3 N, out mat3 M)`: where a corner of item i stands, M: how the item is turned
//               frag  `vec3 body(int i, vec3 q, float shade, mat3 M, vec3 P, vec3 N, vec3 ro, vec3 rd)`: its colour there, q: the corner before pose
//               What lies below the table top is not drawn
// It draws only what changed, while something moves, then sharpens it over a few frames and stops.
(() => {
  'use strict';
  const HALF = 262, SLAB = 30, LM = 384, EXT = 400, SAMPLES = 8, TILE = 5;      // 2^TILE pixels a side: the squares of the screen that know which pieces they can show
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 1., 1.); }`;      // as far away as can be: behind every solid piece
  const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uData; uniform float uDark; uniform vec3 uKey;
out vec4 o;
const float SLAB = 30., GD = 7., EXT = ${EXT}.;
vec4 D(int i, int row){ return texelFetch(uData, ivec2(i, row), 0); }
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
float box2(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
`;
  // square tables: NC cells a side, PITCH apart, tiles 2*TH wide (the art defines the three before this)
  const GRID = `
float slabSd(vec2 p){ return box2(p, vec2(262.), 20.); }
float rimSd(vec2 p){ return max(slabSd(p), -box2(p, vec2(251.), 9.)); }
// distance to the nearest tile (< 0 inside), with the direction out of it
float tileSd(vec2 p, out vec2 id, out vec2 g){
  vec2 q = p/PITCH + NC*.5; id = clamp(floor(q), 0., NC - 1.);
  vec2 l = (q - id - .5)*PITCH, d = abs(l) - TH + 7.5, m = max(d, 0.);
  g = sign(l)*(d.x > 0. && d.y > 0. ? normalize(m) : d.x > d.y ? vec2(1,0) : vec2(0,1));
  return length(m) + min(max(d.x, d.y), 0.) - 7.5;
}
vec2 cellAt(vec2 id){ return (id - NC*.5 + .5)*PITCH; }
`;
  const GRIDVIEW = `
// 11 a tile, 12 the frame, 13 the wall of a groove, 14 the bottom of a groove; h.a.xy: the way out of the tile
void table(vec3 ro, vec3 rd, float t0, inout Hit h){
  vec3 A = ro + rd*t0; vec2 id, g; float s = tileSd(A.xy, id, g), r = rimSd(A.xy);
  if (min(s, r) < 0.) { h.t = t0; h.m = s < r ? 11 : 12; h.n = vec3(0, 0, 1); return; }
  float t1 = -(ro.z + GD)/rd.z; vec3 B = ro + rd*t1; vec2 g2; float s1 = tileSd(B.xy, id, g2);
  if (min(s1, rimSd(B.xy)) < 0.) { h.t = mix(t0, t1, .5); h.m = 13; h.n = normalize(vec3(g2, .25)); }
  else { h.t = t1; h.m = 14; h.n = vec3(0, 0, 1); }
}
// the stone of a tile, a frame or a groove, under the lamp and the pieces' light
vec3 stone(vec3 P, vec3 rd, int m, vec3 N, vec3 lit, vec4 hi, vec3 hiC){
  vec2 id, g; float s = tileSd(P.xy, id, g), n = noise(P.xy*.11)*.6 + noise(P.xy*.45)*.3 + noise(P.xy*1.7)*.1;
  vec4 L = lm(P.xy); vec3 col;
  if (m == 11 || m == 12) {
    vec3 base = (m == 11 ? cTile*(1. + (hash(id + 3.) - .5)*.11 + tone(id)) : cGroove*1.25)*(.9 + .2*n);
    if (m == 11) N = normalize(vec3(g*smoothstep(-4., 0., s)*.75, 1.));
    col = base*(amb()*L.w + cLamp*max(dot(N, uKey), 0.)*L.z*L.w + lit*mix(1.6, 4.6, uDark)*(.6 + .4*L.w));
    vec3 R = reflect(rd, normalize(N + vec3((n - .5)*.05))); col += shine(P.xy + R.xy/max(R.z, .25)*9.)*mix(.03, .055, uDark)*L.w;
    if (m == 11 && hi.x > .002) col = mark(col, hiC, hi.x*(.42 + hi.y*smoothstep(-4.8, -2.4, s)*mix(3., 1.6, uDark)));
  } else if (m == 13) col = cTile*.42*(amb() + lit*1.6);
  else col = cGroove*(.5 + .5*smoothstep(0., 3.5, s))*(amb()*.8 + cLamp*.45*L.z + lit*mix(1., 3., uDark))*L.w;
  float edge = m == 11 ? smoothstep(-3.4, -.4, s) : m == 12 ? .15 : m == 13 ? .9 : .24;
  return col + waves(P.xy, g, edge, m == 11);
}
`;
  const LFS = both => HEAD + both + `
void main(){ vec2 p = (gl_FragCoord.xy/${LM}. - .5)*2.*EXT; o = sqrt(clamp(light(p), 0., 4.)/4.) + (hash(gl_FragCoord.xy) - .5)/255.; }`;
  const ROOM = (both, view, grid) => HEAD + `
uniform vec2 uRes, uC, uJit;                     // canvas px, board centre px, sub-pixel shift
uniform mat3 uCam;                               // how the camera is turned
uniform float uF, uH, uTop, uHush;               // focal length px, camera distance, the highest point on the table, how far the lamp is down
uniform vec3 uPal[2], cTile, cGroove, cWall, cFloor, uLamp, cSky, uWaveC[4];
#define cLamp (uLamp*(1. - .5*uHush))
uniform vec4 uWave[4];                           // rings of light: x y radius strength
uniform sampler2D uLight;
uniform highp usampler2D uTiles;
uint near(){ return texelFetch(uTiles, ivec2(gl_FragCoord.xy) >> ${TILE}, 0).r; }
int low(inout uint m){ uint b = m & (0u - m); m ^= b; return b == 0x80000000u ? 31 : int(floatBitsToUint(float(b)) >> 23) - 127; }      // the lowest bit, taken out
struct Hit { float t; int m; vec3 n; vec4 a, b; };
vec4 lm(vec2 p){ vec4 v = texture(uLight, p/(2.*EXT) + .5); return v*v*4.; }
vec3 shine(vec2 p){ vec4 v = texture(uLight, p/(2.*EXT) + .5); v *= v*4.; return uPal[0]*v.x + uPal[1]*v.y; }
vec3 amb(){ return mix(vec3(.82, .86, .95), vec3(.17, .185, .22), uDark)*(1. - mix(.16, .34, uDark)*uHush); }
// a mark on the stone: light at night, paint by day
vec3 mark(vec3 col, vec3 c, float k){ return mix(mix(col, c*.85, clamp(k*1.15, 0., 1.)), col + c*k, uDark); }
vec3 waves(vec2 p, vec2 g, float edge, bool tile){
  vec3 s = vec3(0.);
  for (int k = 0; k < 4; k++) if (uWave[k].w > .001) {       // only edges and grooves catch it
    vec2 to = uWave[k].xy - p; float d = length(to), r = (d - uWave[k].z)/(15. + uWave[k].z*.06), face = tile ? max(dot(g, to/max(d, .01)), 0.)*.8 + .35 : 1.;
    s += mix(uWaveC[k], vec3(.92, .96, 1.), .35)*exp(-r*r*(d < uWave[k].z ? .35 : 1.))*uWave[k].w*(edge*face*.95 + .035);
  }
  return s;
}
vec4 film(vec3 col){ return vec4(pow(1. - exp(-col*1.25), vec3(1./2.2)) + (hash(gl_FragCoord.xy + uJit*17.) - .5)/200., 1.); }
` + both + (grid ? GRIDVIEW : '') + view;
  const FS = (...g) => ROOM(...g) + `
void main(){
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) + uJit;
  vec3 ro = uCam*vec3(0, 0, uH), rd = normalize(uCam*vec3((px - uC)/uF, -1.));
  Hit h; h.t = 1e6; h.m = 0; h.n = vec3(0, 0, 1); h.a = h.b = vec4(0.); vec3 col = cSky;
  // the floor, the side of the table, its top
  if (rd.z < -.001) {
    float t0 = -ro.z/rd.z; vec3 A = ro + rd*t0;
    float tf = -(ro.z + SLAB)/rd.z; vec3 F = ro + rd*tf;
    if (slabSd(A.xy) < 0.) table(ro, rd, t0, h);
    else {
      vec3 Q = A; float len = length(F - A), run = 0.; bool side = false; vec3 dir = (F - A)/max(len, 1e-3);
      for (int i = 0; i < 12; i++) { float s = slabSd(Q.xy); if (s < .15) { side = true; break; } run += s/max(length(dir.xy), .05); if (run > len) break; Q = A + dir*run; }
      if (side) { h.t = t0 + run; h.m = 1; vec2 e = vec2(.5, 0); h.n = normalize(vec3(slabSd(Q.xy + e.xy) - slabSd(Q.xy - e.xy), slabSd(Q.xy + e.yx) - slabSd(Q.xy - e.yx), 0.)); }
      else { h.t = tf; h.m = 2; }
    }
  }
  pieces(ro, rd, h);
  vec3 P = ro + rd*h.t;
  if (h.m == 1) col = cGroove*(.75 + .25*smoothstep(-SLAB, 0., P.z))*(amb()*.7 + cLamp*max(dot(h.n, uKey), 0.)*.7);
  else if (h.m == 2) {
    float s = slabSd(P.xy), far = smoothstep(300., 1500., length(P.xy - ro.xy*.35)), in2 = smoothstep(EXT - 6., EXT - 130., max(abs(P.x), abs(P.y)));
    float drop = 1. - mix(.42, .7, uDark)*exp(-max(slabSd(P.xy + uKey.xy/uKey.z*SLAB) + 6., 0.)/30.); vec4 L = mix(vec4(0, 0, 1, 1), lm(P.xy), in2);
    col = cFloor*((amb()*1.05 + cLamp*.5*L.z)*drop*L.w + (uPal[0]*L.x + uPal[1]*L.y)*mix(.9, 4.2, uDark));
    col = mix(col, cSky, far);
  } else if (h.m > 2) col = shade(ro, rd, h);
  o = film(col + air(ro, rd, h.t));
}`;
  // solid pieces: the same camera as above, for corners. They are drawn twice, first only how near they are (uDeep), then each pixel once
  const MESHV = mesh => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
layout(location = 0) in vec4 a; layout(location = 1) in vec4 b;
uniform sampler2D uData; uniform int uI; uniform mat3 uCam; uniform vec2 uRes, uC, uJit; uniform float uF, uH;
out vec3 vP, vN, vQ; out float vS; flat out mat3 vM;
vec4 D(int i, int row){ return texelFetch(uData, ivec2(i, row), 0); }
` + mesh.vert + `
void main(){
  pose(uI, a.xyz, b.xyz, vP, vN, vM); vQ = a.xyz; vS = a.w;
  vec3 v = vP*uCam; float w = uH - v.z, n = uH - 700., f = uH + 700.; vec2 px = uC + uF*v.xy/w - uJit;
  gl_Position = vec4((px/uRes*2. - 1.)*vec2(1., -1.)*w, ((f + n)*w - 2.*f*n)/(f - n), w);
}`;
  const MESHF = (both, view, grid, mesh) => ROOM(both, view, grid) + `
uniform int uI; uniform bool uDeep; in vec3 vP, vN, vQ; in float vS; flat in mat3 vM;
` + mesh.frag + `
void main(){
  if (vP.z < 0.) discard; if (uDeep) { o = vec4(0.); return; }
  vec3 ro = uCam*vec3(0, 0, uH); o = film(body(uI, vQ, vS, vM, vP, normalize(vN), ro, normalize(vP - ro)));
}`;

  let cv = null, gl = null, main = null, lamp = null, solid = null, men = null, tex = null, lmTex = null, lmBuf = null;
  let board = null, tint = null, art = null, on = false, wanted = true, name = 'lobby', onLost = null;
  let cam = null, camFrom = null, camTo = null, camT = -1e9, camDur = 1;
  let colors = null, live = null, shown = null, demo = [], demoAt = 0, demoFrom = 0, demoNext = 0, pace = 1150, lobbySince = 0;
  let pointer = { x: 0, y: 0, sx: 0, sy: 0 }, waves = [], data = null, top = 12;
  let T = 1000, rate = 1, slowTill = 0, hush = 0, hushTo = 0;      // the table's clock; the lamp
  let pace1 = 1;
  let raf = 0, soft = null, sample = 0, look = '', shade = 0, keyWas = '', was = null, ringWas = [], tiles = null, tilesTex = null, waiting = 0, last = 0, scale = 1, slow = 0, seenFrames = 0, skip = false, drawing = false, sharp = false, quick = 0, backs = 0, stuck = 0;      // sharp: nothing moves, so even a slow device draws every pixel

  const now = () => performance.now();
  const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2;
  const probe = document.createElement('i');
  function rgb(css) { probe.style.color = css; const m = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number); return m.slice(0, 3).map(v => Math.pow(v/255, 2.2)); }
  const hex = h => [1, 3, 5].map(i => Math.pow(parseInt(h.slice(i, i + 2), 16)/255, 2.2));
  const THEME = {   // the stone, the room and the lamp of the Quoridor page
    dark: { cTile: '#4d535e', cGroove: '#15181d', cWall: '#e4e8ef', cFloor: '#1c1f25', cSky: '#0d0f12', cLamp: [.42, .42, .43] },
    light: { cTile: '#eef0f3', cGroove: '#a9b0bd', cWall: '#39404f', cFloor: '#dfe3ea', cSky: '#eceef2', cLamp: [.70, .70, .69] },
  };

  // handed to the driver, which works on it beside the page; asking how it went would wait for it
  function program(fs, vs = VS) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram(), all = [sh(gl.VERTEX_SHADER, vs), sh(gl.FRAGMENT_SHADER, fs)]; for (const s of all) gl.attachShader(p, s); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    return { p, check() { if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(all.map(s => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(p) || 'link'); }, u: new Proxy({}, { get: (t, k) => k in t ? t[k] : (t[k] = gl.getUniformLocation(p, k)) }) };   // looked up once by name
  }
  function compile() {
    const { both, view, grid } = art.glsl, all = grid ? both.replace('/*GRID*/', GRID) : both;
    lamp = program(LFS(all)); main = program(FS(all, view, grid)); solid = art.mesh ? program(MESHF(all, view, grid, art.mesh), MESHV(art.mesh)) : null;
  }
  function build() {
    lamp.check(); main.check(); solid?.check();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const texture = (w, h, inner, type, filter) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, gl.RGBA, type, null); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    tex = texture(art.n, art.rows, gl.RGBA32F, gl.FLOAT, gl.NEAREST); data = new Float32Array(art.n*art.rows*4); was = new Float32Array(data.length); tilesTex = gl.createTexture(); tiles = null; look = keyWas = ''; soft = null; ringWas = [];
    if (art.atlas) {
      gl.activeTexture(gl.TEXTURE2); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, art.atlas()); gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.activeTexture(gl.TEXTURE0);
    }
    if (solid) {
      const { at, index, parts } = art.mesh.build(), vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, at, gl.STATIC_DRAW);
      for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 32, k*16); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); gl.bindVertexArray(null); men = { vao, parts, type: index.BYTES_PER_ELEMENT === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, size: index.BYTES_PER_ELEMENT };
    }
    lmTex = texture(LM, LM, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
    lmBuf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, lmBuf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lmTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
  }

  function mount(o) {
    board = o.board; tint = o.tint; onLost = o.lost || null; art = o.art; pace = o.art.pace || pace;
    probe.style.cssText = 'position:absolute;visibility:hidden'; document.body.appendChild(probe);
    try { wanted = localStorage.getItem('qqq-q-scene') !== '0'; } catch { }
    if (wanted) start();
    addEventListener('resize', () => { if (on) { place(true); wake(); } });
    addEventListener('scroll', () => { if (on && name !== 'lobby') { place(true); wake(); } }, { passive: true });
    new ResizeObserver(() => { if (on) { place(name === 'play' && now() - camT > camDur); wake(); } }).observe(board);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => repaint());
    document.addEventListener('visibilitychange', () => { if (!document.hidden && on) { look = ''; wake(); } });
    addEventListener('pointermove', e => { pointer.x = e.clientX/innerWidth*2 - 1; pointer.y = e.clientY/innerHeight*2 - 1; }, { passive: true });
    return on;
  }
  function start() {
    try {
      cv = document.createElement('canvas'); cv.id = 'scene'; cv.setAttribute('aria-hidden', 'true');
      gl = cv.getContext('webgl2', { alpha: false, antialias: !!art.mesh && devicePixelRatio < 1.6, depth: !!art.mesh, preserveDrawingBuffer: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !/[?&]scene=1/.test(location.search) });
      if (!gl) throw Error('no webgl2');
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); onLost?.(); });
      compile();
    } catch (e) { return fail(e); }
    // the first time on a device the shaders take the driver seconds: the page goes on with the flat board and changes over when they are ready
    const ext = gl.getExtension('KHR_parallel_shader_compile'), ready = () => !ext || gl.isContextLost() || passed() && [lamp, main, solid].every(q => !q || gl.getProgramParameter(q.p, ext.COMPLETION_STATUS_KHR));
    // asking how a shader is getting on waits for everything handed over before it; the state of a fence does not, so that comes first
    let fence = ext && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    const passed = () => { if (!fence || gl.isContextLost()) return true; if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return false; gl.deleteSync(fence); fence = null; return true; };
    if (!ext) return open();
    const my = ++waits; waiting = my; document.body.classList.add('scene-wait'); if (art.mesh) setTimeout(art.mesh.build, 20);      // the shapes, while the driver is busy
    const look4 = () => { if (waiting !== my) return; if (!ready()) return setTimeout(look4, fence ? 16 : 60); waiting = 0; document.body.classList.remove('scene-wait'); if (open()) { shown = null; if (live) sync(live); } onLost?.(); }; setTimeout(look4, 16);
    return true;
  }
  let waits = 0;
  function fail(e) { cv = gl = null; on = false; window.StageSceneError = String(e && e.message || e); return false; }
  function open() {
    try { build(); } catch (e) { return fail(e); }
    document.body.prepend(cv); on = true; document.body.classList.add('scene');
    repaint(); cam = null; place(true); lobbySince = now(); wake();
    return true;
  }
  function stop() { on = false; waiting = 0; document.body.classList.remove('scene-wait'); cancelAnimationFrame(raf); raf = 0; cv?.remove(); cv = gl = null; document.body.classList.remove('scene', 'scene-fly'); }
  function enable(v) {
    wanted = v; try { localStorage.setItem('qqq-q-scene', v ? '1' : '0'); } catch { }
    if (v && !on && !waiting) { if (start() && on && live) { shown = null; sync(live); } } else if (!v && (on || waiting)) stop();
    return on;
  }
  const picture = () => solid ? [main, solid] : [main];      // the programs that draw what is seen
  // the theme or the players' colours changed
  function repaint() {
    if (!on) return;
    const t = tint(), night = rgb(t.bg).reduce((x, y) => x + y) < 1, th = { ...THEME[night ? 'dark' : 'light'], ...art.theme?.[night ? 'dark' : 'light'] };
    colors = [rgb(t.p1), rgb(t.p2)];
    for (const { p, u: U } of picture()) { gl.useProgram(p); for (const k of ['cTile', 'cGroove', 'cWall', 'cFloor', 'cSky']) gl.uniform3fv(U[k], hex(th[k])); if (art.atlas) gl.uniform1i(U.uAtlas, 2); gl.uniform3fv(U.uLamp, th.cLamp); gl.uniform3fv(U['uPal[0]'], colors.flat()); }
    for (const q of [...picture(), lamp]) { gl.useProgram(q.p); gl.uniform1f(q.u.uDark, night ? 1 : 0); gl.uniform1i(q.u.uData, 0); gl.uniform1i(q.u.uLight, 1); gl.uniform1i(q.u.uTiles, 3); }
    shade++; wake();
  }

  // ---------- where the camera stands ----------
  const flip = () => !!(live && live.flip);
  function shot(which) {
    const W = innerWidth, H = innerHeight, r = board.getBoundingClientRect(), wide = W >= 900, S = board.offsetWidth/524;   // offsetWidth: the size without a running css animation
    if (which === 'play' && art.play) { const q = art.play, z = wide ? q.zoom : q.small || q.zoom; return { S: S*(z || 1), H: q.H || 1400, tilt: q.tilt, turn: 0, roll: (flip() ? Math.PI : 0) + (q.roll || 0), x: r.left + r.width/2, y: r.top + r.height*(q.y ?? .5) }; }
    if (which === 'play') return { S, H: 1400, tilt: 0, turn: 0, roll: flip() ? Math.PI : 0, x: r.left + r.width/2, y: r.top + r.height/2 };
    if (which === 'end') return { S: S*(wide ? art.end?.zoom || .88 : art.end?.small || .83), H: 1050, tilt: art.end?.tilt ?? .74, turn: art.end?.turn || 0, roll: (flip() ? Math.PI : 0) + (art.end?.roll ?? .16), x: r.left + r.width*(wide ? .47 : .48), y: r.top + r.height*.47 };
    // the lobby: the free space beside (desktop) or above (phone) the settings
    const side = document.getElementById('lobbyFree')?.getBoundingClientRect(), fx = side && side.width ? side : { left: 0, top: 0, width: wide ? W - 440 : W, height: wide ? H : H*.42 };
    const L = wide ? Math.min(fx.width/600, H/640) : Math.min(fx.width/(art.lobby?.turn ? 595 : 540), fx.height/(art.lobby?.turn ? 520 : 330));      // an upright board is as tall as it is wide, and stands to the right
    return { S: L*(art.lobby?.zoom || 1), H: 1150, tilt: art.lobby?.tilt ?? .93, turn: art.lobby?.turn || 0, roll: art.lobby?.roll ?? -.5, x: fx.left + fx.width*(.5 + (art.lobby?.right || 0)), y: fx.top + fx.height*(wide ? .53 : .56) };
  }
  function place(jump) {
    const to = shot(name);
    if (jump || !cam) { cam = { ...to }; camTo = to; camT = -1e9; return; }
    camFrom = { ...cam };
    while (to.roll - camFrom.roll > Math.PI) camFrom.roll += 2*Math.PI;
    while (camFrom.roll - to.roll > Math.PI) camFrom.roll -= 2*Math.PI;
    camTo = to; camT = now();
  }
  function view(v) {
    if (v === name) return;
    const from = name; name = v;
    if (!on) return;
    camDur = still.matches ? 1 : v === 'play' && from === 'lobby' ? 1500 : v === 'lobby' ? 1100 : 1000;
    document.body.classList.toggle('scene-fly', true);
    if (v === 'lobby') { lobbySince = now(); demoNext = now() + 900; } else if (live) show(live, from === 'lobby');
    place(false); wake();
  }
  function show(g, calm) { shown = g; art.apply(g, calm || still.matches, T); wake(); }
  function sync(g) {
    const turn = live && !!live.flip !== !!g.flip; live = g;
    if (on && name !== 'lobby') { show(g); if (turn) { camDur = still.matches ? 1 : 450; place(false); } }
  }
  const ring = w => { if (still.matches) return; waves.push({ t0: T, dur: 1100, size: 240, amp: .8, c: 0, ...w }); if (waves.length > 4) waves.shift(); };

  // ---------- drawing ----------
  // one loop only: a wake-up during a frame (inside step) is picked up by that frame's own end
  function wake() { if (!raf && !drawing && on && !document.hidden) { last = now(); raf = requestAnimationFrame(frame); } }
  function step(t, dt) {
    let busy = false;
    const want = t < slowTill ? rate : 1; pace1 += (want - pace1)*(1 - Math.exp(-dt/(want < pace1 ? 40 : 260))); if (Math.abs(1 - pace1) < .004) pace1 = 1; else busy = true; T += dt*pace1;
    if (Math.abs(hushTo - hush) > .004) { hush += (hushTo - hush)*(1 - Math.exp(-dt/(hushTo > hush ? 900 : 160))); busy = true; } else hush = hushTo;
    const k = Math.min(1, (t - camT)/camDur);
    if (k < 1 && camFrom) { const e = ease(Math.max(0, k)); for (const f in camTo) cam[f] = camFrom[f] + (camTo[f] - camFrom[f])*e; busy = true; }
    else if (camTo) { Object.assign(cam, camTo); if (name !== 'lobby') document.body.classList.toggle('scene-fly', name === 'end'); }
    if (k > .72 && name === 'play') document.body.classList.remove('scene-fly');
    const e2 = 1 - Math.exp(-dt/420), lean = name === 'lobby' && !still.matches ? 1 : 0; pointer.sx += (pointer.x*lean - pointer.sx)*e2; pointer.sy += (pointer.y*lean - pointer.sy)*e2;
    waves = waves.filter(w => T < w.t0 + w.dur); if (waves.length) busy = true;
    if (name === 'lobby' && demo.length) {
      const idle = still.matches || t - lobbySince > 240000;   // after four minutes the lobby rests
      if (!shown || !demo.includes(shown) || (!idle && t > demoNext)) {
        if (demo.includes(shown)) demoAt = demoAt + 1 < demo.length ? demoAt + 1 : demoFrom;
        show(demo[demoAt], demoAt === demoFrom); demoNext = t + (demoAt === demo.length - 1 ? 4200 : demoAt === demoFrom ? 2400 : pace); busy = true;
      }
      if (!idle) busy = true;
    }
    if (art.step(T, dt*pace1, StageScene)) busy = true;
    return busy;
  }
  function fit() {
    // at most about 1.3 M pixels while the lobby keeps moving, 3 M over a game (still most of the time)
    const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2), cap = name === 'lobby' ? 1.3e6 : 3e6;
    const s = Math.min(d, Math.sqrt(cap/(W*H)))*(sharp ? Math.max(scale, scale > .6 ? 1 : .8) : scale), w = Math.round(W*s), h = Math.round(H*s);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return w/W;
  }
  const JIT = [[0, 0], [.27, -.38], [-.36, .18], [.12, .41], [-.17, -.29], [.43, .09], [-.44, -.07], [.05, -.13]];
  function frame(t) {
    raf = 0; if (!on || document.hidden) return;
    // 30 pictures a second are enough for the slow lobby
    const lazy = name === 'lobby' && t - camT > camDur; skip = lazy && !skip;
    if (skip) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(100, t - last); last = t; drawing = true;
    const busy = step(t, dt); drawing = false;
    if (!busy && scale < 1) sharp = true;
    if (busy) {
      sharp = false;
      // a device that cannot keep up gets fewer pixels, and in the end the plain board; not at once, for it may only be busy for a while
      if (++seenFrames > 6 && dt > (lazy ? 62 : 42)) { quick = 0; if (++slow > 7) { slow = 0; if (scale > .5) scale *= .78; else if (dt > 90 && ++stuck > 3) { stop(); onLost?.(); return; } } } else {
        if (slow) slow -= .25; else stuck = 0;
        if (scale < 1 && backs < 2 && dt < 22 && ++quick > 100) { quick = 0; backs++; scale = Math.min(1, scale/.78); }      // it was only busy with something else
      }
    }
    draw(fit(), busy);
    if (busy || soft) raf = requestAnimationFrame(frame);
  }
  const wv = new Float32Array(16), wc = new Float32Array(12);
  // where a point of the room shows on the canvas (y down), for the camera of this frame
  const eye = { m: null, x: 0, y: 0, f: 1, h: 1 };
  function span(x, y, r, z0, z1, r2 = r) {      // the pixels a box can cover
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const m = eye.m;
    for (let i = 0; i < 8; i++) {
      const X = x + (i & 1 ? r : -r), Y = y + (i & 2 ? r2 : -r2), Z = i & 4 ? z1 : z0, k = eye.f/Math.max(1, eye.h - (m[6]*X + m[7]*Y + m[8]*Z)), u = eye.x + (m[0]*X + m[1]*Y + m[2]*Z)*k, v = eye.y + (m[3]*X + m[4]*Y + m[5]*Z)*k;
      a = Math.min(a, u); c = Math.max(c, u); b = Math.min(b, v); d = Math.max(d, v);
    }
    return [Math.max(0, Math.floor(a) - 2), Math.max(0, Math.floor(b) - 2), Math.min(cv.width, Math.ceil(c) + 2), Math.min(cv.height, Math.ceil(d) + 2)];
  }
  const join = (p, q) => !p ? q : !q ? p : [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
  // which pieces each square of the screen can show
  function sort() {
    const w = (cv.width >> TILE) + 1, h = (cv.height >> TILE) + 1, fresh = !tiles || tiles.w !== w || tiles.h !== h; if (fresh) tiles = Object.assign(new Uint32Array(w*h), { w, h }); else tiles.fill(0);
    art.boxes?.(data, (i, x, y, r, z0, z1) => {
      const [a, b, c, d] = span(x, y, r, z0, z1); if (c <= a || d <= b) return;
      for (let v = (cv.height - d) >> TILE, e = (cv.height - b) >> TILE; v <= e; v++) for (let u = a >> TILE, f = c >> TILE; u <= f; u++) tiles[v*w + u] |= 1 << i;
    });
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tilesTex);
    if (fresh) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, w, h, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, tiles); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); }
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED_INTEGER, gl.UNSIGNED_INT, tiles);
    gl.activeTexture(gl.TEXTURE0);
  }
  // what is not as it was in the last picture: null, or a rectangle of the canvas
  function changed(full, moved) {
    const all = [0, 0, cv.width, cv.height], rings = waves.filter(w => T >= w.t0).map(w => { const z = w.size*(1 - Math.pow(1 - Math.max(0, (T - w.t0)/w.dur), 2.2)); return [w.x, w.y, z + 3.6*(15 + z*.06)]; }), old = ringWas; ringWas = rings;
    if (full) return all; if (!moved && !rings.length && !old.length) return null; if (!art.reach || !art.play && (cam.tilt > .001 || cam.turn)) return all;
    let r = null; const add = (x, y, q, top = 0) => { r = join(r, span(x, y, q, -SLAB, top)); };
    if (moved) art.reach(was, data, add);
    for (const [x, y, q] of [...rings, ...old]) { const a = Math.max(-HALF, x - q), b = Math.min(HALF, x + q), c = Math.max(-HALF, y - q), d = Math.min(HALF, y + q); if (a < b && c < d) r = join(r, span((a + b)/2, (c + d)/2, (b - a)/2, -SLAB, 0, (d - c)/2)); }
    return r && r[2] > r[0] && r[3] > r[1] ? r : null;
  }
  // how the camera is turned: roll, turn, then tilt; its columns are its three axes on the board
  const mul = (a, b) => { const m = []; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c*3 + r] = a[r]*b[c*3] + a[3 + r]*b[c*3 + 1] + a[6 + r]*b[c*3 + 2]; return m; };
  const turned = (lr, ly, lt) => { const co = Math.cos, si = Math.sin; return mul(mul([co(lr), si(lr), 0, -si(lr), co(lr), 0, 0, 0, 1], [co(ly), 0, -si(ly), 0, 1, 0, si(ly), 0, co(ly)]), [1, 0, 0, 0, co(lt), -si(lt), 0, si(lt), co(lt)]); };
  // a point of the screen -> the line of sight through it, on the board: [from, direction]
  function ray(u, v) { const c = cam || shot('play'), m = turned(c.roll, c.turn, c.tilt), a = (u - c.x)/(c.S*c.H), b = (v - c.y)/(c.S*c.H); return [[m[6]*c.H, m[7]*c.H, m[8]*c.H], [0, 1, 2].map(i => m[i]*a + m[3 + i]*b - m[6 + i])]; }
  // a point of the board -> where it shows during play, in the units of the SVG from its middle
  function spot(x, y, z = 0) { const c = shot('play'), m = turned(c.roll, c.turn, c.tilt), k = c.S*c.H/(c.H - (m[6]*x + m[7]*y + m[8]*z)), r = board.getBoundingClientRect(), q = 524/r.width; return [(c.x + (m[0]*x + m[1]*y + m[2]*z)*k - r.left - r.width/2)*q, (c.y + (m[3]*x + m[4]*y + m[5]*z)*k - r.top - r.height/2)*q]; }
  function draw(s, busy) {
    const sway = name === 'lobby' && !still.matches ? Math.sin((last - lobbySince)/9000)*.22 : 0;
    const up = art.lobby?.turn ? cam.turn/art.lobby.turn : 0, swing = sway*Math.min(1, Math.max(0, (last - camT - camDur*.4)/3000 || 1)), roll = cam.roll + (up ? 0 : swing);
    const face = Math.max(0, 1 - Math.abs(cam.tilt - .93)*3), lr = roll + pointer.sx*.13*face, lt = cam.tilt - pointer.sy*.07*(up || face), ly = up ? cam.turn + swing*.15 + pointer.sx*.08*up : 0;   // full in the lobby, gone by the time the camera is overhead
    // the lamp hangs at the upper left of the screen, whichever way the board is turned
    const kx = -.42, ky = -.52, kc = Math.cos(lr), ks = Math.sin(lr), kl = Math.hypot(kx, ky, 1), key = [(kx*kc - ky*ks)/kl, (kx*ks + ky*kc)/kl, 1/kl];
    const mat = turned(lr, ly, lt);
    Object.assign(eye, { m: mat, x: cam.x*s, y: cam.y*s, f: cam.S*cam.H*s, h: cam.H });
    top = art.fill(data, T, key); let moved = false; for (let i = 0; i < data.length && !moved; i++) moved = data[i] !== was[i];
    const seen = [mat, eye.x, eye.y, eye.f, eye.h, hush, shade, cv.width, cv.height].join(), full = seen !== look, rect = changed(full, moved); look = seen;
    if (!rect && (busy || !soft)) { if (moved) was.set(data); return; }
    const box = rect ? sample > 1 ? join(soft, rect) : rect : soft; if (rect) { soft = join(soft, rect); sample = 0; } const [jx, jy] = JIT[sample];
    if (rect) {                                          // what stands on the table, and the light it gives
      const k = key.join() + shade; if (moved || k !== keyWas) {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, art.n, art.rows, gl.RGBA, gl.FLOAT, data);
        gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, lmBuf); gl.viewport(0, 0, LM, LM); gl.useProgram(lamp.p); gl.uniform3fv(lamp.u.uKey, key); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lmTex); keyWas = k;
      }
      was.set(data); if (art.boxes) sort();
    }
    gl.viewport(0, 0, cv.width, cv.height);
    wv.fill(0); waves.forEach((w, i) => { const q = Math.max(0, (T - w.t0)/w.dur); wv.set([w.x, w.y, w.size*(1 - Math.pow(1 - q, 2.2)), T < w.t0 ? 0 : w.amp*Math.pow(1 - q, 1.6)*Math.min(1, q*9)], i*4); wc.set(colors[w.c] || [1, 1, 1], i*3); });
    for (const { p, u: U } of picture()) {
      gl.useProgram(p); gl.uniformMatrix3fv(U.uCam, false, mat); gl.uniform1f(U.uHush, hush); gl.uniform3fv(U.uKey, key); gl.uniform2f(U.uRes, cv.width, cv.height); gl.uniform2f(U.uJit, jx, jy); gl.uniform1f(U.uTop, top);
      gl.uniform2f(U.uC, cam.x*s, cam.y*s); gl.uniform1f(U.uF, cam.S*cam.H*s); gl.uniform1f(U.uH, cam.H); gl.uniform4fv(U['uWave[0]'], wv); gl.uniform3fv(U['uWaveC[0]'], wc);
    }
    // a still picture is the mean of several, each shifted by part of a pixel
    if (sample) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1/(sample + 1)); } else gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(box[0], cv.height - box[3], box[2] - box[0], box[3] - box[1]); if (solid) stand(); gl.useProgram(main.p); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    if (++sample >= SAMPLES) { soft = null; sample = 0; }
  }
  // the solid pieces; in a picture that is mixed into the mean of the last ones each pixel of them once. The table then fills only what is left
  function stand() {
    const { u: U, p } = solid, all = () => art.mesh.list(data, (k, i) => { const [first, count] = men.parts[k]; gl.uniform1i(U.uI, i); gl.drawElements(gl.TRIANGLES, count, men.type, first*men.size); });
    gl.useProgram(p); gl.bindVertexArray(men.vao); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.LESS);
    if (sample) { gl.colorMask(false, false, false, false); gl.uniform1i(U.uDeep, 1); all(); gl.colorMask(true, true, true, true); gl.depthFunc(gl.EQUAL); gl.depthMask(false); }
    gl.uniform1i(U.uDeep, 0); all();
    gl.bindVertexArray(null); gl.disable(gl.CULL_FACE); gl.depthFunc(gl.LEQUAL);
  }
  // a point of the board at height z, where the camera above sees it (for marks the SVG lays over a raised piece)
  const lift = (v, z) => (v - HALF)*(1400/(1400 - z)) + HALF;

  const StageScene = {
    hush(v) { hushTo = still.matches ? 0 : v; if (on && hushTo !== hush) wake(); }, slow(r, ms) { if (still.matches) return; rate = r; slowTill = now() + ms; }, get clock() { return T; },
    mount, view, sync, repaint, enable, ring, wake, lift, ray, spot,
    use(a) { if (a === art) return; const was = on || !!waiting; if (was) stop(); art = a; pace = a.pace || pace; if (was && start() && on && live) { shown = null; sync(live); } },
    demo(list, from) { demo = list; demoFrom = from || 0; demoAt = demoFrom; if (on && name === 'lobby') wake(); },
    refit() { if (!on) return; const to = shot(name); if (!camTo || Math.abs(to.x - camTo.x) + Math.abs(to.y - camTo.y) + Math.abs(to.S - camTo.S)*300 < .6) return; if (now() - camT <= camDur) camTo = to; else if (name === 'lobby') { camDur = still.matches ? 1 : 420; place(false); } else place(true); wake(); },
    get on() { return on; }, get leans() { return on && !!art.play; }, get active() { return on || !!waiting; }, get side() { return cam ? Math.min(1, Math.max(0, cam.tilt/.5)) : 0; }, get at() { return name; }, get wanted() { return wanted; }, get still() { return still.matches; }, get soft() { return soft; }, again() { look = ''; wake(); },
  };
  window.StageScene = StageScene;
})();
