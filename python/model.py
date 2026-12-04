"""Policy/value network and board encoding for the qqq self-play records.

Board encoding (7 x 9 x 9), built straight from the Rust `State` JSON:
  0: pawn 0 position (one-hot)
  1: pawn 1 position (one-hot)
  2: horizontal walls (8x8, zero-padded to 9x9 on the right/bottom)
  3: vertical walls   (8x8, zero-padded to 9x9 on the right/bottom)
  4: whose turn it is (constant plane, 0 or 1)
  5: player 0 walls remaining / 10 (constant plane)
  6: player 1 walls remaining / 10 (constant plane)

ACTION_SPACE (209) mirrors `engine::action_index`:
  [0, 81)   pawn destination cell  (row * 9 + col)
  [81, 145) horizontal wall at slot (row * 8 + col)
  [145, 209) vertical wall at slot (row * 8 + col)
"""

import numpy as np
import torch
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
    def __init__(self, channels: int = 64, num_blocks: int = 6, in_channels: int = IN_CHANNELS):
        super().__init__()
        self.stem = nn.Sequential(
            nn.Conv2d(in_channels, channels, 3, padding=1),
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
        policy_logits = self.policy_head(x)
        value = self.value_head(x).squeeze(-1)
        return policy_logits, value
