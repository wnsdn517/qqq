// The "strong" amazons search of web/amazons.html (searchStrong / nm / selGen / eval2), ported to Rust
// for WebAssembly. Same moves, same order, same scores as the JS at the same depth; the queen- and
// king-distance floods of the evaluation run on 100-bit sets (a few shifts per layer).
// Board: b[s] for s = rank * 10 + file; 0 empty, 1 white, -1 black, 2 arrow.

const UNSEEN: i8 = 127;
const WIN: f64 = 1e6;
const HALF: f64 = 5e5;
const MAXPLY: usize = 24;
const BUF: usize = 2048;

#[link(wasm_import_module = "env")]
extern "C" {
    fn now() -> f64;
}

const FULL: u128 = (1u128 << 100) - 1;
const fn file_mask(f: usize) -> u128 {
    let mut m = 0u128;
    let mut r = 0;
    while r < 10 { m |= 1u128 << (r * 10 + f); r += 1; }
    m
}
const NOT_F0: u128 = FULL & !file_mask(0);
const NOT_F9: u128 = FULL & !file_mask(9);

// one step in direction k, in the JS DIRS order [1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1] ([df, dr])
#[inline(always)]
fn sh(x: u128, k: usize) -> u128 {
    match k {
        0 => (x & NOT_F9) << 1,
        1 => (x & NOT_F0) >> 1,
        2 => (x << 10) & FULL,
        3 => x >> 10,
        4 => ((x & NOT_F9) << 11) & FULL,
        5 => (x & NOT_F9) >> 9,
        6 => ((x & NOT_F0) << 9) & FULL,
        _ => (x & NOT_F0) >> 11,
    }
}

#[derive(Clone, Copy)]
struct Wt { tie: f64, c1: f64, c2: f64, t2: f64, m0: f64, m1: f64, ph: f64, qn: usize, wn: usize, rn: usize }

struct Eng {
    b: [i8; 100],
    ray: Vec<Vec<Vec<u8>>>, // ray[s][k]: squares from s in direction k
    p2: [f64; 128],
    mt: [f64; 100],
    w: Wt,
    qa: [i8; 100], qb: [i8; 100], ka: [i8; 100], kb: [i8; 100],
    mv: Vec<Vec<i32>>, sc: Vec<Vec<f64>>,
    qm: Vec<i32>, qs: Vec<f64>,
    kill: [i32; MAXPLY],
    evals: f64,
    deadline: f64,
    aborted: bool,
    // result
    r_move: i32, r_depth: i32,
}

static mut E: Option<Box<Eng>> = None;
#[inline(always)]
fn eng() -> &'static mut Eng { unsafe { (*core::ptr::addr_of_mut!(E)).as_mut().unwrap() } }

