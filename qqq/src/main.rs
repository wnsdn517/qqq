use engine::{mcts::Mcts, nn::OnnxEvaluator, pmcts::PuctMcts, Move, Orientation, State, ACTION_SPACE, BOARD};
use std::fs::File;
use std::io::{BufWriter, Write};

fn render(state: &State) {
    for r in 0..BOARD as i8 {
        let mut row = String::new();
        for c in 0..BOARD as i8 {
            let ch = if state.pawns[0].r == r && state.pawns[0].c == c {
                '0'
            } else if state.pawns[1].r == r && state.pawns[1].c == c {
                '1'
            } else {
                '.'
            };
            row.push(ch);
            row.push(' ');
        }
        println!("{row}");
    }
    println!(
        "walls left: p0={} p1={}  turn={}",
        state.walls_left[0], state.walls_left[1], state.turn
    );
    println!();
}

fn describe(mv: &Move) {
    match mv {
        Move::Step(p) => println!("-> step to ({}, {})", p.r, p.c),
        Move::PlaceWall { r, c, o } => {
            let o = match o {
                Orientation::Horizontal => "H",
                Orientation::Vertical => "V",
            };
            println!("-> wall {o} at ({r}, {c})");
        }
    }
}

const MAX_PLIES: usize = 200;

fn play(iterations: u32) {
    let mut state = State::new();
    let mut rng = rand::thread_rng();
    render(&state);

    for ply in 0..MAX_PLIES {
        if let Some(winner) = state.winner() {
            println!("Player {winner} wins after {ply} plies.");
            return;
        }
        let mv = Mcts::search(&state, iterations, &mut rng);
        describe(&mv);
        state.apply_move(mv);
        render(&state);
    }
    println!("No winner within {MAX_PLIES} plies.");
}

/// Plays one self-play game with PUCT search guided by an ONNX model,
/// to sanity-check the Rust<->ONNX plumbing end to end.
fn play_nn(model_path: &str, iterations: u32) {
    let evaluator = OnnxEvaluator::new(model_path).expect("failed to load ONNX model");
    let mut state = State::new();
    render(&state);

    for ply in 0..MAX_PLIES {
        if let Some(winner) = state.winner() {
            println!("Player {winner} wins after {ply} plies.");
            return;
        }
        let mv = PuctMcts::search(&state, iterations, &evaluator);
        describe(&mv);
        state.apply_move(mv);
        render(&state);
    }
    println!("No winner within {MAX_PLIES} plies.");
}

/// One training record: the board state the mover faced, the MCTS visit
/// distribution over the fixed action space (the policy target), and the
/// eventual game outcome from that mover's perspective (the value target).
fn selfplay(num_games: u32, iterations: u32, out_path: &str) {
    let mut rng = rand::thread_rng();
    let file = File::create(out_path).expect("create output file");
    let mut writer = BufWriter::new(file);

    for game in 0..num_games {
        let mut state = State::new();
        let mut records: Vec<(State, Vec<f32>, usize)> = Vec::new();

        let winner = loop {
            if let Some(w) = state.winner() {
                break Some(w);
            }
            if records.len() >= MAX_PLIES {
                break None;
            }
            let (mv, policy) = Mcts::search_with_policy(&state, iterations, &mut rng);
            let total: u32 = policy.iter().map(|(_, v)| v).sum();
            let mut policy_vec = vec![0.0f32; ACTION_SPACE];
            if total > 0 {
                for (idx, visits) in policy {
                    policy_vec[idx] = visits as f32 / total as f32;
                }
            }
            let mover = state.turn;
            records.push((state.clone(), policy_vec, mover));
            state.apply_move(mv);
        };

        for (snap, policy_vec, mover) in &records {
            let value: f32 = match winner {
                Some(w) if w == *mover => 1.0,
                Some(_) => -1.0,
                None => 0.0,
            };
            let record = serde_json::json!({
                "state": snap,
                "policy": policy_vec,
                "value": value,
            });
            writeln!(writer, "{}", record).expect("write record");
        }

        println!(
            "game {}/{}: {} plies, winner={:?}",
            game + 1,
            num_games,
            records.len(),
            winner
        );
    }
    writer.flush().expect("flush output");
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("selfplay") => {
            let num_games: u32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(10);
            let iterations: u32 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(400);
            let out_path = args
                .get(4)
                .map(String::as_str)
                .unwrap_or("data/selfplay.jsonl");
            if let Some(parent) = std::path::Path::new(out_path).parent() {
                std::fs::create_dir_all(parent).ok();
            }
            selfplay(num_games, iterations, out_path);
        }
        Some("play-nn") => {
            let model_path = args
                .get(2)
                .map(String::as_str)
                .unwrap_or("engine/model.onnx");
            let iterations: u32 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(400);
            play_nn(model_path, iterations);
        }
        _ => {
            let iterations: u32 = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(800);
            play(iterations);
        }
    }
}
