// Strength check for the 오목 (gomoku) AI, DOM-free, no deps.
//   node tools/gomoku-arena.mjs [games=100] [timeScale=0.2] [A=hard] [B=random] [html]
// A/B: random | easy | normal | hard  (A and B use the level's own search settings from the page;
// 'hard-old' = the previous hard engine kept verbatim below as OLD_ENGINE). timeScale shrinks every
// level's thinking time so a run finishes quickly (1 = the real in-game times). Games alternate sides.
// Each game runs in its own worker thread.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [games = '100', scale = '0.2', la = 'hard', lb = 'random', file = 'web/gomoku.html'] = process.argv.slice(2);

// ---- NEW engine + levels: extracted from the page (DOM-free block, same as the worker source) ----
const html = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const e0 = html.indexOf('function ENGINE() {'), e1 = html.indexOf('// ---------- app ----------');
if (e0 < 0 || e1 < 0) throw new Error('engine block not found in ' + file);
const NEW_ENGINE = () => new Function(`${html.slice(e0, e1)}\nreturn ENGINE();`)();
const l0 = html.indexOf('const LEVELS = '), l1 = html.indexOf('const LEVEL_NAME');
const NEW_LEVELS = new Function(`${html.slice(l0, l1)}\nreturn LEVELS;`)();

