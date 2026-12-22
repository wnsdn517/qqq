// node tools/game-info-i18n.test.mjs : every game description and tag in web/game-info.js has a translation in each
// locale's shared dictionary (web/<lang>.json), since the game pages translate it from there.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const ctx = { window: {} };
vm.runInNewContext(readFileSync(path.join(web, 'game-info.js'), 'utf8'), ctx);
const info = ctx.window.GameInfo;
const SAME_EVERYWHERE = new Set(['AI']);   // spelled the same in every language, so it needs no entry
const keys = [...new Set(Object.values(info).flatMap(g => [g.desc, ...g.tags]))].filter(k => !SAME_EVERYWHERE.has(k));
const missing = [];
for (const lang of ['en', 'de', 'es', 'fr', 'ja', 'pt', 'zh']) {
  const dict = JSON.parse(readFileSync(path.join(web, lang + '.json'), 'utf8'));
  for (const k of keys) if (!(k in dict)) missing.push(`${lang}: ${k}`);
}
assert.deepEqual(missing, [], 'add these to the locale dictionaries (web/<lang>.json)');
console.log(`ok: ${keys.length} game strings translated in 7 locales`);
