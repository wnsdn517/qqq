"""AlphaZero-style generations: self-play -> train -> gate.

  python scripts/az/loop.py --start 1 --gens 5 [--games 400] [--window 4]

Expects models/az/gen{start-1}.pt/.onnx as the current champion
(gen0 = supervised bootstrap, see python/az_train.py). Each generation:
  1. self-play with the champion -> data/az/gen{g}.bin
  2. fine-tune the champion on the newest `window` generations
  3. arena candidate vs champion; promote at >= 55%
State lives in models/az/champion.txt so the loop can be resumed.
"""

import argparse
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
AZ = ROOT / "scripts" / "az"
DATA = ROOT / "data" / "az"
MODELS = ROOT / "models" / "az"


def sh(cmd, cwd, log):
    print(">", " ".join(map(str, cmd)), flush=True)
    with open(log, "a", encoding="utf-8") as f:
        p = subprocess.Popen(list(map(str, cmd)), cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        out = []
        for line in p.stdout:
            f.write(line)
            out.append(line)
            if "RESULT" in line or "epoch" in line or "wrote" in line or line.startswith(("saved", "exported")):
                print("  " + line.rstrip(), flush=True)
        if p.wait():
            sys.exit(f"failed: {cmd}")
    return "".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--gens", type=int, default=3)
    ap.add_argument("--games", type=int, default=400)
    ap.add_argument("--full-sims", type=int, default=320)
    ap.add_argument("--window", type=int, default=4)
    ap.add_argument("--arena-games", type=int, default=40)
    ap.add_argument("--arena-ms", type=int, default=300)
    ap.add_argument("--epochs", type=int, default=3)
    a = ap.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    champ_file = MODELS / "champion.txt"
    champ = champ_file.read_text().strip() if champ_file.exists() else f"gen{a.start - 1}"
    for g in range(a.start, a.start + a.gens):
        log = MODELS / f"gen{g}.log"
        print(f"=== generation {g} (champion {champ})", flush=True)
        data = DATA / f"gen{g}.bin"
        sh(["node", "selfplay.js", MODELS / f"{champ}.onnx", a.games, data, a.full_sims, 64, 8, g], AZ, log)
        window = sorted(DATA.glob("gen*.bin"), key=lambda p: int(re.findall(r"\d+", p.stem)[0]))
        window = [p for p in window if p.stem != "gen0_boot"][-a.window:]
        sh([sys.executable, "az_train.py", "--data", *window, "--init", MODELS / f"{champ}.pt",
            "--out", MODELS / f"gen{g}.pt", "--onnx", MODELS / f"gen{g}.onnx",
            "--epochs", a.epochs, "--lr", 5e-4], ROOT / "python", log)
        out = sh(["node", "arena.js", MODELS / f"gen{g}.onnx", MODELS / f"{champ}.onnx", a.arena_games, a.arena_ms, 8], AZ, log)
        m = re.search(r"RESULT A ([\d.]+)/(\d+)", out)
        rate = float(m.group(1)) / int(m.group(2))
        if rate >= 0.55:
            champ = f"gen{g}"
            champ_file.write_text(champ)
            print(f"  promoted gen{g} ({rate:.0%})", flush=True)
        else:
            print(f"  kept {champ} (candidate {rate:.0%})", flush=True)


if __name__ == "__main__":
    main()
