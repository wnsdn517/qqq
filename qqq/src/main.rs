use engine::{mcts::Mcts, Move, Orientation, State, BOARD};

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

fn main() {
    let iterations: u32 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(800);
    let max_plies: usize = 200;

    let mut state = State::new();
    let mut rng = rand::thread_rng();

    render(&state);

    for ply in 0..max_plies {
        if let Some(winner) = state.winner() {
            println!("Player {winner} wins after {ply} plies.");
            return;
        }
        let mv = Mcts::search(&state, iterations, &mut rng);
        describe(&mv);
        state.apply_move(mv);
        render(&state);
    }
    println!("No winner within {max_plies} plies.");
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
