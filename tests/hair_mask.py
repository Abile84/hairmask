r"""Run with .venv\Scripts\python.exe tests\hair_mask.py."""
import os
import sys
import tempfile
import unittest
from functools import partial
from pathlib import Path
from unittest.mock import patch

import numpy as np
from compare_masks import difference

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import segment


def display_p3():
    """Minimal matrix profile with the P3 primaries, adapted to D50."""
    import struct

    def fixed(*values):
        return b"".join(struct.pack(">i", round(v * 65536)) for v in values)

    curve = b"para" + bytes(4) + struct.pack(">HH", 3, 0) + fixed(2.4, 1 / 1.055, .055 / 1.055, 1 / 12.92, .04045)
    tags = {b"desc": b"desc" + bytes(4) + struct.pack(">I", 3) + b"P3\0" + bytes(78),
            b"cprt": b"text" + bytes(4) + b"-\0", b"wtpt": b"XYZ " + bytes(4) + fixed(.9642, 1, .8249),
            b"rXYZ": b"XYZ " + bytes(4) + fixed(.51512, .24120, -.00105),
            b"gXYZ": b"XYZ " + bytes(4) + fixed(.29198, .69225, .04189),
            b"bXYZ": b"XYZ " + bytes(4) + fixed(.15710, .06657, .78407),
            b"rTRC": curve, b"gTRC": curve, b"bTRC": curve}
    table, body = struct.pack(">I", len(tags)), b""
    for name, data in tags.items():
        table += name + struct.pack(">II", 132 + 12 * len(tags) + len(body), len(data))
        body += data + bytes(-len(data) % 4)
    header = struct.pack(">I4sI4s4s4s", 132 + 12 * len(tags) + len(body), bytes(4), 0x02100000, b"mntr", b"RGB ", b"XYZ ")
    header += struct.pack(">6H", 2026, 1, 1, 0, 0, 0) + b"acsp" + bytes(28) + fixed(.9642, 1, .8249)
    return header.ljust(128, b"\0") + table + body


