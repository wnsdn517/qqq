// passlab <weights> <ms> <games> <threads> [mpc]   how well free passes are used (rule FREE).
// Plays games against itself, counts the chosen passes, and near the end (14..16 empties) holds the choice of the
// heuristic search (no solver) against the solved result: is a pass found where only a pass wins, and the other way round?
use reversi_ai::{board::*, search::*};
use std::sync::Mutex;
fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let w = std::fs::read(&a[1]).unwrap(); let ms: f64 = a[2].parse().unwrap(); let games: usize = a[3].parse().unwrap(); let threads: usize = a[4].parse().unwrap();
    let mpc: f32 = a.get(5).map(|v| v.parse().unwrap()).unwrap_or(1.4);
    let depth: i32 = std::env::var("DEPTH").map(|v| v.parse().unwrap()).unwrap_or(60);      // env DEPTH: a shallower level
    let next = Mutex::new(0usize);
    // turns and passes per ten empties; [positions, right] for: only a pass wins / only a stone wins / both or neither
    let tot = Mutex::new(([0usize; 7], [0usize; 7], [[0usize; 2]; 3], 0usize, [0usize; 3]));
    std::thread::scope(|sc| { for t in 0..threads { let (w, next, tot) = (&w, &next, &tot); sc.spawn(move || {
        let mk = || { let mut s = Searcher::new(now, 20); assert!(s.ev.load(w)); s.set_rule(FREE); s.mpc_t = mpc; s };
        let mut s = mk(); let mut truth = mk(); let _ = t;
        loop {
            let g = { let mut n = next.lock().unwrap(); if *n >= games { break; } *n += 1; *n };
            let mut r = 0x2545_F491_4F6C_DD1Du64 ^ (g as u64).wrapping_mul(0x9E3779B97F4A7C15);
            let (mut b, mut black, mut ply, mut passes) = (Board::start(), true, 0, 0); s.clear_tt(); truth.clear_tt();
            let mut spurned = [false; 2];
            loop {
                let m = b.moves();
                if m == 0 { passes += 1; if passes == 2 { break; } b = b.pass(); black = !black; continue; }
                let mv = if ply < 8 { r ^= r << 13; r ^= r >> 7; r ^= r << 17; let mut k = r % m.count_ones() as u64; let mut mm = m; while k > 0 { mm &= mm - 1; k -= 1; } mm.trailing_zeros() as usize } else {
                    let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) }; let e = b.empties();
                    let par = Params { time_ms: ms, max_depth: depth, exact: 0, wld: 0, noise: 0, ponder: false, variety: 0 };
                    let mv = s.search_root(bl, wh, black, passes > 0, &par).mv as usize;
                    let mut z = tot.lock().unwrap(); z.0[e as usize / 10] += 1; if mv == PASS { z.1[e as usize / 10] += 1; } drop(z);
                    if (14..=16).contains(&e) {
                        truth.value_at(bl, wh, black, 1, 0);        // takes the clock away
                        let gave = if passes > 0 { let d = b.p.count_ones() as i32 - b.o.count_ones() as i32; d.signum() } else { -truth.solve(b.pass(), -1, 1, true).signum() };
                        let mut stone = -1; let mut mine = gave; let mut mm = m;
                        while mm != 0 { let q = mm.trailing_zeros() as usize; mm &= mm - 1; if q != mv && stone == 1 { continue; } let v = -truth.solve(b.play(q), -1, 1, false).signum(); stone = stone.max(v); if q == mv { mine = v; } }
                        let k = if gave > stone { 0 } else if stone > gave { 1 } else { 2 }; let mut z = tot.lock().unwrap();
                        z.2[k][0] += 1; if mine == gave.max(stone) { z.2[k][1] += 1; } else if k == 1 && mv == PASS { z.3 += 1; }
                    }
                    // the other side has passed and this one is ahead: ending wins at once
                    if passes > 0 && b.p.count_ones() > b.o.count_ones() { let mut z = tot.lock().unwrap(); z.4[0] += 1; if mv != PASS { z.4[1] += 1; spurned[black as usize] = true; } }
                    mv };
                if mv == PASS { passes += 1; if passes == 2 { break; } b = b.pass(); black = !black; continue; }
                passes = 0; b = b.play(mv); black = !black; ply += 1;
            }
            let (bl, wh) = if black { (b.p, b.o) } else { (b.o, b.p) }; let d = bl.count_ones() as i32 - wh.count_ones() as i32;
            if spurned[1] && d <= 0 || spurned[0] && d >= 0 { tot.lock().unwrap().4[2] += 1; }
        }
    }); } });
    let z = tot.lock().unwrap();
    println!("{} {} ms, mpc {}", a[1], ms, mpc);
    for i in (0..6).rev() { println!("  {:2}-{:2} empties: {} passes in {} turns", i * 10, i * 10 + 9, z.1[i], z.0[i]); }
    for (k, n) in ["only a pass is best", "only a stone is best", "the same either way"].iter().enumerate() { println!("  {}: right {} of {}", n, z.2[k][1], z.2[k][0]); }
    println!("  wrong passes: {}", z.3);
    println!("  could end the game and win: {} times, played on {}; games not won after that: {}", z.4[0], z.4[1], z.4[2]);
}
