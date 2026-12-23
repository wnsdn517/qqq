// textlab <out.lab> <in.txt>...   text positions -> 21-byte records for train.rs.
// A line is 64 characters (a1, b1 .. h8; X the side to move, O the other, - empty), a space, and the final disc
// difference for the side to move: the format of the training data that the Egaroucid project publishes.
use std::io::{BufRead, Write};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let mut out = std::io::BufWriter::new(std::fs::File::create(&a[1]).unwrap()); let (mut n, mut bad) = (0u64, 0u64);
    for f in &a[2..] {
        for line in std::io::BufReader::new(std::fs::File::open(f).unwrap()).lines() {
            let line = line.unwrap(); let b = line.trim().as_bytes();
            let v = if b.len() > 65 { line.trim()[65..].trim().parse::<f32>().ok() } else { None };
            let Some(v) = v else { bad += 1; continue; };
            let (mut x, mut o) = (0u64, 0u64);
            for i in 0..64 { match b[i] { b'X' => x |= 1 << i, b'O' => o |= 1 << i, _ => {} } }
            out.write_all(&x.to_le_bytes()).unwrap(); out.write_all(&o.to_le_bytes()).unwrap(); out.write_all(&[1]).unwrap(); out.write_all(&v.to_le_bytes()).unwrap(); n += 1;
        }
    }
    println!("{} positions, {} lines skipped", n, bad);
}
