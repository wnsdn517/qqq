// train <out.bin> <epochs> <lr> <l2> <data>...   per-stage online Adagrad regression of the final disc difference.
// Data: .lab files (21 bytes: black u64, white u64, black to move u8, label f32 for black) or self-play records (19 bytes).
// Features are made one stage at a time, so tens of millions of positions fit in memory. env THREADS (3): stages at once;
// INIT=w.bin: go on from these weights (then a low lr; for another pass rule, say) instead of from nothing;
// ONLY=5,8: try settings on these stages (the file written is of no use).
use reversi_ai::{board::*, eval::*};
use std::sync::Mutex;

struct Rec { p: u64, o: u64, y: f32 }   // for the side to move

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let epochs: usize = a[2].parse().unwrap(); let lr: f32 = a[3].parse().unwrap(); let l2: f32 = a[4].parse().unwrap();
    let nt: usize = std::env::var("THREADS").map(|v| v.parse().unwrap()).unwrap_or(3);
    let only: Vec<usize> = std::env::var("ONLY").map(|v| v.split(',').map(|x| x.parse().unwrap()).collect()).unwrap_or((0..NSTAGE).collect());
    let l = Layout::new(); let ni = l.ni;
    let mut stages: Vec<Vec<Rec>> = (0..NSTAGE).map(|_| vec![]).collect(); let mut n = 0;
    for f in &a[5..] {
        let lab = f.ends_with(".lab"); let bytes = std::fs::read(f).unwrap();
        for c in bytes.chunks_exact(if lab { 21 } else { 19 }) {
            let u = |i: usize| u64::from_le_bytes(c[i..i + 8].try_into().unwrap()); let (bl, wh) = (u(0), u(8));
            let v = if lab { f32::from_le_bytes(c[17..21].try_into().unwrap()) } else { c[17] as i8 as f32 };
            stages[stage_of((bl | wh).count_ones())].push(if c[16] != 0 { Rec { p: bl, o: wh, y: v } } else { Rec { p: wh, o: bl, y: -v } }); n += 1;
        }
    }
    eprintln!("{} samples, {} instances, {} params/stage", n, ni, l.nparam);
    // parameter of every (kind, index): id | sign bit, NONE when it is zero by symmetry
    const NONE: u32 = 0x7fff_ffff;
    let mut table = vec![NONE; l.total];
    for (ki, k) in l.kinds.iter().enumerate() { let base = l.inst_off_of_kind(ki); for x in 0..k.size { if k.sign[x] != 0 { let id = l.poff[ki] as u32 + k.canon[x]; table[base + x] = if k.sign[x] < 0 { id | 1 << 31 } else { id }; } } }
    let per = l.nparam + 2 * MOBN + 2;
    let init = std::env::var("INIT").ok().map(|f| std::fs::read(f).unwrap()); if let Some(b) = &init { assert_eq!(b.len(), 12 + NSTAGE * per * 2); }
    let next = Mutex::new(0usize); let result = Mutex::new(vec![]);
    std::thread::scope(|sc| { for _ in 0..nt { sc.spawn(|| loop {
        let st = { let mut x = next.lock().unwrap(); if *x >= NSTAGE { break; } *x += 1; *x - 1 };
        if !only.contains(&st) { continue; }
        let recs = &stages[st]; let mut idx: Vec<u16> = Vec::with_capacity(recs.len() * ni); let mut side: Vec<[u8; 3]> = Vec::with_capacity(recs.len());
        let (mut order, mut va): (Vec<u32>, Vec<u32>) = (vec![], vec![]);
        for (i, r) in recs.iter().enumerate() {
            idx.extend(l.indexes(r.p, r.o));
            side.push([moves_of(r.p, r.o).count_ones().min(32) as u8, moves_of(r.o, r.p).count_ones().min(32) as u8, ((r.p | r.o).count_ones() & 1) as u8]);
            if (r.p.wrapping_mul(0x9E3779B97F4A7C15) ^ r.o).wrapping_mul(0xD6E8FEB86659FD93) >> 59 == 0 { va.push(i as u32) } else { order.push(i as u32) }
        }
        let mut w = vec![0f32; per]; if let Some(b) = &init { for (i, v) in w.iter_mut().enumerate() { let o = 12 + (st * per + i) * 2; *v = i16::from_le_bytes([b[o], b[o + 1]]) as f32 / SCALE as f32; } } let mut g2 = vec![1e-6f32; per]; let mut rng = 0x9E3779B97F4A7C15u64 ^ st as u64;
        let extra = |i: usize| { let s = side[i]; [l.nparam + s[0] as usize, l.nparam + MOBN + s[1] as usize, l.nparam + 2 * MOBN + s[2] as usize] };
        let ids = |i: usize, out: &mut [u32; MAX_NI]| for j in 0..ni { out[j] = table[l.inst_off[j] as usize + idx[i * ni + j] as usize]; };
        let predict = |w: &[f32], i: usize, id: &[u32; MAX_NI]| { let mut s = 0f32; for &p in &id[..ni] { if p != NONE { let v = w[(p & NONE) as usize]; s += if p >> 31 != 0 { -v } else { v }; } } for e in extra(i) { s += w[e]; } s };
        let mut id = [0u32; MAX_NI];
        let rmse = |w: &[f32], id: &mut [u32; MAX_NI]| (va.iter().map(|&i| { let i = i as usize; ids(i, id); let e = predict(w, i, id) - recs[i].y; (e * e) as f64 }).sum::<f64>() / va.len().max(1) as f64).sqrt();
        let before = rmse(&w, &mut id);
        for ep in 0..epochs {
            for k in (1..order.len()).rev() { rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; order.swap(k, (rng % (k as u64 + 1)) as usize); }
            let rate = lr * (1.0 - ep as f32 / epochs as f32);      // falls to nothing, so the last pass averages the noise out
            for &i in &order {
                let i = i as usize; ids(i, &mut id); let err = predict(&w, i, &id) - recs[i].y;
                for &p in &id[..ni] { if p == NONE { continue; } let x = (p & NONE) as usize; let g = (if p >> 31 != 0 { -err } else { err }) + l2 * w[x]; g2[x] += g * g; w[x] -= rate * g / g2[x].sqrt(); }
                for x in extra(i) { g2[x] += err * err; w[x] -= rate * err / g2[x].sqrt(); }
            }
        }
        eprintln!("stage {:2}: train {:8} val {:7} rmse {:.3} (at the start {:.3})", st, order.len(), va.len(), rmse(&w, &mut id), before);
        result.lock().unwrap().push((st, w));
    }); } });
    let mut res = result.into_inner().unwrap(); res.sort_by_key(|r| r.0);
    let mut bytes: Vec<u8> = vec![];
    for x in [MAGIC, NSTAGE as u32, l.nparam as u32] { bytes.extend(x.to_le_bytes()); }
    for (_, w) in &res { for v in w { bytes.extend(((v * SCALE as f32).round().clamp(-32000.0, 32000.0) as i16).to_le_bytes()); } }
    std::fs::write(&a[1], &bytes).unwrap();
}
