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
6. ~~The actual strength loop~~ — `qqq selfplay-nn` generates data with
   PUCT+network self-play instead of random rollouts; `qqq arena` plays two
   ONNX models against each other (alternating colors) to decide whether a
   freshly retrained candidate should replace the current champion; both are
   wired together in `scripts/iterate.ps1`, which runs generations of
   self-play → train → export → arena → promote-or-reject, keeping
   `models/genN/model.onnx` per generation and copying the final champion
   back to `engine/model.onnx`. This is where real strength actually comes
   from — run it with large `-Games`/`-Iterations`/`-Generations` and enough
   wall-clock time (CPU-only on this machine; a GPU or many more iterations
   would help a lot). Known gotcha: torch.onnx's exporter writes weights to a
   sibling `<name>.onnx.data` file referenced *by that literal filename*
   inside the `.onnx` proto, so each generation lives in its own
   `models/genN/` directory with a fixed `model.onnx` name rather than being
   renamed — renaming only the `.onnx` file breaks that reference.
7. **Scale up — in progress**. The loop above is proven correct but at toy
   scale produces no real strength: even a model retrained on an 80-game
   (8779-position) real-outcome dataset for 25 epochs still couldn't finish
   a game within 200 plies against itself (PUCT, 300 sims/move) — barely any
   net progress toward either goal row. Root cause: with this little
   training, the value head outputs ~0 everywhere and the policy is close to
   uniform over the ~125 legal moves (mostly wall placements), so PUCT has no
   real signal to follow. The random-rollout `mcts` baseline (no network at
   all) is currently *stronger* than the undertrained network, because an
   actual random playout to a real terminal state is a more informative
   signal than an untrained value estimate.
   - `kaggle/`: offloads the training step (not self-play — that stays local,
     it's CPU-bound Rust and doesn't benefit from a GPU) to a free Kaggle
     GPU, which is much faster than this machine's CPU-only PyTorch. See
     `kaggle/README.md`. `kaggle/build_notebook.py` generates
     `kaggle/qqq_train.ipynb` (self-contained — model code inlined).
   - Fixed `export_onnx.py` to pass `dynamo=False`, keeping the exported
     ONNX as a single file instead of splitting weights into a sibling
     `<name>.onnx.data` referenced by literal filename (that split was the
     reason `scripts/iterate.ps1` needs per-generation directories at all —
     now unnecessary going forward, though the script still handles it for
     any old `.onnx.data` companions).
   - Next: generate a much larger self-play dataset locally (hundreds of
     games), train it properly on Kaggle's GPU (tens of epochs in minutes
     instead of CPU-hours), and check again whether NN-guided self-play can
     actually finish games before switching `scripts/iterate.ps1` over to
     NN self-play generations.

## Build
```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"  # until the shell is restarted
cargo build --release
.\target\release\qqq.exe 800                                       # play one game (random-rollout MCTS)
.\target\release\qqq.exe selfplay 20 400 data\selfplay.jsonl       # generate training data (random rollouts)
.\target\release\qqq.exe play-nn engine\model.onnx 400             # play one game with the NN-guided PUCT search
.\target\release\qqq.exe selfplay-nn engine\model.onnx 20 400 data\gen.jsonl   # self-play data with the NN
.\target\release\qqq.exe arena models\genA\model.onnx models\genB\model.onnx 20 400  # compare two checkpoints

# full self-play -> train -> export -> evaluate -> promote loop:
powershell -File scripts\iterate.ps1 -Generations 5 -Games 100 -Iterations 400 -ArenaGames 30
```

## Web games (local preview)
The static site in `web/` is published to GitHub Pages with clean URLs
(`web/<game>.html` becomes `/<game>/`). A plain static server rooted at `web/`
therefore 404s on `/<game>/`, so use the included zero-dependency server:

```powershell
.\serve.cmd            # http://localhost:8000/
node tools\serve.mjs --port 8799
```

Both `/<game>/` and `/<game>.html` work, including `?room=CODE` invite links.
