// train <out.bin> <epochs> <lr> <l2> <data.bin>...   per-stage online Adagrad regression of the final disc difference.
use reversi_ai::{board::*, eval::*};
use std::sync::{Arc, Mutex};

struct Data {
    pid: Vec<u32>,          // ni per sample: param index | (1<<31) for negative sign; 0x7fffffff = none
    stage: Vec<u8>, mp: Vec<u8>, mo: Vec<u8>, par: Vec<u8>,
    sgn: Vec<i8>, y: Vec<f32>, val: Vec<bool>,
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let out = a[1].clone();
    let epochs: usize = a[2].parse().unwrap();
    let lr: f32 = a[3].parse().unwrap();
    let l2: f32 = a[4].parse().unwrap();
    let l = Arc::new(Layout::new());
    let ni = l.ni;
    // records are 19 bytes (game result) or, in .lab files, 21 bytes (f32 label for black)
    let mut recs: Vec<[u8; 21]> = vec![];
    for f in &a[5..] {
        let bytes = std::fs::read(f).unwrap();
        if f.ends_with(".lab") {
            for c in bytes.chunks_exact(21) { let mut r = [0u8; 21]; r.copy_from_slice(c); recs.push(r); }
        } else {
            for c in bytes.chunks_exact(19) { let mut r = [0u8; 21]; r[..17].copy_from_slice(&c[..17]); r[17..].copy_from_slice(&(c[17] as i8 as f32).to_le_bytes()[..]); r[20] = r[20]; recs.push(r); }
        }
    }
    let n = recs.len();
    eprintln!("{} samples, {} instances, {} params/stage", n, ni, l.nparam);
    // features, in parallel
    let nt = 4; let chunk = (n + nt - 1) / nt;
    let recs = Arc::new(recs);
    let parts: Vec<Data> = (0..nt).map(|t| { let l = l.clone(); let recs = recs.clone(); std::thread::spawn(move || {
        let lo = t * chunk; let hi = ((t + 1) * chunk).min(n);
        let mut d = Data { pid: Vec::with_capacity((hi - lo) * ni), stage: vec![], mp: vec![], mo: vec![], par: vec![], sgn: vec![], y: vec![], val: vec![] };
        for i in lo..hi {
            let r = &recs[i];
            let bl = u64::from_le_bytes(r[0..8].try_into().unwrap()); let wh = u64::from_le_bytes(r[8..16].try_into().unwrap());
            let stm_black = r[16] != 0; let res = f32::from_le_bytes([r[17], r[18], r[19], r[20]]);
            let (p, o) = if stm_black { (bl, wh) } else { (wh, bl) };
            let b = Board { p, o };
            let idx = l.indexes(bl, wh);
            for (j, &x) in idx.iter().enumerate() {
                let k = &l.kinds[l.inst_kind[j] as usize];
                let sg = k.sign[x as usize];
                if sg == 0 { d.pid.push(0x7fff_ffff); }
                else { let pid = (l.poff[l.inst_kind[j] as usize] + k.canon[x as usize] as usize) as u32; d.pid.push(if sg < 0 { pid | (1 << 31) } else { pid }); }
            }
            let discs = (p | o).count_ones();
            d.stage.push(stage_of(discs) as u8);
            d.mp.push(b.moves().count_ones().min(32) as u8); d.mo.push(moves_of(o, p).count_ones().min(32) as u8);
            d.par.push(((64 - discs) & 1) as u8);
            let s = if stm_black { 1 } else { -1 };
            d.sgn.push(s as i8); d.y.push(res * s as f32);
            d.val.push((bl.wrapping_mul(0x9E3779B97F4A7C15) ^ wh).wrapping_mul(0xD6E8FEB86659FD93) >> 59 == 0);
        }
        d
    }) }).collect::<Vec<_>>().into_iter().map(|h| h.join().unwrap()).collect();
    let mut d = Data { pid: vec![], stage: vec![], mp: vec![], mo: vec![], par: vec![], sgn: vec![], y: vec![], val: vec![] };
    for p in parts { d.pid.extend(p.pid); d.stage.extend(p.stage); d.mp.extend(p.mp); d.mo.extend(p.mo); d.par.extend(p.par); d.sgn.extend(p.sgn); d.y.extend(p.y); d.val.extend(p.val); }
    let d = Arc::new(d);
    let per = l.nparam + 2 * MOBN + 2;
    let result: Arc<Mutex<Vec<(usize, Vec<f32>, f64, f64, usize, usize)>>> = Arc::new(Mutex::new(vec![]));
    let next = Arc::new(Mutex::new(0usize));
    let hs: Vec<_> = (0..nt).map(|_| { let d = d.clone(); let l = l.clone(); let next = next.clone(); let result = result.clone(); std::thread::spawn(move || {
        loop {
            let st = { let mut x = next.lock().unwrap(); if *x >= NSTAGE { break; } *x += 1; *x - 1 };
            let tr: Vec<usize> = (0..d.y.len()).filter(|&i| d.stage[i] as usize == st && !d.val[i]).collect();
            let va: Vec<usize> = (0..d.y.len()).filter(|&i| d.stage[i] as usize == st && d.val[i]).collect();
            let mut w = vec![0f32; per]; let mut g2 = vec![1e-6f32; per];
            let mut rng = 0x9E3779B97F4A7C15u64 ^ st as u64;
            let mut order = tr.clone();
            let ni = l.ni;
            let predict = |w: &Vec<f32>, i: usize| -> f32 {
                let mut s = 0f32;
                for j in 0..ni { let p = d.pid[i * ni + j]; if p == 0x7fff_ffff { continue; } let v = w[(p & 0x7fff_ffff) as usize]; if p >> 31 != 0 { s -= v; } else { s += v; } }
                s * d.sgn[i] as f32 + w[l.nparam + d.mp[i] as usize] + w[l.nparam + MOBN + d.mo[i] as usize] + w[l.nparam + 2 * MOBN + d.par[i] as usize]
            };
            let mut vl = 0f64;
            for ep in 0..epochs {
                for k in (1..order.len()).rev() { rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; order.swap(k, (rng % (k as u64 + 1)) as usize); }
                for &i in &order {
                    let err = predict(&w, i) - d.y[i];
                    let sg = d.sgn[i] as f32;
                    for j in 0..ni {
                        let p = d.pid[i * ni + j]; if p == 0x7fff_ffff { continue; }
                        let idx = (p & 0x7fff_ffff) as usize; let s = if p >> 31 != 0 { -sg } else { sg };
                        let g = err * s + l2 * w[idx];
                        g2[idx] += g * g; w[idx] -= lr * g / g2[idx].sqrt();
                    }
                    for idx in [l.nparam + d.mp[i] as usize, l.nparam + MOBN + d.mo[i] as usize, l.nparam + 2 * MOBN + d.par[i] as usize] {
                        let g = err; g2[idx] += g * g; w[idx] -= lr * g / g2[idx].sqrt();
                    }
                }
                if ep + 1 == epochs || ep == 0 {
                    vl = va.iter().map(|&i| { let e = predict(&w, i) - d.y[i]; (e * e) as f64 }).sum::<f64>() / va.len().max(1) as f64;
                }
            }
            let base = va.iter().map(|&i| (d.y[i] * d.y[i]) as f64).sum::<f64>() / va.len().max(1) as f64;
            result.lock().unwrap().push((st, w, vl, base, tr.len(), va.len()));
        }
    }) }).collect();
    for h in hs { h.join().unwrap(); }
    let mut res = result.lock().unwrap(); res.sort_by_key(|r| r.0);
    let mut bytes: Vec<u8> = vec![];
    for x in [MAGIC, NSTAGE as u32, l.nparam as u32] { bytes.extend(x.to_le_bytes()); }
    for (st, w, vl, base, ntr, nva) in res.iter() {
        eprintln!("stage {:2}: train {:7} val {:6}  val rmse {:.3}  (zero-model rmse {:.3})", st, ntr, nva, vl.sqrt(), base.sqrt());
        for v in w { let q = (v * SCALE as f32).round().clamp(-32000.0, 32000.0) as i16; bytes.extend(q.to_le_bytes()); }
    }
    std::fs::write(&out, &bytes).unwrap();
    eprintln!("wrote {} bytes", bytes.len());
}
