#!/usr/bin/env python3
"""
Build the hero's erasable steam pane from the PICKED reference.

    public/images/hero-rain-pane-2560.webp   (2559 x 1803)
    public/images/hero-rain-pane-1920.webp   (1920 x 1353)
    public/images/hero-rain-pane-1280.webp   (1280 x  902)

The pane IS the picked glass: tools/hero/source/steam-blanket-reference.jpg
— the option chosen from the generated previews — cover-fitted to each tier
of the original plate's geometry. No re-grade, no added texture, no
approximation: the fog, the mist, the droplets and the runnels are the
picked image's own pixels, so the glass on screen is exactly the glass that
was chosen. Because the pane is fitted to the plate's geometry, the canvas
draws it at the exact rectangle `object-fit: cover` gives the photograph,
and the wipe reveals the face that was always underneath.

The source is 1904 px wide: the top tier re-samples it to 2559 (the same
resolution ceiling the rain-window water layer always had), the lower tiers
are true downsamples. Run it AFTER the photograph so both are built from
the same plate.

    pip install numpy opencv-python-headless
    python3 tools/hero/build-rain-pane.py
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'tools', 'hero', 'source')
OUT = os.path.join(ROOT, 'public', 'images')

# The picked glass, verbatim — the reference the user selected from the
# generated options (committed here so the build stays reproducible).
PICKED = os.path.join(SRC, 'steam-blanket-reference.jpg')

# Three tiers, the top one native so Retina/4K screens never upscale the
# glass beyond the source's own ceiling: the 2559-wide plate (file named
# 2560, matching the photograph's convention), with 1920/1280 true
# downsamples. Every tier is cover-fitted from the picked image, so the
# pane and the picture under it share one geometry at every size.
TIERS = ((2559, 1803, 2560), (1920, 1353, 1920), (1280, 902, 1280))
BUDGET = 200 * 1024       # every hero WebP stays under 200 KB …
BUDGET_TOP = 460 * 1024   # … except the native top tier, smoke's pane budget


def imread(path: str) -> np.ndarray:
    im = cv2.imread(path, cv2.IMREAD_COLOR)
    if im is None:
        sys.exit(f'missing source: {path}')
    return im.astype(np.float32)


def cover_resize(img: np.ndarray, w: int, h: int) -> np.ndarray:
    """object-fit: cover — scale to fill w×h, centre-crop the excess."""
    sh, sw = img.shape[:2]
    s = max(w / sw, h / sh)
    rw, rh = int(round(sw * s)), int(round(sh * s))
    interp = cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC
    r = cv2.resize(img, (rw, rh), interpolation=interp)
    x0 = (rw - w) // 2
    y0 = (rh - h) // 2
    return r[y0:y0 + h, x0:x0 + w]


def encode(path: str, img: np.ndarray, budget: int) -> int:
    im = img.astype(np.uint8)
    for q in range(84, 40, -2):
        ok, buf = cv2.imencode('.webp', im, [cv2.IMWRITE_WEBP_QUALITY, q])
        if ok and len(buf) <= budget:
            buf.tofile(path)
            return q
    sys.exit(f'{path}: cannot fit under {budget} bytes')


def main() -> None:
    picked = imread(PICKED)

    for w, h, name in TIERS:
        pane = cover_resize(picked, w, h)
        path = os.path.join(OUT, f'hero-rain-pane-{name}.webp')
        budget = BUDGET_TOP if name == 2560 else BUDGET
        q = encode(path, pane, budget)
        print(f'{os.path.relpath(path, ROOT)}  {w}x{h}  q={q}  {os.path.getsize(path) / 1024:.1f} KB')


if __name__ == '__main__':
    main()
