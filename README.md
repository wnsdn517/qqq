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
  BFS), win detection. `ACTION_SPACE` / `action_index` give a fixed 209-slot
  action encoding (81 pawn destinations + 64 horizontal + 64 vertical wall
  slots) used as the policy target.
- `engine/src/mcts.rs`: baseline MCTS with **random rollouts** (no neural net
  yet) — a correctness/playability baseline, not the final strength target.
  `Mcts::search_with_policy` also returns the root's visit-count distribution
  for training. Rollouts use a cheap sampler (`sample_rollout_move`, mostly
  pawn steps, occasional sampled wall) rather than enumerating all 128 wall
  slots every step — the naive version made self-play impractically slow.
- `qqq/`: CLI.
  - `qqq [iterations]` — plays one MCTS-vs-MCTS game, printing the board.
  - `qqq selfplay [num_games] [iterations] [out_path]` — runs self-play games
    and writes one JSON line per ply to `out_path` (default
    `data/selfplay.jsonl`): `{"state": <State>, "policy": [209 floats],
    "value": ±1/0}`, value from the mover's eventual-outcome perspective.
- `python/`: training skeleton (not yet run — PyTorch isn't installed on this
  machine, see chat). `model.py` defines the board encoding (7x9x9 planes) and
  a small ResNet policy/value net; `train.py` trains on a `selfplay.jsonl`;
  `export_onnx.py` exports a checkpoint to ONNX for Rust to load back.

## Roadmap
1. ~~Verify engine correctness~~ — basic self-play runs to completion with
   legal moves; still want targeted unit tests for jump/diagonal-jump edge
   cases and wall-blocking.
2. ~~Self-play data export~~ — done (`qqq selfplay`).
3. **Python training** — install `python/requirements.txt`, generate a larger
   self-play dataset, run `train.py`. Untested until PyTorch is installed.
4. **Export to ONNX**, load it back into Rust (`ort` crate) to replace random
   rollouts with network-guided MCTS (PUCT).
5. **Iterate**: generate self-play with the new network, retrain, repeat.
   Track strength with Elo via round-robin between checkpoints.

## Build
```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"  # until the shell is restarted
cargo build --release
.\target\release\qqq.exe 800                                    # play one game
.\target\release\qqq.exe selfplay 20 400 data\selfplay.jsonl     # generate training data
```
