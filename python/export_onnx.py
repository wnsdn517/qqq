"""Export a trained checkpoint to ONNX for loading back into Rust (`ort` crate).

Usage:
    python export_onnx.py --checkpoint checkpoint.pt --out ../engine/model.onnx
"""

import argparse

import torch

from model import BOARD, IN_CHANNELS, QuoridorNet


def export(checkpoint_path: str, out_path: str):
    model = QuoridorNet()
    model.load_state_dict(torch.load(checkpoint_path, map_location="cpu"))
    model.eval()

    dummy = torch.zeros(1, IN_CHANNELS, BOARD, BOARD)
    torch.onnx.export(
        model,
        dummy,
        out_path,
        input_names=["board"],
        output_names=["policy_logits", "value"],
        dynamic_axes={"board": {0: "batch"}, "policy_logits": {0: "batch"}, "value": {0: "batch"}},
        opset_version=17,
        dynamo=False,  # keeps weights inline in one .onnx file (model is tiny);
        # the dynamo=True exporter writes a sibling <name>.onnx.data file
        # referenced by that literal filename, which breaks if the .onnx
        # file is later copied/renamed (hit this with scripts/iterate.ps1).
    )
    print(f"exported ONNX model to {out_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", default="checkpoint.pt")
    parser.add_argument("--out", default="../engine/model.onnx")
    args = parser.parse_args()
    export(args.checkpoint, args.out)
