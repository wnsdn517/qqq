/* Quoridor house rules: pure engine for 2-4 players and many options. No DOM.
   States are never changed; next() returns a new state. */
(function () {
  'use strict';
  var RACES = ['across', 'corner', 'exit', 'round'];
  var ORDER = { 2: [0, 1], 3: [0, 2, 1], 4: [0, 2, 1, 3] };
  var BASE = { 5: 4, 7: 8, 9: 10, 11: 12 };

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  // Own property or default (inherited and prototype keys are ignored).
  function opt(o, k, d) { return has(o, k) && o[k] !== undefined ? o[k] : d; }

  // Fill defaults and check every option. Returns null for nonsense.
  function clean(o) {
    if (o === undefined) o = {};
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return null;
    var n = opt(o, 'n', 9), np = opt(o, 'np', 2), race = opt(o, 'race', 'across');
    var wrap = opt(o, 'wrap', false), acts = opt(o, 'acts', 1), rec = opt(o, 'recycle', false);
    var col = opt(o, 'col', -1), w = opt(o, 'walls', null), ws = [], i, d;
    if ([5, 7, 9, 11].indexOf(n) < 0 || [2, 3, 4].indexOf(np) < 0) return null;
    if (RACES.indexOf(race) < 0 || typeof wrap !== 'boolean' || typeof rec !== 'boolean') return null;
    if (acts !== 1 && acts !== 2) return null;
    if (!Number.isInteger(col) || (col !== -1 && (col < 0 || col >= n))) return null;
    if (w === null) {
      // default: 2 players full, 3-4 players half rounded up
      d = np === 2 ? BASE[n] : Math.ceil(BASE[n] / 2);
      for (i = 0; i < np; i++) ws.push(d);
    } else {
      if (!Array.isArray(w) || w.length !== np) return null;
      for (i = 0; i < np; i++) {
        if (!Number.isInteger(w[i]) || w[i] < 0 || w[i] > 20) return null;
        ws.push(w[i]);
      }
    }
    // wrap only in 2-player games without corner race
    if (np > 2 || race === 'corner') wrap = false;
    return { n: n, np: np, race: race, wrap: wrap, acts: acts, recycle: rec, walls: ws, col: col };
  }

  // Start corners and goal corners (race corner). Seats 0..3.
  function cornerStart(n, p) { return [[n - 1, 0], [0, n - 1], [0, 0], [n - 1, n - 1]][p]; }
  function cornerGoal(n, p) { return [[0, n - 1], [n - 1, 0], [n - 1, n - 1], [0, 0]][p]; }

  function startPos(o, p) {
    var n = o.n, m = o.col < 0 ? (n - 1) >> 1 : o.col;
    if (o.race === 'corner') return cornerStart(n, p);
    return [[n - 1, m], [0, n - 1 - m], [m, 0], [n - 1 - m, n - 1]][p];
  }
  // Goal side (far edge) and start side (own edge) of each seat.
  function goalSide(n, p, r, c) { return p === 0 ? r === 0 : p === 1 ? r === n - 1 : p === 2 ? c === n - 1 : c === 0; }
  function startSide(n, p, r, c) { return p === 0 ? r === n - 1 : p === 1 ? r === 0 : p === 2 ? c === 0 : c === n - 1; }

  // Is (r,c) a finishing square for seat p right now?
  function isGoal(s, p, r, c) {
    var n = s.n, race = s.opt.race, g;
    if (race === 'corner') { g = cornerGoal(n, p); return g[0] === r && g[1] === c; }
    if (race === 'round' && s.far[p]) return startSide(n, p, r, c);
    return goalSide(n, p, r, c);
  }

  // Wall grid: hb[i] = wall under cell i (H), vb[i] = wall right of cell i (V).
  function grid(s, skip, extra) {
    var n = s.n, hb = new Uint8Array(n * n), vb = new Uint8Array(n * n), ws = s.walls, k;
    for (k = 0; k < ws.length; k++) if (k !== skip) mark(hb, vb, n, ws[k]);
    if (extra) mark(hb, vb, n, extra);
    return { n: n, wrap: s.opt.wrap, hb: hb, vb: vb };
  }
  function mark(hb, vb, n, w) {
    var i = w.r * n + w.c;
    if (w.o === 'H') { hb[i] = 1; hb[i + 1] = 1; } else { vb[i] = 1; vb[i + n] = 1; }
  }

  // Neighbour of cell i in dir d (0 up, 1 down, 2 left, 3 right); -1 if blocked.
  function nb(g, i, d) {
    var n = g.n, c = i % n, r = (i - c) / n;
    if (d === 0) return r === 0 || g.hb[i - n] ? -1 : i - n;
    if (d === 1) return r === n - 1 || g.hb[i] ? -1 : i + n;
    if (d === 2) {
      if (c === 0) return g.wrap ? i + n - 1 : -1;
      return g.vb[i - 1] ? -1 : i - 1;
    }
    if (c === n - 1) return g.wrap ? i - n + 1 : -1;
    return g.vb[i] ? -1 : i + 1;
  }

  // Distance from the source cells to every cell (-1 = not reached).
  function bfs(g, src) {
    var N = g.n * g.n, d = new Int16Array(N).fill(-1), q = new Int32Array(N), h = 0, t = 0, i, k, j;
    for (k = 0; k < src.length; k++) { d[src[k]] = 0; q[t++] = src[k]; }
    while (h < t) {
      i = q[h++];
      for (k = 0; k < 4; k++) {
        j = nb(g, i, k);
        if (j >= 0 && d[j] < 0) { d[j] = d[i] + 1; q[t++] = j; }
      }
    }
    return d;
  }

  // Seat p still has a path to its goal (round: to far side and back).
  function hasPath(s, g, p) {
    var n = s.n, pw = s.pawns[p], d = bfs(g, [pw[0] * n + pw[1]]), i, r, c, f = false, st = false;
    var back = s.opt.race === 'round' && !s.far[p];
    for (i = 0; i < n * n; i++) {
      if (d[i] < 0) continue;
      r = Math.floor(i / n); c = i % n;
      if (back) {
        if (goalSide(n, p, r, c)) f = true;
        if (startSide(n, p, r, c)) st = true;
        if (f && st) return true;
      } else if (isGoal(s, p, r, c)) return true;
    }
    return false;
  }
  function pathsOk(s, g) {
    for (var p = 0; p < s.np; p++) if (!hasPath(s, g, p)) return false;
    return true;
  }

  // Is vertex (x,y) on wall w? (H covers x c..c+2 at y r+1; V covers y r..r+2 at x c+1)
  function onWall(w, x, y) {
    if (w.o === 'H') return y === w.r + 1 && x >= w.c && x <= w.c + 2;
    return x === w.c + 1 && y >= w.r && y <= w.r + 2;
  }

  // Can a wall go at (o,r,c)? skip = index of a wall being lifted (or -1).
  function wallOk(s, o, r, c, skip) {
    var n = s.n, ws = s.walls, k, w, cnt = 0, x, y, j, t, vs;
    if (r < 0 || c < 0 || r > n - 2 || c > n - 2) return false;
    for (k = 0; k < ws.length; k++) {
      if (k === skip) continue;
      w = ws[k];
      if (w.o === o) {
        if (o === 'H' && w.r === r && Math.abs(w.c - c) <= 1) return false; // overlap
        if (o === 'V' && w.c === c && Math.abs(w.r - r) <= 1) return false;
      } else if (w.r === r && w.c === c) return false; // crossing
    }
    // Only check paths when the wall touches the edge or other walls in 2+ vertices.
    vs = o === 'H' ? [c, r + 1, c + 1, r + 1, c + 2, r + 1] : [c + 1, r, c + 1, r + 1, c + 1, r + 2];
    for (j = 0; j < 6; j += 2) {
      x = vs[j]; y = vs[j + 1];
      t = x === 0 || x === n || y === 0 || y === n;
      for (k = 0; !t && k < ws.length; k++) if (k !== skip && onWall(ws[k], x, y)) t = true;
      if (t) cnt++;
    }
    return cnt < 2 || pathsOk(s, grid(s, skip, { o: o, r: r, c: c }));
  }

  // Wall code <-> wall. Null for anything that is not a wall code.
  function decode(n, code) {
    var m = (n - 1) * (n - 1), o = '', k;
    if (!Number.isInteger(code)) return null;
    if (code >= 200 && code < 200 + m) o = 'H';
    else if (code >= 400 && code < 400 + m) o = 'V';
    if (!o) return null;
    k = code - (o === 'H' ? 200 : 400);
    return { o: o, r: Math.floor(k / (n - 1)), c: k % (n - 1) };
  }
  function wcode(n, w) { return (w.o === 'H' ? 200 : 400) + w.r * (n - 1) + w.c; }

  function canWall(s, code) {
    var w = decode(s.n, code);
    return !!w && s.over === null && s.left[s.turn] > 0 && wallOk(s, w.o, w.r, w.c, -1);
  }

  // Legal pawn steps for the turn seat (includes 900 for exit).
  function steps(s) {
    if (s.over !== null) return [];
    var n = s.n, p = s.turn, g = grid(s, -1, null), me = s.pawns[p], i = me[0] * n + me[1];
    var occ = new Uint8Array(n * n), out = [], set = {}, d, t, b, e, sd, sides, q, add;
    add = function (j) { if (!set[j]) { set[j] = 1; out.push(j); } };
    for (q = 0; q < s.np; q++) if (q !== p) occ[s.pawns[q][0] * n + s.pawns[q][1]] = 1;
    for (d = 0; d < 4; d++) {
      t = nb(g, i, d);
      if (t < 0) continue;
      if (!occ[t]) { add(t); continue; }
      b = nb(g, t, d); // straight jump over the pawn
      if (b >= 0 && !occ[b]) { add(b); continue; }
      sides = d < 2 ? [2, 3] : [0, 1]; // beside the pawn
      for (e = 0; e < 2; e++) {
        sd = nb(g, t, sides[e]);
        if (sd >= 0 && !occ[sd]) add(sd);
      }
    }
    if (s.opt.race === 'exit' && isGoal(s, p, me[0], me[1])) add(900);
    return out;
  }

  // All legal codes for the turn seat. full=false leaves out recycle moves.
  function moves(s, full) {
    if (s.over !== null) return [];
    var n = s.n, p = s.turn, out = steps(s), m = (n - 1) * (n - 1), q, k, j, old, code;
    if (s.left[p] > 0) {
      for (q = 200; q <= 400; q += 200) for (k = 0; k < m; k++) if (canWall(s, q + k)) out.push(q + k);
    }
    if (full !== false && s.opt.recycle && s.left[p] === 0) {
      for (j = 0; j < s.walls.length; j++) {
        if (s.walls[j].p !== p) continue;
        old = wcode(n, s.walls[j]);
        for (q = 200; q <= 400; q += 200) for (k = 0; k < m; k++) {
          code = q + k;
          if (code !== old && wallOk(s, q === 200 ? 'H' : 'V', Math.floor(k / (n - 1)), k % (n - 1), j)) {
            out.push(1000 * old + code);
          }
        }
      }
    }
    return out;
  }

  function hasAction(s) { return steps(s).length > 0 || moves(s, true).length > 0; }

  // Give the turn to the next seat that can act. All stuck: draw.
  function endTurn(t) {
    var ord = ORDER[t.np], i = ord.indexOf(t.turn), k, q;
    for (k = 1; k <= t.np; k++) {
      q = ord[(i + k) % t.np];
      t.turn = q; t.acts = t.opt.acts;
      if (hasAction(t)) return;
    }
    t.over = 9; t.reason = 'stuck';
  }

  function findWall(s, p, old) {
    for (var k = 0; k < s.walls.length; k++) {
      if (s.walls[k].p === p && wcode(s.n, s.walls[k]) === old) return k;
    }
    return -1;
  }

  function copy(s) {
    return {
      n: s.n, np: s.np, opt: s.opt,
      pawns: s.pawns.map(function (q) { return q.slice(); }),
      left: s.left.slice(),
      walls: s.walls.map(function (w) { return { o: w.o, r: w.r, c: w.c, p: w.p }; }),
      turn: s.turn, acts: s.acts, far: s.far.slice(), over: s.over, reason: s.reason,
      ply: s.ply, last: s.last, seen: new Map(s.seen)
    };
  }

  // Position key for the repetition count.
  function keyOf(s) {
    var rec = s.opt.recycle;
    var ws = s.walls.map(function (w) { return (rec ? w.p : '') + w.o + w.r + ',' + w.c; }).sort().join(';');
    return s.pawns.map(function (q) { return q[0] + ',' + q[1]; }).join(';') + '|' + ws + '|' +
      s.left.join(',') + '|' + s.turn + '|' + s.acts + '|' + s.far.join(',');
  }

  function start(o) {
    var op = clean(o), pawns = [], left = [], far = [], p, s;
    if (!op) return null;
    for (p = 0; p < op.np; p++) {
      pawns.push(startPos(op, p));
      left.push(op.walls[p]);
      far.push(false);
    }
    s = { n: op.n, np: op.np, opt: Object.freeze(op), pawns: pawns, left: left, walls: [], turn: 0,
      acts: 1, far: far, over: null, reason: '', ply: 0, last: null, seen: new Map() };
    s.seen.set(keyOf(s), 1);
    return s;
  }

  // Legal step, wall or recycle move. Returns the new state or null.
  function next(s, code) {
    if (!s || s.over !== null || !Number.isInteger(code)) return null;
    var n = s.n, p = s.turn, t = copy(s), r, c, w, k, old, nw, won = false, race = s.opt.race, key, cnt;
    if (code === 900 || code < 200) {
      if (steps(s).indexOf(code) < 0) return null;
      if (code === 900) {
        won = true; // stepping off the far edge wins in race exit
      } else {
        r = Math.floor(code / n); c = code % n;
        t.pawns[p] = [r, c];
        if (race === 'round' && goalSide(n, p, r, c)) t.far[p] = true;
        won = race === 'round' ? t.far[p] && startSide(n, p, r, c) : race !== 'exit' && isGoal(s, p, r, c);
      }
    } else if (code < 800) {
      w = decode(n, code);
      if (!w || !canWall(s, code)) return null;
      t.walls.push({ o: w.o, r: w.r, c: w.c, p: p });
      t.left[p]--;
    } else {
      if (!s.opt.recycle || s.left[p] !== 0) return null;
      old = Math.floor(code / 1000); nw = code % 1000;
      k = findWall(s, p, old); w = decode(n, nw);
      if (k < 0 || !w || nw === old || !wallOk(s, w.o, w.r, w.c, k)) return null;
      t.walls[k] = { o: w.o, r: w.r, c: w.c, p: p };
    }
    t.ply = s.ply + 1;
    t.last = code;
    if (won) { t.over = p; t.reason = 'goal'; return t; }
    t.acts = s.acts - 1;
    if (!(t.acts > 0 && hasAction(t))) endTurn(t);
    if (t.over === null) {
      key = keyOf(t);
      cnt = (t.seen.get(key) || 0) + 1;
      t.seen.set(key, cnt);
      if (cnt >= 3) { t.over = 9; t.reason = 'repeat'; }
      else if (t.ply >= 200 * t.np) { t.over = 9; t.reason = 'long'; }
    }
    return t;
  }

  // Steps needed to finish, ignoring pawns. Round: rest of the trip. Exit: +1 for the step off.
  function dist(s, p) {
    var n = s.n, g = grid(s, -1, null), pw = s.pawns[p], d = bfs(g, [pw[0] * n + pw[1]]), best = Infinity, i, r, c, src = [], ds;
    if (s.opt.race === 'round' && !s.far[p]) {
      for (i = 0; i < n * n; i++) if (startSide(n, p, Math.floor(i / n), i % n)) src.push(i);
      ds = bfs(g, src);
      for (i = 0; i < n * n; i++) {
        r = Math.floor(i / n); c = i % n;
        if (d[i] >= 0 && ds[i] >= 0 && goalSide(n, p, r, c)) best = Math.min(best, d[i] + ds[i]);
      }
      return best;
    }
    for (i = 0; i < n * n; i++) {
      if (d[i] >= 0 && isGoal(s, p, Math.floor(i / n), i % n)) best = Math.min(best, d[i]);
    }
    return s.opt.race === 'exit' ? best + 1 : best;
  }

  // Standard names: column letter, row number from the bottom. Walls: lower-left square + h/v.
  function nm(n, code) {
    var w = decode(n, code), r, c;
    if (w) return String.fromCharCode(97 + w.c) + (n - w.r - 1) + w.o.toLowerCase();
    r = Math.floor(code / n); c = code % n;
    return String.fromCharCode(97 + c) + (n - r);
  }
  function name(s, code) {
    if (code === 900) return 'out';
    if (code >= 1000) return nm(s.n, Math.floor(code / 1000)) + '\u2192' + nm(s.n, code % 1000);
    return nm(s.n, code);
  }

  var api = {
    clean: clean,
    start: start,
    order: function (np) { return ORDER[np] ? ORDER[np].slice() : null; },
    steps: steps,
    canWall: canWall,
    moves: moves,
    next: next,
    dist: dist,
    isGoal: isGoal,
    name: name
  };
  (typeof self !== 'undefined' ? self : globalThis).QuoridorHouse = api;
})();
