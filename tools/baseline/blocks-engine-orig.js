// Blocks engine: DOM-free (tools/test-blocks.mjs loads this block; the worker reuses it).
// Board N x N: 14 for 2 players (Blokus Duo), 20 for 3-4. Cell index r*N+c. owner 0 = empty, p+1 = player p.
// left[p*PER+id] = 1 while piece id of player p is unplaced. lastId[p] = id of p's latest piece (-1 = none).
const BLOCKS = (() => {
  // the 21 pieces of one colour: 1 monomino, 1 domino, 2 trominoes, 5 tetrominoes, 12 pentominoes (all free pentominoes)
  const BASE = [
    ['M1', [[0,0]]],
    ['D2', [[0,0],[0,1]]],
    ['I3', [[0,0],[0,1],[0,2]]],
    ['V3', [[0,0],[1,0],[1,1]]],
    ['I4', [[0,0],[0,1],[0,2],[0,3]]],
    ['O4', [[0,0],[0,1],[1,0],[1,1]]],
    ['T4', [[0,0],[0,1],[0,2],[1,1]]],
    ['S4', [[0,0],[0,1],[1,1],[1,2]]],
    ['L4', [[0,0],[1,0],[2,0],[2,1]]],
    ['F5', [[0,1],[0,2],[1,0],[1,1],[2,1]]],
    ['I5', [[0,0],[0,1],[0,2],[0,3],[0,4]]],
    ['L5', [[0,0],[1,0],[2,0],[3,0],[3,1]]],
    ['N5', [[0,0],[1,0],[1,1],[2,1],[3,1]]],
    ['P5', [[0,0],[0,1],[1,0],[1,1],[2,0]]],
    ['T5', [[0,0],[0,1],[0,2],[1,1],[2,1]]],
    ['U5', [[0,0],[0,2],[1,0],[1,1],[1,2]]],
    ['V5', [[0,0],[1,0],[2,0],[2,1],[2,2]]],
    ['W5', [[0,0],[1,0],[1,1],[2,1],[2,2]]],
    ['X5', [[0,1],[1,0],[1,1],[1,2],[2,1]]],
    ['Y5', [[0,0],[1,0],[2,0],[3,0],[1,1]]],
    ['Z5', [[0,0],[0,1],[1,1],[2,1],[2,2]]],
  ];
  const PER = BASE.length;                       // 21 pieces per player
  const BONUS_ALL = 15, BONUS_MONO_LAST = 20;   // all pieces placed: 15, or 20 when the last one is the monomino
  const norm = cs => { let mr = Infinity, mc = Infinity; for (const [r, c] of cs) { if (r < mr) mr = r; if (c < mc) mc = c; } return cs.map(([r, c]) => [r - mr, c - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); };
  const xform = (cs, rot, flip) => { let o = cs; for (let i = 0; i < rot; i++) o = o.map(([r, c]) => [c, -r]); if (flip) o = o.map(([r, c]) => [r, -c]); return norm(o); };
  const keyOf = cs => cs.map(p => p[0] + ',' + p[1]).join(';');
  const PIECES = BASE.map(([name, cells]) => {
    const keyIdx = new Map(), orients = [];
    for (let rot = 0; rot < 4; rot++) for (let fl = 0; fl < 2; fl++) {
      const cs = xform(cells, rot, fl), k = keyOf(cs);
      if (!keyIdx.has(k)) { keyIdx.set(k, orients.length); orients.push(cs); }
    }
    return { name, size: cells.length, base: cells, orients, keyIdx };
  });
  const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const boardN = np => (np === 2 ? 14 : 20);
  const startCell = (np, p) => { const N = boardN(np); if (np === 2) return p === 0 ? 4 * N + 4 : 9 * N + 9; return [0, N - 1, N * N - 1, N * (N - 1)][p]; };
  function newState(np) {
    const N = boardN(np);
    return { N, np, board: new Uint8Array(N * N), starts: Array.from({ length: np }, (_, p) => startCell(np, p)), left: new Uint8Array(np * PER).fill(1), lastId: new Int8Array(np).fill(-1), out: new Uint8Array(np), cur: 0, over: false, count: 0 };
  }
  const isFirst = (st, p) => { for (let i = 0; i < PER; i++) if (!st.left[p * PER + i]) return false; return true; };
  const cellsOf = m => PIECES[m.id].orients[m.o].map(([dr, dc]) => [m.r + dr, m.c + dc]);
  const orientFor = (id, rot, flip) => PIECES[id].keyIdx.get(keyOf(xform(PIECES[id].base, rot, flip)));

  // legal placement of the cell list cs for player p (first = player has not placed yet)
  function fits(st, p, cs, first) {
    const N = st.N, b = st.board, me = p + 1, s = st.starts[p];
    let cover = false, touch = false;
    for (const [r, c] of cs) {
      if (r < 0 || c < 0 || r >= N || c >= N) return false;
      const k = r * N + c;
      if (b[k]) return false;
      if (k === s) cover = true;
      for (const [dr, dc] of DIR4) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nc >= 0 && nr < N && nc < N && b[nr * N + nc] === me) return false; }
      if (!first) for (const [dr, dc] of DIAG) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nc >= 0 && nr < N && nc < N && b[nr * N + nc] === me) touch = true; }
    }
    return first ? cover : touch;
  }
  // empty cells diagonal to my pieces and not edge-adjacent to them (the corner spots)
  function spotsOf(board, N, me) {
    const out = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const k = r * N + c;
      if (board[k]) continue;
      let edge = false, diag = false;
      for (const [dr, dc] of DIR4) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nc >= 0 && nr < N && nc < N && board[nr * N + nc] === me) { edge = true; break; } }
      if (edge) continue;
      for (const [dr, dc] of DIAG) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nc >= 0 && nr < N && nc < N && board[nr * N + nc] === me) { diag = true; break; } }
      if (diag) out.push(k);
    }
    return out;
  }
  // corner spots for the player's next move (the start cell before the first piece)
  function cornerSpots(st, p) {
    if (isFirst(st, p)) return st.board[st.starts[p]] ? [] : [st.starts[p]];
    return spotsOf(st.board, st.N, p + 1);
  }
  function movesFor(st, p) {
    if (st.out[p]) return [];
    const left = [];
    for (let i = 0; i < PER; i++) if (st.left[p * PER + i]) left.push(i);
    if (!left.length) return [];
    const first = isFirst(st, p), N = st.N;
    const anchors = first ? [st.starts[p]] : spotsOf(st.board, N, p + 1);
    const seen = new Set(), out = [];
    for (const id of left) {
      const ors = PIECES[id].orients;
      for (let o = 0; o < ors.length; o++) {
        const cs0 = ors[o];
        for (const q of anchors) {
          const qr = (q / N) | 0, qc = q % N;
          for (const [dr, dc] of cs0) {
            const r = qr - dr, c = qc - dc;
            const key = ((id * 8 + o) * 64 + (r + 16)) * 64 + (c + 16);
            if (seen.has(key)) continue;
            seen.add(key);
            const cs = cs0.map(([a, b]) => [r + a, c + b]);
            if (fits(st, p, cs, first)) out.push({ p, id, o, r, c });
          }
        }
      }
    }
    return out;
  }
  function applyMove(st, m) {
    const N = st.N, me = m.p + 1;
    for (const [r, c] of cellsOf(m)) st.board[r * N + c] = me;
    st.left[m.p * PER + m.id] = 0;
    st.lastId[m.p] = m.id;
    return st;
  }
  // pass whoever cannot place (out for the rest of the game); over when every player is out
  function settle(st) {
    for (;;) {
      if (st.out.every(v => v)) { st.over = true; return st; }
      const p = st.cur;
      if (!st.out[p] && movesFor(st, p).length === 0) st.out[p] = 1;
      if (!st.out[p]) return st;
      st.cur = (p + 1) % st.np;
    }
  }
  function play(st, m) {
    st.cur = m.p;
    applyMove(st, m);
    st.count++;
    st.cur = (m.p + 1) % st.np;
    return settle(st);
  }
  // score = squares placed (+1 each) + bonus when every piece is placed (15, or 20 if the last one was the monomino)
  function scoreOf(st, p) {
    let placed = 0, left = 0, leftCells = 0;
    for (let i = 0; i < PER; i++) { if (st.left[p * PER + i]) { left++; leftCells += PIECES[i].size; } else placed += PIECES[i].size; }
    const bonus = left === 0 ? (st.lastId[p] === 0 ? BONUS_MONO_LAST : BONUS_ALL) : 0;
    return { placed, left, leftCells, bonus, total: placed + bonus };
  }
  function results(st) {
    const scores = [];
    for (let p = 0; p < st.np; p++) scores.push(scoreOf(st, p).total);
    const best = Math.max(...scores), winners = [];
    scores.forEach((v, i) => { if (v === best) winners.push(i); });
    return { scores, winners };
  }
  const cloneState = st => ({ ...st, board: st.board.slice(), left: st.left.slice(), lastId: st.lastId.slice(), out: st.out.slice() });

  // per-turn baseline (corner spot counts and early-game flag), shared by all candidate evaluations of one pick
  function evalCtx(st) {
    const N = st.N, base = [];
    for (let q = 0; q < st.np; q++) base.push(st.out[q] ? 0 : spotsOf(st.board, N, q + 1).length);
    let occ = 0;
    for (let k = 0; k < st.board.length; k++) if (st.board[k]) occ++;
    return { base, early: occ < N * N * 0.2 };
  }
  // position score for a candidate move, four terms:
  //   sq   : squares placed (per cell)
  //   mob  : own open corner spots after the move (mobility; capped at mobCap)
  //   low  : penalty while own open spots are below minSpots (do not strand own pieces)
  //   deny : opponent open corner spots this move removes, summed over opponents (denial)
  //   early: before 20% of the board is filled, bonus per cell (big pieces first) and a small centre pull
  // W is exported and can be tuned by tools/blocks-arena.mjs
  const W = { sq: 6, mob: 1, mobCap: 12, low: 6, minSpots: 3, deny: 15, big: 1, mid: 0.15 };
  function evalMove(st, m, cx) {
    cx = cx || evalCtx(st);
    const N = st.N, p = m.p, me = p + 1, b = st.board.slice(), cs = cellsOf(m);
    let sr = 0, sc = 0;
    for (const [r, c] of cs) { b[r * N + c] = me; sr += r; sc += c; }
    const n = cs.length;
    const after = spotsOf(b, N, me).length;
    let lost = 0;
    for (let q = 0; q < st.np; q++) if (q !== p && !st.out[q]) lost += cx.base[q] - spotsOf(b, N, q + 1).length;
    let v = W.sq * n + W.mob * Math.min(after, W.mobCap) - W.low * Math.max(0, W.minSpots - after) - W.deny * lost;
    if (cx.early) {
      v += W.big * n;
      const mid = (N - 1) / 2;
      v -= W.mid * (Math.abs(sr / n - mid) + Math.abs(sc / n - mid));
    }
    return v;
  }
  // level: easy = random among the biggest legal pieces; normal = greedy eval over a seeded sample of candidates;
  // hard = eval + 2-ply on the top 20 vs the next opponent, within the time budget
  function aiPick(st, p, level, seed, budgetMs) {
    const ms = movesFor(st, p);
    if (!ms.length) return null;
    const rnd = mulberry32(seed);
    if (level === 'easy') {
      let mx = 0; for (const m of ms) mx = Math.max(mx, PIECES[m.id].size);
      const pool = ms.filter(m => PIECES[m.id].size === mx);
      return pool[(rnd() * pool.length) | 0];
    }
    const cand = ms;   // every legal move is evaluated (normal and hard)
    const cx = evalCtx(st);
    const sc = cand.map(m => ({ m, v: evalMove(st, m, cx) + rnd() * 0.01 }));
    sc.sort((a, b) => b.v - a.v);
    if (level !== 'hard') return sc[0].m;
    const t0 = now(), lim = budgetMs > 0 ? budgetMs : Infinity;
    let best = null;
    for (const c of sc.slice(0, 20)) {
      if (best && now() - t0 > lim) break;
      const s2 = cloneState(st);
      applyMove(s2, c.m);
      let oppBest = 0;
      const q = nextActive(s2, p);
      if (q >= 0) {
        const cx2 = evalCtx(s2);
        let mx = -Infinity;
        for (const x of movesFor(s2, q)) { if (now() - t0 > lim) break; const ev = evalMove(s2, x, cx2); if (ev > mx) mx = ev; }
        if (mx > -Infinity) oppBest = mx;
      }
      // own future mobility: legal moves left after this one (capped), so the AI does not strand its pieces
      const mine = Math.min(movesFor(s2, p).length, 200);
      const score = c.v - 1.0 * oppBest + 0.05 * mine;
      if (!best || score > best.score) best = { m: c.m, score };
    }
    return best ? best.m : sc[0].m;
  }
  function nextActive(st, p) { for (let k = 1; k < st.np; k++) { const q = (p + k) % st.np; if (!st.out[q]) return q; } return -1; }
  // 1-ply ranking with the same eval as the hard AI: all legal moves (optionally of one piece), best first
  function rankMoves(st, p, id) {
    const cx = evalCtx(st);
    return movesFor(st, p).filter(m => id == null || m.id === id).map((m, i) => ({ m, i, v: evalMove(st, m, cx) }))
      .sort((a, b) => b.v - a.v || a.i - b.i);
  }
  // auto place: highest-scoring legal move for piece id (or any piece when id is null); null when none
  function autoPlace(st, p, id) { const r = rankMoves(st, p, id); return r.length ? r[0].m : null; }
  // best piece for the position: { id, move } or null
  function bestPiece(st, p) { const m = autoPlace(st, p, null); return m ? { id: m.id, move: m } : null; }
  // up to k best cells for piece id, one marker per cell: the cell of each move nearest its centroid
  function suggest(st, p, id, k = 3) {
    const out = [], seen = new Set();
    for (const { m } of rankMoves(st, p, id)) {
      const cs = cellsOf(m), N = st.N;
      let sr = 0, sc = 0; for (const [r, c] of cs) { sr += r; sc += c; }
      sr /= cs.length; sc /= cs.length;
      let best = cs[0], bd = Infinity;
      for (const [r, c] of cs) { const d = (r - sr) ** 2 + (c - sc) ** 2; if (d < bd) { bd = d; best = [r, c]; } }
      const cell = best[0] * N + best[1];
      if (seen.has(cell)) continue;
      seen.add(cell); out.push(cell);
      if (out.length === k) break;
    }
    return out;
  }
  // snap a touch cell (tr, tc) to the nearest legal placement of piece id. Candidates: translations that put a cell
  // within R cells of the touch (R = 2, then 3), scored by the distance from the touch to the piece's centre, with a
  // small bonus per corner-spot cell covered. The orientation o is tried first; with anyOrient, every orientation
  // is tried after that. Returns { p, id, o, r, c } (o may differ from the input) or null.
  function snapMove(st, p, id, o, tr, tc, anyOrient = true) {
    const N = st.N, first = isFirst(st, p);
    const spots = first ? null : new Set(spotsOf(st.board, N, p + 1));
    const search = (orients, R) => {
      let best = null;
      for (const oi of orients) {
        const cs0 = PIECES[id].orients[oi];
        let h = 0, w = 0;
        for (const [a, b] of cs0) { if (a + 1 > h) h = a + 1; if (b + 1 > w) w = b + 1; }
        for (let r = tr - R - (h - 1); r <= tr + R; r++) for (let c = tc - R - (w - 1); c <= tc + R; c++) {
          let near = Infinity, sr = 0, sc = 0;
          const cs = cs0.map(([a, b]) => {
            const rr = r + a, cc = c + b;
            const d = Math.max(Math.abs(rr - tr), Math.abs(cc - tc));
            if (d < near) near = d;
            sr += rr; sc += cc;
            return [rr, cc];
          });
          if (near > R || !fits(st, p, cs, first)) continue;
          const n = cs.length;
          const dist = Math.hypot(sr / n - tr, sc / n - tc);
          const cor = first ? 0 : Math.min(3, cs.reduce((k, [rr, cc]) => k + (spots.has(rr * N + cc) ? 1 : 0), 0));
          const score = dist - 0.3 * cor;
          if (!best || score < best.score) best = { score, m: { p, id, o: oi, r, c } };
        }
      }
      return best;
    };
    let best = null;
    for (const R of [2, 3]) { best = search([o], R); if (best) break; }
    if (!best && anyOrient) {
      const all = PIECES[id].orients.map((_, i) => i);
      for (const R of [2, 3]) { best = search(all, R); if (best) break; }
    }
    return best ? best.m : null;
  }
  // elimination banner text for player p (labels: display name per player); others = players still in
  function elimBanner(st, p, labels) {
    const rest = [];
    for (let q = 0; q < st.np; q++) if (q !== p && !st.out[q]) rest.push(labels[q] + ' ' + scoreOf(st, q).total + '점');
    return { text: labels[p] + ' 둘 곳이 없어 탈락', rest: rest.length ? '남은 사람 · ' + rest.join(' · ') : '남은 사람이 없어요' };
  }
  // why a player stopped: all pieces placed, or no legal placement left
  function stopReason(st, p) { return scoreOf(st, p).left === 0 ? '조각을 모두 놓음' : '둘 곳이 없어 탈락'; }
  function replay(np, moves, upto) {
    const st = newState(np);
    settle(st);
    const k = upto == null ? moves.length : Math.min(upto, moves.length);
    for (let i = 0; i < k; i++) play(st, moves[i]);
    return st;
  }
  return { W, BASE, PER, PIECES, BONUS_ALL, BONUS_MONO_LAST, boardN, startCell, newState, isFirst, fits, cornerSpots, spotsOf, movesFor, cellsOf, orientFor, xform, norm, applyMove, play, settle, scoreOf, results, evalMove, rankMoves, autoPlace, bestPiece, suggest, snapMove, elimBanner, stopReason, aiPick, cloneState, replay, mulberry32 };
})();
