// Quoridor AI search, a line-for-line port of aiModule() in web/quoridor.html
// (alpha-beta with PVS, LMR, transposition tables, staged wall candidates,
// root trap/shield plans). The page keeps the driver (iterative deepening,
// pondering, the parallel root search) in JS and calls in here for the
// search itself. At a fixed depth this returns the same moves and scores as
// the JS search: keep the two in step when either changes.
//
// No bindings: the page reads and writes an i32 buffer (io_ptr) and calls
// the exported functions; `now` (Date.now) is the only import.
#![allow(static_mut_refs)]

use std::collections::HashMap;

const NCELL: usize = 81;
const INF: i32 = 999;
const WIN: i32 = 100000;
const NEG: i32 = -1_000_000_000; // stands for -Infinity
const POS: i32 = 1_000_000_000;
const DSTEP: [i32; 4] = [9, -9, 1, -1]; // down, up, right, left
const MAXPLY: usize = 128;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    fn now() -> f64;
}
// native builds (the self-play driver, src/bin/selfplay.rs): wall-clock milliseconds
#[cfg(not(target_arch = "wasm32"))]
unsafe fn now() -> f64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0) }

// distance-field buffers (two per ply, plus the root plan buffers); accessed through raw pointers only
static mut FIELDS: [[i16; NCELL]; 2 * MAXPLY + 4] = [[0; NCELL]; 2 * MAXPLY + 4];
const PLAN0: usize = 2 * MAXPLY;
const PLAN1: usize = 2 * MAXPLY + 1;

#[inline(always)]
fn fp(i: usize) -> *mut i16 {
    unsafe { std::ptr::addr_of_mut!(FIELDS[i]) as *mut i16 }
}
#[inline(always)]
fn rd(p: *const i16, i: usize) -> i32 {
    unsafe { *p.add(i) as i32 }
}

struct TT {
    mask: u32,
    gen: u32,
    k1: Vec<i32>,
    k2: Vec<i32>,
    s: Vec<i32>,
    m: Vec<i16>,
    d: Vec<i8>,
    f: Vec<u8>,
    age: Vec<u16>,
}
impl TT {
    fn new(bits: u32) -> TT {
        let n = 1usize << bits;
        TT { mask: (n - 1) as u32, gen: 1, k1: vec![0; n], k2: vec![0; n], s: vec![0; n], m: vec![0; n], d: vec![0; n], f: vec![0; n], age: vec![0; n] }
    }
    fn clear(&mut self) {
        self.d.iter_mut().for_each(|x| *x = 0);
        self.age.iter_mut().for_each(|x| *x = 0);
        self.gen = 1;
    }
}

#[derive(Clone, Copy)]
struct List<const N: usize> {
    n: usize,
    a: [i32; N],
}
impl<const N: usize> List<N> {
    fn new() -> Self { List { n: 0, a: [0; N] } }
    fn push(&mut self, x: i32) { self.a[self.n] = x; self.n += 1; }
    fn has(&self, x: i32) -> bool { self.a[..self.n].contains(&x) }
    fn s(&self) -> &[i32] { &self.a[..self.n] }
}

struct Eng {
    zp: [[[u32; NCELL]; 2]; 2], // [player][half][cell]
    zw: [[u32; 128]; 2],
    zt: [u32; 2],
    zl: [[[u32; 11]; 2]; 2],
    nb: [i16; NCELL * 4],
    // position
    h: [u8; 64],
    v: [u8; 64],
    p: [i32; 2],
    w: [i32; 2],
    turn: usize,
    k1: i32,
    k2: i32,
    wh: u32,
    // bit i: the pawn on cell i can step down (dn) / right (rt); kept in step with h, v
    dn: u128,
    rt: u128,
    om: [u8; NCELL], // bit k: direction k (down, up, right, left) open
    // options
    wall_value: [i32; 11],
    rep_pen: i32,
    trail_pen: i32,
    defend: bool,
    traps: bool,
    traps_lvl: i32,
    lmr: bool,
    trail: List<3>,
    // learned evaluation (see nn_score): on, scale, sizes, weights L1[nin*h1] B1 L2[h2*h1] B2 L3 b3
    nn_on: bool,
    nn_add: bool,
    nn_late: i32,
    // nn_pure > 0 (with nn_add): the net alone while this many walls or more are left in all
    nn_pure: i32,
    // jail detection: the detour the other side's next walls (up to jail_k) can force, x jail_w
    jail_k: i32,
    shield_k: i32,
    // candidate generator: frag (route-narrowing walls everywhere), root_mix (root walls
    // ranked with 2-wall set-ups and defence against the opponent's next wall)
    frag_on: bool,
    root_mix: bool,
    prune: i32,
    root_all: i32,
    // full_at: with this many walls or fewer left in all, every legal wall at every node (an exact search)
    full_at: i32,
    // pairs: at the root, the opponent's best 2-wall plans against us (all first walls, not greedy);
    // their first walls (set-ups that gain little now) join the opponent's candidates at odd plies
    pairs: bool,
    opp_setups: Vec<i32>,
    jail_w: i32,
    jail_cache: HashMap<u64, i32>,
    nn_k: f64,
    nn_dims: (usize, usize, usize),
    nn_w: Vec<i32>,
    pol_on: bool,
    pol_root: usize,
    pol_in: usize,
    // layer-1 sums of the pawns and walls, in each player's frame (kept up to date by do/undo_move)
    nn_acc: [[i32; 512]; 2],
    // tables
    keep: Option<TT>,
    scratch: Option<TT>,
    use_keep: bool,
    strict: bool,
    keep_config: i32,
    keep_root: (i32, i32, bool),
    // search state
    nodes: u32,
    aborted: bool,
    can_abort: bool,
    root_best: i32,
    deadline: f64,
    seen: HashMap<u64, i32>,
    killers: [[i32; 2]; MAXPLY],
    hist: [i32; 456],
    field_ref: [i32; MAXPLY],
    field_wh: [u32; MAXPLY],
    bw_got: [i32; 128],
    bw_vis: [i32; NCELL],
    bw_stack: [i16; NCELL],
    bw_stamp: i32,
    wall_dist: [i16; 256],
    wall_dist_tag: [i32; 128],
    wall_tag: i32,
    io: [i32; 4096],
}

static mut E: Option<Box<Eng>> = None;
fn eng() -> &'static mut Eng {
    unsafe { E.as_mut().unwrap() }
}

