"""Hair mask tool: drag & drop a photo, get a same-size PNG hair mask."""
import json
import os
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
import webbrowser

import cv2
from flask import Flask, Response, request, send_file

from segment import config, face_landmarks, hair_mask, load_rgb, missing_models, preload, skin_mask, ultra_available

PORT = int(os.environ.get("HAIRMASK_PORT", 5077))
APP_ID = "HairMask"
VERSION = Path(__file__).with_name("VERSION").read_text(encoding="ascii").strip()
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 512 * 2**20  # same limit as editor.js
HOSTS = {f"{name}:{PORT}" for name in ("127.0.0.1", "localhost")}
if PORT == 80:  # browsers omit the default port
    HOSTS |= {"127.0.0.1", "localhost"}

STATIC = Path(__file__).parent / "static"


@app.before_request
def local_only():
    """Keep other websites from using the models, also through DNS rebinding."""
    origin = request.headers.get("Origin")
    # Another HairMask calling /quit sends no Origin. Browsers add it to every POST.
    if request.host not in HOSTS or (origin and origin not in {f"http://{h}" for h in HOSTS}):
        return "Open HairMask from its local address.", 403


@app.errorhandler(413)
def too_large(error):
    return Response("The photo file is too large. The limit is 512 MB.", status=413, mimetype="text/plain")


@app.get("/")
def index():
    return send_file(STATIC / "index.html", max_age=0)


@app.get("/favicon.ico")
def favicon():
    return send_file(STATIC / "icon.ico", mimetype="image/x-icon")


@app.get("/id")
def ident():
    return {"app": APP_ID, "version": VERSION, "pid": os.getpid()}


@app.post("/quit")
def quit_app():
    """Called by a newer HairMask that takes over the port."""
    # The custom header forces a CORS preflight, so web pages cannot close the app.
    if request.headers.get("X-HairMask") != "1" or request.remote_addr != "127.0.0.1":
        return "", 403
    threading.Timer(0.3, lambda: os._exit(0)).start()
    return "", 204


startup_done = threading.Event()
startup_done.set()
preload_failed = False


def warm_up():
    global preload_failed
    try:
        preload()
    except Exception:
        preload_failed = True
        app.logger.exception("Model preload failed")
    finally:
        startup_done.set()


@app.errorhandler(500)
def processing_error(error):
    # Flask already logged the original traceback.
    message = "Processing failed. Check the models and restart HairMask."
    if request.path == "/mask" and request.args.get("precise") == "2":
        message = "Ultra processing failed. Try Precise."
    return Response(message, status=500, mimetype="text/plain")


@app.get("/info")
def info():
    startup_done.wait()
    cfg = config()
    return {**cfg, "version": VERSION, "ultra": ultra_available(),
            "missing": missing_models(cfg["model"]), "preloadFailed": preload_failed}


@app.post("/mask")
def mask():
    try:
        rgb = load_rgb(request.get_data())
    except ValueError as e:
        return str(e), 400
    mode = request.args.get("precise", "1")
    if mode == "2" and not ultra_available():
        return "Ultra is unavailable. Select Precise.", 409
    m = hair_mask(rgb, precise=mode == "1", ultra=mode == "2")
    ok, png = cv2.imencode(".png", m)
    h, w = m.shape[:2]
    return Response(png.tobytes(), mimetype="image/png", headers={"X-Size": f"{w} x {h}"})


@app.post("/skin")
def skin():
    try:
        rgb = load_rgb(request.get_data())
    except ValueError as e:
        return str(e), 400
    ok, png = cv2.imencode(".png", skin_mask(rgb))
    return Response(png.tobytes(), mimetype="image/png")


@app.post("/face")
def face():
    try:
        rgb = load_rgb(request.get_data())
    except ValueError as e:
        return str(e), 400
    pts = face_landmarks(rgb)
    if pts is None:
        return "No face detected.", 404
    h, w = rgb.shape[:2]
    return {"w": w, "h": h, "points": pts}


def _get(path, timeout):
    return urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=timeout)


def _port_busy():
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def take_over_port():
    """Close an older HairMask on PORT, so the newest copy always runs. Exit if another program holds it."""
    if not _port_busy():
        return
    try:
        ok = json.load(_get("/id", 3)).get("app") == APP_ID
    except urllib.error.HTTPError as e:
        # HairMask versions without /id: recognise them by /info.
        ok = False
        if e.code == 404:
            try:
                ok = {"device", "model", "size"} <= json.load(_get("/info", 60)).keys()
            except Exception:
                pass
        if ok:
            sys.exit("Close the older version of HairMask and restart HairMask.bat.")
    except Exception:
        ok = False
    if not ok:
        sys.exit(f"Port {PORT} is in use. Close the other program and restart HairMask.bat.")
    print("Closing the running copy of HairMask...")
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/quit", method="POST", headers={"X-HairMask": "1"})
    try:
        urllib.request.urlopen(req, timeout=5)
    except Exception:
        pass
    for _ in range(50):
        if not _port_busy():
            return
        time.sleep(0.2)
    sys.exit("Close the running HairMask window and restart HairMask.bat.")


def _exclusive_port():
    """Werkzeug sets SO_REUSEADDR, which on Windows lets two servers share a port. Bind exclusively instead."""
    from werkzeug.serving import BaseWSGIServer

    BaseWSGIServer.allow_reuse_address = False
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        bind = BaseWSGIServer.server_bind

        def server_bind(self):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            bind(self)

        BaseWSGIServer.server_bind = server_bind


if __name__ == "__main__":
    take_over_port()
    _exclusive_port()
    startup_done.clear()
    threading.Thread(target=warm_up, daemon=True).start()
    if not os.environ.get("HAIRMASK_NO_BROWSER"):
        threading.Timer(1.0, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}")).start()
    app.run(host="127.0.0.1", port=PORT, threaded=True)
