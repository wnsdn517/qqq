//! PUCT search guided by a learned policy/value evaluator (AlphaZero-style),
//! replacing `mcts`'s random rollouts once a trained network exists.

use crate::{action_index, Move, State};

const C_PUCT: f32 = 1.5;

pub trait Evaluator {
    /// Policy logits over the full fixed action space, plus a value in
    /// [-1, 1] from the perspective of `state`'s current player to move.
    fn evaluate(&self, state: &State) -> (Vec<f32>, f32);
}

struct Edge {
    mv: Move,
    prior: f32,
    child: Option<usize>,
}

struct PNode {
    state: State,
    is_terminal: bool,
    edges: Vec<Edge>, // empty until expanded
    visits: u32,
    value_sum: f32, // accumulated from this node's own player-to-move perspective
}

pub struct PuctMcts<'a, E: Evaluator> {
    nodes: Vec<PNode>,
    evaluator: &'a E,
}

impl<'a, E: Evaluator> PuctMcts<'a, E> {
    pub fn search(root_state: &State, iterations: u32, evaluator: &'a E) -> Move {
        let (mv, _) = Self::search_with_policy(root_state, iterations, evaluator);
        mv
    }

    /// Runs PUCT from `root_state` and returns the greedy-best move plus the
    /// root's visit-count distribution as `(Move, visits)` pairs. Self-play
    /// should usually sample from this distribution rather than always
    /// taking the returned `Move`, for exploration diversity.
    pub fn search_with_policy(
        root_state: &State,
        iterations: u32,
        evaluator: &'a E,
    ) -> (Move, Vec<(Move, u32)>) {
        let mut mcts = PuctMcts {
            nodes: vec![Self::leaf_node(root_state.clone())],
            evaluator,
        };

        for _ in 0..iterations {
            mcts.simulate(0);
        }

        let root = &mcts.nodes[0];
        let policy: Vec<(Move, u32)> = root
            .edges
            .iter()
            .map(|e| {
                let visits = e.child.map(|c| mcts.nodes[c].visits).unwrap_or(0);
                (e.mv, visits)
            })
            .collect();

        let best = root
            .edges
            .iter()
            .max_by_key(|e| e.child.map(|c| mcts.nodes[c].visits).unwrap_or(0))
            .expect("root must have at least one legal move");
        (best.mv, policy)
    }

    fn leaf_node(state: State) -> PNode {
        let is_terminal = state.winner().is_some();
        PNode {
            state,
            is_terminal,
            edges: Vec::new(),
            visits: 0,
            value_sum: 0.0,
        }
    }

    /// Runs one simulation from `idx` down to a leaf, expanding it if
    /// needed, and backs up the resulting value. Returns the value from
    /// node `idx`'s own player-to-move perspective.
    fn simulate(&mut self, idx: usize) -> f32 {
        if self.nodes[idx].is_terminal {
            // The player to move at a terminal node already lost (the
            // opponent's prior move reached the goal).
            let v = -1.0;
            self.nodes[idx].visits += 1;
            self.nodes[idx].value_sum += v;
            return v;
        }

        if self.nodes[idx].edges.is_empty() {
            let value = self.expand(idx);
            self.nodes[idx].visits += 1;
            self.nodes[idx].value_sum += value;
            return value;
        }

        let child_idx = self.select_or_create_child(idx);
        let child_value = self.simulate(child_idx);
        let value = -child_value; // zero-sum, opponent's node
        self.nodes[idx].visits += 1;
        self.nodes[idx].value_sum += value;
        value
    }

    fn expand(&mut self, idx: usize) -> f32 {
        let (logits, value) = self.evaluator.evaluate(&self.nodes[idx].state);
        let legal = self.nodes[idx].state.legal_moves();

        let max_logit = legal
            .iter()
            .map(|mv| logits[action_index(mv)])
            .fold(f32::MIN, f32::max);
        let exps: Vec<f32> = legal
            .iter()
            .map(|mv| (logits[action_index(mv)] - max_logit).exp())
            .collect();
        let sum: f32 = exps.iter().sum();

        self.nodes[idx].edges = legal
            .into_iter()
            .zip(exps.into_iter())
            .map(|(mv, e)| Edge {
                mv,
                prior: e / sum,
                child: None,
            })
            .collect();

        value
    }

    fn select_or_create_child(&mut self, idx: usize) -> usize {
        let parent_visits = self.nodes[idx].visits.max(1) as f32;
        let num_edges = self.nodes[idx].edges.len();

        let mut best_i = 0;
        let mut best_score = f32::MIN;
        for i in 0..num_edges {
            let edge = &self.nodes[idx].edges[i];
            let (child_visits, child_value_sum) = match edge.child {
                Some(c) => (self.nodes[c].visits, self.nodes[c].value_sum),
                None => (0, 0.0),
            };
            // Q is from the parent's perspective: the child accumulates value
            // from its own (opponent) perspective, so negate it.
            let q = if child_visits > 0 {
                -(child_value_sum / child_visits as f32)
            } else {
                0.0
            };
            let u = C_PUCT * edge.prior * parent_visits.sqrt() / (1.0 + child_visits as f32);
            let score = q + u;
            if score > best_score {
                best_score = score;
                best_i = i;
            }
        }

        if let Some(c) = self.nodes[idx].edges[best_i].child {
            return c;
        }
        let mv = self.nodes[idx].edges[best_i].mv;
        let mut next_state = self.nodes[idx].state.clone();
        next_state.apply_move(mv);
        let new_idx = self.nodes.len();
        self.nodes.push(Self::leaf_node(next_state));
        self.nodes[idx].edges[best_i].child = Some(new_idx);
        new_idx
    }
}
