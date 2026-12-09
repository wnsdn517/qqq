use reversi_ai::{board::*, stable::*};
// stable discs must never flip: from random positions, play random continuations and check
fn main() {
    let mut r = 99u64; let mut rnd = move || { r ^= r << 13; r ^= r >> 7; r ^= r << 17; r };
    let (mut bad, mut checked, mut total_stable) = (0, 0, 0u64);
    for _ in 0..3000 {
        let mut b = Board::start(); let mut black = true;
        let mut snaps: Vec<(u64, u64)> = vec![]; // (stable black, stable white) in absolute colours per ply
        let mut hist: Vec<(u64, u64)> = vec![];
        loop {
            let m = b.moves();
            let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
            let all = bl | wh;
            snaps.push((stable(bl, all), stable(wh, all))); hist.push((bl, wh));
            if m == 0 { b = b.pass(); black = !black; if b.moves() == 0 { break; } continue; }
            let n = m.count_ones() as u64; let mut k = rnd() % n; let mut mm = m; let mut sq = 0;
            while mm != 0 { sq = mm.trailing_zeros() as usize; mm &= mm - 1; if k == 0 { break; } k -= 1; }
            b = b.play(sq); black = !black;
        }
        let (fb, fw) = { let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) }; (bl, wh) };
        for (i, (sb, sw)) in snaps.iter().enumerate() {
            checked += 1; total_stable += (sb | sw).count_ones() as u64;
            // a stable disc keeps its colour to the end
            if sb & !fb != 0 || sw & !fw != 0 { bad += 1; }
            let _ = i;
        }
    }
    println!("checked {} positions, {} violations, avg stable discs {:.2}", checked, bad, total_stable as f64 / checked as f64);
}
