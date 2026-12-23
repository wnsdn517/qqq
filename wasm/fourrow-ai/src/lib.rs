// Exact Connect 4 for web/fourrow.html, compiled to WebAssembly (web/fourrow-ai.wasm.js).
// book.bin (solved once on a GPU, gpu/c4solve.cu) has every position with up to 10 stones and, further on, only the
// slow ones: those the GPU could not finish within its limit and had to split up. The rest is solved here by the same null-window alpha-beta.
// book.bin holds only scores, marks for the slow positions and a best move for each of those: both sides list the positions in the same order.
//
// Score, for the side to move: 0 draw, +n win, -n loss; n = 1 when the winner's last stone is their 21st, 2 their 20th ...
// Board from the page: cells[column * 6 + row from the bottom] = 1, -1 or 0.

pub const PLIES: usize = 10;
const BOTTOM: u64 = 0x40810204081; // 7 bits per column, bit 6 stays empty
const BOARD: u64 = BOTTOM * 63;
const ORDER: [usize; 7] = [3, 2, 4, 1, 5, 0, 6];
const fn column(c: usize) -> u64 { 63 << (c * 7) }
const KEY: u64 = (1 << 49) - 1;
const TT_BITS: u32 = 22;

// empty cells that would give p four in a row
#[inline(always)]
pub fn win_cells(p: u64, mask: u64) -> u64 {
    let mut r = (p << 1) & (p << 2) & (p << 3);
    for d in [6, 7, 8] {
        let a = (p << d) & (p << (2 * d));
        let b = (p >> d) & (p >> (2 * d));
        r |= a & (p << (3 * d)) | a & (p >> d) | b & (p << d) | b & (p >> (3 * d));
    }
    r & (BOARD ^ mask)
}
#[inline(always)]
pub fn playable(mask: u64) -> u64 { (mask + BOTTOM) & BOARD }
// in each column a marker above the top stone, below it the stones of the side to move; the smaller of a position and its mirror
#[inline(always)]
pub fn key_of(cur: u64, mask: u64) -> u64 {
    let k = cur | (mask + BOTTOM);
    let c = 0x7Fu64;
    let m = (k & c) << 42 | (k & c << 7) << 28 | (k & c << 14) << 14 | k & c << 21 | (k >> 14) & c << 14 | (k >> 28) & c << 7 | (k >> 42) & c;
    k.min(m)
}
pub fn decode(k: u64) -> (u64, u64) {
    let mut s = k;
    s |= (s >> 1) & (BOTTOM * 63);
    s |= (s >> 2) & (BOTTOM * 31);
    s |= (s >> 4) & (BOTTOM * 7);
    let mask = (s >> 1) & BOARD;
    (k & mask, mask)
}
fn wins_now(cur: u64, mask: u64) -> bool { win_cells(cur, mask) & playable(mask) != 0 }