impl Eng {
    fn new() -> Box<Eng> {
        // Zobrist keys: the same xorshift and order as the JS, so keys match.
        let mut seed: u32 = 0x9e3779b9;
        let mut rnd = || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed
        };
        let mut zp = [[[0u32; NCELL]; 2]; 2];
        for pl in 0..2 {
            for i in 0..NCELL {
                zp[pl][0][i] = rnd();
                zp[pl][1][i] = rnd();
            }
        }
        let mut zw = [[0u32; 128]; 2];
        for i in 0..128 {
            zw[0][i] = rnd();
            zw[1][i] = rnd();
        }
        let zt = [rnd(), rnd()];
        let mut zl = [[[0u32; 11]; 2]; 2];
        for pl in 0..2 {
            for i in 0..11 {
                zl[pl][0][i] = rnd();
                zl[pl][1][i] = rnd();
            }
        }
        let mut nb = [-1i16; NCELL * 4];
        for i in 0..NCELL {
            let (r, c, b) = ((i / 9) as i16, (i % 9) as i16, i * 4);
            let ii = i as i16;
            if r < 8 { nb[b] = ii + 9; }
            if r > 0 { nb[b + 1] = ii - 9; }
            if c < 8 { nb[b + 2] = ii + 1; }
            if c > 0 { nb[b + 3] = ii - 1; }
        }
        Box::new(Eng {
            zp, zw, zt, zl, nb,
            h: [0; 64], v: [0; 64], p: [4, 76], w: [10, 10], turn: 0, k1: 0, k2: 0, wh: 0,
            dn: 0, rt: 0, om: [0; NCELL],
            wall_value: [0, 9, 17, 24, 30, 35, 39, 42, 44, 46, 48], rep_pen: 15, trail_pen: 12,
            defend: true, traps: false, traps_lvl: 0, lmr: false, trail: List::new(),
            nn_on: false, nn_add: false, nn_late: 0, nn_pure: 0, jail_k: 0, jail_w: 0, shield_k: 0, frag_on: false, root_mix: false, prune: 0, root_all: 0, full_at: 0, pairs: false, opp_setups: Vec::new(), jail_cache: HashMap::new(), nn_k: 40.0, nn_dims: (0, 0, 0), nn_w: Vec::new(), nn_acc: [[0; 512]; 2], pol_on: false, pol_root: 24, pol_in: 8,
            keep: None, scratch: None, use_keep: false, strict: true, keep_config: -1, keep_root: (0, 0, false),
            nodes: 0, aborted: false, can_abort: false, root_best: -1, deadline: 0.0,
            seen: HashMap::new(), killers: [[-1; 2]; MAXPLY], hist: [0; 456],
            field_ref: [-1; MAXPLY], field_wh: [0; MAXPLY],
            bw_got: [0; 128], bw_vis: [0; NCELL], bw_stack: [0; NCELL], bw_stamp: 0,
            wall_dist: [0; 256], wall_dist_tag: [0; 128], wall_tag: 0,
            io: [0; 4096],
        })
    }

    #[inline(always)]
    fn tt(&mut self) -> &mut TT {
        if self.use_keep { self.keep.as_mut().unwrap() } else { self.scratch.as_mut().unwrap() }
    }
    #[inline(always)]
    fn tt_key(&self) -> u64 {
        (((self.k1 as u32) & 0x1fffff) as u64) << 32 | (self.k2 as u32) as u64
    }
    fn tt_probe(&mut self) -> i32 {
        let (k1, k2, strict) = (self.k1, self.k2, self.strict);
        let t = self.tt();
        let i = ((k2 as u32) & t.mask) & !1;
        for j in i..i + 2 {
            let j = j as usize;
            if t.d[j] != 0 && t.k1[j] == k1 && t.k2[j] == k2 && (!strict || t.age[j] as u32 == t.gen) {
                return j as i32;
            }
        }
        -1
    }
    fn tt_store(&mut self, d: i32, sc: i32, fl: u8, m: i32) {
        let (k1, k2, strict) = (self.k1, self.k2, self.strict);
        let t = self.tt();
        let i = (((k2 as u32) & t.mask) & !1) as usize;
        let gen = t.gen;
        let mut j: i32 = -1;
        for x in i..i + 2 {
            if t.d[x] != 0 && t.k1[x] == k1 && t.k2[x] == k2 { j = x as i32; break; }
        }
        let j = if j < 0 {
            let score = |x: usize| -> i32 {
                if t.d[x] == 0 || (strict && t.age[x] as u32 != gen) { -1000 } else { (if t.age[x] as u32 == gen { 100 } else { 0 }) + t.d[x] as i32 }
            };
            if score(i) <= score(i + 1) { i } else { i + 1 }
        } else {
            let j = j as usize;
            if t.age[j] as u32 == gen && t.d[j] as i32 > d { return; } // keep the deeper result of this move
            j
        };
        t.k1[j] = k1; t.k2[j] = k2; t.s[j] = sc; t.m[j] = m as i16; t.d[j] = d.min(127) as i8; t.f[j] = fl; t.age[j] = gen as u16;
    }

    #[inline(always)]
    fn blocked(&self, b: usize, k: usize) -> bool {
        (self.om[b >> 2] >> k) & 1 == 0
    }
    #[inline(always)]
    fn open_dir(&self, i: i32, d: usize) -> bool {
        let b = i as usize * 4 + d;
        if self.nb[b] < 0 { return false; }
        !self.blocked(b, d)
    }
    fn dn_ok(&self, i: usize) -> bool {
        let (r, c) = (i / 9, i % 9);
        r < 8 && !(c < 8 && self.h[r * 8 + c] != 0) && !(c > 0 && self.h[r * 8 + c - 1] != 0)
    }
    fn rt_ok(&self, i: usize) -> bool {
        let (r, c) = (i / 9, i % 9);
        c < 8 && !(r < 8 && self.v[r * 8 + c] != 0) && !(r > 0 && self.v[(r - 1) * 8 + c] != 0)
    }
    fn set_bit(m: &mut u128, i: usize, on: bool) { if on { *m |= 1u128 << i; } else { *m &= !(1u128 << i); } }
    fn edges_all(&mut self) {
        self.dn = 0; self.rt = 0;
        for i in 0..NCELL {
            if self.dn_ok(i) { self.dn |= 1u128 << i; }
            if self.rt_ok(i) { self.rt |= 1u128 << i; }
        }
        for i in 0..NCELL {
            let mut m = 0u8;
            if (self.dn >> i) & 1 != 0 { m |= 1; }
            if i >= 9 && (self.dn >> (i - 9)) & 1 != 0 { m |= 2; }
            if (self.rt >> i) & 1 != 0 { m |= 4; }
            if i % 9 > 0 && (self.rt >> (i - 1)) & 1 != 0 { m |= 8; }
            self.om[i] = m;
        }
    }
    #[inline(always)]
    fn set_om(&mut self, i: usize, bit: u8, on: bool) { if on { self.om[i] |= bit; } else { self.om[i] &= !bit; } }
    // every cell one step from the set `f`
    #[inline(always)]
    fn expand(&self, f: u128) -> u128 {
        ((f & self.dn) << 9) | ((f >> 9) & self.dn) | ((f & self.rt) << 1) | ((f >> 1) & self.rt)
    }
    // BFS one layer at a time over 81-bit sets: a few shifts per layer
    // instead of four wall checks per cell
    fn dist_field(&mut self, player: usize, out: *mut i16) {
        unsafe {
            for i in 0..NCELL { *out.add(i) = INF as i16; }
            let mut front: u128 = if player == 0 { 0x1ffu128 << 72 } else { 0x1ff };
            let mut seen = front;
            let mut d = 0i16;
            while front != 0 {
                let mut x = front;
                while x != 0 { let i = x.trailing_zeros() as usize; *out.add(i) = d; x &= x - 1; }
                d += 1;
                front = self.expand(front) & !seen;
                seen |= front;
            }
        }
    }
    fn dist_to(&mut self, player: usize) -> i32 {
        let target = 1u128 << self.p[player];
        let mut front: u128 = if player == 0 { 0x1ffu128 << 72 } else { 0x1ff };
        if front & target != 0 { return 0; }
        let mut seen = front;
        let mut d = 0;
        loop {
            d += 1;
            front = self.expand(front) & !seen;
            if front == 0 { return INF; }
            if front & target != 0 { return d; }
            seen |= front;
        }
    }
    fn pawn_moves(&self, pl: usize) -> List<6> {
        let (me, op) = (self.p[pl], self.p[1 - pl]);
        let mut out = List::<6>::new();
        for k in 0..4 {
            if !self.open_dir(me, k) { continue; }
            let j = me + DSTEP[k];
            if j != op { out.push(j); continue; }
            if self.open_dir(op, k) { out.push(op + DSTEP[k]); continue; }
            let sides: [usize; 2] = if k < 2 { [2, 3] } else { [0, 1] };
            for sd in sides { if self.open_dir(op, sd) { out.push(op + DSTEP[sd]); } }
        }
        out
    }
    fn wall_free(&self, r: i32, c: i32, o: i32) -> bool {
        if r < 0 || c < 0 || r >= 8 || c >= 8 { return false; }
        let i = (r * 8 + c) as usize;
        if o == 0 { self.h[i] == 0 && !(c > 0 && self.h[i - 1] != 0) && !(c < 7 && self.h[i + 1] != 0) && self.v[i] == 0 }
        else { self.v[i] == 0 && !(r > 0 && self.v[i - 8] != 0) && !(r < 7 && self.v[i + 8] != 0) && self.h[i] == 0 }
    }
    #[inline(always)]
    fn set_wall(&mut self, key: i32, val: u8) {
        let idx = (key & 63) as usize;
        let (r, c) = (idx >> 3, idx & 7);
        let a = r * 9 + c;
        if key >> 6 != 0 {
            self.v[idx] = val;
            let b = a + 9;
            let (x, y) = (self.rt_ok(a), self.rt_ok(b));
            Self::set_bit(&mut self.rt, a, x); Self::set_bit(&mut self.rt, b, y);
            self.set_om(a, 4, x); self.set_om(a + 1, 8, x); self.set_om(b, 4, y); self.set_om(b + 1, 8, y);
        } else {
            self.h[idx] = val;
            let b = a + 1;
            let (x, y) = (self.dn_ok(a), self.dn_ok(b));
            Self::set_bit(&mut self.dn, a, x); Self::set_bit(&mut self.dn, b, y);
            self.set_om(a, 1, x); self.set_om(a + 9, 2, x); self.set_om(b, 1, y); self.set_om(b + 9, 2, y);
        }
    }
    fn at_goal(&self, pl: usize) -> bool { self.p[pl] / 9 == if pl == 0 { 8 } else { 0 } }

    // d0, d1: the two players' distances
    fn evaluate(&mut self, pl: usize, d0: i32, d1: i32) -> i32 {
        let op = 1 - pl;
        let (d_me, d_op) = if pl == 0 { (d0, d1) } else { (d1, d0) };
        if self.w[op] == 0 && d_me <= d_op { return WIN / 2 - d_me; }
        if self.w[pl] == 0 && d_op < d_me { return -WIN / 2 + 3 * d_op - 2 * d_me - 4 * self.w[op]; }
        let hand = 10 * (d_op - d_me) + self.wall_value[self.w[pl] as usize] - self.wall_value[self.w[op] as usize] + 5;
        // nn_late > 0: the net only once this many walls or fewer are left in all (the hand-made one before)
        if self.nn_on && (self.nn_late <= 0 || self.w[0] + self.w[1] <= self.nn_late) { let n = self.nn_score(pl, d_me, d_op); return if self.nn_add && (self.nn_pure <= 0 || self.w[0] + self.w[1] < self.nn_pure) { hand + n } else { n }; }
        if self.jail_k > 0 { hand + self.jail_w * (self.jail(op) - self.jail(pl)) } else { hand }
    }
    // How far the other side can push `victim` back with its next walls
    // (greedy: each time the wall that lengthens victim's route most, both
    // paths kept open). A wall costs its owner a move, so a wall's first step
    // does not count. Cached per wall set and victim square.
    fn jail(&mut self, victim: usize) -> i32 {
        let att = 1 - victim;
        let wa = self.w[att].min(self.jail_k);
        if wa <= 0 { return 0; }
        let key = (self.wh as u64) << 32 | (victim as u64) << 16 | (self.p[victim] as u64) << 4 | wa as u64;
        if let Some(&v) = self.jail_cache.get(&key) { return v; }
        let mut placed = List::<4>::new();
        let mut total = 0;
        for _ in 0..wa {
            let fv = fp(PLAN0);
            self.dist_field(victim, fv);
            let d0 = rd(fv, self.p[victim] as usize);
            let cand = self.blocking_walls(fv, victim, 99);
            let (mut bg, mut bk) = (0, -1);
            for &k in cand.s() {
                let (o, idx) = (k >> 6, k & 63);
                if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
                self.set_wall(k, 1);
                let nd = self.dist_to(victim);
                let ok = nd < INF && nd - d0 > bg && self.dist_to(att) < INF;
                self.set_wall(k, 0);
                if ok { bg = nd - d0; bk = k; }
            }
            if bk < 0 { break; }
            self.set_wall(bk, 1); placed.push(bk);
            total += bg - 1;
        }
        for &k in placed.s() { self.set_wall(k, 0); }
        if self.jail_cache.len() > 2_000_000 { self.jail_cache.clear(); }
        self.jail_cache.insert(key, total);
        total
    }
    // layer-1 pre-activations of pl's frame: the incremental part plus the count/distance rows
    fn nn_act(&self, pl: usize, d_me: i32, d_op: i32) -> [i32; 512] {
        let h1 = self.nn_dims.1;
        let q = &self.nn_w;
        let mut buf = self.nn_acc[pl];
        {
            let a1 = &mut buf[..h1];
            let mut add = |i: usize, x: i32| { let o = i * h1; for j in 0..h1 { a1[j] += x * q[o + j]; } };
            let op = 1 - pl;
            let dm = d_me.min(20); let dd = d_op.min(20);
            let (wm, wo) = (self.w[pl], self.w[op]);
            add(290 + wm as usize, 1); add(301 + wo as usize, 1); add(312 + dm as usize, 1); add(333 + dd as usize, 1);
            add(354, dm); add(355, dd); add(356, dd - dm); add(357, wm); add(358, wo);
        }
        buf
    }
    // offset of the policy head (209 x h1 weights, then 209 biases) in nn_w
    fn pol_off(&self) -> usize { let (nin, h1, h2) = self.nn_dims; nin * h1 + h1 + h2 * h1 + h2 + h2 + 1 }
    // The policy net's k best legal walls for pl (wall keys), best first
    fn pol_walls(&mut self, fi: usize, pl: usize, k: usize) -> Vec<i32> {
        let h1 = self.nn_dims.1;
        let d_me = rd(fp(fi * 2 + pl), self.p[pl] as usize);
        let d_op = rd(fp(fi * 2 + 1 - pl), self.p[1 - pl] as usize);
        let a = self.nn_act(pl, d_me, d_op);
        let po = self.pol_off();
        let mut sc: Vec<(i64, i32)> = Vec::with_capacity(128);
        for key in 0..128i32 {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            let (r, c) = (idx >> 3, idx & 7);
            let rr = if pl == 1 { 7 - r } else { r };
            let pi = (o * 64 + rr * 8 + c) as usize;
            let wrow = po + pi * h1;
            let mut z = self.nn_w[po + 209 * h1 + pi] as i64;
            for j in 0..h1 { let y = a[j]; if y > 0 { z += y as i64 * self.nn_w[wrow + j] as i64; } }
            sc.push((z, key));
        }
        sc.sort_by(|x, y| y.0.cmp(&x.0));
        let mut out = Vec::with_capacity(k);
        for &(_, key) in sc.iter() {
            if out.len() >= k { break; }
            if self.wall_legal(key, pl, fi as i32) { out.push(key); }
        }
        out
    }
    // The JS nnScore, step for step, on the integer weights of nnInts.
    fn nn_score(&self, pl: usize, d_me: i32, d_op: i32) -> i32 {
        let (nin, h1, h2) = self.nn_dims;
        let q = &self.nn_w;
        let buf = self.nn_act(pl, d_me, d_op);
        let a1 = &buf[..h1];
        let o2 = nin * h1 + h1; let o3 = o2 + h2 * h1 + h2;
        let mut z = (q[o3 + h2] as i64) << 14;   // b3 is stored x2^20, z is x2^34
        for i in 0..h2 {
            let mut x = q[o2 + h2 * h1 + i] as i64; let o = o2 + i * h1;
            for j in 0..h1 { let y = a1[j]; if y > 0 { x += y as i64 * q[o + j] as i64; } }
            if x > 0 { z += x * q[o3 + i] as i64; }
        }
        (z as f64 * self.nn_k / 17179869184.0 + 0.5).floor() as i32
    }
    // layer-1 row of player q's pawn on cell c / of wall key, in frame f
    fn nn_pawn_row(f: usize, q: usize, c: i32) -> usize {
        let r = c / 9;
        (if q == f { 0 } else { 81 }) + ((if f == 1 { 8 - r } else { r }) * 9 + c % 9) as usize
    }
    fn nn_wall_row(f: usize, key: usize) -> usize {
        let k = key & 63;
        (if key >> 6 != 0 { 226 } else { 162 }) + if f == 1 { (7 - (k >> 3)) * 8 + (k & 7) } else { k }
    }
    fn nn_add_row(&mut self, f: usize, row: usize, sign: i32) {
        let h1 = self.nn_dims.1; let o = row * h1;
        for j in 0..h1 { self.nn_acc[f][j] += sign * self.nn_w[o + j]; }
    }
    fn nn_refresh(&mut self) {
        let (nin, h1, _) = self.nn_dims;
        for f in 0..2 {
            for j in 0..h1 { self.nn_acc[f][j] = self.nn_w[nin * h1 + j]; }
            for q in 0..2 { let r = Self::nn_pawn_row(f, q, self.p[q]); self.nn_add_row(f, r, 1); }
            for k in 0..64 {
                if self.h[k] != 0 { let r = Self::nn_wall_row(f, k); self.nn_add_row(f, r, 1); }
                if self.v[k] != 0 { let r = Self::nn_wall_row(f, 64 + k); self.nn_add_row(f, r, 1); }
            }
        }
    }
    fn nn_step(&mut self, q: usize, from: i32, to: i32) {
        for f in 0..2 {
            let (a, b) = (Self::nn_pawn_row(f, q, from), Self::nn_pawn_row(f, q, to));
            self.nn_add_row(f, a, -1); self.nn_add_row(f, b, 1);
        }
    }
    fn nn_wall(&mut self, key: usize, sign: i32) {
        for f in 0..2 { let r = Self::nn_wall_row(f, key); self.nn_add_row(f, r, sign); }
    }
    fn evaluate_f(&mut self, fi: usize, pl: usize) -> i32 {
        let d0 = rd(fp(fi * 2), self.p[0] as usize);
        let d1 = rd(fp(fi * 2 + 1), self.p[1] as usize);
        self.evaluate(pl, d0, d1)
    }

    // After a wall is put in: does `who` still reach the goal in fo[pawn]
    // steps (fo: their field before the wall)? A wall never shortens a path,
    // so this is "the distance is unchanged", with the BFS stopped at that depth.
    fn keeps_length(&mut self, fo: *const i16, who: usize) -> bool {
        let lim = rd(fo, self.p[who] as usize);
        let target = 1u128 << self.p[who];
        let mut front: u128 = if who == 0 { 0x1ffu128 << 72 } else { 0x1ff };
        if front & target != 0 { return true; }
        let mut seen = front;
        for _ in 0..lim {
            front = self.expand(front) & !seen;
            if front & target != 0 { return true; }
            if front == 0 { return false; }
            seen |= front;
        }
        false
    }
    fn blocking_walls(&mut self, fo: *const i16, who: usize, levels: i32) -> List<128> {
        let mut cand = List::<128>::new();
        self.bw_stamp += 1;
        let st = self.bw_stamp;
        let start = self.p[who] as usize;
        let mut sp = 0usize;
        self.bw_stack[sp] = start as i16; sp += 1; self.bw_vis[start] = st;
        let f_start = rd(fo, start);
        while sp > 0 {
            sp -= 1;
            let i = self.bw_stack[sp] as usize;
            let fi = rd(fo, i);
            if fi == 0 || f_start - fi >= levels { continue; }
            let (r, c) = ((i / 9) as i32, (i % 9) as i32);
            for k in 0..4 {
                if !self.open_dir(i as i32, k) { continue; }
                let j = (i as i32 + DSTEP[k]) as usize;
                if rd(fo, j) != fi - 1 { continue; }
                let mut add = |r: i32, c: i32, o: i32| {
                    if r < 0 || c < 0 || r > 7 || c > 7 { return; }
                    let key = o * 64 + r * 8 + c;
                    if self.bw_got[key as usize] != st { self.bw_got[key as usize] = st; cand.push(key); }
                };
                match k {
                    0 => { add(r, c, 0); add(r, c - 1, 0); }
                    1 => { add(r - 1, c, 0); add(r - 1, c - 1, 0); }
                    2 => { add(r, c, 1); add(r - 1, c, 1); }
                    _ => { add(r, c - 1, 1); add(r - 1, c - 1, 1); }
                }
                if self.bw_vis[j] != st { self.bw_vis[j] = st; self.bw_stack[sp] = j as i16; sp += 1; }
            }
        }
        cand
    }
    // the opponent's best single walls against pl: (gain, key), best first
    fn threats(&mut self, fi: usize, pl: usize, levels: i32, n: usize) -> Vec<(i32, i32)> {
        let op = 1 - pl;
        if self.w[op] <= 0 { return Vec::new(); }
        let fpl = fp(fi * 2 + pl);
        let d0 = rd(fpl, self.p[pl] as usize);
        let mut out: Vec<(i32, i32)> = Vec::new();
        let cand = self.blocking_walls(fpl, pl, levels);
        for &key in cand.s() {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            let nd = if self.keeps_length(fpl, pl) { d0 } else { self.dist_to(pl) };
            self.set_wall(key, 0);
            if nd < INF && nd > d0 { out.push((nd - d0, key)); }
        }
        out.sort_by(|a, b| b.0.cmp(&a.0));
        out.truncate(n);
        out
    }
    fn wall_candidates(&mut self, fi: usize, pl: usize, limit: usize, root: bool, opp: bool) -> Vec<i32> {
        self.wall_tag += 1;
        if self.w[pl] <= 0 { return Vec::new(); }
        if self.pol_on { let k = if root { self.pol_root } else { self.pol_in }; return self.pol_walls(fi, pl, k); }
        let op = 1 - pl;
        if self.full_at > 0 && self.w[pl] + self.w[op] <= self.full_at {
            // every legal wall, the ones that lengthen the opponent's path most first
            let (d_op0, d_me0) = (self.dist_to(op), self.dist_to(pl));
            let mut all: Vec<(i32, i32)> = Vec::new();
            for key in 0..128i32 {
                let (o, idx) = (key >> 6, key & 63);
                if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
                self.set_wall(key, 1);
                let n_op = self.dist_to(op); let n_me = if n_op >= INF { INF } else { self.dist_to(pl) };
                self.set_wall(key, 0);
                if n_op >= INF || n_me >= INF { continue; }
                all.push((10 * (n_op - d_op0) - (n_me - d_me0), key));
                self.wall_dist[key as usize] = n_op as i16; self.wall_dist[128 + key as usize] = n_me as i16; self.wall_dist_tag[key as usize] = self.wall_tag;
            }
            all.sort_by(|a, b| b.0.cmp(&a.0));
            return all.into_iter().map(|x| x.1).collect();
        }
        let fo = fp(fi * 2 + op);
        let fme = fp(fi * 2 + pl);
        let cand = self.blocking_walls(fo, op, 99);
        let d_op0 = rd(fo, self.p[op] as usize);
        let d_me0 = rd(fme, self.p[pl] as usize);
        let mut scored: Vec<(i32, i32)> = Vec::new();
        // traps level 4: walls that cut one of the opponent's shortest routes but do not
        // lengthen it yet (another route of equal length remains): set-ups for a later wall
        let mut quiet: Vec<(i32, i32)> = Vec::new();
        let (opr, opc) = (self.p[op] / 9, self.p[op] % 9);
        // frag: also walls that cut half or more of the opponent's shortest routes
        // (scores x10, plus 3 per halving of the routes left, up to 3 halvings)
        let frag = self.frag_on;
        let fr = if frag { self.flow_fracs(fo, op) } else { [0f32; 128] };
        let sc = if frag { 10 } else { 1 };
        for &key in cand.s() {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            if self.keeps_length(fo, op) {
                if frag && fr[key as usize] >= 0.5 {
                    let n_me = if self.keeps_length(fme, pl) { d_me0 } else { self.dist_to(pl) };
                    self.set_wall(key, 0);
                    if n_me < INF && !(self.prune >= 1 && !opp && n_me > d_me0) {
                        let halv = (-(1.0 - fr[key as usize].min(0.999)).log2()).min(3.0);
                        scored.push((-100 * (n_me - d_me0) + (30.0 * halv) as i32, key));
                        self.wall_dist[key as usize] = d_op0 as i16; self.wall_dist[128 + key as usize] = n_me as i16; self.wall_dist_tag[key as usize] = self.wall_tag;
                    }
                    continue;
                }
                self.set_wall(key, 0);
                if self.traps_lvl >= 4 && opp { let (r, c) = (idx >> 3, idx & 7); quiet.push(((r - opr).abs().min((r + 1 - opr).abs()) + (c - opc).abs().min((c + 1 - opc).abs()), key)); }
                continue;
            }
            let n_op = self.dist_to(op);
            let n_me = if n_op >= INF { INF } else if self.keeps_length(fme, pl) { d_me0 } else { self.dist_to(pl) };
            self.set_wall(key, 0);
            if n_op >= INF || n_me >= INF { continue; }
            let gain = n_op - d_op0;
            if gain < 1 { continue; }
            // (our side only: pruning the opponent's walls makes false wins) prune 1: walls that cost us a step for at most one of theirs; 2: also gain-1 walls in the opening
            if self.prune >= 1 && !opp && n_me > d_me0 && gain <= 1 { continue; }
            if self.prune >= 2 && !opp && gain == 1 && self.w[pl] + self.w[op] >= 15 { continue; }
            scored.push((sc * (10 * (gain - (n_me - d_me0)) + gain), key));
            self.wall_dist[key as usize] = n_op as i16; self.wall_dist[128 + key as usize] = n_me as i16; self.wall_dist_tag[key as usize] = self.wall_tag;
        }
        scored.sort_by(|a, b| b.0.cmp(&a.0));
        let mut out: Vec<i32> = scored.iter().take(limit).map(|x| x.1).collect();
        // root_all: with this many walls or fewer left in all, every legal wall at the root
        if frag && root && self.root_mix { let lim = if self.w[pl] + self.w[op] <= self.root_all { 128 } else { limit }; out = self.root_mix_walls(fi, pl, lim, &fr); }
        if !quiet.is_empty() {
            quiet.sort_by(|a, b| a.0.cmp(&b.0));
            let want = 4;
            let mut got = 0;
            for &(_, key) in quiet.iter() {
                if got >= want { break; }
                self.set_wall(key, 1);
                let n_me = self.dist_to(pl);
                let n_op = if n_me < INF { self.dist_to(op) } else { INF };
                self.set_wall(key, 0);
                if n_me != d_me0 || n_op >= INF { continue; }
                out.push(key); got += 1;
            }
        }
        if self.defend {
            let (tn, tg) = if self.traps_lvl >= 4 && !opp { (5, 1) } else { (3, 2) };
            for (gain, tk) in self.threats(fi, pl, 4, tn) {
                if gain < tg { break; }
                let (to, ti) = (tk >> 6, tk & 63);
                let (tr, tc) = (ti >> 3, ti & 7);
                let counters: [(i32, i32, i32); 3] = if to == 0 { [(tr, tc, 1), (tr, tc - 1, 0), (tr, tc + 1, 0)] } else { [(tr, tc, 0), (tr - 1, tc, 1), (tr + 1, tc, 1)] };
                for (r, c, o) in counters {
                    let key = o * 64 + r * 8 + c;
                    if out.contains(&key) || !self.wall_free(r, c, o) { continue; }
                    self.set_wall(key, 1);
                    let n_me = self.dist_to(pl);
                    let n_op = if n_me < INF { self.dist_to(op) } else { INF };
                    self.set_wall(key, 0);
                    if n_me != d_me0 || n_op >= INF { continue; }
                    out.push(key);
                }
            }
        }
        if root && self.traps { self.root_plans(fi, pl, &mut out); }
        out
    }
    // fraction of `who`'s shortest routes (on field fo) that each wall key would cut
    fn flow_fracs(&mut self, fo: *const i16, who: usize) -> [f32; 128] {
        let mut fr = [0f32; 128];
        let start = self.p[who] as usize;
        let ds = rd(fo, start);
        if ds <= 0 || ds >= INF { return fr; }
        let mut cf = [0f64; NCELL]; let mut cg = [0f64; NCELL];
        let mut order: Vec<usize> = Vec::with_capacity(NCELL);
        let mut inq = [false; NCELL];
        order.push(start); inq[start] = true; cf[start] = 1.0;
        let mut qi = 0;
        while qi < order.len() {
            let i = order[qi]; qi += 1;
            let fi = rd(fo, i);
            if fi == 0 { continue; }
            for k in 0..4 {
                if !self.open_dir(i as i32, k) { continue; }
                let j = (i as i32 + DSTEP[k]) as usize;
                if rd(fo, j) != fi - 1 { continue; }
                cf[j] += cf[i];
                if !inq[j] { inq[j] = true; order.push(j); }
            }
        }
        for &i in order.iter().rev() {
            let fi = rd(fo, i);
            if fi == 0 { cg[i] = 1.0; continue; }
            let mut s = 0.0;
            for k in 0..4 {
                if !self.open_dir(i as i32, k) { continue; }
                let j = (i as i32 + DSTEP[k]) as usize;
                if rd(fo, j) == fi - 1 { s += cg[j]; }
            }
            cg[i] = s;
        }
        let tot = cg[start];
        if tot <= 0.0 { return fr; }
        for &i in order.iter() {
            let fi = rd(fo, i);
            if fi == 0 { continue; }
            let (r, c) = ((i / 9) as i32, (i % 9) as i32);
            for k in 0..4 {
                if !self.open_dir(i as i32, k) { continue; }
                let j = (i as i32 + DSTEP[k]) as usize;
                if rd(fo, j) != fi - 1 { continue; }
                let f = (cf[i] * cg[j] / tot) as f32;
                let mut add = |r: i32, c: i32, o: i32| { if r >= 0 && c >= 0 && r <= 7 && c <= 7 { fr[(o * 64 + r * 8 + c) as usize] += f; } };
                match k {
                    0 => { add(r, c, 0); add(r, c - 1, 0); }
                    1 => { add(r - 1, c, 0); add(r - 1, c - 1, 0); }
                    2 => { add(r, c, 1); add(r - 1, c, 1); }
                    _ => { add(r, c - 1, 1); add(r - 1, c - 1, 1); }
                }
            }
        }
        fr
    }
    // root walls ranked by 10*(gain - own loss) + 3*halvings + 4*(best follow-up wall)
    // + 6*(how much it cuts the opponent's best next wall against us)
    fn root_mix_walls(&mut self, fi: usize, pl: usize, limit: usize, fr: &[f32; 128]) -> Vec<i32> {
        let op = 1 - pl;
        let (fo, fme) = (fp(fi * 2 + op), fp(fi * 2 + pl));
        let d_op0 = rd(fo, self.p[op] as usize);
        let d_me0 = rd(fme, self.p[pl] as usize);
        let jail_now = if self.w[op] > 0 { self.best_hit(pl, fme) } else { 0 };
        let mut sc: Vec<(f32, i32)> = Vec::new();
        for key in 0..128i32 {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            let n_op = self.dist_to(op);
            let n_me = if n_op < INF { self.dist_to(pl) } else { INF };
            if n_op >= INF || n_me >= INF { self.set_wall(key, 0); continue; }
            let (g, l) = (n_op - d_op0, n_me - d_me0);
            if (self.prune >= 1 && l > 0 && g <= 1) || (self.prune >= 2 && g == 1 && self.w[pl] + self.w[op] >= 15) { self.set_wall(key, 0); continue; }
            let mut s = 10.0 * (g - l) as f32;
            if g == 0 { s += 3.0 * (-(1.0 - fr[key as usize].min(0.999)).log2()).min(3.0); }
            if self.w[pl] >= 2 { self.dist_field(op, fp(PLAN0)); s += 4.0 * self.best_hit(op, fp(PLAN0)) as f32; }
            if self.w[op] > 0 { self.dist_field(pl, fp(PLAN1)); s += 6.0 * (jail_now - self.best_hit(pl, fp(PLAN1))).max(0) as f32; }
            self.set_wall(key, 0);
            sc.push((s, key));
        }
        sc.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap());
        sc.iter().take(limit).map(|x| x.1).collect()
    }
    // the attacker's (1 - victim's) best 2-wall plans on victim, over every first wall: the first walls
    // of the top plans whose first wall gains at least 3 less than the plan (set-ups), best first
    fn pair_setups(&mut self, attacker: usize) -> Vec<i32> {
        let victim = 1 - attacker;
        if self.w[attacker] < 2 { return Vec::new(); }
        let d0 = self.dist_to(victim);
        let mut pl: Vec<(i32, i32)> = Vec::new();
        for key in 0..128i32 {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            let dv = self.dist_to(victim);
            let da = if dv < INF { self.dist_to(attacker) } else { INF };
            if dv < INF && da < INF {
                self.dist_field(victim, fp(PLAN0));
                let hit = self.best_hit(victim, fp(PLAN0));
                let total = dv - d0 + hit;
                if total >= 4 && hit >= 3 && dv - d0 <= total - 3 { pl.push((total, key)); }
            }
            self.set_wall(key, 0);
        }
        pl.sort_by(|a, b| b.0.cmp(&a.0));
        pl.iter().take(4).map(|x| x.1).collect()
    }
    fn best_hit(&mut self, victim: usize, fv: *const i16) -> i32 {
        let d0 = rd(fv, self.p[victim] as usize);
        let mut best = 0;
        let cand = self.blocking_walls(fv, victim, 99);
        for &key in cand.s() {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            let nd = self.dist_to(victim);
            let ok = nd < INF && self.dist_to(1 - victim) < INF;
            self.set_wall(key, 0);
            if ok && nd - d0 > best { best = nd - d0; }
        }
        best
    }
    fn root_plans(&mut self, fi: usize, pl: usize, out: &mut Vec<i32>) {
        let op = 1 - pl;
        let (fo, fme) = (fp(fi * 2 + op), fp(fi * 2 + pl));
        let d_op0 = rd(fo, self.p[op] as usize);
        let d_me0 = rd(fme, self.p[pl] as usize);
        let hit_now = self.best_hit(op, fo);
        let threat_now = if self.w[op] > 0 { self.best_hit(pl, fme) } else { 0 };
        let mut traps: Vec<(i32, i32)> = Vec::new();
        let mut shields: Vec<(i32, i32)> = Vec::new();
        for key in 0..128 {
            let (o, idx) = (key >> 6, key & 63);
            if out.contains(&key) || !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            let n_op = self.dist_to(op);
            let n_me = if n_op < INF { self.dist_to(pl) } else { INF };
            if n_op < INF && n_me < INF && n_me == d_me0 {
                if n_op == d_op0 && self.w[pl] >= 2 {
                    self.dist_field(op, fp(PLAN0));
                    let hit = self.best_hit(op, fp(PLAN0));
                    if hit >= hit_now + (if self.traps_lvl == 3 { 1 } else { 2 }) && hit >= 3 { traps.push((hit, key)); }
                }
                if threat_now >= 2 {
                    self.dist_field(pl, fp(PLAN1));
                    let t = self.best_hit(pl, fp(PLAN1));
                    if t <= threat_now - 2 { shields.push((threat_now - t, key)); }
                }
            }
            self.set_wall(key, 0);
        }
        traps.sort_by(|a, b| b.0.cmp(&a.0));
        shields.sort_by(|a, b| b.0.cmp(&a.0));
        for &(_, k) in traps.iter().take(if self.traps_lvl == 3 { 6 } else { 4 }) { out.push(k); }
        for &(_, k) in shields.iter().take(4) { if !out.contains(&k) { out.push(k); } }
        // shields against multi-wall cages: walls that cut the opponent's best
        // shield_k-wall jail on us by 2+ while keeping our route about as short
        if self.shield_k > 0 && self.w[op] >= 2 {
            let jk = self.jail_k;
            self.jail_k = self.shield_k;
            let j0 = self.jail(pl);
            if j0 >= 3 {
                let mut deep: Vec<(i32, i32)> = Vec::new();
                for key in 0..128 {
                    let (o, idx) = (key >> 6, key & 63);
                    if out.contains(&key) || !self.wall_free(idx >> 3, idx & 7, o) { continue; }
                    self.set_wall(key, 1);
                    let n_me = self.dist_to(pl);
                    let n_op = if n_me < INF { self.dist_to(op) } else { INF };
                    if n_me < INF && n_op < INF && n_me <= d_me0 + 1 {
                        let j = self.jail(pl);
                        let v = (j0 - j) - (n_me - d_me0) + (n_op - d_op0);
                        if j <= j0 - 2 && v >= 2 { deep.push((v, key)); }
                    }
                    self.set_wall(key, 0);
                }
                deep.sort_by(|a, b| b.0.cmp(&a.0));
                for &(_, k) in deep.iter().take(4) { out.push(k); }
            }
            self.jail_k = jk;
        }
    }
    fn wall_legal(&mut self, key: i32, pl: usize, fi: i32) -> bool {
        let (o, idx) = (key >> 6, key & 63);
        if self.w[pl] <= 0 || !self.wall_free(idx >> 3, idx & 7, o) { return false; }
        self.set_wall(key, 1);
        let mut ok = true;
        for p in 0..2 {
            let open = (fi >= 0 && self.keeps_length(fp(fi as usize * 2 + p), p)) || self.dist_to(p) < INF;
            if !open { ok = false; break; }
        }
        self.set_wall(key, 0);
        ok
    }
    fn gen_moves(&mut self, fi: usize, pl: usize, wall_limit: usize, ply: usize, steps: &List<6>) -> Vec<i32> {
        let mut walls: Vec<i32> = self.wall_candidates(fi, pl, wall_limit, if self.traps_lvl >= 4 { ply == 0 } else { ply == 0 || (ply == 1 && self.traps_lvl >= 2) }, ply % 2 == 1).iter().map(|k| 100 + k).collect();
        if self.pairs {
            if ply == 0 { self.opp_setups = self.pair_setups(1 - pl); }
            else if ply % 2 == 1 && self.w[pl] >= 2 {
                for k in self.opp_setups.clone() { if !walls.contains(&(100 + k)) && self.wall_legal(k, pl, fi as i32) { walls.push(100 + k); } }
            }
        }
        let mut moves: Vec<i32> = Vec::with_capacity(walls.len() + 6);
        if steps.n > 0 {
            moves.push(steps.a[0]);
            moves.extend_from_slice(&walls);
            moves.extend_from_slice(&steps.s()[1..]);
        } else {
            moves = walls;
        }
        let mut front: Vec<i32> = Vec::new();
        let kl = self.killers[ply];
        for m in [kl[0], kl[1]] {
            if m < 0 || front.contains(&m) { continue; }
            if moves.contains(&m) { front.push(m); }
        }
        let mut rest: Vec<i32> = if !front.is_empty() { moves.iter().copied().filter(|m| !front.contains(m)).collect() } else { moves };
        if ply > 0 {
            let hb = pl * 228;
            let hist = &self.hist;
            rest.sort_by(|a, b| {
                let ha = if *a >= 100 { hist[hb + *a as usize] } else { 0 };
                let hb2 = if *b >= 100 { hist[hb + *b as usize] } else { 0 };
                hb2.cmp(&ha)
            });
        }
        if front.is_empty() { rest } else { front.extend(rest); front }
    }
    fn do_move(&mut self, m: i32) -> i32 {
        let pl = self.turn;
        if m < 100 {
            let (from, to) = (self.p[pl] as usize, m as usize);
            self.k1 ^= (self.zp[pl][0][from] ^ self.zp[pl][0][to]) as i32;
            self.k2 ^= (self.zp[pl][1][from] ^ self.zp[pl][1][to]) as i32;
            self.p[pl] = m; self.turn = 1 - pl;
            if self.nn_on || self.pol_on { self.nn_step(pl, from as i32, m); }
            self.k1 ^= self.zt[0] as i32; self.k2 ^= self.zt[1] as i32;
            return from as i32;
        }
        let key = (m - 100) as usize;
        self.set_wall(key as i32, 1); self.wh ^= self.zw[0][key];
        if self.nn_on || self.pol_on { self.nn_wall(key, 1); }
        let wl = self.w[pl] as usize;
        self.k1 ^= (self.zw[0][key] ^ self.zl[pl][0][wl]) as i32; self.k2 ^= (self.zw[1][key] ^ self.zl[pl][1][wl]) as i32;
        self.w[pl] -= 1;
        let wl = self.w[pl] as usize;
        self.k1 ^= (self.zl[pl][0][wl] ^ self.zt[0]) as i32; self.k2 ^= (self.zl[pl][1][wl] ^ self.zt[1]) as i32;
        self.turn = 1 - pl;
        -1
    }
    fn undo_move(&mut self, m: i32, from: i32) {
        let pl = 1 - self.turn;
        self.k1 ^= self.zt[0] as i32; self.k2 ^= self.zt[1] as i32;
        if m < 100 {
            let (to, fr) = (m as usize, from as usize);
            self.k1 ^= (self.zp[pl][0][to] ^ self.zp[pl][0][fr]) as i32; self.k2 ^= (self.zp[pl][1][to] ^ self.zp[pl][1][fr]) as i32;
            self.p[pl] = from;
            if self.nn_on || self.pol_on { self.nn_step(pl, m, from); }
        } else {
            let key = (m - 100) as usize;
            self.set_wall(key as i32, 0); self.wh ^= self.zw[0][key];
            if self.nn_on || self.pol_on { self.nn_wall(key, -1); }
            let wl = self.w[pl] as usize;
            self.k1 ^= self.zl[pl][0][wl] as i32; self.k2 ^= self.zl[pl][1][wl] as i32;
            self.w[pl] += 1;
            let wl = self.w[pl] as usize;
            self.k1 ^= (self.zw[0][key] ^ self.zl[pl][0][wl]) as i32; self.k2 ^= (self.zw[1][key] ^ self.zl[pl][1][wl]) as i32;
        }
        self.turn = pl;
    }
    fn parent_fields(&self, ply: usize) -> i32 {
        if ply > 0 && self.field_ref[ply - 1] >= 0 && self.field_wh[ply - 1] == self.wh { self.field_ref[ply - 1] } else { -1 }
    }
    fn leaf_eval(&mut self, pl: usize, ply: usize) -> i32 {
        let pf = self.parent_fields(ply);
        if pf >= 0 {
            let d0 = rd(fp(pf as usize * 2), self.p[0] as usize);
            let d1 = rd(fp(pf as usize * 2 + 1), self.p[1] as usize);
            return self.evaluate(pl, d0, d1);
        }
        let d0 = self.dist_to(0);
        let d1 = self.dist_to(1);
        self.evaluate(pl, d0, d1)
    }
    fn seen_add(&mut self, key: u64, d: i32) {
        let c = self.seen.get(&key).copied().unwrap_or(0) + d;
        if c != 0 { self.seen.insert(key, c); } else { self.seen.remove(&key); }
    }
    fn negamax(&mut self, depth: i32, mut alpha: i32, beta: i32, ply: usize) -> i32 {
        self.nodes = self.nodes.wrapping_add(1);
        if self.can_abort && (self.nodes & 63) == 0 && unsafe { now() } > self.deadline { self.aborted = true; return 0; }
        let pl = self.turn;
        let op = 1 - pl;
        if self.at_goal(op) { return -WIN + ply as i32; }
        let key = self.tt_key();
        if ply > 0 {
            if let Some(&cnt) = self.seen.get(&key) { return self.leaf_eval(pl, ply) + self.rep_pen * cnt; }
        }
        let te = self.tt_probe();
        let mut tt_move: i32 = -1;
        if te >= 0 {
            let (tm, td, ts, tf) = { let t = self.tt(); let j = te as usize; (t.m[j] as i32, t.d[j] as i32, t.s[j], t.f[j]) };
            if tm >= 0 { tt_move = tm; }
            if ply > 0 && td >= depth {
                if tf == 0 { return ts; }
                if tf == 1 && ts >= beta { return ts; }
                if tf == 2 && ts <= alpha { return ts; }
            }
        }
        if depth == 0 { return self.leaf_eval(pl, ply); }
        let mut fi = self.parent_fields(ply);
        if fi < 0 {
            fi = ply as i32;
            self.dist_field(0, fp(ply * 2));
            self.dist_field(1, fp(ply * 2 + 1));
        }
        let fi = fi as usize;
        self.field_ref[ply] = fi as i32; self.field_wh[ply] = self.wh;
        let ev = self.evaluate_f(fi, pl);
        if ev.abs() >= WIN / 2 - 200 && ply > 0 { return ev; }
        // locks (as in m_expand): walls in hand that cannot lengthen the other side's path count as none. Not at the
        // leaves (the check costs some 20-60 BFS), and below the root only
        if ply > 0 && depth >= 2 && unsafe { LOCK_TERM } {
            let d0 = rd(fp(fi * 2), self.p[0] as usize); let d1 = rd(fp(fi * 2 + 1), self.p[1] as usize);
            let (d_me, d_op) = if pl == 0 { (d0, d1) } else { (d1, d0) };
            if d_me < 99 && d_op < 99 {
                let t = self.tp();
                if d_me <= d_op && t.locked_k(pl, true) { return WIN / 2 - d_me; }
                if d_op < d_me && t.locked_k(op, true) { return -WIN / 2 + 3 * d_op - 2 * d_me - 4 * self.w[op]; }
            }
        }
        let fpl = fp(fi * 2 + pl);
        let fop = fp(fi * 2 + op);
        let mut steps = self.pawn_moves(pl);
        {
            let s = &mut steps.a[..steps.n];
            s.sort_by(|a, b| rd(fpl, *a as usize).cmp(&rd(fpl, *b as usize)));
        }
        let mut pre = List::<4>::new();
        let kl = self.killers[ply];
        let first_m = if ply == 0 { if self.root_best >= 0 { self.root_best } else { tt_move } } else { tt_move };
        let s0 = if steps.n > 0 { steps.a[0] } else { -1 };
        for m in [first_m, kl[0], kl[1], s0] {
            if m < 0 || pre.has(m) { continue; }
            let ok = if m < 100 { steps.has(m) } else { self.wall_legal(m - 100, pl, fi as i32) };
            if ok { pre.push(m); }
        }
        let alpha0 = alpha;
        let mut best = NEG;
        let mut best_move: i32 = -1;
        self.seen_add(key, 1);
        let mut first = true;
        let mut stage = 0;
        let mut moves: Vec<i32> = pre.s().to_vec();
        let mut mi: usize = 0;
        loop {
            if mi >= moves.len() {
                if stage != 0 { break; }
                stage = 1; mi = 0;
                let lim = if ply == 0 { 40 } else { 14 };
                moves = self.gen_moves(fi, pl, lim, ply, &steps).into_iter().filter(|m| !pre.has(*m)).collect();
                continue;
            }
            let m = moves[mi];
            let mut sc: i32;
            if depth == 1 && m >= 100 {
                // frontier wall
                self.nodes = self.nodes.wrapping_add(1);
                let known = stage != 0 && self.wall_dist_tag[(m - 100) as usize] == self.wall_tag;
                let from = self.do_move(m);
                let d_op_n = if known { self.wall_dist[(m - 100) as usize] as i32 } else if self.keeps_length(fop, op) { rd(fop, self.p[op] as usize) } else { self.dist_to(op) };
                let d_me_n = if known { self.wall_dist[128 + (m - 100) as usize] as i32 } else if self.keeps_length(fpl, pl) { rd(fpl, self.p[pl] as usize) } else { self.dist_to(pl) };
                sc = -self.evaluate(op, if pl == 0 { d_me_n } else { d_op_n }, if pl == 0 { d_op_n } else { d_me_n });
                self.undo_move(m, from);
                first = false;
                if sc > best { best = sc; best_move = m; if ply == 0 { self.root_best = m; } }
                if sc > alpha { alpha = sc; }
                if alpha >= beta {
                    let kl2 = &mut self.killers[ply];
                    if kl2[0] != m { kl2[1] = kl2[0]; kl2[0] = m; }
                    self.hist[pl * 228 + m as usize] += 1;
                    break;
                }
                mi += 1;
                continue;
            }
            if depth == 1 && m < 100 {
                // frontier pawn step
                self.nodes = self.nodes.wrapping_add(1);
                let from = self.do_move(m);
                let k2 = self.tt_key();
                if rd(fpl, m as usize) == 0 { sc = WIN - ply as i32 - 1; } else {
                    let d_me_n = rd(fpl, m as usize);
                    let d_op_n = rd(fop, self.p[op] as usize);
                    sc = -self.evaluate(op, if pl == 0 { d_me_n } else { d_op_n }, if pl == 0 { d_op_n } else { d_me_n });
                    if let Some(&c) = self.seen.get(&k2) { sc -= self.rep_pen * c; }
                }
                self.undo_move(m, from);
                first = false;
                if ply == 0 && self.trail.has(m) { sc -= self.trail_pen; }
                if sc > best { best = sc; best_move = m; if ply == 0 { self.root_best = m; } }
                if sc > alpha { alpha = sc; }
                if alpha >= beta { break; }
                mi += 1;
                continue;
            }
            let from = self.do_move(m);
            if first { sc = -self.negamax(depth - 1, neg(beta), neg(alpha), ply + 1); }
            else {
                let red = if self.lmr && ply > 0 && stage != 0 && depth >= 3 && mi >= 3 { if depth >= 5 && mi >= 8 { 2 } else { 1 } } else { 0 };
                sc = -self.negamax(depth - 1 - red, neg(alpha) - 1, neg(alpha), ply + 1);
                if !self.aborted && red != 0 && sc > alpha { sc = -self.negamax(depth - 1, neg(alpha) - 1, neg(alpha), ply + 1); }
                if !self.aborted && sc > alpha && sc < beta { sc = -self.negamax(depth - 1, neg(beta), neg(alpha), ply + 1); }
            }
            first = false;
            self.undo_move(m, from);
            if self.aborted { break; }
            if ply == 0 && m < 100 && self.trail.has(m) { sc -= self.trail_pen; }
            if sc > best { best = sc; best_move = m; if ply == 0 { self.root_best = m; } }
            if sc > alpha { alpha = sc; }
            if alpha >= beta {
                if m >= 100 {
                    let kl2 = &mut self.killers[ply];
                    if kl2[0] != m { kl2[1] = kl2[0]; kl2[0] = m; }
                    self.hist[pl * 228 + m as usize] += depth * depth;
                }
                break;
            }
            mi += 1;
        }
        self.seen_add(key, -1);
        if self.aborted { return 0; }
        if best.abs() < WIN - 1000 {
            let fl = if best <= alpha0 { 2 } else if best >= beta { 1 } else { 0 };
            self.tt_store(depth, best, fl, best_move);
        }
        best
    }
}