impl Eng {
    fn new() -> Box<Eng> {
        let dirs: [(i32, i32); 8] = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)];
        let mut ray = Vec::new();
        for s in 0..100i32 {
            let mut rs = Vec::new();
            for &(df, dr) in dirs.iter() {
                let mut out = Vec::new();
                let (mut f, mut r) = (s % 10 + df, s / 10 + dr);
                while (0..10).contains(&f) && (0..10).contains(&r) { out.push((r * 10 + f) as u8); f += df; r += dr; }
                rs.push(out);
            }
            ray.push(rs);
        }
        let mut p2 = [0f64; 128];
        for d in 0..128 { p2[d] = if d >= UNSEEN as usize { 0.0 } else { 2f64.powi(-(d as i32)) }; }
        let mut mt = [0f64; 100];
        for m in 0..100 { mt[m] = -8.0 / (m as f64 + 1.0); }
        Box::new(Eng {
            b: [0; 100], ray, p2, mt,
            w: Wt { tie: 0.2, c1: 0.4, c2: 0.4, t2: 0.3, m0: 0.3, m1: 0.7, ph: 40.0, qn: 10, wn: 12, rn: 30 },
            qa: [0; 100], qb: [0; 100], ka: [0; 100], kb: [0; 100],
            mv: (0..MAXPLY).map(|_| vec![0; BUF]).collect(), sc: (0..MAXPLY).map(|_| vec![0.0; BUF]).collect(),
            qm: vec![0; 1024], qs: vec![0.0; 1024],
            kill: [0; MAXPLY], evals: 0.0, deadline: 0.0, aborted: false, r_move: -1, r_depth: 0,
        })
    }

    // queen-move distance from `src` over the empty squares
    fn bfs_q(src: u128, empty: u128, d_out: &mut [i8; 100]) {
        *d_out = [UNSEEN; 100];
        let mut x = src;
        while x != 0 { let s = x.trailing_zeros() as usize; d_out[s] = 0; x &= x - 1; }
        let (mut seen, mut front, mut d) = (src, src, 0i8);
        while front != 0 {
            d += 1;
            let mut reach = 0u128;
            for k in 0..8 {
                let mut y = sh(front, k) & empty;
                while y != 0 { reach |= y; y = sh(y, k) & empty; }
            }
            let new = reach & !seen;
            seen |= new;
            let mut y = new;
            while y != 0 { let s = y.trailing_zeros() as usize; d_out[s] = d; y &= y - 1; }
            front = new;
        }
    }
    // king-move distance
    fn bfs_k(src: u128, empty: u128, d_out: &mut [i8; 100]) {
        *d_out = [UNSEEN; 100];
        let mut x = src;
        while x != 0 { let s = x.trailing_zeros() as usize; d_out[s] = 0; x &= x - 1; }
        let (mut seen, mut front, mut d) = (src, src, 0i8);
        while front != 0 {
            d += 1;
            let mut reach = 0u128;
            for k in 0..8 { reach |= sh(front, k); }
            let new = reach & empty & !seen;
            seen |= new;
            let mut y = new;
            while y != 0 { let s = y.trailing_zeros() as usize; d_out[s] = d; y &= y - 1; }
            front = new;
        }
    }
    fn eval2(&mut self, p: i8) -> f64 {
        self.evals += 1.0;
        if (self.evals as u64) & 31 == 0 && unsafe { now() } > self.deadline { self.aborted = true; }
        let (mut mine, mut theirs, mut empty) = (0u128, 0u128, 0u128);
        for s in 0..100 {
            let v = self.b[s];
            if v == 0 { empty |= 1u128 << s; } else if v == p { mine |= 1u128 << s; } else if v == -p { theirs |= 1u128 << s; }
        }
        let mut mobs = 0f64;
        let mut any_p = false;
        for s in 0..100 {
            let v = self.b[s];
            if v != 1 && v != -1 { continue; }
            let bit = 1u128 << s;
            let mut reach = 0u128;
            for k in 0..8 { let mut y = sh(bit, k) & empty; while y != 0 { reach |= y; y = sh(y, k) & empty; } }
            let m = reach.count_ones() as usize;
            if v == p { if m > 0 { any_p = true; } mobs += self.mt[m]; } else { mobs -= self.mt[m]; }
        }
        if !any_p { return -WIN; }
        Eng::bfs_q(mine, empty, &mut self.qa); Eng::bfs_q(theirs, empty, &mut self.qb);
        Eng::bfs_k(mine, empty, &mut self.ka); Eng::bfs_k(theirs, empty, &mut self.kb);
        let (mut t1, mut t2, mut c1, mut c2, mut w) = (0f64, 0f64, 0f64, 0f64, 0f64);
        let tie = self.w.tie;
        for s in 0..100 {
            if self.b[s] != 0 { continue; }
            let (a, o) = (self.qa[s], self.qb[s]);
            if a == UNSEEN && o == UNSEEN { continue; }
            if a < o { t1 += 1.0; } else if o < a { t1 -= 1.0; } else { t1 += tie; }
            if a != UNSEEN && o != UNSEEN { w += self.p2[(a - o).unsigned_abs() as usize]; }
            c1 += self.p2[a as usize] - self.p2[o as usize];
            let (ka, ko) = (self.ka[s], self.kb[s]);
            if ka < ko { t2 += 1.0; } else if ko < ka { t2 -= 1.0; } else { t2 += tie; }
            let d = (ko as f64 - ka as f64) / 6.0;
            c2 += if d > 1.0 { 1.0 } else if d < -1.0 { -1.0 } else { d };
        }
        let ph = if w >= self.w.ph { 1.0 } else { w / self.w.ph };
        t1 + ph * (self.w.c1 * 2.0 * c1 + self.w.c2 * c2 + self.w.t2 * t2) + (self.w.m0 + ph * self.w.m1) * mobs
    }

    #[inline(always)]
    fn apply(&mut self, m: i32, p: i8) { let (s, d, a) = ((m / 10000) as usize, (m / 100 % 100) as usize, (m % 100) as usize); self.b[s] = 0; self.b[d] = p; self.b[a] = 2; }
    #[inline(always)]
    fn undo(&mut self, m: i32, p: i8) { let (s, d, a) = ((m / 10000) as usize, (m / 100 % 100) as usize, (m % 100) as usize); self.b[a] = 0; self.b[d] = 0; self.b[s] = p; }

    // see selGen in amazons.html
    fn sel_gen(&mut self, p: i8, ply: usize, beta: f64, hint: i32) -> usize {
        let mut nq = 0usize;
        for s in 0..100usize {
            if self.b[s] != p { continue; }
            self.b[s] = 0;
            for k in 0..8 {
                let n = self.ray[s][k].len();
                for i in 0..n {
                    let d = self.ray[s][k][i] as usize;
                    if self.b[d] != 0 { break; }
                    self.b[d] = p; let v = -self.eval2(-p); self.b[d] = 0;
                    self.qs[nq] = v; self.qm[nq] = (s * 100 + d) as i32; nq += 1;
                }
            }
            self.b[s] = p;
            if self.aborted { return 0; }
        }
        if nq == 0 { return 0; }
        if hint > 0 { let hq = hint / 100; for i in 0..nq { if self.qm[i] == hq { self.qs[i] += 1e4; } } }
        sort_ms(&mut self.qm, &mut self.qs, nq);
        let lim = nq.min(self.w.qn);
        let mut n = 0usize;
        for j in 0..lim {
            let (s, d) = ((self.qm[j] / 100) as usize, (self.qm[j] % 100) as usize);
            self.b[s] = 0; self.b[d] = p;
            let mut cut = false;
            for k in 0..8 {
                if cut { break; }
                let len = self.ray[d][k].len();
                for i in 0..len {
                    let a = self.ray[d][k][i] as usize;
                    if self.b[a] != 0 { break; }
                    self.b[a] = 2; let v = -self.eval2(-p); self.b[a] = 0;
                    self.mv[ply][n] = (s * 10000 + d * 100 + a) as i32; self.sc[ply][n] = v; n += 1;
                    if v >= beta { cut = true; break; }
                }
            }
            self.b[d] = 0; self.b[s] = p;
            if self.aborted { return 0; }
            if cut { break; }
        }
        let (mv, sc) = (&mut self.mv[ply], &mut self.sc[ply]);
        sort_ms(mv, sc, n);
        n
    }

    fn nm(&mut self, p: i8, depth: i32, mut alpha: f64, beta: f64, ply: usize) -> f64 {
        if depth <= 0 { return self.eval2(p); }
        if depth == 1 || ply >= MAXPLY - 1 {
            let n = self.sel_gen(p, ply, beta, self.kill[ply]);
            if self.aborted { return 0.0; }
            return if n > 0 { self.sc[ply][0] } else { -WIN };
        }
        let n = self.sel_gen(p, ply, f64::INFINITY, self.kill[ply]);
        if self.aborted { return 0.0; }
        if n == 0 { return -WIN; }
        if self.sc[ply][0] >= HALF { return self.sc[ply][0]; }
        let lim = n.min(self.w.wn);
        let mut best = f64::NEG_INFINITY;
        for i in 0..lim {
            let m = self.mv[ply][i];
            self.apply(m, p);
            let mut v;
            if i == 0 { v = -self.nm(-p, depth - 1, -beta, -alpha, ply + 1); }
            else {
                v = -self.nm(-p, depth - 1, -alpha - 1e-6, -alpha, ply + 1);
                if !self.aborted && v > alpha && v < beta { v = -self.nm(-p, depth - 1, -beta, -v, ply + 1); }
            }
            self.undo(m, p);
            if self.aborted { return 0.0; }
            if v > HALF { v -= 1.0; } else if v < -HALF { v += 1.0; }
            if v > best { best = v; if v > alpha { alpha = v; self.kill[ply] = m; if alpha >= beta { break; } } }
        }
        best
    }

    fn gen(&mut self, p: i8) -> Vec<i32> {
        let mut out = Vec::new();
        for s in 0..100usize {
            if self.b[s] != p { continue; }
            self.b[s] = 0;
            for k in 0..8 {
                for &d in self.ray[s][k].iter() {
                    let d = d as usize;
                    if self.b[d] != 0 { break; }
                    for k2 in 0..8 {
                        for &a in self.ray[d][k2].iter() {
                            let a = a as usize;
                            if self.b[a] != 0 { break; }
                            out.push((s * 10000 + d * 100 + a) as i32);
                        }
                    }
                }
            }
            self.b[s] = p;
        }
        out
    }

    fn search_strong(&mut self, p: i8, max_d: i32, ms: &[i32]) -> f64 {
        self.evals = 0.0; self.kill = [0; MAXPLY];
        let n0 = ms.len();
        let mut sc = vec![0f64; n0];
        for i in 0..n0 { self.apply(ms[i], p); sc[i] = -self.eval2(-p); self.undo(ms[i], p); }
        let mut idx: Vec<usize> = (0..n0).collect();
        idx.sort_by(|&x, &y| sc[y].partial_cmp(&sc[x]).unwrap());
        let mut order: Vec<i32> = idx.iter().map(|&i| ms[i]).collect();
        let mut best = order[0];
        let mut best_v = sc.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
        let mut done = 1;
        if best_v >= HALF { self.r_move = best; self.r_depth = 1; return best_v; }
        self.aborted = false;
        for d in 2..=max_d {
            let (mut cur, mut cur_v, mut alpha) = (-1i32, f64::NEG_INFINITY, f64::NEG_INFINITY);
            let lim = order.len().min(self.w.rn);
            for i in 0..lim {
                let m = order[i];
                self.apply(m, p);
                let mut v;
                if i == 0 { v = -self.nm(-p, d - 1, f64::NEG_INFINITY, f64::INFINITY, 1); }
                else {
                    v = -self.nm(-p, d - 1, -alpha - 1e-6, -alpha, 1);
                    if !self.aborted && v > alpha { v = -self.nm(-p, d - 1, f64::NEG_INFINITY, -v, 1); }
                }
                self.undo(m, p);
                if self.aborted { break; }
                if v > HALF { v -= 1.0; } else if v < -HALF { v += 1.0; }
                if v > cur_v { cur_v = v; cur = m; if v > alpha { alpha = v; } }
            }
            if cur != -1 && (!self.aborted || cur != order[0]) { best = cur; best_v = cur_v; }
            if self.aborted { break; }
            done = d;
            let mut o2 = vec![cur];
            o2.extend(order.iter().cloned().filter(|&x| x != cur));
            order = o2;
            if best_v.abs() >= HALF { break; }
            if unsafe { now() } > self.deadline { break; }
        }
        self.r_move = best; self.r_depth = done;
        best_v
    }
}

