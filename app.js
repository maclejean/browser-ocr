// Browser OCR demo — PaddleOCR PP-OCRv5 (mobile) on onnxruntime-web, entirely client-side.
// Extracted from the image-to-text tool at https://tools.mortalspan.com/ocr . MIT License, (c) MortalSpan.
//
// Pipeline (see README): text detection (DB) -> crop each text box -> text recognition (SVTR/CTC) -> paragraph layout.
// All files are served from this folder; nothing is sent anywhere.

const ORT_BASE = new URL('./vendor/ort/', import.meta.url).href;
const MODEL_BASE = new URL('./models/', import.meta.url).href;
const FILES = {
  det: MODEL_BASE + 'ppocr_v5_mobile_det_fp16.onnx', // text detection
  rec: MODEL_BASE + 'ppocr_v5_mobile_rec_w8.onnx',   // text recognition
  dict: MODEL_BASE + 'ppocrv5_dict.txt',             // recognition dictionary (~18k characters)
  wasm: ORT_BASE + 'ort-wasm-simd-threaded.wasm',    // onnxruntime WebAssembly binary
};
const CACHE_NAME = 'browser-ocr-ppocr-v5-mobile-1'; // bump when you swap models so browsers re-download
const MAX_SIDE = 3000; // huge photos are scaled down first (also keeps iOS Safari under its canvas limit)
const DET_MAX = 1280;  // detection runs at most at this long side; recognition still crops the full-resolution image

const $ = id => document.getElementById(id);
const els = { drop: $('drop'), input: $('fileInput'), out: $('output'), copy: $('copyBtn'), clear: $('clearBtn'),
  status: $('status'), prog: $('prog'), preview: $('preview'), layout: $('layout'), info: $('engineInfo') };
const bar = els.prog.querySelector('i');
const mb = n => (n / 1048576).toFixed(1) + ' MB';

function setStatus(msg, kind = '') { els.status.textContent = msg; els.status.className = kind; }
function showProg(frac) { els.prog.style.display = 'block'; bar.style.width = Math.round(Math.min(1, frac) * 100) + '%'; }
function hideProg() { els.prog.style.display = 'none'; bar.style.width = '0'; }

