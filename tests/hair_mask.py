r"""Run with .venv\Scripts\python.exe tests\hair_mask.py. Portraits stay local."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from compare_masks import difference, portraits

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import segment


class HairMaskTests(unittest.TestCase):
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

    def test_local_portraits(self):
        files = portraits()
        if not files:
            self.skipTest("Local portraits unavailable")
        for path in files:
            with self.subTest(name=path.name):
                rgb = segment.load_rgb(path.read_bytes())
                with patch.object(segment, "_consensus", side_effect=AssertionError):
                    fast = segment.hair_mask(rgb, precise=False)
                self.assertEqual(fast.shape, rgb.shape[:2])
                for ultra in ([False, True] if segment.ultra_available() else [False]):
                    with self.subTest(ultra=ultra):
                        alpha = segment.hair_mask(rgb, precise=True, ultra=ultra) / 255
                        self.check_portrait(path, alpha, ultra)

    def check_portrait(self, path, alpha, ultra):
        self.assertTrue(np.isfinite(alpha).all())
        self.assertTrue(.02 < alpha.mean() < .6)
        if path.name == "11.png" and ultra:
            # Pale lock from fringe to brow, then skin on both sides and eyebrow.
            for y, x in [(600, 1534), (700, 1503), (800, 1482), (900, 1470), (1000, 1441)]:
                self.assertGreater(alpha[y-10:y+10, x-8:x+8].mean(), .55)
            self.assertGreater(alpha[1040:1060, 1427:1443].mean(), .2)
            self.assertLess(alpha[670:950, 1560:1620].mean(), .03)
            self.assertLess(alpha[750:950, 1370:1410].mean(), .03)
            self.assertLess(alpha[1020:1070, 1260:1350].mean(), .03)
        if path.name == "10.jpg":
            self.assertLess(alpha[345:403, 168:193].mean(), .1)
            self.assertGreater(alpha[278:310, 180:232].mean(), .9)
            self.assertGreater(alpha[451:478, 150:178].mean(), .9)
        if path.name == "5.jpg":
            self.assertGreater(alpha[390:850, 590:690].mean(), .9)
            # Background between two strands on the left of the hoop.
            self.assertLess(alpha[615:663, 174:190].mean(), .2)
            self.assertGreater(alpha[596:630, 145:154].mean(), .85)
            self.assertGreater(alpha[605:670, 213:230].mean(), .9)
        if path.name == "6.jpg":
            # Roots on either side of the central clip, then the clips.
            self.assertGreater(alpha[57:67, 248:286].mean(), .8)
            self.assertGreater(alpha[45:64, 330:353].mean(), .7)
            self.assertLess(alpha[39:67, 295:317].mean(), .5)
            self.assertLess(alpha[54:81, 373:393].mean(), .35)
            if ultra:
                # Lower wing of the orange clip and the adjacent hair.
                self.assertLess(alpha[90:106, 366:393].mean(), .05)
                self.assertLess(alpha[110:118, 383:394].mean(), .1)
                self.assertGreater(alpha[85:115, 402:416].mean(), .95)
                self.assertGreater(alpha[45:64, 330:353].mean(), .95)
                self.assertGreater(alpha[57:67, 248:286].mean(), .95)


if __name__ == "__main__":
    unittest.main()
