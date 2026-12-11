// Native self-play for the convolutional net (training data and gating), on the same engine as the web AI.
//
//   selfplay gen  NET OUT.bin2 GAMES SEED FULL FAST PFULL [OLD_NET ...]
//     plays GAMES games of NET against itself (a share LEAGUE of them against a random OLD_NET) and
//     appends one record per fully searched move of NET to OUT.bin2 (format below).
//     Playout cap randomization: a move gets FULL playouts with root noise with probability PFULL
//     and is recorded; otherwise FAST playouts, no noise, not recorded.
//   selfplay gate NET_A NET_B GAMES SEED NODES
//     A against B, seats alternating, prints "RESULT score games".
//
// Record (243 bytes): feat 135 x i8 | 16 x i16 policy index (209-space, -1 = none) | 16 x f32 visit share |
//   f32 value target (player 0's view) | i32 game | f32 aux: final distance gap (opponent - mover) / 10, mover's view.
use quoridor_ai::*;
use std::io::Write;

struct Net { c: i32, b: i32, vh: i32, w: Vec<f32> }
fn load_net(path: &str) -> Net {
    let s = std::fs::read_to_string(path).expect("net file");
    let num = |key: &str| -> i32 {
        let i = s.find(&format!("\"{}\"", key)).expect(key) + key.len() + 2;
        let t = s[i..].trim_start_matches(|ch: char| ch == ':' || ch.is_whitespace());
        t[..t.find(|ch: char| !(ch.is_ascii_digit() || ch == '-')).unwrap()].parse().unwrap()
    };
    let i = s.find("\"w\"").unwrap(); let a = s[i..].find('[').unwrap() + i + 1; let e = s[a..].find(']').unwrap() + a;
    let w: Vec<f32> = s[a..e].split(',').map(|x| x.trim().parse::<f32>().unwrap()).collect();
    Net { c: num("c"), b: num("b"), vh: num("vh"), w }
}
fn use_net(n: &Net) {
    let p = cnn_alloc(n.c, n.b, n.vh);
    unsafe { std::ptr::copy_nonoverlapping(n.w.as_ptr(), p, n.w.len()); }
    cnn_use(1);
}

#[derive(Clone)]
struct St { h: [u8; 64], v: [u8; 64], p: [i32; 2], w: [i32; 2], turn: usize }
impl St {
    fn new() -> St { St { h: [0; 64], v: [0; 64], p: [4, 76], w: [10, 10], turn: 0 } }
    fn load(&self) {
        let io = unsafe { std::slice::from_raw_parts_mut(io_ptr(), 4096) };
        for k in 0..64 { io[k] = self.h[k] as i32; io[64 + k] = self.v[k] as i32; }
        io[128] = self.p[0]; io[129] = self.p[1]; io[130] = self.w[0]; io[131] = self.w[1]; io[132] = self.turn as i32;
        set_state();
    }
    fn apply(&mut self, m: i32) {
        if m < 100 { self.p[self.turn] = m; } else { let k = (m - 100) as usize; if k < 64 { self.h[k] = 1; } else { self.v[k - 64] = 1; } self.w[self.turn] -= 1; }
        self.turn = 1 - self.turn;
    }
    fn winner(&self) -> Option<usize> { if self.p[0] / 9 == 8 { Some(0) } else if self.p[1] / 9 == 0 { Some(1) } else { None } }
    // shortest path of player q to its goal row (pawns ignored)
    fn dist(&self, q: usize) -> i32 {
        let hb = |r: i32, c: i32| r >= 0 && r < 8 && c >= 0 && c < 8 && self.h[(r * 8 + c) as usize] != 0;
        let vb = |r: i32, c: i32| r >= 0 && r < 8 && c >= 0 && c < 8 && self.v[(r * 8 + c) as usize] != 0;
        let goal = if q == 0 { 8 } else { 0 };
        let mut d = [-1i32; 81]; let mut qu = vec![self.p[q]]; d[self.p[q] as usize] = 0; let mut i = 0;
        while i < qu.len() {
            let x = qu[i]; i += 1; let (r, c) = (x / 9, x % 9);
            if r == goal { return d[x as usize]; }
            let mut nb = |y: i32| { if d[y as usize] < 0 { d[y as usize] = d[x as usize] + 1; qu.push(y); } };
            if r < 8 && !hb(r, c) && !hb(r, c - 1) { nb(x + 9); }
            if r > 0 && !hb(r - 1, c) && !hb(r - 1, c - 1) { nb(x - 9); }
            if c < 8 && !vb(r, c) && !vb(r - 1, c) { nb(x + 1); }
            if c > 0 && !vb(r, c - 1) && !vb(r - 1, c - 1) { nb(x - 1); }
        }
        99
    }
    // feature row in the mover's frame (same as qlearn/feat.mjs)
    fn row(&self) -> [i8; 135] {
        let m = self.turn; let o = 1 - m; let fl = m == 1; let mut f = [0i8; 135];
        let cell = |q: usize| { let (r, c) = (self.p[q] / 9, self.p[q] % 9); (if fl { 8 - r } else { r }) * 9 + c };
        f[0] = m as i8; f[1] = cell(m) as i8; f[2] = cell(o) as i8; f[3] = self.w[m] as i8; f[4] = self.w[o] as i8;
        f[5] = self.dist(m).min(99) as i8; f[6] = self.dist(o).min(99) as i8;
        for r in 0..8 { for c in 0..8 { let rr = if fl { 7 - r } else { r }; f[7 + rr * 8 + c] = self.h[r * 8 + c] as i8; f[71 + rr * 8 + c] = self.v[r * 8 + c] as i8; } }
        f
    }
}
fn pidx(code: i32, pl: usize) -> i16 {
    if code < 100 { let (r, c) = (code / 9, code % 9); return (128 + (if pl == 1 { 8 - r } else { r }) * 9 + c) as i16; }
    let key = code - 100; let (o, r, c) = (key >> 6, (key & 63) >> 3, key & 7);
    (o * 64 + (if pl == 1 { 7 - r } else { r }) * 8 + c) as i16
}
struct Rng(u64);
impl Rng { fn f(&mut self) -> f64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; (self.0 >> 11) as f64 / (1u64 << 53) as f64 } }

