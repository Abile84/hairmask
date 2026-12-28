"""Hair mask tool: drag & drop a photo, get a same-size PNG hair mask."""
import hashlib
import json
import mimetypes
import os
import select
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

from segment import (Cancelled, config, face_landmarks, hair_mask, heic_to_png, load_rgb, missing_models, preload,
                     skin_mask, ultra_available)

PORT = int(os.environ.get("HAIRMASK_PORT", 5077))
APP_ID = "HairMask"
VERSION = Path(__file__).with_name("VERSION").read_text(encoding="ascii").strip()
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 512 * 2**20  # same limit as files.js
HOSTS = {f"{name}:{PORT}" for name in ("127.0.0.1", "localhost")}
if PORT == 80:  # browsers omit the default port
    HOSTS |= {"127.0.0.1", "localhost"}

STATIC = Path(__file__).parent / "static"
# Flask reads the types from the Windows registry, where another program may have changed this one.
# Browsers refuse modules with any other type.
mimetypes.add_type("text/javascript", ".js")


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


@app.errorhandler(Cancelled)
def cancelled(error):
    return "", 499  # nobody reads it


class BadPhoto(ValueError):
    pass


@app.errorhandler(BadPhoto)
def bad_photo(error):
    return Response(str(error), status=400, mimetype="text/plain")


PHOTO_SECONDS = 60  # an idle HairMask does not hold on to a large decoded photo
_photo_lock = threading.Lock()
_photo = None  # (digest, pixels) of the last photo
_photo_timer = None


def _forget_photo():
    global _photo
    with _photo_lock:
        _photo = None


def _posted_photo():
    """Decode the photo once for the mask, skin and face requests that arrive together."""
    global _photo, _photo_timer
    data = request.get_data()
    digest = hashlib.sha256(data).digest()
    with _photo_lock:
        if _photo is None or _photo[0] != digest:
            _photo = None  # free the previous one first
            try:
                rgb = load_rgb(data)
            except ValueError as e:
                raise BadPhoto(str(e)) from e
            _photo = digest, rgb
        if _photo_timer:
            _photo_timer.cancel()
        _photo_timer = threading.Timer(PHOTO_SECONDS, _forget_photo)
        _photo_timer.daemon = True
        _photo_timer.start()
        return _photo[1]


def _hung_up():
    """A function telling whether the browser has closed the connection of this request."""
    connection = request.environ.get("werkzeug.socket")

    def check():
        if connection is None:
            return False
        try:
            # The request was read in full: more input can only be the end of the connection.
            return bool(select.select([connection], [], [], 0)[0]) and not connection.recv(1, socket.MSG_PEEK)
        except (OSError, ValueError):
            return True

    return check


@app.post("/mask")
def mask():
    mode = request.args.get("precise", "1")
    rgb = _posted_photo()
    if mode == "2" and not ultra_available():
        return "Ultra is unavailable. Select Precise.", 409
    m = hair_mask(rgb, precise=mode == "1", ultra=mode == "2", abandoned=_hung_up())
    ok, png = cv2.imencode(".png", m)
    h, w = m.shape[:2]
    return Response(png.tobytes(), mimetype="image/png", headers={"X-Size": f"{w} x {h}"})


@app.post("/skin")
def skin():
    ok, png = cv2.imencode(".png", skin_mask(_posted_photo(), abandoned=_hung_up()))
    return Response(png.tobytes(), mimetype="image/png")


@app.post("/face")
def face():
    rgb = _posted_photo()
    faces = face_landmarks(rgb, abandoned=_hung_up())
    if not faces:
        return "No face detected.", 404
    h, w = rgb.shape[:2]
    return {"w": w, "h": h, "faces": faces}


@app.post("/convert")
def convert():
    """HEIC to PNG, for browsers that cannot decode it."""
    try:
        return Response(heic_to_png(request.get_data()), mimetype="image/png")
    except ImportError:
        return Response("HEIC support is not installed. Run setup.bat.", status=501, mimetype="text/plain")
    except ValueError as e:
        raise BadPhoto(str(e)) from e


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
