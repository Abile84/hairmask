"""Hair mask generation.

fast:    head located with MediaPipe Selfie Multiclass, then on a square crop around it
         max(Hair Segmenter, Selfie Multiclass hair class) + guided-filter edge refinement.
precise: fast mask -> automatic trimap (with MediaPipe Selfie Multiclass to keep
         skin/clothes out) -> ViTMatte alpha matting on the hair region (~15 s on CPU).

With an NVIDIA GPU (CUDA PyTorch) ViTMatte base runs at a higher resolution,
chosen from the GPU memory. Overrides via environment variables:
  HAIRMASK_MATTE_MODEL = small | base
  HAIRMASK_MATTE_SIZE  = long side in px of the hair region fed to ViTMatte
  HAIRMASK_DEVICE      = cpu | cuda
"""
import functools
import os
import queue
import threading
from concurrent.futures import Future
from pathlib import Path

# transformers loads weights from a thread pool; on Python 3.15 that crashes
# (access violation) while reading safetensors. Load on the main thread.
os.environ.setdefault("HF_DEACTIVATE_ASYNC_LOAD", "1")

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

MODELS = Path(__file__).parent / "models"
HAIR_MODEL = MODELS / "hair_segmenter.tflite"
SELFIE_MODEL = MODELS / "selfie_multiclass.tflite"

_lock = threading.Lock()
_cache = {}
_cfg = None

# With Python 3.15, a thread that used PyTorch crashes the process when it ends.
# Flask runs each request in a short-lived thread, so all model work goes to one
# daemon worker thread that lives as long as the process.
_jobs = queue.Queue()
_worker = None
_worker_lock = threading.Lock()


def _work():
    while True:
        fn, args, kwargs, fut = _jobs.get()
        if fut.set_running_or_notify_cancel():
            try:
                fut.set_result(fn(*args, **kwargs))
            except BaseException as e:
                fut.set_exception(e)


def _on_worker(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        global _worker
        me = threading.current_thread()
        if me is threading.main_thread() or me is _worker:
            return fn(*args, **kwargs)
        with _worker_lock:
            if _worker is None:
                _worker = threading.Thread(target=_work, name="model-worker", daemon=True)
                _worker.start()
        fut = Future()
        _jobs.put((fn, args, kwargs, fut))
        return fut.result()

    return wrapper


@_on_worker
def config() -> dict:
    """Device, ViTMatte model and working resolution for this machine."""
    global _cfg
    if _cfg is not None:
        return _cfg
    import torch

    dev = os.environ.get("HAIRMASK_DEVICE") or ("cuda" if torch.cuda.is_available() else "cpu")
    if dev == "cuda":
        props = torch.cuda.get_device_properties(0)
        vram = props.total_memory / 2**30
        # ViTMatte's global attention grows with (size/16)^4: these limits keep it in memory (fp16).
        size = 2048 if vram >= 20 else 1536 if vram >= 10 else 1280 if vram >= 6 else 1024
        name = f"{props.name} {vram:.0f} GB"
        model = "base"
    else:
        torch.set_num_threads(os.cpu_count() or 1)
        size, name, model = 1024, "CPU", "small"
    model = os.environ.get("HAIRMASK_MATTE_MODEL", model)
    if not (MODELS / f"vitmatte-{model}" / "model.safetensors").exists():
        model = "small"
    size = int(os.environ.get("HAIRMASK_MATTE_SIZE", size))
    _cfg = {"device": dev, "name": name, "model": model, "size": size}
    return _cfg


def _segmenter(path: Path):
    if path not in _cache:
        options = vision.ImageSegmenterOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(path)),
            output_confidence_masks=True,
            output_category_mask=False,
        )
        _cache[path] = vision.ImageSegmenter.create_from_options(options)
    return _cache[path]


