// SigmaQuoridor in a worker: onnxruntime-web (wasm, one thread) runs their net, sigma.js their rules and search.
// {id, moves, sims, ms} -> {id, move}; no moves: warm-up (load the runtime and the net).
importScripts('ort.wasm.min.js', 'sigma.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./', self.location.href).href;
let agent = null;
const ready = ort.InferenceSession.create('sigma.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }).then(sess => {
  const net = async p => { const o = await sess.run({ input: new ort.Tensor('float32', p, [1, 8, 9, 9]) }); return { logits: o.policy_logits.data, value: o.value.data[0] }; };
  agent = new Sigma.Agent(net, 400);   // kept between moves: the search tree carries over (their subtree reuse)
});
let chain = Promise.resolve();
onmessage = e => { chain = chain.then(() => run(e.data)); };
async function run({ id, moves, sims, ms }) {
  try {
    await ready;
    if (!moves) return postMessage({ id, ok: true });
    agent.sims = Math.max(1, sims | 0 || 400);
    postMessage({ id, move: await agent.bestMove(Sigma.position(moves), Date.now() + Math.max(200, ms | 0 || 60000)) });
  } catch (err) { postMessage({ id, error: String((err && err.message) || err) }); }
}
