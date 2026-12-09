// Pattern evaluation (the Logistello / Edax / Egaroucid family): the position is described by a set of
// board-line patterns (edges, rows, diagonals, corner blocks); each pattern instance's base-3 state indexes a
// weight table per game stage, and the sum of the weights is the value. Weights are learned by regression
// on self-play results (src/bin/train.rs). Symmetric patterns share weights: positions that are the same
// under a board symmetry and positions with colours swapped (value negated) map to one parameter.
use crate::board::*;

pub const NSTAGE: usize = 12;
pub const SCALE: i32 = 64;          // evaluation units per disc
pub const MOBN: usize = 33;         // mobility table length (0..=32 moves)

fn tf(k: usize, r: i32, c: i32) -> (i32, i32) {
    match k {
        0 => (r, c), 1 => (r, 7 - c), 2 => (7 - r, c), 3 => (7 - r, 7 - c),
        4 => (c, r), 5 => (c, 7 - r), 6 => (7 - c, r), _ => (7 - c, 7 - r),
    }
}

pub struct Kind {
    pub name: &'static str,
    pub n: usize,                 // squares in the pattern
    pub size: usize,              // 3^n
    pub inst: Vec<Vec<usize>>,    // instances: square lists (index digit i = state of squares[i])
    pub canon: Vec<u32>,          // full index -> parameter index (u32::MAX when forced to zero)
    pub sign: Vec<i8>,            // +1 / -1 / 0
    pub nparam: usize,
}

pub struct Layout {
    pub kinds: Vec<Kind>,
    pub ni: usize,                       // total instances
    pub inst_kind: Vec<u8>,
    pub inst_off: Vec<u32>,              // offset of the instance's kind in a stage table
    pub total: usize,                    // entries per stage in the expanded table
    pub poff: Vec<usize>,                // parameter offset of each kind inside a stage's parameter block
    pub nparam: usize,                   // parameters per stage (patterns only)
    pub cover_start: Vec<u32>,           // 65 entries
    pub cover_inst: Vec<u16>,
    pub cover_pow: Vec<u16>,
}

fn base_patterns() -> Vec<(&'static str, Vec<(i32, i32)>)> {
    let row = |r: i32| (0..8).map(|c| (r, c)).collect::<Vec<_>>();
    let diag = |off: i32| (0..(8 - off)).map(|i| (i, i + off)).collect::<Vec<_>>();
    let mut edge2x = row(0); edge2x.push((1, 1)); edge2x.push((1, 6));
    let mut corner = vec![]; for r in 0..3 { for c in 0..3 { corner.push((r, c)); } }
    let mut c25 = vec![]; for r in 0..2 { for c in 0..5 { c25.push((r, c)); } }
    vec![
        ("edge8", row(0)), ("row2", row(1)), ("row3", row(2)), ("row4", row(3)),
        ("diag8", diag(0)), ("diag7", diag(1)), ("diag6", diag(2)), ("diag5", diag(3)), ("diag4", diag(4)),
        ("corner3x3", corner), ("edge2x", edge2x), ("corner2x5", c25),
    ]
}

pub fn pow3(n: usize) -> usize { 3usize.pow(n as u32) }

