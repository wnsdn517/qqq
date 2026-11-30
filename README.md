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
- `python/`: training pipeline, verified end-to-end on this machine (CPU-only
  PyTorch). `model.py` defines the board encoding (7x9x9 planes) and a small
  ResNet policy/value net; `train.py` trains on a `selfplay.jsonl`;
  `export_onnx.py` exports a checkpoint to ONNX. A 60-game / 400-iteration
  self-play run (2731 positions) trained for 3 epochs (loss 5.42 → 3.22) and
  exported cleanly to `engine/model.onnx` (passes `onnx.checker`) — this was
  only a smoke test of the pipeline, not a real training run.
  - On Windows with a non-UTF-8 console (e.g. Korean locale), run
    `export_onnx.py` with `$env:PYTHONUTF8=1` set — torch.onnx's dynamo
    exporter prints a `✅` that crashes `cp949` stdout otherwise.

## Roadmap
1. ~~Verify engine correctness~~ — basic self-play runs to completion with
   legal moves; still want targeted unit tests for jump/diagonal-jump edge
   cases and wall-blocking.
2. ~~Self-play data export~~ — done (`qqq selfplay`).
3. ~~Python training~~ — pipeline verified end-to-end (see above).
4. ~~Export to ONNX~~ — done.
5. ~~Load it back into Rust~~ — done. `engine/src/pmcts.rs` is a PUCT search
   (AlphaZero-style: Q + c_puct·P·sqrt(N_parent)/(1+N_child)) guided by
   `engine/src/nn.rs`'s `OnnxEvaluator` (wraps an `ort` session). `qqq play-nn
   <model_path> [iterations]` plays a game with it. Smoke-tested against the
   barely-trained model from step 3 — ran 200 plies with no crashes, but
   played weakly (oscillated without making progress), which is expected from
   a model trained on one 60-game dataset for 3 epochs, not a pipeline bug.
6. **The actual strength loop**: generate a much larger self-play dataset
   using `play-nn`-style PUCT self-play (not yet wired as a `selfplay`
   variant — currently `qqq selfplay` still uses the random-rollout `mcts`),
   retrain on it, export, repeat. Track strength with Elo via round-robin
   between checkpoints. This iteration is where real strength comes from;
   everything before this point was plumbing.

## Build
```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"  # until the shell is restarted
cargo build --release
.\target\release\qqq.exe 800                                    # play one game
.\target\release\qqq.exe selfplay 20 400 data\selfplay.jsonl     # generate training data
```
