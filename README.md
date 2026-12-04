# browser-ocr

**Chinese & English OCR that runs entirely in the browser** — PaddleOCR PP-OCRv5 models on onnxruntime-web (WebAssembly). Drop, choose or paste an image and get editable text. The image never leaves the page: no upload, no server, no API key.

**Live demo / 在线使用:** [tools.mortalspan.com/ocr](https://tools.mortalspan.com/ocr) (English: [/en/ocr](https://tools.mortalspan.com/en/ocr))

This repository is the minimal, self-contained core of that tool: one HTML page, one ~160-line JavaScript file, the models and the runtime. Clone it, run one Python command, and it works offline.

[中文说明](#中文说明)

---

## Features

- **Chinese + English** (simplified, traditional, digits, punctuation; mixed lines) with the PP-OCRv5 mobile models
- **Runs in the browser** — WebAssembly via [onnxruntime-web](https://onnxruntime.ai/docs/tutorials/web/), multi-threaded when the page is cross-origin isolated
- **No upload** — images are decoded on a `<canvas>` and processed locally; nothing is sent anywhere
- **Small download** — 8.6 MB of models + 11 MB WebAssembly (≈2.5 MB brotli-compressed), cached in Cache Storage after the first run
- Drag & drop, file picker, **Ctrl+V paste**, several images in order
- Two layouts: merged paragraphs or original line breaks
- No build step, no framework, no npm install

## Quick start

```bash
git clone https://github.com/maclejean/browser-ocr.git
cd browser-ocr
python3 serve.py          # http://localhost:8000/
```

Open http://localhost:8000/ and drop one of the images in `samples/`.

### Why a custom server? (COOP / COEP)

onnxruntime-web uses several threads only when `SharedArrayBuffer` is available, and browsers only expose it on **cross-origin isolated** pages. `serve.py` is Python's built-in static server plus these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Any other server works too — the page still runs without the headers, just single-threaded (about 30–40% slower in our tests). Deploying elsewhere:

- **Cloudflare Pages / Netlify** — `_headers` file: `/*` → the two headers above (use `credentialless` instead of `require-corp` if you embed third-party iframes or images)
- **nginx** — `add_header Cross-Origin-Opener-Policy same-origin; add_header Cross-Origin-Embedder-Policy require-corp;`
- Serve `.wasm` as `application/wasm` and `.mjs` as `text/javascript`.

Safari does not support `credentialless`; with `require-corp` it isolates fine.

## How it works

```
image ─► canvas (≤3000 px) ─► 1. text detection ─► 2. crop & rectify each box ─► 3. text recognition ─► 4. layout ─► text
                               DB model, run at                                   SVTR + CTC decode,       lines → paragraphs
                               ≤1280 px long side                                 18k-char dictionary
```

1. **Detection** — the PP-OCRv5 DB detector predicts a text-probability map; boxes are extracted from it. Detection runs on a copy scaled to at most 1280 px on the long side (big photos went from 6.4–7.3 s to 1.5–2.1 s with no accuracy change in our benchmark).
2. **Crop** — each box is cut from the *full-resolution* image and straightened.
3. **Recognition** — the PP-OCRv5 recognizer reads each crop; CTC decoding maps outputs to the dictionary. A small patch restores word spaces on mixed Chinese/Latin lines, and the app drops false spaces between Chinese characters.
4. **Layout** — lines are grouped into paragraphs (or kept as lines).

PaddleOCR's full pipeline also has a **text-direction classifier** (0°/180°). This demo skips it to save a download: upright text and moderate skew are fine, upside-down images are not. eSearch-OCR exposes `initDocDirCls` if you want to add it.

Inference glue comes from [eSearch-OCR](https://github.com/xushengfeng/eSearch-OCR) (`vendor/esearch-ocr.js`, with three small patches listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

### Using it from your own code

```js
await browserOCR.engine();                       // loads runtime + models (cached after first time)
const text = await browserOCR.recognize(fileOrBlob);
```

## Accuracy and speed (honest numbers)

Measured with this exact engine in headless Chromium on a 2-core cloud sandbox (a normal laptop is faster):

| Sample | Character accuracy | Time |
|---|---|---|
| Chinese web screenshot | 100% | ~1–2 s |
| English web screenshot | 99.7% (3 errors) | ~1 s |
| Phone photo of a Chinese notice (784 chars) | 100% | ~5 s |
| Scanned English paragraph (1989 pamphlet) | 100% | ~3.5 s |
| Noisy small-print scan | 90.1% | — |
| Metro timetable (table) | all characters found, reading order only 69.7% | ~6.8 s |

- In a 7-image comparison (web Chinese, English, mixed-language order, phone settings screen, chat screenshot, blurry rotated JPG, noisy scan), PP-OCRv5 averaged **≈98.4%** vs **≈93%** for Tesseract.js (`chi_sim+eng`). Tesseract dropped whole lines on the chat screenshot and inserts spaces between Chinese characters; it was slightly better only on the noisy small-print scan (92.8% vs 90.1%) and is about **3× faster** (0.2–0.8 s vs 0.7–2.5 s).
- The fp16/int8 weights in `models/` matched the original fp32 models on 6 of 7 benchmark images and were one character worse on the degraded one, at 40% of the size.
- `tests/test_demo.py` uploads the two `samples/` images through the real page and requires ≥98% accuracy with no console errors.

## Limitations

- Tables: text is recognized, but cells are read in visual-line order, not column by column (use a table tool for that — see below).
- Spacing around digits in Chinese text is not always perfect (e.g. `2026 年 12 月 4 日`, or `Building B 3楼` → `Building B3 楼`).
- Upside-down images, vertical text and very small or blurry text are weak spots; handwriting was not part of our tests.
- First run downloads ~11 MB (compressed); low-memory phones may struggle with very large photos (images are capped at 3000 px).
- Only Chinese/English dictionaries are bundled; other languages need other PaddleOCR models.

## Rebuilding the models

The committed models can be reproduced byte-for-byte from the upstream release:

```bash
pip install onnx numpy
scripts/rebuild_models.sh          # downloads eSearch-OCR 4.0.0 ppocr_v5_mobile.zip, verifies SHA-256, re-quantizes
scripts/rebuild_models.sh --fp32   # or keep the original 21.3 MB fp32 files
```

## More tools

The same engine powers these free, in-browser tools at **[tools.mortalspan.com](https://tools.mortalspan.com)**:

- [Image to text (OCR)](https://tools.mortalspan.com/ocr) — batch images, TXT download
- [PDF OCR](https://tools.mortalspan.com/pdf-ocr) — scanned PDF to searchable text
- [Image to Excel](https://tools.mortalspan.com/image-to-excel) — table screenshots to spreadsheets

## Credits and licenses

- Code in this repository: **MIT**, © MortalSpan — see [LICENSE](LICENSE)
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv5 models — **Apache-2.0**, © PaddlePaddle Authors
- [eSearch-OCR](https://github.com/xushengfeng/eSearch-OCR) 8.5.2 (modified) and its ONNX model conversion — **Apache-2.0**, © xushengfeng
- [onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.22.0 — **MIT**, © Microsoft Corporation

Details in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Issues and pull requests are welcome.

---

## 中文说明

**纯浏览器端的中英文 OCR（图片转文字）**：PaddleOCR PP-OCRv5 模型 + onnxruntime-web（WebAssembly）。拖入、选择或 Ctrl+V 粘贴图片即可得到可编辑的文字。图片不会上传到任何服务器，无需账号和 API Key。

**在线使用：** [tools.mortalspan.com/ocr](https://tools.mortalspan.com/ocr)

本仓库是该工具的最小可运行核心：一个 HTML、一个约 160 行的 JS、模型和运行时，克隆后一条命令即可离线运行。

### 特点

- 支持**简体、繁体中文和英文**、数字、标点及中英混排
- **浏览器本地运行**：onnxruntime-web 的 WebAssembly 后端，页面跨源隔离时自动多线程
- **不上传**：图片只在本页面的 canvas 中处理
- 下载小：模型 8.6 MB + 引擎 wasm 11 MB（br 压缩后约 2.5 MB），首次加载后存入 Cache Storage
- 拖拽、选择文件、粘贴截图、多张图片按顺序识别；段落合并 / 保留换行两种排版
- 无需构建、无框架、无需 npm

### 快速开始

```bash
git clone https://github.com/maclejean/browser-ocr.git
cd browser-ocr
python3 serve.py   # 打开 http://localhost:8000/
```

`serve.py` 就是 Python 自带的静态服务器，额外加上 `Cross-Origin-Opener-Policy: same-origin` 和 `Cross-Origin-Embedder-Policy: require-corp` 两个响应头。浏览器只有在“跨源隔离”的页面才提供 `SharedArrayBuffer`，onnxruntime-web 需要它来开多线程。不加这两个头也能用，只是单线程（我们实测慢 30–40%）。部署到 Cloudflare Pages / Netlify / nginx 时加上同样的响应头即可（见上文英文部分）。

### 原理

图片 → canvas（长边 ≤3000px）→ ① **文字检测**（DB 模型，检测时长边缩到 ≤1280px，大照片 6.4–7.3 秒降到 1.5–2.1 秒，准确率不变）→ ② 从原图裁出每个文字框并摆正 → ③ **文字识别**（SVTR + CTC 解码，约 1.8 万字字典；补丁恢复中英混排的空格，并去掉汉字之间的误插空格）→ ④ **版面整理**（行合并为段落）。

PaddleOCR 完整流程里还有**方向分类器**（0°/180°），本示例为减小下载量没有加载：正向和轻微倾斜的图片没问题，倒置的图片会识别失败。需要的话可用 eSearch-OCR 的 `initDocDirCls` 加上。

### 准确率与速度（实测）

在 2 核云端沙箱的无头 Chromium 中测试（普通电脑会更快）：中文网页截图 100%、英文网页截图 99.7%、手机拍摄的中文通知（784 字）100%（约 5 秒）、英文扫描段落 100%、噪点小字扫描件 90.1%；表格（地铁时刻表）字都能认出，但阅读顺序准确率只有 69.7%。7 张图对比中 PP-OCRv5 平均约 98.4%，Tesseract.js（chi_sim+eng）约 93%，但 Tesseract 快约 3 倍。仓库里的 fp16/int8 模型体积是原版的 40%，7 张中 6 张结果与 fp32 完全一致，降质样本少 1 个字。

### 局限

- 表格按视觉行读取，不按列；需要表格请用 [图片转 Excel](https://tools.mortalspan.com/image-to-excel)
- 中文里数字两侧的空格偶有偏差（如“2026 年 12 月 4 日”）
- 倒置、竖排、极小或模糊文字是弱项；手写未在我们的测试范围内
- 首次需下载约 11 MB（压缩后）；超大照片会先缩到 3000px，低内存手机仍可能吃力
- 只带中英文字典，其他语言需换用对应的 PaddleOCR 模型

### 更多工具

基于同一引擎的免费在线工具（都在浏览器本地处理）：[图片识别文字](https://tools.mortalspan.com/ocr)、[PDF OCR](https://tools.mortalspan.com/pdf-ocr)、[图片转 Excel](https://tools.mortalspan.com/image-to-excel)，更多工具见 [tools.mortalspan.com](https://tools.mortalspan.com)。

### 致谢与许可证

本仓库代码采用 MIT 许可证（© MortalSpan）。模型来自 PaddleOCR（Apache-2.0），ONNX 转换与推理代码来自 eSearch-OCR（Apache-2.0，有少量修改），运行时为 onnxruntime-web（MIT）。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
