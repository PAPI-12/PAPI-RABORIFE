#!/usr/bin/env python3
"""
Encode the hero photograph's 4x top tier.

    public/images/hero-landscape-7680.webp   (7680 x 5412)

The tiers in build-hero-plate.py are sampled DOWN from 4x super-resolution
masters, and the 3840 tier is the ceiling of that plate. Displays that need
more than 3840 device pixels from the hero (a 2560 CSS-px Retina screen
asks for 5120) were left browser-upscaling the 3840 file. This tier closes
that gap: the 1920 tier — itself a downsample of the SR master, graded and
textured — is taken through the same 4x learned super-resolution as the
masters (tools/hero/upscale.py, Upscayl `high-fidelity-4x`), giving exactly
7680x5412.

An exact integer scale is the point: the geometry is the plate's geometry
multiplied by four, so the earring stud's normalised coordinates, the rain
pane's cover fit and every authored measurement stay identical at this
tier — no re-registration, no drift. The pane is deliberately NOT upscaled:
its source glass is 1904 px wide and the canvas buffer is capped at
3,000,000 px (see Hero.tsx), so a larger pane plate could never be drawn.

    git clone --depth 1 --filter=blob:none --sparse https://github.com/upscayl/upscayl
    (cd upscayl && git sparse-checkout set resources/models)
    pip install numpy opencv-python-headless ncnn
    python3 tools/hero/upscale.py upscayl/resources/models/high-fidelity-4x \
        public/images/hero-landscape-1920.webp /tmp/hero-landscape-7680.png
    python3 tools/hero/build-hero-7680.py /tmp/hero-landscape-7680.png

Encodes at the highest quality that fits the same 720 KB budget as the
3840 tier (enforced by tools/smoke/hero.mjs for every photograph tier).
Only displays whose cover-aware `sizes` x DPR exceeds 3840 ever fetch it.
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.environ.get('PLATE_OUT', os.path.join(ROOT, 'public', 'images'))

W, H = 7680, 5412          # exactly 4x the 1920x1353 tier
BUDGET = 720 * 1024        # same ceiling as the 3840 tier (smoke budget)


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    img = cv2.imread(sys.argv[1], cv2.IMREAD_COLOR)
    if img is None:
        sys.exit(f'cannot read {sys.argv[1]}')
    assert img.shape[:2] == (H, W), \
        f'expected the 4x master at {W}x{H}, got {img.shape[1]}x{img.shape[0]} — ' \
        'run upscale.py on hero-landscape-1920.webp (1920x1353) first'

    path = os.path.join(OUT, 'hero-landscape-7680.webp')
    for q in range(92, 58, -2):
        ok, buf = cv2.imencode('.webp', img, [cv2.IMWRITE_WEBP_QUALITY, q])
        if ok and len(buf) <= BUDGET:
            buf.tofile(path)
            print(f'{os.path.relpath(path, ROOT)}  {W}x{H}  q={q}  {len(buf) / 1024:.0f} KB')
            return
    sys.exit(f'{path}: cannot fit under {BUDGET} bytes even at the lowest quality')


if __name__ == '__main__':
    main()
