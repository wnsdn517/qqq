// A worker of the home page: has the graphics driver make the drawing code of the 3D games ready, one after another, while somebody is still
// choosing. The driver takes seconds for it the first time and keeps the result, so the game finds it done. It is found by its text, so nothing
// is listed here: the scene files of the game's own page are run and asked for it (sources() of stage-scene.js and quoridor-scene.js).
//   in   {games: [ids, first ones first], soft: also without a graphics card}   {next: id}: this one now, the others rest
//   out  {done: id, ok} after each
'use strict';
self.window = self; self.document = { documentElement: { dataset: {} }, body: null, getElementById: () => null, addEventListener() { } };
self.matchMedia = () => ({ matches: false, addEventListener() { } }); self.localStorage = { getItem: () => null, setItem() { } };
const SCENE = /src="\.\.\/([\w-]*(?:scene|world|rooms|glyphs|light)[\w-]*\.js)"/g, files = new Map(), text = u => { if (!files.has(u)) files.set(u, fetch(u).then(r => r.ok ? r.text() : Promise.reject(Error(u)))); return files.get(u); };
const wait = ms => new Promise(r => setTimeout(r, ms)); let gl = null, ext = null, list = [], next = null, busy = false;
// the {…} that begins at `from`
const block = (s, from) => { let n = 0; for (let i = from; i < s.length; i++) { if (s[i] === '{') n++; else if (s[i] === '}' && !--n) return s.slice(from, i + 1); } return '{}'; };
async function sources(id) {
  const url = new URL(`./${id}/`, location.href).href, page = await text(url), names = [...page.matchAll(SCENE)].map(m => m[1]), code = await Promise.all(names.map(n => text(new URL('./' + n, location.href).href)));
  for (const k of Object.keys(self)) if (/(Scene|World)$/.test(k)) delete self[k];
  code.forEach(c => new Function('location', c)({ pathname: `/${id}/`, search: '' }));
  if (self.QScene) return self.QScene.sources();
  const own = Object.keys(self).filter(k => /Scene$/.test(k) && k !== 'StageScene' && k !== 'MenScene').map(k => self[k].art || self[k]).find(a => a.glsl); if (own) return self.StageScene.sources(own);
  // a game of plain men says in its page how they look; what it names of its own page plays no part in the drawing code
  const at = page.lastIndexOf('MenScene.make({'), say = block(page, at + 14), more = say.match(/\.\.\.(\w+)/), look = more ? `const ${more[1]} = ${block(page, page.indexOf(more[1] + ' = {') + more[1].length + 3)};` : '';
  return self.StageScene.sources(new Function('page', `with (page) { ${look} return MenScene.make(${say}).art; }`)(new Proxy({}, { has: (t, k) => typeof k === 'string' && !(k in self), get: () => undefined })));
}
async function make([vs, fs, plain]) {
  const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([k, s]) => { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); return h; });
  if (!plain) gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); gl.flush();
  while (!gl.isContextLost() && !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await wait(30);
  const ok = gl.getProgramParameter(p, gl.LINK_STATUS); parts.forEach(h => gl.deleteShader(h)); gl.deleteProgram(p); return ok;
}
async function run() {
  if (busy) return; busy = true;
  while (next || list.length) {
    const id = next || list.shift(), asked = !!next; next = null; let ok = true;
    try { for (const s of await sources(id)) { if (next && next !== id) break; if (s && !await make(s)) ok = false; } } catch (e) { ok = false; console.warn('warm', id, e.message); }
    postMessage({ done: id, ok }); if (gl.isContextLost()) return close(); if (!asked) await wait(150);
  }
  busy = false;
}
onmessage = ({ data }) => {
  if (!gl) { gl = new OffscreenCanvas(1, 1).getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !data.soft }); ext = gl?.getExtension('KHR_parallel_shader_compile'); if (!ext) return close(); }
  if (data.next) { next = data.next; list = []; } else list = data.games; run();
};