// MCTS from st: (best move or -1 when the root is a settled race, root value for the mover, visits)
fn search(st: &St, nodes: i32, eps: f64, seed: f64) -> (i32, f64, Vec<(i32, i32)>) {
    st.load();
    mcts_noise(0.3, eps, seed);
    begin(1e18);
    let m = mcts_run(nodes, 1.5, 32, 0.2);
    let io = unsafe { std::slice::from_raw_parts(io_ptr(), 4096) };
    let n = if m >= 0 { io[0] as usize } else { 0 };
    let vis = (0..n).map(|j| (io[1 + 2 * j], io[2 + 2 * j])).collect();
    (m, mcts_rootq(), vis)
}
// the root's legal pawn steps (for random openings)
fn steps(st: &St) -> Vec<i32> { let (_, _, v) = search(st, 1, 0.0, 0.0); v.into_iter().map(|x| x.0).filter(|&m| m < 100).collect() }

fn main() {
    init();
    let a: Vec<String> = std::env::args().collect();
    let mode = a[1].as_str();
    if mode == "bench" {
        let net = load_net(&a[2]); use_net(&net);
        let t0 = std::time::Instant::now(); let mut n = 0.0;
        for _ in 0..5 { let st = St::new(); search(&st, 2000, 0.0, 0.0); n += nodes(); }
        let dt = t0.elapsed().as_secs_f64();
        let t1 = std::time::Instant::now(); let k = 300; for _ in 0..k { cnn_debug(); }

        println!("playouts/s {:.0}  cnn evals/s {:.0}", n / dt, k as f64 / t1.elapsed().as_secs_f64());
        return;
    }
    if mode == "gate" {
        let (na, nb) = (load_net(&a[2]), load_net(&a[3]));
        let (games, seed, nodes): (usize, u64, i32) = (a[4].parse().unwrap(), a[5].parse().unwrap(), a[6].parse().unwrap());
        let mut rng = Rng(seed * 2654435761 + 7); let mut score = 0.0;
        for g in 0..games {
            let aseat = g % 2; let mut st = St::new(); let mut ply = 0;
            let open = 2 + (g / 2) % 3;
            use_net(&na);
            let mut result: Option<usize> = None;
            while ply < 200 {
                if let Some(w) = st.winner() { result = Some(w); break; }
                if ply < open { let s = steps(&st); let m = s[(rng.f() * s.len() as f64) as usize]; st.apply(m); ply += 1; continue; }
                use_net(if st.turn == aseat { &na } else { &nb });
                let (m, q, _) = search(&st, nodes, 0.0, 0.0);
                if m < 0 { result = Some(if q > 0.0 { st.turn } else { 1 - st.turn }); break; }
                st.apply(m); ply += 1;
            }
            score += match result { Some(w) if w == aseat => 1.0, Some(_) => 0.0, None => 0.5 };
        }
        println!("RESULT {} {}", score, games);
        return;
    }
    // gen
    let net = load_net(&a[2]); let out = &a[3];
    let (games, seed, full, fast, pfull): (usize, u64, i32, i32, f64) = (a[4].parse().unwrap(), a[5].parse().unwrap(), a[6].parse().unwrap(), a[7].parse().unwrap(), a[8].parse().unwrap());
    let olds: Vec<Net> = a[9..].iter().map(|p| load_net(p)).collect();
    let league: f64 = std::env::var("LEAGUE").ok().and_then(|x| x.parse().ok()).unwrap_or(0.2);
    let mut rng = Rng(seed * 2654435761 + 12345);
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(out).unwrap();
    let (mut nrec, mut nply) = (0usize, 0usize);
    for g in 0..games {
        let gid = (seed as i32) * 100000 + g as i32;
        // a share of the games: one seat is an older net (its moves are not recorded)
        let old = if !olds.is_empty() && rng.f() < league { Some(((rng.f() * olds.len() as f64) as usize, if rng.f() < 0.5 { 0 } else { 1 })) } else { None };
        let mut st = St::new(); let mut ply = 0;
        let open = (rng.f() * 3.0) as usize;
        let tp = if rng.f() < 0.4 { 30 } else { 16 };
        let mut recs: Vec<([i8; 135], Vec<(i16, f32)>, f64, usize)> = Vec::new();
        let mut result: Option<usize> = None;
        let mut cur_old = None::<usize>; use_net(&net);
        while ply < 200 {
            if let Some(w) = st.winner() { result = Some(w); break; }
            if ply < open { let s = steps(&st); let m = s[(rng.f() * s.len() as f64) as usize]; st.apply(m); ply += 1; continue; }
            let pl = st.turn;
            let by_old = matches!(old, Some((_, seat)) if seat == pl);
            let want = if by_old { old.map(|o| o.0) } else { None };
            if want != cur_old { match want { Some(i) => use_net(&olds[i]), None => use_net(&net) } cur_old = want; }
            let is_full = by_old || rng.f() < pfull;
            let (m, q, vis) = if is_full { search(&st, full, if by_old { 0.0 } else { 0.25 }, (rng.f() * 1e9) as f64 + 1.0) } else { search(&st, fast, 0.0, 0.0) };
            if m < 0 { result = Some(if q > 0.0 { pl } else { 1 - pl }); break; }
            let tot: i32 = vis.iter().map(|x| x.1).sum();
            if is_full && !by_old && tot > 0 {
                let mut top = vis.clone(); top.sort_by(|x, y| y.1.cmp(&x.1)); top.truncate(16);
                recs.push((st.row(), top.iter().map(|&(c, n)| (pidx(c, pl), n as f32 / tot as f32)).collect(), q, pl));
            }
            let mut mv = m;
            if ply < tp + open && tot > 0 {
                let mut r = rng.f() * tot as f64;
                for &(c, n) in vis.iter() { r -= n as f64; if r <= 0.0 { mv = c; break; } }
            }
            st.apply(mv); ply += 1;
        }
        let gap = |q: usize| (st.dist(1 - q) - st.dist(q)).clamp(-20, 20) as f32 / 10.0;
        let mut buf: Vec<u8> = Vec::with_capacity(recs.len() * 243);
        for (row, pol, q, pl) in recs.iter() {
            for &x in row.iter() { buf.push(x as u8); }
            for j in 0..16 { let i = if j < pol.len() { pol[j].0 } else { -1 }; buf.extend_from_slice(&i.to_le_bytes()); }
            for j in 0..16 { let p = if j < pol.len() { pol[j].1 } else { 0.0 }; buf.extend_from_slice(&p.to_le_bytes()); }
            let z = match result { None => 0.0, Some(w) if w == *pl => 1.0, Some(_) => -1.0 };
            let vt = (0.5 * z + 0.5 * q) as f32;
            buf.extend_from_slice(&(if *pl == 0 { vt } else { -vt }).to_le_bytes());
            buf.extend_from_slice(&gid.to_le_bytes());
            let aux = if result.is_some() { gap(*pl) } else { 0.0 };
            buf.extend_from_slice(&aux.to_le_bytes());
        }
        f.write_all(&buf).unwrap();
        nrec += recs.len(); nply += ply;
    }
    eprintln!("done games {} records {} avg plies {:.1}", games, nrec, nply as f64 / games.max(1) as f64);
}