// ---------- book.bin: an adaptive range coder, each score guessed from the one before it ----------
const SYMS: usize = 40;
struct Model { f: [u16; SYMS], total: u32 }
impl Model {
    fn new() -> Self { Model { f: [1; SYMS], total: SYMS as u32 } }
    fn seen(&mut self, s: usize) {
        self.f[s] += 24;
        self.total += 24;
        if self.total > 1 << 15 { self.total = 0; for x in &mut self.f { *x = *x / 2 + 1; self.total += *x as u32; } }
    }
}
const TOP: u32 = 1 << 24;
const BOT: u32 = 1 << 16;
fn models() -> Vec<Model> { (0..SYMS).map(|_| Model::new()).collect() }
fn normal(low: &mut u32, range: &mut u32, mut byte: impl FnMut(u32)) {
    loop {
        if (*low ^ low.wrapping_add(*range)) >= TOP { if *range >= BOT { break; } *range = low.wrapping_neg() & (BOT - 1); }
        byte(*low >> 24);
        *low <<= 8;
        *range <<= 8;
    }
}
struct Pack { low: u32, range: u32, out: Vec<u8> }
impl Pack {
    fn put(&mut self, m: &mut Model, s: usize) {
        let r = self.range / m.total;
        self.low = self.low.wrapping_add(r * m.f[..s].iter().map(|&x| x as u32).sum::<u32>());
        self.range = r * m.f[s] as u32;
        let out = &mut self.out;
        normal(&mut self.low, &mut self.range, |b| out.push(b as u8));
        m.seen(s);
    }
}
struct Unpack<'a> { d: &'a [u8], at: usize, low: u32, range: u32, code: u32 }
impl<'a> Unpack<'a> {
    fn get(&mut self, m: &mut Model) -> usize {
        let r = self.range / m.total;
        let v = (self.code.wrapping_sub(self.low) / r).min(m.total - 1);
        let (mut s, mut c) = (0, 0);
        while c + m.f[s] as u32 <= v { c += m.f[s] as u32; s += 1; }
        self.low = self.low.wrapping_add(r * c);
        self.range = r * m.f[s] as u32;
        let (d, at, code) = (self.d, &mut self.at, &mut self.code);
        normal(&mut self.low, &mut self.range, |_| { *code = *code << 8 | *d.get(*at).unwrap_or(&0) as u32; *at += 1; });
        m.seen(s);
        s
    }
}
// scores[ply] for each list. Past PLIES a list holds only slow positions; each is a child of a slow one (first: slow[0] marks
// them in list PLIES), so slow[i] marks which children of list PLIES + i - 1, sorted, make the next list
// best[i]: a best column (0 to 6, of the position as its key has it) of each slow position with PLIES + i stones
pub fn pack(scores: &[Vec<i8>], slow: &[Vec<bool>], best: &[Vec<u8>]) -> Vec<u8> {
    let mut p = Pack { low: 0, range: !0, out: vec![scores.len() as u8] };
    for (ply, list) in scores.iter().enumerate() {
        let (mut ms, mut prev) = (models(), 0);
        for &v in list { let s = (v + 20) as usize; p.put(&mut ms[prev], s); prev = s; }
        if ply == PLIES && !slow.is_empty() {
            let mut ms = models();
            for (&v, &h) in list.iter().zip(&slow[0]) { p.put(&mut ms[(v + 20) as usize], h as usize); }
        }
        if ply >= PLIES && ply - PLIES < best.len() {
            let (mut ms, mut prev) = (models(), 0);
            for &c in &best[ply - PLIES] { p.put(&mut ms[prev], c as usize); prev = c as usize; }
        }
        if ply >= PLIES && ply + 1 < scores.len() {
            let (mut ms, mut a) = (models(), 0);
            for &h in &slow[ply - PLIES + 1] { p.put(&mut ms[a], h as usize); a = (a * 2 + h as usize) & 31; }
        }
    }
    for _ in 0..4 { p.out.push((p.low >> 24) as u8); p.low <<= 8; }
    p.out
}
type Moves = Vec<(Vec<u64>, Vec<u8>)>;
fn unpack(d: &[u8]) -> (Vec<Vec<u64>>, Vec<Vec<i8>>, Moves) {
    let (mut keys, mut vals, mut best) = (lists(), Vec::<Vec<i8>>::new(), Moves::new());
    let mut u = Unpack { d, at: 5, low: 0, range: !0, code: u32::from_be_bytes([d[1], d[2], d[3], d[4]]) };
    let plies = d[0] as usize;
    for ply in 0..plies {
        let (mut ms, mut prev) = (models(), 0);
        vals.push(keys[ply].iter().map(|_| { prev = u.get(&mut ms[prev]); prev as i8 - 20 }).collect());
        if ply >= PLIES && plies > PLIES + 1 {
            let mut from = keys[ply].clone();
            if ply == PLIES { let (mut ms, mut i) = (models(), 0); from.retain(|_| { i += 1; u.get(&mut ms[(vals[ply][i - 1] + 20) as usize]) == 1 }); }
            let (mut ms, mut prev) = (models(), 0);
            let moves = from.iter().map(|_| { prev = u.get(&mut ms[prev]); prev as u8 }).collect();
            if ply + 1 < plies {
                let (mut ms, mut a) = (models(), 0);
                let mut next = open_only(children(&from));
                next.retain(|_| { let h = u.get(&mut ms[a]); a = (a * 2 + h) & 31; h == 1 });
                next.shrink_to_fit();
                keys.push(next);
            }
            // past PLIES the positions are those of keys[ply]
            best.push((if ply == PLIES { from } else { Vec::new() }, moves));
        }
    }
    (keys, vals, best)
}
// the positions after every move that does not win at once, sorted, mirror images once
pub fn children(list: &[u64]) -> Vec<u64> {
    let mut next = Vec::new();
    for &k in list {
        let (cur, mask) = decode(k);
        let mut can = playable(mask) & !win_cells(cur, mask);
        while can != 0 { let mv = can & can.wrapping_neg(); can ^= mv; next.push(key_of(cur ^ mask, mask | mv)); }
    }
    next.sort_unstable();
    next.dedup();
    next
}
pub fn open_only(mut l: Vec<u64>) -> Vec<u64> { l.retain(|&k| { let (c, m) = decode(k); !wins_now(c, m) }); l.shrink_to_fit(); l }

