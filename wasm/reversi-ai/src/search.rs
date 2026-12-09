// Alpha-beta search: iterative deepening PVS with a transposition table over the pattern evaluation, and an
// exact endgame solver (fastest-first with parity ordering, null-window search, fixed-depth tails).
use crate::board::*;
use crate::eval::*;

pub const INF: i32 = 1 << 20;
pub const WIN_SCORE: i32 = 64 * SCALE;   // value of winning by 64 discs, in evaluation units

#[derive(Clone, Copy, Default)]
struct Entry { key: u64, val: i16, depth: i8, bound: u8, mv: u8, kind: u8 }
const B_EXACT: u8 = 0; const B_LOWER: u8 = 1; const B_UPPER: u8 = 2;   // val is exact / >= true / <= true
const K_MID: u8 = 1; const K_END: u8 = 2;
pub fn mpc_gap(d: i32) -> i32 { if d <= 5 { 2 } else if d <= 9 { 3 } else { 4 } }
pub static mut TUNE: [i32; 8] = [40, 24, 20, 8, 6, 4, 0, 0];   // mobility, corner mobility, corner move, parity, tt min empties, fast-first min empties

#[derive(Clone, Copy)]
pub struct Params {
    pub time_ms: f64,
    pub max_depth: i32,
    pub exact: u32,        // solve to the end (exact score) when this many empties or fewer
    pub wld: u32,          // solve win/draw/loss when this many empties or fewer (above `exact`)
    pub noise: i32,        // eval units: random perturbation of root move values (weak levels)
    pub ponder: bool,
    pub variety: i32,      // eval units: in the opening pick at random among root moves within this of the best
}

pub struct Result { pub mv: i32, pub score: i32, pub depth: i32, pub kind: u8, pub nodes: u64 }   // kind: 0 heuristic, 1 exact score, 2 WLD

pub struct Searcher {
    pub ev: Eval,
    tt: Vec<Entry>, mask: usize,
    pub nodes: u64, deadline: f64, pub stop: bool, now: fn() -> f64,
    rng: u64,
    parity_q: [u64; 4],
    pub mpc_t: f32,        // selectivity: 0 = no probabilistic cuts
}

fn hash(b: &Board) -> u64 {
    let a = b.p.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let c = b.o.wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    let mut h = a ^ c.rotate_left(29) ^ 0x1234_5678_9ABC_DEF1;
    h ^= h >> 32; h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD); h ^= h >> 29; h
}

const QUAD: [u64; 4] = [0x0000_0000_0f0f_0f0f, 0x0000_0000_f0f0_f0f0, 0x0f0f_0f0f_0000_0000, 0xf0f0_f0f0_0000_0000];

#[inline(always)]
fn final_diff(b: &Board) -> i32 {
    let pc = b.p.count_ones() as i32; let oc = b.o.count_ones() as i32;
    let e = 64 - pc - oc;
    if pc > oc { pc - oc + e } else if pc < oc { pc - oc - e } else { 0 }
}

// positional weights for the bootstrap evaluation (before any learned weights exist)
const PW: [i32; 64] = [
    100, -20, 10, 5, 5, 10, -20, 100, -20, -50, -2, -2, -2, -2, -50, -20, 10, -2, -1, -1, -1, -1, -2, 10, 5, -2, -1, -1, -1, -1, -2, 5,
    5, -2, -1, -1, -1, -1, -2, 5, 10, -2, -1, -1, -1, -1, -2, 10, -20, -50, -2, -2, -2, -2, -50, -20, 100, -20, 10, 5, 5, 10, -20, 100,
];

impl Searcher {
    pub fn new(now: fn() -> f64, tt_bits: u32) -> Searcher {
        let n = 1usize << tt_bits;
        Searcher { ev: Eval::new(), tt: vec![Entry::default(); n], mask: n - 1, nodes: 0, deadline: f64::MAX, stop: false, now, rng: 0x2545_F491_4F6C_DD1D, parity_q: QUAD, mpc_t: 0.0 }
    }
    pub fn clear_tt(&mut self) { for e in self.tt.iter_mut() { *e = Entry::default(); } }
    pub fn seed(&mut self, s: u64) { self.rng = s | 1; }
    pub fn rand(&mut self) -> u64 { let mut x = self.rng; x ^= x << 13; x ^= x >> 7; x ^= x << 17; self.rng = x; x }

