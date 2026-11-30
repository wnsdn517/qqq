"""Train QuoridorNet on self-play records produced by `qqq selfplay`.

Usage:
    python train.py --data ../data/selfplay.jsonl --out checkpoint.pt
"""

import argparse
import json

import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset

from model import QuoridorNet, encode_state


class SelfPlayDataset(Dataset):
    def __init__(self, path: str):
        self.records = []
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    self.records.append(json.loads(line))

    def __len__(self):
        return len(self.records)

    def __getitem__(self, idx):
        rec = self.records[idx]
        x = encode_state(rec["state"])
        policy = np.asarray(rec["policy"], dtype=np.float32)
        value = np.float32(rec["value"])
        return x, policy, value


def train(data_path: str, out_path: str, epochs: int, batch_size: int, lr: float):
    dataset = SelfPlayDataset(data_path)
    loader = DataLoader(dataset, batch_size=batch_size, shuffle=True)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = QuoridorNet().to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)

    for epoch in range(epochs):
        total_loss = 0.0
        for x, policy_target, value_target in loader:
            x = x.to(device)
            policy_target = policy_target.to(device)
            value_target = value_target.to(device)

            policy_logits, value_pred = model(x)
            log_probs = torch.log_softmax(policy_logits, dim=1)
            policy_loss = -(policy_target * log_probs).sum(dim=1).mean()
            value_loss = torch.nn.functional.mse_loss(value_pred, value_target)
            loss = policy_loss + value_loss

            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            total_loss += loss.item() * x.size(0)

        print(f"epoch {epoch + 1}/{epochs}  loss={total_loss / len(dataset):.4f}")

    torch.save(model.state_dict(), out_path)
    print(f"saved checkpoint to {out_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="../data/selfplay.jsonl")
    parser.add_argument("--out", default="checkpoint.pt")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=256)
    parser.add_argument("--lr", type=float, default=1e-3)
    args = parser.parse_args()
    train(args.data, args.out, args.epochs, args.batch_size, args.lr)