impl Layout {
    pub fn new() -> Layout {
        let mut kinds = vec![];
        for (name, base) in base_patterns() {
            let n = base.len();
            let size = pow3(n);
            // instances: distinct square sets among the 8 images of the base pattern
            let mut inst: Vec<Vec<usize>> = vec![];
            let mut sets: Vec<u64> = vec![];
            for k in 0..8 {
                let seq: Vec<usize> = base.iter().map(|&(r, c)| { let (a, b) = tf(k, r, c); (a * 8 + b) as usize }).collect();
                let set = seq.iter().fold(0u64, |m, &s| m | (1u64 << s));
                if !sets.contains(&set) { sets.push(set); inst.push(seq); }
            }
            // the symmetries that map the base pattern onto itself, as permutations of its squares
            let bseq: Vec<usize> = base.iter().map(|&(r, c)| (r * 8 + c) as usize).collect();
            let bset = bseq.iter().fold(0u64, |m, &s| m | (1u64 << s));
            let mut perms: Vec<Vec<usize>> = vec![];
            for k in 0..8 {
                let img: Vec<usize> = base.iter().map(|&(r, c)| { let (a, b) = tf(k, r, c); (a * 8 + b) as usize }).collect();
                let iset = img.iter().fold(0u64, |m, &s| m | (1u64 << s));
                if iset == bset {
                    let p: Vec<usize> = img.iter().map(|s| bseq.iter().position(|x| x == s).unwrap()).collect();
                    if !perms.contains(&p) { perms.push(p); }
                }
            }
            let p3: Vec<usize> = (0..n).map(pow3).collect();
            let mut canon = vec![u32::MAX; size];
            let mut sign = vec![0i8; size];
            let mut rep_of: Vec<usize> = vec![usize::MAX; size];
            let mut digits = vec![0usize; n];
            for idx in 0..size {
                let mut x = idx; for i in 0..n { digits[i] = x % 3; x /= 3; }
                let mut best = usize::MAX; let mut best_swapped = false; let mut tie = false;
                for p in &perms {
                    for swapped in [false, true] {
                        let mut v = 0usize;
                        for i in 0..n {
                            let d = digits[i]; let d = if swapped { match d { 1 => 2, 2 => 1, z => z } } else { d };
                            v += d * p3[p[i]];
                        }
                        if v < best { best = v; best_swapped = swapped; tie = false; }
                        else if v == best && swapped != best_swapped { tie = true; }
                    }
                }
                rep_of[idx] = best;
                sign[idx] = if tie { 0 } else if best_swapped { -1 } else { 1 };
            }
            // parameter ids: the representatives that are not forced to zero
            let mut pid = vec![u32::MAX; size];
            let mut np = 0u32;
            for idx in 0..size {
                if rep_of[idx] == idx && sign[idx] != 0 { pid[idx] = np; np += 1; }
            }
            for idx in 0..size {
                if sign[idx] != 0 { canon[idx] = pid[rep_of[idx]]; }
            }
            kinds.push(Kind { name, n, size, inst, canon, sign, nparam: np as usize });
        }
        let mut ni = 0; let mut inst_kind = vec![]; let mut inst_off = vec![]; let mut total = 0; let mut poff = vec![]; let mut nparam = 0;
        for (ki, k) in kinds.iter().enumerate() {
            poff.push(nparam); nparam += k.nparam;
            for _ in &k.inst { inst_kind.push(ki as u8); inst_off.push(total as u32); ni += 1; }
            total += k.size;
        }
        // which instances cover each square, and the 3^position weight of the square inside it
        let mut lists: Vec<Vec<(u16, u16)>> = vec![vec![]; 64];
        let mut ii = 0;
        for k in &kinds {
            for seq in &k.inst {
                for (pos, &sq) in seq.iter().enumerate() { lists[sq].push((ii as u16, pow3(pos) as u16)); }
                ii += 1;
            }
        }
        let mut cover_start = vec![0u32]; let mut cover_inst = vec![]; let mut cover_pow = vec![];
        for sq in 0..64 { for &(i, p) in &lists[sq] { cover_inst.push(i); cover_pow.push(p); } cover_start.push(cover_inst.len() as u32); }
        Layout { kinds, ni, inst_kind, inst_off, total, poff, nparam, cover_start, cover_inst, cover_pow }
    }

    /// Instance indexes of a position (black = digit 1, white = digit 2), computed from scratch.
    pub fn indexes(&self, black: u64, white: u64) -> Vec<u16> {
        let mut out = Vec::with_capacity(self.ni);
        for k in &self.kinds {
            for seq in &k.inst {
                let mut v = 0usize; let mut p = 1usize;
                for &sq in seq {
                    let d = if (black >> sq) & 1 != 0 { 1 } else if (white >> sq) & 1 != 0 { 2 } else { 0 };
                    v += d * p; p *= 3;
                }
                out.push(v as u16);
            }
        }
        out
    }
}

pub fn stage_of(discs: u32) -> usize { (((discs.max(4) - 4) / 5) as usize).min(NSTAGE - 1) }

/// Expanded, ready-to-evaluate weights.
pub struct Weights {
    pub full: Vec<i16>,   // [stage][total]  black-perspective pattern values, in SCALE units
    pub mob: Vec<i16>,    // [stage][2][MOBN]  side-relative mobility terms (mine, theirs)
    pub bias: Vec<i16>,   // [stage][2] by parity of empties (side to move)
}

pub const MAGIC: u32 = 0x5245_5631;   // "REV1"

