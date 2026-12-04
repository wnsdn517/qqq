"""Train/fine-tune the AlphaZero-loop net on binary records from scripts/az.

Record layout (1070 bytes, see scripts/az/common.js):
  648 x uint8 canonical input planes (8 x 9 x 9)
  209 x uint16 policy (/65535)
  float32 value (mover's view)

Holds out a validation split (by file tail) and adds left-right mirroring
as augmentation. Exports ONNX with the same IO names as before
(board -> policy_logits, value).

Usage:
  python az_train.py --data a.bin b.bin --out ckpt.pt --onnx model.onnx
                     [--init prev.pt] [--epochs 4] [--lr 1e-3]
"""

import argparse
import time

import numpy as np
import torch
import torch.nn.functional as F

from model import QuoridorNet

PLANES, CELLS, ACTIONS = 8, 81, 209
INPUT = PLANES * CELLS
REC = INPUT + ACTIONS * 2 + 4


def load(paths, max_records=None):
    xs, ps, vs = [], [], []
    for p in paths:
        raw = np.fromfile(p, dtype=np.uint8)
        n = len(raw) // REC
        raw = raw[: n * REC].reshape(n, REC)
        xs.append(raw[:, :INPUT])
        ps.append(raw[:, INPUT : INPUT + ACTIONS * 2].copy().view("<u2"))
        vs.append(raw[:, INPUT + ACTIONS * 2 :].copy().view("<f4")[:, 0])
    x, p, v = np.concatenate(xs), np.concatenate(ps), np.concatenate(vs)
    if max_records and len(x) > max_records:  # keep the newest
        x, p, v = x[-max_records:], p[-max_records:], v[-max_records:]
    return x, p, v


def to_float(xu8: torch.Tensor) -> torch.Tensor:
    """Must match common.js toFloat()."""
    x = xu8.float().view(-1, PLANES, 9, 9)
    d = x[:, 4:6]
    x = torch.cat([x[:, :4], torch.where(d == 255, torch.full_like(d, 40.0), d) / 20.0, x[:, 6:] / 10.0], 1)
    return x


# Left-right mirror: cells c -> 8-c, wall slots c -> 7-c (inside the 8x8 corner).
def mirror_x(x: torch.Tensor) -> torch.Tensor:
    y = x.clone()
    for pl in (0, 1, 4, 5):
        y[:, pl] = x[:, pl].flip(-1)
    for pl in (2, 3):
        y[:, pl, :8, :8] = x[:, pl, :8, :8].flip(-1)
    return y


MIRROR_ACT = np.zeros(ACTIONS, dtype=np.int64)
for a in range(ACTIONS):
    if a < 81:
        r, c = divmod(a, 9)
        MIRROR_ACT[a] = r * 9 + (8 - c)
    else:
        k = a - 81
        base, w = 81 + (k // 64) * 64, k % 64
        r, c = divmod(w, 8)
        MIRROR_ACT[a] = base + r * 8 + (7 - c)


def run(args):
    torch.set_num_threads(args.threads)
    x, p, v = load(args.data, args.max_records)
    n = len(x)
    rng = np.random.default_rng(0)
    idx = rng.permutation(n)
    nval = max(1000, int(n * 0.05))
    val_idx, tr_idx = idx[:nval], idx[nval:]
    print(f"{n} records, train {len(tr_idx)}, val {nval}")

    X = torch.from_numpy(x)
    P = torch.from_numpy(p.astype(np.float32) / 65535.0)
    P = P / P.sum(1, keepdim=True).clamp_min(1e-6)
    V = torch.from_numpy(v.astype(np.float32))
    mact = torch.from_numpy(MIRROR_ACT)

    model = QuoridorNet(channels=args.channels, num_blocks=args.blocks, in_channels=PLANES)
    if args.init:
        model.load_state_dict(torch.load(args.init, map_location="cpu"))
        print("init from", args.init)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    steps = args.epochs * (len(tr_idx) // args.batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=max(1, steps), pct_start=0.1)

    def losses(bi, train):
        xb = to_float(X[bi])
        pb, vb = P[bi], V[bi]
        if train:
            m = torch.rand(len(bi)) < 0.5
            if m.any():
                xb[m] = mirror_x(xb[m])
                pb = pb.clone()
                pb[m] = pb[m][:, torch.argsort(mact)]
        logits, val = model(xb)
        pl = -(pb * F.log_softmax(logits, 1)).sum(1).mean()
        vl = F.mse_loss(val, vb)
        return pl, vl

    best = None
    for ep in range(args.epochs):
        model.train()
        t0 = time.time()
        perm = torch.from_numpy(rng.permutation(tr_idx))
        tp = tv = 0.0
        nb = len(perm) // args.batch
        for b in range(nb):
            bi = perm[b * args.batch : (b + 1) * args.batch]
            pl, vl = losses(bi, True)
            loss = pl + vl
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            tp += pl.item()
            tv += vl.item()
        model.eval()
        with torch.no_grad():
            vp = vv = 0.0
            vi = torch.from_numpy(val_idx)
            chunks = list(vi.split(2048))
            for bi in chunks:
                pl, vl = losses(bi, False)
                vp += pl.item() * len(bi)
                vv += vl.item() * len(bi)
            vp /= nval
            vv /= nval
        print(f"epoch {ep + 1}/{args.epochs} train p {tp / nb:.3f} v {tv / nb:.3f} | val p {vp:.3f} v {vv:.3f} | {time.time() - t0:.0f}s", flush=True)
        if best is None or vp + vv < best:
            best = vp + vv
            torch.save(model.state_dict(), args.out)
    print("saved", args.out, "best val", round(best, 4))

    model.load_state_dict(torch.load(args.out, map_location="cpu"))
    model.eval()
    torch.onnx.export(
        model,
        torch.zeros(1, PLANES, 9, 9),
        args.onnx,
        input_names=["board"],
        output_names=["policy_logits", "value"],
        dynamic_axes={"board": {0: "batch"}, "policy_logits": {0: "batch"}, "value": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )
    print("exported", args.onnx)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", nargs="+", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--onnx", required=True)
    ap.add_argument("--init")
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--batch", type=int, default=512)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--channels", type=int, default=64)
    ap.add_argument("--blocks", type=int, default=6)
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--max-records", type=int, default=600000)
    run(ap.parse_args())
