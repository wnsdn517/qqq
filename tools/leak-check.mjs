// Stops network weights, training data and private files from reaching the public repository.
//   node tools/leak-check.mjs            every tracked file (CI)
//   node tools/leak-check.mjs A..B       every file in the commits of a range, also ones deleted again (the pre-push hook)
import { execFileSync } from 'node:child_process';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
// models that are meant to be public: other people's or already part of the site
const PUBLIC = new Set(['web/sigma/sigma.onnx', 'wasm/reversi-ai/weights.bin']);
const BAD = [/\.(onnx|onnx\.data|npz|npy|pt|pth|ckpt|safetensors|pkl|h5|bin2)$/i, /(^|\/)nn\.bin$/i, /(^|\/)weights\.bin$/i, /^(Theseus|_scratch|_artifacts|colab|\.local-backup)\//i,
  /^web\/nets-local\//i, /\.pem$/i, /(^|\/)\.env/i, /(^|\/)sl_[a-z0-9]+\./i];
const BIG = 3e6, SECRET = /-----BEGIN (?:EC |RSA )?PRIVATE KEY-----|service_role|sb_secret_/;
const range = process.argv[2], seen = new Map();
if (range) for (const l of git('log', '--format=', '--raw', '--no-abbrev', '--diff-filter=AMR', range).split('\n')) { const m = /^:\S+ \S+ \S+ (\S+) \S+\t(?:.*\t)?(.*)$/.exec(l); if (m) seen.set(m[1] + m[2], [m[2], m[1]]); }
else for (const l of git('ls-files', '-s').split('\n')) { const m = /^\S+ (\S+) \d\t(.*)$/.exec(l); if (m) seen.set(m[1] + m[2], [m[2], m[1]]); }
const out = [];
for (const [f, sha] of seen.values()) {
  if (PUBLIC.has(f)) continue;
  if (BAD.some(r => r.test(f))) { out.push(`${f}: weights, data or private file`); continue; }
  if (!range) continue;
  const size = +git('cat-file', '-s', sha);
  if (size > BIG) out.push(`${f}: ${(size / 1e6).toFixed(1)} MB, too big for a source file`);
  else if (f !== 'tools/leak-check.mjs' && SECRET.test(git('cat-file', 'blob', sha))) out.push(`${f}: holds a private key`);
}
if (out.length) { console.error('NOT allowed in the public repository:\n  ' + out.join('\n  ')); process.exit(1); }
console.log(`leak check: ${seen.size} files, nothing private`);