def _vitmatte():
    if "vitmatte" not in _cache:
        from transformers import VitMatteForImageMatting

        cfg = config()
        model = VitMatteForImageMatting.from_pretrained(str(MODELS / f"vitmatte-{cfg['model']}"))
        _cache["vitmatte"] = model.eval().to(cfg["device"])
    return _cache["vitmatte"]


def _run_vitmatte(x: np.ndarray) -> np.ndarray:
    import torch

    cfg = config()
    t = torch.from_numpy(x).to(cfg["device"])
    with torch.inference_mode():
        if cfg["device"] == "cuda":
            with torch.autocast("cuda", dtype=torch.float16):
                a = _vitmatte()(pixel_values=t).alphas
        else:
            a = _vitmatte()(pixel_values=t).alphas
    return a[0, 0].float().cpu().numpy()


@_on_worker
def preload(precise: bool = True):
    with _lock:
        _segmenter(HAIR_MODEL)
        if precise:
            _segmenter(SELFIE_MODEL)
            _vitmatte()


def _resize_long(img: np.ndarray, long_side: int) -> np.ndarray:
    h, w = img.shape[:2]
    s = long_side / max(h, w)
    if s >= 1:
        return img
    return cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)


def _confidences(path: Path, rgb_small: np.ndarray, size) -> np.ndarray:
    """All class confidences (H, W, C) of a MediaPipe segmenter, resized to `size` (w, h)."""
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb_small))
    masks = _segmenter(path).segment(image).confidence_masks
    conf = [cv2.resize(m.numpy_view().astype(np.float32).squeeze(), size, interpolation=cv2.INTER_LINEAR) for m in masks]
    return np.stack(conf, -1)


def _square_box(x0, y0, x1, y1, margin, w, h):
    """Square box around (x0, y0, x1, y1) grown by `margin` x its long side, kept inside w x h."""
    side = min(max(w, h), round(max(x1 - x0, y1 - y0) * (1 + 2 * margin)))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    bw, bh = min(side, w), min(side, h)
    bx = int(np.clip(cx - bw / 2, 0, w - bw))
    by = int(np.clip(cy - bh / 2, 0, h - bh))
    return bx, by, bx + bw, by + bh


def _bbox(mask: np.ndarray):
    """Bounding box (x0, y0, x1, y1) of the main blobs of a boolean mask, or None."""
    n, _, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8))
    if n <= 1:
        return None
    areas = stats[1:, cv2.CC_STAT_AREA]
    keep = [i + 1 for i, a in enumerate(areas) if a >= 0.1 * areas.max()]
    x0 = min(stats[i, cv2.CC_STAT_LEFT] for i in keep)
    y0 = min(stats[i, cv2.CC_STAT_TOP] for i in keep)
    x1 = max(stats[i, cv2.CC_STAT_LEFT] + stats[i, cv2.CC_STAT_WIDTH] for i in keep)
    y1 = max(stats[i, cv2.CC_STAT_TOP] + stats[i, cv2.CC_STAT_HEIGHT] for i in keep)
    return x0, y0, x1, y1


def _hair_probs(crop_small: np.ndarray):
    """(hair, person) probabilities on a crop: hair = max of the two MediaPipe models
    (Hair Segmenter misses very light hair, Selfie Multiclass misses fine strands);
    person = skin + face skin + clothes."""
    size = crop_small.shape[1], crop_small.shape[0]
    hair = _confidences(HAIR_MODEL, crop_small, size)[..., -1]
    sel = _confidences(SELFIE_MODEL, crop_small, size)
    return np.maximum(hair, sel[..., 1]), sel[..., 2:5].sum(-1)


