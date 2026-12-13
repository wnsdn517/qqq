// Native self-play for the convolutional net (training data and gating), on the same engine as the web AI.
//
//   selfplay gen  NET OUT.bin2 GAMES SEED FULL FAST PFULL [OLD_NET ...]
//     plays GAMES games of NET against itself (a share LEAGUE of them against a random OLD_NET) and
//     appends one record per fully searched move of NET to OUT.bin2 (format below).
//     Playout cap randomization: a move gets FULL playouts with root noise with probability PFULL
//     and is recorded; otherwise FAST playouts, no noise, not recorded.
//     Start diversity (env): OPEN=max random pawn plies (6); PRE=share of games that start with 1-2 random walls
//     already on the board for each side (0.3); HANDI=share where one side starts 1-3 walls short (0.2);
//     Openings: in games from the normal start, plies < OPLY (12) are searched with OFULL playouts (1600) and
//     always recorded; ONONE=share of those games with no random plies at all (0.4).
//     OWIDE=plies after those sampled by sqrt(visits) among the top 6 moves with >= OWMIN (0.03) of the best's visits (0).
//     STARTS=record file (arena RECORD lines) + PSTART=share of games that start from a random point of one (0.2).
//   selfplay rescore NET OUT.bin2 RECORDS FULL SEED
//     the games in RECORDS (arena RECORD lines: new_seat result moves...), e.g. against Sugiyama's AI: every
//     position searched by NET (FULL playouts, no noise) and recorded, value target from the real result.
//   selfplay bookpos NET IN OUT NODES
//     opening book step: every line of IN (a move list, possibly empty) searched with NODES playouts;
//     OUT gets "moves<TAB>root value<TAB>move:share,..." (the 6 most visited moves)
//   selfplay lines NET OUT GAMES SEED NODES PLIES
//     opening lines for the teacher data: GAMES lines of PLIES moves, each move the most visited of a NODES-playout
//     search, or (35%) drawn from its visit distribution, one line per game in arena notation
//   selfplay teach IN OUT SEED
//     teacher records: IN lines "moves<TAB>value (side to move)<TAB>move:prob,..." -> 243-byte records
//     (policy = the teacher's move shares, value = its value, aux none)
//   selfplay mine NET IN OUT.bin2 OUT_STARTS SEED FAST MID DEEP THR
//     weakness search: positions of the lines in IN (every second ply from ply 4; arena RECORD lines or plain move
//     lists) searched with FAST and MID playouts; where those disagree (value by THR/2 or another best move) a DEEP
//     search; where DEEP disagrees with FAST (value by THR or another best move with a clear share) the position is
//     a blind spot: a record with the deep search's policy and value goes to OUT.bin2, its line to OUT_STARTS
//   selfplay blind NET IN OUT DEEP [STEP]
//     model blind spots: every STEP-th position (2) of the lines in IN from ply 4, the net alone (its value, its
//     priors over the search's candidates) next to a DEEP-playout search; OUT gets one tab line a position:
//     line ply mover ours walls_me walls_op dist_me dist_op played net_top deep_best deep_share prior_best rank_best
//     n_cand prior_played v_net q_deep trap_plies trap_move   (rank 0 = the deep best is not a candidate; ours = the
//     mover is the RECORD line's new seat; trap = forced win the trap search finds in 9 plies, else 0 -)
//   selfplay gate NET_A NET_B GAMES SEED NODES
//     A against B, seats alternating, prints "RESULT score games".
//
// Record (243 bytes): feat 135 x i8 | 16 x i16 policy index (209-space, -1 = none) | 16 x f32 visit share |
//   f32 value target (player 0's view) | i32 game | f32 aux: final distance gap (opponent - mover) / 10, mover's view.
use quoridor_ai::*;
use std::io::Write;