// -a for scores that may be the +-Infinity stand-ins
#[inline(always)]
fn neg(a: i32) -> i32 { if a <= NEG { POS } else if a >= POS { NEG } else { -a } }

// ---- exports ----

#[no_mangle]
pub extern "C" fn init() {
    unsafe { if E.is_none() { E = Some(Eng::new()); } }
}
#[no_mangle]
pub extern "C" fn io_ptr() -> *mut i32 { eng().io.as_mut_ptr() }

/// io: h[64], v[64], p0, p1, w0, w1, turn
#[no_mangle]
pub extern "C" fn set_state() {
    let e = eng();
    for k in 0..64 { e.h[k] = (e.io[k] != 0) as u8; e.v[k] = (e.io[64 + k] != 0) as u8; }
    e.edges_all();
    e.p = [e.io[128], e.io[129]];
    e.w = [e.io[130], e.io[131]];
    e.turn = e.io[132] as usize;
    let (mut k1, mut k2, mut wh) = (0u32, 0u32, 0u32);
    for pl in 0..2 {
        k1 ^= e.zp[pl][0][e.p[pl] as usize]; k2 ^= e.zp[pl][1][e.p[pl] as usize];
        k1 ^= e.zl[pl][0][e.w[pl] as usize]; k2 ^= e.zl[pl][1][e.w[pl] as usize];
    }
    for k in 0..64 {
        if e.h[k] != 0 { k1 ^= e.zw[0][k]; k2 ^= e.zw[1][k]; wh ^= e.zw[0][k]; }
        if e.v[k] != 0 { k1 ^= e.zw[0][64 + k]; k2 ^= e.zw[1][64 + k]; wh ^= e.zw[0][64 + k]; }
    }
    if e.turn != 0 { k1 ^= e.zt[0]; k2 ^= e.zt[1]; }
    e.k1 = k1 as i32; e.k2 = k2 as i32; e.wh = wh;
}

