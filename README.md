# qqq — Quoridor-playing AI

Goal: the strongest Quoridor agent feasible, via an AlphaZero-style pipeline
(MCTS search guided by a learned policy/value network, trained through self-play).

## Why this architecture
- Quoridor's branching factor is far smaller than chess/Go, so a self-play
  pipeline converges with much less compute.
- A learned value/policy function beats hand-written heuristics once enough
  self-play data exists.

## Current state
- `engine/`: Rust library with full Quoridor rules — pawn moves (incl.
  straight/diagonal jumps), wall placement (overlap + path-blocking checks via
  BFS), win detection.
- `engine/src/mcts.rs`: baseline MCTS with **random rollouts** (no neural net
  yet). This is a correctness/playability baseline, not the final strength
  target.
- `qqq/`: CLI (`cargo run -p qqq -- <iterations>`) that plays MCTS vs MCTS and
  prints the board, to sanity-check the rules engine.

## Roadmap
1. **Verify engine correctness** — unit tests for jump/diagonal-jump edge
   cases and wall-blocking (a wall placement that would leave a player with
   zero path must be illegal).
2. **Self-play data export** — add a mode to `qqq` that runs MCTS self-play
   games and writes `(board_state, visit_count_policy, outcome)` records to
   `data/*.jsonl`.
3. **Python training** (`python/`, PyTorch) — small CNN/ResNet over the board
   encoding (pawn positions, remaining walls, wall grid) producing a policy
   over legal moves and a scalar value. Train on self-play records.
4. **Export to ONNX**, load it back into Rust (`ort` crate) to replace random
   rollouts with network-guided MCTS (PUCT).
5. **Iterate**: generate self-play with the new network, retrain, repeat.
   Track strength with Elo via round-robin between checkpoints.

## Build
Requires the Rust toolchain (not yet installed on this machine — see chat).

```powershell
cargo build
cargo run -p qqq -- 800
```
