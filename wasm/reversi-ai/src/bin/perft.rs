use reversi_ai::board::*;
fn main() {
    let b = Board::start();
    let want = [4u64, 12, 56, 244, 1396, 8200, 55092, 390216, 3005288, 24571284];
    for (i, w) in want.iter().enumerate() {
        let t = std::time::Instant::now();
        let n = perft(b, i as u32 + 1, false);
        println!("perft({}) = {} {} ({:?})", i + 1, n, if n == *w { "ok" } else { "WRONG" }, t.elapsed());
    }
}