/// io: wallTable[11], repPen, trailPen, defend, traps, lmr, nTrail, trail[3],
///     keep, configId, noAge, nHist, then nHist pairs (hi21, lo32) of history keys
/// Starts a search call: fresh killers / history / repetition set, table chosen.
#[no_mangle]
pub extern "C" fn begin(deadline: f64) {
    let e = eng();
    for i in 0..11 { e.wall_value[i] = e.io[i]; }
    e.rep_pen = e.io[11]; e.trail_pen = e.io[12];
    e.defend = e.io[13] != 0; e.traps = e.io[14] != 0; e.traps_lvl = e.io[14]; e.lmr = e.io[15] != 0;
    e.trail = List::new();
    let nt = e.io[16] as usize;
    for i in 0..nt.min(3) { e.trail.push(e.io[17 + i]); }
    let keep = e.io[20] != 0;
    let config = e.io[21];
    let no_age = e.io[22] != 0;
    let nh = e.io[23] as usize;
    e.seen.clear();
    for i in 0..nh {
        let hi = e.io[24 + 2 * i] as u32 as u64;
        let lo = e.io[25 + 2 * i] as u32 as u64;
        let k = (hi & 0x1fffff) << 32 | lo;
        *e.seen.entry(k).or_insert(0) += 1;
    }
    if keep {
        if e.keep.is_none() { e.keep = Some(TT::new(19)); }
        if config != e.keep_config { e.keep.as_mut().unwrap().clear(); e.keep_config = config; }
        let rk = (e.k1, e.k2, true);
        if rk != e.keep_root && !no_age {
            e.keep_root = rk;
            let t = e.keep.as_mut().unwrap();
            t.gen += 1;
            if t.gen > 65535 { t.clear(); }
        }
        e.use_keep = true; e.strict = false;
    } else {
        if e.scratch.is_none() { e.scratch = Some(TT::new(17)); }
        let t = e.scratch.as_mut().unwrap();
        t.gen += 1;
        if t.gen > 65535 { t.clear(); }
        e.use_keep = false; e.strict = true;
    }
    e.deadline = deadline;
    e.nodes = 0; e.aborted = false; e.can_abort = false; e.root_best = -1;
    e.killers = [[-1; 2]; MAXPLY];
    e.hist = [0; 456];
    e.field_ref = [-1; MAXPLY];
}

/// room for the learned evaluation's weights (layout: see Eng::nn_w); JS fills it
#[no_mangle]
pub extern "C" fn nn_alloc(nin: i32, h1: i32, h2: i32) -> *mut i32 {
    let e = eng();
    let (nin, h1, h2) = (nin as usize, h1 as usize, h2 as usize);
    let h1 = h1.min(512);
    e.nn_dims = (nin, h1, h2);
    e.nn_w = vec![0; nin * h1 + h1 + h2 * h1 + h2 + h2 + 1 + 209 * h1 + 209];
    e.nn_w.as_mut_ptr()
}
/// The shipped net (nn.bin, from tools/quoridor-nn-pack.mjs): i32 nin, h1, h2,
/// k; then layer 1 as i16, the rest as i32, in the nn_w layout. Loads it and
/// returns its k (0 if there is none).
static NN_BIN: &[u8] = include_bytes!("../nn.bin");
#[no_mangle]
pub extern "C" fn nn_builtin() -> f64 {
    let b = NN_BIN;
    if b.len() < 16 { return 0.0; }
    let rd32 = |o: usize| i32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]]);
    let (nin, h1, h2, k) = (rd32(0), rd32(4), rd32(8), rd32(12));
    let n1 = (nin * h1) as usize;
    nn_alloc(nin, h1, h2);
    let e = eng();
    for i in 0..n1 { e.nn_w[i] = i16::from_le_bytes([b[16 + 2 * i], b[17 + 2 * i]]) as i32; }
    let o = 16 + 2 * n1;
    let nv = e.pol_off();
    for i in n1..nv { e.nn_w[i] = rd32(o + 4 * (i - n1)); }
    // nn.bin keeps the old scales (layer 1 x256, W2 x64, b2 x2^14, W3 x64): to x4096, x4096, x2^24, x1024
    let (h1u, h2u) = (h1 as usize, h2 as usize);
    let o2 = n1 + h1u; let o3 = o2 + h2u * h1u + h2u;
    for i in 0..o2 { e.nn_w[i] *= 16; }
    for i in o2..o2 + h2u * h1u { e.nn_w[i] *= 64; }
    for i in o2 + h2u * h1u..o3 { e.nn_w[i] *= 1024; }
    for i in o3..o3 + h2u { e.nn_w[i] *= 16; }
    k as f64
}
/// pick walls with the policy head (on), keeping the kr best at the root and ki elsewhere
#[no_mangle]
pub extern "C" fn nn_pol(on: i32, kr: i32, ki: i32) {
    let e = eng();
    e.pol_on = on != 0 && !e.nn_w.is_empty(); e.pol_root = kr.max(1) as usize; e.pol_in = ki.max(0) as usize;
    if e.pol_on && !e.nn_on { e.nn_refresh(); }
}
/// evaluate with the learned net (k: score per unit of its pre-tanh output) or the hand-made one
#[no_mangle]
pub extern "C" fn nn_late_set(t: i32) { eng().nn_late = t; }
/// debug: the loaded net on the set_state position (side to move): returns its value (tanh),
/// io[0..209] = policy logits x 1000 (mover frame: H walls, V walls, cells)
#[no_mangle]
pub extern "C" fn nn_debug() -> f64 {
    let e = eng();
    if e.nn_w.is_empty() { return -9.0; }
    e.nn_refresh();
    let pl = e.turn; let dm = e.dist_to(pl); let dop = e.dist_to(1 - pl);
    let buf = e.nn_act(pl, dm, dop); let h1 = e.nn_dims.1;
    let v = e.nn_value(&buf[..h1]);
    if e.nn_w.len() > e.pol_off() { for pi in 0..209 { e.io[pi] = (e.pol_logit(&buf[..h1], pi) * 1000.0) as i32; } }
    v as f64
}
#[no_mangle]
pub extern "C" fn nn_pure_set(t: i32) { eng().nn_pure = t; }
#[no_mangle]
pub extern "C" fn nn_use(on: i32, k: f64) {
    let e = eng();
    e.nn_on = on != 0 && !e.nn_w.is_empty(); e.nn_add = on == 2; e.nn_k = k;
    if e.nn_on { e.nn_refresh(); }
}

/// a winning pawn step for the side to move, or -1
#[no_mangle]
pub extern "C" fn instant_win() -> i32 {
    let e = eng();
    let pl = e.turn;
    let goal = if pl == 0 { 8 } else { 0 };
    for &to in e.pawn_moves(pl).s() { if to / 9 == goal { return to; } }
    -1
}

/// one iteration of the root search; read root_best() and was_aborted() after
#[no_mangle]
pub extern "C" fn search_root(depth: i32, can_abort: i32, root_best: i32) -> i32 {
    let e = eng();
    e.can_abort = can_abort != 0; e.aborted = false; e.root_best = root_best;
    e.negamax(depth, NEG, POS, 0)
}
#[no_mangle]
pub extern "C" fn root_best() -> i32 { eng().root_best }
#[no_mangle]
pub extern "C" fn was_aborted() -> i32 { eng().aborted as i32 }
#[no_mangle]
pub extern "C" fn nodes() -> f64 { eng().nodes as f64 }

/// the hash move of the position after `m` (the expected reply), or -1
#[no_mangle]
pub extern "C" fn child_reply(m: i32) -> i32 {
    let e = eng();
    let from = e.do_move(m);
    let te = e.tt_probe();
    let r = if te >= 0 { e.tt().m[te as usize] as i32 } else { -1 };
    e.undo_move(m, from);
    if r >= 0 { r } else { -1 }
}

/// root moves in search order written to io; returns their count
#[no_mangle]
pub extern "C" fn list_root() -> i32 {
    let e = eng();
    let pl = e.turn;
    e.dist_field(0, fp(0)); e.dist_field(1, fp(1));
    e.field_ref[0] = 0; e.field_wh[0] = e.wh;
    let fpl = fp(pl);
    let mut steps = e.pawn_moves(pl);
    { let s = &mut steps.a[..steps.n]; s.sort_by(|a, b| rd(fpl, *a as usize).cmp(&rd(fpl, *b as usize))); }
    let te = e.tt_probe();
    let tm = if te >= 0 { e.tt().m[te as usize] as i32 } else { -1 };
    let mut moves = e.gen_moves(0, pl, 40, 0, &steps);
    if tm >= 0 && moves.contains(&tm) { let mut v = vec![tm]; v.extend(moves.into_iter().filter(|m| *m != tm)); moves = v; }
    for (i, m) in moves.iter().enumerate() { e.io[i] = *m; }
    moves.len() as i32
}

/// before jobs: the root counts as seen, and the search may stop at the deadline
#[no_mangle]
pub extern "C" fn task_begin() {
    let e = eng();
    e.can_abort = true;
    let k = e.tt_key();
    e.seen_add(k, 1);
}
/// read root move `m` at `depth` with window (alpha, beta); was_aborted() tells if it ran out of time
#[no_mangle]
pub extern "C" fn job(m: i32, depth: i32, alpha: i32, beta: i32) -> i32 {
    let e = eng();
    let from = e.do_move(m);
    let sc = -e.negamax(depth - 1, neg(beta), neg(alpha), 1);
    e.undo_move(m, from);
    sc
}

// ---- PUCT Monte-Carlo tree search on the policy+value net (AlphaZero style) ----
// Children are stored contiguously; w is the value sum from the view of the
// player who made `mv` (the parent's side to move).
#[derive(Clone, Copy)]
struct MNode { mv: i16, nc: u8, term: i8, prior: f32, n: u32, w: f32, first: u32 }
// reuse: the tree is kept between mcts_run calls; a call on the root position (pondering in chunks) or on a
// position one or two moves below it (the opponent's reply, the AI's move and the reply) continues that subtree.
// rkey: the root's position key; kids: (key, node) of the root's visited children and grandchildren;
// noised: the root priors already have the Dirichlet noise
struct Mcts { t: Vec<MNode>, cpuct: f32, kw: usize, fpu: f32, alpha: f32, eps: f32, rng: u64, rootq: f32,
              reuse: bool, rkey: u64, kids: Vec<(u64, u32)>, noised: bool }
impl Mcts {
    fn new() -> Self { Mcts { t: Vec::new(), cpuct: 1.5, kw: 32, fpu: 0.2, alpha: 0.3, eps: 0.0, rng: 0x9E3779B97F4A7C15, rootq: 0.0,
                              reuse: false, rkey: 0, kids: Vec::new(), noised: false } }
    // the subtree under node i becomes the whole tree (children stay contiguous)
    fn reroot(&mut self, i: usize) {
        let old = std::mem::take(&mut self.t);
        let mut t: Vec<MNode> = Vec::with_capacity(old.len() / 2 + 64);
        let mut r = old[i]; r.mv = -1; t.push(r);
        let mut st = vec![(i, 0usize)];
        while let Some((o, n)) = st.pop() {
            let nd = old[o];
            if nd.nc == 0 { continue; }
            let f = t.len();
            for j in 0..nd.nc as usize { t.push(old[nd.first as usize + j]); st.push((nd.first as usize + j, f + j)); }
            t[n].first = f as u32;
        }
        self.t = t;
    }
    fn unif(&mut self) -> f32 { self.rng ^= self.rng << 13; self.rng ^= self.rng >> 7; self.rng ^= self.rng << 17; ((self.rng >> 40) as f32 + 0.5) / 16777216.0 }
    // Gamma(a, 1): Marsaglia-Tsang, boosted for a < 1
    fn gamma(&mut self, a: f32) -> f32 {
        if a < 1.0 { let u = self.unif(); return self.gamma(a + 1.0) * u.powf(1.0 / a); }
        let d = a - 1.0 / 3.0; let c = 1.0 / (9.0 * d).sqrt();
        loop {
            let (u1, u2) = (self.unif(), self.unif());
            let x = (-2.0 * u1.ln()).sqrt() * (6.283185 * u2).cos();
            let v = (1.0 + c * x).powi(3);
            if v <= 0.0 { continue; }
            let u = self.unif();
            if u.ln() < 0.5 * x * x + d - d * v + d * v.ln() { return d * v; }
        }
    }
}
static mut MT: Option<Mcts> = None;

impl Eng {
    // net value for the side to move pl, in (-1, 1)
    fn nn_value(&self, a1: &[i32]) -> f32 {
        let (nin, h1, h2) = self.nn_dims;
        let q = &self.nn_w;
        let o2 = nin * h1 + h1; let o3 = o2 + h2 * h1 + h2;
        let mut z = (q[o3 + h2] as i64) << 14;   // b3 is stored x2^20, z is x2^34
        for i in 0..h2 {
            let mut x = q[o2 + h2 * h1 + i] as i64; let o = o2 + i * h1;
            for j in 0..h1 { let y = a1[j]; if y > 0 { x += y as i64 * q[o + j] as i64; } }
            if x > 0 { z += x * q[o3 + i] as i64; }
        }
        ((z as f64) / 17179869184.0).tanh() as f32
    }
    fn pol_logit(&self, a1: &[i32], pi: usize) -> f32 {
        let h1 = self.nn_dims.1; let po = self.pol_off(); let wrow = po + pi * h1;
        let mut z = self.nn_w[po + 209 * h1 + pi] as i64;
        for j in 0..h1 { let y = a1[j]; if y > 0 { z += y as i64 * self.nn_w[wrow + j] as i64; } }
        z as f32 / 16777216.0
    }
    // Expands the node at index ni (current position, pl to move). Returns the
    // value for pl. term: 1 / -1 = settled win / loss for pl (no children).
    fn m_expand(&mut self, m: &mut Mcts, ni: usize) -> f32 {
        let pl = self.turn; let op = 1 - pl;
        let d_me = self.dist_to(pl); let d_op = self.dist_to(op);
        // settled races only with a margin: at equal distances (or one apart) a jump can flip them
        if self.w[op] == 0 && d_me < d_op { m.t[ni].term = 1; return 1.0; }
        if self.w[pl] == 0 && d_op < d_me - 1 { m.t[ni].term = -1; return -1.0; }
        // no walls left on either side and the race is close: solve it exactly (pawn moves and jumps only)
        if self.w[0] == 0 && self.w[1] == 0 {
            let win = self.race_win(d_me + d_op + 2);
            m.t[ni].term = if win { 1 } else { -1 };
            return if win { 1.0 } else { -1.0 };
        }
        // locks: walls in hand that can no longer lengthen the other side's path count as none, however many are left.
        // Below the root only (a settled root would have no moves to pick from).
        if ni != 0 && unsafe { LOCK_TERM } && d_me < 99 && d_op < 99 {
            let t = self.tp();
            let lk_me = self.w[op] == 0 || (d_me <= d_op + 1 && t.locked_k(pl, true));   // op cannot slow me
            if lk_me && d_me < d_op { m.t[ni].term = 1; return 1.0; }
            let lk_op = self.w[pl] == 0 || (d_op <= d_me && t.locked_k(op, true));     // I cannot slow op
            if lk_op && d_op < d_me - 1 { m.t[ni].term = -1; return -1.0; }
            if lk_me && lk_op {
                let win = self.race_win(d_me + d_op + 2);
                m.t[ni].term = if win { 1 } else { -1 };
                return if win { 1.0 } else { -1.0 };
            }
        }
        // policy logit of a step (mover-frame cell) or a wall (o, mover-frame row, column)
        let use_cnn = cnn_on();
        // net evaluations are cached by position key: transpositions (move orders of the same pawn steps and walls)
        // are common in a tree and each costs a full net pass
        let (v, buf, lg) = if use_cnn {
            let key = self.tt_key(); let ec = unsafe { (*core::ptr::addr_of_mut!(EVC)).get_or_insert_with(HashMap::new) };
            if let Some(e) = ec.get(&key) { unsafe { EVC_HITS += 1; } (e.0, [0i32; 512], *e.1) }
            else {
                let v = self.cnn_eval(); let lg = cnn().as_ref().unwrap().lg;
                if unsafe { EVC_MAX } > 0 { if ec.len() >= unsafe { EVC_MAX } { ec.clear(); } ec.insert(key, (v, Box::new(lg))); }
                unsafe { EVC_MISS += 1; } (v, [0i32; 512], lg)
            }
        } else { let b = self.nn_act(pl, d_me, d_op); let h1 = self.nn_dims.1; (self.nn_value(&b[..h1]), b, [0f32; 243]) };
        let h1 = self.nn_dims.1;
        let step_lg = |e: &Self, rr: i32, cc: i32| if use_cnn { lg[((rr * 9 + cc) * 3 + 2) as usize] } else { e.pol_logit(&buf[..h1], (128 + rr * 9 + cc) as usize) };
        let wall_lg = |e: &Self, o: i32, rr: i32, c: i32| if use_cnn { lg[((rr * 9 + c) * 3 + o) as usize] } else { e.pol_logit(&buf[..h1], (o * 64 + rr * 8 + c) as usize) };
        let mut ch: Vec<(f32, i32)> = Vec::with_capacity(64);
        for &c in self.pawn_moves(pl).s() {
            let (r, cc) = (c / 9, c % 9); let rr = if pl == 1 { 8 - r } else { r };
            ch.push((step_lg(self, rr, cc), c));
        }
        if self.w[pl] > 0 {
            let mut ws: Vec<(f32, i32)> = Vec::with_capacity(128);
            for key in 0..128i32 {
                let (o, idx) = (key >> 6, key & 63); let (r, c) = (idx >> 3, idx & 7);
                if !self.wall_free(r, c, o) { continue; }
                let rr = if pl == 1 { 7 - r } else { r };
                ws.push((wall_lg(self, o, rr, c), key));
            }
            ws.sort_by(|x, y| y.0.partial_cmp(&x.0).unwrap());
            let mut got = 0;
            for &(lg, key) in ws.iter() {
                if got >= m.kw { break; }
                if self.wall_legal(key, pl, -1) { ch.push((lg, 100 + key)); got += 1; }
            }
        }
        let mx = ch.iter().fold(f32::MIN, |a, x| a.max(x.0));
        let mut s = 0.0; for x in ch.iter_mut() { x.0 = (x.0 - mx).exp(); s += x.0; }
        let first = m.t.len() as u32;
        for &(p, mv) in ch.iter() { m.t.push(MNode { mv: mv as i16, nc: 0, term: 0, prior: p / s, n: 0, w: 0.0, first: 0 }); }
        m.t[ni].first = first; m.t[ni].nc = ch.len() as u8;
        v
    }
    fn m_select(&self, m: &Mcts, ni: usize) -> usize {
        let nd = m.t[ni];
        let sq = (nd.n.max(1) as f32).sqrt();
        let pq = if nd.n > 0 { -nd.w / nd.n as f32 } else { 0.0 };
        let (mut best, mut bs) = (nd.first as usize, f32::MIN);
        for i in nd.first as usize..(nd.first as usize + nd.nc as usize) {
            let c = m.t[i];
            let q = if c.n > 0 { c.w / c.n as f32 } else { pq - m.fpu };
            let s = q + m.cpuct * c.prior * sq / (1.0 + c.n as f32);
            if s > bs { bs = s; best = i; }
        }
        best
    }
    fn mcts(&mut self, m: &mut Mcts, max_nodes: u32) -> i32 {
        let pol0 = self.pol_on; self.pol_on = true; self.nn_refresh();
        let key = self.tt_key();
        // reuse: continue the kept tree when this position is its root or one or two moves below it
        let mut kept = false;
        if m.reuse && !m.t.is_empty() {
            let at = if m.rkey == key { Some(0usize) } else { m.kids.iter().find(|x| x.0 == key).map(|x| x.1 as usize) };
            if let Some(i) = at {
                if i != 0 { m.reroot(i); m.noised = false; }
                kept = m.t[0].nc > 0;
            }
        }
        if !kept {
            m.t.clear(); m.noised = false;
            m.t.push(MNode { mv: -1, nc: 0, term: 0, prior: 1.0, n: 0, w: 0.0, first: 0 });
            let v0 = self.m_expand(m, 0); m.t[0].n = 1; m.t[0].w = -v0;
        }
        // self-play: Dirichlet(alpha) noise mixed into the root priors (weight eps), once per root
        if m.eps > 0.0 && !m.noised && m.t[0].nc > 1 {
            m.noised = true;
            let (f, n) = (m.t[0].first as usize, m.t[0].nc as usize);
            let mut g: Vec<f32> = (0..n).map(|_| m.gamma(m.alpha)).collect();
            let sum: f32 = g.iter().sum::<f32>().max(1e-9);
            for x in g.iter_mut() { *x /= sum; }
            for j in 0..n { let pr = m.t[f + j].prior; m.t[f + j].prior = (1.0 - m.eps) * pr + m.eps * g[j]; }
        }
        let mut path: Vec<(usize, i32, i32)> = Vec::with_capacity(256);
        let mut it = 0u32;
        let t_start = unsafe { now() };
        while m.t[0].nc > 0 && it < max_nodes {
            it += 1;
            if (it & 15) == 0 && it >= unsafe { MCTS_MIN } {
                let tn = unsafe { now() };
                if tn > self.deadline { break; }
                // early stop (EARLY_STOP on): the playouts left (at this call's rate, within the time and the node cap)
                // can no longer lift the runner-up past the most visited root move, which is the one played
                if unsafe { EARLY_STOP } && (it & 63) == 0 && tn > t_start {
                    let rate = it as f64 / (tn - t_start);
                    let left = ((self.deadline - tn) * rate).min((max_nodes - it) as f64);
                    let r = m.t[0]; let (mut b1, mut b2) = (0u32, 0u32);
                    for i in r.first as usize..(r.first as usize + r.nc as usize) {
                        let n = m.t[i].n; if n > b1 { b2 = b1; b1 = n; } else if n > b2 { b2 = n; }
                    }
                    if ((b1 - b2) as f64) > left { break; }
                }
            }
            if m.t.len() > 12_000_000 { break; }
            path.clear();
            let mut ni = 0usize;
            // value for the player who made the move into the last node on the path
            let val: f32;
            loop {
                let nd = m.t[ni];
                if nd.term != 0 { val = -(nd.term as f32); break; }
                if nd.nc == 0 {
                    if nd.n > 0 || ni == 0 { val = 0.0; break; }
                    let v = self.m_expand(m, ni);
                    val = -v; break;
                }
                if path.len() >= 200 { val = 0.0; break; }
                let c = self.m_select(m, ni);
                let mv = m.t[c].mv as i32;
                let mover = self.turn;
                let from = self.do_move(mv);
                path.push((c, mv, from));
                ni = c;
                if mv < 100 && self.at_goal(mover) { m.t[c].term = -1; val = 1.0; break; }
            }
            let mut x = val;
            for k in (0..path.len()).rev() {
                let (c, mv, from) = path[k];
                m.t[c].n += 1; m.t[c].w += x; x = -x;
                self.undo_move(mv, from);
            }
            m.t[0].n += 1; m.t[0].w += x;
        }
        self.nodes = it;
        self.pol_on = pol0;
        // reuse: the keys of the visited children and grandchildren, to find the next call's position in the tree
        m.kids.clear();
        if m.reuse {
            m.rkey = key;
            let r = m.t[0];
            for c in r.first as usize..(r.first as usize + r.nc as usize) {
                let nd = m.t[c];
                if nd.n == 0 { continue; }
                let from = self.do_move(nd.mv as i32);
                m.kids.push((self.tt_key(), c as u32));
                for g in nd.first as usize..(nd.first as usize + nd.nc as usize) {
                    if m.t[g].n == 0 { continue; }
                    let f2 = self.do_move(m.t[g].mv as i32); m.kids.push((self.tt_key(), g as u32)); self.undo_move(m.t[g].mv as i32, f2);
                }
                self.undo_move(nd.mv as i32, from);
            }
        }
        m.rootq = if m.t[0].n > 0 { -m.t[0].w / m.t[0].n as f32 } else { 0.0 };
        let r = m.t[0];
        let mut best = -1; let mut bn = 0u32;
        for i in r.first as usize..(r.first as usize + r.nc as usize) {
            if m.t[i].n > bn || best < 0 { bn = m.t[i].n; best = m.t[i].mv as i32; }
        }
        // repetition: the search knows no game history, so in a stand-off both sides can shuffle forever; a move to a
        // position the game (history keys from begin()) already had twice is played only when every visited move does
        if !self.seen.is_empty() && best >= 0 {
            let reps = |e: &mut Self, mv: i32| -> bool { let from = e.do_move(mv); let k = e.tt_key(); e.undo_move(mv, from); e.seen.get(&k).copied().unwrap_or(0) >= 2 };
            if reps(self, best) {
                let mut alt = -1; let mut an = 0u32;
                for i in r.first as usize..(r.first as usize + r.nc as usize) {
                    let (mv, n) = (m.t[i].mv as i32, m.t[i].n);
                    if n > an && !reps(self, mv) { an = n; alt = mv; }
                }
                if alt >= 0 { best = alt; }
            }
        }
        // io: visit counts of the root children (move, visits) for training targets
        let nc = r.nc as usize;
        self.io[0] = nc as i32;
        for (j, i) in (r.first as usize..r.first as usize + nc).enumerate() {
            if 2 + 2 * j < 4096 { self.io[1 + 2 * j] = m.t[i].mv as i32; self.io[2 + 2 * j] = m.t[i].n as i32; }
        }
        best
    }
}

