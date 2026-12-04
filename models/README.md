# Models

| File | Size | What |
|---|---|---|
| `ppocr_v5_mobile_det_fp16.onnx` | 2.5 MB | PP-OCRv5 mobile text detection (DB), conv weights stored as fp16 |
| `ppocr_v5_mobile_rec_w8.onnx` | 6.0 MB | PP-OCRv5 mobile text recognition (CTC), MatMul weights per-column int8, conv fp16 |
| `ppocrv5_dict.txt` | 74 KB | Recognition dictionary (Chinese, English, digits, symbols) |

Origin: PaddlePaddle/PaddleOCR PP-OCRv5 (Apache-2.0), converted to ONNX and packaged by
[xushengfeng/eSearch-OCR](https://github.com/xushengfeng/eSearch-OCR) (Apache-2.0), release
[4.0.0 `ppocr_v5_mobile.zip`](https://github.com/xushengfeng/eSearch-OCR/releases/download/4.0.0/ppocr_v5_mobile.zip).
The weights were then re-stored with `scripts/quantize.py` to cut the download from 21.3 MB to 8.6 MB.
`scripts/rebuild_models.sh` reproduces these exact files byte-for-byte from the upstream zip (checked 2026-12).
