//! Quoridor rules engine: board state, legal move generation, win detection.
//! Board is 9x9 cells (0..9 rows/cols). Walls sit on an 8x8 grid of slots.
//! A wall at slot (r,c) occupies the boundary between cells (r,c)/(r+1,c)/(r,c+1)/(r+1,c+1):
//! - horizontal wall[r][c] blocks edges (r,c)-(r+1,c) and (r,c+1)-(r+1,c+1)
//! - vertical   wall[r][c] blocks edges (r,c)-(r,c+1) and (r+1,c)-(r+1,c+1)

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub mod mcts;
pub mod nn;
pub mod pmcts;

pub const BOARD: usize = 9;
pub const WALL: usize = 8;
pub const WALLS_PER_PLAYER: u8 = 10;

/// Board encoding channels, must match `python/model.py::encode_state` exactly:
/// 0/1 pawn one-hot, 2/3 wall grids, 4 turn, 5/6 walls-left-normalized.
pub const IN_CHANNELS: usize = 7;

/// Flat CHW `f32` tensor (len `IN_CHANNELS * BOARD * BOARD`), same layout
/// numpy's C-order gives for a `(7, 9, 9)` array.
pub fn encode_state(state: &State) -> Vec<f32> {
    let mut x = vec![0f32; IN_CHANNELS * BOARD * BOARD];
    let at = |ch: usize, r: usize, c: usize| ch * BOARD * BOARD + r * BOARD + c;

    x[at(0, state.pawns[0].r as usize, state.pawns[0].c as usize)] = 1.0;
    x[at(1, state.pawns[1].r as usize, state.pawns[1].c as usize)] = 1.0;

    for r in 0..WALL {
        for c in 0..WALL {
            if state.h_wall[r][c] {
                x[at(2, r, c)] = 1.0;
            }
            if state.v_wall[r][c] {
                x[at(3, r, c)] = 1.0;
            }
        }
    }

    let turn_val = state.turn as f32;
    let wl0 = state.walls_left[0] as f32 / WALLS_PER_PLAYER as f32;
    let wl1 = state.walls_left[1] as f32 / WALLS_PER_PLAYER as f32;
    for r in 0..BOARD {
        for c in 0..BOARD {
            x[at(4, r, c)] = turn_val;
            x[at(5, r, c)] = wl0;
            x[at(6, r, c)] = wl1;
        }
    }
    x
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pos {
    pub r: i8,
    pub c: i8,
}

impl Pos {
    fn new(r: i8, c: i8) -> Self {
        Pos { r, c }
    }
    fn in_bounds(&self) -> bool {
        self.r >= 0 && self.r < BOARD as i8 && self.c >= 0 && self.c < BOARD as i8
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Orientation {
    Horizontal,
    Vertical,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Move {
    Step(Pos),
    PlaceWall { r: i8, c: i8, o: Orientation },
}

/// Fixed-size action space for policy targets: 81 pawn-destination cells +
/// 64 horizontal wall slots + 64 vertical wall slots. Most entries are
/// illegal in any given position; the policy vector is zero there.
pub const ACTION_SPACE: usize = BOARD * BOARD + WALL * WALL * 2;

pub fn action_index(mv: &Move) -> usize {
    match *mv {
        Move::Step(p) => (p.r as usize) * BOARD + p.c as usize,
        Move::PlaceWall { r, c, o } => {
            let base = BOARD * BOARD
                + match o {
                    Orientation::Horizontal => 0,
                    Orientation::Vertical => WALL * WALL,
                };
            base + (r as usize) * WALL + c as usize
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct State {
    pub pawns: [Pos; 2],
    pub walls_left: [u8; 2],
    pub h_wall: Vec<Vec<bool>>, // WALL x WALL
    pub v_wall: Vec<Vec<bool>>, // WALL x WALL
    pub turn: usize, // 0 or 1
}

impl State {
    pub fn new() -> Self {
        State {
            // player 0 starts at top (row 0), goal row BOARD-1
            // player 1 starts at bottom (row BOARD-1), goal row 0
            pawns: [
                Pos::new(0, (BOARD / 2) as i8),
                Pos::new((BOARD - 1) as i8, (BOARD / 2) as i8),
            ],
            walls_left: [WALLS_PER_PLAYER, WALLS_PER_PLAYER],
            h_wall: vec![vec![false; WALL]; WALL],
            v_wall: vec![vec![false; WALL]; WALL],
            turn: 0,
        }
    }

    pub fn opponent(&self) -> usize {
        1 - self.turn
    }

    fn goal_row(player: usize) -> i8 {
        if player == 0 {
            (BOARD - 1) as i8
        } else {
            0
        }
    }

    pub fn winner(&self) -> Option<usize> {
        for p in 0..2 {
            if self.pawns[p].r == Self::goal_row(p) {
                return Some(p);
            }
        }
        None
    }

    fn blocked_right(&self, r: i8, c: i8) -> bool {
        // edge (r,c)-(r,c+1), blocked by vertical wall at (r,c) or (r-1,c)
        let mut blocked = false;
        if r >= 0 && c >= 0 && (r as usize) < WALL && (c as usize) < WALL {
            blocked |= self.v_wall[r as usize][c as usize];
        }
        if r - 1 >= 0 && c >= 0 && ((r - 1) as usize) < WALL && (c as usize) < WALL {
            blocked |= self.v_wall[(r - 1) as usize][c as usize];
        }
        blocked
    }

    fn blocked_down(&self, r: i8, c: i8) -> bool {
        // edge (r,c)-(r+1,c), blocked by horizontal wall at (r,c) or (r,c-1)
        let mut blocked = false;
        if r >= 0 && c >= 0 && (r as usize) < WALL && (c as usize) < WALL {
            blocked |= self.h_wall[r as usize][c as usize];
        }
        if r >= 0 && c - 1 >= 0 && (r as usize) < WALL && ((c - 1) as usize) < WALL {
            blocked |= self.h_wall[r as usize][(c - 1) as usize];
        }
        blocked
    }

    /// Can the pawn move directly from `from` to adjacent `to` (no jump logic)?
    fn edge_open(&self, from: Pos, to: Pos) -> bool {
        if !to.in_bounds() {
            return false;
        }
        let dr = to.r - from.r;
        let dc = to.c - from.c;
        match (dr, dc) {
            (0, 1) => !self.blocked_right(from.r, from.c),
            (0, -1) => !self.blocked_right(to.r, to.c),
            (1, 0) => !self.blocked_down(from.r, from.c),
            (-1, 0) => !self.blocked_down(to.r, to.c),
            _ => false,
        }
    }

    pub fn legal_pawn_moves(&self, player: usize) -> Vec<Pos> {
        let me = self.pawns[player];
        let opp = self.pawns[1 - player];
        let dirs = [(0, 1), (0, -1), (1, 0), (-1, 0)];
        let mut moves = Vec::new();

        for (dr, dc) in dirs {
            let step = Pos::new(me.r + dr, me.c + dc);
            if !self.edge_open(me, step) {
                continue;
            }
            if step == opp {
                // try straight jump over opponent
                let jump = Pos::new(opp.r + dr, opp.c + dc);
                if self.edge_open(opp, jump) {
                    moves.push(jump);
                } else {
                    // diagonal jumps
                    let perp = [(dc, dr), (-dc, -dr)]; // perpendicular directions
                    for (pdr, pdc) in perp {
                        let diag = Pos::new(opp.r + pdr, opp.c + pdc);
                        if self.edge_open(opp, diag) {
                            moves.push(diag);
                        }
                    }
                }
            } else {
                moves.push(step);
            }
        }
        moves
    }

    fn wall_overlaps(&self, r: i8, c: i8, o: Orientation) -> bool {
        if r < 0 || c < 0 || r as usize >= WALL || c as usize >= WALL {
            return true;
        }
        let (r, c) = (r as usize, c as usize);
        match o {
            Orientation::Horizontal => {
                if self.h_wall[r][c] {
                    return true;
                }
                if c > 0 && self.h_wall[r][c - 1] {
                    return true;
                }
                if c + 1 < WALL && self.h_wall[r][c + 1] {
                    return true;
                }
                if self.v_wall[r][c] {
                    return true; // crossing at same slot
                }
                false
            }
            Orientation::Vertical => {
                if self.v_wall[r][c] {
                    return true;
                }
                if r > 0 && self.v_wall[r - 1][c] {
                    return true;
                }
                if r + 1 < WALL && self.v_wall[r + 1][c] {
                    return true;
                }
                if self.h_wall[r][c] {
                    return true;
                }
                false
            }
        }
    }

    fn has_path(&self, player: usize) -> bool {
        let start = self.pawns[player];
        let goal_row = Self::goal_row(player);
        let mut visited = vec![vec![false; BOARD]; BOARD];
        let mut q = VecDeque::new();
        visited[start.r as usize][start.c as usize] = true;
        q.push_back(start);
        while let Some(cur) = q.pop_front() {
            if cur.r == goal_row {
                return true;
            }
            for (dr, dc) in [(0, 1), (0, -1), (1, 0), (-1, 0)] {
                let next = Pos::new(cur.r + dr, cur.c + dc);
                if next.in_bounds()
                    && !visited[next.r as usize][next.c as usize]
                    && self.edge_open(cur, next)
                {
                    visited[next.r as usize][next.c as usize] = true;
                    q.push_back(next);
                }
            }
        }
        false
    }

    /// Shortest-path distance to the goal row, ignoring the opponent (pure
    /// maze distance through open edges). `has_path` is a cheap yes/no for
    /// wall-legality checks; this is the same BFS but keeping the distance,
    /// for scoring how good a position is instead of just whether it's legal.
    pub fn path_length(&self, player: usize) -> usize {
        let start = self.pawns[player];
        let goal_row = Self::goal_row(player);
        let mut dist = vec![vec![usize::MAX; BOARD]; BOARD];
        let mut q = VecDeque::new();
        dist[start.r as usize][start.c as usize] = 0;
        q.push_back(start);
        while let Some(cur) = q.pop_front() {
            if cur.r == goal_row {
                return dist[cur.r as usize][cur.c as usize];
            }
            for (dr, dc) in [(0, 1), (0, -1), (1, 0), (-1, 0)] {
                let next = Pos::new(cur.r + dr, cur.c + dc);
                if next.in_bounds()
                    && dist[next.r as usize][next.c as usize] == usize::MAX
                    && self.edge_open(cur, next)
                {
                    dist[next.r as usize][next.c as usize] =
                        dist[cur.r as usize][cur.c as usize] + 1;
                    q.push_back(next);
                }
            }
        }
        BOARD * BOARD // unreachable in practice: wall legality guarantees a path
    }

    pub fn legal_wall_moves(&self, player: usize) -> Vec<(i8, i8, Orientation)> {
        if self.walls_left[player] == 0 {
            return Vec::new();
        }
        let mut out = Vec::new();
        for r in 0..WALL as i8 {
            for c in 0..WALL as i8 {
                for o in [Orientation::Horizontal, Orientation::Vertical] {
                    if self.wall_overlaps(r, c, o) {
                        continue;
                    }
                    let mut trial = self.clone();
                    trial.set_wall(r, c, o, true);
                    if trial.has_path(0) && trial.has_path(1) {
                        out.push((r, c, o));
                    }
                }
            }
        }
        out
    }

    fn set_wall(&mut self, r: i8, c: i8, o: Orientation, val: bool) {
        let (r, c) = (r as usize, c as usize);
        match o {
            Orientation::Horizontal => self.h_wall[r][c] = val,
            Orientation::Vertical => self.v_wall[r][c] = val,
        }
    }

    pub fn legal_moves(&self) -> Vec<Move> {
        let mut out: Vec<Move> = self
            .legal_pawn_moves(self.turn)
            .into_iter()
            .map(Move::Step)
            .collect();
        out.extend(
            self.legal_wall_moves(self.turn)
                .into_iter()
                .map(|(r, c, o)| Move::PlaceWall { r, c, o }),
        );
        out
    }

    pub fn apply_move(&mut self, mv: Move) {
        match mv {
            Move::Step(p) => self.pawns[self.turn] = p,
            Move::PlaceWall { r, c, o } => {
                self.set_wall(r, c, o, true);
                self.walls_left[self.turn] -= 1;
            }
        }
        self.turn = 1 - self.turn;
    }
}

impl Default for State {
    fn default() -> Self {
        Self::new()
    }
}