// ---- convolutional net: policy + value on 9x9 planes, in the side to move's frame ----
// planes (CIN): my pawn, opponent's pawn, cells whose lower edge is walled, whose right edge is walled,
// H wall centres, V wall centres, my distance to goal per cell /16, the opponent's /16, my walls /10, its walls /10.
// The side to move's goal is row 8 (player 1's rows are flipped, walls rr = 7 - r, as for the MLP).
// Layout of w (f32): conv0 [9][CIN][C] + [C]; per block 2 x ([9][C][C] + [C]); policy 1x1 [C][3] + [3]
// (logits per cell: H wall at (r, c), V wall at (r, c), step to (r, c)); value 1x1 [C][2] + [2];
// dense [162][VH] + [VH]; out [VH] + [1] (tanh).
const CIN: usize = 10;     // planes of the first nets; cin 14 adds the four wall-effect planes below
const CIN_MAX: usize = 22;   // 14: + wall effects; 22: + path shape and wall race (bc_planes)
const CIN_WG: usize = 14;
// att: self-attention after residual block k when bit k-1 is set (ah heads, weights aw: see cnn_att); sa: its scratch
struct Cnn { cin: usize, c: usize, b: usize, vh: usize, w: Vec<f32>, on: bool, x: Vec<f32>, a: Vec<f32>, t: Vec<f32>, u: Vec<f32>, lg: [f32; 243],
    att: u32, ah: usize, aw: Vec<f32>, sa: Vec<f32> }
