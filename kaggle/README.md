# Training qqq's net on Kaggle's free GPU

Kaggle gives free GPU (P100 / T4x2) sessions, much faster than this
machine's CPU-only PyTorch for the training step. Self-play data generation
(the Rust engine) doesn't benefit from a GPU, so the split is:

- **Local**: generate self-play data (`qqq selfplay` / `qqq selfplay-nn`).
- **Kaggle**: train on that data with a GPU, export ONNX.
- **Local**: copy the ONNX model back into `engine/model.onnx` (or a
  `models/genN/model.onnx` generation directory) and continue the Rust loop.

## Steps
1. Go to kaggle.com and sign in.
2. New Notebook → File → Import Notebook → upload `qqq_train.ipynb` from
   this folder (rebuild it with `python build_notebook.py` if you change it).
3. Add Data (right panel) → Upload a new dataset → upload your self-play
   `.jsonl` file(s) (e.g. `data/bootstrap2.jsonl`). Kaggle will mount it at
   `/kaggle/input/<dataset-name>/...`.
4. In the first code cell, confirm `DATA_GLOB` matches where your file
   landed (the cell prints the matched files when run, so you'll see
   immediately if it's wrong).
5. Settings (right panel) → Accelerator → **GPU T4 x2** (or P100). Skip TPU
   — it needs `torch_xla` and this model is too small to benefit from it.
6. Run All.
7. Output tab → download `model.onnx` (and `checkpoint.pt` if you want to
   keep training it further later).
8. Copy `model.onnx` to this repo, e.g.:
   ```powershell
   Copy-Item path\to\downloaded\model.onnx C:\dev\qqq\engine\model.onnx -Force
   ```
   Then test it: `.\target\release\qqq.exe play-nn engine\model.onnx 400`.

## Why not TPU
TPU needs `torch_xla`, which complicates the training script for not much
benefit here — QuoridorNet is a small 6-block ResNet on a 9x9 input; a free
Kaggle GPU already trains it in a tiny fraction of the time a TPU setup would
cost in complexity. Revisit TPU only if the model/data grow much larger.

## Session limits to plan around
Kaggle GPU sessions have a ~9-12 hour continuous run cap and a weekly GPU
quota (roughly 30h/week as of writing). That's fine for "upload data, train
for a few hours, download result" in chunks, but not for an always-on
self-play/train loop — keep that orchestration (`scripts/iterate.ps1`)
running locally, and just swap in Kaggle-trained checkpoints at the training
step when you want a speed boost.