def _fast(rgb: np.ndarray, small: np.ndarray, work_size: int = 2048):
    """Hair alpha (float32 0..1) at full resolution, and a person map (skin/clothes) at small's size.

    The models see a 256-512 px input, so a head in a full-figure photo is lost:
    find the head first, then segment a square crop around it.
    """
    h, w = rgb.shape[:2]
    sh, sw = small.shape[:2]
    k = w / sw
    sel = _confidences(SELFIE_MODEL, small, (sw, sh))
    head = _bbox((sel[..., 1] + sel[..., 3]) > 0.5)
    box = _square_box(*head, 0.4, sw, sh) if head else (0, 0, sw, sh)

    for _ in range(3):
        X0, Y0, X1, Y1 = (round(v * k) for v in box)
        X1, Y1 = min(X1, w), min(Y1, h)
        crop = rgb[Y0:Y1, X0:X1]
        p, person = _hair_probs(_resize_long(crop, 1024))
        # Long hair running off the crop: grow the box and segment again.
        hb = _bbox(p > 0.5)
        if hb is None:
            break
        ph, pw = p.shape
        s = (box[2] - box[0]) / pw
        cut = (hb[0] <= 1 and box[0] > 0) or (hb[1] <= 1 and box[1] > 0) or \
              (hb[2] >= pw - 1 and box[2] < sw) or (hb[3] >= ph - 1 and box[3] < sh)
        if not cut:
            break
        x0, y0 = box[0] + hb[0] * s, box[1] + hb[1] * s
        box = _square_box(x0, y0, box[0] + hb[2] * s, box[1] + hb[3] * s, 0.25, sw, sh)

    person_full = np.zeros((sh, sw), np.float32)
    bw, bh = box[2] - box[0], box[3] - box[1]
    person_full[box[1]:box[3], box[0]:box[2]] = cv2.resize(person, (bw, bh), interpolation=cv2.INTER_AREA)

    # Coarse-to-fine guided filtering: snaps the low-res model mask to the real
    # hair edges of the photo, with a contrast stretch after each pass.
    guide = _resize_long(crop, work_size)
    gh, gw = guide.shape[:2]
    p = cv2.resize(p, (gw, gh), interpolation=cv2.INTER_LINEAR)
    for r_div, eps in ((80, 1e-2), (300, 1e-4), (800, 1e-5)):
        r = max(2, round(max(gw, gh) / r_div))
        p = cv2.ximgproc.guidedFilter(guide, p, radius=r, eps=eps)
        p = np.clip((p - 0.2) / 0.6, 0.0, 1.0)
    alpha = np.zeros((h, w), np.float32)
    alpha[Y0:Y1, X0:X1] = np.clip(cv2.resize(p, (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_CUBIC), 0, 1)
    return alpha, person_full


def _precise(rgb: np.ndarray, person: np.ndarray, base: np.ndarray) -> np.ndarray:
    import torch

    cfg = config()
    while True:
        try:
            return _precise_at(rgb, person, base, cfg["size"])
        except torch.OutOfMemoryError:
            if cfg["device"] != "cuda" or cfg["size"] <= 768:
                raise
            torch.cuda.empty_cache()
            cfg["size"] = int(cfg["size"] * 0.8) // 32 * 32  # remembered for the next images


def _precise_at(rgb: np.ndarray, person: np.ndarray, base: np.ndarray, matte_size: int) -> np.ndarray:
    h, w = rgb.shape[:2]
    ys, xs = np.nonzero(base > 0.05)
    if len(ys) == 0:
        return base
    m = int(0.06 * max(h, w))
    y0, y1 = max(0, ys.min() - m), min(h, ys.max() + m)
    x0, x1 = max(0, xs.min() - m), min(w, xs.max() + m)

    img = _resize_long(rgb[y0:y1, x0:x1], matte_size)
    ch, cw = img.shape[:2]
    p = cv2.resize(base[y0:y1, x0:x1], (cw, ch), interpolation=cv2.INTER_AREA)

    # Person parts that are certainly not hair: body skin, face skin, clothes.
    sh, sw = person.shape
    sy, sx = sh / h, sw / w
    person = person[int(y0 * sy):max(int(y0 * sy) + 1, round(y1 * sy)), int(x0 * sx):max(int(x0 * sx) + 1, round(x1 * sx))]
    person = cv2.resize(person, (cw, ch), interpolation=cv2.INTER_LINEAR)

    L = max(cw, ch)

    def kernel(div):
        k = max(3, round(L / div))
        return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))

    # Trimap: sure hair / sure not-hair / unknown band. The band is wide towards
    # the background (flyaway strands) and narrow towards skin and clothes.
    sure_fg = cv2.erode((p > 0.9).astype(np.uint8), kernel(70)) > 0
    far_bg = cv2.dilate((p > 0.05).astype(np.uint8), kernel(15)) == 0
    skin = cv2.erode(((person > 0.5) & (p < 0.5)).astype(np.uint8), kernel(70)) > 0
    tri = np.full((ch, cw), 0.5, np.float32)
    tri[far_bg | skin] = 0.0
    tri[sure_fg] = 1.0

    x = np.concatenate([(img.astype(np.float32) / 255 - 0.5) / 0.5, tri[..., None]], 2)
    x = x.transpose(2, 0, 1)[None]
    x = np.pad(x, ((0, 0), (0, 0), (0, (-ch) % 32), (0, (-cw) % 32)))
    a = _run_vitmatte(x)[:ch, :cw]
    a[tri == 1.0] = 1.0
    a[tri == 0.0] = 0.0

    out = np.zeros_like(base)
    out[y0:y1, x0:x1] = cv2.resize(a, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
    return np.clip(out, 0, 1)


@_on_worker
def hair_mask(rgb: np.ndarray, precise: bool = False) -> np.ndarray:
    """Return a uint8 grayscale mask (0..255) with the same width/height as `rgb`."""
    with _lock:
        small = _resize_long(rgb, 1024)
        alpha, person = _fast(rgb, small)
        if precise:
            alpha = _precise(rgb, person, alpha)
    return (alpha * 255 + 0.5).astype(np.uint8)


def _refine(guide_rgb: np.ndarray, p: np.ndarray, work_size: int = 2048) -> np.ndarray:
    """Snap a low-res probability map to the photo edges (coarse-to-fine guided filter), at guide size."""
    guide = _resize_long(guide_rgb, work_size)
    gh, gw = guide.shape[:2]
    p = cv2.resize(p, (gw, gh), interpolation=cv2.INTER_LINEAR)
    for r_div, eps in ((80, 1e-2), (300, 1e-4), (800, 1e-5)):
        r = max(2, round(max(gw, gh) / r_div))
        refined = cv2.ximgproc.guidedFilter(guide, p, radius=r, eps=eps)
        # Flat borders can produce NaNs. Retain the previous skin estimate
        # there so invalid values cannot spread in the next filter pass.
        np.copyto(refined, p, where=~np.isfinite(refined))
        p = refined
        p = np.clip((p - 0.2) / 0.6, 0.0, 1.0)
    return p


@_on_worker
def skin_mask(rgb: np.ndarray) -> np.ndarray:
    """uint8 mask (0..255, same size as rgb) of skin: MediaPipe Selfie Multiclass body skin + face skin.

    Whole photo first, then the head again on a square crop (a face in a full-figure photo
    is only a few pixels of the model input); edges refined on the photo."""
    with _lock:
        h, w = rgb.shape[:2]
        small = _resize_long(rgb, 1024)
        sh, sw = small.shape[:2]
        sel = _confidences(SELFIE_MODEL, small, (sw, sh))
        p = sel[..., 2] + sel[..., 3]
        head = _bbox((sel[..., 1] + sel[..., 3]) > 0.5)
        alpha = cv2.resize(_refine(rgb, p), (w, h), interpolation=cv2.INTER_LINEAR)
        if head:
            box = _square_box(*head, 0.5, sw, sh)
            k = w / sw
            X0, Y0, X1, Y1 = (round(v * k) for v in box)
            X1, Y1 = min(X1, w), min(Y1, h)
            if (X1 - X0) < 0.8 * w or (Y1 - Y0) < 0.8 * h:
                crop = rgb[Y0:Y1, X0:X1]
                cs = _resize_long(crop, 1024)
                ch, cw = cs.shape[:2]
                c = _confidences(SELFIE_MODEL, cs, (cw, ch))
                pc = cv2.resize(_refine(crop, c[..., 2] + c[..., 3]), (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_LINEAR)
                # inside the crop the close-up result wins; blend over a border band to hide the seam
                band = max(2, int(0.08 * min(X1 - X0, Y1 - Y0)))
                wy = np.minimum(np.arange(Y1 - Y0), np.arange(Y1 - Y0)[::-1])[:, None]
                wx = np.minimum(np.arange(X1 - X0), np.arange(X1 - X0)[::-1])[None, :]
                wgt = np.clip(np.minimum(wy, wx) / band, 0, 1).astype(np.float32)
                region = alpha[Y0:Y1, X0:X1]
                alpha[Y0:Y1, X0:X1] = region * (1 - wgt) + pc * wgt
    return (np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8)


FACE_MODEL = MODELS / "face_landmarker.task"


def _landmarker():
    if "face" not in _cache:
        options = vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(FACE_MODEL)),
            num_faces=4,
            min_face_detection_confidence=0.3,
            min_face_presence_confidence=0.3,
        )
        _cache["face"] = vision.FaceLandmarker.create_from_options(options)
    return _cache["face"]


