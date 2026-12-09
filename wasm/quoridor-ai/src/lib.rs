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

#[link(wasm_import_module = "env")]
extern "C" {
    fn now() -> f64;
}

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
    lmr: bool,
    trail: List<3>,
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
            defend: true, traps: false, lmr: false, trail: List::new(),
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
    fn evaluate(&self, pl: usize, d0: i32, d1: i32) -> i32 {
        let op = 1 - pl;
        let (d_me, d_op) = if pl == 0 { (d0, d1) } else { (d1, d0) };
        if self.w[op] == 0 && d_me <= d_op { return WIN / 2 - d_me; }
        if self.w[pl] == 0 && d_op < d_me { return -WIN / 2 + 3 * d_op - 2 * d_me - 4 * self.w[op]; }
        10 * (d_op - d_me) + self.wall_value[self.w[pl] as usize] - self.wall_value[self.w[op] as usize] + 5
    }
    fn evaluate_f(&self, fi: usize, pl: usize) -> i32 {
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
    fn wall_candidates(&mut self, fi: usize, pl: usize, limit: usize, root: bool) -> Vec<i32> {
        self.wall_tag += 1;
        if self.w[pl] <= 0 { return Vec::new(); }
        let op = 1 - pl;
        let fo = fp(fi * 2 + op);
        let fme = fp(fi * 2 + pl);
        let cand = self.blocking_walls(fo, op, 99);
        let d_op0 = rd(fo, self.p[op] as usize);
        let d_me0 = rd(fme, self.p[pl] as usize);
        let mut scored: Vec<(i32, i32)> = Vec::new();
        for &key in cand.s() {
            let (o, idx) = (key >> 6, key & 63);
            if !self.wall_free(idx >> 3, idx & 7, o) { continue; }
            self.set_wall(key, 1);
            if self.keeps_length(fo, op) { self.set_wall(key, 0); continue; }
            let n_op = self.dist_to(op);
            let n_me = if n_op >= INF { INF } else if self.keeps_length(fme, pl) { d_me0 } else { self.dist_to(pl) };
            self.set_wall(key, 0);
            if n_op >= INF || n_me >= INF { continue; }
            let gain = n_op - d_op0;
            if gain < 1 { continue; }
            scored.push((10 * (gain - (n_me - d_me0)) + gain, key));
            self.wall_dist[key as usize] = n_op as i16; self.wall_dist[128 + key as usize] = n_me as i16; self.wall_dist_tag[key as usize] = self.wall_tag;
        }
        scored.sort_by(|a, b| b.0.cmp(&a.0));
        let mut out: Vec<i32> = scored.iter().take(limit).map(|x| x.1).collect();
        if self.defend {
            for (gain, tk) in self.threats(fi, pl, 4, 3) {
                if gain < 2 { break; }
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
                    if hit >= hit_now + 2 && hit >= 3 { traps.push((hit, key)); }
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
        for &(_, k) in traps.iter().take(4) { out.push(k); }
        for &(_, k) in shields.iter().take(4) { if !out.contains(&k) { out.push(k); } }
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
        let walls: Vec<i32> = self.wall_candidates(fi, pl, wall_limit, ply == 0).iter().map(|k| 100 + k).collect();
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
            self.k1 ^= self.zt[0] as i32; self.k2 ^= self.zt[1] as i32;
            return from as i32;
        }
        let key = (m - 100) as usize;
        self.set_wall(key as i32, 1); self.wh ^= self.zw[0][key];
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
        } else {
            let key = (m - 100) as usize;
            self.set_wall(key as i32, 0); self.wh ^= self.zw[0][key];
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
    e.defend = e.io[13] != 0; e.traps = e.io[14] != 0; e.lmr = e.io[15] != 0;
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