// ---- OLD engine: the previous web/gomoku.html engine + hard level, copied verbatim (function renamed) ----
function OLD_ENGINE() {
  const N = 15, NN = 225, CEN = 112;
  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
  const WIN = 1e9;
  const ok = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
  const SCORE = (n, oLo, oHi) => {
    if (n >= 5) return 1e7;
    const o = (oLo ? 1 : 0) + (oHi ? 1 : 0);
    if (n === 4) return o === 2 ? 1e6 : o === 1 ? 1e5 : 0;
    if (n === 3) return o === 2 ? 1e4 : o === 1 ? 1e3 : 0;
    if (n === 2) return o === 2 ? 500 : o === 1 ? 50 : 0;
    return 0;
  };
  let restrict = true, nodes = 0, deadline = 0, aborted = false;
  // every run of 5 points on the board; a window with no enemy stone is "live"
  // and worth more the more own stones it holds (this sees split shapes like X_XX too)
  const WINS = [], PW = Array.from({ length: NN }, () => []);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dr, dc] of DIRS) {
    const er = r + 4 * dr, ec = c + 4 * dc; if (!ok(er, ec)) continue;
    const w = []; for (let k = 0; k < 5; k++) w.push((r + k * dr) * N + c + k * dc);
    const id = WINS.length; WINS.push(w); for (const x of w) PW[x].push(id);
  }
  const WV = [0, 1, 14, 180, 3000, 1e7];
  function wcount(b, w, p) { let n = 0; for (let k = 0; k < 5; k++) { const v = b[w[k]]; if (v === p) n++; else if (v === -p) return -1; } return n; }

  // consecutive stones of colour p through i (b[i] must be p), along one direction pair
  function scan(b, i, p, dr, dc) {
    const r0 = (i / N) | 0, c0 = i % N;
    let lo = 0, hi = 0, r = r0 - dr, c = c0 - dc;
    while (ok(r, c) && b[r * N + c] === p) { lo--; r -= dr; c -= dc; }
    const oLo = ok(r, c) && b[r * N + c] === 0;
    r = r0 + dr; c = c0 + dc;
    while (ok(r, c) && b[r * N + c] === p) { hi++; r += dr; c += dc; }
    const oHi = ok(r, c) && b[r * N + c] === 0;
    return { n: hi - lo + 1, lo, hi, oLo, oHi };
  }
  // stone of colour p just placed at i (b[i] === p): is it a win?
  function wins(b, i, p) {
    let exact = false, over = false;
    for (const [dr, dc] of DIRS) { const n = scan(b, i, p, dr, dc).n; if (n === 5) exact = true; else if (n > 5) over = true; }
    return exact || (over && !(p === 1 && restrict));
  }
  function winLine(b, i, p) {
    const r0 = (i / N) | 0, c0 = i % N;
    for (const [dr, dc] of DIRS) {
      const L = scan(b, i, p, dr, dc);
      if (L.n === 5 || (L.n > 5 && !(p === 1 && restrict))) {
        const out = []; for (let k = L.lo; k <= L.hi; k++) out.push((r0 + k * dr) * N + c0 + k * dc);
        return out;
      }
    }
    return null;
  }
  // with b[i] = p placed, can some empty e on this line within 4 steps make a run of `want` through i?
  // open = the run must also have both ends empty (open four)
  function reach(b, i, p, dr, dc, want, open) {
    const r0 = (i / N) | 0, c0 = i % N;
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const r = r0 + k * dr, c = c0 + k * dc;
      if (!ok(r, c)) continue;
      const e = r * N + c;
      if (b[e]) continue;
      b[e] = p;
      const L = scan(b, e, p, dr, dc);
      const good = -k >= L.lo && -k <= L.hi && L.n === want && (!open || (L.oLo && L.oHi));
      b[e] = 0;
      if (good) return true;
    }
    return false;
  }
  // with b[i] = p placed: how many empty points on this line make an exact five through i
  function fivePts(b, i, p, dr, dc) {
    const r0 = (i / N) | 0, c0 = i % N; let n = 0;
    for (let k = -4; k <= 4; k++) {
      const r = r0 + k * dr, c = c0 + k * dc;
      if (!k || !ok(r, c) || b[r * N + c]) continue;
      const e = r * N + c; b[e] = p;
      const L = scan(b, e, p, dr, dc);
      if (L.n === 5 && -k >= L.lo && -k <= L.hi) n++;
      b[e] = 0;
    }
    return n;
  }
  // open three through i: one more stone on this line gives an open four (two exact-five points),
  // which also covers split shapes (X_XXX_X) and rules out fours whose other end would be an overline
  function openThree(b, i, p, dr, dc) {
    const r0 = (i / N) | 0, c0 = i % N;
    for (let k = -4; k <= 4; k++) {
      const r = r0 + k * dr, c = c0 + k * dc;
      if (!k || !ok(r, c) || b[r * N + c]) continue;
      const e = r * N + c; b[e] = p;
      const two = fivePts(b, i, p, dr, dc) >= 2;
      b[e] = 0;
      if (two) return true;
    }
    return false;
  }
  // legal for p at empty i. Black with restriction: no 3-3, no 4-4, no overline; an exact five always wins.
  function legal(b, i, p) {
    if (i < 0 || i >= NN || b[i] !== 0) return false;
    if (!(p === 1 && restrict)) return true;
    b[i] = 1;
    let res = true;
    if (!wins(b, i, 1)) {
      let fours = 0, threes = 0, over = false;
      for (const [dr, dc] of DIRS) {
        if (scan(b, i, 1, dr, dc).n > 5) { over = true; break; }
        if (reach(b, i, 1, dr, dc, 5, false)) fours++;
        else if (openThree(b, i, 1, dr, dc)) threes++;
      }
      res = !over && fours < 2 && threes < 2;
    }
    b[i] = 0;
    return res;
  }
  // candidate points: empty within distance 2 of any stone (centre on an empty board)
  function cands(b) {
    const mark = new Uint8Array(NN); let any = false;
    for (let i = 0; i < NN; i++) {
      if (!b[i]) continue;
      any = true;
      const r = (i / N) | 0, c = i % N;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr, cc = c + dc;
        if (ok(rr, cc) && !b[rr * N + cc]) mark[rr * N + cc] = 1;
      }
    }
    if (!any) return [CEN];
    const out = []; for (let i = 0; i < NN; i++) if (mark[i]) out.push(i);
    return out;
  }
  // pattern score of the lines through empty i if p were placed there
  function pat(b, i, p) {
    let s = 0, fours = 0, threes = 0;
    for (const id of PW[i]) { const n = wcount(b, WINS[id], p); if (n < 0) continue; s += WV[n + 1] - WV[n]; if (n === 3) fours++; else if (n === 2) threes++; }
    // two separate threats at once (4-3, 3-3) are worth more than their sum
    if (fours >= 2 || (fours && threes >= 3)) s += 20000; else if (threes >= 5) s += 2500;
    return s;
  }
  const mscore = (b, i, p) => pat(b, i, p) + 0.9 * pat(b, i, -p);
  // static evaluation: every run of colour p counted once
  function evalFor(b, p) {
    let s = 0;
    for (const w of WINS) {
      let a = 0, o = 0;
      for (let k = 0; k < 5; k++) { const v = b[w[k]]; if (v === p) a++; else if (v) o++; }
      if (!o) s += WV[a] * 1.15; else if (!a) s -= WV[o] * 1.3;   // side to move gets the tempo bonus
    }
    return s;
  }
  // VCF: can p win by playing fours only (each one forces a single block)?
  function fourPts(b, p, C) {
    const out = [];
    for (const i of C) {
      if (b[i]) continue;
      for (const id of PW[i]) if (wcount(b, WINS[id], p) === 3) { out.push(i); break; }
    }
    return out;
  }
  function vcf(b, p, depth, C) {
    if (depth <= 0 || aborted) return -1;
    if ((++nodes & 255) === 0 && Date.now() > deadline) { aborted = true; return -1; }
    for (const i of fourPts(b, p, C)) {
      if (!legal(b, i, p)) continue;
      b[i] = p;
      if (wins(b, i, p)) { b[i] = 0; return i; }
      const blocks = winPts(b, p, C);
      let ok2 = -1;
      if (blocks.length >= 2) ok2 = i;                               // double threat: cannot block both
      else if (blocks.length === 1) {
        const j = blocks[0];
        b[j] = -p;
        // the block must not make five for the defender
        if (!wins(b, j, -p) && vcf(b, p, depth - 1, C) >= 0) ok2 = i;
        b[j] = 0;
      }
      b[i] = 0;
      if (ok2 >= 0) return ok2;
    }
    return -1;
  }
  // empty points where p wins by one stone (all are legal for p)
  function winPts(b, p, C) {
    const out = [];
    for (const i of C) { if (b[i]) continue; b[i] = p; if (wins(b, i, p)) out.push(i); b[i] = 0; }
    return out;
  }
  // empty i where p would make an open four
  function openFourAt(b, i, p) {
    b[i] = p; let f = false;
    for (const [dr, dc] of DIRS) { const L = scan(b, i, p, dr, dc); if (L.n === 4 && L.oLo && L.oHi) { f = true; break; } }
    b[i] = 0; return f;
  }
  function best(b, list, p) {
    let bi = list[0], bv = -Infinity;
    for (const i of list) { const v = mscore(b, i, p); if (v > bv) { bv = v; bi = i; } }
    return bi;
  }
  function ordered(b, p, C) {
    return C.filter(i => legal(b, i, p)).map(i => [mscore(b, i, p), i]).sort((x, y) => y[0] - x[0]);
  }
  function negamax(b, p, depth, alpha, beta, ply) {
    if ((++nodes & 31) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    if (depth <= 0) return evalFor(b, p);
    const opp = -p, C = cands(b);
    if (winPts(b, p, C).length) return WIN - ply;
    const th = winPts(b, opp, C);
    let list;
    if (th.length) {   // must block the opponent's five
      list = th.filter(i => legal(b, i, p)).map(i => [mscore(b, i, p), i]);
      if (!list.length) return -(WIN - ply - 1);
    } else list = ordered(b, p, C).slice(0, 8);
    if (!list.length) return 0;
    let bestV = -Infinity;
    for (const [, i] of list) {
      b[i] = p;
      const v = -negamax(b, opp, depth - 1, -beta, -alpha, ply + 1);
      b[i] = 0;
      if (aborted) return 0;
      if (v > bestV) { bestV = v; if (v > alpha) { alpha = v; if (alpha >= beta) break; } }
    }
    return bestV;
  }
  function search(arr, p, opt) {
    const b = Int8Array.from(arr);
    restrict = !!opt.restrict; nodes = 0; aborted = false;
    const t0 = Date.now(); deadline = t0 + opt.time;
    const opp = -p, C = cands(b);
    const all = C.filter(i => legal(b, i, p));
    if (!all.length) return { move: -1 };
    // 1. make five
    const mine = winPts(b, p, C);
    if (mine.length) return { move: mine[0], depth: 0, why: 'five' };
    // 2. block opponent's five
    const th = winPts(b, opp, C);
    if (th.length) {
      const bl = th.filter(i => legal(b, i, p));
      if (bl.length) return { move: best(b, bl, p), depth: 0, why: 'block5' };
    }
    // 3. make open four
    const ofr = all.filter(i => openFourAt(b, i, p));
    if (ofr.length) return { move: best(b, ofr, p), depth: 0, why: 'open4' };
    // 3b. a forced win by continuous fours
    if (opt.vcf) {
      const v = vcf(b, p, opt.vcf, C);
      if (v >= 0) return { move: v, depth: 0, why: 'vcf' };
      aborted = false;
    }
    // 4. block opponent's open-four point
    const oo = C.filter(j => legal(b, j, opp) && openFourAt(b, j, opp));
    const bl4 = oo.filter(j => legal(b, j, p));
    if (bl4.length) return { move: best(b, bl4, p), depth: 0, why: 'block4' };
    // weak level: no search, noisy pick among the top 8
    if (opt.noise) {
      const top = all.map(i => [mscore(b, i, p), i]).sort((x, y) => y[0] - x[0]).slice(0, 8);
      let bi = top[0][1], bv = -Infinity;
      for (const [s, i] of top) { const v = s * (0.3 + 0.7 * Math.random()); if (v > bv) { bv = v; bi = i; } }
      return { move: bi, depth: 0 };
    }
    // alpha-beta over the top 10 root candidates, iterative deepening
    let root = all.map(i => [mscore(b, i, p), i]).sort((x, y) => y[0] - x[0]).slice(0, 10).map(x => x[1]);
    let bestMove = root[0], bestV = 0, depthDone = 0;
    for (let d = 1; d <= opt.maxDepth; d++) {
      let alpha = -Infinity, cur = -1, curV = -Infinity;
      for (const i of root) {
        b[i] = p;
        let v;
        if (d === 1 && opt.vcf) {   // a move that lets the opponent force a win by fours is out
          const sv = deadline; deadline = Math.min(deadline, Date.now() + 120);
          const w = vcf(b, opp, 10, cands(b)); aborted = false; deadline = sv;
          v = w >= 0 ? -(WIN / 2) - 1 : -negamax(b, opp, d - 1, -Infinity, -alpha, 1);
        } else v = -negamax(b, opp, d - 1, -Infinity, -alpha, 1);
        b[i] = 0;
        if (aborted) break;
        if (v > curV) { curV = v; cur = i; if (v > alpha) alpha = v; }
      }
      if (aborted) break;
      bestMove = cur; bestV = curV; depthDone = d;
      root = [cur, ...root.filter(x => x !== cur)];
      if (Math.abs(bestV) > WIN / 2) break;
    }
    return { move: bestMove, score: bestV, depth: depthDone, nodes };
  }
  return {
    newBoard: () => new Int8Array(NN),
    wins: (b, i, p, rs) => { restrict = !!rs; return wins(b, i, p); },
    winLine: (b, i, p, rs) => { restrict = !!rs; return winLine(b, i, p); },
    legal: (b, i, p, rs) => { restrict = !!rs; return legal(b, i, p); },
    moves: (b, p, rs) => { restrict = !!rs; return cands(b).filter(i => legal(b, i, p)); },
    anyLegal: (b, p, rs) => { restrict = !!rs; for (let i = 0; i < NN; i++) if (!b[i] && legal(b, i, p)) return true; return false; },
    count: (b, p) => { let n = 0; for (let i = 0; i < NN; i++) if (b[i] === p) n++; return n; },
    search: (arr, p, opt) => search(arr, p, opt),
  };
}

