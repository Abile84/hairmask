r"""Run .venv\Scripts\python.exe tests\brush.py or add --hair for synthetic hair samples, --makeup for the three local portraits or --makeup-sample for the bundled portrait."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading

from flask import request, send_file
from werkzeug.serving import make_server

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import app

done = threading.Event()
result = []
sample = "--makeup-sample" in sys.argv
makeup_tests = sample or "--makeup" in sys.argv
portraits = ("make-up test 1.png", "make-up test 2.jpg", "make-up test 3.jpg")


@app.get("/portrait")
def portrait():
    return send_file(Path(sys.prefix) / "Lib/site-packages/matplotlib/mpl-data/sample_data/grace_hopper.jpg")


@app.get("/makeup-photo/<int:index>")
def makeup_photo(index):
    if not makeup_tests or index >= len(portraits):
        return "", 404
    if sample:
        return portrait()
    return send_file(ROOT / "test" / portraits[index])


@app.post("/result")
def report():
    result.append(request.get_data(as_text=True))
    done.set()
    return ""


@app.get("/brush")
def test_page():
    script, entry = ("makeup.js", "testMakeup") if makeup_tests else ("brush.js", "testBrush")
    if "--hair" in sys.argv:
        script, entry = "hair.js", "testHair"
    js = Path(__file__).with_name(script).read_text(encoding="utf8")
    args = "1" if sample else "true" if "--ultra" in sys.argv and entry == "testBrush" else ""
    js += "\n" + entry + "(" + args + ").catch(e=>e.stack).then(body=>fetch('/result',{method:'POST',body}))"
    html = (ROOT / "static/index.html").read_text(encoding="utf8")
    return html.replace("</body>", "<script>" + js + "</script></body>")


def main():
    edge = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe"
    with make_server("127.0.0.1", 0, app, threaded=True) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
            browser = subprocess.Popen([
                edge, "--headless", "--no-first-run", "--disable-gpu", "--use-angle=swiftshader",
                "--user-data-dir=" + profile, f"http://127.0.0.1:{server.server_port}/brush"
            ], stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                if not done.wait(300):
                    raise TimeoutError("Edge did not report a test result")
                if result[0] != "PASS":
                    raise AssertionError(result[0])
                print("PASS")
            finally:
                browser.terminate()
                browser.wait()
                server.shutdown()


if __name__ == "__main__":
    main()