    #[inline(always)]
    fn check_time(&mut self) {
        if self.nodes & 2047 == 0 && (self.now)() > self.deadline { self.stop = true; }
    }

    fn basic_eval(&self, b: &Board) -> i32 {
        let mut s = 0i32;
        let mut p = b.p; while p != 0 { let i = p.trailing_zeros() as usize; p &= p - 1; s += PW[i]; }
        let mut o = b.o; while o != 0 { let i = o.trailing_zeros() as usize; o &= o - 1; s -= PW[i]; }
        let mp = b.moves().count_ones() as i32; let mo = moves_of(b.o, b.p).count_ones() as i32;
        (s + 6 * (mp - mo)) * SCALE / 16
    }

    #[inline(always)]
    fn leaf(&self, b: &Board, f: &Feat, black: bool) -> i32 {
        if self.ev.ready { self.ev.value(f, b, black) } else { self.basic_eval(b) }
    }

    // ---------- transposition table ----------
    #[inline(always)]
    fn probe(&self, h: u64, kind: u8) -> Option<Entry> {
        let e = self.tt[(h as usize) & self.mask];
        if e.key == h && e.kind == kind { Some(e) } else { None }
    }
    #[inline(always)]
    fn store(&mut self, h: u64, kind: u8, depth: i32, val: i32, bound: u8, mv: u8) {
        let i = (h as usize) & self.mask;
        let e = &mut self.tt[i];
        if e.key == h && e.kind == kind && (e.depth as i32) > depth && bound != B_EXACT { if e.mv == 0 { e.mv = mv; } return; }
        *e = Entry { key: h, val: val.clamp(-32000, 32000) as i16, depth: depth as i8, bound, mv, kind };
    }

    // ---------- midgame ----------
    pub fn mid(&mut self, b: Board, f: &Feat, black: bool, depth: i32, mut alpha: i32, beta: i32, passed: bool) -> i32 {
        self.nodes += 1; self.check_time(); if self.stop { return 0; }
        let mut mvs = b.moves();
        if mvs == 0 {
            if passed { return final_diff(&b) * SCALE; }
            return -self.mid(b.pass(), f, !black, depth, -beta, -alpha, true);
        }
        if depth <= 0 { return self.leaf(&b, f, black); }
        let h = hash(&b);
        let mut ttmv = 0usize;
        if let Some(e) = self.probe(h, K_MID) {
            ttmv = e.mv as usize;
            if e.depth as i32 >= depth {
                let v = e.val as i32;
                match e.bound { B_EXACT => return v, B_LOWER if v >= beta => return v, B_UPPER if v <= alpha => return v, _ => {} }
            }
        }
        // Multi-ProbCut: a shallow search predicts the deep value; when it is far outside the window, cut
        if self.mpc_t > 0.0 && depth >= 4 && self.ev.ready {
            let dd = (depth as usize).min(crate::mpc_tab::MPC_MAXD);
            let st = stage_of((b.p | b.o).count_ones());
            let (ma, mb, sg) = crate::mpc_tab::MPC[dd][st];
            let ds = depth - mpc_gap(depth);
            let t = self.mpc_t * sg;
            let sc = SCALE as f32;
            if beta < INF / 2 {
                let vb = ((beta as f32 / sc + t - mb) / ma * sc).ceil() as i32;
                if vb > -WIN_SCORE && vb < WIN_SCORE {
                    let v = self.mid(b, f, black, ds, vb - 1, vb, passed);
                    if self.stop { return 0; }
                    if v >= vb { return beta; }
                }
            }
            if alpha > -INF / 2 {
                let va = ((alpha as f32 / sc - t - mb) / ma * sc).floor() as i32;
                if va > -WIN_SCORE && va < WIN_SCORE {
                    let v = self.mid(b, f, black, ds, va, va + 1, passed);
                    if self.stop { return 0; }
                    if v <= va { return alpha; }
                }
            }
        }
        // order: transposition move, then by a shallow look (child evaluation) or fewest replies
        let mut list: [(i32, u8, u64); 32] = [(0, 0, 0); 32];
        let mut n = 0;
        let cb = if black { 1u8 } else { 2u8 };
        while mvs != 0 {
            let sq = mvs.trailing_zeros() as usize; mvs &= mvs - 1;
            let fl = b.flips(sq);
            let c = b.play_flips(sq, fl);
            let sc = if ttmv != 0 && sq + 1 == ttmv { 1 << 24 } else if depth >= 3 {
                let mut cf = *f; self.ev.l.apply(&mut cf, cb, sq, fl);
                let mo = moves_of(c.p, c.o).count_ones() as i32;
                let _ = mo; -self.leaf(&c, &cf, !black)
            } else {
                let mo = moves_of(c.p, c.o).count_ones() as i32;
                (if (1u64 << sq) & 0x8100_0000_0000_0081 != 0 { 1 << 12 } else { 0 }) - mo * 64
            };
            list[n] = (sc, sq as u8, fl); n += 1;
        }
        let a0 = alpha; let mut best = -INF; let mut bestmv = 0u8;
        for i in 0..n {
            // selection sort step: bring the best remaining move forward
            let mut bi = i; for j in i + 1..n { if list[j].0 > list[bi].0 { bi = j; } }
            list.swap(i, bi);
            let (_, sq, fl) = list[i]; let sq = sq as usize;
            let c = b.play_flips(sq, fl);
            let mut cf = *f; self.ev.l.apply(&mut cf, cb, sq, fl);
            let v = if i == 0 { -self.mid(c, &cf, !black, depth - 1, -beta, -alpha, false) } else {
                let v = -self.mid(c, &cf, !black, depth - 1, -alpha - 1, -alpha, false);
                if v > alpha && v < beta && !self.stop { -self.mid(c, &cf, !black, depth - 1, -beta, -alpha, false) } else { v }
            };
            if self.stop { return 0; }
            if v > best { best = v; bestmv = sq as u8 + 1; if v > alpha { alpha = v; if alpha >= beta { break; } } }
        }
        let bound = if best >= beta { B_LOWER } else if best <= a0 { B_UPPER } else { B_EXACT };
        self.store(h, K_MID, depth, best, bound, bestmv);
        best
    }

