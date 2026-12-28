"""Hair mask generation.

fast:    head located with MediaPipe Selfie Multiclass, then on a square crop around it
         fuse hair probabilities with face protection, then refine edges by guided filtering.
precise: multi-view mask -> automatic trimap (with MediaPipe Selfie Multiclass to keep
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
PARSER = MODELS / "face-parsing"

_lock = threading.Lock()
_cache = {}
_cfg = None

# With Python 3.15, a thread that used PyTorch crashes the process when it ends.
# Flask runs each request in a short-lived thread, so all model work goes to one
# daemon worker thread that lives as long as the process.
_jobs = queue.Queue()
_worker = None
_worker_lock = threading.Lock()
_abandoned = None  # tells whether anyone still waits for the running job


class Cancelled(Exception):
    """The page that asked for this job has moved on to another photo or was closed."""


def _checkpoint():
    """Stop here if the job is no longer needed. One model run cannot be interrupted midway."""
    if _abandoned is not None and _abandoned():
        raise Cancelled


def _work():
    global _abandoned
    while True:
        fn, args, kwargs, abandoned, fut = _jobs.get()
        if fut.set_running_or_notify_cancel():
            _abandoned = abandoned
            try:
                _checkpoint()  # skip jobs given up while they were queued
                fut.set_result(fn(*args, **kwargs))
            except BaseException as e:
                fut.set_exception(e)
            finally:
                _abandoned = None


def _on_worker(fn):
    @functools.wraps(fn)
    def wrapper(*args, abandoned=None, **kwargs):
        global _worker
        me = threading.current_thread()
        if me is threading.main_thread() or me is _worker:
            return fn(*args, **kwargs)
        with _worker_lock:
            if _worker is None:
                _worker = threading.Thread(target=_work, name="model-worker", daemon=True)
                _worker.start()
        fut = Future()
        _jobs.put((fn, args, kwargs, abandoned, fut))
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
    folder = MODELS / f"vitmatte-{model}"
    if not all((folder / f).is_file() for f in ("config.json", "model.safetensors")):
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


def missing_models(model):
    folder = MODELS / f"vitmatte-{model}"
    files = [HAIR_MODEL, SELFIE_MODEL, FACE_MODEL, folder / "config.json", folder / "model.safetensors"]
    return [p.relative_to(MODELS).as_posix() for p in files if not p.is_file()]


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
    """Return hair, combined skin/clothes probabilities, face protection and class scores."""
    size = crop_small.shape[1], crop_small.shape[0]
    hair = _confidences(HAIR_MODEL, crop_small, size)[..., -1]
    sel = _confidences(SELFIE_MODEL, crop_small, size)
    # Keep fine strands from either model except where Selfie confidently
    # identifies facial skin (including ears) and sees little evidence of hair.
    face = (sel[..., 3] > 0.65) & (sel[..., 1] < 0.20)
    combined = np.where(face, sel[..., 1], np.maximum(hair, sel[..., 1]))
    return combined, sel[..., 2:5].sum(-1), face, sel


def _interior_gaps(bg):
    """Small background islands separated from the outside by foreground."""
    h, w = bg.shape
    _, labels, stats, _ = cv2.connectedComponentsWithStats((bg > .42).astype(np.uint8))
    x, y, width, height, area = stats.T
    keep = (x > 0) & (y > 0) & (x + width < w) & (y + height < h)
    keep &= (area > 16) & (area < .02 * h * w)
    keep[0] = False
    return keep[labels]


def _clip_edges(chroma, other, seeds):
    """Follow saturated edges from confident accessory pixels, never across a strand."""
    possible = (chroma > 25) & (other > .18)
    _, labels = cv2.connectedComponents(possible.astype(np.uint8))
    attached = np.unique(labels[seeds & possible])
    return np.isin(labels, attached)


def _refine_conflicts(view, p, split, classes, person, *, ultra=False):
    """Recheck gaps and dark roots. Add confirmed exclusions to the trimap veto."""
    bg, other = classes[..., 0], classes[..., 5]
    gaps = _interior_gaps(bg)
    if gaps.any():
        # A local edge-aware estimate preserves strands crossing a small gap.
        guide = view.astype(np.float32) / 255
        seeds = np.where(gaps, np.clip((bg - .42) * 6, 0, 1), 0)
        edge = cv2.ximgproc.guidedFilter(guide, seeds, radius=max(2, max(bg.shape) // 160), eps=.0002)
        edge = np.where(np.isfinite(edge), edge, seeds)
        np.minimum(p, np.clip(1 - edge, 0, 1), out=p, where=gaps)
        split[edge > .5] = False
        person[edge > .5] = 1

    if other.max() <= .3:
        return
    hair = _bbox(p > .7)
    if hair is None:
        return
    x0, y0, x1, y1 = hair
    # Limit recovery to the top of the hair, away from earrings and glasses.
    crown = np.s_[:y0 + max(1, (y1-y0)//6), x0:x1]
    candidate = (other[crown] > .3) & (bg[crown] < .12) & (person[crown] < .3)
    if not candidate.any():
        return
    lab = cv2.cvtColor(view[crown], cv2.COLOR_RGB2LAB).astype(np.float32)
    chroma = np.hypot(lab[..., 1]-128, lab[..., 2]-128)
    dark = (lab[..., 0] < 75) & (chroma < 17)
    # Require a continuous path through dark pixels to existing hair.
    _, labels = cv2.connectedComponents(dark.astype(np.uint8))
    attached = np.unique(labels[dark & (p[crown] > .8)])
    roots = candidate & np.isin(labels, attached)
    if not roots.any():
        return
    p[crown][roots] = 1
    split[crown][roots] = False
    clips = candidate & (chroma > 25) & (other[crown] > .55)
    if ultra and clips.any():
        clips = _clip_edges(chroma, other[crown], clips)
    person[crown][clips] = 1
    p[crown][clips] = 0
    split[crown][clips] = False
    if ultra and clips.any():
        veto = np.zeros_like(p)
        veto[crown] = clips
        return veto


def _extra_views(crop, photo, box):
    """Lift shadows, enhance local contrast, then give the head more context."""
    gamma = np.rint(255 * (np.arange(256) / 255) ** 0.6).astype(np.uint8)
    yield _hair_probs(cv2.LUT(crop, gamma))[0]
    lab = cv2.cvtColor(crop, cv2.COLOR_RGB2LAB)
    lab[..., 0] = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(lab[..., 0])
    yield _hair_probs(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB))[0]
    h, w = crop.shape[:2]
    pad = max(1, round(max(h, w) * .12))
    # Use the surrounding photograph where available, extending only at edges.
    x0, y0, x1, y1 = box
    ph, pw = photo.shape[:2]
    left, top = max(0, x0-pad), max(0, y0-pad)
    right, bottom = min(pw, x1+pad), min(ph, y1+pad)
    wide = cv2.copyMakeBorder(photo[top:bottom, left:right],
                              top-y0+pad, y1+pad-bottom, left-x0+pad, x1+pad-right,
                              cv2.BORDER_REPLICATE)
    context = _hair_probs(wide)[0][pad:-pad, pad:-pad]
    yield cv2.resize(context, (w, h), interpolation=cv2.INTER_LINEAR)


def _consensus(crop, original, face, photo, box):
    """Compare aligned views before guided filtering hardens their scores."""
    mirror = _hair_probs(crop[:, ::-1])[0][:, ::-1]
    support = np.maximum(original, mirror) > .25
    conflict = support & (np.abs(original - mirror) > .35) & ~face
    if conflict.sum() > max(16, .025 * support.sum()):
        views = np.stack([original, mirror, *_extra_views(crop, photo, box)])
        # A median prevents a single altered view from overruling the others.
        score = .35 * original + .65 * np.median(views, axis=0)
        votes = (views > .5).sum(axis=0)
        split = (votes == 2) | (votes == 3)
    else:
        score = .65 * original + .35 * mirror
        split = conflict
    score[face] = original[face]
    return score, split & ~face


def ultra_available():
    return config()["device"] == "cuda" and all(
        (PARSER / name).is_file() for name in ("config.json", "model.safetensors", "preprocessor_config.json"))


def _parse_face(rgb):
    """Run the pinned 19-class SegFormer only when Ultra is selected."""
    import torch
    if "parser" not in _cache:
        import json
        from transformers import SegformerForSemanticSegmentation

        params = json.loads((PARSER / "preprocessor_config.json").read_text())
        model = SegformerForSemanticSegmentation.from_pretrained(
            str(PARSER), local_files_only=True, use_safetensors=True, dtype=torch.float16)
        _cache["parser"] = (model.eval().to("cuda"), params)
    model, params = _cache["parser"]
    size = params["size"]
    pixels = cv2.resize(rgb, (size["width"], size["height"]), interpolation=cv2.INTER_LINEAR)
    pixels = pixels.astype(np.float32) * params["rescale_factor"]
    pixels -= np.asarray(params["image_mean"], np.float32)
    pixels /= np.asarray(params["image_std"], np.float32)
    with torch.inference_mode():
        x = torch.from_numpy(pixels).permute(2, 0, 1)[None].to("cuda", dtype=torch.float16)
        logits = model(pixel_values=x).logits.float()
        scores = logits.softmax(dim=1)[0].cpu().numpy()
    if not np.isfinite(scores).all():
        raise RuntimeError("Invalid face model scores")
    return scores, model.config.label2id


def _fuse_face(view, p, split, classes, person):
    # Keep M2 on long ends and outside the face region.
    face = _bbox(classes[..., 3] > .55)
    if face is None:
        return
    x, y, right, bottom = _square_box(*face, .5, *p.shape[::-1])
    region = np.s_[y:bottom, x:right]
    scores, ids = _parse_face(view[region])

    def prob(*names):
        a = scores[[ids[n] for n in names]].sum(axis=0)
        return cv2.resize(a, (right-x, bottom-y), interpolation=cv2.INTER_LINEAR)

    hair = prob("hair")
    skin = prob("skin", "neck", "nose", "mouth", "u_lip", "l_lip", "l_eye", "r_eye", "l_brow", "r_brow")
    parts = prob("l_ear", "r_ear", "ear_r", "eye_g", "hat")
    local = p[region]
    protect = (parts > .75) | ((skin > .9) & (person[region] > .25))
    # Recover only adjacent strands with independent evidence from MediaPipe.
    near = cv2.dilate((local > .55).astype(np.uint8), np.ones((17, 17), np.uint8))
    recover = (hair > .9) & (near > 0) & (local > .18) & (person[region] < .45)
    # SegFormer has no separate clip class. Retain M2's accessory handling
    # wherever Selfie sees another object with a distinct colour.
    accessory = classes[..., 5][region] > .3
    if np.any(recover & accessory):
        lab = cv2.cvtColor(view[region], cv2.COLOR_RGB2LAB).astype(np.float32)
        recover &= ~accessory | (np.hypot(lab[..., 1]-128, lab[..., 2]-128) <= 10)
    local[recover] = np.maximum(local[recover], .75)
    local[protect] = 0
    person[region][protect] = 1
    split[region][protect | recover] = False


def _fast(rgb: np.ndarray, small: np.ndarray, work_size: int = 2048, *, multiview=False, ultra=False):
    """Return full-size alpha, small person map, optional clip mask and its photo bounds.

    The models see a 256-512 px input, so a head in a full-figure photo is lost:
    find the head first, then segment a square crop around it.
    """
    h, w = rgb.shape[:2]
    sh, sw = small.shape[:2]
    k = w / sw
    sel = _confidences(SELFIE_MODEL, small, (sw, sh))
    head = _bbox((sel[..., 1] + sel[..., 3]) > 0.5)
    box = _square_box(*head, 0.4, sw, sh) if head else (0, 0, sw, sh)

    for attempt in range(3):
        _checkpoint()
        X0, Y0, X1, Y1 = (round(v * k) for v in box)
        X1, Y1 = min(X1, w), min(Y1, h)
        crop = rgb[Y0:Y1, X0:X1]
        view = _resize_long(crop, 1024)
        p, person, face, classes = _hair_probs(view)
        # Long hair running off the crop: grow the box and segment again.
        hb = _bbox(p > 0.5)
        if hb is None:
            break
        ph, pw = p.shape
        s = (box[2] - box[0]) / pw
        cut = (hb[0] <= 1 and box[0] > 0) or (hb[1] <= 1 and box[1] > 0) or \
              (hb[2] >= pw - 1 and box[2] < sw) or (hb[3] >= ph - 1 and box[3] < sh)
        if not cut or attempt == 2:
            break
        x0, y0 = box[0] + hb[0] * s, box[1] + hb[1] * s
        box = _square_box(x0, y0, box[0] + hb[2] * s, box[1] + hb[3] * s, 0.25, sw, sh)

    veto = None
    if multiview:
        _checkpoint()
        p, split = _consensus(view, p, face, small, box)
        if ultra:
            _fuse_face(view, p, split, classes, person)
        veto = _refine_conflicts(view, p, split, classes, person,
                                 ultra=ultra and np.any(classes[..., 3] > .55))

    person_full = np.zeros((sh, sw), np.float32)
    bw, bh = box[2] - box[0], box[3] - box[1]
    person_full[box[1]:box[3], box[0]:box[2]] = cv2.resize(person, (bw, bh), interpolation=cv2.INTER_AREA)

    if multiview:
        # Leave ambiguous boundaries open on either side, without introducing
        # distant islands or overriding the exclusion of skin and clothes.
        near = cv2.dilate((p > .5).astype(np.uint8), np.ones((9, 9), np.uint8))
        allow_recovery = (near > 0) & (person <= .5)
    p = _refine(crop, p, work_size, retry_normalized=True)
    if multiview:
        # 0.5 maps to unknown in the trimap, even after the contrast stretch.
        uncertain = split.astype(np.uint8) * (1 + allow_recovery.astype(np.uint8))
        uncertain = cv2.resize(uncertain, p.shape[::-1], interpolation=cv2.INTER_NEAREST)
        p[(uncertain == 2) | ((uncertain == 1) & (p > .5))] = .5
    alpha = np.zeros((h, w), np.float32)
    alpha[Y0:Y1, X0:X1] = np.clip(cv2.resize(p, (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_CUBIC), 0, 1)
    return alpha, person_full, veto, (X0, Y0, X1, Y1)


def _strand_seeds(img, old, area, up):
    """Find narrow ridges with skin on both sides, attached to the existing hair."""
    scale = np.linalg.norm(up)
    lab = cv2.cvtColor(cv2.GaussianBlur(img, (0, 0), max(.7, scale/600)),
                       cv2.COLOR_RGB2LAB).astype(np.float32)
    across = np.array([-up[1], up[0]]) / scale
    score = np.zeros_like(old)
    # A bright or dark line, even with similar luminance, contrasts in the
    # same colour direction against both flanks. A single edge does not.
    for radius in {max(2, round(scale*f)) for f in (.008, .018, .035)}:
        dx, dy = np.rint(radius * across).astype(int)
        left = np.roll(lab, (dy, dx), (0, 1))
        right = np.roll(lab, (-dy, -dx), (0, 1))
        contrast = ((lab-left) * (lab-right)).sum(axis=2)
        clear = (np.roll(old, (dy, dx), (0, 1)) < .2) & (np.roll(old, (-dy, -dx), (0, 1)) < .2)
        clear[:radius] = clear[-radius:] = False
        clear[:, :radius] = clear[:, -radius:] = False
        np.maximum(score, contrast, out=score, where=clear)
    ridge = (area > 0) & (old < .5) & (score > 10**2)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(ridge.astype(np.uint8))
    distance = cv2.distanceTransform((old < .55).astype(np.uint8), cv2.DIST_L2, 5)
    keep = np.zeros(count, bool)
    for i, (x, y, w, h, n) in enumerate(stats[1:], 1):
        if max(w, h) < .055*scale or n < .08*scale:
            continue
        region = np.s_[y:y+h, x:x+w]
        component = labels[region] == i
        dist = distance[region][component]
        if dist.min() > .045*scale or dist.max() < .05*scale:
            continue
        ys, xs = np.nonzero(component)
        along = (xs*up[0] + ys*up[1]) / scale
        if np.ptp(along) > .06*scale and np.ptp(along)**2 > 2*n:
            keep[i] = True
    return keep[labels]


def _forehead_detail(rgb, alpha, points):
    """Reopen the forehead between the hairline and brows, in face coordinates."""
    upper = points[[127, 162, 21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 389, 356]]
    brows = points[[300, 293, 334, 296, 336, 9, 107, 66, 105, 63, 70]]
    up = points[10] - points[152]
    scale = np.linalg.norm(up)
    if scale < 96:
        return
    polygon = np.vstack([upper + .16 * up, brows])
    h, w = alpha.shape
    x, y = np.maximum(0, np.floor(polygon.min(0) - .12 * scale).astype(int))
    right, bottom = np.minimum([w, h], np.ceil(polygon.max(0) + .12 * scale).astype(int))
    if min(right-x, bottom-y) < 32:
        return
    img = _resize_long(rgb[y:bottom, x:right], min(1024, config()["size"]))
    ch, cw = img.shape[:2]
    local = alpha[y:bottom, x:right]
    old = cv2.resize(local, (cw, ch), interpolation=cv2.INTER_AREA)
    coords = (polygon - [x, y]) * [cw/(right-x), ch/(bottom-y)]
    area = cv2.fillPoly(np.zeros_like(old, np.uint8), [np.rint(coords).astype(np.int32)], 1)
    if not np.any((old > .9) & (area > 0)) or not np.any((old < .1) & (area > 0)):
        return
    axis = up * cw/(right-x)
    seeds = _strand_seeds(img, old, area, axis)
    if not seeds.any():
        return
    radius = max(2, round(.025*np.linalg.norm(axis)))
    # Only a strand found above the brow may extend across it. Stop at
    # the lower brow contour, keeping the eyelids outside the search.
    bottom_brow = points[[276, 283, 282, 295, 285, 9, 55, 65, 52, 53, 46]]
    lower = (bottom_brow - [x, y]) * [cw/(right-x), ch/(bottom-y)]
    cv2.fillPoly(area, [np.rint(np.vstack([coords[:-len(brows)], lower])).astype(np.int32)], 1)
    # Continue past the last high-contrast pixel to include translucent tips.
    reach = np.rint(-.06*axis).astype(int)
    k = int(np.max(np.abs(reach)))
    trail = np.zeros((2*k+1, 2*k+1), np.uint8)
    cv2.line(trail, (k, k), tuple(k-reach), 1)
    path = cv2.dilate(seeds.astype(np.uint8), trail)
    band = cv2.distanceTransform(1-path, cv2.DIST_L2, 5) <= radius
    tri = np.where(area & band, .5, 0).astype(np.float32)
    tri[old > .95] = 1
    detail = _matte(img, tri)
    gain = _strand_gain(old, detail, seeds, axis)
    if gain.any():
        local += cv2.resize(gain, local.shape[::-1], interpolation=cv2.INTER_LINEAR)
        np.minimum(local, 1, out=local)


def _strand_gain(old, detail, seeds, axis):
    """Keep only connected additions that touch hair and contain a strong ridge."""
    gain = detail - old
    _, labels = cv2.connectedComponents((gain > .07).astype(np.uint8))
    near = cv2.dilate(old, np.ones((5, 5), np.uint8)) > .45
    roots = np.unique(labels[near])
    strong = np.unique(labels[seeds & (gain > .55)])
    accepted = np.zeros_like(gain)
    scale = np.linalg.norm(axis)
    for label in np.intersect1d(roots, strong):
        component = labels == label
        ys, xs = np.nonzero(component & (gain > .2))
        along = np.ptp(xs*axis[0] + ys*axis[1]) / scale
        across = np.ptp(xs*axis[1] - ys*axis[0]) / scale
        if along > max(.06*scale, across):
            accepted[component] = gain[component]
    return accepted


def _predict(rgb, *, precise, multiview, ultra):
    base, person, veto, box = _fast(rgb, _resize_long(rgb, 1024), multiview=multiview, ultra=ultra)
    _checkpoint()
    alpha = _precise(rgb, person, base) if precise else base
    if ultra:
        _checkpoint()
        faces = _detect_faces(rgb, box)
        if faces:
            points = max(faces, key=lambda f: np.ptp(f[:, 0]) * np.ptp(f[:, 1]))
            _forehead_detail(rgb, alpha, points)
    if veto is not None:
        # Matting can fill in narrow clips. Cap only saturated pixels at
        # photo resolution so thin neutral strands can cross the accessory.
        x, y, right, bottom = box
        coverage = cv2.resize(veto, (right-x, bottom-y))
        left, top, width, height = cv2.boundingRect((coverage > 0).astype(np.uint8))
        region = np.s_[y+top:y+top+height, x+left:x+left+width]
        local = alpha[region]
        lab = cv2.cvtColor(rgb[region], cv2.COLOR_RGB2LAB).astype(np.float32)
        chroma = np.hypot(lab[..., 1]-128, lab[..., 2]-128)
        coverage = coverage[top:top+height, left:left+width]
        local *= 1 - coverage * np.clip((chroma - 20) / 10, 0, 1)
    return base, alpha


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

    # Exclusions include skin, clothing, accessories and confirmed gaps.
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

    a = _matte(img, tri)
    out = np.zeros_like(base)
    out[y0:y1, x0:x1] = cv2.resize(a, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
    return np.clip(out, 0, 1)


def _matte(img, tri):
    ch, cw = tri.shape
    x = np.concatenate([(img.astype(np.float32) / 255 - 0.5) / 0.5, tri[..., None]], 2)
    x = x.transpose(2, 0, 1)[None]
    x = np.pad(x, ((0, 0), (0, 0), (0, (-ch) % 32), (0, (-cw) % 32)))
    a = _run_vitmatte(x)[:ch, :cw]
    a[tri == 1.0] = 1.0
    a[tri == 0.0] = 0.0

    return a


@_on_worker
def hair_mask(rgb: np.ndarray, precise: bool = False, *, ultra=False) -> np.ndarray:
    """Return a uint8 grayscale mask (0..255) with the same width/height as `rgb`."""
    with _lock:
        _, alpha = _predict(rgb, precise=precise or ultra, multiview=precise or ultra, ultra=ultra)
    return (alpha * 255 + 0.5).astype(np.uint8)


def _refine(guide_rgb: np.ndarray, p: np.ndarray, work_size: int = 2048, *,
            retry_normalized: bool = False) -> np.ndarray:
    """Snap a low-res probability map to the photo edges (coarse-to-fine guided filter), at guide size."""
    guide = _resize_long(guide_rgb, work_size)
    gh, gw = guide.shape[:2]
    p = cv2.resize(p, (gw, gh), interpolation=cv2.INTER_LINEAR)
    for r_div, eps in ((80, 1e-2), (300, 1e-4), (800, 1e-5)):
        r = max(2, round(max(gw, gh) / r_div))
        refined = cv2.ximgproc.guidedFilter(guide, p, radius=r, eps=eps)
        # A nearly flat RGB region can destabilize the filter across a whole
        # scanline. Retry that pass before the next radius spreads the NaNs.
        if retry_normalized and not np.isfinite(refined).all():
            refined = cv2.ximgproc.guidedFilter(guide.astype(np.float32) / 255, p, radius=r, eps=eps)
        # Preserve the previous estimate wherever the output is still invalid.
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
            _checkpoint()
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
MAX_FACES = 10  # editor.js accepts as many in a project


def _landmarker():
    if "face" not in _cache:
        options = vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(FACE_MODEL)),
            num_faces=MAX_FACES,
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


def _size(points):
    return np.ptp(points[:, 0]) * np.ptp(points[:, 1])


@_on_worker
def face_landmarks(rgb: np.ndarray) -> list:
    """478 landmarks (468 mesh + 10 iris) in image pixels of every face, largest first.

    Like the hair: the model sees a small input, so each face found on the whole
    photo (or the head found by Selfie Multiclass) is refined on a crop around it."""
    with _lock:
        h, w = rgb.shape[:2]
        faces = sorted(_detect_faces(rgb, (0, 0, w, h)), key=_size, reverse=True)
        bounds = [(*f.min(0), *f.max(0)) for f in faces]
        if not bounds:
            small = _resize_long(rgb, 1024)
            sh, sw = small.shape[:2]
            sel = _confidences(SELFIE_MODEL, small, (sw, sh))
            hb = _bbox((sel[..., 1] + sel[..., 3]) > 0.5)
            if hb is None:
                return []
            k = w / sw
            bounds = [tuple(v * k for v in hb)]
        found = []
        for fb in bounds:
            _checkpoint()
            near = _detect_faces(rgb, _square_box(*fb, 0.6, w, h))
            if not near:
                continue
            centre = np.array([(fb[0] + fb[2]) / 2, (fb[1] + fb[3]) / 2])
            pts = min(near, key=lambda f: np.hypot(*(f.mean(0) - centre)))
            # Two detections of one face lead to the same refined points.
            if all(np.hypot(*(pts.mean(0) - f.mean(0))) > .25 * np.ptp(f[:, 0]) for f in found):
                found.append(pts)
        found.sort(key=_size, reverse=True)
        return [pts.round(2).tolist() for pts in found]


MAX_PIXELS = 16384 ** 2


def _open_image(data: bytes):
    """Check the size, then decode with the EXIF rotation applied."""
    import io

    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = None  # checked below, before decoding
    try:
        im = Image.open(io.BytesIO(data))
        size = im.width * im.height
    except Exception as e:
        raise ValueError("Invalid image") from e
    if size > MAX_PIXELS:
        raise ValueError(f"The photo is too large. The limit is {MAX_PIXELS // 10**6} megapixels.")
    try:
        im.load()
        return ImageOps.exif_transpose(im)
    except MemoryError:
        raise
    except Exception as e:
        raise ValueError("Invalid image") from e


def load_rgb(data: bytes) -> np.ndarray:
    """Decode an image, as photo editors show it, to RGB uint8."""
    from PIL import Image

    im = _open_image(data)
    try:
        if im.mode == "I" or im.mode.startswith("I;16"):
            # Pillow clips 16-bit grayscale at 255 instead of scaling it.
            gray = np.clip(np.asarray(im), 0, 65535).astype(np.uint32)
            im = Image.fromarray(((gray + 128) // 257).astype(np.uint8))
        elif im.has_transparency_data:
            # Ignore the colours hidden under transparent pixels.
            rgba = im.convert("RGBA")
            im = Image.new("RGBA", im.size, "white")
            im.alpha_composite(rgba)
        return np.array(im.convert("RGB"))
    except MemoryError:
        raise
    except Exception as e:
        raise ValueError("Invalid image") from e


def heic_to_png(data: bytes) -> bytes:
    """Upright sRGB copy of a HEIC photo, which browsers and models can read."""
    import io

    from PIL import ImageCms
    from pillow_heif import register_heif_opener

    register_heif_opener()
    im = _open_image(data)
    im = im.convert("RGBA" if im.has_transparency_data else "RGB")
    profile = im.info.get("icc_profile")
    if profile:  # iPhones use Display P3
        try:
            source = ImageCms.ImageCmsProfile(io.BytesIO(profile))
            im = ImageCms.profileToProfile(im, source, ImageCms.createProfile("sRGB"),
                                           renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC,
                                           flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
        except ImageCms.PyCMSError:
            pass  # unreadable profile: keep the values, as browsers do
    out = io.BytesIO()
    im.save(out, "PNG", compress_level=3, icc_profile=None, exif=b"")
    return out.getvalue()


if __name__ == "__main__":
    import sys

    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    rgb = load_rgb(Path(args[0]).read_bytes())
    cv2.imwrite(args[1], hair_mask(rgb, precise="--fast" not in sys.argv))
