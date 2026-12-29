/* The pictures of Quoridor games: QRecords.board(rec) the whole game as the board it ended on (both ways and the walls; the cells are QRecords.defs, once in the page),
   .picture(rec) the same on its own, .moment(rec, n, played, better) the part around one move. The list of records itself is Stage.gallery (stage.js). */
(function () {
  'use strict';
  const PITCH = 12, CELL = 9.6, GAP = PITCH - CELL, EDGE = 4, SIZE = 2 * EDGE + 9 * PITCH - GAP;
  const at = k => EDGE + k * PITCH;

  // Both ways as smooth lines that keep apart: where they share a stretch (or one of them comes back over it) each gets
  // its own lane beside the others, and the turns are rounded. Lanes are counted across the direction of the first to pass.
  function threads(ways, mid) {
    const edges = new Map(), key = (a, b) => Math.min(a, b) * 81 + Math.max(a, b);
    const mine = ways.map(w => w.slice(1).map((b, i) => {
      const a = w[i], k = key(a, b); let e = edges.get(k);
      if (!e) { const [ax, ay] = mid(a), [bx, by] = mid(b), d = Math.hypot(bx - ax, by - ay); edges.set(k, e = { x: (ax + bx) / 2, y: (ay + by) / 2, nx: (ay - by) / d, ny: (bx - ax) / d, n: 0 }); }
      return { e, lane: Math.min(e.n++, 3) };
    }));
    const beside = ({ e, lane }, x = e.x, y = e.y) => { const n = Math.min(e.n, 4), o = (lane - (n - 1) / 2) * Math.min(3, 6.6 / Math.max(1, n - 1)); return [x + e.nx * o, y + e.ny * o]; };
    return ways.map((w, s) => {
      const pts = [mine[s].length ? beside(mine[s][0], ...mid(w[0])) : mid(w[0])];
      mine[s].forEach((m, i) => { pts.push(beside(m)); if (i + 2 < w.length && w[i] === w[i + 2]) pts.push(mid(w[i + 1])); });   // turned back: as far as the cell itself
      if (w.length > 1) pts.push(mid(w[w.length - 1]));
      let d = `M${pts[0].join(' ')}`;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b, c, e] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
        d += 'C' + [b[0] + (c[0] - a[0]) / 5.4, b[1] + (c[1] - a[1]) / 5.4, c[0] - (e[0] - b[0]) / 5.4, c[1] - (e[1] - b[1]) / 5.4, c[0], c[1]].map(v => v.toFixed(2)).join(' ');
      }
      return d;
    });
  }

  // The first n moves of a game seen from the player's side (at the bottom): both ways, the walls of each side, and where
  // a cell or a wall lies in the picture.
  const homeOf = rec => rec.mode === 'local' ? 0 : rec.you === 1 ? 1 : 0;
  function replay(rec, n = 1e9) {
    const home = homeOf(rec), turn = home === 0, ways = [[4], [76]], walls = ['', '']; let seat = rec.first === 1 ? 1 : 0;
    const mid = cell => { const r = Math.floor(cell / 9), c = cell % 9; return [at(turn ? 8 - c : c) + CELL / 2, at(turn ? 8 - r : r) + CELL / 2]; };
    const wall = code => {
      const k = code - 100, v = k >> 6, r = (k & 63) >> 3, c = k & 7, y = at(turn ? 7 - r : r) + (v ? 1.1 : CELL + GAP / 2), x = at(turn ? 7 - c : c) + (v ? CELL + GAP / 2 : 1.1), len = PITCH + CELL - 2.2;
      return { d: `M${x.toFixed(1)} ${y.toFixed(1)}${v ? 'v' : 'h'}${len}`, x: v ? x : x + len / 2, y: v ? y + len / 2 : y };
    };
    for (const code of (rec.moves || []).slice(0, n)) {
      if (code < 81) {
        const w = ways[seat], from = w[w.length - 1], dr = Math.floor(code / 9) - Math.floor(from / 9), dc = code % 9 - from % 9;
        if (Math.abs(dr) + Math.abs(dc) === 2) w.push(dr && dc ? ways[1 - seat][ways[1 - seat].length - 1] : (from + code) / 2);   // a jump goes over the other pawn
        w.push(code);
      } else walls[seat] += wall(code).d;
      seat = 1 - seat;
    }
    return { home, ways, walls, mid, wall, seat, end: s => mid(ways[s][ways[s].length - 1]), cls: s => s === home ? 'p1' : 'p2' };
  }
  const wallsOf = (R, s) => R.walls[s] ? `<path class="rb-walls ${R.cls(s)}" d="${R.walls[s]}"/>` : '';
  const pawnOf = (R, s) => `<circle class="rb-pawn ${R.cls(s)}" cx="${R.end(s)[0]}" cy="${R.end(s)[1]}" r="3.4"/>`;

  // a whole game: the walls in their owners' colours, both ways, and the winner's light where it ended (a lost game stays unlit)
  // a game under house rules (quoridor-house.js) as it stands: any size, up to four players
  function house(h, home = 0, win = null) {
    const n = h.n, P = 106.8/(n - .2), C = P*.8, G = P - C, turn = home === 1, x = c => EDGE + (turn ? n - 1 - c : c)*P, y = r => EDGE + (turn ? n - 1 - r : r)*P, cls = p => 'p' + (h.np > 2 ? p + 1 : p === home ? 1 : 2); let o = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) o += `<rect x="${x(c).toFixed(2)}" y="${y(r).toFixed(2)}" width="${C.toFixed(2)}" height="${C.toFixed(2)}" rx="${(C*.23).toFixed(2)}"/>`;
    o = `<g class="rb-cells">${o}</g>`; const mid = p => [x(h.pawns[p][1]) + C/2, y(h.pawns[p][0]) + C/2];
    if (win !== null && win < h.np) o += `<circle class="rb-light" cx="${mid(win)[0]}" cy="${mid(win)[1]}" r="${SIZE*.7}" fill="url(#rb-p${win === home ? 1 : 2})"/>`;
    for (const w of h.walls) { const v = w.o === 'V', L = P + C - 2, X = v ? (turn ? x(w.c) - G/2 : x(w.c) + C + G/2) : Math.min(x(w.c), x(w.c + 1)) + 1, Y = v ? Math.min(y(w.r), y(w.r + 1)) + 1 : (turn ? y(w.r) - G/2 : y(w.r) + C + G/2); o += `<path class="rb-walls ${cls(w.p)}" d="M${X.toFixed(1)} ${Y.toFixed(1)}${v ? 'v' : 'h'}${L.toFixed(1)}"/>`; }
    for (let p = 0; p < h.np; p++) o += `<circle class="rb-pawn ${cls(p)}" cx="${mid(p)[0].toFixed(1)}" cy="${mid(p)[1].toFixed(1)}" r="${Math.min(4.6, C*.36).toFixed(1)}"/>`;
    return `<svg class="rb-board" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true">${o}</svg>`;
  }
  function board(rec) {
    if (rec.house && window.QuoridorHouse) { let h = QuoridorHouse.start(rec.house); for (const k of rec.moves || []) { const t = h && QuoridorHouse.next(h, k); if (!t) break; h = t; } if (h) return house(h, rec.mode === 'local' ? 0 : rec.you | 0, rec.mode === 'local' || h.over === rec.you ? h.over : null); }
    const R = replay(rec), { home } = R, win = { win: home, loss: 1 - home, p1: 0, p2: 1 }[rec.result], order = [1 - home, home], d = threads([R.ways[home], R.ways[1 - home]], R.mid);
    const lit = win !== undefined && (win === home || rec.mode === 'local' || rec.watch), [lx, ly] = lit ? R.end(win) : [0, 0];
    return `<svg class="rb-board" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true"><use href="#rbCells"/>`
      + (lit ? `<circle class="rb-light" cx="${lx}" cy="${ly}" r="${SIZE * .7}" fill="url(#rb-${R.cls(win)})"/>` : '')
      + order.map(s => wallsOf(R, s)).join('') + order.map(s => `<path class="rb-way ${R.cls(s)}" pathLength="1" d="${d[s === home ? 0 : 1]}"/>`).join('') + order.map(s => pawnOf(R, s)).join('') + '</svg>';
  }
  // a moment: the part of the board around it, the move played (in the mover's colour) and the better one (green)
  function moment(rec, n, played, better) {
    const R = replay(rec, n), s = R.seat, p = R.end(s), at2 = code => code < 81 ? R.mid(code) : [R.wall(code).x, R.wall(code).y], all = [p, at2(played), at2(better)], V = 5 * PITCH;
    const box = [0, 1].map(k => { const v = all.map(a => a[k]), m = (Math.min(...v) + Math.max(...v)) / 2 - V / 2; return Math.max(EDGE - 1.2, Math.min(SIZE - EDGE + 1.2 - V, m)); });
    const mark = (code, cls) => code < 81 ? `<path class="rb-step ${cls}" d="M${p.join(' ')}L${R.mid(code).join(' ')}"/><circle class="rb-to ${cls}" cx="${R.mid(code)[0]}" cy="${R.mid(code)[1]}" r="2.7"/>` : `<path class="rb-new ${cls}" d="${R.wall(code).d}"/>`;
    return `<svg class="rb-board" viewBox="${box.map(v => v.toFixed(1)).join(' ')} ${V} ${V}" aria-hidden="true"><g class="rb-cells">${cells}</g>${wallsOf(R, 0)}${wallsOf(R, 1)}${mark(played, R.cls(s))}${mark(better, 'good')}${pawnOf(R, 0)}${pawnOf(R, 1)}</svg>`;
  }
  const cells = Array.from({ length: 81 }, (_, i) => `<rect x="${at(i % 9)}" y="${at(Math.floor(i / 9))}" width="${CELL}" height="${CELL}" rx="2.2"/>`).join('');
  const QRecords = { moment, board, house, defs: `<g id="rbCells">${cells}</g>`, picture: rec => board(rec).replace('<use href="#rbCells"/>', `<g class="rb-cells">${cells}</g>`) };
  window.QRecords = QRecords;
})();
