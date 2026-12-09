// Stable discs (cannot be flipped any more): a disc is stable when, along each of the four axes through it, the
// whole line is occupied or one neighbour on that axis is an own stable disc (or the board edge).
// Conservative but cheap; used for score bounds in the endgame solver.

const fn diag_masks() -> ([u64; 15], [u64; 15]) {
    let mut d1 = [0u64; 15]; let mut d2 = [0u64; 15];
    let mut r = 0; while r < 8 { let mut c = 0; while c < 8 {
        d1[r + c] |= 1u64 << (r * 8 + c);          // anti-diagonals: r + c constant
        d2[r + 7 - c] |= 1u64 << (r * 8 + c);      // diagonals: r - c constant
        c += 1; } r += 1; }
    (d1, d2)
}
const DM: ([u64; 15], [u64; 15]) = diag_masks();
const COL0: u64 = 0x0101_0101_0101_0101;
const ROW0: u64 = 0xff;
const EDGE_H: u64 = 0x8181_8181_8181_8181;     // columns 0 and 7
const EDGE_V: u64 = 0xff00_0000_0000_00ff;     // rows 0 and 7
const NOT_A: u64 = 0xfefe_fefe_fefe_fefe;
const NOT_H: u64 = 0x7f7f_7f7f_7f7f_7f7f;

#[inline(always)]
fn full_lines(occ: u64) -> (u64, u64, u64, u64) {
    // horizontal: rows that are 0xff
    let mut fh = 0u64;
    for r in 0..8 { if (occ >> (r * 8)) & 0xff == 0xff { fh |= ROW0 << (r * 8); } }
    // vertical
    let mut x = occ; x &= x >> 8; x &= x >> 16; x &= x >> 32;
    let fv = (x & ROW0).wrapping_mul(COL0);
    let mut f1 = 0u64; let mut f2 = 0u64;
    for k in 0..15 { if occ & DM.0[k] == DM.0[k] { f1 |= DM.0[k]; } if occ & DM.1[k] == DM.1[k] { f2 |= DM.1[k]; } }
    (fh, fv, f1, f2)
}

/// Stable discs among `me` (`all` = every disc on the board).
#[inline]
pub fn stable(me: u64, all: u64) -> u64 {
    let (fh, fv, f1, f2) = full_lines(all);
    // diagonal edge squares: first/last square of every diagonal = the border squares
    let border = EDGE_H | EDGE_V;
    let mut st = 0u64;
    loop {
        // neighbour along each axis is a stable disc of mine
        let h = ((st << 1) & NOT_A) | ((st >> 1) & NOT_H);
        let v = (st << 8) | (st >> 8);
        let d1 = ((st << 7) & NOT_H) | ((st >> 7) & NOT_A);   // anti-diagonal axis
        let d2 = ((st << 9) & NOT_A) | ((st >> 9) & NOT_H);   // main-diagonal axis
        let ok_h = fh | h | EDGE_H;
        let ok_v = fv | v | EDGE_V;
        let ok_1 = f1 | d1 | border;
        let ok_2 = f2 | d2 | border;
        let n = me & ok_h & ok_v & ok_1 & ok_2;
        if n == st { return st; }
        st = n;
    }
}
