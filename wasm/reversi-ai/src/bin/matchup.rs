// matchup <wA|-> <wB|-> <msA> <msB> <pairs> <threads> [open_plies] [exactA] [exactB]
// env RULE: 0 forced passes, 1 free, 2 none (see search.rs).
// env EVEN: only openings that both sides' searches (depth 12) call even within this many discs. Random openings are
// mostly decided already, and then a pair says 1-1 whoever is stronger.
// env LOG: a file that gets every game: pair, A is black, A's margin, opening length, then square:depth of every stone.
// Each pair: one random opening played twice with colours swapped. Prints A's score (win 1, draw .5) and disc margin.
use reversi_ai::{board::*, search::*};
use std::sync::{Arc, Mutex};
fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }
fn load(s: &mut Searcher, f: &str) { if f != "-" { assert!(s.ev.load(&std::fs::read(f).unwrap()), "bad weights {}", f); } }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (fa, fb) = (a[1].clone(), a[2].clone());
    let (ta, tb): (f64, f64) = (a[3].parse().unwrap(), a[4].parse().unwrap());
    let pairs: usize = a[5].parse().unwrap(); let threads: usize = a[6].parse().unwrap();
    let open: usize = a.get(7).map(|x| x.parse().unwrap()).unwrap_or(8);
    let (xa, xb): (u32, u32) = (a.get(8).map(|x| x.parse().unwrap()).unwrap_or(16), a.get(9).map(|x| x.parse().unwrap()).unwrap_or(16));
    let rule: u8 = std::env::var("RULE").map(|v| v.parse().unwrap()).unwrap_or(0);
    let kept = Arc::new(Mutex::new(0usize));
    let log: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(vec![]));
    let next = Arc::new(Mutex::new(0usize));
    let tot = Arc::new(Mutex::new((0f64, 0f64, 0usize, 0usize, 0usize))); // score, margin, wins, draws, losses
    let hs: Vec<_> = (0..threads).map(|t| { let (fa, fb) = (fa.clone(), fb.clone()); let next = next.clone(); let tot = tot.clone(); let log = log.clone(); let kept = kept.clone(); std::thread::spawn(move || {
        let mut sa = Searcher::new(now, 20); let mut sb = Searcher::new(now, 20); load(&mut sa, &fa); load(&mut sb, &fb); sa.set_rule(rule); sb.set_rule(rule);
        // optional selectivity per side (env MPC_A / MPC_B, e.g. 1.0): 0 = no probabilistic cuts
        if let Ok(v) = std::env::var("MPC_A") { sa.mpc_t = v.parse().unwrap(); }
        if let Ok(v) = std::env::var("MPC_B") { sb.mpc_t = v.parse().unwrap(); }
        let mut rng = 0x1234_5678_9ABC_DEFu64 ^ (t as u64 * 0x9E3779B97F4A7C15);
        loop {
            let g = { let mut n = next.lock().unwrap(); if *n >= pairs * if std::env::var("EVEN").is_ok() { 1000 } else { 1 } { break; } *n += 1; *n };
            // opening: deterministic from the pair index so both colours play the same one
            let mut r = 0x2545_F491_4F6C_DD1Du64 ^ (g as u64).wrapping_mul(0x9E3779B97F4A7C15);
            let mut b0 = Board::start(); let mut black0 = true; let mut ok = 0; let mut opening = String::new();
            while ok < open {
                let mut m = b0.moves(); if m == 0 { b0 = b0.pass(); black0 = !black0; if b0.moves() == 0 { break; } continue; }
                r ^= r << 13; r ^= r >> 7; r ^= r << 17; let n = m.count_ones() as u64; let mut k = r % n; let mut sq = 0;
                while m != 0 { sq = m.trailing_zeros() as usize; m &= m - 1; if k == 0 { break; } k -= 1; }
                opening += &format!(" {}:0", sq); b0 = b0.play(sq); black0 = !black0; ok += 1;
            }
            if let Ok(e) = std::env::var("EVEN") {
                let e: f32 = e.parse().unwrap(); if b0.moves() == 0 { continue; }
                let (bl, wh) = if black0 { (b0.p, b0.o) } else { (b0.o, b0.p) }; let par = Params { time_ms: 1e9, max_depth: 12, exact: 0, wld: 0, noise: 0, ponder: false, variety: 0 };
                sa.clear_tt(); sb.clear_tt(); let (x, y) = (sa.search_root(bl, wh, black0, false, &par).score, sb.search_root(bl, wh, black0, false, &par).score);
                if (x as f32).abs() > e * 64.0 || (y as f32).abs() > e * 64.0 { continue; }
                let mut k = kept.lock().unwrap(); if *k >= pairs { break; } *k += 1;
            }
            for a_is_black in [true, false] {
                sa.clear_tt(); sb.clear_tt(); rng = rng.wrapping_add(1);
                let (mut b, mut black) = (b0, black0); let mut line = opening.clone(); let mut passes = 0; let mut stuck: Option<bool> = None;
                loop {
                    if b.moves() == 0 {
                        // (rule NONE: a side without a move has lost, unless the board is full)
                        if rule == NONE { if b.empties() > 0 { stuck = Some(black); } break; }
                        passes += 1; if passes == 2 { break; } b = b.pass(); black = !black; continue; }
                    let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
                    let a_turn = black == a_is_black;
                    let (s, ms, ex) = if a_turn { (&mut sa, ta, xa) } else { (&mut sb, tb, xb) };
                    let par = Params { time_ms: ms, max_depth: 60, exact: ex, wld: 0, noise: 0, ponder: false, variety: 0 };
                    let r = s.search_root(bl, wh, black, passes > 0, &par);
                    if r.mv as usize == PASS { passes += 1; if passes == 2 { break; } b = b.pass(); black = !black; continue; }
                    passes = 0;
                    line += &format!(" {}:{}", r.mv, r.depth); b = b.play(r.mv as usize); black = !black;
                }
                let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) };
                let (bc, wc) = (bl.count_ones() as i32, wh.count_ones() as i32); let e = 64 - bc - wc;
                let d = if bc > wc { bc - wc + e } else if bc < wc { bc - wc - e } else { 0 };
                let d = match stuck { Some(true) => -64, Some(false) => 64, None => d };
                let da = if a_is_black { d } else { -d };
                log.lock().unwrap().push(format!("{} {} {} {}{}", g, a_is_black as u8, da, ok, line));
                let mut t = tot.lock().unwrap();
                t.1 += da as f64; if da > 0 { t.0 += 1.0; t.2 += 1; } else if da == 0 { t.0 += 0.5; t.3 += 1; } else { t.4 += 1; }
            }
        }
    }) }).collect();
    for h in hs { h.join().unwrap(); }
    if let Ok(f) = std::env::var("LOG") { let mut l = log.lock().unwrap(); l.sort_by_key(|x| x.split(' ').next().unwrap().parse::<usize>().unwrap()); std::fs::write(f, l.join("
")).unwrap(); }
    let t = tot.lock().unwrap(); let n = (t.2 + t.3 + t.4) as f64;
    println!("A {} vs B {}: {}W {}D {}L of {}  score {:.1}%  avg margin {:+.1}", fa, fb, t.2, t.3, t.4, n, 100.0 * t.0 / n, t.1 / n);
}
