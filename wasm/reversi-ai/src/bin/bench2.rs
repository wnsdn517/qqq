// bench2 <weights> <data.bin> <depth> <positions> [mpc_t] : fixed-depth midgame searches from 24..44 empties
use reversi_ai::{search::*};
fn now() -> f64 { use std::time::{SystemTime, UNIX_EPOCH}; SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64() * 1000.0 }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let depth: i32 = a[3].parse().unwrap(); let n: usize = a[4].parse().unwrap();
    let mpc: f32 = a.get(5).map(|x| x.parse().unwrap()).unwrap_or(0.0);
    let bytes = std::fs::read(&a[2]).unwrap();
    let mut s = Searcher::new(now, 22); assert!(s.ev.load(&std::fs::read(&a[1]).unwrap())); s.mpc_t = mpc;
    let mut picked = vec![]; let mut r = 0x9E3779B97F4A7C15u64;
    for c in bytes.chunks_exact(19) {
        r ^= r << 13; r ^= r >> 7; r ^= r << 17;
        let bl = u64::from_le_bytes(c[0..8].try_into().unwrap()); let wh = u64::from_le_bytes(c[8..16].try_into().unwrap());
        let e = 64 - (bl | wh).count_ones();
        if e >= 24 && e <= 44 && r % 997 == 0 && picked.len() < n { picked.push((bl, wh, c[16] != 0)); }
    }
    let (mut nodes, mut ms, mut sum) = (0u64, 0f64, 0i64); let mut moves = vec![];
    for &(bl, wh, stm) in &picked {
        s.clear_tt();
        let p = Params { time_ms: 1e9, max_depth: depth, exact: 0, wld: 0, noise: 0, ponder: false, variety: 0 };
        let t = now(); let res = s.search_root(bl, wh, stm, false, &p); ms += now() - t; nodes += res.nodes; sum += res.score as i64; moves.push(res.mv);
    }
    println!("depth {} mpc {} : {} positions  {:.0} ms/pos  {:.2}M nodes/pos  {:.1}M nps  checksum {} moves {:?}", depth, mpc, picked.len(), ms / picked.len() as f64, nodes as f64 / picked.len() as f64 / 1e6, nodes as f64 / ms / 1e3, sum, &moves[..moves.len().min(8)]);
}