// every unfinished position with 0, 1 .. PLIES stones that has no win in one, sorted (mirror images once)
pub fn lists() -> Vec<Vec<u64>> {
    let mut all: Vec<u64> = vec![key_of(0, 0)];
    let mut out = Vec::new();
    for ply in 0..=PLIES { let next = if ply < PLIES { children(&all) } else { Vec::new() }; out.push(open_only(std::mem::replace(&mut all, next))); }
    out
}

pub struct Solver { keys: Vec<Vec<u64>>, vals: Vec<Vec<i8>>, best: Moves, tt: Vec<u64>, near: usize, pub nodes: u64, until: f64, now: fn() -> f64, late: bool }

impl Solver {
    pub fn new(book: &[u8], now: fn() -> f64) -> Self {
        let (keys, vals, best) = if book.is_empty() { (Vec::new(), Vec::new(), Vec::new()) } else { unpack(book) };
        Solver { keys, vals, best, tt: vec![0; 1 << TT_BITS], near: 0, nodes: 0, until: 0.0, now, late: false }
    }
    // the table of another solver, with nothing remembered from its searches
    pub fn with_book(mut self, o: Solver) -> Self { self.keys = o.keys; self.vals = o.vals; self.best = o.best; self }
    pub fn known(&self, cur: u64, mask: u64) -> Option<i32> {
        let p = mask.count_ones() as usize;
        let l = self.keys.get(p)?;
        l.binary_search(&key_of(cur, mask)).ok().map(|i| self.vals[p][i] as i32)
    }
    // the best column the table has for a slow position
    pub fn told(&self, cur: u64, mask: u64) -> Option<usize> {
        let p = mask.count_ones() as usize;
        let (l, b) = self.best.get(p.checked_sub(PLIES)?)?;
        let k = key_of(cur, mask);
        let c = b[(if p == PLIES { l } else { &self.keys[p] }).binary_search(&k).ok()?] as usize;
        Some(if k == cur | (mask + BOTTOM) { c } else { 6 - c })
    }
    // the first column after which the score is at least b, best looking ones first; the root of a search
    fn move_for(&mut self, cur: u64, mask: u64, b: i32) -> Option<usize> {
        let can = playable(mask);
        let mut list: Vec<usize> = ORDER.into_iter().filter(|&c| can & column(c) != 0).collect();
        list.sort_by_key(|&c| std::cmp::Reverse(win_cells(cur | can & column(c), mask).count_ones()));
        list.into_iter().find(|&c| { let low = !self.child_at_least(cur ^ mask, mask | can & column(c), 1 - b); low && !self.late })
    }
    // is the score at least b? The side to move has no win in one. Wrong only after `late` is set
    fn at_least(&mut self, cur: u64, mask: u64, b: i32) -> bool {
        self.nodes += 1;
        if self.nodes & 8191 == 0 && (self.now)() > self.until { self.late = true; }
        if self.late { return false; }
        let m = mask.count_ones() as i32;
        let opp = win_cells(cur ^ mask, mask);
        let mut can = playable(mask);
        let forced = can & opp;
        if forced != 0 { can = if forced & (forced - 1) != 0 { 0 } else { forced }; }
        can &= !(opp >> 1);
        if can == 0 { return -((42 - m) / 2) >= b; }
        if m >= 40 { return 0 >= b; }
        if (41 - m) / 2 < b { return false; }
        if -((40 - m) / 2) >= b { return true; }
        if (m as usize) < self.near { if let Some(v) = self.known(cur, mask) { return v >= b; } }
        // one word per entry: 49 bits key, 6 + 6 bits bounds, 3 bits how much is left to play
        let deep = m <= 36;
        let (mut key, mut at) = (0, 0);
        if deep {
            key = key_of(cur, mask);
            let mut h = key.wrapping_mul(0x9E3779B97F4A7C15);
            h ^= h >> 32;
            at = (h.wrapping_mul(0xD6E8FEB86659FD93) >> (64 - TT_BITS)) as usize & !1;
            for e in [self.tt[at], self.tt[at + 1]] {
                if e & KEY == key {
                    if (e >> 49 & 63) as i32 - 21 >= b { return true; }
                    if ((e >> 55 & 63) as i32 - 21) < b { return false; }
                    break;
                }
            }
        }
        // moves that make the most winning cells first, then the centre
        let mut list = [(0u32, 0u64); 7];
        let mut n = 0;
        for c in ORDER {
            let mv = can & column(c);
            if mv == 0 { continue; }
            let s = win_cells(cur | mv, mask).count_ones();
            let mut i = n;
            while i > 0 && list[i - 1].0 < s { list[i] = list[i - 1]; i -= 1; }
            list[i] = (s, mv);
            n += 1;
        }
        let mut high = false;
        for &(_, mv) in &list[..n] { if !self.at_least(cur ^ mask, mask | mv, 1 - b) { high = true; break; } }
        if self.late { return false; }
        if deep {
            let (mut lo, mut hi) = if high { (b, 21) } else { (-21, b - 1) };
            let class = (((42 - m) >> 2) as u64).min(7);
            let i = if self.tt[at] & KEY == key { 0 } else if self.tt[at + 1] & KEY == key { 1 } else if class >= self.tt[at] >> 61 { 0 } else { 1 };
            let e = self.tt[at + i];
            if e & KEY == key { lo = lo.max((e >> 49 & 63) as i32 - 21); hi = hi.min((e >> 55 & 63) as i32 - 21); }
            self.tt[at + i] = key | ((lo + 21) as u64) << 49 | ((hi + 21) as u64) << 55 | class << 61;
        }
        high
    }
    fn child_at_least(&mut self, cur: u64, mask: u64, b: i32) -> bool {
        let m = mask.count_ones() as i32;
        if m == 42 { return 0 >= b; }
        if wins_now(cur, mask) { return (43 - m) / 2 >= b; }
        if let Some(v) = self.known(cur, mask) { return v >= b; }
        self.at_least(cur, mask, b)
    }
    // the exact score and the columns that keep it (all of them while the table answers, else the first one found); None: out of time
    pub fn solve(&mut self, cur: u64, mask: u64, ms: f64) -> Option<(i32, u32)> {
        self.nodes = 0;
        self.late = false;
        self.until = (self.now)() + ms;
        let m = mask.count_ones() as i32;
        self.near = m as usize + 4; // looking further down costs more than it saves
        let can = playable(mask);
        if can == 0 { return None; }
        let cols = |x: u64| (0..7).filter(|&c| x & column(c) != 0).fold(0, |a, c| a | 1 << c);
        let win = win_cells(cur, mask) & can;
        if win != 0 { return Some(((43 - m) / 2, cols(win))); }
        let known = self.known(cur, mask);
        if let (Some(v), Some(c)) = (known, self.told(cur, mask)) { return Some((v, 1 << c)); }
        let mut found = None;
        let score = match known {
            Some(v) => v,
            None => {
                let (mut lo, mut hi) = (-((42 - m) / 2), (41 - m) / 2);
                while lo < hi {
                    let mut med = lo + (hi - lo) / 2;
                    if med <= 0 && lo / 2 < med { med = lo / 2; } else if med >= 0 && hi / 2 > med { med = hi / 2; }
                    let c = self.move_for(cur, mask, med + 1);
                    if self.late { return None; }
                    if c.is_some() { lo = med + 1; found = c; } else { hi = med; }
                }
                lo
            }
        };
        if m as usize >= PLIES {
            let c = found.or_else(|| self.move_for(cur, mask, score));
            return if self.late { None } else { c.map(|c| (score, 1 << c)) };
        }
        let mut best = 0;
        for c in ORDER {
            let mv = can & column(c);
            if mv != 0 && !self.child_at_least(cur ^ mask, mask | mv, 1 - score) { best |= 1 << c; }
        }
        Some((score, best))
    }
}