// weights of one attention layer: pos [81][C], then Q, K, V, O as kernel [C][C] (input-major) + bias [C]
fn att_len(c: usize) -> usize { 81 * c + 4 * (c * c + c) }
// self-attention over the 81 cells, in place on the padded map a (train-col.py's Attn): tokens = a cell's C channels;
// q = (t + pos) Wq + bq, k = (t + pos) Wk + bk, v = t Wv + bv; per head softmax(q k^T / sqrt(d)) v; then
// t <- ReLU(t + o Wo + bo). sa: scratch of 4 x 81 x C + C + 81
fn attn(a: &mut [f32], c: usize, h: usize, w: &[f32], sa: &mut [f32]) {
    let cc = c * c; let pos = &w[..81 * c]; let r = &w[81 * c..];
    let (wq, bq) = (&r[..cc], &r[cc..cc + c]); let r = &r[cc + c..];
    let (wk, bk) = (&r[..cc], &r[cc..cc + c]); let r = &r[cc + c..];
    let (wv, bv) = (&r[..cc], &r[cc..cc + c]); let r = &r[cc + c..];
    let (wo, bo) = (&r[..cc], &r[cc..cc + c]);
    let (q, r) = sa.split_at_mut(81 * c); let (k, r) = r.split_at_mut(81 * c); let (v, r) = r.split_at_mut(81 * c);
    let (o, r) = r.split_at_mut(81 * c); let (tp, sc) = r.split_at_mut(c);
    for i in 0..81 {
        let p = ((i / 9 + 1) * 11 + i % 9 + 1) * c; let t = &a[p..p + c];
        for j in 0..c { tp[j] = t[j] + pos[i * c + j]; }
        let (qi, ki, vi) = (&mut q[i * c..(i + 1) * c], &mut k[i * c..(i + 1) * c], &mut v[i * c..(i + 1) * c]);
        qi.copy_from_slice(bq); ki.copy_from_slice(bk); vi.copy_from_slice(bv);
        for m in 0..c {
            let (x, y) = (tp[m], t[m]); let (rq, rk, rv) = (&wq[m * c..(m + 1) * c], &wk[m * c..(m + 1) * c], &wv[m * c..(m + 1) * c]);
            for j in 0..c { qi[j] += x * rq[j]; ki[j] += x * rk[j]; vi[j] += y * rv[j]; }
        }
    }
    let d = c / h; let scale = 1.0 / (d as f32).sqrt();
    for hh in 0..h {
        let off = hh * d;
        for i in 0..81 {
            let qi = &q[i * c + off..i * c + off + d]; let mut mx = f32::NEG_INFINITY;
            for j in 0..81 {
                let kj = &k[j * c + off..j * c + off + d]; let mut s0 = 0.0; for e in 0..d { s0 += qi[e] * kj[e]; }
                let s0 = s0 * scale; sc[j] = s0; if s0 > mx { mx = s0; }
            }
            let mut sum = 0.0; for j in 0..81 { sc[j] = (sc[j] - mx).exp(); sum += sc[j]; }
            let oi = &mut o[i * c + off..i * c + off + d]; for e in 0..d { oi[e] = 0.0; }
            for j in 0..81 { let g = sc[j] / sum; let vj = &v[j * c + off..j * c + off + d]; for e in 0..d { oi[e] += g * vj[e]; } }
        }
    }
    for i in 0..81 {
        let p = ((i / 9 + 1) * 11 + i % 9 + 1) * c;
        tp.copy_from_slice(bo); let oi = &o[i * c..(i + 1) * c];
        for m in 0..c { let x = oi[m]; let r = &wo[m * c..(m + 1) * c]; for j in 0..c { tp[j] += x * r[j]; } }
        for j in 0..c { a[p + j] = (a[p + j] + tp[j]).max(0.0); }
    }
}
static mut CNN: Option<Cnn> = None;
fn cnn() -> &'static mut Option<Cnn> { unsafe { &mut *core::ptr::addr_of_mut!(CNN) } }
fn cnn_len(cin: usize, c: usize, b: usize, vh: usize) -> usize { 9 * cin * c + c + b * 2 * (9 * c * c + c) + c * 3 + 3 + c * 2 + 2 + 162 * vh + vh + vh + 1 }
fn cnn_on() -> bool { cnn().as_ref().map(|n| n.on).unwrap_or(false) }
// 3x3 convolution with ReLU on 11x11 zero-padded maps, [pixel][channel]; res: residual added before the ReLU.
// K = cout / 4 SIMD lanes kept in registers per output pixel.
#[cfg(target_arch = "wasm32")]
fn conv3k<const K: usize>(inp: &[f32], cin: usize, out: &mut [f32], w: &[f32], bias: &[f32], res: Option<&[f32]>) {
    use core::arch::wasm32::*;
    let cout = K * 4;
    unsafe {
        let wp = w.as_ptr(); let bp = bias.as_ptr(); let ip = inp.as_ptr(); let op = out.as_mut_ptr();
        let zero = f32x4_splat(0.0);
        for y in 1..10 {
            for x in 1..10 {
                let mut acc = [zero; K];
                for k in 0..K { acc[k] = v128_load(bp.add(k * 4) as *const v128); }
                for tap in 0..9 {
                    let src = ip.add(((y + tap / 3 - 1) * 11 + x + tap % 3 - 1) * cin);
                    let wt = wp.add(tap * cin * cout);
                    for ci in 0..cin {
                        let xv = *src.add(ci);
                        if xv == 0.0 { continue; }
                        let xs = f32x4_splat(xv); let row = wt.add(ci * cout);
                        for k in 0..K { acc[k] = f32x4_add(acc[k], f32x4_mul(xs, v128_load(row.add(k * 4) as *const v128))); }
                    }
                }
                let po = (y * 11 + x) * cout;
                for k in 0..K {
                    let mut a = acc[k];
                    if let Some(r) = res { a = f32x4_add(a, v128_load(r.as_ptr().add(po + k * 4) as *const v128)); }
                    v128_store(op.add(po + k * 4) as *mut v128, f32x4_max(a, zero));
                }
            }
        }
    }
}
// native (self-play): the same loop on fixed-size arrays, which the compiler vectorizes (AVX2 with target-cpu=native)
// native x86-64 (self-play on the VM): AVX2/FMA, NV vectors of 8 output channels, PX pixels per weight load
#[cfg(target_arch = "x86_64")]
unsafe fn conv_avx<const NV: usize, const PX: usize>(inp: &[f32], cin: usize, out: &mut [f32], w: &[f32], bias: &[f32], res: Option<&[f32]>) {
    let mut i0 = 0;
    while i0 < 81 {
        if i0 + PX <= 81 { conv_blk::<NV, PX>(inp, cin, out, w, bias, res, i0); i0 += PX; }
        else { conv_blk::<NV, 1>(inp, cin, out, w, bias, res, i0); i0 += 1; }
    }
}
#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2,fma")]
unsafe fn conv_blk<const NV: usize, const PX: usize>(inp: &[f32], cin: usize, out: &mut [f32], w: &[f32], bias: &[f32], res: Option<&[f32]>, i0: usize) {
    use std::arch::x86_64::*;
    let n = NV * 8;
    let (ip, wp, bp) = (inp.as_ptr(), w.as_ptr(), bias.as_ptr());
    let mut acc = [[_mm256_setzero_ps(); NV]; PX];
    let mut pp = [0usize; PX];
    for p in 0..PX { pp[p] = ((i0 + p) / 9 + 1) * 11 + (i0 + p) % 9 + 1; for v in 0..NV { acc[p][v] = _mm256_loadu_ps(bp.add(v * 8)); } }
    for tap in 0..9 {
        let off = (tap / 3) * 11 + tap % 3;
        let wt = wp.add(tap * cin * n);
        let mut src = [ip; PX];
        for p in 0..PX { src[p] = ip.add((pp[p] + off - 12) * cin); }
        for ci in 0..cin {
            let wr = wt.add(ci * n);
            let mut xb = [_mm256_setzero_ps(); PX];
            for p in 0..PX { xb[p] = _mm256_broadcast_ss(&*src[p].add(ci)); }
            for v in 0..NV {
                let wv = _mm256_loadu_ps(wr.add(v * 8));
                for p in 0..PX { acc[p][v] = _mm256_fmadd_ps(xb[p], wv, acc[p][v]); }
            }
        }
    }
    let z = _mm256_setzero_ps();
    let op = out.as_mut_ptr();
    for p in 0..PX {
        let po = pp[p] * n;
        for v in 0..NV {
            let mut a = acc[p][v];
            if let Some(r) = res { a = _mm256_add_ps(a, _mm256_loadu_ps(r.as_ptr().add(po + v * 8))); }
            _mm256_storeu_ps(op.add(po + v * 8), _mm256_max_ps(a, z));
        }
    }
}
#[cfg(not(target_arch = "wasm32"))]
fn conv3n<const N: usize>(inp: &[f32], cin: usize, out: &mut [f32], w: &[f32], bias: &[f32], res: Option<&[f32]>) {
    // three output pixels of a row at once, so each weight row is loaded once for three pixels
    for y in 1..10 {
        for x0 in (1..10).step_by(3) {
            let mut acc = [[0f32; N]; 3];
            for p in 0..3 { acc[p].copy_from_slice(&bias[..N]); }
            for tap in 0..9 {
                let base = ((y + tap / 3 - 1) * 11 + x0 + tap % 3 - 1) * cin;
                let wt = &w[tap * cin * N..(tap + 1) * cin * N];
                for ci in 0..cin {
                    let row: &[f32; N] = wt[ci * N..(ci + 1) * N].try_into().unwrap();
                    let (x1, x2, x3) = (inp[base + ci], inp[base + cin + ci], inp[base + 2 * cin + ci]);
                    for k in 0..N { acc[0][k] += x1 * row[k]; acc[1][k] += x2 * row[k]; acc[2][k] += x3 * row[k]; }
                }
            }
            for p in 0..3 {
                let po = (y * 11 + x0 + p) * N;
                let o: &mut [f32; N] = (&mut out[po..po + N]).try_into().unwrap();
                match res {
                    Some(r) => { let rr: &[f32; N] = r[po..po + N].try_into().unwrap(); for k in 0..N { o[k] = (acc[p][k] + rr[k]).max(0.0); } }
                    None => { for k in 0..N { o[k] = acc[p][k].max(0.0); } }
                }
            }
        }
    }
}
fn conv3(inp: &[f32], cin: usize, out: &mut [f32], cout: usize, w: &[f32], bias: &[f32], res: Option<&[f32]>) {
    #[cfg(target_arch = "wasm32")]
    match cout {
        8 => return conv3k::<2>(inp, cin, out, w, bias, res), 16 => return conv3k::<4>(inp, cin, out, w, bias, res),
        24 => return conv3k::<6>(inp, cin, out, w, bias, res), 32 => return conv3k::<8>(inp, cin, out, w, bias, res),
        48 => return conv3k::<12>(inp, cin, out, w, bias, res), 64 => return conv3k::<16>(inp, cin, out, w, bias, res),
        _ => {}
    }
    #[cfg(target_arch = "x86_64")]
    if cout % 8 == 0 && std::is_x86_feature_detected!("fma") && std::is_x86_feature_detected!("avx2") {
        unsafe {
            match cout {
                16 => return conv_avx::<2, 4>(inp, cin, out, w, bias, res), 24 => return conv_avx::<3, 3>(inp, cin, out, w, bias, res),
                32 => return conv_avx::<4, 3>(inp, cin, out, w, bias, res), 48 => return conv_avx::<6, 2>(inp, cin, out, w, bias, res),
                64 => return conv_avx::<8, 1>(inp, cin, out, w, bias, res), 96 => return conv_avx::<12, 1>(inp, cin, out, w, bias, res),
                128 => return conv_avx::<16, 1>(inp, cin, out, w, bias, res),
                _ => {}
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    match cout {
        16 => return conv3n::<16>(inp, cin, out, w, bias, res), 24 => return conv3n::<24>(inp, cin, out, w, bias, res),
        32 => return conv3n::<32>(inp, cin, out, w, bias, res), 48 => return conv3n::<48>(inp, cin, out, w, bias, res),
        64 => return conv3n::<64>(inp, cin, out, w, bias, res), 96 => return conv3n::<96>(inp, cin, out, w, bias, res),
        128 => return conv3n::<128>(inp, cin, out, w, bias, res),
        _ => {}
    }
    let mut accb = [0f32; 128];
    for y in 1..10 {
        for x in 1..10 {
            let acc = &mut accb[..cout];
            acc.copy_from_slice(bias);
            for tap in 0..9 {
                let pi = ((y + tap / 3 - 1) * 11 + x + tap % 3 - 1) * cin;
                let src = &inp[pi..pi + cin];
                let wt = &w[tap * cin * cout..(tap + 1) * cin * cout];
                for ci in 0..cin {
                    let xv = src[ci];
                    if xv == 0.0 { continue; }
                    let row = &wt[ci * cout..(ci + 1) * cout];
                    for (a, &wv) in acc.iter_mut().zip(row) { *a += xv * wv; }
                }
            }
            let po = (y * 11 + x) * cout;
            let o = &mut out[po..po + cout];
            match res {
                Some(r) => { let rr = &r[po..po + cout]; for k in 0..cout { o[k] = (acc[k] + rr[k]).max(0.0); } }
                None => { for k in 0..cout { o[k] = acc[k].max(0.0); } }
            }
        }
    }
}
impl Eng {
    // input planes of the current position for the side to move (x: 121 * CIN, zeroed here)
    fn cnn_planes(&self, x: &mut [f32], cin: usize) {
        for v in x.iter_mut() { *v = 0.0; }
        let pl = self.turn; let op = 1 - pl; let fl = pl == 1;
        let px = |y: usize, xx: usize| ((y + 1) * 11 + xx + 1) * cin;
        let mut hb = [false; 81]; let mut vb = [false; 81];
        for k in 0..64 {
            let (r, c) = (k / 8, k % 8); let rr = if fl { 7 - r } else { r };
            if self.h[k] != 0 { hb[rr * 9 + c] = true; hb[rr * 9 + c + 1] = true; x[px(rr, c) + 4] = 1.0; }
            if self.v[k] != 0 { vb[rr * 9 + c] = true; vb[(rr + 1) * 9 + c] = true; x[px(rr, c) + 5] = 1.0; }
        }
        for i in 0..81 { let (r, c) = (i / 9, i % 9); if hb[i] { x[px(r, c) + 2] = 1.0; } if vb[i] { x[px(r, c) + 3] = 1.0; } }
        let cell = |q: usize| { let p = self.p[q] as usize; let (r, c) = (p / 9, p % 9); (if fl { 8 - r } else { r }, c) };
        let (mr, mc) = cell(pl); let (or, oc) = cell(op);
        x[px(mr, mc)] = 1.0; x[px(or, oc) + 1] = 1.0;
        for (ch, goal) in [(6usize, 8usize), (7, 0)] {
            let mut d = [99u8; 81]; let mut q = [0u8; 81]; let (mut h, mut t) = (0, 0);
            for c in 0..9 { d[goal * 9 + c] = 0; q[t] = (goal * 9 + c) as u8; t += 1; }
            while h < t {
                let i = q[h] as usize; h += 1; let (r, c) = (i / 9, i % 9); let nd = d[i] + 1;
                let mut go = |j: usize| { if d[j] == 99 { d[j] = nd; q[t] = j as u8; t += 1; } };
                if r < 8 && !hb[i] { go(i + 9); }
                if r > 0 && !hb[i - 9] { go(i - 9); }
                if c < 8 && !vb[i] { go(i + 1); }
                if c > 0 && !vb[i - 1] { go(i - 1); }
            }
            for i in 0..81 { x[px(i / 9, i % 9) + ch] = (d[i].min(32) as f32) / 16.0; }
        }
        let (wm, wo) = (self.w[pl] as f32 / 10.0, self.w[op] as f32 / 10.0);
        for i in 0..81 { let o = px(i / 9, i % 9); x[o + 8] = wm; x[o + 9] = wo; }
        if cin >= CIN_WG {
            // wall-effect planes, at each wall's centre like planes 4/5: how much a wall placed there would
            // lengthen the opponent's shortest path (10: H, 11: V) and mine (12: H, 13: V), / 8; 0 where it cannot go
            let mut hw = [false; 64]; let mut vw = [false; 64];
            for k in 0..64 { let (r, c) = (k / 8, k % 8); let rr = if fl { 7 - r } else { r }; hw[rr * 8 + c] = self.h[k] != 0; vw[rr * 8 + c] = self.v[k] != 0; }
            let g = wall_gains(&hb, &vb, &hw, &vw, mr * 9 + mc, or * 9 + oc);
            for k in 0..64 {
                let (r, c) = (k / 8, k % 8); let o = px(r, c);
                x[o + 10] = g[1][k] as f32 / 8.0; x[o + 11] = g[1][64 + k] as f32 / 8.0;
                x[o + 12] = g[0][k] as f32 / 8.0; x[o + 13] = g[0][64 + k] as f32 / 8.0;
            }
            if cin >= CIN_MAX {
                let bc = bc_planes(&hb, &vb, &g, mr * 9 + mc, or * 9 + oc, self.w[pl] > 0, self.w[op] > 0);
                for j in 0..8 { for i in 0..81 { x[px(i / 9, i % 9) + 14 + j] = bc[j * 81 + i] as f32 / 8.0; } }
            }
        }
    }
    // value (tanh, side to move) of the current position; the 243 policy logits go to the net's lg
    fn cnn_eval(&mut self) -> f32 {
        let n = cnn().as_mut().unwrap();
        let (cin, c, b, vh) = (n.cin, n.c, n.b, n.vh);
        let mut x = std::mem::take(&mut n.x); let mut a = std::mem::take(&mut n.a);
        let mut t = std::mem::take(&mut n.t); let mut u = std::mem::take(&mut n.u);
        self.cnn_planes(&mut x, cin);
        let w = &n.w; let mut o = 0;
        conv3(&x, cin, &mut a, c, &w[o..o + 9 * cin * c], &w[o + 9 * cin * c..o + 9 * cin * c + c], None); o += 9 * cin * c + c;
        let mut sa = std::mem::take(&mut n.sa);
        for bi in 0..b {
            conv3(&a, c, &mut t, c, &w[o..o + 9 * c * c], &w[o + 9 * c * c..o + 9 * c * c + c], None); o += 9 * c * c + c;
            conv3(&t, c, &mut u, c, &w[o..o + 9 * c * c], &w[o + 9 * c * c..o + 9 * c * c + c], Some(&a)); o += 9 * c * c + c;
            std::mem::swap(&mut a, &mut u);
            if (n.att >> bi) & 1 == 1 {
                let l = (n.att & ((1u32 << bi) - 1)).count_ones() as usize; let al = att_len(c);
                attn(&mut a, c, n.ah, &n.aw[l * al..(l + 1) * al], &mut sa);
            }
        }
        n.sa = sa;
        let (pw, pb) = (o, o + c * 3); o += c * 3 + 3;
        let (vw, vb) = (o, o + c * 2); o += c * 2 + 2;
        let (dw, db) = (o, o + 162 * vh); o += 162 * vh + vh;
        let (ow, ob) = (o, o + vh);
        let mut vp = [0f32; 162];
        for i in 0..81 {
            let ap = &a[((i / 9 + 1) * 11 + i % 9 + 1) * c..][..c];
            for j in 0..3 { let mut s = w[pb + j]; for k in 0..c { s += ap[k] * w[pw + k * 3 + j]; } n.lg[i * 3 + j] = s; }
            for j in 0..2 { let mut s = w[vb + j]; for k in 0..c { s += ap[k] * w[vw + k * 2 + j]; } vp[i * 2 + j] = s.max(0.0); }
        }
        let mut hv = [0f32; 256];
        let hv = &mut hv[..vh]; hv.copy_from_slice(&w[db..db + vh]);
        for i in 0..162 { let xv = vp[i]; if xv == 0.0 { continue; } for (hh, &wv) in hv.iter_mut().zip(&w[dw + i * vh..dw + (i + 1) * vh]) { *hh += xv * wv; } }
        let mut z = w[ob];
        for j in 0..vh { z += hv[j].max(0.0) * w[ow + j]; }
        n.x = x; n.a = a; n.t = t; n.u = u;
        z.tanh()
    }
}
// BFS over the 9x9 cells from the given sources; hb[i]: the edge below cell i is walled, vb[i]: the edge right of it
fn bfs81(hb: &[bool; 81], vb: &[bool; 81], src: &[usize]) -> [u8; 81] {
    let mut d = [99u8; 81]; let mut q = [0u8; 81]; let (mut h, mut t) = (0, 0);
    for &s in src { d[s] = 0; q[t] = s as u8; t += 1; }
    while h < t {
        let i = q[h] as usize; h += 1; let (r, c) = (i / 9, i % 9); let nd = d[i] + 1;
        let mut go = |j: usize| { if d[j] == 99 { d[j] = nd; q[t] = j as u8; t += 1; } };
        if r < 8 && !hb[i] { go(i + 9); }
        if r > 0 && !hb[i - 9] { go(i - 9); }
        if c < 8 && !vb[i] { go(i + 1); }
        if c > 0 && !vb[i - 1] { go(i - 1); }
    }
    d
}
/// Wall effects in the mover's frame (mover at `me` heads for row 8, the opponent at `op` for row 0; pawns and
/// jumps ignored): [player][o * 64 + r * 8 + c] = how many steps a wall there adds to that player's shortest path
/// (0 = me, 1 = opponent). 0 for a wall that overlaps or crosses one on the board, or cuts someone off.
/// Only walls that block an edge of some shortest path are re-measured; the rest add nothing.
fn wall_gains(hb: &[bool; 81], vb: &[bool; 81], hw: &[bool; 64], vw: &[bool; 64], me: usize, op: usize) -> [[u8; 128]; 2] {
    let mut out = [[0u8; 128]; 2]; let mut bad = [false; 128];
    let goals = [[72usize, 73, 74, 75, 76, 77, 78, 79, 80], [0, 1, 2, 3, 4, 5, 6, 7, 8]];
    let wall_ok = |o: usize, r: usize, c: usize| -> bool {
        if o == 0 { !(hw[r * 8 + c] || (c > 0 && hw[r * 8 + c - 1]) || (c < 7 && hw[r * 8 + c + 1]) || vw[r * 8 + c]) }
        else { !(vw[r * 8 + c] || (r > 0 && vw[(r - 1) * 8 + c]) || (r < 7 && vw[(r + 1) * 8 + c]) || hw[r * 8 + c]) }
    };
    for p in 0..2 {
        let s = if p == 0 { me } else { op };
        let dg = bfs81(hb, vb, &goals[p]); let df = bfs81(hb, vb, &[s]); let dd = dg[s];
        if dd == 99 { continue; }
        // a step a -> b lies on a shortest path
        let tight = |a: usize, b: usize| df[a] as u16 + 1 + dg[b] as u16 == dd as u16 || df[b] as u16 + 1 + dg[a] as u16 == dd as u16;
        for k in 0..128 {
            let (o, r, c) = (k / 64, (k % 64) / 8, k % 8);
            if !wall_ok(o, r, c) { bad[k] = true; continue; }
            let i = r * 9 + c;
            let hit = if o == 0 { tight(i, i + 9) || tight(i + 1, i + 10) } else { tight(i, i + 1) || tight(i + 9, i + 10) };
            if !hit { continue; }
            let (mut h2, mut v2) = (*hb, *vb);
            if o == 0 { h2[i] = true; h2[i + 1] = true; } else { v2[i] = true; v2[i + 9] = true; }
            let nd = bfs81(&h2, &v2, &goals[p])[s];
            if nd == 99 { bad[k] = true; } else { out[p][k] = (nd - dd).min(16); }
        }
    }
    for k in 0..128 { if bad[k] { out[0][k] = 0; out[1][k] = 0; } }
    out
}
/// planes 14..21 (values x 8, mover's frame; = row_extra planes 6..13): B path shape: 0/1 me: cell on a shortest
/// path (8), 8 / (cells at that distance on shortest paths); 2/3 the same for the opponent. C wall race: 4/5 best
/// single-wall gain against the opponent / me, 6 distance gap (opponent - me), 7 the gap after each side with walls
/// spends its best single wall. g: wall_gains of the position (me = 0, opponent = 1)
fn bc_planes(hb: &[bool; 81], vb: &[bool; 81], g: &[[u8; 128]; 2], me: usize, op: usize, wm: bool, wo: bool) -> [i8; 8 * 81] {
    let mut out = [0i8; 8 * 81]; let mut d0 = [0i32; 2];
    for (p, s) in [(0usize, me), (1, op)] {
        let dg = bfs81(hb, vb, &GOALS[p]); let df = bfs81(hb, vb, &[s]); let dd = dg[s]; d0[p] = dd as i32;
        if dd < 99 {
            let mut width = [0i32; 99];
            for i in 0..81 { if df[i] as u16 + dg[i] as u16 == dd as u16 { width[df[i] as usize] += 1; } }
            for i in 0..81 { if df[i] as u16 + dg[i] as u16 == dd as u16 { out[p * 162 + i] = 8; out[p * 162 + 81 + i] = (8 / width[df[i] as usize].max(1)) as i8; } }
        }
    }
    let best = |p: usize| g[p].iter().map(|&x| x as i32).max().unwrap_or(0).min(16);
    let (b1, b0) = (best(1), best(0));
    let vals = [b1, b0, (d0[1] - d0[0]).clamp(-16, 16), ((d0[1] + if wm { b1 } else { 0 }) - (d0[0] + if wo { b0 } else { 0 })).clamp(-16, 16)];
    for (j, v) in vals.iter().enumerate() { for i in 0..81 { out[(4 + j) * 81 + i] = *v as i8; } }
    out
}
// ---- trap search: threat-space search over walls ----
// "Can the attacker force a win?" on an abstract board (pawns never block each other, no jumps): the attacker
// plays walls that lengthen the defender's shortest path (KA best) or steps along its own; the defender steps along
// its own path, plays walls that lengthen the attacker's path (KD best) or spoils the attacker's best walls (a wall
// that overlaps or crosses one of them). With no walls left on either side the race is exact.
#[derive(Clone, Copy, Hash, PartialEq, Eq)]
pub struct Tp { pub hw: u64, pub vw: u64, pub p: [u8; 2], pub w: [i8; 2], pub turn: u8 }
const TKA: usize = 6; const TKD: usize = 5;
impl Tp {
    fn hb(&self, r: usize, c: usize) -> bool { r < 8 && ((c < 8 && self.hw >> (r * 8 + c) & 1 != 0) || (c > 0 && self.hw >> (r * 8 + c - 1) & 1 != 0)) }
    fn vb(&self, r: usize, c: usize) -> bool { c < 8 && ((r < 8 && self.vw >> (r * 8 + c) & 1 != 0) || (r > 0 && self.vw >> ((r - 1) * 8 + c) & 1 != 0)) }
    fn bfs(&self, src: &[usize]) -> [u8; 81] {
        let mut d = [99u8; 81]; let mut q = [0u8; 81]; let (mut h, mut t) = (0, 0);
        for &x in src { d[x] = 0; q[t] = x as u8; t += 1; }
        while h < t {
            let i = q[h] as usize; h += 1; let (r, c) = (i / 9, i % 9); let nd = d[i] + 1;
            let mut go = |j: usize| { if d[j] == 99 { d[j] = nd; q[t] = j as u8; t += 1; } };
            if r < 8 && !self.hb(r, c) { go(i + 9); }
            if r > 0 && !self.hb(r - 1, c) { go(i - 9); }
            if c < 8 && !self.vb(r, c) { go(i + 1); }
            if c > 0 && !self.vb(r, c - 1) { go(i - 1); }
        }
        d
    }
    fn dg(&self, q: usize) -> [u8; 81] { if q == 0 { self.bfs(&[72, 73, 74, 75, 76, 77, 78, 79, 80]) } else { self.bfs(&[0, 1, 2, 3, 4, 5, 6, 7, 8]) } }
    fn ok(&self, k: usize) -> bool {
        let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let b = |m: u64, j: usize| m >> j & 1 != 0;
        if o == 0 { !(b(self.hw, r * 8 + c) || (c > 0 && b(self.hw, r * 8 + c - 1)) || (c < 7 && b(self.hw, r * 8 + c + 1)) || b(self.vw, r * 8 + c)) }
        else { !(b(self.vw, r * 8 + c) || (r > 0 && b(self.vw, (r - 1) * 8 + c)) || (r < 7 && b(self.vw, (r + 1) * 8 + c)) || b(self.hw, r * 8 + c)) }
    }
    fn put(&self, k: usize) -> Tp { let mut t = *self; if k < 64 { t.hw |= 1 << k; } else { t.vw |= 1 << (k - 64); } t.w[t.turn as usize] -= 1; t.turn ^= 1; t }
    fn step(&self, to: usize) -> Tp { let mut t = *self; t.p[t.turn as usize] = to as u8; t.turn ^= 1; t }
    // legal walls lengthening player q's shortest path, by gain (largest first): (gain, key, child)
    fn hits(&self, q: usize) -> Vec<(i32, usize, Tp)> { self.hits_k(q, false) }
    // loose: also count walls that are illegal now only because they would shut in a pawn: the placer (1 - q) can
    // walk out of the pocket first, and q's own pawn, walking on, can leave the cell where the wall would shut it in
    // (a 'gain' of 99). A lock must not rest on either.
    fn hits_k(&self, q: usize, loose: bool) -> Vec<(i32, usize, Tp)> {
        let s = self.p[q] as usize; let dg = self.dg(q); let df = self.bfs(&[s]); let dd = dg[s];
        let tight = |a: usize, b: usize| df[a] as u16 + 1 + dg[b] as u16 == dd as u16 || df[b] as u16 + 1 + dg[a] as u16 == dd as u16;
        let mut v = Vec::new(); if dd >= 99 { return v; }
        for k in 0..128 {
            let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let i = r * 9 + c;
            let hit = if o == 0 { tight(i, i + 9) || tight(i + 1, i + 10) } else { tight(i, i + 1) || tight(i + 9, i + 10) };
            if !hit || !self.ok(k) { continue; }
            let t = self.put(k); let a = t.dg(0)[t.p[0] as usize]; let b = t.dg(1)[t.p[1] as usize];
            let (own, placer) = if q == 0 { (a, b) } else { (b, a) };
            if (own >= 99 || placer >= 99) && !loose { continue; }
            let g = own as i32 - dd as i32;
            if g >= 1 { v.push((g, k, t)); }
        }
        v.sort_by(|x, y| y.0.cmp(&x.0)); v
    }
    // steps of the side to move along its shortest path (at most 2; the other pawn's cell skipped)
    fn steps(&self) -> Vec<(usize, Tp)> {
        let q = self.turn as usize; let s = self.p[q] as usize; let dg = self.dg(q); let (r, c) = (s / 9, s % 9); let mut v = Vec::new();
        let mut try_ = |j: usize, open: bool| { if open && dg[j] < dg[s] && j != self.p[1 - q] as usize && v.len() < 2 { v.push((j, self.step(j))); } };
        if r < 8 { try_(s + 9, !self.hb(r, c)); } if r > 0 { try_(s - 9, !self.hb(r - 1, c)); }
        if c < 8 { try_(s + 1, !self.vb(r, c)); } if c > 0 { try_(s - 1, !self.vb(r, c - 1)); }
        v
    }
    fn at_goal(&self, q: usize) -> bool { let r = self.p[q] / 9; if q == 0 { r == 8 } else { r == 0 } }
    fn rd(&self, q: usize) -> u8 { self.dg(q)[self.p[q] as usize] }
    // pawn moves of q with the real rules (the other pawn blocks: straight jump, or diagonal when a wall or the edge
    // is behind it), as cells
    fn pawn_moves(&self, q: usize) -> Vec<usize> {
        let x = self.p[q] as usize; let y = self.p[1 - q] as usize; let mut v = Vec::new();
        // open(a, d): the cell next to a in direction d (0 down r+1, 1 up, 2 right c+1, 3 left), if no wall/edge
        let open = |a: usize, d: usize| -> Option<usize> {
            let (r, c) = (a / 9, a % 9);
            match d { 0 => if r < 8 && !self.hb(r, c) { Some(a + 9) } else { None },
                      1 => if r > 0 && !self.hb(r - 1, c) { Some(a - 9) } else { None },
                      2 => if c < 8 && !self.vb(r, c) { Some(a + 1) } else { None },
                      _ => if c > 0 && !self.vb(r, c - 1) { Some(a - 1) } else { None } }
        };
        for d in 0..4 {
            let Some(n) = open(x, d) else { continue };
            if n != y { v.push(n); continue; }
            if let Some(b) = open(y, d) { v.push(b); continue; }
            for e in if d < 2 { [2, 3] } else { [0, 1] } { if let Some(b) = open(y, e) { if b != x { v.push(b); } } }
        }
        v
    }
}
// exact race once neither side has walls: pawns block each other and jump (the face-off tempo), both sides moving
// only along moves that do not lengthen their own path. Does `atk` win with `turn` to move?
fn race_win(t: &Tp, atk: usize, memo: &mut HashMap<(u8, u8, u8, u8), bool>, depth: u8) -> bool {
    if t.at_goal(atk) { return true; } if t.at_goal(1 - atk) { return false; }
    let q = t.turn as usize; let dg = t.dg(q); let (a, d) = (t.rd(atk), t.rd(1 - atk));
    if depth == 0 { return if q == atk { a <= d } else { a < d }; }
    let key = (t.p[0], t.p[1], t.turn, depth); if let Some(&r) = memo.get(&key) { return r; }
    let cur = dg[t.p[q] as usize];
    let mut kids: Vec<usize> = t.pawn_moves(q).into_iter().filter(|&c| dg[c] <= cur).collect();
    if kids.is_empty() { kids = t.pawn_moves(q); }
    let res = if q == atk { kids.iter().any(|&c| race_win(&t.step(c), atk, memo, depth - 1)) }
              else { kids.iter().all(|&c| race_win(&t.step(c), atk, memo, depth - 1)) };
    memo.insert(key, res); res
}
impl Tp {
    // ---- locks (Sugiyama's winning pattern): q is "locked" when the opponent's walls can no longer lengthen q's path:
    // no single wall gains, and (opponent with 2+ walls) no zero-gain wall on q's shortest routes sets up one that does.
    // Typically q's walls made the blocking walls illegal (overlap / cross / cut-off).
    fn locked(&self, q: usize) -> bool { self.locked_k(q, false) }
    fn locked_k(&self, q: usize, loose: bool) -> bool {
        if self.w[1 - q] <= 0 { return true; }
        if !self.hits_k(q, loose).is_empty() { return false; }
        let s = self.p[q] as usize; let dg = self.dg(q); let df = self.bfs(&[s]); let dd = dg[s];
        let tight = |a: usize, b: usize| df[a] as u16 + 1 + dg[b] as u16 == dd as u16 || df[b] as u16 + 1 + dg[a] as u16 == dd as u16;
        // 2-wall setups need two walls in the opponent's hand
        for k in 0..(if self.w[1 - q] >= 2 { 128 } else { 0 }) {
            let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let i = r * 9 + c;
            let hit = if o == 0 { tight(i, i + 9) || tight(i + 1, i + 10) } else { tight(i, i + 1) || tight(i + 9, i + 10) };
            if !hit || !self.ok(k) { continue; }
            let mut t = *self; t.turn = (1 - q) as u8; let t = t.put(k);
            if (t.rd(q) >= 99 || t.rd(1 - q) >= 99) && !loose { continue; }
            if !t.hits_k(q, loose).is_empty() { return false; }
        }
        // and further down q's shortest routes: a wall that gains nothing now can gain once q's pawn has walked on and
        // the other routes are behind it (a1h in a real game: locked at c5, a2v +2 once the pawn reached a3). So no
        // single wall may gain from any cell of q's shortest routes either
        for i in 0..81 {
            if i == s || df[i] as u16 + dg[i] as u16 != dd as u16 || dg[i] == 0 || i == self.p[1 - q] as usize { continue; }
            let mut t = *self; t.p[q] = i as u8;
            if !t.hits_k(q, loose).is_empty() { return false; }
        }
        true
    }
    // winning lock walls of the side to move q: after the wall the opponent (to move) cannot slow q any more and q is
    // strictly ahead in the race. Only walls touching q's shortest routes (or next to them) are tried.
    fn win_locks(&self) -> Vec<usize> {
        let q = self.turn as usize; let mut v = Vec::new(); if self.w[q] <= 0 { return v; }
        let s = self.p[q] as usize; let dg = self.dg(q); let df = self.bfs(&[s]); let dd = dg[s]; if dd >= 99 { return v; }
        let mut near = [false; 81];
        for i in 0..81 { if df[i] as u16 + dg[i] as u16 == dd as u16 {
            let (r, c) = (i / 9, i % 9); near[i] = true;
            if r > 0 { near[i - 9] = true; } if r < 8 { near[i + 9] = true; } if c > 0 { near[i - 1] = true; } if c < 8 { near[i + 1] = true; }
        } }
        for k in 0..128 {
            let (r, c) = ((k % 64) / 8, k % 8); let i = r * 9 + c;
            if !(near[i] || near[i + 1] || near[i + 9] || near[i + 10]) || !self.ok(k) { continue; }
            let t = self.put(k); let (a, b) = (t.rd(q), t.rd(1 - q));
            if a >= 99 || b >= 99 || a >= b { continue; }   // opponent to move: q wins the race only when strictly shorter
            if t.locked(q) { v.push(k); }
        }
        v
    }
}
impl Tp {
    // defence walls of q (q to move, q has walls): walls that do not lengthen q's own path but lower the opponent's
    // best single-wall gain against q, by how much (largest first, at most n). A lock is the extreme case (gain -> 0).
    fn def_walls(&self, q: usize, n: usize) -> Vec<(i32, usize, Tp)> {
        let mut v = Vec::new(); if self.w[q] <= 0 || self.w[1 - q] <= 0 { return v; }
        let g0 = self.hits(q).first().map(|x| x.0).unwrap_or(0); if g0 <= 0 { return v; }
        let s = self.p[q] as usize; let dg = self.dg(q); let df = self.bfs(&[s]); let dd = dg[s]; if dd >= 99 { return v; }
        let mut near = [false; 81];
        for i in 0..81 { if df[i] as u16 + dg[i] as u16 == dd as u16 {
            let (r, c) = (i / 9, i % 9); near[i] = true;
            if r > 0 { near[i - 9] = true; } if r < 8 { near[i + 9] = true; } if c > 0 { near[i - 1] = true; } if c < 8 { near[i + 1] = true; }
        } }
        for k in 0..128 {
            let (r, c) = ((k % 64) / 8, k % 8); let i = r * 9 + c;
            if !(near[i] || near[i + 1] || near[i + 9] || near[i + 10]) || !self.ok(k) { continue; }
            let t = self.put(k); let a = t.rd(q); if a >= 99 || t.rd(1 - q) >= 99 || a > dd { continue; }   // own path not longer
            let g1 = t.hits(q).first().map(|x| x.0).unwrap_or(0);
            if g1 < g0 { v.push((g0 - g1, k, t)); }
        }
        v.sort_by(|x, y| y.0.cmp(&x.0)); v.truncate(n); v
    }
}
// LOCK: lock walls in the trap search (attacker: a winning lock wins; defender: spoils them) and in trap_defend
static mut LOCK_ON: bool = true;
#[no_mangle]
pub extern "C" fn lock_set(on: i32) { unsafe { LOCK_ON = on != 0; } }
// LOCK_TERM: MCTS settles races where a lock makes the walls in hand useless (see m_expand)
static mut LOCK_TERM: bool = true;
#[no_mangle]
pub extern "C" fn lock_term_set(on: i32) { unsafe { LOCK_TERM = on != 0; } }
// spoilers of a wall: the walls that overlap or cross it
fn spoilers(k: usize) -> Vec<usize> {
    let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let mut sp = vec![(1 - o) * 64 + r * 8 + c];
    if o == 0 { if c > 0 { sp.push(k - 1); } if c < 7 { sp.push(k + 1); } } else { if r > 0 { sp.push(k - 8); } if r < 7 { sp.push(k + 8); } }
    sp
}
struct Tss { tt: std::collections::HashMap<(Tp, u8), (u8, bool)>, nodes: u64, limit: u64, lock_min: u8 }
// TRAP_FULL: the defender's replies are all its legal moves (every pawn move with the jump rules, every legal wall),
// not the selected few, so a forced win the trap search reports is a proof (Ariadne: trap_full_set)
static mut TRAP_FULL: bool = false;
#[no_mangle]
pub extern "C" fn trap_full_set(on: i32) { unsafe { TRAP_FULL = on != 0; } }
// trap_pick's time budget: past it every trap search stops as if out of nodes (0 = no time limit)
static mut TRAP_DEADLINE: f64 = 0.0;
static mut TRAP_MS: f64 = 0.0;
impl Tss {
    fn win(&mut self, t: &Tp, atk: usize, depth: u8) -> bool {
        let def = 1 - atk;
        if t.at_goal(atk) { return true; } if t.at_goal(def) { return false; }
        if t.w[0] <= 0 && t.w[1] <= 0 {
            let (da, dd) = (t.dg(atk)[t.p[atk] as usize], t.dg(def)[t.p[def] as usize]);
            // far apart races are exact by distance; close ones with the jump rules
            if (unsafe { LOCK_ON } || unsafe { TRAP_FULL }) && (da as i32 - dd as i32).abs() <= 2 {
                let mut memo = HashMap::new(); self.nodes += 4;
                return race_win(t, atk, &mut memo, (da as u16 + dd as u16 + 6).min(40) as u8);
            }
            return if t.turn as usize == atk { da <= dd } else { da < dd };
        }
        if depth == 0 || self.nodes >= self.limit { return false; }
        if let Some(&(d, r)) = self.tt.get(&(*t, atk as u8)) { if (r && d <= depth) || (!r && d >= depth) { return r; } }
        self.nodes += 1;
        if self.nodes & 63 == 0 && unsafe { TRAP_DEADLINE > 0.0 && now() > TRAP_DEADLINE } { self.nodes = self.limit; return false; }
        let lock = unsafe { LOCK_ON } && depth >= self.lock_min;
        if lock && t.turn as usize == atk && t.w[atk] > 0 {
            self.nodes += 16; if !t.win_locks().is_empty() { self.tt.insert((*t, atk as u8), (depth, true)); return true; }
        }
        let res = if t.turn as usize == atk {
            let mut kids: Vec<Tp> = Vec::new();
            if t.w[atk] > 0 { kids.extend(t.hits(def).into_iter().take(TKA).map(|x| x.2)); }
            kids.extend(t.steps().into_iter().map(|x| x.1));
            kids.iter().any(|k| self.win(k, atk, depth - 1))
        } else if unsafe { TRAP_FULL } {
            let mut kids: Vec<Tp> = t.pawn_moves(def).into_iter().map(|j| t.step(j)).collect();
            if t.w[def] > 0 {
                for k in 0..128 { if t.ok(k) { let ch = t.put(k); if ch.rd(0) < 99 && ch.rd(1) < 99 { kids.push(ch); } } }
            }
            self.nodes += kids.len() as u64 / 8;
            !kids.is_empty() && kids.iter().all(|k| self.win(k, atk, depth - 1))
        } else {
            let mut kids: Vec<Tp> = t.steps().into_iter().map(|x| x.1).collect();
            if t.w[def] > 0 {
                kids.extend(t.hits(atk).into_iter().take(TKD).map(|x| x.2));
                // spoilers: walls overlapping or crossing the attacker's three best walls
                let mut a2 = *t; a2.turn = atk as u8;
                for (_, k, _) in a2.hits(def).into_iter().take(3) {
                    let (o, r, c) = (k / 64, (k % 64) / 8, k % 8);
                    let mut sp = vec![(1 - o) * 64 + r * 8 + c];
                    if o == 0 { if c > 0 { sp.push(k - 1); } if c < 7 { sp.push(k + 1); } } else { if r > 0 { sp.push(k - 8); } if r < 7 { sp.push(k + 8); } }
                    for j in sp { if t.ok(j) { let ch = t.put(j); if ch.dg(0)[ch.p[0] as usize] < 99 && ch.dg(1)[ch.p[1] as usize] < 99 { kids.push(ch); } } }
                }
                // the attacker's winning lock walls next move: spoil them (overlap / cross); and the defender's own
                // defence walls (lower the attacker's best wall against the defender)
                if unsafe { LOCK_ON } && depth >= self.lock_min + 1 {
                    self.nodes += 16; kids.extend(t.def_walls(def, 3).into_iter().map(|x| x.2));
                }
                if unsafe { LOCK_ON } && depth >= self.lock_min + 1 && t.w[atk] > 0 {
                    self.nodes += 16;
                    for k in a2.win_locks().into_iter().take(4) { for j in spoilers(k) {
                        if t.ok(j) { let ch = t.put(j); if ch.rd(0) < 99 && ch.rd(1) < 99 { kids.push(ch); } }
                    } }
                }
            }
            !kids.is_empty() && kids.iter().all(|k| self.win(k, atk, depth - 1))
        };
        if self.nodes < self.limit { self.tt.insert((*t, atk as u8), (depth, res)); }
        res
    }
}
/// a forced win for the side to move by the trap search within max_depth plies (odd, iterative deepening):
/// (plies, first move code: cell for a step, 100 + key for a wall)
pub fn trap_search(t: &Tp, max_depth: u8, limit: u64) -> Option<(u8, i32)> {
    let t = *t; let atk = t.turn as usize; let mut ts = Tss { tt: HashMap::new(), nodes: 0, limit, lock_min: 99 };
    // a winning lock wall now (plies 0 marks it)
    if unsafe { LOCK_ON } && t.w[atk] > 0 { if let Some(&k) = t.win_locks().first() { return Some((0, 100 + k as i32)); } }
    let mut d = 1;
    while d <= max_depth {
        ts.lock_min = d.saturating_sub(2);
        let mut first: Vec<(i32, Tp)> = Vec::new();
        if t.w[atk] > 0 { first.extend(t.hits(1 - atk).into_iter().take(TKA).map(|x| (100 + x.1 as i32, x.2))); }
        first.extend(t.steps().into_iter().map(|x| (x.0 as i32, x.1)));
        for (m, ch) in first { if ts.win(&ch, atk, d - 1) { return Some((d, m)); } }
        if ts.nodes >= limit { return None; }
        d += 2;
    }
    None
}
static mut TRAP_INFO: (i32, i32) = (0, 0);   // (kind: 0 none, 1 attack, 2 defence; candidates rejected)
impl Eng {
    fn tp(&self) -> Tp {
        let (mut hw, mut vw) = (0u64, 0u64);
        for k in 0..64 { if self.h[k] != 0 { hw |= 1 << k; } if self.v[k] != 0 { vw |= 1 << k; } }
        Tp { hw, vw, p: [self.p[0] as u8, self.p[1] as u8], w: [self.w[0] as i8, self.w[1] as i8], turn: self.turn as u8 }
    }
}
/// After mcts_run (root position still set): the trap search's say on the move. Attack: a forced trap win for
/// the side to move is played. Defence: of the root's k most visited moves (best first), the first after which
/// the opponent has no forced trap win; best stays when all of them lose to one. trap_info() tells what happened.
#[no_mangle]
pub extern "C" fn trap_pick(best: i32, depth: i32, limit: i32, k: i32) -> i32 {
    let t = eng().tp(); let me = t.turn as usize; let (d, l) = (depth.clamp(1, 31) as u8, limit.max(1) as u64);
    unsafe { TRAP_DEADLINE = if TRAP_MS > 0.0 { now() + TRAP_MS } else { 0.0 }; }
    unsafe { TRAP_INFO = (0, 0); }
    if t.w[me] > 0 { if let Some((pl, m)) = trap_search(&t, d, l) { unsafe { TRAP_INFO = (if pl == 0 { 3 } else { 1 }, 0); } return m; } }
    if t.w[1 - me] <= 0 || best < 0 { return best; }
    let mut cand: Vec<(u32, i32)> = unsafe { MT.as_ref() }.map(|m| { let r = m.t[0]; (r.first as usize..(r.first + r.nc as u32) as usize).map(|i| (m.t[i].n, m.t[i].mv as i32)).collect() }).unwrap_or_default();
    cand.sort_by(|a, b| b.0.cmp(&a.0)); cand.truncate(k.max(1) as usize);
    let list: Vec<i32> = cand.iter().map(|c| c.1).collect();
    trap_defend(&t, best, &list, d, l)
}
/// trap_pick with the candidates given (most visited first), e.g. visits merged from several searches:
/// a forced trap win, else the first candidate the opponent has no forced trap against
pub fn trap_pick_list(best: i32, cand: &[i32], depth: i32, limit: i32) -> i32 {
    let t = eng().tp(); let me = t.turn as usize; let (d, l) = (depth.clamp(1, 31) as u8, limit.max(1) as u64);
    unsafe { TRAP_DEADLINE = if TRAP_MS > 0.0 { now() + TRAP_MS } else { 0.0 }; }
    unsafe { TRAP_INFO = (0, 0); }
    if t.w[me] > 0 { if let Some((pl, m)) = trap_search(&t, d, l) { unsafe { TRAP_INFO = (if pl == 0 { 3 } else { 1 }, 0); } return m; } }
    if t.w[1 - me] <= 0 || best < 0 { return best; }
    trap_defend(&t, best, cand, d, l)
}
fn trap_defend(t: &Tp, best: i32, list: &[i32], d: u8, l: u64) -> i32 {
    let me = t.turn as usize;
    let mut cand: Vec<(u32, i32)> = list.iter().map(|&m| (0, m)).collect();
    if cand.first().map(|c| c.1) != Some(best) { cand.insert(0, (0, best)); }
    for (j, &(_, mv)) in cand.iter().enumerate() {
        let t2 = if mv < 100 { t.step(mv as usize) } else { t.put((mv - 100) as usize) };
        if t2.at_goal(me) || trap_search(&t2, d, l).is_none() { if j > 0 { unsafe { TRAP_INFO = (2, j as i32); } } return mv; }
    }
    // every candidate lost: try the walls that spoil the opponent's winning lock walls (as if it moved now)
    if unsafe { LOCK_ON } && t.w[me] > 0 {
        let mut o = *t; o.turn = (1 - me) as u8; let mut extra: Vec<usize> = Vec::new();
        for k in o.win_locks().into_iter().take(4) { for j in spoilers(k) { if t.ok(j) && !extra.contains(&j) { extra.push(j); } } }
        for (_, k, _) in t.def_walls(me, 6) { if !extra.contains(&k) { extra.push(k); } }
        for k in extra.into_iter().take(12) {
            let t2 = t.put(k); if t2.rd(0) >= 99 || t2.rd(1) >= 99 { continue; }
            if trap_search(&t2, d, l).is_none() { unsafe { TRAP_INFO = (4, 0); } return 100 + k as i32; }
        }
    }
    best
}
/// a time budget (ms) for each trap_pick call, on top of its node limit (0: none)
#[no_mangle]
pub extern "C" fn trap_time_set(ms: f64) { unsafe { TRAP_MS = ms.max(0.0); } }
#[no_mangle]
pub extern "C" fn trap_info() -> i32 { unsafe { TRAP_INFO.0 * 100 + TRAP_INFO.1 } }
// ---- candidate features (offline experiment): row_extra ----
#[derive(Clone, Copy)]
struct Bd { hb: [bool; 81], vb: [bool; 81], hw: [bool; 64], vw: [bool; 64] }
const GOALS: [[usize; 9]; 2] = [[72, 73, 74, 75, 76, 77, 78, 79, 80], [0, 1, 2, 3, 4, 5, 6, 7, 8]];
impl Bd {
    fn ok(&self, k: usize) -> bool {
        let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let (hw, vw) = (&self.hw, &self.vw);
        if o == 0 { !(hw[r * 8 + c] || (c > 0 && hw[r * 8 + c - 1]) || (c < 7 && hw[r * 8 + c + 1]) || vw[r * 8 + c]) }
        else { !(vw[r * 8 + c] || (r > 0 && vw[(r - 1) * 8 + c]) || (r < 7 && vw[(r + 1) * 8 + c]) || hw[r * 8 + c]) }
    }
    fn put(&self, k: usize) -> Bd {
        let mut b = *self; let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let i = r * 9 + c;
        if o == 0 { b.hw[r * 8 + c] = true; b.hb[i] = true; b.hb[i + 1] = true; } else { b.vw[r * 8 + c] = true; b.vb[i] = true; b.vb[i + 9] = true; }
        b
    }
    fn d(&self, p: usize, s: usize) -> u8 { bfs81(&self.hb, &self.vb, &GOALS[p])[s] }
    // walls that block an edge of some shortest path of player p (from s); with the path data
    fn hits(&self, p: usize, s: usize) -> (Vec<usize>, [u8; 81], [u8; 81], u8) {
        let dg = bfs81(&self.hb, &self.vb, &GOALS[p]); let df = bfs81(&self.hb, &self.vb, &[s]); let dd = dg[s];
        let tight = |a: usize, b: usize| df[a] as u16 + 1 + dg[b] as u16 == dd as u16 || df[b] as u16 + 1 + dg[a] as u16 == dd as u16;
        let mut v = Vec::new();
        if dd < 99 { for k in 0..128 {
            let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); let i = r * 9 + c;
            let hit = if o == 0 { tight(i, i + 9) || tight(i + 1, i + 10) } else { tight(i, i + 1) || tight(i + 9, i + 10) };
            if hit && self.ok(k) { v.push(k); }
        } }
        (v, df, dg, dd)
    }
}
/// candidate feature planes of a 135-byte row (mover's frame), 14 x 81 i8 (value x 8 = the plane value x 8):
/// A combo traps (two walls in a row, legal for both and nobody cut off): 0/1 best gain against the opponent
///   of a pair containing that H/V wall slot, 2/3 against me, 4/5 the best pair gain against opponent / me (whole board)
/// B path shape: 6/7 me: cell on a shortest path (8), 8 / (number of such cells at that distance); 8/9 same for the opponent
/// C wall race: 10/11 best single-wall gain against opponent / me (whole board), 12 distance gap (opponent - me),
///   13 the gap after each side spends its best single wall (if it has walls)
/// D deep traps: 14 against the opponent with up to min(my walls, 4) walls, 15 against me with up to
///   min(opponent's walls, 4): beam search (3 boards a level) over walls on the current shortest paths
pub const EXTRA_PLANES: usize = 16;
pub fn row_extra(f: &[i8], bc_only: bool) -> Vec<i8> {
    let mut b = Bd { hb: [false; 81], vb: [false; 81], hw: [false; 64], vw: [false; 64] };
    for k in 0..64 {
        let (r, c) = (k / 8, k % 8);
        if f[7 + k] != 0 { b.hw[k] = true; b.hb[r * 9 + c] = true; b.hb[r * 9 + c + 1] = true; }
        if f[71 + k] != 0 { b.vw[k] = true; b.vb[r * 9 + c] = true; b.vb[(r + 1) * 9 + c] = true; }
    }
    let src = [f[1] as u8 as usize, f[2] as u8 as usize];   // [me, opponent]
    let mut out = vec![0i8; EXTRA_PLANES * 81];
    let g = wall_gains(&b.hb, &b.vb, &b.hw, &b.vw, src[0], src[1]);
    let bc = bc_planes(&b.hb, &b.vb, &g, src[0], src[1], f[3] > 0, f[4] > 0);
    if bc_only { out[6 * 81..14 * 81].copy_from_slice(&bc); return out; }
    let set = |out: &mut Vec<i8>, pl: usize, i: usize, v: i32| out[pl * 81 + i] = v.clamp(-127, 127) as i8;
    let alive = |bd: &Bd| bd.d(0, src[0]) < 99 && bd.d(1, src[1]) < 99;
    let mut best1 = [0i32; 2]; let mut best2 = [0i32; 2]; let d0 = [b.d(0, src[0]) as i32, b.d(1, src[1]) as i32];
    for p in 0..2 {
        // planes of the walls against player p: p = 1 (opponent) -> 0/1, p = 0 (me) -> 2/3
        let base = if p == 1 { 0 } else { 2 };
        let mut slot = [0i32; 128];
        let (c1, df, dg, dd) = b.hits(p, src[p]);
        for &w1 in &c1 {
            let b1 = b.put(w1); if !alive(&b1) { continue; }
            let g1 = b1.d(p, src[p]) as i32 - d0[p];
            best1[p] = best1[p].max(g1); slot[w1] = slot[w1].max(g1); best2[p] = best2[p].max(g1);
            let (c2, _, _, _) = b1.hits(p, src[p]);
            for &w2 in &c2 {
                let b2 = b1.put(w2); if !alive(&b2) { continue; }
                let g = b2.d(p, src[p]) as i32 - d0[p];
                slot[w1] = slot[w1].max(g); slot[w2] = slot[w2].max(g); best2[p] = best2[p].max(g);
            }
        }
        for k in 0..128 { let (o, r, c) = (k / 64, (k % 64) / 8, k % 8); set(&mut out, base + o, r * 9 + c, slot[k].min(16) * 8 / 8); }
        // B: shortest-path cells and the width of each distance level
        let pb = if p == 0 { 6 } else { 8 };
        if dd < 99 {
            let mut width = [0i32; 99];
            for i in 0..81 { if df[i] as u16 + dg[i] as u16 == dd as u16 { width[df[i] as usize] += 1; } }
            for i in 0..81 { if df[i] as u16 + dg[i] as u16 == dd as u16 { set(&mut out, pb, i, 8); set(&mut out, pb + 1, i, 8 / width[df[i] as usize].max(1)); } }
        }
    }
    let fill = |out: &mut Vec<i8>, pl: usize, v: i32| for i in 0..81 { out[pl * 81 + i] = v.clamp(-127, 127) as i8; };
    fill(&mut out, 4, best2[1].min(16)); fill(&mut out, 5, best2[0].min(16));
    fill(&mut out, 10, best1[1].min(16)); fill(&mut out, 11, best1[0].min(16));
    fill(&mut out, 12, (d0[1] - d0[0]).clamp(-16, 16));
    let (wm, wo) = (f[3] > 0, f[4] > 0);
    fill(&mut out, 13, ((d0[1] + if wm { best1[1] } else { 0 }) - (d0[0] + if wo { best1[0] } else { 0 })).clamp(-16, 16));
    for (p, pl, k) in [(1usize, 14usize, f[3].clamp(0, 4) as usize), (0, 15, f[4].clamp(0, 4) as usize)] {
        // never below the exact one- and two-wall results (the beam can miss a quiet set-up wall)
        let mut beam = vec![b]; let mut best = if k >= 2 { best2[p] } else if k == 1 { best1[p] } else { 0 };
        for _ in 0..k {
            let mut nx: Vec<(i32, Bd)> = Vec::new();
            for bd in &beam {
                for &w in &bd.hits(p, src[p]).0 {
                    let b2 = bd.put(w); if !alive(&b2) { continue; }
                    nx.push((b2.d(p, src[p]) as i32 - d0[p], b2));
                }
            }
            if nx.is_empty() { break; }
            nx.sort_by(|x, y| y.0.cmp(&x.0)); best = best.max(nx[0].0);
            beam = nx.into_iter().take(3).map(|x| x.1).collect();
        }
        fill(&mut out, pl, best.min(32));
    }
    debug_assert!(out[6 * 81..14 * 81] == bc[..]);
    out[6 * 81..14 * 81].copy_from_slice(&bc);
    out
}
/// the wall-effect planes of a 135-byte feature row (mover's frame, see selfplay.rs): 256 values,
/// [opponent H, opponent V, mine H, mine V] x 64, as in planes 10..13 (x 8)
pub fn row_wall_gains(f: &[i8]) -> [u8; 256] {
    let (mut hb, mut vb, mut hw, mut vw) = ([false; 81], [false; 81], [false; 64], [false; 64]);
    for k in 0..64 {
        let (r, c) = (k / 8, k % 8);
        if f[7 + k] != 0 { hw[k] = true; hb[r * 9 + c] = true; hb[r * 9 + c + 1] = true; }
        if f[71 + k] != 0 { vw[k] = true; vb[r * 9 + c] = true; vb[(r + 1) * 9 + c] = true; }
    }
    let g = wall_gains(&hb, &vb, &hw, &vw, f[1] as u8 as usize, f[2] as u8 as usize);
    let mut o = [0u8; 256];
    for k in 0..128 { o[k] = g[1][k]; o[128 + k] = g[0][k]; }
    o
}
// exact pawn race (no walls in hand on either side): does the side to move win? depth = plies to look at
static mut RACE_MEMO: Option<HashMap<(i32, i32, usize, i32, u64), bool>> = None;
impl Eng {
    fn race_win(&mut self, depth: i32) -> bool {
        let pl = self.turn;
        if depth <= 0 { return self.dist_to(pl) <= self.dist_to(1 - pl); }
        let key = (self.p[0], self.p[1], pl, depth, self.k1 as u32 as u64 ^ ((self.k2 as u32 as u64) << 32));
        let memo = unsafe { (*core::ptr::addr_of_mut!(RACE_MEMO)).get_or_insert_with(HashMap::new) };
        if let Some(&r) = memo.get(&key) { return r; }
        if memo.len() > 400_000 { memo.clear(); }
        let goal = if pl == 0 { 8 } else { 0 };
        let mv = self.pawn_moves(pl);
        let mut win = mv.s().iter().any(|&c| c / 9 == goal);
        if !win {
            for &c in mv.s() {
                let from = self.do_move(c);
                let r = !self.race_win(depth - 1);
                self.undo_move(c, from);
                if r { win = true; break; }
            }
        }
        unsafe { (*core::ptr::addr_of_mut!(RACE_MEMO)).as_mut().unwrap().insert(key, win); }
        win
    }
}
/// debug: race_win on the set_state position (walls in hand ignored), looking depth plies ahead
#[no_mangle]
pub extern "C" fn race_debug(depth: i32) -> i32 { let e = eng(); e.race_win(depth) as i32 }
/// room for a convolutional net's weights (c channels, b residual blocks, vh value units); JS fills it, then cnn_use(1)
#[no_mangle]
pub extern "C" fn cnn_alloc(c: i32, b: i32, vh: i32, cin: i32) -> *mut f32 {
    let (c, b, vh) = ((c as usize).clamp(1, 128), b.max(0) as usize, (vh as usize).clamp(1, 256));
    let cin = if cin as usize == CIN_MAX || cin as usize == CIN_WG { cin as usize } else { CIN };   // 0 (an older caller) = 10
    unsafe { if let Some(m) = (*core::ptr::addr_of_mut!(MT)).as_mut() { m.t.clear(); m.kids.clear(); } if let Some(c) = (*core::ptr::addr_of_mut!(EVC)).as_mut() { c.clear(); } }   // a new net: a kept tree and cached evaluations are stale
    *cnn() = Some(Cnn { cin, c, b, vh, w: vec![0.0; cnn_len(cin, c, b, vh)], on: false, x: vec![0.0; 121 * cin], a: vec![0.0; 121 * c], t: vec![0.0; 121 * c], u: vec![0.0; 121 * c], lg: [0.0; 243], att: 0, ah: 1, aw: Vec::new(), sa: Vec::new() });
    cnn().as_mut().unwrap().w.as_mut_ptr()
}
/// after cnn_alloc: self-attention after the residual blocks in mask (bit k-1 = after block k) with heads heads;
/// returns where its weights go (per layer, in block order: att_len floats, train-col.py's get_weights order)
#[no_mangle]
pub extern "C" fn cnn_att(mask: i32, heads: i32) -> *mut f32 {
    let n = cnn().as_mut().unwrap(); let c = n.c; let mask = (mask as u32) & ((1u32 << n.b.min(31)) - 1);
    n.att = mask; n.ah = (heads.max(1) as usize).min(c); n.aw = vec![0.0; (mask.count_ones() as usize * att_len(c)).max(1)];
    n.sa = vec![0.0; 4 * 81 * c + c + 81];
    n.aw.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn cnn_use(on: i32) { if let Some(n) = cnn().as_mut() { n.on = on != 0; } }
/// debug: the convolutional net on the set_state position: its value; io[0..243] = logits x 1000
#[no_mangle]
pub extern "C" fn cnn_debug() -> f64 {
    if cnn().is_none() { return -9.0; }
    let e = eng(); let v = e.cnn_eval();
    let lg = cnn().as_ref().unwrap().lg;
    for i in 0..243 { e.io[i] = (lg[i] * 1000.0) as i32; }
    v as f64
}
/// PUCT search from the set_state position on the loaded net (needs its
/// policy head). Stops at max_nodes playouts or the begin() deadline.
/// Returns the most visited move; io gets [n, (move, visits) x n].
#[no_mangle]
pub extern "C" fn mcts_run(max_nodes: i32, cpuct: f64, kwalls: i32, fpu: f64) -> i32 {
    let e = eng();
    if !cnn_on() && e.nn_w.len() <= e.pol_off() { return -2; }
    let m = unsafe { if MT.is_none() { MT = Some(Mcts::new()); } MT.as_mut().unwrap() };
    // a kept tree was built with these settings: other ones start over
    let kw = kwalls.max(1) as usize;
    if m.kw != kw || m.cpuct != cpuct as f32 || m.fpu != fpu as f32 { m.t.clear(); }
    m.cpuct = cpuct as f32; m.kw = kw; m.fpu = fpu as f32;
    e.mcts(m, if max_nodes > 0 { max_nodes as u32 } else { u32::MAX })
}

/// the set_state position's key, as begin() reads history keys (hi 21 bits << 32 | lo 32 bits)
pub fn state_key() -> u64 { eng().tt_key() }
/// the root's candidate moves after the last mcts_run with the net's priors: io = [n, (move, prior x 1e6) x n];
/// walls outside the kwalls best by the policy are not candidates (the search can never play them)
#[no_mangle]
pub extern "C" fn mcts_priors() -> i32 {
    let e = eng(); let m = unsafe { match (*core::ptr::addr_of!(MT)).as_ref() { Some(m) => m, None => return 0 } };
    if m.t.is_empty() { return 0; }
    let (f, n) = (m.t[0].first as usize, m.t[0].nc as usize);
    e.io[0] = n as i32;
    for j in 0..n { e.io[1 + 2 * j] = m.t[f + j].mv as i32; e.io[2 + 2 * j] = (m.t[f + j].prior * 1e6) as i32; }
    n as i32
}
/// self-play root noise for the next mcts_run calls: Dirichlet(alpha), weight eps (0 = off)
#[no_mangle]
pub extern "C" fn mcts_noise(alpha: f64, eps: f64, seed: f64) {
    let m = unsafe { if MT.is_none() { MT = Some(Mcts::new()); } MT.as_mut().unwrap() };
    m.alpha = alpha as f32; m.eps = eps as f32; if seed != 0.0 { m.rng = (seed as u64) | 1; }
}
/// the root's value for the side to move after the last mcts_run
/// keep the tree between mcts_run calls (1) or start each one fresh (0, the default; also drops a kept tree)
#[no_mangle]
pub extern "C" fn mcts_reuse_set(on: i32) {
    let m = unsafe { if MT.is_none() { MT = Some(Mcts::new()); } MT.as_mut().unwrap() };
    m.reuse = on != 0; if !m.reuse { m.t.clear(); m.kids.clear(); }
}
#[no_mangle]
pub extern "C" fn mcts_min_set(n: i32) { unsafe { MCTS_MIN = n.max(0) as u32; } }
/// early stop for move searches (not pondering, not self-play): see mcts()
#[no_mangle]
pub extern "C" fn early_stop_set(on: i32) { unsafe { EARLY_STOP = on != 0; } }
static mut EARLY_STOP: bool = false;
// playouts mcts_run does before it heeds the deadline (a slow device thinks longer instead of playing weaker)
static mut MCTS_MIN: u32 = 0;
#[no_mangle]
pub extern "C" fn mcts_rootq() -> f64 { unsafe { MT.as_ref().map(|m| m.rootq as f64).unwrap_or(0.0) } }
#[no_mangle]
pub extern "C" fn shield_set(k: i32) { eng().shield_k = k.clamp(0, 4); }
#[no_mangle]
pub extern "C" fn pairs_set(on: i32) { let e = eng(); e.pairs = on != 0; e.opp_setups.clear(); }
#[no_mangle]
pub extern "C" fn full_set(n: i32) { eng().full_at = n.max(0); }
#[no_mangle]
pub extern "C" fn cand_set(frag: i32, mix: i32, prune: i32, root_all: i32) { let e = eng(); e.frag_on = frag != 0; e.root_mix = mix != 0; e.prune = prune; e.root_all = root_all; }
#[no_mangle]
pub extern "C" fn jail_set(k: i32, w: i32) { let e = eng(); e.jail_k = k.clamp(0, 4); e.jail_w = w; }
/// debug: locks of the set_state position: bit 0 player 0 locked, bit 1 player 1 locked, bits 2.. distance of
/// player 0, bits 9.. distance of player 1
#[no_mangle]
pub extern "C" fn lock_info() -> i32 {
    let e = eng(); let t = e.tp(); let (d0, d1) = (e.dist_to(0), e.dist_to(1));
    t.locked_k(0, true) as i32 | (t.locked_k(1, true) as i32) << 1 | d0.min(127) << 2 | d1.min(127) << 9
}
/// debug / benchmark: build the net's input planes once for the set_state position (no conv)
#[no_mangle]
pub extern "C" fn cnn_planes_once() {
    let e = eng(); let n = cnn().as_mut().unwrap(); let mut x = std::mem::take(&mut n.x); let cin = n.cin;
    e.cnn_planes(&mut x, cin); n.x = x;
}

// net evaluation cache for MCTS (see m_expand): position key -> (value, policy logits). Cleared when full and when a
// new net is loaded (cnn_alloc); EVC_MAX 0 = off
static mut EVC: Option<HashMap<u64, (f32, Box<[f32; 243]>)>> = None;
// the web runs several search workers, each with its own memory: a smaller cache there (~4 MB a worker)
#[cfg(target_arch = "wasm32")] static mut EVC_MAX: usize = 4096;
#[cfg(not(target_arch = "wasm32"))] static mut EVC_MAX: usize = 16384;
static mut EVC_HITS: u64 = 0; static mut EVC_MISS: u64 = 0;
#[no_mangle]
pub extern "C" fn evc_set(n: i32) { unsafe { EVC_MAX = n.max(0) as usize; if let Some(c) = (*core::ptr::addr_of_mut!(EVC)).as_mut() { c.clear(); } } }
/// hits and misses since the last call (hits * 1e9 + misses... as two calls would race nothing here: one value)
#[no_mangle]
pub extern "C" fn evc_stats() -> f64 { unsafe { let r = EVC_HITS as f64 * 1e9 + EVC_MISS as f64; EVC_HITS = 0; EVC_MISS = 0; r } }
