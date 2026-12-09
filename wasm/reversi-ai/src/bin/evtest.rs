use reversi_ai::{board::*, eval::*};
fn main() {
    let l = Layout::new();
    println!("instances {} total entries/stage {} params/stage {}", l.ni, l.total, l.nparam);
    for k in &l.kinds { println!("  {:10} n={} inst={} size={} params={}", k.name, k.n, k.inst.len(), k.size, k.nparam); }
    // incremental indexes must equal indexes computed from scratch along random games
    let mut seed = 12345u64;
    let mut rnd = move || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed };
    let mut bad = 0; let mut checked = 0;
    for _ in 0..300 {
        let mut b = Board::start(); let mut black = true;
        let mut f = l.feat(b.p, b.o);
        loop {
            let mut m = b.moves();
            if m == 0 { b = b.pass(); black = !black; if b.moves() == 0 { break; } continue; }
            let n = m.count_ones(); let mut k = rnd() % n as u64;
            let mut sq = 0; while m != 0 { sq = m.trailing_zeros() as usize; m &= m - 1; if k == 0 { break; } k -= 1; }
            let fl = b.flips(sq);
            l.apply(&mut f, if black { 1 } else { 2 }, sq, fl);
            b = b.play_flips(sq, fl); black = !black;
            let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
            let g = l.indexes(bl, wh);
            checked += 1;
            for i in 0..l.ni { if g[i] != f.idx[i] { bad += 1; break; } }
        }
    }
    println!("incremental feature check: {} positions, {} mismatches", checked, bad);
}
