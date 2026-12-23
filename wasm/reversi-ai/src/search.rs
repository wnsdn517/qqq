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
/// The shallow depth that predicts depth `d` keeps its parity: scores swing with who moved last.
pub fn mpc_gap(d: i32) -> i32 { d - (d / 4 * 2 + (d & 1)).max(1) }
/// What a side without a move does. FORCED: it passes, and may pass only then. FREE: it may also pass with moves
/// at hand; two passes in a row end the game. NONE: it has lost, unless the board is full.
pub const FORCED: u8 = 0; pub const FREE: u8 = 1; pub const NONE: u8 = 2;
pub const PASS: usize = 64;             // a chosen pass, as a move
const PASSED: u64 = 0x5851_F42D_4C95_7F2D; // the position after a pass is another one when passes are free
pub static mut TUNE: [i32; 8] = [40, 24, 20, 8, 6, 4, 13, 18];   // mobility, corner mobility, corner move, parity, tt min empties, fast-first min empties, learned order min empties, with a look ahead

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
    rule: u8,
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
        Searcher { ev: Eval::new(), tt: vec![Entry::default(); n], mask: n - 1, nodes: 0, deadline: f64::MAX, stop: false, now, rng: 0x2545_F491_4F6C_DD1D, parity_q: QUAD, mpc_t: 0.0, rule: FORCED }
    }
    pub fn clear_tt(&mut self) { for e in self.tt.iter_mut() { *e = Entry::default(); } }
    pub fn set_rule(&mut self, r: u8) { if r != self.rule { self.rule = r; self.clear_tt(); } }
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
        let free = self.rule == FREE;
        if mvs == 0 {
            if self.rule == NONE { return if b.empties() == 0 { final_diff(&b) * SCALE } else { -WIN_SCORE }; }
            if passed { return final_diff(&b) * SCALE; }
            return -self.mid(b.pass(), f, !black, depth, -beta, -alpha, true);
        }
        let end = if free && passed { final_diff(&b) * SCALE } else { -INF };      // passing too would end it here
        if end >= beta { return end; }
        if depth <= 0 { return self.leaf(&b, f, black).max(end); }
        let h = if free && passed { hash(&b) ^ PASSED } else { hash(&b) };
        let mut ttmv = 0usize;
        if let Some(e) = self.probe(h, K_MID) {
            ttmv = e.mv as usize;
            if e.depth as i32 >= depth {
                let v = e.val as i32;
                match e.bound { B_EXACT => return v, B_LOWER if v >= beta => return v, B_UPPER if v <= alpha => return v, _ => {} }
            }
        }
        // Multi-ProbCut: a shallow search predicts the deep value; when it is far outside the window, cut
        if self.mpc_t > 0.0 && depth >= 4 && self.ev.ready && !(free && passed) {
            let dd = if depth as usize <= crate::mpc_tab::MPC_MAXD { depth as usize } else { crate::mpc_tab::MPC_MAXD - ((crate::mpc_tab::MPC_MAXD ^ depth as usize) & 1) };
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
        let mut list: [(i32, u8, u64); 40] = [(0, 0, 0); 40];
        let mut n = 0;
        let cb = if black { 1u8 } else { 2u8 };
        while mvs != 0 {
            let sq = mvs.trailing_zeros() as usize; mvs &= mvs - 1;
            let fl = b.flips(sq);
            let c = b.play_flips(sq, fl);
            let sc = if ttmv != 0 && sq + 1 == ttmv { 1 << 24 } else if depth >= 3 {
                let mut cf = *f; self.ev.l.apply(&mut cf, cb, sq, fl);
                let mo = moves_of(c.p, c.o).count_ones() as i32;
                -self.leaf(&c, &cf, !black) - mo * 8
            } else {
                let mo = moves_of(c.p, c.o).count_ones() as i32;
                (if (1u64 << sq) & 0x8100_0000_0000_0081 != 0 { 1 << 12 } else { 0 }) - mo * 64
            };
            list[n] = (sc, sq as u8, fl); n += 1;
        }
        if free && !passed { list[n] = (if ttmv == PASS + 1 { 1 << 24 } else if depth >= 3 { -self.leaf(&b.pass(), f, !black) } else { 0 }, PASS as u8, 0); n += 1; }
        let a0 = alpha; let mut best = end; let mut bestmv = if end > -INF { PASS as u8 + 1 } else { 0 };
        if end > alpha { alpha = end; }
        for i in 0..n {
            // selection sort step: bring the best remaining move forward
            let mut bi = i; for j in i + 1..n { if list[j].0 > list[bi].0 { bi = j; } }
            list.swap(i, bi);
            let (_, sq, fl) = list[i]; let sq = sq as usize;
            let away = sq == PASS;
            let c = if away { b.pass() } else { b.play_flips(sq, fl) };
            let mut cf = *f; if !away { self.ev.l.apply(&mut cf, cb, sq, fl); }
            let v = if i == 0 { -self.mid(c, &cf, !black, depth - 1, -beta, -alpha, away) } else {
                let v = -self.mid(c, &cf, !black, depth - 1, -alpha - 1, -alpha, away);
                if v > alpha && v < beta && !self.stop { -self.mid(c, &cf, !black, depth - 1, -beta, -alpha, away) } else { v }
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
        let rule = self.rule; let free = rule == FREE;
        if rule == FORCED { if empties <= 1 { return self.solve1(b, passed); } } else if empties == 0 { return final_diff(&b); }
        self.nodes += 1; self.check_time(); if self.stop { return 0; }
        let mut mvs = b.moves();
        if mvs == 0 {
            if rule == NONE { return -64; }
            if passed { return final_diff(&b); }
            return -self.solve(b.pass(), -beta, -alpha, true);
        }
        let end = if free && passed { final_diff(&b) } else { -INF };
        if end >= beta { return end; }
        let tune = unsafe { TUNE };
        let tt_ok = empties >= tune[4] as u32;
        let h = if !tt_ok { 0 } else if free && passed { hash(&b) ^ PASSED } else { hash(&b) };
        let mut ttmv = 0usize;
        if tt_ok {
            if let Some(e) = self.probe(h, K_END) {
                ttmv = e.mv as usize;
                let v = e.val as i32;
                match e.bound { B_EXACT => return v, B_LOWER if v >= beta => return v, B_UPPER if v <= alpha => return v, _ => {} }
            }
        }
        if empties >= 6 && empties <= 25 && rule != NONE {
            // stable discs bound the final score from both sides
            let all = b.p | b.o;
            let ub = 64 - 2 * crate::stable::stable(b.o, all).count_ones() as i32;
            if ub <= alpha { return ub; }
            let lb = 2 * crate::stable::stable(b.p, all).count_ones() as i32 - 64;
            if lb >= beta { return lb; }
        }
        let empty = !(b.p | b.o);
        let odd = self.quad_parity(empty);
        let mut list: [(i32, u8, u64); 40] = [(0, 0, 0); 40];
        let mut n = 0;
        let fast = empties > tune[5] as u32;
        // far from the end the learned evaluation orders the moves: its cost is nothing next to the tree below
        let learned = empties >= tune[6] as u32 && self.ev.ready;
        let f = if learned { Some(self.ev.l.feat(b.p, b.o)) } else { None };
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
                if let Some(f) = &f {
                    let mut cf = *f; self.ev.l.apply(&mut cf, 1, sq, fl);
                    let v = if empties >= tune[7] as u32 { -self.mid(c, &cf, false, 2, -INF, INF, false) } else { -self.leaf(&c, &cf, false) };
                    if self.stop { return 0; }
                    sc += v / 4;
                }
                if ttmv != 0 && sq + 1 == ttmv { sc += 1 << 20; }
            } else if (1u64 << sq) & odd != 0 { sc += 1; }
            list[n] = (sc, sq as u8, fl); n += 1;
        }
        if free && !passed { list[n] = (if ttmv == PASS + 1 { 1 << 20 } else { -(moves_of(b.o, b.p).count_ones() as i32) * tune[0] }, PASS as u8, 0); n += 1; }
        let a0 = alpha; let mut best = end; let mut bestmv = if end > -INF { PASS as u8 + 1 } else { 0 };
        if end > alpha { alpha = end; }
        for i in 0..n {
            if fast || i == 0 { let mut bi = i; for j in i + 1..n { if list[j].0 > list[bi].0 { bi = j; } } list.swap(i, bi); }
            let (_, sq, fl) = list[i]; let sq = sq as usize;
            let away = sq == PASS;
            let c = if away { b.pass() } else { b.play_flips(sq, fl) };
            let v = if i == 0 { -self.solve(c, -beta, -alpha, away) } else {
                let v = -self.solve(c, -alpha - 1, -alpha, away);
                if v > alpha && v < beta && !self.stop { -self.solve(c, -beta, -alpha, away) } else { v }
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
    // a root move by the heuristic search / the solver; `over`: a pass answers a pass and ends the game
    fn try_mid(&mut self, b: &Board, f0: &Feat, black: bool, sq: usize, over: bool, d: i32, alpha: i32, beta: i32) -> i32 {
        if sq == PASS { return if over { final_diff(b) * SCALE } else { -self.mid(b.pass(), f0, !black, d - 1, -beta, -alpha, true) }; }
        let fl = b.flips(sq); let mut cf = *f0; self.ev.l.apply(&mut cf, if black { 1 } else { 2 }, sq, fl);
        -self.mid(b.play_flips(sq, fl), &cf, !black, d - 1, -beta, -alpha, false)
    }
    fn try_solve(&mut self, b: &Board, sq: usize, over: bool, alpha: i32, beta: i32) -> i32 {
        if sq == PASS { return if over { final_diff(b) } else { -self.solve(b.pass(), -beta, -alpha, true) }; }
        -self.solve(b.play(sq), -beta, -alpha, false)
    }

    /// Choose a move for the side to move. `black`/`white` are bitboards; `black_to_move` picks the mover.
    /// Under the rule FREE the answer may be PASS, and `passed` says that the other side has just passed.
    pub fn search_root(&mut self, black: u64, white: u64, black_to_move: bool, passed: bool, p: &Params) -> Result {
        let b = if black_to_move { Board { p: black, o: white } } else { Board { p: white, o: black } };
        let bk = black_to_move;
        let f0 = self.ev.l.feat(black, white);
        let t0 = (self.now)();
        self.nodes = 0; self.stop = false; self.deadline = t0 + p.time_ms;
        let mut mvs = vec![]; { let mut m = b.moves(); while m != 0 { mvs.push(m.trailing_zeros() as usize); m &= m - 1; } }
        if mvs.is_empty() { return Result { mv: -1, score: 0, depth: 0, kind: 0, nodes: 0 }; }
        if self.rule == FREE { mvs.push(PASS); }      // last: between equals it plays on
        if mvs.len() == 1 { return Result { mv: mvs[0] as i32, score: 0, depth: 0, kind: 0, nodes: 1 }; }
        let empties = b.empties();

        // weak levels: a fixed shallow look at every move with random noise on the values
        if p.noise > 0 {
            let mut best = mvs[0]; let mut bestv = -INF * 2;
            for &sq in &mvs {
                let v = self.try_mid(&b, &f0, bk, sq, passed, p.max_depth, -INF, INF);
                let r = (self.rand() % 2001) as i32 - 1000;
                let v = v + r * p.noise / 1000;
                if v > bestv { bestv = v; best = sq; }
            }
            return Result { mv: best as i32, score: bestv, depth: p.max_depth, kind: 0, nodes: self.nodes };
        }

        // 1. heuristic iterative deepening (also the fallback and the move order for the solvers)
        let varied = p.variety > 0 && empties >= 48;
        let solving = empties <= p.wld.max(p.exact);
        let final_deadline = self.deadline;
        if solving { self.deadline = t0 + (p.time_ms * 0.18).min(1500.0); } else if varied { self.deadline = t0 + p.time_ms * 0.7; }
        let mut order: Vec<(usize, i32)> = mvs.iter().map(|&s| (s, 0)).collect();
        let mut best = mvs[0]; let mut best_v = 0; let mut depth_done = 0;
        let maxd = p.max_depth.min(empties as i32);
        for d in 1..=maxd {
            let mut alpha = -INF; let mut it_best: Option<(usize, i32)> = None;
            let mut scores: Vec<(usize, i32)> = Vec::with_capacity(order.len());
            for (i, &(sq, _)) in order.iter().enumerate() {
                let v = if i == 0 { self.try_mid(&b, &f0, bk, sq, passed, d, -INF, INF) } else {
                    let v = self.try_mid(&b, &f0, bk, sq, passed, d, alpha, alpha + 1);
                    if v > alpha && !self.stop { self.try_mid(&b, &f0, bk, sq, passed, d, alpha, INF) } else { v }
                };
                if self.stop { break; }
                scores.push((sq, if i == 0 || v > alpha { v } else { alpha.min(v) }));
                if it_best.is_none() || v > alpha { alpha = v; it_best = Some((sq, v)); }
            }
            if let Some((sq, v)) = it_best { best = sq; best_v = v; }
            if self.stop { break; }
            depth_done = d;
            // next iteration: best first, then by this iteration's bounds
            scores.sort_by(|a, b2| b2.1.cmp(&a.1));
            order = scores;
            if (self.now)() - t0 > (self.deadline - t0) * 0.6 && !solving { break; }   // the next depth would not finish
        }
        // opening variety: any move that the same search finds about as good may be played, so games differ
        if varied && depth_done > 0 && best != PASS {
            self.stop = false; self.deadline = final_deadline;
            let floor = best_v - p.variety; let mut ok = vec![best];
            for &(sq, _) in &order {
                if sq == best || sq == PASS { continue; }
                let v = self.try_mid(&b, &f0, bk, sq, passed, depth_done, floor - 1, floor);
                if self.stop { break; }
                if v >= floor { ok.push(sq); }
            }
            best = ok[(self.rand() % ok.len() as u64) as usize];
        }
        // 2. exact / win-loss solve of the endgame
        if solving {
            self.stop = false; self.deadline = final_deadline;
            let exact = empties <= p.exact;
            let (lo, hi) = if exact { (-64, 64) } else { (-1, 1) };
            let mut alpha = lo; let mut sbest: Option<(usize, i32)> = None; let mut done = true;
            for (i, &(sq, _)) in order.iter().enumerate() {
                let v = if i == 0 { self.try_solve(&b, sq, passed, alpha, hi) } else {
                    let v = self.try_solve(&b, sq, passed, alpha, alpha + 1);
                    if v > alpha && !self.stop { self.try_solve(&b, sq, passed, alpha, hi) } else { v }
                };
                if self.stop { done = false; break; }
                if sbest.is_none() || v > alpha { alpha = alpha.max(v); sbest = Some((sq, v)); }
                if !exact && v >= 1 { break; }   // a proven win is enough
            }
            if done { if let Some((sq, v)) = sbest { return Result { mv: sq as i32, score: v, depth: empties as i32, kind: if exact { 1 } else { 2 }, nodes: self.nodes }; } }
            // out of time, but a move already shown to win is better than a guess
            if let Some((sq, v)) = sbest { if v > 0 { return Result { mv: sq as i32, score: v, depth: empties as i32, kind: 2, nodes: self.nodes }; } }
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
