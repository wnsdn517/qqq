// Loads the DOM-free ENGINE() out of web/swordcards.html (between the ENGINE-BEGIN / ENGINE-END markers) for node tests and the arena.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
export function loadEngine(file) {
  const p = file || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'swordcards.html');
  const src = readFileSync(p, 'utf8');
  const a = src.indexOf('// ENGINE-BEGIN'), b = src.indexOf('// ENGINE-END');
  if (a < 0 || b < 0) throw new Error('engine markers not found in ' + p);
  return new Function(src.slice(a, b) + '\nreturn ENGINE;')()();
}
