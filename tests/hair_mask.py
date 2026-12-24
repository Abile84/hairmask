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


class HairMaskTests(unittest.TestCase):
    def client(self, app):
        client = app.app.test_client()
        client.open = partial(client.open, base_url=f"http://127.0.0.1:{app.PORT}")
        return client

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