// att / ah / aw: self-attention (train-col.py ATT): blocks it follows as a bit mask, heads, its weights flattened
struct Net { cin: i32, c: i32, b: i32, vh: i32, w: Vec<f32>, att: i32, ah: i32, aw: Vec<f32> }
fn load_net(path: &str) -> Net {
    let s = std::fs::read_to_string(path).expect("net file");
    let num = |key: &str| -> i32 {
        let i = s.find(&format!("\"{}\"", key)).expect(key) + key.len() + 2;
        let t = s[i..].trim_start_matches(|ch: char| ch == ':' || ch.is_whitespace());
        t[..t.find(|ch: char| !(ch.is_ascii_digit() || ch == '-')).unwrap()].parse().unwrap()
    };
    let i = s.find("\"w\"").unwrap(); let a = s[i..].find('[').unwrap() + i + 1; let e = s[a..].find(']').unwrap() + a;
    let w: Vec<f32> = s[a..e].split(',').map(|x| x.trim().parse::<f32>().unwrap()).collect();
    // a nested JSON array after key, flattened in order (the attention weights: [[pos, q kernel, q bias, ...], ...])
    let flat = |key: &str| -> Vec<f32> {
        let Some(i) = s.find(&format!("\"{}\"", key)) else { return Vec::new() };
        let a = s[i..].find('[').unwrap() + i; let (mut d, mut e) = (0i32, a);
        for (k, ch) in s[a..].char_indices() { if ch == '[' { d += 1 } else if ch == ']' { d -= 1; if d == 0 { e = a + k; break; } } }
        s[a..=e].split(|ch: char| ch == '[' || ch == ']' || ch == ',' || ch.is_whitespace()).filter(|t| !t.is_empty()).map(|t| t.parse::<f32>().unwrap()).collect()
    };
    let att = flat("att").iter().fold(0i32, |m, &k| m | (1 << (k as i32 - 1)));
    Net { cin: if s.contains("\"cin\"") { num("cin") } else { 10 }, c: num("c"), b: num("b"), vh: num("vh"), w, att,
          ah: if att != 0 { num("ah") } else { 1 }, aw: if att != 0 { flat("aw") } else { Vec::new() } }
}
fn use_net(n: &Net) {
    let p = cnn_alloc(n.c, n.b, n.vh, n.cin);
    unsafe { std::ptr::copy_nonoverlapping(n.w.as_ptr(), p, n.w.len()); }
    if n.att != 0 { let q = cnn_att(n.att, n.ah); unsafe { std::ptr::copy_nonoverlapping(n.aw.as_ptr(), q, n.aw.len()); } }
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
    // wall key (o * 64 + r * 8 + c) can go on the board: no overlap or crossing, nobody cut off
    fn wall_legal(&self, key: usize) -> bool {
        let (o, r, c) = (key / 64, (key % 64) / 8, key % 8); let (h, v) = (&self.h, &self.v);
        let ok = if o == 0 { !(h[r * 8 + c] != 0 || (c > 0 && h[r * 8 + c - 1] != 0) || (c < 7 && h[r * 8 + c + 1] != 0) || v[r * 8 + c] != 0) }
                 else { !(v[r * 8 + c] != 0 || (r > 0 && v[(r - 1) * 8 + c] != 0) || (r < 7 && v[(r + 1) * 8 + c] != 0) || h[r * 8 + c] != 0) };
        if !ok { return false; }
        let mut t = self.clone(); if o == 0 { t.h[r * 8 + c] = 1; } else { t.v[r * 8 + c] = 1; }
        t.dist(0) < 99 && t.dist(1) < 99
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
// arena notation (e2, e5h, c4v; row 1 = player 0's home row) to the engine's move code
fn code_of(t: &str) -> i32 {
    let b = t.as_bytes(); let c = (b[0] - b'a') as i32;
    let last = *b.last().unwrap(); let wall = last == b'h' || last == b'v';
    let r: i32 = t[1..if wall { t.len() - 1 } else { t.len() }].parse::<i32>().unwrap() - 1;
    if wall { 100 + if last == b'v' { 64 } else { 0 } + r * 8 + c } else { r * 9 + c }
}
fn name_of(m: i32) -> String {
    const C: &[u8] = b"abcdefghi";
    if m < 100 { format!("{}{}", C[(m % 9) as usize] as char, m / 9 + 1) }
    else { let k = m - 100; format!("{}{}{}", C[(k & 7) as usize] as char, ((k & 63) >> 3) + 1, if k >= 64 { 'v' } else { 'h' }) }
}
fn env_f(k: &str, d: f64) -> f64 { std::env::var(k).ok().and_then(|x| x.parse().ok()).unwrap_or(d) }
struct Rng(u64);
impl Rng { fn f(&mut self) -> f64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; (self.0 >> 11) as f64 / (1u64 << 53) as f64 } }

// MCTS from st: (best move or -1 when the root is a settled race, root value for the mover, visits)
// the keys of the positions of the game being played (gen sets it): the search avoids a third repetition
thread_local! { static HIST: std::cell::RefCell<Vec<u64>> = std::cell::RefCell::new(Vec::new()); }
fn search(st: &St, nodes: i32, eps: f64, seed: f64) -> (i32, f64, Vec<(i32, i32)>) {
    st.load();
    HIST.with(|h| { let h = h.borrow(); let io = unsafe { std::slice::from_raw_parts_mut(io_ptr(), 4096) }; let n = h.len().min(2030);
        io[23] = n as i32; for (i, &k) in h[h.len() - n..].iter().enumerate() { io[24 + 2 * i] = (k >> 32) as i32; io[25 + 2 * i] = k as u32 as i32; } });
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

fn tp_of(st: &St) -> Tp {
    let (mut hw, mut vw) = (0u64, 0u64);
    for k in 0..64 { if st.h[k] != 0 { hw |= 1 << k; } if st.v[k] != 0 { vw |= 1 << k; } }
    Tp { hw, vw, p: [st.p[0] as u8, st.p[1] as u8], w: [st.w[0] as i8, st.w[1] as i8], turn: st.turn as u8 }
}
/// a forced win for the side to move by the trap search within max_depth plies: (plies, first move code)
fn find_trap(st: &St, max_depth: u8, limit: u64) -> Option<(u8, i32)> { trap_search(&tp_of(st), max_depth, limit) }

fn main() {
    init(); if let Ok(x) = std::env::var("EVC") { evc_set(x.parse().unwrap_or(0)); }
    if std::env::var("LOCKTERM").map(|x| x == "0").unwrap_or(false) { lock_term_set(0); }   // LOCKTERM=0: no lock-settled races in MCTS
    let a: Vec<String> = std::env::args().collect();
    let mode = a[1].as_str();
    // feat IN OUT: the wall-effect planes (256 bytes) of every 135-byte row at the head of IN's records
    // (record size REC, default 243), for the training script
    if mode == "feat" {
        let rec: usize = std::env::var("REC").ok().and_then(|x| x.parse().ok()).unwrap_or(243);
        let data = std::fs::read(&a[2]).unwrap(); let mut out = Vec::with_capacity(data.len() / rec * 256);
        for r in data.chunks_exact(rec) { let f: Vec<i8> = r[..135].iter().map(|&b| b as i8).collect(); out.extend_from_slice(&row_wall_gains(&f)); }
        std::fs::write(&a[3], out).unwrap();
        return;
    }
    // extra IN OUT: the candidate feature planes (row_extra: EXTRA_PLANES x 81 i8) of every row of IN (record size REC)
    if mode == "extra" {
        let rec: usize = std::env::var("REC").ok().and_then(|x| x.parse().ok()).unwrap_or(243);
        let data = std::fs::read(&a[2]).unwrap(); let mut out: Vec<u8> = Vec::with_capacity(data.len() / rec * EXTRA_PLANES * 81);
        for r in data.chunks_exact(rec) { let f: Vec<i8> = r[..135].iter().map(|&b| b as i8).collect(); out.extend(row_extra(&f, std::env::var("XBC").is_ok()).iter().map(|&x| x as u8)); }
        std::fs::write(&a[3], out).unwrap();
        return;
    }
    // benchp NET LINES: per position of LINES (move lists), the time of a whole net evaluation and of its input planes
    if mode == "benchp" {
        let net = load_net(&a[2]); use_net(&net);
        let (mut te, mut tp, mut n) = (0.0, 0.0, 0);
        for line in std::fs::read_to_string(&a[3]).unwrap().lines() {
            let mut st = St::new(); for t in line.split_whitespace() { st.apply(code_of(t)); } st.load();
            let t0 = std::time::Instant::now(); for _ in 0..100 { cnn_debug(); } te += t0.elapsed().as_secs_f64();
            let t1 = std::time::Instant::now(); for _ in 0..100 { cnn_planes_once(); } tp += t1.elapsed().as_secs_f64(); n += 100;
        }
        println!("{} evals: {:.1} us per eval, of which input planes {:.1} us", n, te / n as f64 * 1e6, tp / n as f64 * 1e6);
        // the cache: hits among the expansions of a 2000-playout search of each position
        evc_stats(); let t2 = std::time::Instant::now(); let mut pl = 0.0;
        for line in std::fs::read_to_string(&a[3]).unwrap().lines() {
            let mut st = St::new(); for t in line.split_whitespace() { st.apply(code_of(t)); } search(&st, 2000, 0.0, 0.0); pl += nodes(); }
        let x = evc_stats(); let (h, m) = ((x / 1e9).floor(), x % 1e9);
        println!("2000-playout searches: cache hits {} of {} expansions ({:.1}%), {:.0} playouts/s", h, h + m, h / (h + m) * 100.0, pl / t2.elapsed().as_secs_f64());
        return;
    }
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
        // openings: 4-8 plies drawn from a 64-playout search of B, a move by sqrt(visits) (walls too), each opening
        // played by both seats (games 2k, 2k+1) and drawn again when it repeats one of this run
        let mut seen: std::collections::HashSet<Vec<i32>> = std::collections::HashSet::new(); let mut opening: Vec<i32> = Vec::new();
        let gopen = std::env::var("GATE_OPEN").map(|x| x != "0").unwrap_or(true);
        for g in 0..games {
            let aseat = g % 2; let mut st = St::new(); let mut ply = 0; let mut hist: Vec<i32> = Vec::new();
            let open = 2 + (g / 2) % 3;
            if gopen && g % 2 == 0 {
                use_net(&nb);
                for _ in 0..50 {
                    let mut s0 = St::new(); let mut o: Vec<i32> = Vec::new(); let k = 4 + (rng.f() * 5.0) as usize;
                    for _ in 0..k {
                        if s0.winner().is_some() { break; }
                        let (_, _, vis) = search(&s0, 64, 0.5, 1.0 + (rng.f() * 1e9).floor());   // root noise: the bare net plays the same few lines
                        let tot: f64 = vis.iter().map(|x| (x.1 as f64).sqrt()).sum(); if tot <= 0.0 { break; }
                        let mut r = rng.f() * tot; let mut mv = vis[0].0;
                        for &(c, n) in &vis { r -= (n as f64).sqrt(); if r < 0.0 { mv = c; break; } }
                        s0.apply(mv); o.push(mv);
                    }
                    let fresh = seen.insert(o.clone()); opening = o; if fresh { break; }
                }
            }
            use_net(&na);
            let mut result: Option<usize> = None;
            while ply < 200 {
                if let Some(w) = st.winner() { result = Some(w); break; }
                if gopen && ply < opening.len() { let m = opening[ply]; st.apply(m); hist.push(m); ply += 1; continue; }
                if !gopen && ply < open { let s = steps(&st); let m = s[(rng.f() * s.len() as f64) as usize]; st.apply(m); hist.push(m); ply += 1; continue; }
                use_net(if st.turn == aseat { &na } else { &nb });
                // NODES_A: A's playouts when they differ from B's (search-scaling checks)
                let na_nodes: i32 = std::env::var("NODES_A").ok().and_then(|x| x.parse().ok()).unwrap_or(nodes);
                let (m, q, _) = search(&st, if st.turn == aseat { na_nodes } else { nodes }, 0.0, 0.0);
                if m < 0 { result = Some(if q > 0.0 { st.turn } else { 1 - st.turn }); break; }
                st.apply(m); hist.push(m); ply += 1;
            }
            score += match result { Some(w) if w == aseat => 1.0, Some(_) => 0.0, None => 0.5 };
            if std::env::var("GATE_LOG").is_ok() { eprintln!("GAME {} {} {}", aseat, match result { Some(w) if w == aseat => "1", Some(_) => "0", None => "0.5" }, hist.iter().map(|&m| name_of(m)).collect::<Vec<_>>().join(" ")); }
        }
        println!("RESULT {} {}", score, games);
        return;
    }
    if mode == "bookpos" {
        let net = load_net(&a[2]); use_net(&net); let nodes: i32 = a[5].parse().unwrap(); let mut out = String::new();
        for line in std::fs::read_to_string(&a[3]).unwrap().lines() {
            let mut st = St::new(); for t in line.split_whitespace() { st.apply(code_of(t)); }
            if st.winner().is_some() { continue; }
            let (m, q, vis) = search(&st, nodes, 0.0, 0.0);
            let tot: i32 = vis.iter().map(|x| x.1).sum(); if m < 0 || tot == 0 { continue; }
            let mut top = vis.clone(); top.sort_by(|x, y| y.1.cmp(&x.1)); top.truncate(6);
            let l: Vec<String> = top.iter().map(|&(c, n)| format!("{}:{:.3}", name_of(c), n as f64 / tot as f64)).collect();
            out += &format!("{}\t{:.3}\t{}\n", line.trim(), q, l.join(","));
        }
        std::fs::write(&a[4], out).unwrap();
        return;
    }
    if mode == "lines" {
        let net = load_net(&a[2]); use_net(&net);
        let (games, seed, nodes, plies): (usize, u64, i32, usize) = (a[4].parse().unwrap(), a[5].parse().unwrap(), a[6].parse().unwrap(), a[7].parse().unwrap());
        let mut rng = Rng(seed * 2654435761 + 99); let mut out = String::new();
        for _ in 0..games {
            let mut st = St::new(); let mut mv: Vec<String> = Vec::new();
            while mv.len() < plies && st.winner().is_none() {
                let (m, _, vis) = search(&st, nodes, 0.25, (rng.f() * 1e9) + 1.0);
                let tot: i32 = vis.iter().map(|x| x.1).sum(); if m < 0 || tot == 0 { break; }
                // a third of the moves drawn from the visits, the rest the most visited (plausible but varied lines)
                let mut pick = m;
                if rng.f() < 0.35 { let mut r = rng.f() * tot as f64; for &(c, n) in vis.iter() { r -= n as f64; if r <= 0.0 { pick = c; break; } } }
                st.apply(pick); mv.push(name_of(pick));
            }
            out += &mv.join(" "); out += "\n";
        }
        std::fs::write(&a[3], out).unwrap();
        return;
    }
    // traps IN OUT MAXD LIMIT: in recorded games (arena RECORD lines), positions where the side to move loses the
    // pure race but the trap search finds a forced win; OUT: line, ply, mover, plies, trap move, played move,
    // the game's winner (and, with VERIFY=n, the net's n-playout root value there)
    if mode == "traps" {
        let (maxd, limit): (u8, u64) = (a[4].parse().unwrap(), a[5].parse().unwrap());
        let verify: i32 = std::env::var("VERIFY").ok().and_then(|x| x.parse().ok()).unwrap_or(0);
        if verify > 0 { let net = load_net(&std::env::var("NET").unwrap()); use_net(&net); }
        let (mut out, mut scanned, mut found, mut missed, mut missed_lost) = (String::new(), 0, 0, 0, 0);
        for (li, line) in std::fs::read_to_string(&a[2]).unwrap().lines().enumerate() {
            let tk: Vec<&str> = line.split_whitespace().collect(); if tk.len() < 6 { continue; }
            let (seat, res): (usize, f64) = (tk[0].parse().unwrap(), tk[1].parse().unwrap());
            let winner = if res > 0.75 { Some(seat) } else if res < 0.25 { Some(1 - seat) } else { None };
            let mut st = St::new();
            for (k, t) in tk[2..].iter().enumerate() {
                if st.winner().is_some() { break; }
                let pl = st.turn;
                if k >= 4 && st.w[pl] > 0 && st.dist(pl) > st.dist(1 - pl) {
                    scanned += 1;
                    let t0 = std::time::Instant::now();
                    if let Some((d, m)) = find_trap(&st, maxd, limit) {
                        found += 1; let played = code_of(t); let miss = played != m;
                        if miss { missed += 1; if winner == Some(1 - pl) { missed_lost += 1; } }
                        let q = if verify > 0 { let mut s2 = st.clone(); s2.apply(m); -search(&s2, verify, 0.0, 0.0).1 } else { f64::NAN };
                        out += &format!("{} {} {} {} {} {} {} {:.2} {}ms\n", li, k, pl, d, name_of(m), t, match winner { Some(w) => w.to_string(), None => "-".into() }, q, t0.elapsed().as_millis());
                    }
                }
                st.apply(code_of(t));
            }
        }
        std::fs::write(&a[3], out).unwrap();
        println!("traps: race-losing positions {} forced trap wins {} missed {} (mover then lost {})", scanned, found, missed, missed_lost);
        return;
    }
    // trapcheck NET IN NODES DEPTH LIMIT: per move-list line, the MCTS move and what trap_pick makes of it
    // parity NET LINES OUT.feat: the engine's value and policy arg-max per move-list line (stdout), the rows to OUT
    // (train-cnn.py CHECK=OUT prints the Keras side for comparison)
    if mode == "parity" {
        let net = load_net(&a[2]); use_net(&net); let mut out = Vec::new();
        for line in std::fs::read_to_string(&a[3]).unwrap().lines() {
            let mut st = St::new(); for t in line.split_whitespace() { st.apply(code_of(t)); }
            st.load(); let v = cnn_debug(); let io = unsafe { std::slice::from_raw_parts(io_ptr(), 243) };
            let (mut bi, mut bv) = (0, i32::MIN); for i in 0..243 { if io[i] > bv { bv = io[i]; bi = i; } }
            println!("{:.5} {}", v, bi); for &x in st.row().iter() { out.push(x as u8); }
        }
        std::fs::write(&a[4], out).unwrap();
        return;
    }
    // serve NET: one engine kept running for a driver (tools/quorim-play.mjs), a request per stdin line:
    //   s NODES SEED | moves      -> v ROOTQ mv:visits,...   (SEED != 0: root noise eps 0.1 with that seed)
    //   t DEPTH LIMIT MS c1,c2,.. | moves -> t MOVE KIND REJECTED   (trap check over the given candidates)
    if mode == "serve" {
        use std::io::BufRead;
        let net = load_net(&a[2]); use_net(&net);
        let out = std::io::stdout(); let mut o = out.lock();
        writeln!(o, "ready").unwrap(); o.flush().unwrap();
        for line in std::io::stdin().lock().lines() {
            let line = line.unwrap(); let (head, mv) = line.split_once('|').unwrap_or((&line, ""));
            let h: Vec<&str> = head.split_whitespace().collect(); if h.is_empty() { continue; }
            let mut st = St::new(); for t in mv.split_whitespace() { st.apply(code_of(t)); }
            match h[0] {
                "s" => {
                    let (nodes, seed): (i32, f64) = (h[1].parse().unwrap(), h[2].parse().unwrap());
                    let (_, q, vis) = search(&st, nodes, if seed != 0.0 { 0.1 } else { 0.0 }, seed);
                    let v: Vec<String> = vis.iter().map(|&(m, n)| format!("{}:{}", name_of(m), n)).collect();
                    writeln!(o, "v {:.4} {}", q, v.join(",")).unwrap();
                }
                "l" => { st.load(); let x = lock_info(); writeln!(o, "l {} {} {} {}", x & 1, (x >> 1) & 1, (x >> 2) & 127, (x >> 9) & 127).unwrap(); }
                "t" => {
                    let (d, l, ms): (i32, i32, f64) = (h[1].parse().unwrap(), h[2].parse().unwrap(), h[3].parse().unwrap());
                    let cand: Vec<i32> = h[4].split(',').map(code_of).collect();
                    st.load(); trap_time_set(ms);
                    let m = trap_pick_list(cand[0], &cand, d, l); let i = trap_info();
                    writeln!(o, "t {} {} {}", name_of(m), i / 100, i % 100).unwrap();
                }
                "q" => break,
                _ => writeln!(o, "? {}", line).unwrap(),
            }
            o.flush().unwrap();
        }
        return;
    }
    if mode == "trapcheck" {
        let net = load_net(&a[2]); use_net(&net); let (nodes, d, l): (i32, i32, i32) = (a[4].parse().unwrap(), a[5].parse().unwrap(), a[6].parse().unwrap());
        for line in std::fs::read_to_string(&a[3]).unwrap().lines() {
            let mut st = St::new(); for t in line.split_whitespace() { st.apply(code_of(t)); }
            let (m, q, _) = search(&st, nodes, 0.0, 0.0); let t0 = std::time::Instant::now();
            let tm = trap_pick(m, d, l, 4); let i = trap_info();
            let nm = |x: i32| if x < 0 { "-".to_string() } else { name_of(x) };
            println!("{:3} mcts {:5} q {:+.2} trap {:5} kind {} rejected {} {}ms", line.split_whitespace().count(), nm(m), q, nm(tm), i / 100, i % 100, t0.elapsed().as_millis());
        }
        return;
    }
    if mode == "blind" {
        let net = load_net(&a[2]); use_net(&net);
        let deep: i32 = a[5].parse().unwrap(); let stp: usize = a.get(6).and_then(|x| x.parse().ok()).unwrap_or(2);
        let mut out = String::new(); let mut n = 0;
        for (li, line) in std::fs::read_to_string(&a[3]).unwrap().lines().enumerate() {
            let tk: Vec<&str> = line.split_whitespace().collect();
            let rec = tk.len() > 1 && tk[0].chars().all(|c| c.is_ascii_digit());
            let seat: i32 = if rec { tk[0].parse().unwrap_or(-1) } else { -1 };
            let mv: Vec<&str> = if rec { tk[2..].to_vec() } else { tk.clone() };
            let mut st = St::new();
            for (k, t) in mv.iter().enumerate() {
                if st.winner().is_some() { break; }
                if k >= 4 && (k - 4) % stp == 0 {
                    // the net alone: one playout expands the root (priors), cnn_debug gives the value
                    let (m1, _, _) = search(&st, 1, 0.0, 0.0);
                    if m1 >= 0 {
                        let io = unsafe { std::slice::from_raw_parts(io_ptr(), 4096) };
                        let nc = mcts_priors() as usize;
                        let mut pri: Vec<(i32, f64)> = (0..nc).map(|j| (io[1 + 2 * j], io[2 + 2 * j] as f64 / 1e6)).collect();
                        st.load(); let vnet = cnn_debug();
                        pri.sort_by(|x, y| y.1.partial_cmp(&x.1).unwrap());
                        let (md, qd, vd) = search(&st, deep, 0.0, 0.0);
                        if md >= 0 {
                            let tot: i32 = vd.iter().map(|x| x.1).sum(); let b = vd.iter().max_by_key(|x| x.1).copied().unwrap();
                            let rank = pri.iter().position(|x| x.0 == b.0).map(|i| i + 1).unwrap_or(0);
                            let pb = pri.iter().find(|x| x.0 == b.0).map(|x| x.1).unwrap_or(0.0);
                            let played = code_of(t); let pp = pri.iter().find(|x| x.0 == played).map(|x| x.1).unwrap_or(0.0);
                            let tr = find_trap(&st, 9, 30000);
                            let me = st.turn;
                            out += &format!("{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{:.3}\t{:.4}\t{}\t{}\t{:.4}\t{:.3}\t{:.3}\t{}\t{}\n",
                                li, k, me, (seat == me as i32) as i32, st.w[me], st.w[1 - me], st.dist(me), st.dist(1 - me), t, name_of(pri[0].0),
                                name_of(b.0), b.1 as f64 / tot.max(1) as f64, pb, rank, nc, pp, vnet, qd,
                                tr.map(|x| x.0 as i32).unwrap_or(0), tr.map(|x| name_of(x.1)).unwrap_or("-".into()));
                            n += 1;
                        }
                    }
                }
                st.apply(code_of(t));
            }
        }
        std::fs::write(&a[4], out).unwrap(); eprintln!("blind: {} positions", n);
        return;
    }
    if mode == "mine" {
        let net = load_net(&a[2]); use_net(&net);
        let seed: i32 = a[6].parse().unwrap(); let (fast, mid, deep): (i32, i32, i32) = (a[7].parse().unwrap(), a[8].parse().unwrap(), a[9].parse().unwrap());
        let thr: f64 = a[10].parse().unwrap();
        let (mut buf, mut starts, mut n, mut checked, mut deeps) = (Vec::<u8>::new(), String::new(), 0, 0, 0);
        let top_of = |vis: &Vec<(i32, i32)>| -> (i32, f64) { let tot: i32 = vis.iter().map(|x| x.1).sum(); let b = vis.iter().max_by_key(|x| x.1).copied().unwrap_or((-1, 0)); (b.0, b.1 as f64 / tot.max(1) as f64) };
        for (li, line) in std::fs::read_to_string(&a[3]).unwrap().lines().enumerate() {
            let tk: Vec<&str> = line.split_whitespace().collect();
            let mv: Vec<&str> = if tk.len() > 1 && tk[0].chars().all(|c| c.is_ascii_digit()) { tk[2..].to_vec() } else { tk.clone() };
            let mut st = St::new();
            for (k, t) in mv.iter().enumerate() {
                if st.winner().is_some() { break; }
                if k >= 4 && k % 2 == (li + seed as usize) % 2 {   // both seats: lines alternate even / odd plies
                    checked += 1;
                    let (mf, qf, vf) = search(&st, fast, 0.0, 0.0);
                    if mf >= 0 {
                        let (mm, qm, _) = search(&st, mid, 0.0, 0.0);
                        if mm >= 0 && ((qm - qf).abs() > thr / 2.0 || top_of(&vf).0 != mm) {
                            deeps += 1;
                            let (md, qd, vd) = search(&st, deep, 0.0, 0.0);
                            let (bd, sd) = top_of(&vd);
                            if md >= 0 && ((qd - qf).abs() > thr || (bd != top_of(&vf).0 && sd > 0.3)) {
                                let pl = st.turn; let tot: i32 = vd.iter().map(|x| x.1).sum();
                                let mut top = vd.clone(); top.sort_by(|x, y| y.1.cmp(&x.1)); top.truncate(16);
                                for &x in st.row().iter() { buf.push(x as u8); }
                                for j in 0..16 { let i = if j < top.len() { pidx(top[j].0, pl) } else { -1 }; buf.extend_from_slice(&i.to_le_bytes()); }
                                for j in 0..16 { let p = if j < top.len() { top[j].1 as f32 / tot as f32 } else { 0.0 }; buf.extend_from_slice(&p.to_le_bytes()); }
                                let v = qd as f32; buf.extend_from_slice(&(if pl == 0 { v } else { -v }).to_le_bytes());
                                buf.extend_from_slice(&(seed * 100000 + 70000 + (li as i32 % 30000)).to_le_bytes());
                                buf.extend_from_slice(&f32::NAN.to_le_bytes()); n += 1;
                                starts += &format!("0 0.5 {}\n", mv[..k].join(" "));
                            }
                        }
                    }
                }
                st.apply(code_of(t));
            }
        }
        std::fs::write(&a[4], buf).unwrap(); std::fs::write(&a[5], starts).unwrap();
        eprintln!("mine: checked {} deep {} blind spots {}", checked, deeps, n);
        return;
    }
    if mode == "teach" {
        let seed: i32 = a[4].parse().unwrap(); let mut buf: Vec<u8> = Vec::new(); let mut n = 0;
        for (li, line) in std::fs::read_to_string(&a[2]).unwrap().lines().enumerate() {
            let t: Vec<&str> = line.split('\t').collect(); if t.len() < 3 { continue; }
            let mut st = St::new(); for m in t[0].split_whitespace() { st.apply(code_of(m)); }
            if st.winner().is_some() { continue; }
            let v: f32 = t[1].parse().unwrap(); let pl = st.turn;
            let pol: Vec<(i16, f32)> = t[2].split(',').filter_map(|x| { let (m, p) = x.split_once(':')?; Some((pidx(code_of(m), pl), p.parse::<f32>().ok()?)) }).filter(|x| x.1 >= 0.01).take(16).collect();   // drop the teacher's smoothing dust
            if pol.is_empty() { continue; }
            for &x in st.row().iter() { buf.push(x as u8); }
            for j in 0..16 { let i = if j < pol.len() { pol[j].0 } else { -1 }; buf.extend_from_slice(&i.to_le_bytes()); }
            for j in 0..16 { let p = if j < pol.len() { pol[j].1 } else { 0.0 }; buf.extend_from_slice(&p.to_le_bytes()); }
            buf.extend_from_slice(&(if pl == 0 { v } else { -v }).to_le_bytes());
            buf.extend_from_slice(&(seed * 100000 + 80000 + (li as i32 % 20000)).to_le_bytes());
            buf.extend_from_slice(&f32::NAN.to_le_bytes()); n += 1;
        }
        std::fs::write(&a[3], buf).unwrap(); eprintln!("teacher records {}", n);
        return;
    }
    if mode == "rescore" {
        let net = load_net(&a[2]); use_net(&net); let out = &a[3];
        let (full, seed): (i32, u64) = (a[5].parse().unwrap(), a[6].parse().unwrap());
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(out).unwrap(); let mut nrec = 0;
        let last_n: usize = std::env::var("LAST").ok().and_then(|x| x.parse().ok()).unwrap_or(0);
        for (gi, line) in std::fs::read_to_string(&a[4]).unwrap().lines().enumerate() {
            let tk: Vec<&str> = line.split_whitespace().collect(); if tk.len() < 3 { continue; }
            // "SEAT vV moves": a given value target V (for the side to move at each searched position) instead of
            // the result mix, e.g. a surprise position's hindsight value
            let hv: Option<f64> = tk[1].strip_prefix('v').and_then(|x| x.parse().ok());
            let seat: usize = tk[0].parse().unwrap(); let res: f64 = if hv.is_some() { 0.5 } else { tk[1].parse().unwrap() };
            // winner from the new side's result (0.5 = no winner)
            let win: Option<usize> = if res > 0.75 { Some(seat) } else if res < 0.25 { Some(1 - seat) } else { None };
            let mut st = St::new(); let mut recs = Vec::new();
            // LAST=n: only the positions before the line's last n moves are searched (a line that leads to one
            // position of interest); 0 = every position of the line
            let skip = (tk.len() - 2).saturating_sub(last_n);
            for (i, t) in tk[2..].iter().enumerate() {
                if st.winner().is_some() { break; }
                if last_n > 0 && i < skip { st.apply(code_of(t)); continue; }
                let pl = st.turn; let (m, q, vis) = search(&st, full, 0.0, 0.0);
                let tot: i32 = vis.iter().map(|x| x.1).sum();
                if m >= 0 && tot > 0 {
                    let mut top = vis.clone(); top.sort_by(|x, y| y.1.cmp(&x.1)); top.truncate(16);
                    recs.push((st.row(), top.iter().map(|&(c, n)| (pidx(c, pl), n as f32 / tot as f32)).collect::<Vec<_>>(), q, pl));
                }
                st.apply(code_of(t));
            }
            let gid = (seed as i32) * 100000 + 90000 + gi as i32;
            let gap = |q: usize| (st.dist(1 - q) - st.dist(q)).clamp(-20, 20) as f32 / 10.0;
            let mut buf: Vec<u8> = Vec::new();
            for (row, pol, q, pl) in recs.iter() {
                for &x in row.iter() { buf.push(x as u8); }
                for j in 0..16 { let i = if j < pol.len() { pol[j].0 } else { -1 }; buf.extend_from_slice(&i.to_le_bytes()); }
                for j in 0..16 { let p = if j < pol.len() { pol[j].1 } else { 0.0 }; buf.extend_from_slice(&p.to_le_bytes()); }
                let z = match win { None => 0.0, Some(w) if w == *pl => 1.0, Some(_) => -1.0 };
                // no result (a "0 0.5" line: trap / defence / blind positions): the search value alone, not halved toward 0
                let vt = hv.unwrap_or(if win.is_some() { 0.5 * z + 0.5 * q } else { *q }) as f32;
                buf.extend_from_slice(&(if *pl == 0 { vt } else { -vt }).to_le_bytes());
                buf.extend_from_slice(&gid.to_le_bytes());
                let aux = if win.is_some() { gap(*pl) } else { f32::NAN };
                buf.extend_from_slice(&aux.to_le_bytes());
            }
            f.write_all(&buf).unwrap(); nrec += recs.len();
        }
        eprintln!("rescored records {}", nrec);
        return;
    }
    // gen
    let net = load_net(&a[2]); let out = &a[3];
    let (games, seed, full, fast, pfull): (usize, u64, i32, i32, f64) = (a[4].parse().unwrap(), a[5].parse().unwrap(), a[6].parse().unwrap(), a[7].parse().unwrap(), a[8].parse().unwrap());
    let olds: Vec<Net> = a[9..].iter().map(|p| load_net(p)).collect();
    let league: f64 = std::env::var("LEAGUE").ok().and_then(|x| x.parse().ok()).unwrap_or(0.2);
    let mut rng = Rng(seed * 2654435761 + 12345);
    let (open_max, pre, handi, pstart) = (env_f("OPEN", 6.0) as usize, env_f("PRE", 0.3), env_f("HANDI", 0.2), env_f("PSTART", 0.2));
    let (oply, ofull, onone) = (env_f("OPLY", 12.0) as usize, env_f("OFULL", 1600.0) as i32, env_f("ONONE", 0.4));
    // OWIDE: the first OWIDE plies after the random ones are sampled by sqrt(visits) among the search's top 6 moves with
    // at least OWMIN of the best one's visits (wider openings; the records keep the search's own visit targets)
    let (owide, owmin) = (env_f("OWIDE", 0.0) as usize, env_f("OWMIN", 0.03));
    // TRAP=depth: the trap search as a teacher (lib.rs trap_pick, TRAPN nodes a check): a forced trap win is played
    // and recorded as the policy target; a move the opponent has a forced trap against is skipped and dropped
    let (trapd, trapn) = (env_f("TRAP", 0.0) as i32, env_f("TRAPN", 4000.0) as i32);
    let (mut ntrap_a, mut ntrap_d) = (0usize, 0usize);
    let starts: Vec<Vec<i32>> = std::env::var("STARTS").ok().and_then(|p| std::fs::read_to_string(p).ok()).map(|s| s.lines()
        .map(|l| l.split_whitespace().skip(2).map(code_of).collect::<Vec<i32>>()).filter(|v| v.len() >= 12).collect()).unwrap_or_default();
    // OPENINGS=file (one move list a line, optionally after "SEAT RES"): a share POPEN of the games is played from the
    // end of one of these lines (opening wall fights: Standard, Shiller, Rush, mirror, gap, ...; ~/openings.py)
    let openings: Vec<Vec<i32>> = std::env::var("OPENINGS").ok().and_then(|p| std::fs::read_to_string(p).ok()).map(|s| s.lines()
        .map(|l| l.split_whitespace().filter(|t| (b'a'..=b'i').contains(&t.as_bytes()[0])).map(code_of).collect::<Vec<i32>>()).filter(|v| !v.is_empty()).collect()).unwrap_or_default();
    let popen = env_f("POPEN", 0.25);
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(out).unwrap();
    // GAMES_OUT=file: each game's moves, one line "WINNER GID moves", for a viewer; marks: * random opening step,
    // ~ sampled (exploration, not the search's pick), ! the trap search's move, o the older net's move.
    // Games set up without moves (walls placed or taken away before play) are left out.
    let mut gout = std::env::var("GAMES_OUT").ok().map(|p| std::fs::OpenOptions::new().create(true).append(true).open(p).unwrap());
    let (mut nrec, mut nply) = (0usize, 0usize);
    for g in 0..games {
        let gid = (seed as i32) * 100000 + g as i32;
        // a share of the games: one seat is an older net (its moves are not recorded)
        let old = if !olds.is_empty() && rng.f() < league { Some(((rng.f() * olds.len() as f64) as usize, if rng.f() < 0.5 { 0 } else { 1 })) } else { None };
        let mut st = St::new(); let mut ply = 0;
        let mut open = (rng.f() * (open_max + 1) as f64) as usize; let mut normal = true;
        let mut line: Vec<String> = Vec::new(); let mut line_ok = true;
        let ro = rng.f();
        if !openings.is_empty() && ro < popen {
            let g = &openings[(rng.f() * openings.len() as f64) as usize];
            for &m in g.iter() { st.apply(m); line.push(name_of(m)); } ply = g.len(); open = 0; normal = false;
        } else if !starts.is_empty() && rng.f() < pstart {
            // a random point (ply 4 .. len - 8, at most 40) of a recorded game
            let g = &starts[(rng.f() * starts.len() as f64) as usize]; let hi = (g.len() - 8).min(40).max(4);
            let k = 4 + (rng.f() * (hi - 4 + 1) as f64) as usize;
            for &m in &g[..k] { st.apply(m); line.push(name_of(m)); } ply = k; open = 0; normal = false;
        } else {
            if rng.f() < pre {
                normal = false; line_ok = false;
                // 1-2 random walls of each side already on the board (taken from their hands)
                for side in 0..2 { for _ in 0..(1 + (rng.f() * 2.0) as usize) {
                    for _ in 0..50 { let k = (rng.f() * 128.0) as usize;
                        if st.wall_legal(k) { if k < 64 { st.h[k] = 1; } else { st.v[k - 64] = 1; } st.w[side] -= 1; break; } }
                } }
            }
            if rng.f() < handi { let s = (rng.f() * 2.0) as usize; st.w[s] -= 1 + (rng.f() * 3.0) as i32; normal = false; line_ok = false; }
            if normal && rng.f() < onone { open = 0; }
        }
        let open = open + ply;
        let tp = if rng.f() < 0.4 { 30 } else { 16 };
        let mut recs: Vec<([i8; 135], Vec<(i16, f32)>, f64, usize)> = Vec::new();
        let mut result: Option<usize> = None;
        let mut cur_old = None::<usize>; use_net(&net);
        HIST.with(|h| h.borrow_mut().clear());
        while ply < 200 {
            if let Some(w) = st.winner() { result = Some(w); break; }
            st.load(); let key = state_key(); HIST.with(|h| h.borrow_mut().push(key));
            if ply < open { let s = steps(&st); let m = s[(rng.f() * s.len() as f64) as usize]; st.apply(m); line.push(name_of(m) + "*"); ply += 1; continue; }
            let pl = st.turn;
            let by_old = matches!(old, Some((_, seat)) if seat == pl);
            let want = if by_old { old.map(|o| o.0) } else { None };
            if want != cur_old { match want { Some(i) => use_net(&olds[i]), None => use_net(&net) } cur_old = want; }
            let deep = normal && ply < oply && !by_old;
            let is_full = by_old || deep || rng.f() < pfull;
            let (m, q, vis) = if is_full { search(&st, if deep { ofull } else { full }, if by_old { 0.0 } else { 0.25 }, (rng.f() * 1e9) as f64 + 1.0) } else { search(&st, fast, 0.0, 0.0) };
            if m < 0 { result = Some(if q > 0.0 { pl } else { 1 - pl }); break; }
            let tot: i32 = vis.iter().map(|x| x.1).sum();
            let (mut tm, mut tk, mut trej) = (m, 0, 0);
            if trapd > 0 && !by_old { tm = trap_pick(m, trapd, trapn, 4); let i = trap_info(); tk = i / 100; trej = (i % 100) as usize; }
            if tk == 1 || tk == 3 { ntrap_a += 1; } else if tk == 2 || tk == 4 { ntrap_d += 1; }
            // a move the trap/lock search decided (1 trap win, 2 trap defence, 3 lock wall, 4 lock spoiler) is always
            // recorded, even on a fast search: it is what the net has to learn
            if (is_full || tk > 0) && !by_old && tot > 0 {
                let mut top = vis.clone(); top.sort_by(|x, y| y.1.cmp(&x.1));
                let pol: Vec<(i16, f32)> = if tk == 1 || tk == 3 || tk == 4 { vec![(pidx(tm, pl), 1.0)] } else {
                    if tk == 2 { top.drain(..trej.min(top.len().saturating_sub(1))); }
                    top.truncate(16); let t2: i32 = top.iter().map(|x| x.1).sum::<i32>().max(1);
                    top.iter().map(|&(c, n)| (pidx(c, pl), n as f32 / t2 as f32)).collect() };
                recs.push((st.row(), pol, q, pl));
            }
            let mut mv = tm;
            if ply < open + owide && tot > 0 && !by_old && tk == 0 {
                // flatter than the visit counts: weight sqrt(visits), moves with >= OWMIN of the best's visits, top 6
                let mut top = vis.clone(); top.sort_by(|x, y| y.1.cmp(&x.1)); let nb = top[0].1 as f64;
                top.retain(|x| x.1 as f64 >= owmin * nb); top.truncate(6);
                let ws: f64 = top.iter().map(|x| (x.1 as f64).sqrt()).sum(); let mut r = rng.f() * ws; mv = top[0].0;
                for &(c, n) in top.iter() { r -= (n as f64).sqrt(); if r <= 0.0 { mv = c; break; } }
            } else if ply < tp + open && tot > 0 {
                let mut r = rng.f() * tot as f64;
                for &(c, n) in vis.iter() { r -= n as f64; if r <= 0.0 { mv = c; break; } }
            }
            line.push(name_of(mv) + if by_old { "o" } else if mv != tm { "~" } else if tk == 1 || tk == 3 || ((tk == 2 || tk == 4) && tm != m) { "!" } else { "" });
            st.apply(mv); ply += 1;
        }
        HIST.with(|h| h.borrow_mut().clear());
        if let (Some(go), true) = (gout.as_mut(), line_ok) {
            let w = match result { Some(w) => w as i32, None => -1 };
            writeln!(go, "{} {} {}", w, gid, line.join(" ")).unwrap();
        }
        let gap = |q: usize| (st.dist(1 - q) - st.dist(q)).clamp(-20, 20) as f32 / 10.0;
        let mut buf: Vec<u8> = Vec::with_capacity(recs.len() * 243);
        for (row, pol, q, pl) in recs.iter() {
            for &x in row.iter() { buf.push(x as u8); }
            for j in 0..16 { let i = if j < pol.len() { pol[j].0 } else { -1 }; buf.extend_from_slice(&i.to_le_bytes()); }
            for j in 0..16 { let p = if j < pol.len() { pol[j].1 } else { 0.0 }; buf.extend_from_slice(&p.to_le_bytes()); }
            let z = match result { None => 0.0, Some(w) if w == *pl => 1.0, Some(_) => -1.0 };
            let vt = (if result.is_some() { 0.5 * z + 0.5 * q } else { *q }) as f32;   // unfinished game: search value only
            buf.extend_from_slice(&(if *pl == 0 { vt } else { -vt }).to_le_bytes());
            buf.extend_from_slice(&gid.to_le_bytes());
            let aux = if result.is_some() { gap(*pl) } else { f32::NAN };   // unfinished: no gap target
            buf.extend_from_slice(&aux.to_le_bytes());
        }
        f.write_all(&buf).unwrap();
        nrec += recs.len(); nply += ply;
    }
    eprintln!("done games {} records {} avg plies {:.1} trap attack {} defence {}", games, nrec, nply as f64 / games.max(1) as f64, ntrap_a, ntrap_d);
}
