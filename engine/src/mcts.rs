//! Baseline MCTS with random rollouts (no neural net yet).
//! Replace the rollout policy with a trained value/policy network later
//! (see python/ for training, export to ONNX, load via `ort` or `tch-rs`).

use crate::{Move, Orientation, Pos, State, WALL};
use rand::seq::SliceRandom;
use rand::Rng;

const ROLLOUT_MOVE_CAP: usize = 40;
const UCT_C: f64 = 1.41421356; // sqrt(2)

/// Value from player 0's perspective: +1/-1 would be an actual win/loss
/// (handled separately); this is the continuous fallback when a rollout
/// doesn't reach a terminal state, scored from the race distances instead
/// of thrown away as a flat "draw" — negative favors player 1.
fn race_value(state: &State) -> f64 {
    let d0 = state.path_length(0) as f64;
    let d1 = state.path_length(1) as f64;
    ((d1 - d0) / 8.0).clamp(-1.0, 1.0)
}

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
    /// Among legal pawn steps, keep only the ones that actually reach the
    /// shortest remaining path to the goal (ties included, so lateral
    /// maneuvering around the opponent is still possible) — never a step
    /// that knowingly backtracks. Without this, a retreating step and a
    /// genuine advance looked about equally good for many iterations in a
    /// row (the eventual race outcome barely differs either way over a
    /// full rollout), so the AI could wander for turns within sight of its
    /// own goal instead of just walking in.
    fn best_pawn_steps(state: &State, player: usize) -> Vec<Pos> {
        let moves = state.legal_pawn_moves(player);
        let mut best_len = usize::MAX;
        let mut best = Vec::new();
        for &m in &moves {
            let mut trial = state.clone();
            trial.pawns[player] = m;
            let len = trial.path_length(player);
            if len < best_len {
                best_len = len;
                best = vec![m];
            } else if len == best_len {
                best.push(m);
            }
        }
        best
    }

    fn new_node(state: State, parent: Option<usize>, mv_from_parent: Option<Move>) -> Node {
        let player_to_move = state.turn;
        // Don't even offer walls as branches to explore when the player to
        // move is already even with or ahead of the opponent in the race:
        // blocking never gets you to your own goal, only walking there
        // does, so a wall is never worth it here. With ~100+ wall slots
        // competing against a handful of pawn steps for a few hundred
        // iterations of search budget, including them anyway diluted the
        // budget so much that the search couldn't reliably tell a real
        // advance apart from a pointless detour.
        let opponent = 1 - player_to_move;
        let mut untried: Vec<Move> = Self::best_pawn_steps(&state, player_to_move)
            .into_iter()
            .map(Move::Step)
            .collect();
        if state.path_length(player_to_move) > state.path_length(opponent) {
            untried.extend(
                state
                    .legal_wall_moves(player_to_move)
                    .into_iter()
                    .map(|(r, c, o)| Move::PlaceWall { r, c, o }),
            );
        }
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
        let (mv, _) = Self::search_with_policy(root_state, iterations, rng);
        mv
    }

    /// Runs MCTS from `root_state` and returns the greedy-best move plus the
    /// root's visit-count distribution as `(Move, visits)` pairs — the
    /// training target for a policy network (normalize by total visits).
    /// Self-play should usually sample from this distribution rather than
    /// always taking the returned `Move`, for exploration diversity.
    pub fn search_with_policy(
        root_state: &State,
        iterations: u32,
        rng: &mut impl Rng,
    ) -> (Move, Vec<(Move, u32)>) {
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
        let best = *root
            .children
            .iter()
            .max_by_key(|&&idx| mcts.nodes[idx].visits)
            .expect("root must have children if any legal move exists");

        let policy = root
            .children
            .iter()
            .map(|&idx| {
                let mv = mcts.nodes[idx].mv_from_parent.unwrap();
                (mv, mcts.nodes[idx].visits)
            })
            .collect();

        (mcts.nodes[best].mv_from_parent.unwrap(), policy)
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
        // Try every pawn-step option before any of the 100+ wall options:
        // with only a few hundred iterations total, a flat random pick
        // spreads the budget so thin over all legal moves that "just
        // advance" was barely ever sampled, and the AI effectively never
        // moved its own pawn even when nothing else mattered.
        let i = node
            .untried
            .iter()
            .position(|mv| matches!(mv, Move::Step(_)))
            .unwrap_or_else(|| {
                // Walls vastly outnumber pawn steps, so with a fixed
                // iteration budget most of them only ever get expanded
                // once, in whatever order they land in. Spend that one
                // shot where it counts: sample a handful of the untried
                // walls and expand the one that actually lengthens the
                // opponent's path the most, instead of a random one.
                let opponent = 1 - node.player_to_move;
                let base_path = node.state.path_length(opponent);
                let sample_size = node.untried.len().min(10);
                let mut best_idx = None;
                let mut best_gain: i64 = i64::MIN;
                for _ in 0..sample_size {
                    let j = rng.gen_range(0..node.untried.len());
                    if let Move::PlaceWall { r, c, o } = node.untried[j] {
                        let mut trial = node.state.clone();
                        trial.set_wall(r, c, o, true);
                        let gain = trial.path_length(opponent) as i64 - base_path as i64;
                        if gain > best_gain {
                            best_gain = gain;
                            best_idx = Some(j);
                        }
                    }
                }
                best_idx.unwrap_or_else(|| rng.gen_range(0..node.untried.len()))
            });
        let mover = node.player_to_move;
        let old_r = node.state.pawns[mover].r;
        let mv = node.untried.swap_remove(i);
        let mut next_state = node.state.clone();
        next_state.apply_move(mv);
        let child_idx = self.nodes.len();
        let mut child = Self::new_node(next_state, Some(idx), Some(mv));
        // Seed a step that actually advances the mover toward their own
        // goal with a small virtual prior (as if it already had one
        // favorable rollout) instead of starting dead level with a
        // sideways or backward step. With only a handful of pawn-step
        // options and a lot of rollout noise, "walk toward the goal" and
        // "shuffle sideways" otherwise looked about equally good for many
        // iterations in a row, which is how the AI ended up stalled one
        // row from its own goal instead of just finishing.
        if let Move::Step(p) = mv {
            let forward = if mover == 0 { p.r > old_r } else { p.r < old_r };
            if forward {
                child.visits = 1;
                child.wins = 0.55;
            }
        }
        self.nodes.push(child);
        self.nodes[idx].children.push(child_idx);
        child_idx
    }

    /// Runs a rollout and returns its value from player 0's perspective:
    /// +1/-1 for an actual win/loss, else `race_value` scored from the race
    /// distances instead of being thrown away as a flat "draw".
    fn rollout(&self, idx: usize, rng: &mut impl Rng) -> f64 {
        let mut state = self.nodes[idx].state.clone();
        let mut steps = 0;
        loop {
            if let Some(w) = state.winner() {
                // A win in 2 more plies and a win in 20 more plies both
                // used to come back as a flat 1.0: nothing in the value
                // ever preferred actually finishing over shuffling forever
                // as long as the opponent wasn't catching up, which is
                // exactly how the AI got stuck oscillating one row from
                // its own goal. Discount the win/loss slightly by how long
                // the rollout took, small enough that a win still always
                // beats a race_value estimate, but enough to break ties in
                // favor of the faster finish.
                let urgency = 0.1 * (1.0 - steps as f64 / ROLLOUT_MOVE_CAP as f64);
                return if w == 0 { 1.0 - urgency } else { -1.0 + urgency };
            }
            if steps >= ROLLOUT_MOVE_CAP {
                return race_value(&state);
            }
            let mv = match Self::sample_rollout_move(&state, rng) {
                Some(mv) => mv,
                None => return race_value(&state),
            };
            state.apply_move(mv);
            steps += 1;
        }
    }

    /// Cheap random-move sampler for rollouts only: avoids enumerating all 128
    /// wall slots (each requiring two path BFS checks) on every single step,
    /// which made rollouts the dominant cost of a search. Mostly samples a
    /// pawn step (O(1)); occasionally tries a handful of random wall slots.
    fn sample_rollout_move(state: &State, rng: &mut impl Rng) -> Option<Move> {
        let player = state.turn;
        let pawn_moves = state.legal_pawn_moves(player);

        // Always take an immediate win. Without this, a random simulated
        // opponent "forgets" to step onto the goal row even when it's
        // sitting right there, so a real threat barely looks dangerous in
        // the resulting statistics.
        if let Some(&winning) = pawn_moves.iter().find(|p| p.r == State::goal_row(player)) {
            return Some(Move::Step(winning));
        }

        let opponent = 1 - player;
        let my_path = state.path_length(player);
        let opp_path_for_gate = state.path_length(opponent);
        // Walls only pay for themselves when you're not already winning the
        // race outright: if your own path to the goal is already as short
        // as or shorter than theirs, spending a turn blocking instead of
        // walking gives up ground for nothing, since blocking alone never
        // gets you to your own goal — only walking there does.
        if state.walls_left[player] > 0 && my_path > opp_path_for_gate && rng.gen_bool(0.25) {
            // Sample wall candidates clustered around the opponent's pawn
            // instead of uniformly over the whole board, and keep the one
            // that actually lengthens their path the most: a wall far from
            // the action is legal but useless, and used to win the race
            // against a genuinely blocking one almost half the time under
            // pure random sampling.
            // A wall is only worth spending (it's a non-renewable resource,
            // max 10) when it beats the baseline of just walking one step
            // forward yourself (always worth exactly 1 unit of race value
            // here) — else the AI happily keeps "blocking" an opponent who
            // isn't even threatening, burns through all its walls on
            // marginal +1 detours, and never actually finishes the race it
            // was already winning.
            let opp = state.pawns[opponent];
            let base_path = opp_path_for_gate;
            let mut best: Option<Move> = None;
            let mut best_gain: i64 = 1;
            for _ in 0..10 {
                let r = (opp.r as i8 + rng.gen_range(-3..=3)).clamp(0, WALL as i8 - 1);
                let c = (opp.c as i8 + rng.gen_range(-3..=3)).clamp(0, WALL as i8 - 1);
                let o = if rng.gen_bool(0.5) {
                    Orientation::Horizontal
                } else {
                    Orientation::Vertical
                };
                if state.wall_overlaps(r, c, o) {
                    continue;
                }
                let mut trial = state.clone();
                trial.set_wall(r, c, o, true);
                if !trial.has_path(0) || !trial.has_path(1) {
                    continue;
                }
                let gain = trial.path_length(opponent) as i64 - base_path as i64;
                if gain > best_gain {
                    best_gain = gain;
                    best = Some(Move::PlaceWall { r, c, o });
                }
            }
            if let Some(mv) = best {
                return Some(mv);
            }
        }

        // Prefer a step that actually advances toward the goal row over a
        // sideways/backward one (e.g. a forced detour around the opponent).
        // Without this, the fallback pawn move was uniform-random among all
        // legal steps, so rollouts modeled a player wandering sideways just
        // as often as making real progress — which made the tree search
        // undervalue "just walk to the goal", so once a wall-heavy AI ran
        // out of walls it kept shuffling instead of finishing a race it had
        // already won on paper.
        let my_r = state.pawns[player].r;
        let advancing: Vec<_> = pawn_moves
            .iter()
            .copied()
            .filter(|p| if player == 0 { p.r > my_r } else { p.r < my_r })
            .collect();
        if !advancing.is_empty() {
            return advancing.choose(rng).map(|&p| Move::Step(p));
        }
        pawn_moves.choose(rng).map(|&p| Move::Step(p))
    }

    fn backpropagate(&mut self, idx: usize, player0_value: f64) {
        // node.player_to_move is whoever moves *next* from this node, so the
        // player who made the move that produced this node is the other one.
        let mut cur = Some(idx);
        while let Some(i) = cur {
            let node = &mut self.nodes[i];
            node.visits += 1;
            let mover = 1 - node.player_to_move;
            let value_for_mover = if mover == 0 { player0_value } else { -player0_value };
            node.wins += (value_for_mover + 1.0) / 2.0; // rescale -1..1 to 0..1 so Q=wins/visits
            cur = node.parent;
        }
    }
}