impl Weights {
    pub fn blank(l: &Layout) -> Weights {
        Weights { full: vec![0; NSTAGE * l.total], mob: vec![0; NSTAGE * 2 * MOBN], bias: vec![0; NSTAGE * 2] }
    }
    /// Parameter file: magic, nstage, nparam as u32 LE, then per stage: nparam + 2 * MOBN + 2 values as i16 LE.
    pub fn from_params(l: &Layout, bytes: &[u8]) -> Option<Weights> {
        if bytes.len() < 12 { return None; }
        let rd32 = |o: usize| u32::from_le_bytes([bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]]);
        if rd32(0) != MAGIC || rd32(4) as usize != NSTAGE || rd32(8) as usize != l.nparam { return None; }
        let per = l.nparam + 2 * MOBN + 2;
        if bytes.len() < 12 + NSTAGE * per * 2 { return None; }
        let q = |s: usize, i: usize| -> i16 { let o = 12 + (s * per + i) * 2; i16::from_le_bytes([bytes[o], bytes[o + 1]]) };
        let mut w = Weights::blank(l);
        for s in 0..NSTAGE {
            for (ki, k) in l.kinds.iter().enumerate() {
                let base = s * l.total + l.inst_off_of_kind(ki);
                for idx in 0..k.size {
                    let sg = k.sign[idx];
                    if sg != 0 { w.full[base + idx] = q(s, l.poff[ki] + k.canon[idx] as usize) * sg as i16; }
                }
            }
            for i in 0..2 * MOBN { w.mob[s * 2 * MOBN + i] = q(s, l.nparam + i); }
            for i in 0..2 { w.bias[s * 2 + i] = q(s, l.nparam + 2 * MOBN + i); }
        }
        Some(w)
    }
}

impl Layout {
    pub fn inst_off_of_kind(&self, ki: usize) -> usize {
        let mut o = 0; for k in &self.kinds[..ki] { o += k.size; } o
    }
}

/// Incremental pattern state (instance indexes, black = 1, white = 2).
#[derive(Clone, Copy)]
pub struct Feat { pub idx: [u16; 64] }   // NI is at most 64; extra slots are unused

pub const MAX_NI: usize = 64;

impl Layout {
    pub fn feat(&self, black: u64, white: u64) -> Feat {
        let v = self.indexes(black, white);
        let mut f = Feat { idx: [0; MAX_NI] };
        for (i, x) in v.iter().enumerate() { f.idx[i] = *x; }
        f
    }
    /// A disc of colour `c` (1 black, 2 white) is placed at `sq` and flips `flips` (discs of the other colour).
    #[inline(always)]
    pub fn apply(&self, f: &mut Feat, c: u8, sq: usize, mut flips: u64) {
        let (a, b) = (self.cover_start[sq] as usize, self.cover_start[sq + 1] as usize);
        for j in a..b { f.idx[self.cover_inst[j] as usize] += self.cover_pow[j] * c as u16; }
        while flips != 0 {
            let s = flips.trailing_zeros() as usize; flips &= flips - 1;
            let (a, b) = (self.cover_start[s] as usize, self.cover_start[s + 1] as usize);
            if c == 1 { for j in a..b { f.idx[self.cover_inst[j] as usize] -= self.cover_pow[j]; } }
            else { for j in a..b { f.idx[self.cover_inst[j] as usize] += self.cover_pow[j]; } }
        }
    }
}

pub struct Eval { pub l: Layout, pub w: Weights, pub ready: bool }

impl Eval {
    pub fn new() -> Eval { let l = Layout::new(); let w = Weights::blank(&l); Eval { l, w, ready: false } }
    pub fn load(&mut self, bytes: &[u8]) -> bool {
        match Weights::from_params(&self.l, bytes) { Some(w) => { self.w = w; self.ready = true; true } None => false }
    }

    /// Value for the side to move, in SCALE units per disc. `black_to_move` says which colour `b.p` is.
    #[inline(always)]
    pub fn value(&self, f: &Feat, b: &Board, black_to_move: bool) -> i32 {
        let discs = (b.p | b.o).count_ones();
        let st = stage_of(discs);
        let tab = &self.w.full[st * self.l.total..(st + 1) * self.l.total];
        let mut s = 0i32;
        for i in 0..self.l.ni { s += tab[self.l.inst_off[i] as usize + f.idx[i] as usize] as i32; }
        if !black_to_move { s = -s; }
        let mp = b.moves().count_ones() as usize; let mo = moves_of(b.o, b.p).count_ones() as usize;
        let mb = (st * 2) * MOBN;
        s += self.w.mob[mb + mp.min(MOBN - 1)] as i32 + self.w.mob[mb + MOBN + mo.min(MOBN - 1)] as i32;
        s += self.w.bias[st * 2 + ((64 - discs) & 1) as usize] as i32;
        s
    }
}