    // ---------- endgame: exact disc difference ----------
    // Squares in the same empty region as an odd number of empties are better to take (parity).
    #[inline(always)]
    fn quad_parity(&self, empty: u64) -> u64 {
        let mut odd = 0u64;
        for q in 0..4 { if (empty & self.parity_q[q]).count_ones() & 1 == 1 { odd |= self.parity_q[q]; } }
        odd
    }

    pub fn solve(&mut self, b: Board, mut alpha: i32, beta: i32, passed: bool) -> i32 {
        let empties = b.empties();
        if empties <= 1 { return self.solve1(b, passed); }
        self.nodes += 1; self.check_time(); if self.stop { return 0; }
        let mut mvs = b.moves();
        if mvs == 0 {
            if passed { return final_diff(&b); }
            return -self.solve(b.pass(), -beta, -alpha, true);
        }
        let tune = unsafe { TUNE };
        let tt_ok = empties >= tune[4] as u32;
        let h = if tt_ok { hash(&b) } else { 0 };
        let mut ttmv = 0usize;
        if tt_ok {
            if let Some(e) = self.probe(h, K_END) {
                ttmv = e.mv as usize;
                let v = e.val as i32;
                match e.bound { B_EXACT => return v, B_LOWER if v >= beta => return v, B_UPPER if v <= alpha => return v, _ => {} }
            }
        }
        if empties >= 6 && empties <= 25 {
            // stable discs bound the final score from both sides
            let all = b.p | b.o;
            let ub = 64 - 2 * crate::stable::stable(b.o, all).count_ones() as i32;
            if ub <= alpha { return ub; }
            let lb = 2 * crate::stable::stable(b.p, all).count_ones() as i32 - 64;
            if lb >= beta { return lb; }
        }
        let empty = !(b.p | b.o);
        let odd = self.quad_parity(empty);
        let mut list: [(i32, u8, u64); 32] = [(0, 0, 0); 32];
        let mut n = 0;
        let fast = empties > tune[5] as u32;
        while mvs != 0 {
            let sq = mvs.trailing_zeros() as usize; mvs &= mvs - 1;
            let fl = b.flips(sq);
            let mut sc = 0i32;
            if fast {
                let c = b.play_flips(sq, fl);
                let mo = moves_of(c.p, c.o);
                sc = -(mo.count_ones() as i32) * tune[0] - ((mo & 0x8100_0000_0000_0081).count_ones() as i32) * tune[1];
                if (1u64 << sq) & 0x8100_0000_0000_0081 != 0 { sc += tune[2]; }
                if (1u64 << sq) & odd != 0 { sc += tune[3]; }
                if ttmv != 0 && sq + 1 == ttmv { sc += 1 << 20; }
            } else if (1u64 << sq) & odd != 0 { sc += 1; }
            list[n] = (sc, sq as u8, fl); n += 1;
        }
        let a0 = alpha; let mut best = -INF; let mut bestmv = 0u8;
        for i in 0..n {
            if fast || i == 0 { let mut bi = i; for j in i + 1..n { if list[j].0 > list[bi].0 { bi = j; } } list.swap(i, bi); }
            let (_, sq, fl) = list[i]; let sq = sq as usize;
            let c = b.play_flips(sq, fl);
            let v = if i == 0 { -self.solve(c, -beta, -alpha, false) } else {
                let v = -self.solve(c, -alpha - 1, -alpha, false);
                if v > alpha && v < beta && !self.stop { -self.solve(c, -beta, -alpha, false) } else { v }
            };
            if self.stop { return 0; }
            if v > best { best = v; bestmv = sq as u8 + 1; if v > alpha { alpha = v; if alpha >= beta { break; } } }
        }
        if tt_ok {
            let bound = if best >= beta { B_LOWER } else if best <= a0 { B_UPPER } else { B_EXACT };
            self.store(h, K_END, empties as i32, best, bound, bestmv);
        }
        best
    }

