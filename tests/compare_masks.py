"""Visualize differences between two alpha masks."""
import cv2
import numpy as np


def difference(a, b):
    """BGRA overlay: magenta for lost coverage, green for gained coverage."""
    delta = cv2.absdiff(a, b)
    overlay = np.empty((*delta.shape, 4), np.uint8)
    overlay[:] = (205, 0, 255, 0)
    overlay[b > a] = (110, 255, 0, 0)
    overlay[..., 3] = delta
    return overlay