const OLD_LEVELS = { easy: { time: 300, noise: 1 }, normal: { time: 900, maxDepth: 4 }, hard: { time: 2500, maxDepth: 8, vcf: 14 } };

const N = 15, NN = 225;

// one game; A/B are { eng, levels } with levels[name] giving the search options
function playGame(g, A, B, scale) {
  const aBlack = g % 2 === 0;               // alternate who plays black (moves first)
  const black = aBlack ? A : B, white = aBlack ? B : A;
  const sides = { 1: black, [-1]: white };
  const board = new Int8Array(NN);
  let p = 1, ply = 0, winner = 0, reason = '', illegal = 0;
  const E = A.eng;                          // rules are shared by both engines (same page rules)
  for (;;) {
    if (ply >= NN) { reason = 'full'; break; }
    const pl = sides[p];
    let mv = -1;
    if (pl.name === 'random') {
      const list = [];
      for (let i = 0; i < NN; i++) if (!board[i] && pl.eng.legal(board, i, p, true)) list.push(i);
      if (!list.length) { reason = 'nomove'; break; }
      mv = list[Math.floor(Math.random() * list.length)];
    } else {
      const opt = { ...pl.levels[pl.level], restrict: true };
      if (opt.time) opt.time = Math.max(20, Math.round(opt.time * scale));
      const r = pl.eng.search(Int8Array.from(board), p, opt);
      mv = r.move;
    }
    if (mv < 0 || !E.legal(board, mv, p, true)) { illegal++; winner = -p; reason = 'illegal'; break; }
    board[mv] = p; ply++;
    if (E.wins(board, mv, p, true)) { winner = p; reason = 'five'; break; }
    p = -p;
  }
  const aSide = aBlack ? 1 : -1;
  const a = winner === 0 ? 0.5 : winner === aSide ? 1 : 0;
  return { g, aSide, a, reason, ply, illegal };
}

