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
// the same under the other pass rules, by the letter of the rule
fn naive_rule(b: Board, passed: bool, rule: u8) -> i32 {
    let fin = |b: &Board| { let (pc, oc) = (b.p.count_ones() as i32, b.o.count_ones() as i32); let e = 64 - pc - oc; if pc > oc { pc - oc + e } else if pc < oc { pc - oc - e } else { 0 } };
    if b.empties() == 0 { return fin(&b); }
    let mut m = b.moves(); let mut best = -100;
    if m == 0 && rule == NONE { return -64; }
    if rule == FREE || m == 0 { best = if passed { fin(&b) } else { -naive_rule(b.pass(), true, rule) }; }
    while m != 0 { let sq = m.trailing_zeros() as usize; m &= m - 1; best = best.max(-naive_rule(b.play(sq), false, rule)); }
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
    for rule in [FORCED, FREE, NONE] {
        s.set_rule(rule); let mut bad = 0;
        let mut p = Params { time_ms: 1e9, max_depth: 60, exact: 20, wld: 20, noise: 0, ponder: false, variety: 0 };
        for i in 0..150 {
            let b = random_position(&mut rng, 7); let passed = rule == FREE && i % 2 == 1;
            s.stop = false; s.clear_tt(); if b.moves() == 0 { continue; }
            let w = naive_rule(b, passed, rule);
            p.exact = 20; let r = s.search_root(b.p, b.o, true, passed, &p);
            let single = r.nodes == 1;
            // the midgame search to the very end must say the same as the solver
            s.stop = false; s.clear_tt(); let f = s.ev.l.feat(b.p, b.o); let v = s.mid(b, &f, true, 30, -INF, INF, passed);
            p.exact = 0; s.clear_tt(); let q = s.search_root(b.p, b.o, true, passed, &p);
            if (!single && (r.score != w || q.score.signum() != w.signum())) || v != w * reversi_ai::eval::SCALE { bad += 1; println!("rule {} MISMATCH solve {} mid {} naive {}", rule, r.score, v, w); }
        }
        println!("rule {} vs brute force (7 empties): {} mismatches of 150", rule, bad);
    }
    s.set_rule(FORCED);
    if let Ok(f) = std::env::var("WEIGHTS") { assert!(s.ev.load(&std::fs::read(f).unwrap())); }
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
