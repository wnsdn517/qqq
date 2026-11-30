//! Baseline MCTS with random rollouts (no neural net yet).
//! Replace the rollout policy with a trained value/policy network later
//! (see python/ for training, export to ONNX, load via `ort` or `tch-rs`).

use crate::{Move, State};
use rand::seq::SliceRandom;
use rand::Rng;

const ROLLOUT_MOVE_CAP: usize = 300;
const UCT_C: f64 = 1.41421356; // sqrt(2)

struct Node {
    state: State,
    parent: Option<usize>,
    mv_from_parent: Option<Move>,
    children: Vec<usize>,
    untried: Vec<Move>,
    visits: u32,
    wins: f64, // from perspective of the player who was about to move at this node
    player_to_move: usize,
}

pub struct Mcts {
    nodes: Vec<Node>,
}

impl Mcts {
    fn new_node(state: State, parent: Option<usize>, mv_from_parent: Option<Move>) -> Node {
        let untried = state.legal_moves();
        let player_to_move = state.turn;
        Node {
            state,
            parent,
            mv_from_parent,
            children: Vec::new(),
            untried,
            visits: 0,
            wins: 0.0,
            player_to_move,
        }
    }

    pub fn search(root_state: &State, iterations: u32, rng: &mut impl Rng) -> Move {
        let mut mcts = Mcts {
            nodes: vec![Self::new_node(root_state.clone(), None, None)],
        };

        for _ in 0..iterations {
            let leaf = mcts.select(0, rng);
            let expanded = mcts.expand(leaf, rng);
            let result = mcts.rollout(expanded, rng);
            mcts.backpropagate(expanded, result);
        }

        let root = &mcts.nodes[0];
        let best = root
            .children
            .iter()
            .max_by_key(|&&idx| mcts.nodes[idx].visits)
            .expect("root must have children if any legal move exists");
        mcts.nodes[*best].mv_from_parent.unwrap()
    }

    fn select(&self, mut idx: usize, rng: &mut impl Rng) -> usize {
        loop {
            let node = &self.nodes[idx];
            if !node.untried.is_empty() || node.children.is_empty() {
                return idx;
            }
            idx = *node
                .children
                .iter()
                .max_by(|&&a, &&b| {
                    self.uct(idx, a)
                        .partial_cmp(&self.uct(idx, b))
                        .unwrap()
                })
                .unwrap();
            let _ = rng; // selection is deterministic given visit counts
        }
    }

    fn uct(&self, parent_idx: usize, child_idx: usize) -> f64 {
        let parent = &self.nodes[parent_idx];
        let child = &self.nodes[child_idx];
        if child.visits == 0 {
            return f64::INFINITY;
        }
        let exploit = child.wins / child.visits as f64;
        let explore = UCT_C * ((parent.visits as f64).ln() / child.visits as f64).sqrt();
        exploit + explore
    }

    fn expand(&mut self, idx: usize, rng: &mut impl Rng) -> usize {
        if self.nodes[idx].state.winner().is_some() {
            return idx;
        }
        let node = &mut self.nodes[idx];
        if node.untried.is_empty() {
            return idx;
        }
        let i = rng.gen_range(0..node.untried.len());
        let mv = node.untried.swap_remove(i);
        let mut next_state = node.state.clone();
        next_state.apply_move(mv);
        let child_idx = self.nodes.len();
        self.nodes.push(Self::new_node(next_state, Some(idx), Some(mv)));
        self.nodes[idx].children.push(child_idx);
        child_idx
    }

    fn rollout(&self, idx: usize, rng: &mut impl Rng) -> Option<usize> {
        let mut state = self.nodes[idx].state.clone();
        let mut steps = 0;
        loop {
            if let Some(w) = state.winner() {
                return Some(w);
            }
            if steps >= ROLLOUT_MOVE_CAP {
                return None; // draw-ish cutoff, treated as no winner
            }
            let moves = state.legal_moves();
            if moves.is_empty() {
                return None;
            }
            let mv = *moves.choose(rng).unwrap();
            state.apply_move(mv);
            steps += 1;
        }
    }

    fn backpropagate(&mut self, idx: usize, winner: Option<usize>) {
        // node.player_to_move is whoever moves *next* from this node, so the
        // player who made the move that produced this node is the other one.
        let mut cur = Some(idx);
        while let Some(i) = cur {
            let node = &mut self.nodes[i];
            node.visits += 1;
            let mover = 1 - node.player_to_move;
            match winner {
                Some(w) if w == mover => node.wins += 1.0,
                Some(_) => {}
                None => node.wins += 0.5,
            }
            cur = node.parent;
        }
    }
}
