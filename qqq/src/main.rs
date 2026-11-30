use engine::{
    mcts::Mcts, nn::OnnxEvaluator, pmcts::PuctMcts, Move, Orientation, State, ACTION_SPACE, BOARD,
};
use std::fs::File;
use std::io::{BufWriter, Write};

const MAX_PLIES: usize = 200;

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

/// Plays one self-play game with PUCT search guided by an ONNX model, to
/// sanity-check the Rust<->ONNX plumbing end to end.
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

/// Plays one game using `select` to pick each move, recording
/// (board_state, visit_count_policy, mover) per ply for training data.
///
/// The actual next move is *sampled* from the visit-count distribution
/// (weighted by visits), not the single greedy best move `select` returns:
/// deterministic greedy self-play tends to fall into repetitive
/// non-progressing cycles (observed in practice — every self-play game
/// hitting the ply cap with every move oscillating between two squares).
fn play_game(
    mut select: impl FnMut(&State) -> (Move, Vec<(Move, u32)>),
    rng: &mut impl rand::Rng,
) -> (Vec<(State, Vec<f32>, usize)>, Option<usize>) {
    let mut state = State::new();
    let mut records = Vec::new();

    let winner = loop {
        if let Some(w) = state.winner() {
            break Some(w);
        }
        if records.len() >= MAX_PLIES {
            break None;
        }
        let (_, policy) = select(&state);
        let total: u32 = policy.iter().map(|(_, v)| v).sum();
        let mut policy_vec = vec![0.0f32; ACTION_SPACE];
        if total > 0 {
            for (mv, visits) in &policy {
                policy_vec[engine::action_index(mv)] = *visits as f32 / total as f32;
            }
        }
        let mover = state.turn;
        records.push((state.clone(), policy_vec, mover));

        let mv = if total > 0 {
            let mut pick = rng.gen_range(0..total);
            let mut chosen = policy[0].0;
            for (mv, visits) in &policy {
                if pick < *visits {
                    chosen = *mv;
                    break;
                }
                pick -= *visits;
            }
            chosen
        } else {
            policy[0].0
        };
        state.apply_move(mv);
    };

    (records, winner)
}

/// Writes one training record per ply: the board state the mover faced, the
/// visit-count policy target, and the eventual outcome from that mover's
/// perspective.
fn write_records(
    writer: &mut impl Write,
    records: &[(State, Vec<f32>, usize)],
    winner: Option<usize>,
) {
    for (snap, policy_vec, mover) in records {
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
}

fn run_selfplay(
    num_games: u32,
    out_path: &str,
    mut select: impl FnMut(&State) -> (Move, Vec<(Move, u32)>),
) {
    let file = File::create(out_path).expect("create output file");
    let mut writer = BufWriter::new(file);
    let mut rng = rand::thread_rng();

    for game in 0..num_games {
        let (records, winner) = play_game(&mut select, &mut rng);
        write_records(&mut writer, &records, winner);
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

fn selfplay(num_games: u32, iterations: u32, out_path: &str) {
    let mut rng = rand::thread_rng();
    run_selfplay(num_games, out_path, |state| {
        Mcts::search_with_policy(state, iterations, &mut rng)
    });
}

fn selfplay_nn(model_path: &str, num_games: u32, iterations: u32, out_path: &str) {
    let evaluator = OnnxEvaluator::new(model_path).expect("failed to load ONNX model");
    run_selfplay(num_games, out_path, |state| {
        PuctMcts::search_with_policy(state, iterations, &evaluator)
    });
}

/// Plays `model_a` vs `model_b`, alternating who moves first, and reports
/// win counts — used to decide whether a freshly retrained checkpoint
/// ("challenger") is actually stronger than the current best ("champion")
/// before promoting it.
fn arena(model_a: &str, model_b: &str, num_games: u32, iterations: u32) {
    let eval_a = OnnxEvaluator::new(model_a).expect("failed to load model A");
    let eval_b = OnnxEvaluator::new(model_b).expect("failed to load model B");
    let mut wins_a = 0u32;
    let mut wins_b = 0u32;
    let mut draws = 0u32;

    for game in 0..num_games {
        let a_is_player0 = game % 2 == 0;
        let mut state = State::new();
        let mut winner = None;

        for _ in 0..MAX_PLIES {
            if let Some(w) = state.winner() {
                winner = Some(w);
                break;
            }
            let a_moves_now = (state.turn == 0) == a_is_player0;
            let mv = if a_moves_now {
                PuctMcts::search(&state, iterations, &eval_a)
            } else {
                PuctMcts::search(&state, iterations, &eval_b)
            };
            state.apply_move(mv);
        }

        match winner {
            Some(w) if (w == 0) == a_is_player0 => wins_a += 1,
            Some(_) => wins_b += 1,
            None => draws += 1,
        }
        println!(
            "game {}/{}: winner={winner:?} a_is_player0={a_is_player0}",
            game + 1,
            num_games
        );
    }

    println!("A={model_a} wins={wins_a}  B={model_b} wins={wins_b}  draws={draws}");
    let decided = (wins_a + wins_b) as f64;
    if decided > 0.0 {
        println!("A win rate (excl. draws): {:.1}%", 100.0 * wins_a as f64 / decided);
    }
    // Machine-readable line for orchestration scripts.
    println!("ARENA_RESULT wins_a={wins_a} wins_b={wins_b} draws={draws}");
}

fn ensure_parent_dir(path: &str) {
    if let Some(parent) = std::path::Path::new(path).parent() {
        std::fs::create_dir_all(parent).ok();
    }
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
            ensure_parent_dir(out_path);
            selfplay(num_games, iterations, out_path);
        }
        Some("selfplay-nn") => {
            let model_path = args.get(2).map(String::as_str).unwrap_or("engine/model.onnx");
            let num_games: u32 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(10);
            let iterations: u32 = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(400);
            let out_path = args
                .get(5)
                .map(String::as_str)
                .unwrap_or("data/selfplay.jsonl");
            ensure_parent_dir(out_path);
            selfplay_nn(model_path, num_games, iterations, out_path);
        }
        Some("play-nn") => {
            let model_path = args.get(2).map(String::as_str).unwrap_or("engine/model.onnx");
            let iterations: u32 = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(400);
            play_nn(model_path, iterations);
        }
        Some("arena") => {
            let model_a = args.get(2).expect("usage: arena <model_a> <model_b> [num_games] [iterations]");
            let model_b = args.get(3).expect("usage: arena <model_a> <model_b> [num_games] [iterations]");
            let num_games: u32 = args.get(4).and_then(|s| s.parse().ok()).unwrap_or(20);
            let iterations: u32 = args.get(5).and_then(|s| s.parse().ok()).unwrap_or(400);
            arena(model_a, model_b, num_games, iterations);
        }
        _ => {
            let iterations: u32 = args.get(1).and_then(|s| s.parse().ok()).unwrap_or(800);
            play(iterations);
        }
    }
}
