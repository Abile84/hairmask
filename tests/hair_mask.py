r"""Run with .venv\Scripts\python.exe tests\hair_mask.py. Portraits stay local."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import segment


class HairMaskTests(unittest.TestCase):
    def test_face_conflict_and_uncertain_strands(self):
        hair = np.array([[[.98], [.85], [.12]]], np.float32)
        selfie = np.zeros((1, 3, 6), np.float32)
        selfie[0, :, 1] = [.05, .24, .93]
        selfie[0, :, 3] = [.9, .7, .02]
        with patch.object(segment, "_confidences", side_effect=[hair, selfie]):
            p, person = segment._hair_probs(np.zeros((1, 3, 3), np.uint8))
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

    def test_local_portraits(self):
        portraits = [
            "make-up test 2.jpg",
            "bellissima-donna-caucasica-con-i-capelli-ricci-sorride-isolato_132075-7609.avif",
            "7be1fd83faed1840795cd5770ff1174d.jpg",
            "0d684cc444a172aae393db72901ebf6c.jpg",
            "6c609ac65ed12c213c6157247054a336.jpg",
        ]
        for name in portraits:
            with self.subTest(name=name):
                path = ROOT / "test" / name
                if not path.is_file():
                    self.skipTest("Local portrait unavailable")
                with Image.open(path) as photo:
                    rgb = np.array(ImageOps.exif_transpose(photo).convert("RGB"))
                fast, person = segment._fast(rgb, segment._resize_long(rgb, 1024))
                self.assertTrue(np.isfinite(fast).all())
                alpha = segment._precise(rgb, person, fast)
                self.assertTrue(np.isfinite(alpha).all())
                self.assertTrue(.02 < alpha.mean() < .6)
                if name == portraits[0]:
                    self.assertLess(alpha[345:403, 168:193].mean(), .1)
                    self.assertGreater(alpha[278:310, 180:232].mean(), .9)
                    self.assertGreater(alpha[451:478, 150:178].mean(), .9)
                if name == portraits[2]:
                    self.assertGreater(alpha[390:850, 590:690].mean(), .9)


if __name__ == "__main__":
    unittest.main()
