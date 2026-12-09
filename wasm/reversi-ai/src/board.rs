// Bitboards: bit (row * 8 + col), row 0 at the top (A1 = bit 0). `p` is the side to move, `o` the opponent.

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Board { pub p: u64, pub o: u64 }

pub const NOT_A: u64 = 0xfefefefefefefefe;   // clears column 0 (used after a shift toward higher columns)
pub const NOT_H: u64 = 0x7f7f7f7f7f7f7f7f;   // clears column 7

// ray[d][sq]: every square from sq outward in direction d (excluding sq). Directions 0..4 go toward higher
// bit numbers, 4..8 toward lower ones.
const DIRS: [(i32, i32); 8] = [(0, 1), (1, 0), (1, 1), (1, -1), (0, -1), (-1, 0), (-1, -1), (-1, 1)];
const fn make_rays() -> [[u64; 64]; 8] {
    let mut t = [[0u64; 64]; 8];
    let mut d = 0;
    while d < 8 {
        let mut sq = 0;
        while sq < 64 {
            let (dr, dc) = DIRS[d];
            let mut r = (sq / 8) as i32 + dr;
            let mut c = (sq % 8) as i32 + dc;
            let mut m = 0u64;
            while r >= 0 && r < 8 && c >= 0 && c < 8 {
                m |= 1u64 << (r * 8 + c);
                r += dr; c += dc;
            }
            t[d][sq] = m;
            sq += 1;
        }
        d += 1;
    }
    t
}
pub static RAY: [[u64; 64]; 8] = make_rays();

impl Board {
    pub fn start() -> Board {
        // d4 and e5 white, d5 and e4 black; black moves first. Here p = black.
        // (row 3, col 3) = d4 white, (3,4) = e4 black, (4,3) = d5 black, (4,4) = e5 white
        let black = (1u64 << (3 * 8 + 4)) | (1u64 << (4 * 8 + 3));
        let white = (1u64 << (3 * 8 + 3)) | (1u64 << (4 * 8 + 4));
        Board { p: black, o: white }
    }
    #[inline(always)] pub fn empties(&self) -> u32 { 64 - (self.p | self.o).count_ones() }
    #[inline(always)] pub fn swap(&self) -> Board { Board { p: self.o, o: self.p } }

    /// Legal moves of the side to move.
    #[inline(always)]
    pub fn moves(&self) -> u64 { moves_of(self.p, self.o) }

    /// Discs flipped by `sq` for the side to move (0 when the move is illegal there).
    #[inline(always)]
    pub fn flips(&self, sq: usize) -> u64 { flips_of(self.p, self.o, sq) }

    /// Play `sq` (must be legal); returns the board seen from the new side to move.
    #[inline(always)]
    pub fn play(&self, sq: usize) -> Board { self.play_flips(sq, self.flips(sq)) }
    #[inline(always)]
    pub fn play_flips(&self, sq: usize, f: u64) -> Board {
        Board { p: self.o & !f, o: self.p | f | (1u64 << sq) }
    }
    pub fn pass(&self) -> Board { self.swap() }
    pub fn is_over(&self) -> bool { self.moves() == 0 && self.swap().moves() == 0 }
}

#[inline(always)]
pub fn moves_of(p: u64, o: u64) -> u64 {
    let mask_h = o & 0x7e7e7e7e7e7e7e7e;
    let mut m = 0u64;
    // horizontal and both diagonals need the edge mask, vertical does not
    for &(sh, mk) in &[(1u32, mask_h), (8u32, o), (7u32, mask_h), (9u32, mask_h)] {
        let mut t = mk & (p << sh);
        t |= mk & (t << sh); t |= mk & (t << sh); t |= mk & (t << sh); t |= mk & (t << sh); t |= mk & (t << sh);
        m |= t << sh;
        let mut t = mk & (p >> sh);
        t |= mk & (t >> sh); t |= mk & (t >> sh); t |= mk & (t >> sh); t |= mk & (t >> sh); t |= mk & (t >> sh);
        m |= t >> sh;
    }
    m & !(p | o)
}

#[inline(always)]
pub fn flips_of(p: u64, o: u64, sq: usize) -> u64 {
    if ((p | o) >> sq) & 1 != 0 { return 0; }
    let mut f = 0u64;
    // increasing directions: the first non-opponent square on the ray is the lowest set bit of ray & !o
    for d in 0..4 {
        let ray = RAY[d][sq];
        let first = (ray & !o) & (ray & !o).wrapping_neg();
        if first & p != 0 { f |= ray & first.wrapping_sub(1); }
    }
    for d in 4..8 {
        let ray = RAY[d][sq];
        let x = ray & !o;
        if x != 0 {
            let first = 1u64 << (63 - x.leading_zeros());
            if first & p != 0 { f |= ray & !(first | first.wrapping_sub(1)); }
        }
    }
    f
}

pub fn perft(b: Board, depth: u32, passed: bool) -> u64 {
    if depth == 0 { return 1; }
    let mut m = b.moves();
    if m == 0 {
        if passed { return 1; }
        return perft(b.pass(), depth - 1, true);
    }
    let mut n = 0;
    while m != 0 {
        let sq = m.trailing_zeros() as usize; m &= m - 1;
        n += perft(b.play(sq), depth - 1, false);
    }
    n
}

pub fn sq_name(sq: usize) -> String { format!("{}{}", (b'a' + (sq % 8) as u8) as char, sq / 8 + 1) }
pub fn parse_sq(s: &str) -> Option<usize> {
    let b = s.as_bytes();
    if b.len() != 2 { return None; }
    let c = b[0].to_ascii_lowercase();
    if !(b'a'..=b'h').contains(&c) || !(b'1'..=b'8').contains(&b[1]) { return None; }
    Some(((b[1] - b'1') as usize) * 8 + (c - b'a') as usize)
}