class HairMaskTests(unittest.TestCase):
    def client(self, app):
        client = app.app.test_client()
        client.open = partial(client.open, base_url=f"http://127.0.0.1:{app.PORT}")
        return client

    def test_javascript_type(self):
        import app
        # Browsers refuse modules with another type.
        with self.client(app).get("/static/editor.js") as response:
            self.assertEqual(response.mimetype, "text/javascript")

    def test_only_local_requests(self):
        import app
        client = self.client(app)
        local = f"localhost:{app.PORT}"
        with patch.object(app, "load_rgb"), patch.object(app, "hair_mask", return_value=np.zeros((4, 4), np.uint8)) as run:
            for headers, status in [({}, 200), ({"Host": local, "Origin": f"http://{local}"}, 200),
                                    ({"Host": "evil.example"}, 403), ({"Host": f"evil.example:{app.PORT}"}, 403),
                                    ({"Origin": "https://evil.example"}, 403), ({"Origin": "null"}, 403),
                                    ({"Origin": "http://localhost:1"}, 403)]:
                run.reset_mock()
                self.assertEqual(client.post("/mask?precise=0", headers=headers).status_code, status, headers)
                self.assertEqual(run.called, status == 200)
        with patch.object(app.threading, "Timer") as timer:
            self.assertEqual(client.post("/quit").status_code, 403)
            self.assertEqual(client.post("/quit", headers={"X-HairMask": "1"}).status_code, 204)
            timer.assert_called_once()

    def test_size_limits(self):
        import app
        client = self.client(app)
        with patch.dict(app.app.config, MAX_CONTENT_LENGTH=10):
            response = client.post("/mask", data=b"x" * 11)
        self.assertEqual((response.status_code, response.mimetype), (413, "text/plain"))
        with patch.object(segment, "MAX_PIXELS", 15):
            response = client.post("/face", data=self.png(np.zeros((4, 4), np.uint8)))
        self.assertEqual(response.status_code, 400)
        self.assertIn("too large", response.text)

    def png(self, pixels):
        import io
        from PIL import Image
        out = io.BytesIO()
        Image.fromarray(pixels).save(out, "PNG")
        return out.getvalue()

    def test_image_formats(self):
        gray = segment.load_rgb(self.png(np.array([[0, 257, 32896, 65535]], np.uint16)))
        self.assertEqual(gray[0].tolist(), [[v] * 3 for v in (0, 1, 128, 255)])
        rgba = np.array([[[255, 0, 0, 0], [255, 0, 0, 255], [0, 0, 0, 128]]], np.uint8)
        clear, solid, half = segment.load_rgb(self.png(rgba))[0].tolist()
        self.assertEqual((clear, solid), ([255] * 3, [255, 0, 0]))
        self.assertTrue(all(abs(v - 127) <= 1 for v in half))
        rgb = np.random.default_rng(1).integers(0, 256, (9, 7, 3), np.uint8)
        np.testing.assert_array_equal(segment.load_rgb(self.png(rgb)), rgb)
        with self.assertRaisesRegex(ValueError, "Invalid image"):
            segment.load_rgb(self.png(rgb)[:-40])

    def test_photo_is_decoded_once(self):
        import app
        client = self.client(app)
        app._forget_photo()
        first, second = (self.png(np.full((4, 4, 3), v, np.uint8)) for v in (10, 20))
        with patch.object(app, "load_rgb", wraps=segment.load_rgb) as load, \
                patch.object(app, "hair_mask", return_value=np.zeros((4, 4), np.uint8)), \
                patch.object(app, "skin_mask", side_effect=lambda rgb, **_: rgb[..., 0]) as skin, \
                patch.object(app, "face_landmarks", return_value=[]):
            for route in ("/mask?precise=0", "/skin", "/face"):
                client.post(route, data=first)
            self.assertEqual(load.call_count, 1)
            client.post("/skin", data=second)
            self.assertEqual((load.call_count, skin.call_args[0][0].max()), (2, 20))
            self.assertEqual(client.post("/skin", data=b"broken").status_code, 400)
        app._forget_photo()
        self.assertIsNone(app._photo)

    def test_closed_connection_stops_the_work(self):
        import socket
        import threading
        import time
        import app
        from werkzeug.serving import make_server

        started, resume, log = threading.Event(), threading.Event(), []

        def predict(rgb, **_):
            log.append("start")
            started.set()
            resume.wait(10)
            segment._checkpoint()
            log.append("end")
            return None, np.zeros(rgb.shape[:2], np.float32)

        server = make_server("127.0.0.1", 0, app.app, threaded=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        body = self.png(np.zeros((4, 4, 3), np.uint8))

        def ask():
            s = socket.create_connection(("127.0.0.1", server.port), timeout=10)
            s.sendall(f"POST /mask HTTP/1.1\r\nHost: 127.0.0.1:{server.port}\r\n"
                      f"Content-Length: {len(body)}\r\n\r\n".encode() + body)
            return s

        try:
            with patch.object(app, "HOSTS", {f"127.0.0.1:{server.port}"}), \
                    patch.object(segment, "_predict", side_effect=predict):
                running = ask()
                self.assertTrue(started.wait(10))
                queued = ask()
                deadline = time.time() + 10
                while segment._jobs.empty() and time.time() < deadline:
                    time.sleep(.01)
                running.close()
                queued.close()
                kept = ask()
                time.sleep(.2)
                resume.set()
                self.assertIn(b"200", kept.recv(100))
                kept.close()
        finally:
            server.shutdown()
        # The first stops midway, the second never starts, the third completes.
        self.assertEqual(log, ["start", "start", "end"])

    def test_every_face_is_refined_once(self):
        def face(x, size):
            grid = np.linspace(0, size, 478, dtype=np.float32)
            return np.stack([grid + x, grid + 20], 1)

        small, large = face(10, 30), face(100, 60)
        whole = [small, large, face(101, 58)]  # the last two are the same person

        def detect(rgb, box):
            return whole if box == (0, 0, 200, 120) else [small, large]

        with patch.object(segment, "_detect_faces", side_effect=detect):
            found = segment.face_landmarks(np.zeros((120, 200, 3), np.uint8))
        self.assertEqual([len(f) for f in found], [478, 478])
        self.assertEqual([round(f[0][0]) for f in found], [100, 10])
        with patch.object(segment, "_detect_faces", return_value=[]), \
                patch.object(segment, "_confidences", return_value=np.zeros((120, 200, 6), np.float32)):
            self.assertEqual(segment.face_landmarks(np.zeros((120, 200, 3), np.uint8)), [])

    def test_heic(self):
        import io
        import app
        import pillow_heif
        from PIL import Image

        pixels = np.zeros((64, 96, 3), np.uint8)
        pixels[:, :48] = [200, 60, 40]
        pixels[:, 48:] = [40, 60, 200]
        pillow_heif.register_heif_opener()

        def heic(**options):
            out = io.BytesIO()
            Image.fromarray(pixels).save(out, "HEIF", quality=100, chroma=444, **options)
            return out.getvalue()

        client = self.client(app)

        def convert(data):
            response = client.post("/convert", data=data)
            self.assertEqual((response.status_code, response.mimetype), (200, "image/png"), response.data[:80])
            image = Image.open(io.BytesIO(response.data))
            self.assertNotIn("icc_profile", image.info)
            np.testing.assert_array_equal(segment.load_rgb(response.data), np.asarray(image))
            return np.asarray(image).astype(int)

        plain = convert(heic())
        self.assertEqual(plain.shape, (64, 96, 3))
        self.assertLess(abs(plain[32, 20] - pixels[32, 20]).max(), 6)
        exif = Image.Exif()
        exif[0x0112] = 6  # turn clockwise to display
        turned = convert(heic(exif=exif.tobytes()))
        self.assertEqual(turned.shape, (96, 64, 3))
        self.assertLess(abs(turned[20, 32] - pixels[32, 20]).max(), 6)
        self.assertLess(abs(turned[80, 32] - pixels[32, 80]).max(), 6)
        # The same numbers in Display P3 are a more saturated red in sRGB.
        wide = convert(heic(icc_profile=display_p3()))
        self.assertGreater(wide[32, 20][0], 210)
        self.assertLess(wide[32, 20][1], 50)
        for broken in (heic()[:400], b"not a photo"):
            response = client.post("/convert", data=broken)
            self.assertEqual((response.status_code, response.text), (400, "Invalid image"))
        with patch.object(app, "heic_to_png", side_effect=ImportError):
            self.assertEqual(client.post("/convert", data=b"").status_code, 501)

    def test_version_endpoints(self):
        import app
        version = (ROOT / "VERSION").read_text().strip()
        self.assertRegex(version, r"^\d+\.\d+\.\d+$")
        client = self.client(app)
        self.assertEqual(client.get("/id").json["version"], version)
        with patch.object(app, "config", return_value={"model": "small"}), patch.object(app, "ultra_available", return_value=False):
            self.assertEqual(client.get("/info").json["version"], version)

    def test_model_errors(self):
        import app
        client = self.client(app)
        with patch.object(app, "load_rgb"), self.assertLogs(app.app.logger, level="ERROR"):
            for route, fn in [("/mask?precise=0", "hair_mask"), ("/mask?precise=1", "hair_mask"),
                              ("/skin", "skin_mask"), ("/face", "face_landmarks")]:
                with patch.object(app, fn, side_effect=RuntimeError("internal detail")):
                    response = client.post(route)
                    self.assertEqual(response.status_code, 500)
                    self.assertEqual(response.mimetype, "text/plain")
                    self.assertNotIn(b"internal detail", response.data)

    def test_missing_models(self):
        with patch.object(Path, "is_file", return_value=False):
            missing = segment.missing_models("small")
        self.assertIn("face_landmarker.task", missing)
        self.assertIn("vitmatte-small/model.safetensors", missing)

    def test_vitmatte_base_requires_both_files(self):
        with tempfile.TemporaryDirectory() as folder, \
                patch.object(segment, "MODELS", Path(folder)), \
                patch.dict(os.environ, HAIRMASK_DEVICE="cpu", HAIRMASK_MATTE_MODEL="base"), \
                patch.dict(sys.modules, torch=unittest.mock.Mock()), \
                patch.object(segment, "_cfg", None):
            base = Path(folder) / "vitmatte-base"
            base.mkdir()
            (base / "model.safetensors").touch()
            self.assertEqual(segment.config()["model"], "small")
            segment._cfg = None
            (base / "config.json").touch()
            self.assertEqual(segment.config()["model"], "base")

    def test_strands_follow_face_orientation_and_contrast(self):
        old = np.zeros((160, 200), np.float32)
        old[:30] = 1
        image = np.full((160, 200, 3), [160, 120, 100], np.uint8)
        image[:110, 38:43] = [210, 200, 180]
        image[:110, 98:103] = [45, 30, 25]
        image[80:140, 148:153] = 30  # detached
        for turn, up in [(0, [0, -300]), (1, [-300, 0])]:
            mask = np.rot90(old, turn)
            seeds = segment._strand_seeds(np.rot90(image, turn), mask,
                                          np.ones_like(mask), np.array(up))
            line = np.rot90(seeds, -turn)[65]
            self.assertTrue(line[40] and line[100])
            self.assertFalse(np.rot90(seeds, -turn)[:, 130:].any())

    def test_strand_gain_requires_attachment_shape_and_confidence(self):
        old = np.zeros((100, 120), np.float32)
        old[:10] = 1
        detail = old.copy()
        detail[10:80, 10:15] = .8
        detail[10:80, 25:30] = .4
        detail[40:80, 40:45] = .8
        detail[10:25, 55:100] = .8
        gain = segment._strand_gain(old, detail, detail > 0, np.array([0, -150]))
        np.testing.assert_array_equal(gain[:, :20], (detail-old)[:, :20])
        self.assertFalse(gain[:, 20:].any())

    def test_difference_overlay(self):
        before = np.array([[0, 200, 125]], dtype=np.uint8)
        after = np.array([[255, 170, 125]], dtype=np.uint8)
        overlay = difference(before, after)
        np.testing.assert_array_equal(overlay[0, :, 3], [255, 30, 0])
        np.testing.assert_array_equal(overlay[0, 0, :3], [110, 255, 0])
        np.testing.assert_array_equal(overlay[0, 1, :3], [205, 0, 255])

    def test_ultra_requires_cuda_and_local_files(self):
        with patch.object(segment, "config", return_value={"device": "cpu"}):
            self.assertFalse(segment.ultra_available())
        with patch.object(segment, "config", return_value={"device": "cuda"}), \
                patch.object(segment, "PARSER", ROOT / "missing-model"):
            self.assertFalse(segment.ultra_available())

    def test_ultra_only_modifies_face_region(self):
        view = np.zeros((120, 120, 3), np.uint8)
        p = np.full((120, 120), .35, np.float32)
        p[:, 55:60] = .95
        classes = np.zeros((120, 120, 6), np.float32)
        with patch.object(segment, "_parse_face") as parser:
            segment._fuse_face(view, p, p < 0, classes, p.copy())
            parser.assert_not_called()
        classes[40:80, 40:80, 3] = 1
        ids = {n: i for i, n in enumerate(
            "hair skin neck nose mouth u_lip l_lip l_eye r_eye l_brow r_brow l_ear r_ear ear_r eye_g hat".split())}
        scores = np.zeros((len(ids), 80, 80), np.float32)
        scores[ids["l_ear"], :40] = 1
        scores[ids["hair"], 40:] = 1
        with patch.object(segment, "_parse_face", return_value=(scores, ids)):
            segment._fuse_face(view, p, p < 0, classes, np.zeros_like(p))
        self.assertEqual(p[40, 56], 0)
        self.assertGreater(p[70, 61], .5)
        self.assertAlmostEqual(p[5, 56], .95)

    def test_face_conflict_and_uncertain_strands(self):
        hair = np.array([[[.98], [.85], [.12]]], np.float32)
        selfie = np.zeros((1, 3, 6), np.float32)
        selfie[0, :, 1] = [.05, .24, .93]
        selfie[0, :, 3] = [.9, .7, .02]
        with patch.object(segment, "_confidences", side_effect=[hair, selfie]):
            p, person, face, _ = segment._hair_probs(np.zeros((1, 3, 3), np.uint8))
        np.testing.assert_equal(face, [[True, False, False]])
        np.testing.assert_allclose(p, [[.05, .85, .93]])
        np.testing.assert_allclose(person, selfie[..., 3])

    def test_filter_retry_and_fallback(self):
        guide = np.full((8, 8, 3), 255, np.uint8)
        p = np.ones((8, 8), np.float32)
        bad = np.full_like(p, np.nan)
        retry = np.zeros_like(p)
        retry[0, 0] = np.inf
        with patch.object(segment.cv2.ximgproc, "guidedFilter",
                          side_effect=[bad, retry, retry, retry]) as gf:
            result = segment._refine(guide, p, retry_normalized=True)
        self.assertEqual(gf.call_count, 4)
        normalized = gf.call_args_list[1].args[0]
        self.assertEqual(normalized.dtype, np.float32)
        np.testing.assert_equal(normalized, 1)
        self.assertTrue(np.isfinite(result).all())
        self.assertEqual(result[0, 0], 1)
        self.assertEqual(result.sum(), 1)

    def test_mirror_alignment_and_shortcut(self):
        crop = np.zeros((10, 12, 3), np.uint8)
        p = np.zeros((10, 12), np.float32)
        p[:, :4] = 1
        with patch.object(segment, "_hair_probs", return_value=(p[:, ::-1],)) as model:
            score, split = segment._consensus(crop, p, p < 0, crop, (0, 0, 12, 10))
        model.assert_called_once()
        np.testing.assert_allclose(score, p)
        self.assertFalse(split.any())

    def test_consensus_protects_face_and_detects_split(self):
        crop = np.zeros((10, 12, 3), np.uint8)
        p = np.zeros((10, 12), np.float32)
        face = np.zeros_like(p, bool)
        face[:, 0] = True
        yes = np.ones_like(p)
        with patch.object(segment, "_hair_probs", return_value=(yes,)), \
                patch.object(segment, "_extra_views", return_value=[yes, yes, p]):
            score, split = segment._consensus(crop, p, face, crop, (0, 0, 12, 10))
        self.assertTrue((score[:, 1:] > .5).all())
        np.testing.assert_equal(split, ~face)
        self.assertFalse(score[:, 0].any())

    def test_only_small_enclosed_background_is_eligible(self):
        bg = np.zeros((100, 100), np.float32)
        bg[:8, 10:18] = .8
        bg[20:40, 20:40] = .8
        bg[60:68, 60:68] = .8
        expected = np.zeros_like(bg, bool)
        expected[60:68, 60:68] = True
        np.testing.assert_equal(segment._interior_gaps(bg), expected)

    def test_clip_edge_stops_at_neutral_strand(self):
        chroma = np.full((8, 12), 40, np.float32)
        chroma[:, 7] = 8
        other = np.full_like(chroma, .25)
        other[:, :2] = .05
        other[2:6, 3:5] = .8
        clips = segment._clip_edges(chroma, other, other > .55)
        expected = np.zeros_like(clips)
        expected[:, 2:7] = True
        np.testing.assert_array_equal(clips, expected)

    def test_dark_accessory_disconnected_from_hair(self):
        view = np.full((120, 80, 3), 220, np.uint8)
        p = np.zeros((120, 80), np.float32)
        p[12:100, 8:72] = .95
        view[12:100, 8:72] = 28
        view[5:12, 20:30] = 28
        view[5:9, 40:50] = 28
        classes = np.zeros((120, 80, 6), np.float32)
        classes[5:12, :, 5] = .85
        segment._refine_conflicts(view, p, p < 0, classes, np.zeros_like(p))
        self.assertEqual(p[6, 25], 1)
        self.assertEqual(p[6, 45], 0)

if __name__ == "__main__":
    unittest.main()
