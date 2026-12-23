"""Compare M1/M2 or (--m3) M2/M3 on local numbered portraits."""
import csv
import json
import sys
from pathlib import Path
from statistics import median
from time import perf_counter

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import segment


def portraits():
    return sorted((p for p in (ROOT / 'test').glob('*') if p.stem.isdecimal()
                   and p.suffix.lower() in {'.jpg', '.jpeg', '.png', '.avif', '.webp'}),
                  key=lambda p: int(p.stem))


def measure(rgb, mode):
    start = perf_counter()
    base, alpha = segment._predict(rgb, precise=True, multiview=mode >= 2, ultra=mode == 3)
    elapsed = perf_counter() - start
    if not np.isfinite(base).all() or not np.isfinite(alpha).all():
        raise ValueError('Non-finite mask')
    return (alpha * 255 + .5).astype(np.uint8), elapsed


def difference(a, b):
    """BGRA overlay: magenta for lost coverage, green for gained coverage."""
    delta = cv2.absdiff(a, b)
    overlay = np.empty((*delta.shape, 4), np.uint8)
    overlay[:] = (205, 0, 255, 0)
    overlay[b > a] = (110, 255, 0, 0)
    overlay[..., 3] = delta
    return overlay


def main():
    files = portraits()
    if not files:
        sys.exit('No numbered images in test/')
    device = segment.config()['device']
    latest = 3 if '--m3' in sys.argv else 2
    if latest == 3 and not segment.ultra_available():
        sys.exit('M3 richiede CUDA e setup-m3.ps1')
    out = ROOT / 'test' / f'm{latest}' / device
    out.mkdir(parents=True, exist_ok=True)
    segment.preload()
    measure(segment.load_rgb(files[0].read_bytes()), latest)
    rows = []
    for i, path in enumerate(files):
        rgb = segment.load_rgb(path.read_bytes())
        # Alternate order to distribute cache and warm-up effects.
        order = (latest-1, latest) if i % 2 == 0 else (latest, latest-1)
        pair = {m: measure(rgb, m) for m in order}
        (a, t1), (b, t2) = pair[latest-1], pair[latest]
        for label, alpha in [(f'm{latest-1}', a), (f'm{latest}', b), ('diff', difference(a, b))]:
            target = out / f'{path.stem}-{label}.png'
            if not cv2.imwrite(str(target), alpha):
                raise OSError(target)
        change = cv2.absdiff(a, b).sum() / max(1, a.sum())
        rows.append((path.name, round(t1, 3), round(t2, 3), round(100 * change, 2)))
        print(*rows[-1], flush=True)
    report(out, rows, latest)


def report(out, rows, latest=2):
    template = Path(__file__).with_suffix('.html').read_text(encoding='utf8')
    template = template.replace('/*LATEST*/', str(latest))
    (out / 'index.html').write_text(template.replace('/*DATA*/', json.dumps(rows)), encoding='utf8')
    with (out / 'tempi.csv').open('w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['foto', f'M{latest-1}_s', f'M{latest}_s', f'variazione_assoluta_percento_su_M{latest-1}'])
        writer.writerows(rows)
    print(f'Median M{latest-1}/M{latest} (s)', *(median(row[k] for row in rows) for k in (1, 2)))


if __name__ == '__main__':
    main()