def _detect_faces(rgb: np.ndarray, box) -> list[np.ndarray]:
    """Landmarks (478, 2) in full-image pixels of the faces found in `box` (x0, y0, x1, y1)."""
    x0, y0, x1, y1 = box
    crop = _resize_long(rgb[y0:y1, x0:x1], 1024)
    ch, cw = crop.shape[:2]
    sx, sy = (x1 - x0) / cw, (y1 - y0) / ch
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(crop))
    out = []
    for lm in _landmarker().detect(image).face_landmarks:
        pts = np.array([(p.x * cw * sx + x0, p.y * ch * sy + y0) for p in lm], np.float32)
        out.append(pts)
    return out


@_on_worker
def face_landmarks(rgb: np.ndarray):
    """478 face landmarks (468 mesh + 10 iris) of the largest face, in image pixels, or None.

    Like the hair: the model sees a small input, so the face found on the whole
    photo (or the head found by Selfie Multiclass) is refined on a crop around it."""
    with _lock:
        h, w = rgb.shape[:2]
        faces = _detect_faces(rgb, (0, 0, w, h))
        if faces:
            pts = max(faces, key=lambda f: np.ptp(f[:, 0]) * np.ptp(f[:, 1]))
            fb = (*pts.min(0), *pts.max(0))
        else:
            small = _resize_long(rgb, 1024)
            sh, sw = small.shape[:2]
            sel = _confidences(SELFIE_MODEL, small, (sw, sh))
            hb = _bbox((sel[..., 1] + sel[..., 3]) > 0.5)
            if hb is None:
                return None
            k = w / sw
            fb = tuple(v * k for v in hb)
        bx = _square_box(*fb, 0.6, w, h)
        faces = _detect_faces(rgb, bx)
        if not faces:
            return None
        cx, cy = (fb[0] + fb[2]) / 2, (fb[1] + fb[3]) / 2
        pts = min(faces, key=lambda f: np.hypot(*(f.mean(0) - (cx, cy))))
        return pts.round(2).tolist()


def load_rgb(data: bytes) -> np.ndarray:
    """Decode an image (EXIF rotation applied, as photo editors show it) to RGB uint8."""
    import io

    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = None
    try:
        im = Image.open(io.BytesIO(data))
        im = ImageOps.exif_transpose(im)
    except Exception as e:
        raise ValueError("Immagine non valida") from e
    return np.array(im.convert("RGB"))


if __name__ == "__main__":
    import sys

    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    rgb = load_rgb(Path(args[0]).read_bytes())
    cv2.imwrite(args[1], hair_mask(rgb, precise="--fast" not in sys.argv))