    // exactly one empty square left
    fn solve1(&mut self, b: Board, _passed: bool) -> i32 {
        self.nodes += 1;
        let empty = !(b.p | b.o);
        if empty == 0 { return final_diff(&b); }
        let sq = empty.trailing_zeros() as usize;
        let f = b.flips(sq);
        if f != 0 { return -final_diff(&b.play_flips(sq, f)); }
        let s = b.swap(); let f = s.flips(sq);
        if f != 0 { return final_diff(&s.play_flips(sq, f)); }
        final_diff(&b)
    }
}

impl Searcher {
    /// Choose a move for the side to move. `black`/`white` are bitboards; `black_to_move` picks the mover.
    pub fn search_root(&mut self, black: u64, white: u64, black_to_move: bool, p: &Params) -> Result {
        let b = if black_to_move { Board { p: black, o: white } } else { Board { p: white, o: black } };
        let f0 = self.ev.l.feat(black, white);
        let t0 = (self.now)();
        self.nodes = 0; self.stop = false; self.deadline = t0 + p.time_ms;
        let mut mvs = vec![]; { let mut m = b.moves(); while m != 0 { mvs.push(m.trailing_zeros() as usize); m &= m - 1; } }
        if mvs.is_empty() { return Result { mv: -1, score: 0, depth: 0, kind: 0, nodes: 0 }; }
        if mvs.len() == 1 { return Result { mv: mvs[0] as i32, score: 0, depth: 0, kind: 0, nodes: 1 }; }
        let empties = b.empties();
        let cb = if black_to_move { 1u8 } else { 2u8 };
        let child = |s: &Searcher, sq: usize| -> (Board, Feat) {
            let fl = b.flips(sq); let mut cf = f0; s.ev.l.apply(&mut cf, cb, sq, fl); (b.play_flips(sq, fl), cf)
        };

        // weak levels: a fixed shallow look at every move with random noise on the values
        if p.noise > 0 {
            let mut best = mvs[0]; let mut bestv = -INF * 2;
            for &sq in &mvs {
                let (c, cf) = child(self, sq);
                let v = -self.mid(c, &cf, !black_to_move, p.max_depth - 1, -INF, INF, false);
                let r = (self.rand() % 2001) as i32 - 1000;
                let v = v + r * p.noise / 1000;
                if v > bestv { bestv = v; best = sq; }
            }
            return Result { mv: best as i32, score: bestv, depth: p.max_depth, kind: 0, nodes: self.nodes };
        }

        // opening variety: moves that are about equally good are chosen at random, so games differ
        if p.variety > 0 && empties >= 48 {
            let d = p.max_depth.min(8).max(2);
            let mut vals: Vec<(usize, i32)> = vec![]; let mut bestv = -INF * 2;
            for &sq in &mvs {
                let (c, cf) = child(self, sq);
                let v = -self.mid(c, &cf, !black_to_move, d - 1, -INF, INF, false);
                if v > bestv { bestv = v; } vals.push((sq, v));
            }
            let ok: Vec<usize> = vals.iter().filter(|x| x.1 >= bestv - p.variety).map(|x| x.0).collect();
            let pick = ok[(self.rand() % ok.len() as u64) as usize];
            let v = vals.iter().find(|x| x.0 == pick).unwrap().1;
            return Result { mv: pick as i32, score: v, depth: d, kind: 0, nodes: self.nodes };
        }

        // 1. heuristic iterative deepening (also the fallback and the move order for the solvers)
        let solving = empties <= p.wld.max(p.exact);
        let heur_deadline = if solving { t0 + (p.time_ms * 0.18).min(900.0) } else { self.deadline };
        let final_deadline = self.deadline;
        self.deadline = heur_deadline;
        let mut order: Vec<(usize, i32)> = mvs.iter().map(|&s| (s, 0)).collect();
        let mut best = mvs[0]; let mut best_v = 0; let mut depth_done = 0;
        let maxd = p.max_depth.min(empties as i32);
        for d in 1..=maxd {
            let mut alpha = -INF; let mut it_best: Option<(usize, i32)> = None;
            let mut scores: Vec<(usize, i32)> = Vec::with_capacity(order.len());
            for (i, &(sq, _)) in order.iter().enumerate() {
                let (c, cf) = child(self, sq);
                let v = if i == 0 { -self.mid(c, &cf, !black_to_move, d - 1, -INF, INF, false) } else {
                    let v = -self.mid(c, &cf, !black_to_move, d - 1, -alpha - 1, -alpha, false);
                    if v > alpha && !self.stop { -self.mid(c, &cf, !black_to_move, d - 1, -INF, -alpha, false) } else { v }
                };
                if self.stop { break; }
                scores.push((sq, if i == 0 || v > alpha { v } else { alpha.min(v) }));
                if i == 0 || v > alpha { if it_best.is_none() || v > alpha { alpha = v; it_best = Some((sq, v)); } }
            }
            if let Some((sq, v)) = it_best { if !self.stop || scores.len() > 0 { best = sq; best_v = v; } }
            if self.stop { break; }
            depth_done = d;
            // next iteration: best first, then by this iteration's bounds
            scores.sort_by(|a, b2| b2.1.cmp(&a.1));
            order = scores;
            if order.len() < mvs.len() { break; }
            if (self.now)() - t0 > p.time_ms * 0.55 && !solving { break; }   // the next depth would not finish
        }
        // 2. exact / win-loss solve of the endgame
        if solving {
            self.stop = false; self.deadline = final_deadline;
            let exact = empties <= p.exact;
            let (lo, hi) = if exact { (-64, 64) } else { (-1, 1) };
            let mut alpha = lo; let mut sbest: Option<(usize, i32)> = None; let mut done = true;
            for (i, &(sq, _)) in order.iter().enumerate() {
                let (c, _) = child(self, sq);
                let v = if i == 0 { -self.solve(c, -hi, -alpha, false) } else {
                    let v = -self.solve(c, -alpha - 1, -alpha, false);
                    if v > alpha && !self.stop { -self.solve(c, -hi, -alpha, false) } else { v }
                };
                if self.stop { done = false; break; }
                if sbest.is_none() || v > alpha { alpha = alpha.max(v); sbest = Some((sq, v)); }
                if !exact && v >= 1 { break; }   // a proven win is enough
            }
            if done { if let Some((sq, v)) = sbest { return Result { mv: sq as i32, score: v, depth: empties as i32, kind: if exact { 1 } else { 2 }, nodes: self.nodes }; } }
        }
        Result { mv: best as i32, score: best_v, depth: depth_done, kind: 0, nodes: self.nodes }
    }
}

impl Searcher {
    /// Search value of a position in discs for black (exact when few empties remain). Used to label training data.
    pub fn value_at(&mut self, black: u64, white: u64, black_to_move: bool, depth: i32, exact: u32) -> f32 {
        let b = if black_to_move { Board { p: black, o: white } } else { Board { p: white, o: black } };
        self.stop = false; self.deadline = f64::MAX;
        let v = if b.empties() <= exact { self.solve(b, -64, 64, false) as f32 }
                else { let f = self.ev.l.feat(black, white); self.mid(b, &f, black_to_move, depth, -INF, INF, false) as f32 / SCALE as f32 };
        if black_to_move { v } else { -v }
    }
}
