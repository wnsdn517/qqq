// Titanium (github.com/titaniummachine1/titanium-engine, GPL-3.0-or-later; see LICENSE and SOURCE.txt here)
// compiled to WebAssembly, in its own worker so a search never blocks the page.
//   {id}                -> {id, ok}     loads the engine
//   {id, moves, ms}     -> {id, move}   moves: e2, e8, e5h ... from the start; ms: thinking time
importScripts('titanium.js');
let eng = null;
const ready = wasm_bindgen({ module_or_path: 'titanium_bg.wasm' }).then(() => { eng = new wasm_bindgen.WasmEngine(0); });
onmessage = async e => {
  const { id, moves, ms } = e.data;
  try {
    await ready;
    if (!moves) return postMessage({ id, ok: true });
    eng.position(moves.join(' '));
    postMessage({ id, move: eng.go(Math.max(50, ms | 0), 0, 0) });
  } catch (err) { postMessage({ id, error: String((err && err.message) || err) }); }
};
