// replay <moves> [weights.bin] [depth] : plays a record, printing the engine's opinion before each move
use reversi_ai::{board::*, search::*};
fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let rec = a[1].to_lowercase();
    let mut s = Searcher::new(now, 20);
    if let Some(f) = a.get(2) { if f != "-" { assert!(s.ev.load(&std::fs::read(f).unwrap())); } }
    let depth: i32 = a.get(3).map(|x| x.parse().unwrap()).unwrap_or(8);
    let mut b = Board::start(); let mut black = true;
    let par = Params { time_ms: 1e9, max_depth: depth, exact: 20, wld: 0, noise: 0, ponder: false, variety: 0 };
    let mut prev = 0;
    for (i, ch) in rec.as_bytes().chunks(2).enumerate() {
        let sq = parse_sq(std::str::from_utf8(ch).unwrap()).unwrap();
        if b.moves() == 0 { b = b.pass(); black = !black; println!("   (pass)"); }
        let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
        s.clear_tt();
        let r = s.search_root(bl, wh, black, false, &par);
        // value of the played move
        let fl = b.flips(sq); assert!(fl != 0, "illegal move {} at ply {}", sq_name(sq), i + 1);
        let sc = if r.kind == 1 { format!("{:+}", r.score) } else { format!("{:+.2}", r.score as f64 / 64.0) };
        println!("{:2}. {} {}  engine: {} ({}) {}", i + 1, if black { "B" } else { "W" }, sq_name(sq), sq_name(r.mv as usize), sc, if r.mv as usize == sq { "" } else { "<-- differs" });
        b = b.play_flips(sq, fl); black = !black; prev = i;
    }
    let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
    println!("final: black {} white {} (after {} moves)", bl.count_ones(), wh.count_ones(), prev + 1);
}
