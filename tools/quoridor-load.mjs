// Loads the DOM-free rules engine and the AI out of web/quoridor.html (between the
// "// <engine>" and "// </engine>" markers) for node tests and tools/quoridor-arena.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function loadQuoridor(file) {
  const p = file || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'quoridor.html');
  const src = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  const a = src.indexOf('  // <engine>'), b = src.indexOf('  // </engine>');
  if (a < 0 || b < 0) throw new Error('engine markers not found');
  return new Function(src.slice(a, b) + '\nreturn {AI, newState, cloneState, legalMoves, applyMove, winner, legalPawnMoves, legalWallMoves, hasPath};')();
}
