// blame <log> <judge weights> <A weights> <judge ms> <threads>
// Reads the games of a match (matchup, env LOG) that A lost and says where they were lost. The judge searches the
// position before every move of the game; its value for A (discs, exact near the end) falls where A went wrong.
// One line a lost game: pair, colour, margin, value after the opening, A's worst moves (empties: value before > after,
// then whether A finds a better move with 5x and 20x the time: "deep" = yes, so depth was missing; "eval" = no).
use reversi_ai::{board::*, search::*};
use std::sync::Mutex;
fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let log = std::fs::read_to_string(&a[1]).unwrap(); let (jw, aw) = (std::fs::read(&a[2]).unwrap(), std::fs::read(&a[3]).unwrap());
    let ms: f64 = a[4].parse().unwrap(); let nt: usize = a[5].parse().unwrap();
    let games: Vec<Vec<&str>> = log.lines().map(|l| l.split(' ').collect::<Vec<_>>()).filter(|g| g[2].parse::<i32>().unwrap() < 0).collect();
    let next = Mutex::new(0usize);
    std::thread::scope(|sc| { for _ in 0..nt { sc.spawn(|| {
        let mut j = Searcher::new(now, 21); assert!(j.ev.load(&jw)); j.mpc_t = 1.8;
        let mut me = Searcher::new(now, 20); assert!(me.ev.load(&aw)); me.mpc_t = 1.4;
        let par = |t: f64, e: u32| Params { time_ms: t, max_depth: 60, exact: e, wld: 0, noise: 0, ponder: false, variety: 0 };
        // value in discs for the side to move
        let val = |j: &mut Searcher, b: Board| -> f32 {
            if b.moves() == 0 { if b.swap().moves() == 0 { let (x, y) = (b.p.count_ones() as i32, b.o.count_ones() as i32); let e = 64 - x - y; return (x - y + if x > y { e } else if x < y { -e } else { 0 }) as f32; } }
            let (b, k) = if b.moves() == 0 { (b.swap(), -1.0) } else { (b, 1.0) };
            if b.moves().count_ones() == 1 { let c = b.play(b.moves().trailing_zeros() as usize); let mut s = 1.0; let mut c = c; if c.moves() == 0 { c = c.swap(); s = -1.0; } if c.moves() == 0 { let (x, y) = (c.p.count_ones() as i32, c.o.count_ones() as i32); let e = 64 - x - y; return -k * s * (x - y + if x > y { e } else if x < y { -e } else { 0 }) as f32; }
                if c.moves().count_ones() > 1 { let r = j.search_root(c.p, c.o, true, false, &par(ms, 22)); return -k * s * if r.kind == 0 { r.score as f32 / 64.0 } else { r.score as f32 }; } return f32::NAN; }
            let r = j.search_root(b.p, b.o, true, false, &par(ms, 22)); k * if r.kind == 0 { r.score as f32 / 64.0 } else { r.score as f32 }
        };
        loop {
            let i = { let mut n = next.lock().unwrap(); if *n >= games.len() { break; } *n += 1; *n - 1 }; let g = &games[i];
            let a_black = g[1] == "1"; let open: usize = g[3].parse().unwrap();
            let (mut b, mut black) = (Board::start(), true); let mut vs: Vec<(Board, bool, usize, f32, u32)> = vec![];   // before each move: board, A to move, move, value for A, depth
            j.clear_tt();
            for (n, m) in g[4..].iter().enumerate() {
                let (sq, d) = m.split_once(':').unwrap(); let sq: usize = sq.parse().unwrap();
                if b.moves() == 0 { b = b.pass(); black = !black; }
                if n >= open { let mine = black == a_black; let v = val(&mut j, b); vs.push((b, mine, sq, if mine { v } else { -v }, d.parse().unwrap())); }
                b = b.play(sq); black = !black;
            }
            let end: f32 = g[2].parse().unwrap(); for k in (0..vs.len()).rev() { if vs[k].3.is_nan() { vs[k].3 = if k + 1 < vs.len() { vs[k + 1].3 } else { end }; } }
            let mut drops: Vec<(f32, usize)> = (0..vs.len()).filter(|&k| vs[k].1).map(|k| (vs[k].3 - if k + 1 < vs.len() { vs[k + 1].3 } else { end }, k)).collect();
            drops.sort_by(|x, y| y.0.partial_cmp(&x.0).unwrap());
            let theirs: f32 = (0..vs.len()).filter(|&k| !vs[k].1).map(|k| (if k + 1 < vs.len() { vs[k + 1].3 } else { end }) - vs[k].3).filter(|x| *x > 0.0).sum();
            let mut out = format!("{} {} {} open {:+.1} given {:+.1}", g[0], if a_black { "black" } else { "white" }, g[2], vs[0].3, theirs);
            for &(d, k) in drops.iter().take(3) { if d < 1.5 { continue; }
                let (b, _, sq, v, dep) = vs[k]; let mut why = "eval";
                for t in [5.0, 20.0] { me.clear_tt(); let r = me.search_root(b.p, b.o, true, false, &par(100.0 * t, 16)); if r.mv as usize == sq { continue; }
                    let c = -val(&mut j, b.play(r.mv as usize)); if c - (v - d) >= d * 0.6 { why = "deep"; break; } }
                out += &format!(" | {}: {:+.1} > {:+.1} {} d{} {}", b.empties(), v, v - d, sq_name(sq), dep, why); }
            println!("{}", out);
        }
    }); } });
}
