#!/usr/bin/env python3
"""End-to-end check: start serve.py, open the demo in headless Chromium, upload each
sample image through the real file input and compare the text with the expected one.

  pip install playwright && python -m playwright install chromium
  python3 tests/test_demo.py [--chromium /usr/bin/chromium] [image expected.txt ...]
"""
import difflib
import pathlib
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 8765
SAMPLES = [
    (ROOT / "samples/zh.png", ROOT / "samples/zh.txt"),
    (ROOT / "samples/en.png", ROOT / "samples/en.txt"),
]


def norm(s):
    return "".join(s.split())


def main():
    args = sys.argv[1:]
    exe = None
    if args[:1] == ["--chromium"]:
        exe, args = args[1], args[2:]
    samples = SAMPLES if not args else [(pathlib.Path(a), pathlib.Path(b)) for a, b in zip(args[::2], args[1::2])]
    server = subprocess.Popen([sys.executable, str(ROOT / "serve.py"), str(PORT)], stdout=subprocess.DEVNULL)
    time.sleep(1)
    errors, failed = [], 0
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=exe, args=["--no-sandbox", "--no-proxy-server"])
            page = browser.new_page()
            page.on("console", lambda m: m.type in ("error", "warning") and errors.append(f"{m.type}: {m.text}"))
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.goto(f"http://localhost:{PORT}/")
            print("crossOriginIsolated:", page.evaluate("self.crossOriginIsolated"))
            for img, exp in samples:
                t0 = time.time()
                page.set_input_files("#fileInput", str(img))
                page.wait_for_function("document.getElementById('status').className !== '' && /Done|No text|wrong/.test(document.getElementById('status').textContent)", timeout=180000)
                got = page.input_value("#output")
                want = exp.read_text(encoding="utf-8")
                ratio = difflib.SequenceMatcher(None, norm(got), norm(want)).ratio()
                ok = ratio >= 0.98
                failed += not ok
                print(f"\n[{'PASS' if ok else 'FAIL'}] {img.name}  accuracy {ratio:.3f}  {time.time() - t0:.1f}s")
                print("status:", page.text_content("#status"))
                print(got)
                page.click("#clearBtn")
            print("\nengine:", page.text_content("#engineInfo"))
            browser.close()
    finally:
        server.terminate()
    print("console errors/warnings:", errors or "none")
    sys.exit(1 if failed or any(e.startswith(("error", "pageerror")) for e in errors) else 0)


if __name__ == "__main__":
    main()
