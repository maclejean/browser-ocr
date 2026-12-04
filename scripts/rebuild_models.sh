#!/usr/bin/env bash
# Re-create models/ from the upstream release, so you don't have to trust the committed binaries.
# Source: PP-OCRv5 mobile ONNX models (converted from PaddlePaddle/PaddleOCR, Apache-2.0),
# packaged by xushengfeng/eSearch-OCR release 4.0.0 (ppocr_v5_mobile.zip, 18.6 MB, 21.3 MB unzipped).
# Requires: curl, unzip, python3 with `pip install onnx numpy`.
set -euo pipefail
cd "$(dirname "$0")/.."
URL=https://github.com/xushengfeng/eSearch-OCR/releases/download/4.0.0/ppocr_v5_mobile.zip
SHA256=d0f37e8f301c873bd568c310df8b157049575f92201662a4c6cc4d2293fcda44
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fL -o "$TMP/m.zip" "$URL"
echo "$SHA256  $TMP/m.zip" | sha256sum -c -
unzip -q "$TMP/m.zip" -d "$TMP"
mkdir -p models
if [ "${1:-}" = "--fp32" ]; then
  # Original full-precision files (21.3 MB). Point FILES in app.js at these names if you use them.
  cp "$TMP"/ppocr_v5_mobile_det.onnx "$TMP"/ppocr_v5_mobile_rec.onnx "$TMP"/ppocrv5_dict.txt models/
else
  # Smaller weights used by the demo (8.6 MB): det conv weights fp16, rec MatMul weights per-column int8, rec conv fp16.
  python3 scripts/quantize.py "$TMP/ppocr_v5_mobile_det.onnx" models/ppocr_v5_mobile_det_fp16.onnx fp16
  python3 scripts/quantize.py "$TMP/ppocr_v5_mobile_rec.onnx" models/ppocr_v5_mobile_rec_w8.onnx int8only:MatMul
  cp "$TMP/ppocrv5_dict.txt" models/
fi
ls -l models
