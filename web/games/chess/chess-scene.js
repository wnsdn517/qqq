// Carved chess men on the lit table (chess.html, see stage-scene.js), seen at a slant that never changes during play. With 위에서 보기
// the page shows the flat stones of men-scene.js instead.
//
//   ChessScene.art                for Stage.mount. The state is the one of men-scene.js and also
//                                 from: [the squares that give check], mate: the king of the side that lost has fallen
//   ChessScene.hand(hand, mine)   the hand of men-scene.js, told which man a finger means where one stands before another; mine() -> the squares of men to take up
//   ChessScene.tall               [kind] -> how high it stands (kinds: pawn, knight, bishop, rook, queen, king)
// A man is a body turned on the wheel. The knight's head is a slab cut after its outline, the castle's wall and the king's cross are blocks set on.
// How he moves: lifted a little, carried, set down. One who is taken is struck, tips over and goes down into the stone.
(() => {
  'use strict';
  const N = 64, COLS = 64, MAX = 40, ROWS = 6, PITCH = 62, TAU = 2*Math.PI, PAWN = 0, KNIGHT = 1, BISHOP = 2, ROOK = 3, QUEEN = 4, KING = 5;
  const at = k => [((k & 7) - 3.5)*PITCH, ((k >> 3) - 3.5)*PITCH], cl = (u, a = 0, b = 1) => Math.max(a, Math.min(b, u)), sm = u => u*u*(3 - 2*u);

  // ---------- the shapes ----------
  // corners [radius, height, how round], from the middle of the foot out, up and back to the axis
  const PROFILE = [
    [[0, 0], [17.5, 0, .6], [17.5, 5, 1.8], [14.8, 6.7, .8], [14.8, 9.4, 1.3], [11.4, 10.5, .8], [6.6, 15, 8], [5.8, 21, 1], [10.6, 22.2, .5], [10.6, 24.5, 1], [6.2, 25.4, .6], ['ball', 33.2, 10]],
    [[0, 0], [20, 0, .6], [20, 5.4, 1.9], [17, 7.2, .8], [17, 10, 1.5], [0, 10.6]],
    [[0, 0], [19.5, 0, .6], [19.5, 5.2, 1.9], [16.6, 7, .8], [16.6, 10, 1.4], [13, 11.2, .8], [6.6, 20, 14], [5.8, 28.4, 1.2], [11.8, 30, .5], [11.8, 32.4, 1.1], [7.2, 33.6, .7], [12.4, 41.4, 6.5], [11, 47.9, 9], [3, 55.4, 2.6], [2.4, 56, .3], ['ball', 58.4, 3.3]],
    [[0, 0], [20, 0, .6], [20, 5.4, 1.9], [17, 7.2, .8], [17, 10.4, 1.4], [13.8, 11.6, .8], [11, 19, 14], [11, 27, 6], [16.4, 31.6, 1.2], [16.4, 40, .5], [11.2, 40, .5], [11.2, 37.5, .8], [0, 37.5]],
    [[0, 0], [21, 0, .6], [21, 5.8, 2], [18, 7.8, .8], [18, 11.2, 1.5], [14.2, 12.6, .8], [7.6, 24, 17], [6.8, 36, 1.4], [13.4, 38, .5], [13.4, 40.6, 1.1], [8.8, 41.8, .6], [10.4, 43.6, .8], [8.8, 45.4, .8], [10, 51, 10], [15.6, 61.6, 1], [12.6, 62.2, .6], [10.4, 59.6, 1.5], [3.8, 64.4, 3], ['ball', 67.4, 4]],
    [[0, 0], [21.5, 0, .6], [21.5, 6, 2], [18.4, 8, .8], [18.4, 11.6, 1.5], [14.6, 13, .8], [8, 26, 17], [7.2, 38, 1.4], [14, 40, .5], [14, 42.8, 1.1], [9.4, 44, .6], [11, 45.8, .8], [9.4, 47.6, .8], [10, 52, 9], [13.2, 60.4, 1], [13.2, 62, .7], [11.4, 62.8, .6], [10.6, 65.6, 4.5], [4.4, 69.4, 3], [3.8, 71, .8], [0, 71.2]],
  ];
  const FOOT = PROFILE.map(p => p[1][0]), TALL = [43.2, 57, 61.7, 48, 71.4, 87];
  // the knight's head from the side (x forward is to the left, height upwards): where it starts, then curves
  const HORSE = [[-12.8, 8], [-14, 13.5, -11.6, 18, -8, 21.8], [-5.4, 24.6, -4, 27.4, -4.8, 30.2], [-8.2, 29.6, -11.4, 26.8, -14.8, 25.8], [-17.4, 25.2, -20, 26.4, -21, 28.8], [-22, 31.4, -21.8, 33.8, -20.2, 35.8], [-17.8, 39, -14.8, 42.2, -12.8, 46.4], [-11.6, 49, -9.8, 51.2, -7.2, 52.6], [-6.8, 54.6, -6.2, 57, -5, 59.2], [-3, 57.4, -1.4, 55, -.6, 52.6], [6.4, 51.6, 12.4, 46.4, 15.2, 38.6], [18, 30.8, 17.6, 18, 15.8, 8]];
  const THICK = [[0, 8, 13], [11, 9, 11.5], [-9, 9, 11.5], [4, 20, 9.4], [13, 22, 7.6], [-4, 25, 8.2], [11, 36, 6.6], [-2, 38, 8.6], [-9, 41, 7.4], [-15.5, 32, 5.8], [-19, 30, 5.2], [-14, 28, 5.4], [-5, 51, 5.4], [-4.8, 57.4, 2.3], [5, 47, 5.6]];
  // what is cut into it: [how deep, how wide, then a curve]
  const CUTS = [[1, 1.7, -1.2, 51.4, 3, 47, 5.6, 42, 6.4, 36, 7.4, 29, 7.4, 20, 5.6, 11], [.8, 1.5, 1.4, 48.8, 6, 48.6, 9.4, 46.2, 12.2, 42], [.8, 1.5, 4.6, 44.4, 9, 43.6, 12.4, 40, 14.8, 35], [.8, 1.5, 6.2, 38.6, 10, 37.4, 13.4, 33.4, 15.8, 28], [.8, 1.5, 7, 32, 10.4, 30.8, 13.8, 26.8, 16, 21.4], [.8, 1.5, 7.2, 25.2, 10.2, 24, 13.2, 20, 15.6, 14.6],
    [.65, 1.6, -4.4, 30.6, -.4, 32, 1.6, 35.4, .8, 39.2, 0, 43, -3, 45.4, -6.4, 45.4], [.95, 1.2, -21, 30.2, -18.6, 30.9, -16.6, 30.5, -14.8, 29.3], [.8, 1.1, -12, 45, -10.6, 46.7, -8.2, 46.6, -6.6, 44.8], [.7, 1.1, -5.3, 56.6, -4.6, 54.4, -4, 53, -3.8, 51.4]], EYE = [-9.4, 43.3], NOSE = [-18.6, 33.6];

  // an outline with its corners rounded: every corner becomes a piece of a circle
  function soften(pts) {
    const out = [], put = (r, z) => { const p = out[out.length - 1]; if (!p || Math.hypot(p[0] - r, p[1] - z) > .02) out.push([r, z]); };
    pts.forEach(([r, z, f], i) => {
      if (r === 'ball') { const R = f, [r0, z0] = out[out.length - 1], a0 = Math.atan2(z0 - z, r0); for (let k = 1; k <= 11; k++) { const a = a0 + (Math.PI/2 - a0)*k/11; put(k === 11 ? 0 : R*Math.cos(a), z + R*Math.sin(a)); } return; }
      const a = out.length && pts[i - 1], c = pts[i + 1]; if (!f || !a || !c) return put(r, z);
      const cr = c[0] === 'ball' ? 0 : c[0], cz = c[1], ur = a[0] - r, uz = a[1] - z, vr = cr - r, vz = cz - z, lu = Math.hypot(ur, uz), lv = Math.hypot(vr, vz), half = Math.acos(cl((ur*vr + uz*vz)/(lu*lv), -1, 1))/2, t = Math.min(f/Math.tan(half), lu*.5, lv*.5), n = Math.max(2, Math.ceil((Math.PI - 2*half)/.42)), w = Math.sin(half), p = [r + ur/lu*t, z + uz/lu*t], q = [r + vr/lv*t, z + vz/lv*t];
      for (let k = 0; k <= n; k++) { const s = k/n, A = (1 - s)*(1 - s), M = 2*w*s*(1 - s), C = s*s, D = A + M + C; put((A*p[0] + M*r + C*q[0])/D, (A*p[1] + M*z + C*q[1])/D); }
    });
    const fine = [out[0]]; for (let i = 1; i < out.length; i++) { const [a, b] = out[i - 1], [c, d] = out[i], n = Math.ceil(Math.hypot(c - a, d - b)/6); for (let k = 1; k <= n; k++) fine.push([a + (c - a)*k/n, b + (d - b)*k/n]); } return fine;
  }
  const curve = (list, n = 9) => { const out = [list[0]]; for (const [a, b, c, d, e, f] of list.slice(1)) { const [x, z] = out[out.length - 1]; for (let k = 1; k <= n; k++) { const s = k/n, r = 1 - s; out.push([r*r*r*x + 3*r*r*s*a + 3*r*s*s*c + s*s*s*e, r*r*r*z + 3*r*r*s*b + 3*r*s*s*d + s*s*s*f]); } } return out; };

  const RZ = 190, WAYS = new Float32Array(120), STEPS = [.9, 1.7, 2.7, 4, 5.6, 7.6, 10, 13, 17, 22, 29]; let made = null, lathe = null, shadow = null;
  // forty ways to look out of a point of a surface, thickest around its normal
  for (let k = 0; k < 40; k++) { const u = (k + .5)/40, a = k*2.39996; WAYS.set([Math.sqrt(u)*Math.cos(a), Math.sqrt(u)*Math.sin(a), Math.sqrt(1 - u)], k*3); }
  // the turned bodies: the outline, and where it is filled, in rows of half a unit from the axis out
  const bodies = () => lathe ||= PROFILE.map(p => {
    const line = soften(p), fill = new Uint8Array(56*RZ);
    for (let j = 0; j < RZ; j++) { const z = (j + .5)*.5, cut = []; for (let i = 0; i < line.length; i++) { const [a, b] = line[i], [c, d] = line[(i + 1) % line.length]; if ((b > z) !== (d > z)) cut.push(a + (c - a)*(z - b)/(d - b)); } cut.push(0); cut.sort((a, b) => a - b); if (cut.length % 2) cut.shift(); for (let i = 0; i < 56; i++) { const r = (i + .5)*.5; let n = 0; for (const x of cut) if (x > r) n++; fill[j*56 + i] = n & 1; } }
    return { line, fill };
  });
  // their shadows: eight discs one over the other, each [radius, height, how far off the axis]
  const discs = () => shadow ||= bodies().flatMap(({ fill }, kind) => Array.from({ length: 8 }, (_, j) => {
    const z0 = TALL[kind]*j/8, z1 = TALL[kind]*(j + 1)/8; let r = 0, mid = 0; for (let y = Math.floor(z0*2); y < z1*2 && y < RZ; y++) for (let i = 55; i >= 0; i--) if (fill[y*56 + i]) { r = Math.max(r, (i + 1)*.5); break; }
    if (kind === KNIGHT && z1 > 12) { let a = 1e9, b = -1e9; for (const [x, z] of curve(HORSE)) if (z > z0 - 2 && z < z1 + 2) { a = Math.min(a, x); b = Math.max(b, x); } mid = (a + b)/2; r = Math.max(2, (b - a)*.5*.78); } if (kind === KING && z0 > 70) r = 5.4;
    return [Math.max(r, 1.5), (z0 + z1)/2, mid];
  }));

  function build() {
    if (made) return made;
    const V = [], I = [], parts = [];
    for (let kind = 0; kind < 6; kind++) {
      const first = I.length, { line, fill } = bodies()[kind]; let head = null;      // head: whether a point lies in the knight's
      const body = (x, y, z) => { const i = Math.sqrt(x*x + y*y)*2 | 0, j = z*2 | 0; return i < 56 && j < RZ && fill[j*56 + i] === 1; };
      // how much of the room a point sees: 1 all of it .. 0 none. The table takes away half of what it covers
      const open = (x, y, z, nx, ny, nz) => {
        const side = Math.abs(nz) < .9, l = side ? Math.sqrt(nx*nx + ny*ny) : Math.sqrt(ny*ny + nz*nz), ax = side ? -ny/l : 0, ay = side ? nx/l : -nz/l, az = side ? 0 : ny/l, bx = ny*az - nz*ay, by = nz*ax - nx*az, bz = nx*ay - ny*ax; let shut = 0;
        for (let k = 0; k < 120; k += 3) {
          const a = WAYS[k], b = WAYS[k + 1], c = WAYS[k + 2], dx = ax*a + bx*b + nx*c, dy = ay*a + by*b + ny*c, dz = az*a + bz*b + nz*c;
          for (let i = 0; i < 11; i++) { const s = STEPS[i], p = x + dx*s, q = y + dy*s, h = z + dz*s; if (h < 0) { shut += .5; break; } if (body(p, q, h) || head && head(p, q, h)) { shut += 1 - s/40; break; } }
        }
        return 1 - shut/40;
      };
      const corner = (x, y, z, shade, nx, ny, nz) => { V.push(x, y, z, shade, nx, ny, nz, 0); return V.length/8 - 1; };
      // in strips of eight, so that the card still holds the corners of the row before
      const grid = (rows, wide) => { for (let s = 0; s < wide; s += 8) for (let j = 0; j + 1 < rows.length; j++) if (rows[j].next !== false) for (let i = s; i < Math.min(wide, s + 8); i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1]; I.push(a, c, b, b, c, d); } };
      const later = [];

      if (kind === KNIGHT) later.push(() => horse(corner, open, f => head = f));
      if (kind === ROOK) { for (let k = 0; k < 6; k++) { const w = (k + .5)*TAU/6; block([4.4, 2.6, 4.4], 1, (x, y, z) => { const a = w - x/13.8, r = 13.8 + y; return [r*Math.cos(a), r*Math.sin(a), 43.6 + z, a - Math.PI/2]; }, corner, z => .72 + .28*cl((z - 40)/8)); } }
      if (kind === KING) { block([2.7, 2.6, 8.8], 1, (x, y, z) => [x*(1 + .30*Math.max(0, Math.abs(z) - 2.4)/6), y, 78.2 + z, 0], corner, z => cl((z - 69)/6, .5)); block([8.2, 2.6, 2.7], 1, (x, y, z) => [x, y, 79.8 + z*(1 + .30*Math.max(0, Math.abs(x) - 2.4)/6), 0], corner, () => 1); }

      // the body itself
      const wide = kind === QUEEN ? 64 : 40, points = kind === QUEEN ? 8 : 0, rows = [], turn = []; for (let i = 0; i + 1 < line.length; i++) { const [a, b] = line[i], [c, d] = line[i + 1], l = Math.hypot(c - a, d - b); turn.push([(d - b)/l, (a - c)/l]); }
      line.forEach(([r, z], j) => {
        const p = turn[j - 1] || turn[j], q = turn[j] || p, sharp = p[0]*q[0] + p[1]*q[1] < .55, wave = points ? 2.2*cl((z - 56)/5)*cl((r - 9.5)/2.5) : 0;
        const ring = ([nr, nz]) => { const l = Math.hypot(nr, nz) || 1, shade = z < .1 ? .5 : open(r + .02, 0, z, nr/l, 0, nz/l), row = []; for (let i = 0; i <= wide; i++) { const a = i/wide*TAU, up = wave*Math.cos(points*a), out = r + up*.45, side = wave ? points*wave*Math.sin(points*a)*(nz + .45*nr)/l/Math.max(r, 1) : 0, c = Math.cos(a), s = Math.sin(a), n = Math.hypot(1, side); row.push(corner(out*c, out*s, z + up, wave ? cl(shade + .1*Math.cos(points*a)) : shade, (nr/l*c - side*s)/n, (nr/l*s + side*c)/n, nz/l/n)); } rows.push(row); };
        if (sharp) { ring(p); rows[rows.length - 1].next = false; ring(q); } else ring([p[0] + q[0], p[1] + q[1]]);
      });
      grid(rows, wide); for (const f of later) f();
      parts.push([first, I.length - first]);
    }
    // a block with rounded edges, its corners put where place(x, y, z) -> [x, y, z, turned by] says
    function block([a, b, c], f, place, corner, shade) {
      const m = 3, round = [], up = [], rows = []; for (let q = 0; q < 4; q++) for (let s = 0; s < m; s++) round.push([(q + s/(m - 1))*Math.PI/2, q === 0 || q === 3 ? 1 : -1, q < 2 ? 1 : -1]); round.push(round[0]); for (const q of [-1, 0]) for (let s = 0; s < m; s++) up.push([(q + s/(m - 1))*Math.PI/2, q ? -1 : 1]);
      for (const [v, h] of up) rows.push(round.map(([u, sx, sy]) => { const n = [Math.cos(u)*Math.cos(v), Math.sin(u)*Math.cos(v), Math.sin(v)], [x, y, z, w] = place(sx*(a - f) + f*n[0], sy*(b - f) + f*n[1], h*(c - f) + f*n[2]), cs = Math.cos(w), sn = Math.sin(w); return corner(x, y, z, shade(z), n[0]*cs - n[1]*sn, n[0]*sn + n[1]*cs, n[2]); }));
      for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < round.length; i++) { const [p, q, r, s] = [rows[j][i], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]]; I.push(p, r, q, q, r, s); }
      const [lo, hi] = [rows[0], rows[rows.length - 1]], e = [0, m, 2*m, 3*m]; I.push(lo[e[0]], lo[e[1]], lo[e[2]], lo[e[0]], lo[e[2]], lo[e[3]], hi[e[0]], hi[e[2]], hi[e[1]], hi[e[0]], hi[e[3]], hi[e[2]]);
    }
    // the knight's head: a slab after the outline, as thick as THICK says, its edges rounded
    function horse(corner, open, is) {
      const line = curve(HORSE), n = line.length, SOFT = 6.4, CELL = 1.4, X0 = -24, Z0 = 6.5, W = Math.ceil(44/CELL), H = Math.ceil(54/CELL), net = [], tall = new Float32Array((W + 1)*(H + 1)), shade = new Float32Array(tall.length).fill(-1);
      const thick = (x, z) => { let a = 0, b = 0; for (const [p, q, w] of THICK) { const k = Math.exp(-((x - p)*(x - p) + (z - q)*(z - q))/64) + 1e-9; a += k*w; b += k; } return a/b; };
      for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {      // where the outline is nearest, how far off, and how high the slab is there
        const x = X0 + i*CELL, z = Z0 + j*CELL, q = { px: x, pz: z, x: 0, z: 0, nx: 0, nz: 0, d: 0 }; let best = 1e9, inn = false;
        for (let k = 0; k < n; k++) { const a = line[k], c = line[k + 1 < n ? k + 1 : 0], ex = c[0] - a[0], ez = c[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0])*ex + (z - a[1])*ez)/(ex*ex + ez*ez))), u = a[0] + ex*t, v = a[1] + ez*t, dd = (x - u)*(x - u) + (z - v)*(z - v); if (dd < best) { const l = Math.sqrt(ex*ex + ez*ez); best = dd; q.x = u; q.z = v; q.nx = -ez/l; q.nz = ex/l; } if ((a[1] > z) !== (c[1] > z) && x < ex*(z - a[1])/ez + a[0]) inn = !inn; }
        q.d = Math.sqrt(best)*(inn ? 1 : -1); net.push(q); tall[j*(W + 1) + i] = q.d <= 0 ? 0 : thick(x, z)*Math.sqrt(1 - Math.pow(1 - Math.min(1, q.d/SOFT), 2));
      }
      is((x, y, z) => { const i = (x - X0)/CELL + .5 | 0, j = (z - Z0)/CELL + .5 | 0; return i >= 0 && j >= 0 && i <= W && j <= H && Math.abs(y) < tall[j*(W + 1) + i]; });
      for (const s of [1, -1]) {
        const id = new Map(), node = k => {
          if (id.has(k)) return id.get(k); const q = net[k]; let v = [q.x, 0, q.z, q.nx, 0, q.nz];
          if (q.d > CELL*.3) { const gx = (tall[k + 1] - tall[k - 1])/(2*CELL), gz = (tall[k + W + 1] - tall[k - W - 1])/(2*CELL), l = Math.hypot(gx, 1, gz); v = [q.px, tall[k]*s, q.pz, -gx/l, s/l, -gz/l]; }
          if (shade[k] < 0) shade[k] = open(...v);      // the other side is its mirror
          const c = corner(v[0], v[1], v[2], shade[k], v[3], v[4], v[5]); id.set(k, c); return c;
        };
        for (let f = 0; f < W; f += 8) for (let j = 0; j < H; j++) for (let i = f; i < Math.min(W, f + 8); i++) { const a = j*(W + 1) + i, q = [a, a + 1, a + W + 1, a + W + 2]; if (!q.some(k => net[k].d > CELL*.3)) continue; const [p, r, t, u] = q.map(node); if (s > 0) I.push(p, r, t, r, u, t); else I.push(p, t, r, r, t, u); }
      }
    }
    return made = { at: new Float32Array(V), index: V.length/8 > 65535 ? new Uint32Array(I) : new Uint16Array(I), parts };
  }
  // the lines of the knight's head, white where the stone is cut away
  function atlas() {
    const c = document.createElement('canvas'), g = c.getContext('2d'), S = 512, X = x => (x + 28)/56*S, Y = z => (62 - z)/56*S; c.width = c.height = S; g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.lineCap = g.lineJoin = 'round';
    for (const [deep, wide, x, z, ...p] of CUTS) for (const [w, a] of [[2.1, .22], [1.5, .3], [1, .42], [.5, .6]]) { g.beginPath(); g.moveTo(X(x), Y(z)); for (let i = 0; i < p.length; i += 6) g.bezierCurveTo(X(p[i]), Y(p[i + 1]), X(p[i + 2]), Y(p[i + 3]), X(p[i + 4]), Y(p[i + 5])); g.lineWidth = wide*w*S/56; g.strokeStyle = `rgba(255,255,255,${(a*deep).toFixed(3)})`; g.stroke(); }
    for (const [[x, z], a, b, r] of [[EYE, 2.6, 1.7, -.35], [NOSE, 1.5, 1, -.7]]) for (const [w, q] of [[1.35, .3], [1, .55], [.7, .8]]) { g.beginPath(); g.ellipse(X(x), Y(z), a*w*S/56, b*w*S/56, r, 0, TAU); g.fillStyle = `rgba(255,255,255,${q})`; g.fill(); }
    g.beginPath(); g.ellipse(X(EYE[0]), Y(EYE[1]), 1.25*S/56, 1.05*S/56, 0, 0, TAU); g.fillStyle = 'rgba(0,0,0,.85)'; g.fill();
    return c;
  }

  // ---------- the shaders ----------
  const num = v => v.toFixed(3), DISCS = () => discs().map(d => `vec3(${d.map(num)})`).join();
  const both = () => `
const float PITCH = 62., TH = 28.52, NC = 8.;
/*GRID*/
float tone(vec2 id){ return mod(id.x + id.y, 2.) < .5 ? .16 : -.30; }
const vec3 DISC[48] = vec3[48](${DISCS()});      // the shadow of each kind as eight discs: radius, height, how far off the axis
// D(i, 0) = a man: x y z size | D(i, 1) = colour, glow, kind, how he is turned | D(i, 2) = how far he tips, which way, the edge he tips over, light on his rim | D(i, 4) = the colour of that light
// D(k, 3) = a tile: strength, rim, colour, dot (+2: a ring around a man to take) | D(i, 5) = up to four men who can stand between him and the lamp, -1 none
vec4 light(vec2 p){
  vec4 s = vec4(0, 0, 1, 1); vec2 dn = -uKey.xy/uKey.z; float base = slabSd(p) < 0. ? 0. : -SLAB; vec2 q = floor(p/PITCH + NC*.5);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = q + vec2(i, j); if (min(c.x, c.y) < 0. || max(c.x, c.y) > NC - 1.) continue; vec4 t = D(int(c.y*NC + c.x), 3); if (t.w > .01 && t.w < 1.5) { vec2 o = p - cellAt(c); s[t.z > .5 ? 1 : 0] += t.w*exp(-dot(o, o)/150.)*.2; } }
  for (int i = 0; i < ${MAX}; i++) {
    vec4 a = D(i, 0); if (a.w < .01) continue; vec2 l = p - a.xy; if (dot(l, l) > 24000.) continue;
    vec4 b = D(i, 1), c = D(i, 2); int k = int(b.z + .5)*8; float R = DISC[k].x*a.w, in1 = clamp(1. + a.z/36., 0., 1.), e = max(length(l) - R, 0.), up = max(a.z, 0.) - base;
    float li = b.y*in1*(exp(-e/7.)*.42 + exp(-e/30.)*.15)/(1. + up*.03); s.x += li*(1. - b.x)*.24; s.y += li*b.x*.03;
    s[D(i, 4).x > .5 ? 1 : 0] += c.w*in1*exp(-e/10.)*.42;
    vec2 f = vec2(cos(c.y), sin(c.y)); float ca = cos(c.x), sa = sin(c.x), dark = 0.; vec3 A = vec3(f*sa, ca), F = a.xyz + vec3(f*c.z*(1. - ca), c.z*sa)*a.w, B = vec3(cos(b.w), sin(b.w), 0.);
    for (int j = 0; j < 8; j++) { vec3 g = DISC[k + j], o = F + (A*g.y + B*g.z)*a.w; if (o.z < 0.) continue; float h = o.z - base, w = 1.2 + h*.15; dark = max(dark, smoothstep(w, -w, length(p - o.xy - dn*h) - g.x*a.w)); }
    s.z *= 1. - .93*dark; s.w *= 1. - .62*exp(-e/5.)*exp(-up/14.)*in1;
  }
  return s;
}
`;
  const view = `
void pieces(vec3 ro, vec3 rd, inout Hit h){}
// the light a tile bears: a dot to go to, a ring round a man to take
float sign3(vec4 t, float d){ return t.w > 1.5 ? (t.w - 2.)*(1. - smoothstep(1., 2.1, abs(d - 26.2)))*mix(.8, 1.1, uDark) : t.w > .01 ? t.w*smoothstep(7.6, 6., d)*mix(.62, .85, uDark) : 0.; }
vec3 top(vec3 P, vec3 rd, int m, vec3 N){
  vec2 id = clamp(floor(P.xy/PITCH + NC*.5), 0., NC - 1.); vec4 t = D(int(id.y*NC + id.x), 3); vec3 c = uPal[t.z > .5 ? 1 : 0], col = stone(P, rd, m, N, shine(P.xy), t, c);
  if (m == 11 || m == 12) {                                 // marble: cream and slate, every slab cut from another place, with a few faint veins
    float lt = m == 11 && mod(id.x + id.y, 2.) < .5 ? 1. : 0.; vec2 q = P.xy*.020 + id*5.3; float v = abs(noise(q + .8*noise(q*2.1)) - .5), vein = smoothstep(.045, .0, v)*.8 + smoothstep(.14, .0, v)*.2;
    vec3 tint = mix(mix(vec3(.93, .96, 1.02), vec3(.74, .80, .92), uDark), mix(vec3(1.03, 1.0, .95), vec3(1.20, 1.08, .92), uDark), lt); col = mix(col, dot(col, vec3(.30, .45, .25))*tint, .72)*(1. + vein*mix(.10, -.10, lt)); }
  return m == 11 ? mark(col, c, sign3(t, length(P.xy - cellAt(id)))) : col;
}
vec3 shade(vec3 ro, vec3 rd, Hit h){ return top(ro + rd*h.t, rd, h.m, h.n); }
vec3 air(vec3 ro, vec3 rd, float T){ if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.; return vec3(0.); }
`;
  const mesh = {
    vert: `
void pose(int i, vec3 p, vec3 n, out vec3 P, out vec3 N, out mat3 M){
  vec4 a = D(i, 0), b = D(i, 1), c = D(i, 2); float cy = cos(b.w), sy = sin(b.w), ca = cos(c.x), sa = sin(c.x); vec2 f = vec2(cos(c.y), sin(c.y)), g = vec2(-f.y, f.x);
  // tipping takes the axis over towards f, about the edge of the foot on that side
  mat3 T = mat3(vec3(f.x*f*ca + g.x*g, -f.x*sa), vec3(f.y*f*ca + g.y*g, -f.y*sa), vec3(f*sa, ca)); M = T*mat3(cy, sy, 0., -sy, cy, 0., 0., 0., 1.); vec3 v = vec3(f*c.z, 0.);
  P = a.xyz + (M*p - T*v + v)*a.w; N = M*n;
}`,
    frag: `
uniform sampler2D uAtlas;
float cut(vec2 p){ return texture(uAtlas, vec2((p.x + 28.)/56., (62. - p.y)/56.)).r; }
// what stands between a point of man i and the lamp
float lit(int i, vec3 P){
  vec4 near4 = D(i, 5); vec2 k = uKey.xy/uKey.z; float s = 1.;
  for (int n = 0; n < 4; n++) { int j = int(near4[n]); if (j < 0) break; vec4 a = D(j, 0), b = D(j, 1), c = D(j, 2); if (c.x > .5) continue; vec2 l = P.xy - a.xy; int m = int(b.z + .5)*8; float dark = 0.; vec2 B = vec2(cos(b.w), sin(b.w));
    for (int q = 0; q < 8; q++) { vec3 g = DISC[m + q]; float up = g.y + a.z - P.z; if (up < -3.) continue; float w = 1.4 + max(up, 0.)*.14; dark = max(dark, smoothstep(w, -w, length(l + k*up - B*g.z) - g.x*a.w)); } s *= 1. - .9*dark; }
  return s;
}
// the room as a polished stone shows it: the lamp a square window, the dim air over it, the board under it
vec3 mirror(vec3 P, vec3 R, float s){
  vec3 k = uKey, u = normalize(vec3(-k.y, k.x, 0.)), v = cross(k, u), sky = amb()*mix(.35, 1.5, smoothstep(-.15, .95, R.z)); float c = dot(R, k);
  if (R.z < 0.) { vec4 L = lm(P.xy + R.xy*min(P.z/max(-R.z, .06), 140.)); sky = mix(sky, cTile*(amb()*1.1*L.w + cLamp*.8*L.z) + (uPal[0]*L.x + uPal[1]*L.y)*mix(.4, 1.4, uDark), smoothstep(0., -.12, R.z)); }
  if (c > .05) { vec2 w = abs(vec2(dot(R, u), dot(R, v))/c); sky += cLamp*s*mix(6., 15., uDark)*(1. - smoothstep(.22, .30, max(w.x, w.y))); }
  // and a narrow lit doorway across the room
  vec3 k2 = normalize(vec3(-uKey.xy*1.5, uKey.z*.62)), u2 = normalize(vec3(-k2.y, k2.x, 0.)), v2 = cross(k2, u2); float c2 = dot(R, k2);
  if (c2 > .05) { vec2 w = abs(vec2(dot(R, u2), dot(R, v2))/c2); sky += vec3(.82, .9, 1.)*uLamp*mix(1.6, 4.4, uDark)*(1. - smoothstep(.05, .12, w.x))*(1. - smoothstep(.42, .62, w.y)); }
  return sky;
}
vec3 body(int i, vec3 q, float ao, mat3 M, vec3 P, vec3 N, vec3 ro, vec3 rd){
  vec4 b = D(i, 1), c = D(i, 2), e = D(i, 4); bool one = b.x < .5; int k = int(b.z + .5); float t = length(P - ro), px = t/uF, dent = 0.;
  if (k == 1 && q.z > 10.) {                                  // the lines of the horse
    float side = dot(N, M[1]), w = max(.42, px*.8); vec2 g = vec2(cut(q.xz + vec2(w, 0)) - cut(q.xz - vec2(w, 0)), cut(q.xz + vec2(0, w)) - cut(q.xz - vec2(0, w)))/(2.*w); dent = cut(q.xz)*smoothstep(.15, .5, abs(side));
    N = normalize(N + (M[0]*g.x + M[2]*g.y)*.95*smoothstep(.1, .6, abs(side)));
  } else if (k == 2 && q.z > 34.) {                           // the slit in the bishop's hat
    vec3 h = normalize(vec3(-.66, 0., .75)); float s = dot(q - vec3(3.2, 0., 45.4), h), w = 1.35; dent = smoothstep(w + px*.6, w*.45, abs(s))*smoothstep(-3.4, -1.6, q.x); N = normalize(mix(N, M*h*-sign(s), dent*.55));
  }
  float n = noise(q.xz*.21 + q.y*.13 + b.x*7.)*.6 + noise(q.yz*.55 + q.x*.4)*.4, vein = smoothstep(.055, .0, abs(n - .5))*.10;
  vec3 V = -rd, s1 = one ? uPal[0]*(uPal[0]*.62 + .30)*mix(.95, 1.05, uDark) : uPal[1]*mix(1., .74, uDark), base = s1*(.93 + .14*n)*(1. - .72*dent) + vein*mix(vec3(.10, .12, .16), vec3(.28, .31, .36), uDark);
  float s = lit(i, P), lamp = max(dot(N, uKey), 0.)*s; vec4 L = lm(P.xy); vec3 sky = amb(), low = cTile*(sky*.55 + cLamp*.40*L.z) + (uPal[0]*L.x + uPal[1]*L.y)*mix(.35, 1.2, uDark)*exp(-max(P.z, 0.)/16.);
  float shut = ao*ao*(1.5 - .5*ao);
  vec3 col = base*(mix(low, sky*1.1, N.z*.5 + .5)*shut + cLamp*1.25*lamp*mix(.35, 1., ao));
  if (one) col += base*.10*b.y*uDark*shut;         // the blue ones carry a little light of their own
  float nv = max(dot(N, V), 0.); vec3 R = reflect(rd, N); col += mirror(P + N*.3, R, s)*(.036 + .9*pow(1. - nv, 5.))*mix(.3, 1., ao)*(1. - .8*dent);
  col += vec3(.80, .88, 1.)*pow(1. - nv, 3.5)*max(dot(N, normalize(vec3(-uKey.xy, .25))), 0.)*mix(.10, .34, uDark)*ao;      // a faint light from behind draws his edge
  col *= mix(1., mix(.38, 1., clamp(b.y, 0., 1.)), .88);
  col += (uPal[e.x > .5 ? 1 : 0]*mix(.9, 1.5, uDark) + .05)*c.w*(pow(1. - nv, 2.)*1.1 + smoothstep(9., 0., q.z)*.30)*shut;      // chosen, or in check: his edge lights up
  // a light on the board shines through whoever stands before it
  float z = -ro.z/rd.z; vec3 F = ro + rd*z; vec2 id = floor(F.xy/PITCH + NC*.5); if (min(id.x, id.y) >= 0. && max(id.x, id.y) < NC) { vec4 m = D(int(id.y*NC + id.x), 3); vec2 o = cellAt(id); if (m.w > .01 && distance(o, D(i, 0).xy) > PITCH*.5) col = mark(col, uPal[m.z > .5 ? 1 : 0], sign3(m, length(F.xy - o))*.75); }
  return col;
}`,
    build, list(d, put) { for (let i = 0; i < MAX; i++) if (d[i*4 + 3] >= .01) put(Math.round(d[(COLS + i)*4 + 2]), i); },
  };

  // ---------- the men ----------
  const all = [], tile = Array.from({ length: N }, () => ({ a: 0, rim: 0, c: 0, dot: 0, ring: 0, want: 0, wrim: 0, wdot: 0, wait: 0, glint: 0, gc: 0 }));
  let st = null, markT = 0, winT = 0;
  const colour = v => v & 1, kind = v => v >> 1, same = (a, b) => a === b || !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
  function born(v, x, y) { let m = all.find(q => q.cell < 0 && !q.out); if (!m) { if (all.length >= MAX) return null; all.push(m = {}); } return Object.assign(m, { c: colour(v), k: kind(v), cell: -1, x, y, z: 0, s: 0, tip: 0, way: 0, edge: 0, spin: 0, up: 0, rim: 0, rc: 0, glow: 1, go: null, come: null, out: null, warp: null, fall: null, nod: null, hop: 0 }); }
  const gone = (m, out) => { m.cell = -1; m.go = m.come = m.warp = m.fall = m.nod = null; m.hop = 0; m.out = { x: m.x, y: m.y, ...out }; };
  // the way a man falls who is struck towards `way`: where the fewest others stand, not away from the reader, who would hardly see it, and not over the edge of the board. free: nobody strikes him, any way will do
  function room(x, y, way, len, not, free) {
    let best = null; for (let i = 0; i < (free ? 16 : 9); i++) {
      const d = (i + 1 >> 1)*(i & 1 ? .4 : -.4), a = way + d, c = Math.cos(a), s = Math.sin(a), up = st?.flip ? s : -s; let bad = Math.abs(d)*(free ? .08 : .32) + .7*Math.max(0, up) + .03*Math.max(0, Math.abs(x + c*len) - 258, Math.abs(y + s*len) - 258) + (free ? .3*s*s*s*s : 0);
      for (const q of all) if (q.cell >= 0 && !not.includes(q)) { const [u, v] = at(q.cell), dx = u - x, dy = v - y, far = Math.hypot(dx, dy); if (far < 5 || far > len + 22) continue; bad += Math.max(0, 1 - Math.abs(Math.atan2(dy*c - dx*s, dx*c + dy*s))/.62)*(1.25 - far/(len + 22)); }
      if (!best || bad < best.bad) best = { a, bad };
    } return best.a;
  }
  // a man carried by hand. q: the time since he was taken up (ms) -> [how far along, how high, how he leans: + forward]
  function carry(d, how, reach) {
    if (how === 'drop') return { dur: 130, hit: 40, pos: q => { const u = cl(q/130); return [1 - (1 - u)*(1 - u), 0, 0]; } };
    if (how === 'jump') {
      const dur = 430 + (reach ? 40 : 0), e = u => { const v = cl((u - .05)/.9); return v < .5 ? 2*v*v : 1 - 2*(1 - v)*(1 - v); }; let hit = 0; if (reach) while (hit < dur && (1 - e(hit/dur))*d > reach*.7) hit += 4;
      return { dur, hit, pos: q => { const u = cl(q/dur); return [e(u), 50*Math.pow(Math.sin(Math.PI*Math.pow(u, .92)), .9), -.17*Math.sin(TAU*Math.pow(u, .95))*(1 - u*.35)]; } };
    }
    if (!reach) { const dur = 270 + Math.min(270, d*.62); return { dur, hit: 0, pos: q => { const u = cl(q/dur), v = cl((u - .07)/.84); return [1 - Math.pow(1 - Math.pow(v, 1.7), 2.5), 9*sm(cl(u/.2))*(1 - sm(cl((u - .74)/.26))), -.085*Math.sin(TAU*Math.pow(v, .8))]; } }; }
    // he takes something: a breath back, a quick stroke, a moment where they meet, then he settles on the square
    const A = 130, B = 120 + Math.min(130, d*.32), C = 50, E = 270, back = 5/d, far = Math.max(.12, 1 - reach/d);
    return { dur: A + B + C + E, hit: A + B, pos: q => {
      if (q < A) { const u = sm(cl(q/A)); return [-back*u, 11*u, -.13*u]; }
      if (q < A + B) { const u = (q - A)/B; return [-back + (far + back)*Math.pow(u, 1.55), 11 - 3*u, -.13 + .33*Math.pow(u, 1.2)]; }
      if (q < A + B + C) { const u = (q - A - B)/C; return [far + .02*u, 8, .20]; }
      const u = cl((q - A - B - C)/E), w = sm(u); return [far + .02 + (1 - far - .02)*(1 - Math.pow(1 - u, 2.2)), 8*(1 - sm(cl((u - .3)/.7))), .20*(1 - w) - .05*Math.sin(Math.PI*u)*u]; } };
  }
  function follows(prev, g, L) { const [f, t] = L.path, w = prev.b.slice(); if (w[f] < 0 || g.b[t] < 0 || colour(w[f]) !== colour(g.b[t])) return false; for (const [k] of L.takes || []) w[k] = -1; w[t] = g.b[t]; w[f] = -1; if (L.also) { w[L.also[1]] = w[L.also[0]]; w[L.also[0]] = -1; } return same(w, g.b); }
  function apply(g, calm, t) {
    const S = StageScene, prev = st, L = g.last, fast = !!g.fast && !S.still, moved = !prev || !same(prev.b, g.b); st = g; let end = t;
    const by = new Map(all.filter(m => m.cell >= 0).map(m => [m.cell, m])), whose = L ? colour(g.b[L.path[1]] ?? 0) : 0;
    if (moved && !g.mate) for (const m of all) if (m.fall) { m.fall = null; m.rise = true; }
    const one = moved && prev && L && !calm && !fast && !S.still && by.has(L.path[0]) && follows(prev, g, L);
    if (one) {
      const [from, to] = L.path, v = g.b[to], m = by.get(from), held = prev.drag && prev.drag.s === from, [x, y] = at(to), [ox, oy] = at(from), d = Math.max(1, Math.hypot(x - m.x, y - m.y)), way = held ? Math.atan2(y - oy, x - ox) : Math.atan2(y - m.y, x - m.x), took = L.takes?.[0], foe = took && by.get(took[0]), meet = foe && took[0] === to ? (FOOT[m.k] + FOOT[foe.k])*.92 : 0, c = carry(d, held ? 'drop' : L.jump ? 'jump' : '', meet);
      m.cell = to; m.come = m.warp = m.nod = null; m.go = { ...c, t0: t, fx: m.x, fy: m.y, fz: m.z, x, y, way: Math.atan2(y - m.y, x - m.x), knock: meet > 0 }; end = t + c.dur;
      if (foe) { const w = meet ? way : Math.atan2(at(took[0])[1] - y, at(took[0])[0] - x); gone(foe, { kind: 'struck', t0: meet ? t + c.hit : end - 60, way: room(foe.x, foe.y, w, TALL[foe.k]*.75, [m]), hard: meet > 0 }); }
      if (L.also) { const r = by.get(L.also[0]); if (r) { const [u, w] = at(L.also[1]); r.cell = L.also[1]; r.warp = { t0: t + 60, dur: 620, x: u, y: w, k: r.k }; end = Math.max(end, t + 680); } }
      if (kind(v) !== m.k) { m.warp = { t0: end + 30, dur: 640, x, y, k: kind(v), grand: true }; end += 520; }
    } else if (moved) {
      const need = new Map(); for (let k = 0; k < N; k++) if (g.b[k] >= 0) need.set(k, g.b[k]); const free = [], first = !prev || !all.some(m => m.cell >= 0);
      for (const m of all) if (m.cell >= 0) { const v = need.get(m.cell); if (v !== undefined && kind(v) === m.k && colour(v) === m.c && !m.warp) { need.delete(m.cell); if (m.go) { const [x, y] = at(m.cell); m.go = { ...carry(1, 'drop'), t0: t, fx: m.x, fy: m.y, fz: m.z, x, y, way: 0, quiet: true }; } } else free.push(m); }
      for (const [k, v] of need) {
        const [x, y] = at(k); let best = -1; if (!calm) free.forEach((m, i) => { if (m.c === colour(v) && m.k === kind(v) && !m.warp && (best < 0 || Math.hypot(m.x - x, m.y - y) < Math.hypot(free[best].x - x, free[best].y - y))) best = i; });
        if (best >= 0) { const m = free.splice(best, 1)[0], d = Math.max(1, Math.hypot(m.x - x, m.y - y)); m.come = null; m.cell = k; if (S.still) { m.x = x; m.y = y; m.z = 0; m.go = null; } else { const c = carry(d, fast ? 'drop' : ''); m.go = { ...c, t0: t, fx: m.x, fy: m.y, fz: m.z, x, y, way: Math.atan2(y - m.y, x - m.x), quiet: true }; } }
        else { const m = born(v, x, y); if (!m) continue; m.cell = k; if (S.still || fast) m.s = 1; else { const rank = colour(v) ? k >> 3 : 7 - (k >> 3); m.come = { t0: t + (calm || first ? 120 + (rank > 3 ? 7 - rank : rank)*150 + Math.abs((k & 7) - 3.5)*42 : 0), dur: calm || first ? 620 : 320 }; } }
      }
      for (const m of free) { if (fast) { m.cell = -1; m.s = 0; m.go = m.come = m.warp = m.fall = m.nod = null; } else gone(m, { kind: 'sink', t0: t }); }
    }
    if (moved) markT = end;
    // the check: a light runs over the board from who gives it to the king
    warned = g.warn >= 0 && g.win == null; const king = g.warn >= 0 ? all.find(m => m.cell === g.warn) : null;
    if (one && king) for (const a of g.from || []) {
      const [r0, c0, r1, c1] = [a >> 3, a & 7, g.warn >> 3, g.warn & 7], n = Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0)), line = r0 === r1 || c0 === c1 || Math.abs(r1 - r0) === Math.abs(c1 - c0), run = []; if (line) for (let i = 0; i <= n; i++) run.push((r0 + Math.sign(r1 - r0)*i)*8 + c0 + Math.sign(c1 - c0)*i); else run.push(a, g.warn);
      run.forEach((k, i) => { const q = tile[k]; q.run = end - 40 + i*(line ? 46 : 130); q.gc = 1 - king.c; }); const [ax, ay] = at(a); king.nod = { t0: end - 20 + run.length*(line ? 46 : 130), way: Math.atan2(king.y - ay, king.x - ax) }; markT = Math.max(markT, king.nod.t0);
    }
    if (g.win === 0 || g.win === 1) {
      if (!prev || prev.win !== g.win) {
        winT = one ? markT + 260 : end; const cx = king ? king.x : 0, cy = king ? king.y : 0;
        for (const m of all) m.hop = m.cell >= 0 && m.c === g.win && one ? winT + 420 + Math.hypot(m.x - cx, m.y - cy)*1.5 : 0;
        if (king && g.mate) lay(king, one ? winT - 120 : t - 5000, (g.from || [])[0]);
      } else if (king && g.mate && !king.fall) lay(king, t - 5000, (g.from || [])[0]);
    } else winT = 0;
    if (g.quit === 0 || g.quit === 1) { const k = all.find(m => m.cell >= 0 && m.c === g.quit && m.k === KING); if (k && !k.fall) lay(k, prev && prev.quit == null && !calm ? t + 120 : t - 5000, -1); }      // given up: the king is laid down
    const lead = new Set(g.able || []);
    for (const m of all) { const c = m.cell, on = c >= 0; m.wup = on && c === g.sel ? 1 : 0; m.wrim = on && c === g.warn ? g.mate ? 0 : .7 : on && c === g.sel ? .8 : on && lead.has(c) ? .4 : 0; m.rc = on && c === g.warn ? 1 - m.c : m.c; }
    const put = (k, a, rim, c) => { if (k == null || k < 0) return; const q = tile[k]; q.want = a; q.wrim = rim; q.c = c; }; for (const q of tile) { q.want = q.wrim = 0; q.wdot = 0; q.wait = one ? markT + 60 : 0; }
    if (L) L.path.forEach((k, i) => put(k, i ? .13 : .06, i ? 1 : .5, whose)); if (g.warn >= 0) put(g.warn, .20, 1.9, 1 - (king ? king.c : 0)); if (g.sel >= 0) put(g.sel, .14, 1.6, g.turn);
    for (const k of g.dots || []) { const q = tile[k]; q.wdot = k === g.hot ? 0 : 1; q.ring = 0; q.dc = g.turn; } for (const k of g.hits || []) { const q = tile[k]; q.wdot = 1; q.ring = 1; q.dc = g.turn; }
    if (g.hot >= 0) put(g.hot, .2, 2, g.turn);
  }
  // the king falls: away from who took the game, over where there is room, or against the man beside him
  function lay(m, t0, from) {
    const [ax, ay] = from >= 0 ? at(from) : [0, 0], [x, y] = at(m.cell), len = TALL[KING], way = room(x, y, Math.atan2(y - ay, x - ax), len + 10, [m], true); let rest = 1.68;
    for (const q of all) if (q.cell >= 0 && q !== m) { const [u, v] = at(q.cell), dx = u - x, dy = v - y, off = Math.abs(dy*Math.cos(way) - dx*Math.sin(way)), gap = dx*Math.cos(way) + dy*Math.sin(way) - FOOT[KING], r = FOOT[q.k], h = TALL[q.k]*.86; if (gap > 0 && off < r*.75 + 9 && gap - r < len) rest = Math.min(rest, Math.hypot(gap - r*.5, h) < len ? Math.atan2(gap - r*.5, h) : Math.asin(cl((gap - r)/len))); }
    m.fall = { t0, way, rest: Math.max(.35, rest), dur: 1150 }; m.go = m.come = m.warp = m.nod = null; m.x = x; m.y = y; m.z = 0;
  }
  function step(t, dt, S) {
    let busy = false; const go = (v, to, ms = 80) => { const d = to - v; if (Math.abs(d) < .004) return to; busy = true; return S.still ? to : v + d*(1 - Math.exp(-dt/ms)); };
    for (const m of all) {
      if (m.cell < 0 && !m.out) continue; const deep = TALL[m.k] + 3;
      if (m.out) {
        const o = m.out, v = (t - o.t0)/(o.kind === 'sink' ? 260 : 520); busy = true;
        if (v >= 1 || S.still) { m.out = null; m.s = 0; m.z = m.tip = 0; continue; }
        if (v > 0) {
          if (!o.asked) { o.asked = true; S.ontake?.(o.x, o.y); }      // its sign flies off to who took it (stage.js)
          if (o.kind === 'sink') m.z = -deep*v*v;
          else {      // struck: pushed off, tipping over the far edge of his foot, and down into the stone
            if (!o.said) { o.said = true; if (o.hard) S.onland?.('hit', 0); } const p = 1 - (1 - v)*(1 - v); m.way = o.way; m.edge = FOOT[m.k]; m.tip = 1.36*Math.pow(v, 1.35); m.x = o.x + Math.cos(o.way)*17*p; m.y = o.y + Math.sin(o.way)*17*p; m.z = -(2*FOOT[m.k] + 8)*Math.pow(cl((v - .30)/.70), 1.6); m.glow = 1 - .8*v;
            if (v > .5 && !o.down) { o.down = true; S.onland?.('tray', 0); }
          }
        } m.rim = go(m.rim, 0, 60); continue;
      }
      if (m.come) {
        const u = cl((t - m.come.t0)/m.come.dur), e = 1 - Math.pow(1 - u, 3); busy = true; m.s = t < m.come.t0 ? 0 : 1; m.z = -deep*(1 - e); m.spin = (1 - e)*1.1; if (u >= 1 || S.still) { m.come = null; m.z = m.spin = 0; m.s = 1; }
      } else if (m.go) {
        const g = m.go, q = t - g.t0, [a, z, lean] = g.pos(Math.max(0, q)); busy = true; m.s = 1; m.x = g.fx + (g.x - g.fx)*a; m.y = g.fy + (g.y - g.fy)*a; m.z = z + g.fz*(1 - cl(q/140)); m.way = g.way; m.tip = lean; m.edge = 0; m.up = 0;
        if (q >= g.dur || S.still) { m.go = null; m.x = g.x; m.y = g.y; m.z = m.tip = 0; if (!g.quiet) { S.ring({ x: m.x, y: m.y, c: m.c, size: PITCH*(g.knock ? 3.4 : 2.4), amp: g.knock ? .6 : .36, dur: 760 }); S.onland?.('put', m.cell); } }
      } else if (m.warp) {      // down into the stone and up again: castling, and a pawn that becomes more
        const w = m.warp, v = (t - w.t0)/w.dur; busy = true; if (v > 0) { if (v < .4) m.z = -deep*Math.pow(v/.4, 2); else { if (!w.said) { w.said = true; m.x = w.x; m.y = w.y; m.k = w.k; S.ring({ x: m.x, y: m.y, c: m.c, size: PITCH*(w.grand ? 5 : 2.6), amp: w.grand ? .9 : .4, dur: w.grand ? 1200 : 760 }); S.onland?.(w.grand ? 'orb' : 'put', 0); } const e = 1 - Math.pow(1 - (v - .4)/.6, 3); m.z = -(TALL[m.k] + 3)*(1 - e); m.spin = (1 - e)*(w.grand ? 2.6 : 1.1); } }
        if (v >= 1 || S.still) { Object.assign(m, { x: w.x, y: w.y, k: w.k, z: 0, spin: 0, warp: null }); }
      } else if (m.fall) {
        const f = m.fall, v = (t - f.t0)/f.dur; m.way = f.way; m.edge = FOOT[m.k]*.96; m.s = 1; m.z = 0; if (v < 1) busy = true;
        if (v >= 1 || S.still) m.tip = f.rest; else if (v > 0) { const u = v/.66; if (u < 1) m.tip = f.rest*Math.pow(u, 2.5); else { if (!f.said) { f.said = true; S.onland?.('stone', 0); S.ring({ x: m.x + Math.cos(f.way)*44, y: m.y + Math.sin(f.way)*44, c: 1 - m.c, size: PITCH*3.6, amp: .5, dur: 1000 }); } const w = (v - .66)/.34; m.tip = f.rest - .13*Math.sin(Math.PI*cl(w/.62))*(w < .62 ? 1 : 0) - .035*Math.sin(Math.PI*cl((w - .62)/.38)); m.spin = .22*Math.sin(w*9)*(1 - w)*(1 - w); } }
      } else {
        const drag = st?.drag && st.drag.s === m.cell ? st.drag : null, [x, y] = at(m.cell); m.s = go(m.s, 1); m.up = go(m.up, drag ? 1.35 : m.wup || 0); const px = m.x; m.x = go(m.x, drag ? drag.x : x, drag ? 26 : 80); m.y = go(m.y, drag ? drag.y : y, drag ? 26 : 80); m.z = m.up*9;
        if (m.nod && t >= m.nod.t0) { const v = (t - m.nod.t0)/620; busy = true; if (v >= 1 || S.still) { m.nod = null; m.tip = 0; } else { m.way = m.nod.way; m.edge = FOOT[m.k]; m.tip = Math.abs(.17*Math.sin(v*Math.PI*2.4)*Math.pow(1 - v, 1.6)); } }
        else { if (m.nod) busy = true; if (drag) { m.way = 0; m.edge = 0; m.tip = go(m.tip, cl((m.x - px)*.03, -.2, .2), 70); } else m.tip = go(m.tip, 0, m.rise ? 150 : 90); if (!m.tip) m.rise = false; }
        if (m.hop) { const v = (t - m.hop)/460; busy = true; if (v >= 1 || S.still) m.hop = 0; else if (v > 0) m.z += Math.sin(Math.PI*v)*8; }
      }
      const w = st?.win, on = winT && t >= winT; if (winT && !on) busy = true; m.glow = go(m.glow, st?.quit === m.c ? .4 : !on ? 1 : w === m.c ? 1.5 : .2, 300); m.rim = go(m.rim, t < markT ? 0 : m.wrim || 0, 90); if (m.wrim && t < markT) busy = true;
    }
    for (const q of tile) {
      const late = t < q.wait, soon = late && q.want > .15 ? 0 : 1; if (late) busy = true; q.a = go(q.a, q.want*soon, 110); q.rim = go(q.rim, q.wrim*soon, 110); q.dot = go(q.dot, late ? 0 : q.wdot, 90); if (q.dot > .01 && (q.wdot || !q.want) && q.dc !== undefined) q.c = q.dc;
      q.glint = 0; if (q.run) { const v = (t - q.run)/620; busy = true; if (v >= 1 || S.still) q.run = 0; else if (v > 0) q.glint = v < .18 ? sm(v/.18) : Math.pow(1 - (v - .18)/.82, 1.8); }
    }
    return busy;
  }
  function fill(data, t, key) {
    data.fill(0); let top = 1; const back = st?.flip ? Math.PI : 0, kl = Math.hypot(key[0], key[1]), kx = key[0]/kl, ky = key[1]/kl, len = kl/key[2]*TALL[KING] + 40;
    all.forEach((m, i) => {
      if (m.s < .01 || (m.cell < 0 && !m.out)) return; data.set([m.x, m.y, m.z, m.s], i*4); data.set([m.c, m.glow, m.k, back + (m.spin || 0) + (m.k === KNIGHT ? .42 : m.k === BISHOP ? .5 : 0)], (COLS + i)*4); data.set([m.tip, m.way, m.edge, m.rim], (2*COLS + i)*4); data.set([m.rc, 0, 0, 0], (4*COLS + i)*4); top = Math.max(top, m.z + TALL[m.k] + 2);
      const n = []; all.forEach((q, j) => { if (j === i || q.s < .01 || (q.cell < 0 && !q.out)) return; const dx = q.x - m.x, dy = q.y - m.y, along = dx*kx + dy*ky, off = Math.abs(dx*ky - dy*kx); if (along > -12 && along < len && off < 44) n.push([along + off*.7, j]); }); n.sort((a, b) => a[0] - b[0]); for (let q = 0; q < 4; q++) data[(5*COLS + i)*4 + q] = q < n.length ? n[q][1] : -1;
    });
    tile.forEach((q, k) => { const g = q.glint; data.set([Math.min(.6, q.a + g*.34), q.rim + g*2.2, g > .3 ? q.gc : q.c, q.dot > .01 ? q.dot + 2*q.ring : 0], (3*COLS + k)*4); });
    return top;
  }
  // where the picture is another one: around a man who moves, his light and his shadow fall on the board and on whoever stands there
  function reach(a, b, add) {
    const differ = (i, r) => { for (let k = (r*COLS + i)*4, e = k + 4; k < e; k++) if (a[k] !== b[k]) return true; return false; };
    for (let i = 0; i < MAX; i++) if (differ(i, 0) || differ(i, 1) || differ(i, 2) || differ(i, 4)) for (const d of [a, b]) if (d[i*4 + 3] >= .01) { const x = d[i*4], y = d[i*4 + 1], lies = d[(2*COLS + i)*4] > .3; add(x, y, lies ? 122 : 96, TALL[KING] + 2); }
    for (let k = 0; k < N; k++) if (differ(k, 3)) add(at(k)[0], at(k)[1], a[(3*COLS + k)*4 + 3] === b[(3*COLS + k)*4 + 3] ? PITCH/2 + 2 : PITCH*1.4, 24);
  }
  // the men a line of sight meets, nearest first
  function pick(o, d) {
    const D = discs(), hit = []; for (const m of all) if (m.cell >= 0 && m.s > .5) { let best = 1e9, far = 0; for (let j = 0; j < 8; j++) { const [r, z] = D[m.k*8 + j], t = (z + m.z - o[2])/d[2], q = Math.hypot(o[0] + d[0]*t - m.x, o[1] + d[1]*t - m.y)/(r + 3.5); if (q < best) { best = q; far = t; } } if (best < 1) hit.push([far, m.cell]); }
    const t = -o[2]/d[2]; return { x: o[0] + d[0]*t, y: o[1] + d[1]*t, on: hit.sort((a, b) => a[0] - b[0]).map(q => q[1]) };
  }
  function hand(h, mine) {
    let off = null; const cell = p => { const c = Math.floor(p.x/PITCH + 4), r = Math.floor(p.y/PITCH + 4); return c < 0 || r < 0 || c > 7 || r > 7 ? -1 : r*8 + c; }, slid = p => ({ ...p, x: p.x + off[0], y: p.y + off[1] });
    // near the middle of a square to go to it is that square; else the man touched, if he can be taken up or taken; else the square under the finger
    const mean = p => { if (!p.on) return p; const to = new Set(h.ui().to), can = mine(), k = cell(p), near = k >= 0 && Math.hypot(p.x - at(k)[0], p.y - at(k)[1]) < 19, good = j => to.has(j) || can.includes(j), q = near && to.has(k) ? k : p.on.find(good) ?? (k >= 0 && good(k) ? k : p.on[0] ?? k); return q < 0 ? p : { ...p, x: at(q)[0], y: at(q)[1] }; };
    return { ...h, down(p) { const q = mean(p); off = [q.x - p.x, q.y - p.y]; h.down(q); }, move: (p, pressed) => h.move(pressed && off ? slid(p) : mean(p), pressed), up(p) { const q = off ? slid(p) : mean(p); off = null; h.up(q); }, leave() { off = null; h.leave(); } };
  }

  const glsl = { get both() { return both(); }, view, grid: true };
  // the room of both views: a desk of dark wood at night in the light of a candle that stands out of sight. While a king is in check the flame shivers
  let near = 0, when = 0, warned = false;
  const sky = { mood() { const now = performance.now(), dt = Math.min(100, now - when); when = now; near += ((warned ? 1 : 0) - near)*(1 - Math.exp(-dt/500)); return [near, 0]; }, frag: `
vec3 sky(vec3 ro, vec3 rd){
  vec2 p = (ro + rd*((-90. - ro.z)/min(rd.z, -.08))).xy; float row = floor(p.x/150. + 40.), g = noise(vec2(p.x*.050 + row*7., p.y*.0030))*.65 + noise(vec2(p.x*.22, p.y*.009))*.35, gap = smoothstep(.0, .022, abs(fract(p.x/150.) - .5) - .478 + .022);
  float quick = noise(vec2(uT*5.5, 2.)) - .5, slow = noise(vec2(uT*.7, 6.)) - .5; vec2 o = p - vec2(-250., -330.) - 14.*vec2(slow, quick*uPool.x); float d2 = dot(o, o), flame = 1. + .10*slow + .34*quick*uPool.x - .10*uPool.x;
  vec3 wood = vec3(.115, .066, .036)*(.82 + .30*g)*(1. - .35*gap), night = wood*(.10 + flame*(.62*exp(-d2/150000.) + .20*exp(-d2/900000.))), day = vec3(.70, .62, .54)*(.92 + .12*g)*(1. - .10*gap)*(.96 + .10*exp(-d2/500000.));
  return mix(day, night, uDark)*(1. - .25*uHush);
}` };
  const study = art => Object.assign(art, { sky, glsl: { ...art.glsl, view: art.glsl.view.replace('vec3 air(vec3 ro, vec3 rd, float T){', '$& if (uCut < .5 && gA > .999 && (ro + rd*T).z < .6 - SLAB) gA = 0.;') } });
  window.ChessScene = { study, tall: TALL, hand, art: { sky, glsl, mesh, atlas, n: COLS, rows: ROWS, loose: { n: MAX, r: 25, most: 6, turn: .30, carry: true, set(d, i, x, y, a) { d[i*4] += x; d[i*4 + 1] += y; d[(COLS + i)*4 + 3] += a; } }, apply, step, fill, reach, pick, pace: 1250, lamp: [.84, 1.12], play: { tilt: .67, zoom: .97, small: .925, H: 2500, y: .515 }, lobby: { roll: -.5, tilt: 1.0, zoom: .9 }, end: { tilt: 1.02, roll: .30, zoom: .83, small: .74 } } };
})();