// Download all model files in parallel with one combined progress bar; keep them in Cache Storage for next time.
async function loadFiles() {
  let cache = null;
  try { if ('caches' in window) cache = await caches.open(CACHE_NAME); } catch (e) { /* private mode */ }
  const sizes = {}; const loaded = {};
  const tick = () => {
    const done = Object.values(loaded).reduce((a, b) => a + b, 0);
    const total = Object.values(sizes).reduce((a, b) => a + b, 0) || 1;
    setStatus(`Downloading models ${mb(done)} / ${mb(total)} (first run only, cached afterwards)`); showProg(done / total);
  };
  const one = async ([key, url]) => {
    const hit = cache && await cache.match(url);
    if (hit) return [key, await hit.arrayBuffer()];
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not load ${url} (HTTP ${r.status})`);
    sizes[key] = +r.headers.get('Content-Length') || 0; loaded[key] = 0;
    const reader = r.body.getReader(); const chunks = []; let n = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; loaded[key] = n; tick(); }
    const buf = new Uint8Array(n); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
    if (cache) { try { await cache.put(url, new Response(buf.slice(0))); } catch (e) { /* quota */ } }
    return [key, buf.buffer];
  };
  return Object.fromEntries(await Promise.all(Object.entries(FILES).map(one)));
}

let enginePromise = null;
function engine() {
  if (!enginePromise) enginePromise = (async () => {
    setStatus('Loading the OCR engine…'); showProg(0.02);
    const [ort, eocr, files] = await Promise.all([
      import(ORT_BASE + 'ort.wasm.min.mjs'),
      import('./vendor/esearch-ocr.js'),
      loadFiles(),
    ]);
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.wasmBinary = files.wasm; // already downloaded, so onnxruntime does not fetch it again
    // Multi-threaded WebAssembly needs SharedArrayBuffer, i.e. a cross-origin isolated page (COOP + COEP headers).
    const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    ort.env.wasm.numThreads = threads;
    const ocr = await eocr.init({
      ort,
      det: { input: files.det, ratioFn: img => Math.min(1, DET_MAX / Math.max(img.width, img.height)) },
      rec: { input: files.rec, decodeDic: new TextDecoder().decode(files.dict), optimize: { space: true } },
    });
    els.info.textContent = `onnxruntime-web ${ort.env.versions?.web || ''} · WebAssembly, ${threads} thread${threads > 1 ? 's' : ''}` +
      (self.crossOriginIsolated ? '' : ' (page not cross-origin isolated: serve with COOP/COEP for multi-threading)');
    hideProg(); setStatus('Model ready', 'ok');
    return ocr;
  })().catch(e => { enginePromise = null; throw e; });
  return enginePromise;
}

async function toCanvas(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // transparent PNG -> white background
  g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
  return c;
}

// The recognizer sometimes inserts spaces between Chinese characters: keep spaces next to Latin letters/digits only.
const CJK = '\\u2e80-\\u2fff\\u3000-\\u303f\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef';
const RE_CJK_GAP = new RegExp('([' + CJK + '])[ \\t]+(?=[' + CJK + '])', 'g');
const tidy = s => s.replace(/[ \t]{2,}/g, ' ').replace(RE_CJK_GAP, '$1').trim();
const textOf = r => (els.layout.value === 'lines' ? r.src : r.parragraphs).map(x => tidy(x.text)).join('\n');

let busy = false, queued = null;
function handle(files) {
  files = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
  if (!files.length) { setStatus('Please choose an image file.', 'err'); return; }
  els.out.value = ''; els.preview.innerHTML = '';
  for (const f of files.slice(0, 12)) {
    const im = document.createElement('img'); im.src = URL.createObjectURL(f); im.alt = f.name;
    im.onload = () => URL.revokeObjectURL(im.src); els.preview.appendChild(im);
  }
  queued = files; if (!busy) pump();
}
async function pump() {
  busy = true;
  try { while (queued) { const files = queued; queued = null; await run(files); } } finally { busy = false; }
}
async function run(files) {
  try {
    const ocr = await engine();
    const t0 = performance.now(); const parts = [];
    for (let i = 0; i < files.length; i++) {
      if (queued) return; // a newer selection replaces this one
      setStatus(`Recognizing ${files.length > 1 ? `${i + 1}/${files.length} ` : ''}${files[i].name}…`); showProg(i / files.length);
      const c = await toCanvas(files[i]);
      const r = await ocr.ocr(c);
      c.width = c.height = 0;
      const t = textOf(r).trim();
      parts.push(files.length > 1 ? `--- ${files[i].name} ---\n${t}` : t);
    }
    hideProg();
    const text = parts.join('\n\n').trim();
    els.out.value = text;
    const ms = performance.now() - t0, chars = text.replace(/\s/g, '').length;
    if (chars) setStatus(`Done: ${chars} characters in ${(ms / 1000).toFixed(1)} s`, 'ok');
    else setStatus('No text found. Try a sharper image or crop to the text area.', 'err');
  } catch (e) {
    hideProg(); console.warn(e);
    setStatus('Something went wrong: ' + (e && e.message || e), 'err');
  }
}

els.input.addEventListener('change', () => { handle(Array.from(els.input.files)); els.input.value = ''; });
['dragenter', 'dragover'].forEach(ev => els.drop.addEventListener(ev, e => { e.preventDefault(); els.drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => els.drop.addEventListener(ev, e => { e.preventDefault(); els.drop.classList.remove('over'); }));
els.drop.addEventListener('drop', e => handle(Array.from(e.dataTransfer.files || [])));
els.drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.input.click(); } });
document.addEventListener('paste', e => {
  if (e.target === els.out) return; // normal text paste inside the editor
  const files = Array.from((e.clipboardData || {}).items || []).filter(it => it.kind === 'file' && /^image\//.test(it.type))
    .map((it, i) => { const f = it.getAsFile(); return new File([f], `pasted-image-${i + 1}.png`, { type: f.type }); });
  if (files.length) { e.preventDefault(); handle(files); }
});
els.copy.addEventListener('click', async () => {
  if (!els.out.value) { setStatus('Nothing to copy yet.', 'err'); return; }
  try { await navigator.clipboard.writeText(els.out.value); setStatus('Copied to clipboard', 'ok'); }
  catch (e) { els.out.select(); setStatus('Press Ctrl+C to copy the selected text.'); }
});
els.clear.addEventListener('click', () => { queued = null; els.out.value = ''; els.preview.innerHTML = ''; hideProg(); setStatus(''); });
// Head start: begin loading the engine as soon as the user reaches for the upload area.
const warm = () => engine().catch(() => {});
els.drop.addEventListener('pointerenter', warm, { once: true });
els.drop.addEventListener('focusin', warm, { once: true });

// Small hook for scripted tests (tests/test_demo.py) and for embedding.
window.browserOCR = { engine, handle, recognize: async blob => textOf(await (await engine()).ocr(await toCanvas(blob))) };
