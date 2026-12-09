use reversi_ai::{board::*, search::*};
use std::time::Instant;
fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }
fn naive(b: Board, passed: bool) -> i32 {
    let mut m = b.moves();
    if m == 0 {
        if passed { let pc = b.p.count_ones() as i32; let oc = b.o.count_ones() as i32; let e = 64 - pc - oc; return if pc > oc { pc - oc + e } else if pc < oc { pc - oc - e } else { 0 }; }
        return -naive(b.pass(), true);
    }
    let mut best = -100;
    while m != 0 { let sq = m.trailing_zeros() as usize; m &= m - 1; best = best.max(-naive(b.play(sq), false)); }
    best
}
fn random_position(rng: &mut u64, empties: u32) -> Board {
    loop {
        let mut b = Board::start();
        let mut ok = true;
        while b.empties() > empties {
            let mut m = b.moves();
            if m == 0 { b = b.pass(); if b.moves() == 0 { ok = false; break; } continue; }
            *rng ^= *rng << 13; *rng ^= *rng >> 7; *rng ^= *rng << 17;
            let n = m.count_ones() as u64; let mut k = *rng % n;
            let mut sq = 0; while m != 0 { sq = m.trailing_zeros() as usize; m &= m - 1; if k == 0 { break; } k -= 1; }
            b = b.play(sq);
        }
        if ok { return b; }
    }
}
fn main() {
    if let Ok(t) = std::env::var("TUNE") { let v: Vec<i32> = t.split(',').map(|x| x.parse().unwrap()).collect(); unsafe { for (i, x) in v.iter().enumerate() { TUNE[i] = *x; } } }
    let only: Option<u32> = std::env::var("ONLY").ok().map(|x| x.parse().unwrap());
    let mut rng = 88172645463325252u64;
    let mut s = Searcher::new(now, 20);
    // correctness against brute force
    let mut bad = 0;
    for _ in 0..60 {
        let b = random_position(&mut rng, 9);
        s.stop = false; s.nodes = 0; s.clear_tt();
        let v = s.solve(b, -64, 64, false);
        let w = naive(b, false);
        if v != w { bad += 1; println!("MISMATCH solve {} naive {}", v, w); }
    }
    println!("solver vs brute force (9 empties): {} mismatches of 60", bad);
    for e in [12u32, 14, 16, 18, 20] {
        if let Some(o) = only { if o != e { continue; } }
        let n = if e >= 20 { 6 } else if e >= 18 { 30 } else { 20 };
        let mut tot_nodes = 0u64; let t = Instant::now();
        for _ in 0..n {
            let b = random_position(&mut rng, e);
            s.stop = false; s.nodes = 0; s.clear_tt();
            let _ = s.solve(b, -64, 64, false);
            tot_nodes += s.nodes;
        }
        let el = t.elapsed().as_secs_f64();
        println!("exact solve {} empties: {} positions, avg {:.0} ms, avg {:.2}M nodes, {:.1}M nodes/s", e, n, el * 1000.0 / n as f64, tot_nodes as f64 / n as f64 / 1e6, tot_nodes as f64 / el / 1e6);
    }
}