// sort the first n entries of (m, s) by score, best first; stable like the JS sort
fn sort_ms(m: &mut [i32], s: &mut [f64], n: usize) {
    let mut ix: Vec<usize> = (0..n).collect();
    ix.sort_by(|&x, &y| s[y].partial_cmp(&s[x]).unwrap());
    let tm: Vec<i32> = ix.iter().map(|&i| m[i]).collect();
    let ts: Vec<f64> = ix.iter().map(|&i| s[i]).collect();
    m[..n].copy_from_slice(&tm);
    s[..n].copy_from_slice(&ts);
}

// ---- exports ----
#[no_mangle]
pub extern "C" fn init() { unsafe { let e = &mut *core::ptr::addr_of_mut!(E); if e.is_none() { *e = Some(Eng::new()); } } }
#[no_mangle]
pub extern "C" fn board_ptr() -> *mut i8 { eng().b.as_mut_ptr() }
#[no_mangle]
pub extern "C" fn set_weights(tie: f64, c1: f64, c2: f64, t2: f64, m0: f64, m1: f64, ph: f64, qn: i32, wn: i32, rn: i32) {
    eng().w = Wt { tie, c1, c2, t2, m0, m1, ph, qn: qn as usize, wn: wn as usize, rn: rn as usize };
}
/// searchStrong for side p on the board at board_ptr(); returns the score, see result_*()
#[no_mangle]
pub extern "C" fn search(p: i32, max_depth: i32, deadline: f64) -> f64 {
    let e = eng();
    e.deadline = deadline; e.aborted = false;
    let ms = e.gen(p as i8);
    e.search_strong(p as i8, max_depth, &ms)
}
#[no_mangle]
pub extern "C" fn result_move() -> i32 { eng().r_move }
#[no_mangle]
pub extern "C" fn result_depth() -> i32 { eng().r_depth }
#[no_mangle]
pub extern "C" fn result_nodes() -> f64 { eng().evals }
