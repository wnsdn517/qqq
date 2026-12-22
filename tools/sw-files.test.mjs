// node tools/sw-files.test.mjs : every git-tracked file in web/ is in the service worker's offline list (web/sw.js)
// Only tracked files are deployed, so untracked work-in-progress pages in web/ are not checked until they are added.
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.join(root, 'web');
const src = readFileSync(path.join(web, 'sw.js'), 'utf8');
const lists = new Function(src.slice(src.indexOf('const GAMES'), src.indexOf('\nself.addEventListener')) + '\nreturn {PAGES, LANGS, dictFiles};')();
const all = new Set([...lists.PAGES, ...lists.LANGS.flatMap(lists.dictFiles)]);
const tracked = execFileSync('git', ['ls-files', '--', 'web'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(p => /^web\/[^/]+$/.test(p)).map(p => p.slice(4));
const missing = [];
for (const f of tracked) {
  if (!statSync(path.join(web, f)).isFile() || f === 'sw.js' || f === 'game-template.html') continue;
  const u = f === 'index.html' ? './' : f.endsWith('.html') ? './' + f.slice(0, -5) + '/' : './' + f;
  if (!all.has(u)) missing.push(f);
}
assert.deepEqual(missing, [], 'add these to web/sw.js: ' + missing.join(' '));
console.log(`ok: ${all.size} offline files`);
