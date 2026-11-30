// SigmaQuoridor (github.com/bartolomeo3000/SigmaQuoridor, MIT) in JS: game.py's 9x9 rules and network input, and
// mcts.py's PUCT search (c_puct 1, FPU reduction 0.2, no noise, subtree reuse), as sigma_engine.py drives them.
// Notation as ours: e2 = column e, row 2 from the first mover's side; e5h / e5v walls (their (x, y) anchors map 1:1).
(function (root) {
  const N = 9, INF = N * N, C = 'abcdefghi';
  const DIRS = [[0, 1], [0, -1], [-1, 0], [1, 0], [-1, 1], [1, 1], [-1, -1], [1, -1]];
  const VPAWN = [1, 0, 2, 3, 6, 7, 4, 5];
  const W = N - 1, VPERM = new Int32Array(8 + 2 * W * W);
  for (let i = 0; i < 8; i++) VPERM[i] = VPAWN[i];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    VPERM[8 + y * W + x] = 8 + (W - 1 - y) * W + x; VPERM[8 + W * W + y * W + x] = 8 + W * W + (W - 1 - y) * W + x;
  }

  function distGrid(hw, vw, goal) {   // multi-source BFS from the goal row (game.py _bfs_dist_grid), flat [y*N+x]
    const d = new Int32Array(N * N).fill(INF), q = [];
    for (let x = 0; x < N; x++) { d[goal * N + x] = 0; q.push(goal * N + x); }
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % N, y = (i / N) | 0;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= N || ny < 0 || ny >= N || d[ny * N + nx] !== INF) continue;
        if (dy === 1 && hw[y * N + x]) continue; if (dy === -1 && hw[(y - 1) * N + x]) continue;
        if (dx === 1 && vw[y * N + x]) continue; if (dx === -1 && vw[y * N + x - 1]) continue;
        d[ny * N + nx] = d[i] + 1; q.push(ny * N + nx);
      }
    }
    return d;
  }

  class State {
    constructor() {
      this.depth = 0; this.p1 = [4, 0]; this.p2 = [4, N - 1];
      this.hw = new Uint8Array(N * N); this.vw = new Uint8Array(N * N);
      this.w1 = 10; this.w2 = 10; this.wi = 10;
      this.ha = []; this.va = [];            // anchors y*N+x, kept sorted (their frozensets)
      this.hist = new Map(); this.legal = null;
      this.recomputeDists(); this.record();
    }
    copy() {
      const s = Object.create(State.prototype);
      Object.assign(s, this);
      s.hw = this.hw.slice(); s.vw = this.vw.slice(); s.ha = this.ha.slice(); s.va = this.va.slice();
      s.hist = new Map(this.hist); s.legal = null; return s;
    }
    p1turn() { return this.depth % 2 === 0; }
    wallKey() { return this.ha.join(',') + '/' + this.va.join(','); }
    key() { return `${this.p1}|${this.p2}|${this.depth % 2}|${this.wallKey()}`; }
    record() { const k = this.key(); this.hist.set(k, (this.hist.get(k) || 0) + 1); }
    recomputeDists() { this.d1 = distGrid(this.hw, this.vw, N - 1); this.d2 = distGrid(this.hw, this.vw, 0); this.recomputeEdges(); }
    recomputeEdges() { this.e1 = this.pathEdges(this.p1, this.d1); this.e2 = this.pathEdges(this.p2, this.d2); }
    blocked(x, y, dx, dy) {
      if (dy === 1) return !!this.hw[y * N + x]; if (dy === -1) return !!this.hw[(y - 1) * N + x];
      if (dx === 1) return !!this.vw[y * N + x]; if (dx === -1) return !!this.vw[y * N + x - 1]; return false;
    }
    // wall segments on one shortest path ('h' r c -> r*N+c, 'v' r c -> 100+r*N+c); null when cut off
    pathEdges([sx, sy], g) {
      let d = g[sy * N + sx]; if (d === INF) return null;
      const e = new Set(); let x = sx, y = sy;
      while (d > 0) {
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= N || ny < 0 || ny >= N || g[ny * N + nx] !== d - 1 || this.blocked(x, y, dx, dy)) continue;
          if (dy === 1) e.add(y * N + x); else if (dy === -1) e.add((y - 1) * N + x); else if (dx === 1) e.add(100 + y * N + x); else e.add(100 + y * N + x - 1);
          x = nx; y = ny; d--; break;
        }
      }
      return e;
    }
    inb(x, y) { return x >= 0 && x < N && y >= 0 && y < N; }
    pawnDest(dir) {
      const [dx, dy] = DIRS[dir], [cx, cy] = this.p1turn() ? this.p1 : this.p2, o = this.p1turn() ? this.p2 : this.p1;
      if (dx === 0 || dy === 0) { const tx = cx + dx, ty = cy + dy; return tx === o[0] && ty === o[1] ? [cx + 2 * dx, cy + 2 * dy] : [tx, ty]; }
      return [cx + dx, cy + dy];
    }
    pawnLegal(dir) {
      const [dx, dy] = DIRS[dir], [cx, cy] = this.p1turn() ? this.p1 : this.p2, o = this.p1turn() ? this.p2 : this.p1;
      if (dx === 0 || dy === 0) {
        const tx = cx + dx, ty = cy + dy;
        if (!this.inb(tx, ty) || this.blocked(cx, cy, dx, dy)) return false;
        if (tx !== o[0] || ty !== o[1]) return true;
        return this.inb(tx + dx, ty + dy) && !this.blocked(tx, ty, dx, dy);
      }
      for (const [[sdx, sdy], [ldx, ldy]] of [[[dx, 0], [0, dy]], [[0, dy], [dx, 0]]]) {
        const mx = cx + sdx, my = cy + sdy;
        if (mx !== o[0] || my !== o[1] || this.blocked(cx, cy, sdx, sdy)) continue;
        if (this.inb(mx + sdx, my + sdy) && !this.blocked(mx, my, sdx, sdy)) continue;
        if (!this.inb(mx + ldx, my + ldy) || this.blocked(mx, my, ldx, ldy)) continue;
        return true;
      }
      return false;
    }
    reach([sx, sy], goal) {
      if (sy === goal) return true;
      const seen = new Uint8Array(N * N), q = [sy * N + sx]; seen[sy * N + sx] = 1;
      const hw = this.hw, vw = this.vw;
      for (let h = 0; h < q.length; h++) {
        const i = q[h], x = i % N, y = (i / N) | 0, yi = y * N;
        if (y + 1 < N && !seen[yi + N + x] && !hw[yi + x]) { if (y + 1 === goal) return true; seen[yi + N + x] = 1; q.push(yi + N + x); }
        if (y > 0 && !seen[yi - N + x] && !hw[yi - N + x]) { if (y - 1 === goal) return true; seen[yi - N + x] = 1; q.push(yi - N + x); }
        if (x + 1 < N && !seen[yi + x + 1] && !vw[yi + x]) { if (y === goal) return true; seen[yi + x + 1] = 1; q.push(yi + x + 1); }
        if (x > 0 && !seen[yi + x - 1] && !vw[yi + x - 1]) { if (y === goal) return true; seen[yi + x - 1] = 1; q.push(yi + x - 1); }
      }
      return false;
    }
    // actions: 0..7 pawn directions, {x, y, o} walls; order as game.py (pawns, then walls row by row, h before v)
    legalActions() {
      if (this.legal) return this.legal;
      const out = [];
      for (let i = 0; i < 8; i++) if (this.pawnLegal(i)) {
        const dest = this.pawnDest(i), k = this.p1turn() ? `${dest}|${this.p2}|${(this.depth + 1) % 2}|${this.wallKey()}` : `${this.p1}|${dest}|${(this.depth + 1) % 2}|${this.wallKey()}`;
        if ((this.hist.get(k) || 0) < 2) out.push(i);
      }
      if ((this.p1turn() ? this.w1 : this.w2) > 0) {
        const hi = new Set(), vi = new Set();
        for (const a of this.ha) { const x = a % N, y = (a / N) | 0; hi.add(y * N + x - 1); hi.add(a); hi.add(y * N + x + 1); vi.add(a); }
        for (const a of this.va) { vi.add(a - N); vi.add(a); vi.add(a + N); hi.add(a); }
        const pe1 = this.e1, pe2 = this.e2;
        for (let y = 0; y < N - 1; y++) for (let x = 0; x < N - 1; x++) {
          const idx = y * N + x;
          if (!hi.has(idx)) {
            const a = idx, b = idx + 1;
            const n1 = pe1 === null || pe1.has(a) || pe1.has(b), n2 = pe2 === null || pe2.has(a) || pe2.has(b);
            if (!n1 && !n2) out.push({ x, y, o: 'h' });
            else { this.hw[idx] = 1; this.hw[idx + 1] = 1; const ok = (!n1 || this.reach(this.p1, N - 1)) && (!n2 || this.reach(this.p2, 0)); this.hw[idx] = 0; this.hw[idx + 1] = 0; if (ok) out.push({ x, y, o: 'h' }); }
          }
          if (!vi.has(idx)) {
            const a = 100 + idx, b = 100 + idx + N;
            const n1 = pe1 === null || pe1.has(a) || pe1.has(b), n2 = pe2 === null || pe2.has(a) || pe2.has(b);
            if (!n1 && !n2) out.push({ x, y, o: 'v' });
            else { this.vw[idx] = 1; this.vw[idx + N] = 1; const ok = (!n1 || this.reach(this.p1, N - 1)) && (!n2 || this.reach(this.p2, 0)); this.vw[idx] = 0; this.vw[idx + N] = 0; if (ok) out.push({ x, y, o: 'v' }); }
          }
        }
      }
      return this.legal = out;
    }
    winner() { return this.p1[1] === N - 1 ? 1 : this.p2[1] === 0 ? 2 : 0; }
    finished() { return this.winner() !== 0 || this.depth >= 200 || this.legalActions().length === 0; }
    next(a) {
      const s = this.copy();
      if (typeof a === 'number') { const d = this.pawnDest(a); if (this.p1turn()) s.p1 = d; else s.p2 = d; s.recomputeEdges(); }
      else {
        const idx = a.y * N + a.x;
        if (a.o === 'h') { s.hw[idx] = 1; s.hw[idx + 1] = 1; s.ha.push(idx); s.ha.sort((p, q) => p - q); }
        else { s.vw[idx] = 1; s.vw[idx + N] = 1; s.va.push(idx); s.va.sort((p, q) => p - q); }
        if (this.p1turn()) s.w1--; else s.w2--;
        s.recomputeDists();
      }
      s.depth++; s.record(); return s;
    }
    // (8, N, N) planes from the mover's side, who always heads for row N-1 (game.py to_nn_input)
    input() {
      const P = new Float32Array(8 * N * N), f = !this.p1turn();
      const my = f ? [this.p2[0], N - 1 - this.p2[1]] : this.p1, op = f ? [this.p1[0], N - 1 - this.p1[1]] : this.p2;
      P[my[1] * N + my[0]] = 1; P[N * N + op[1] * N + op[0]] = 1;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const hy = f ? (y < N - 1 ? N - 2 - y : -1) : y, vy = f ? N - 1 - y : y;
        P[2 * N * N + y * N + x] = hy < 0 ? 0 : this.hw[hy * N + x];
        P[3 * N * N + y * N + x] = this.vw[vy * N + x];
        const dm = (f ? this.d2 : this.d1)[vy * N + x], dop = (f ? this.d1 : this.d2)[vy * N + x];
        P[6 * N * N + y * N + x] = dm < INF ? dm / (N * N - 1) : 1;
        P[7 * N * N + y * N + x] = dop < INF ? dop / (N * N - 1) : 1;
      }
      const mw = (f ? this.w2 : this.w1) / this.wi, ow = (f ? this.w1 : this.w2) / this.wi;
      for (let i = 0; i < N * N; i++) { P[4 * N * N + i] = mw; P[5 * N * N + i] = ow; }
      return P;
    }
  }
  const actionIndex = a => typeof a === 'number' ? a : 8 + (a.o === 'h' ? 0 : W * W) + a.y * W + a.x;

  // net(planes Float32Array) -> Promise<{logits: Float32Array(136), value}>
  async function evaluate(net, s, legal) {
    const { logits, value } = await net(s.input()), p1 = s.p1turn();
    const z = legal.map(a => { const i = actionIndex(a); return Math.fround(logits[p1 ? i : VPERM[i]]); });
    const m = Math.max(...z), e = z.map(v => Math.fround(Math.exp(v - m))), t = e.reduce((a, b) => a + b, 0);
    const tf = Math.fround(t); return { priors: e.map(v => Math.fround(v / tf)), value };
  }

  class Node {
    constructor(state, parent, action, prior, parentState) {
      this.state = state; this.ps = parentState || null; this.parent = parent || null; this.action = action;
      this.prior = prior ?? 1; this.base = this.prior; this.children = []; this.n = 0; this.w = 0; this.expanded = false;
    }
    ensure() { if (!this.state) { this.state = this.ps.next(this.action); this.ps = null; } }
    q() { return this.n ? this.w / this.n : 0; }
    best(c, fpu) {
      const pq = this.q(); let vs = 0; for (const ch of this.children) if (ch.n > 0) vs += ch.base;
      let best = null, bs = -Infinity; const sq = Math.sqrt(this.n);
      for (const ch of this.children) {
        const u = c * ch.prior * sq / (1 + ch.n), q = ch.n === 0 ? pq - fpu * Math.sqrt(vs) : -ch.q(), sc = q + u;
        if (sc > bs) { bs = sc; best = ch; }
      }
      return best;
    }
  }

  class Agent {
    constructor(net, sims = 400, cpuct = 1, fpu = 0.2) { this.net = net; this.sims = sims; this.c = cpuct; this.fpu = fpu; this.root = null; }
    async expand(node) {
      const legal = node.state.legalActions(), { priors, value } = await evaluate(this.net, node.state, legal);
      for (let i = 0; i < legal.length; i++) node.children.push(new Node(null, node, legal[i], priors[i], node.state));
      node.expanded = true; return value;
    }
    backup(node, v) { for (let n = node; n; n = n.parent) { n.n++; n.w += v; v = -v; } }
    find(key) {
      if (!this.root) return null;
      for (const ch of this.root.children) {
        ch.ensure(); if (ch.state.key() === key) return ch;
        for (const g of ch.children) { g.ensure(); if (g.state.key() === key) return g; }
      }
      return null;
    }
    // deadline (ms since epoch): the browser's net is slower than theirs, so a move may stop early (after at least 8)
    async search(state, sims = this.sims, deadline = Infinity) {
      let root = this.find(state.key());
      if (root) root.parent = null; else root = new Node(state);
      if (!root.expanded) this.backup(root, await this.expand(root));
      for (let i = 0; i < sims && (i < 8 || Date.now() < deadline); i++) {
        let node = root;
        for (;;) { node.ensure(); if (!node.expanded || node.state.finished()) break; node = node.best(this.c, this.fpu); }
        const v = node.state.finished() ? (node.state.winner() !== 0 ? -1 : 0) : await this.expand(node);
        this.backup(node, v);
      }
      this.root = root; return root;
    }
    async bestMove(state, deadline) {
      if (this.sims <= 1) {   // raw network: arg-max prior
        const legal = state.legalActions(), { priors } = await evaluate(this.net, state, legal);
        let b = 0; for (let i = 1; i < priors.length; i++) if (priors[i] > priors[b]) b = i; return name(state, legal[b]);
      }
      const root = await this.search(state, this.sims, deadline); let b = root.children[0];
      for (const ch of root.children) if (ch.n > b.n) b = ch;
      return name(state, b.action);
    }
  }

  function name(s, a) { if (typeof a !== 'number') return C[a.x] + (a.y + 1) + a.o; const [x, y] = s.pawnDest(a); return C[x] + (y + 1); }
  function toAction(s, t) {
    const x = C.indexOf(t[0]), y = +t[1] - 1;
    if (t.length === 3) return { x, y, o: t[2] };
    const [cx, cy] = s.p1turn() ? s.p1 : s.p2; let dx = x - cx, dy = y - cy;
    if (Math.abs(dx) === 2 || Math.abs(dy) === 2) { dx /= 2; dy /= 2; }
    return DIRS.findIndex(([a, b]) => a === dx && b === dy);
  }
  function position(moves) { let s = new State(); for (const m of moves) s = s.next(toAction(s, m)); return s; }

  root.Sigma = { State, Agent, position, name, toAction };
})(typeof self !== 'undefined' ? self : globalThis);
