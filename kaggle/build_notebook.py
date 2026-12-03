"""Builds kaggle/qqq_train.ipynb — a self-contained notebook (model code
inlined, no need to upload model.py separately) that trains QuoridorNet on a
self-play JSONL dataset using whatever GPU Kaggle gives the session, then
exports to a single-file ONNX model in /kaggle/working/.

Run locally: `python build_notebook.py` (writes qqq_train.ipynb next to it).
"""

import json

CELLS = []


def md(text):
    CELLS.append({"cell_type": "markdown", "metadata": {}, "source": text.splitlines(keepends=True)})


def code(text):
    CELLS.append(
        {
            "cell_type": "code",
            "execution_count": None,
            "metadata": {},
            "outputs": [],
            "source": text.splitlines(keepends=True),
        }
    )


md(
    """# qqq — Quoridor net training (Kaggle GPU)

1. Add your self-play `.jsonl` dataset as a Kaggle **Dataset** input to this
   notebook (Add Data → Upload). Set `DATA_GLOB` below to match its path
   under `/kaggle/input/...`.
2. Settings (right panel) → Accelerator → **GPU T4 x2** (or P100). TPU is
   overkill and needs extra `torch_xla` setup for a model this small — skip it.
3. Run All. The last cell writes `/kaggle/working/model.onnx` — download it
   from the Output tab and copy it into `engine/model.onnx` (or
   `models/genN/model.onnx`) locally, then use it with `qqq play-nn` /
   `qqq selfplay-nn` / `scripts/iterate.ps1`.
"""
)

code(
    """import glob
import torch

DATA_GLOB = "/kaggle/input/**/*.jsonl"  # any attached dataset, whatever Kaggle's mount layout
EPOCHS = 20  # ~218k records: fewer passes than the small bootstrap set needed
BATCH_SIZE = 512
LR = 1e-3

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
print("device:", device, "-", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "no GPU found")

data_files = sorted(glob.glob(DATA_GLOB, recursive=True))
print("data files:", data_files)
assert data_files, f"no files matched {DATA_GLOB} -- check your dataset is attached"
"""
)

md("## Model (same architecture as `python/model.py` in the repo)")

code(
    """import numpy as np
import torch.nn as nn

BOARD = 9
WALL = 8
ACTION_SPACE = BOARD * BOARD + WALL * WALL * 2
IN_CHANNELS = 7


def encode_state(state: dict) -> np.ndarray:
    x = np.zeros((IN_CHANNELS, BOARD, BOARD), dtype=np.float32)
    p0, p1 = state["pawns"]
    x[0, p0["r"], p0["c"]] = 1.0
    x[1, p1["r"], p1["c"]] = 1.0
    h_wall = np.array(state["h_wall"], dtype=np.float32)
    v_wall = np.array(state["v_wall"], dtype=np.float32)
    x[2, :WALL, :WALL] = h_wall
    x[3, :WALL, :WALL] = v_wall
    x[4, :, :] = float(state["turn"])
    wl0, wl1 = state["walls_left"]
    x[5, :, :] = wl0 / 10.0
    x[6, :, :] = wl1 / 10.0
    return x


class ResidualBlock(nn.Module):
    def __init__(self, channels: int):
        super().__init__()
        self.conv1 = nn.Conv2d(channels, channels, 3, padding=1)
        self.bn1 = nn.BatchNorm2d(channels)
        self.conv2 = nn.Conv2d(channels, channels, 3, padding=1)
        self.bn2 = nn.BatchNorm2d(channels)

    def forward(self, x):
        residual = x
        x = torch.relu(self.bn1(self.conv1(x)))
        x = self.bn2(self.conv2(x))
        return torch.relu(x + residual)


class QuoridorNet(nn.Module):
    def __init__(self, channels: int = 64, num_blocks: int = 6):
        super().__init__()
        self.stem = nn.Sequential(
            nn.Conv2d(IN_CHANNELS, channels, 3, padding=1),
            nn.BatchNorm2d(channels),
            nn.ReLU(),
        )
        self.blocks = nn.Sequential(*[ResidualBlock(channels) for _ in range(num_blocks)])
        self.policy_head = nn.Sequential(
            nn.Conv2d(channels, 32, 1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Flatten(),
            nn.Linear(32 * BOARD * BOARD, ACTION_SPACE),
        )
        self.value_head = nn.Sequential(
            nn.Conv2d(channels, 32, 1),
            nn.BatchNorm2d(32),
            nn.ReLU(),
            nn.Flatten(),
            nn.Linear(32 * BOARD * BOARD, 64),
            nn.ReLU(),
            nn.Linear(64, 1),
            nn.Tanh(),
        )

    def forward(self, x):
        x = self.stem(x)
        x = self.blocks(x)
        return self.policy_head(x), self.value_head(x).squeeze(-1)
"""
)

md("## Dataset")

code(
    """import json as _json
from torch.utils.data import DataLoader, Dataset


class SelfPlayDataset(Dataset):
    def __init__(self, paths):
        self.records = []
        for path in paths:
            with open(path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line:
                        self.records.append(_json.loads(line))

    def __len__(self):
        return len(self.records)

    def __getitem__(self, idx):
        rec = self.records[idx]
        x = encode_state(rec["state"])
        policy = np.asarray(rec["policy"], dtype=np.float32)
        value = np.float32(rec["value"])
        return x, policy, value


dataset = SelfPlayDataset(data_files)
print("positions:", len(dataset))
loader = DataLoader(dataset, batch_size=BATCH_SIZE, shuffle=True, num_workers=2, pin_memory=True)
"""
)

md("## Train")

code(
    """model = QuoridorNet().to(device)
optimizer = torch.optim.Adam(model.parameters(), lr=LR)

for epoch in range(EPOCHS):
    total_loss = 0.0
    for x, policy_target, value_target in loader:
        x = x.to(device, non_blocking=True)
        policy_target = policy_target.to(device, non_blocking=True)
        value_target = value_target.to(device, non_blocking=True)

        policy_logits, value_pred = model(x)
        log_probs = torch.log_softmax(policy_logits, dim=1)
        policy_loss = -(policy_target * log_probs).sum(dim=1).mean()
        value_loss = torch.nn.functional.mse_loss(value_pred, value_target)
        loss = policy_loss + value_loss

        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        total_loss += loss.item() * x.size(0)

    avg = total_loss / len(dataset)
    if epoch % 5 == 0 or epoch == EPOCHS - 1:
        print(f"epoch {epoch + 1}/{EPOCHS}  loss={avg:.4f}")

torch.save(model.state_dict(), "/kaggle/working/checkpoint.pt")
print("saved /kaggle/working/checkpoint.pt")
"""
)

md("## Export to ONNX (single file — Rust side expects this)")

code(
    """model.eval().to("cpu")
dummy = torch.zeros(1, IN_CHANNELS, BOARD, BOARD)
torch.onnx.export(
    model,
    dummy,
    "/kaggle/working/model.onnx",
    input_names=["board"],
    output_names=["policy_logits", "value"],
    dynamic_axes={"board": {0: "batch"}, "policy_logits": {0: "batch"}, "value": {0: "batch"}},
    opset_version=17,
    dynamo=False,  # keep weights inline in one file
)
print("exported /kaggle/working/model.onnx -- download it from the Output tab")
"""
)

notebook = {
    "cells": CELLS,
    "metadata": {
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python", "version": "3.x"},
        "accelerator": "GPU",
    },
    "nbformat": 4,
    "nbformat_minor": 5,
}

out_path = __file__.replace("build_notebook.py", "qqq_train.ipynb")
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(notebook, f, indent=1)
print(f"wrote {out_path}")
