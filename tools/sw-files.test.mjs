// node tools/sw-files.test.mjs : every file in web/ is in the service worker's offline list (web/sw.js)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const src = readFileSync(path.join(web, 'sw.js'), 'utf8');
const lists = new Function(src.slice(src.indexOf('const GAMES'), src.indexOf('\nself.addEventListener')) + '\nreturn {PAGES, LANGS, dictFiles};')();
const all = new Set([...lists.PAGES, ...lists.LANGS.flatMap(lists.dictFiles)]);
const missing = [];
for (const f of readdirSync(web)) {
  if (!statSync(path.join(web, f)).isFile() || f === 'sw.js' || f === 'game-template.html') continue;
  const u = f === 'index.html' ? './' : f.endsWith('.html') ? './' + f.slice(0, -5) + '/' : './' + f;
  if (!all.has(u)) missing.push(f);
}
assert.deepEqual(missing, [], 'add these to web/sw.js: ' + missing.join(' '));
console.log(`ok: ${all.size} offline files`);