// ---------- the page's side ----------
#[cfg(target_arch = "wasm32")]
mod page {
    use super::*;
    #[link(wasm_import_module = "env")]
    extern "C" { fn now() -> f64; }
    fn clock() -> f64 { unsafe { now() } }
    static mut CELLS: [i8; 42] = [0; 42];
    static mut SOLVER: Option<Solver> = None;
    static mut BEST: u32 = 0;
    #[no_mangle]
    pub extern "C" fn cells() -> *mut i8 { &raw mut CELLS as *mut i8 }
    #[no_mangle]
    pub extern "C" fn best() -> u32 { unsafe { BEST } }
    // unpacks the table; the first call to solve does it too
    #[no_mangle]
    pub extern "C" fn open() { unsafe { if (*(&raw const SOLVER)).is_none() { SOLVER = Some(Solver::new(include_bytes!("../book.bin"), clock)); } } }
    // the score for side p (1 or -1), or 99 when `ms` was not enough; best() has the columns, bit 0 the left one
    #[no_mangle]
    pub extern "C" fn solve(p: i32, ms: f64) -> i32 {
        open();
        unsafe {
            let (mut cur, mut mask) = (0u64, 0u64);
            for c in 0..7 { for r in 0..6 { let v = CELLS[c * 6 + r] as i32; if v != 0 { mask |= 1 << (c * 7 + r); if v == p { cur |= 1 << (c * 7 + r); } } } }
            match (*(&raw mut SOLVER)).as_mut().unwrap().solve(cur, mask, ms) { Some((s, b)) => { BEST = b; s } None => { BEST = 0; 99 } }
        }
    }
}