if (isMainThread) {
  const n = +games, k = Math.min(n, Math.max(1, os.cpus().length - 1));
  const results = []; let next = 0, running = 0;
  await new Promise(done => {
    const spawn = () => {
      if (next >= n) { if (!running) done(); return; }
      const g = next++; running++;
      const w = new Worker(new URL(import.meta.url), { workerData: { g, scale: +scale, la, lb, file } });
      w.on('message', r => results.push(r));
      w.on('exit', () => { running--; spawn(); });
      w.on('error', e => { console.error(e); running--; spawn(); });
    };
    for (let i = 0; i < k; i++) spawn();
  });
  const wins = results.filter(r => r.a === 1).length, draws = results.filter(r => r.a === 0.5).length;
  const losses = results.length - wins - draws;
  const illegal = results.reduce((s, r) => s + r.illegal, 0);
  const avgPly = (results.reduce((s, r) => s + r.ply, 0) / results.length).toFixed(1);
  console.log(`${la} vs ${lb}: ${games} games (scale ${scale}) -> W ${wins} / D ${draws} / L ${losses}  win% ${(100 * wins / results.length).toFixed(1)}  score% ${(100 * (wins + draws / 2) / results.length).toFixed(1)}  avg plies ${avgPly}  illegal ${illegal}`);
} else {
  const { g, scale: sc, la: A, lb: B } = workerData;
  const pa = makePlayerFor(A), pb = makePlayerFor(B);
  parentPort.postMessage(playGame(g, pa, pb, sc));
}
function makePlayerFor(name) {
  if (name === 'random') return { name, eng: NEW_ENGINE(), levels: NEW_LEVELS, level: 'random' };
  if (name === 'hard-old') return { name, eng: OLD_ENGINE(), levels: OLD_LEVELS, level: 'hard' };
  return { name, eng: NEW_ENGINE(), levels: NEW_LEVELS, level: name };
}
