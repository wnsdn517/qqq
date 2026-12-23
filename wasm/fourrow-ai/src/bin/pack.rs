// cargo run --release --bin pack -- <folder> [how = 4] [count] : writes book.bin from what gpu/c4solve.cu left in the folder
// (connect4_scores.bin and state_10.bin, state_11.bin ...) and reads it back. how: a slow position is kept when at least this many
// plies in a row had to be split up below it, itself included. "count" counts the work left for the page
use fourrow_ai::*;
fn clock() -> f64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs_f64() * 1e3 }
fn wins(k: u64) -> bool { let (c, m) = decode(k); playable(m) & win_cells(c, m) != 0 }
fn find(keys: &[u64], vals: &[i8], k: u64) -> i8 { vals[keys.binary_search(&k).expect("position missing")] }
// the scores of a list the solver worked on: its state file, and below it the lists of the children of the hard ones
fn scores(dir: &str, ply: usize, keys: &[u64], out: &mut Vec<(Vec<u64>, Vec<i8>, Vec<bool>)>) {
    let d = std::fs::read(format!("{dir}/state_{ply:02}.bin")).expect("state file");
    let mark = keys.iter().fold((keys.len() as u64).wrapping_mul(1000003).wrapping_add(300000), |h, &k| (h ^ k).wrapping_mul(0x100000001B3));
    let n = keys.len();
    assert_eq!(u64::from_le_bytes(d[..8].try_into().unwrap()), mark, "ply {ply}: the file belongs to another list");
    assert_eq!(d.len(), 16 + 3 * n);
    let (lo, hi, st) = (&d[16..][..n], &d[16 + n..][..n], &d[16 + 2 * n..][..n]);
    assert!(st.iter().all(|&x| x != 0), "ply {ply} is not finished");
    let hard: Vec<bool> = st.iter().map(|&x| x >= 2).collect();
    let at = out.len();
    let kids = children(&keys.iter().zip(&hard).filter(|x| *x.1).map(|x| *x.0).collect::<Vec<_>>());
    out.push((keys.to_vec(), lo.iter().map(|&x| x as i8).collect(), hard));
    if kids.is_empty() { return; }
    scores(dir, ply + 1, &kids, out);
    for i in 0..n {
        if st[i] == 1 { assert_eq!(lo[i], hi[i]); continue; }
        let (cur, mask) = decode(keys[i]);
        let v = children(&keys[i..=i]).iter().map(|&k| -find(&out[at + 1].0, &out[at + 1].1, k)).max().unwrap();
        assert!(v >= lo[i] as i8 && v <= hi[i] as i8 && playable(mask) & win_cells(cur, mask) == 0);
        out[at].1[i] = v;
    }
}
fn main() {
    let arg: Vec<String> = std::env::args().collect();
    let how: u8 = arg.get(2).map_or(4, |x| x.parse().unwrap());
    let d = std::fs::read(format!("{}/connect4_scores.bin", arg[1])).unwrap();
    assert_eq!(&d[..4], b"C4S1");
    let n32 = |o: usize| u32::from_le_bytes(d[o..o + 4].try_into().unwrap()) as usize;
    assert_eq!(n32(4), PLIES + 1);
    let (mut o, mut every) = (8, Vec::new());
    for _ in 0..=PLIES {
        let n = n32(o);
        every.push(((0..n).map(|i| u64::from_le_bytes(d[o + 4 + i * 8..][..8].try_into().unwrap())).collect::<Vec<u64>>(), d[o + 4 + n * 8..][..n].iter().map(|&x| x as i8).collect::<Vec<i8>>(), Vec::<bool>::new()));
        o += 4 + n * 9;
    }
    let mut deep = Vec::new();
    scores(&arg[1], PLIES, &every[PLIES].0, &mut deep);
    assert!(deep[0].1 == every[PLIES].1, "the state files and the result disagree");
    println!("state files: {} plies, they add up to connect4_scores.bin", deep.len());
    // how many plies in a row had to be split up from here on
    let mut tall: Vec<Vec<u8>> = deep.iter().map(|d| d.2.iter().map(|&h| h as u8).collect()).collect();
    for p in (0..deep.len() - 1).rev() {
        for i in 0..deep[p].0.len() {
            if tall[p][i] == 0 { continue; }
            tall[p][i] = 1 + children(&deep[p].0[i..=i]).iter().map(|k| tall[p + 1][deep[p + 1].0.binary_search(k).unwrap()]).max().unwrap();
        }
    }
    let mut lists: Vec<Vec<u64>> = Vec::new();
    let mut vals: Vec<Vec<i8>> = Vec::new();
    for (k, v, _) in &every { let l: Vec<usize> = (0..k.len()).filter(|&i| !wins(k[i])).collect(); lists.push(l.iter().map(|&i| k[i]).collect()); vals.push(l.iter().map(|&i| v[i]).collect()); }
    let height = |p: usize, k: u64| tall[p][deep[p].0.binary_search(&k).unwrap()];
    // a parent is at least one higher than its child, so everything kept hangs on something kept
    let mut slow = vec![lists[PLIES].iter().map(|&k| height(0, k) > how).collect::<Vec<bool>>()];
    let mut from: Vec<u64> = lists[PLIES].iter().zip(&slow[0]).filter(|x| *x.1).map(|x| *x.0).collect();
    for p in 1..deep.len() {
        let kids = open_only(children(&from));
        let mark: Vec<bool> = kids.iter().map(|&k| height(p, k) >= how).collect();
        from = kids.iter().zip(&mark).filter(|x| *x.1).map(|x| *x.0).collect();
        if from.is_empty() { break; }
        slow.push(mark);
        vals.push(from.iter().map(|&k| find(&deep[p].0, &deep[p].1, k)).collect());
        lists.push(from.clone());
    }
    // a best move of each slow position: every child of a split position has a score
    let best: Vec<Vec<u8>> = (0..vals.len() - PLIES).map(|i| {
        let l: Vec<u64> = if i == 0 { lists[PLIES].iter().zip(&slow[0]).filter(|x| *x.1).map(|x| *x.0).collect() } else { lists[PLIES + i].clone() };
        l.iter().map(|&k| {
            let (c, m) = decode(k);
            let v = find(&deep[i].0, &deep[i].1, k);
            [3u8, 2, 4, 1, 5, 0, 6].into_iter().find(|&x| { let mv = playable(m) & (63 << (7 * x)); mv != 0 && -find(&deep[i + 1].0, &deep[i + 1].1, key_of(c ^ m, m | mv)) == v }).unwrap()
        }).collect()
    }).collect();
    println!("slow positions kept, from ply {}: {:?}", PLIES + 1, lists[PLIES + 1..].iter().map(|l| l.len()).collect::<Vec<_>>());
    let b = pack(&vals, &slow, &best);
    let t = clock();
    let mut s = Solver::new(&b, clock);
    println!("how {how}: {} scores, {} bytes, opened in {:.0} ms", vals.iter().map(|l| l.len()).sum::<usize>(), b.len(), clock() - t);
    for (l, v) in lists.iter().zip(&vals) { for (&k, &v) in l.iter().zip(v) { let (c, m) = decode(k); assert_eq!(s.known(c, m), Some(v as i32)); } }
    for (i, b) in best.iter().enumerate() { let l: Vec<u64> = if i == 0 { lists[PLIES].iter().zip(&slow[0]).filter(|x| *x.1).map(|x| *x.0).collect() } else { lists[PLIES + i].clone() }; for (&k, &x) in l.iter().zip(b) { let (c, m) = decode(k); assert_eq!(s.told(c, m), Some(x as usize)); } }
    println!("reads back the same");
    std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/book.bin"), &b).unwrap();
    if arg.len() < 4 { return; }
    let mut x = 12345u64;
    let mut rnd = |n: usize| { x ^= x << 13; x ^= x >> 7; x ^= x << 17; (x % n as u64) as usize };
    // positions from random play, and the ones that were split up most
    for ply in [10, 11, 12, 13, 14, 16, 18] {
        let mut some = Vec::new();
        while some.len() < 100 {
            let (mut c, mut m) = (0u64, 0u64);
            while (m.count_ones() as usize) < ply { let can = playable(m) & !win_cells(c, m); let mv = can & (63 << (7 * rnd(7))); if mv != 0 { c ^= m; m |= mv; } else if can == 0 { break; } }
            if m.count_ones() as usize == ply && !wins(key_of(c, m)) { some.push(key_of(c, m)); }
        }
        let d = ply - PLIES;
        let mut worst: Vec<usize> = (0..deep[d].0.len()).collect();
        worst.sort_by_key(|&i| (std::cmp::Reverse(tall[d][i]), deep[d].0[i].wrapping_mul(0x9E3779B97F4A7C15)));
        for (name, list) in [("random", some), ("extreme", worst[..40].iter().map(|&i| deep[d].0[i]).collect())] {
            let mut slowest = 0f64;
            let mut t: Vec<u64> = list.iter().map(|&k| { let (c, m) = decode(k); s = Solver::new(&[], clock).with_book(std::mem::replace(&mut s, Solver::new(&[], clock))); let a = clock(); let r = s.solve(c, m, 1e9).unwrap(); slowest = slowest.max(clock() - a); assert!(r.1 != 0); if let Ok(i) = deep[d].0.binary_search(&k) { assert_eq!(r.0, deep[d].1[i] as i32); } s.nodes / 1000 }).collect();
            t.sort_unstable();
            println!("ply {ply} {name}: middle {} k, 9 of 10 under {} k, worst {} k nodes, slowest {:.0} ms", t[t.len() / 2], t[t.len() * 9 / 10], t[t.len() - 1], slowest);
        }
    }
}
