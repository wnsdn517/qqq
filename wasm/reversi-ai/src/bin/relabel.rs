// relabel <in.bin> <out.lab> <weights|-> <depth> <exact> <lambda> <threads>
// 19-byte game records -> 21-byte records (black u64, white u64, stm u8, label f32 for black in discs)
// label = lambda * search value + (1 - lambda) * game result.
use reversi_ai::search::*;
use std::io::Write;
fn now() -> f64 { 0.0 }
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let bytes = std::fs::read(&a[1]).unwrap();
    let wf = a[3].clone(); let depth: i32 = a[4].parse().unwrap(); let exact: u32 = a[5].parse().unwrap();
    let lambda: f32 = a[6].parse().unwrap(); let nt: usize = a[7].parse().unwrap();
    let recs: Vec<&[u8]> = bytes.chunks_exact(19).collect();
    let n = recs.len(); let chunk = (n + nt - 1) / nt;
    let weights = if wf == "-" { None } else { Some(std::fs::read(&wf).unwrap()) };
    let outs: Vec<Vec<u8>> = std::thread::scope(|sc| {
        let hs: Vec<_> = (0..nt).map(|t| { let recs = &recs; let weights = &weights; sc.spawn(move || {
            let mut s = Searcher::new(now, 20);
            if let Some(w) = weights { assert!(s.ev.load(w)); }
            let lo = t * chunk; let hi = ((t + 1) * chunk).min(n);
            let mut out = Vec::with_capacity((hi - lo) * 21);
            for i in lo..hi {
                let r = recs[i];
                let bl = u64::from_le_bytes(r[0..8].try_into().unwrap()); let wh = u64::from_le_bytes(r[8..16].try_into().unwrap());
                let stm = r[16] != 0; let res = r[17] as i8 as f32;
                if i % 5000 == 0 { s.clear_tt(); }
                let v = s.value_at(bl, wh, stm, depth, exact);
                let lab = lambda * v + (1.0 - lambda) * res;
                out.extend_from_slice(&r[0..17]); out.extend_from_slice(&lab.to_le_bytes());
                if t == 0 && (i - lo) % 200000 == 0 { eprintln!("{} / {}", i - lo, hi - lo); }
            }
            out
        }) }).collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut f = std::io::BufWriter::new(std::fs::File::create(&a[2]).unwrap());
    for o in outs { f.write_all(&o).unwrap(); }
}
