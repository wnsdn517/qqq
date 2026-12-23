// selfplay <out.bin> <games> <threads> <depth> <exact> <seed> [weights.bin] [random_opening_plies] [epsilon_percent]
// env RULE: 0 forced passes, 1 free, 2 none (see search.rs); env MPC: selectivity.
// Writes records of 19 bytes: black u64, white u64, black_to_move u8, result i8 (final disc difference for black, winner takes the empties), ply u8.
use reversi_ai::{board::*, search::*};
use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Instant;

fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let out = a[1].clone();
    let games: usize = a[2].parse().unwrap();
    let threads: usize = a[3].parse().unwrap();
    let depth: i32 = a[4].parse().unwrap();
    let exact: u32 = a[5].parse().unwrap();
    let seed: u64 = a[6].parse().unwrap();
    let wfile = a.get(7).cloned().unwrap_or_default();
    let open_plies: usize = a.get(8).map(|s| s.parse().unwrap()).unwrap_or(8);
    let eps: u64 = a.get(9).map(|s| s.parse().unwrap()).unwrap_or(2);
    let weights = if wfile.is_empty() || wfile == "-" { None } else { Some(std::fs::read(&wfile).unwrap()) };
    let rule: u8 = std::env::var("RULE").map(|v| v.parse().unwrap()).unwrap_or(0);
    let file = Arc::new(Mutex::new(std::io::BufWriter::new(std::fs::File::create(&out).unwrap())));
    let next = Arc::new(Mutex::new(0usize));
    let t0 = Instant::now();
    let mut hs = vec![];
    for t in 0..threads {
        let file = file.clone(); let next = next.clone(); let weights = weights.clone();
        hs.push(std::thread::spawn(move || {
            let mut s = Searcher::new(now, 18);
            if let Some(w) = &weights { assert!(s.ev.load(w), "bad weights"); }
            s.set_rule(rule); if let Ok(v) = std::env::var("MPC") { s.mpc_t = v.parse().unwrap(); }
            s.seed(seed.wrapping_mul(0x9E3779B97F4A7C15).wrapping_add(t as u64 * 7919 + 1));
            let par = Params { time_ms: 1e9, max_depth: depth, exact, wld: 0, noise: 0, ponder: false, variety: 0 };
            loop {
                let g = { let mut n = next.lock().unwrap(); if *n >= games { break; } *n += 1; *n };
                s.clear_tt();
                let mut b = Board::start(); let mut black = true;
                let mut rec: Vec<(u64, u64, bool, u8)> = vec![];
                let mut ply = 0u8;
                let mut passes = 0; let mut stuck: Option<bool> = None;
                loop {
                    let m = b.moves();
                    if m == 0 {
                        // (rule NONE: a side without a move has lost, unless the board is full)
                        if rule == NONE { if b.empties() > 0 { stuck = Some(black); } break; }
                        passes += 1; if passes == 2 { break; } b = b.pass(); black = !black; continue; }
                    let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
                    if ply >= 4 { rec.push((bl, wh, black, ply)); }
                    let sq = if (ply as usize) < open_plies || (s.rand() % 100 < eps && ply < 44) {
                        let n = m.count_ones() as u64; let mut k = s.rand() % n; let mut mm = m;
                        let mut sq = 0; while mm != 0 { sq = mm.trailing_zeros() as usize; mm &= mm - 1; if k == 0 { break; } k -= 1; } sq
                    } else {
                        let r = s.search_root(bl, wh, black, passes > 0, &par); r.mv as usize
                    };
                    if sq == PASS { passes += 1; if passes == 2 { break; } b = b.pass(); black = !black; continue; }
                    passes = 0;
                    b = b.play(sq); black = !black; ply += 1;
                }
                // result from black's view; b.p is the side to move at the end (either colour)
                let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
                let bc = bl.count_ones() as i32; let wc = wh.count_ones() as i32; let e = 64 - bc - wc;
                let res = if bc > wc { bc - wc + e } else if bc < wc { bc - wc - e } else { 0 };
                let res = match stuck { Some(true) => -64, Some(false) => 64, None => res };
                let mut f = file.lock().unwrap();
                for (x, y, stm, p) in rec { f.write_all(&x.to_le_bytes()).unwrap(); f.write_all(&y.to_le_bytes()).unwrap(); f.write_all(&[stm as u8, res as i8 as u8, p]).unwrap(); }
                if g % 200 == 0 { eprintln!("game {} / {}  ({:.0}s)", g, games, t0.elapsed().as_secs_f64()); }
            }
        }));
    }
    for h in hs { h.join().unwrap(); }
    file.lock().unwrap().flush().unwrap();
}
