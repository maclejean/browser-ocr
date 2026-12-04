# Third-party notices

This repository's own code (index.html, app.js, serve.py, scripts/, tests/) is MIT-licensed, © MortalSpan.
It bundles the following third-party components under their own licenses:

| Component | Version | Files | License |
|---|---|---|---|
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv5 mobile models | v5 | `models/*.onnx`, `models/ppocrv5_dict.txt` (ONNX conversion via eSearch-OCR; weights re-stored as fp16/int8, see models/README.md) | Apache License 2.0 |
| [eSearch-OCR](https://github.com/xushengfeng/eSearch-OCR) (`esearch-ocr` npm) | 8.5.2 | `vendor/esearch-ocr.js` — **modified**, see below | Apache License 2.0 |
| [onnxruntime-web](https://github.com/microsoft/onnxruntime) | 1.22.0 | `vendor/ort/*` (unmodified) | MIT, see `vendor/ort/LICENSE` |

Apache License 2.0 full text: https://www.apache.org/licenses/LICENSE-2.0

## Changes made to `vendor/esearch-ocr.js` (Apache-2.0 §4(b))
Each change is marked with a `[mortalspan]` / `MortalSpan patch` comment in the file:
1. Removed a no-op `instanceof SharedArrayBuffer` check that throws on pages where SharedArrayBuffer is unavailable (not cross-origin isolated).
2. Detection accepts `det.ratioFn(image)`, so large photos are detected at a capped size while recognition still crops the full-resolution image.
3. CTC decoding keeps each character's frame position and restores word spaces from the frame gap on mixed Chinese/Latin lines (PP-OCRv5 rarely emits the space class there).
