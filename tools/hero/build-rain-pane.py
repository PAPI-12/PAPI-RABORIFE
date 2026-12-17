#!/usr/bin/env python3
"""
Build the hero's erasable steam pane from the ORIGINAL photograph.

    public/images/hero-rain-pane-1920.webp   (1920 x 1353)
    public/images/hero-rain-pane-1280.webp   (1280 x  902)

The pane is the real portrait seen through steamed glass: the original
plate (`hero-landscape-2560.webp`), softened under an even milky steam
blanket — shadows lifted, contrast eased, highlights left where they are,
calibrated against the chosen reference
(tools/hero/source/steam-blanket-reference.jpg — the option picked from the
generated previews) so the pane carries the photograph's own tonality the
way fogged glass does
— with fine condensation mist and the droplets and runnels of a real
rain-window photograph laid over it. Nothing else is painted. The pane
shares the original plate's geometry, so when the canvas is wiped the
sharp photograph underneath lines up with the fogged blur it replaces,
pixel for pixel.

Source (tools/hero/source/rain-window-1904.webp): the rain photograph the
water is lifted from. ONLY its water reaches the pane. Droplets and runnels
are picked out by fine-scale energy — a bead is a sharp highlight next to a
sharp dark rim, whereas everything else in that photograph (its own subject,
its background) is smooth — so no second person and no glass borders come
through with the rain. The water is kept as a luminance relief, which is what
a bead on glass is: a lens over whatever is behind it.

    pip install numpy opencv-python-headless
    python3 tools/hero/build-rain-pane.py
    HERO_DEBUG=1 ...  also writes tools/hero/source/debug-water.png
"""
from __future__ import annotations

import os
import sys

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'tools', 'hero', 'source')
OUT = os.path.join(ROOT, 'public', 'images')

ORIGINAL = os.path.join(OUT, 'hero-landscape-2560.webp')
RAIN = os.path.join(SRC, 'rain-window-1904.webp')

# Three tiers, the top one native so Retina/4K screens never upscale the
# glass: the 2559-wide plate (file named 2560, matching the photograph's
# convention) carries the droplets at their true size, 1920/1280 are
# downsampled from it. The fogged base is always the shipped photograph at
# the tier's own resolution, so the pane and the picture under it share one
# grade at every size.
TIERS = ((2559, 1803, 2560), (1920, 1353, 1920), (1280, 902, 1280))
BUDGET = 200 * 1024       # every hero WebP stays under 200 KB …
BUDGET_TOP = 460 * 1024   # … except the native top tier, smoke's pane budget

# ── The steam glass ────────────────────────────────────────────────────
# Steam diffusion of the photograph, in pixels at the 1920 tier.
BLUR_SIGMA = 8.0
# The picked steam blanket, calibrated against glass-options/steam-blanket.jpg:
# that reference shares the photograph's own histogram (mean 175 vs 167, p50
# 204 vs 206) with the shadows lifted and the contrast eased — fog does not
# darken the picture, it thins it. A linear transfer reproduces it: gain and
# lift solve p10→64 and p50→204 of the reference, which lands p90 within a
# handful of levels and the standard deviation almost exactly (57 vs 58).
STEAM_GAIN = 0.86
STEAM_LIFT = 27.0
# A warm white veil, a touch stronger toward the top-left where steam catches
# the light — the reference's highlights sit a few levels above a bare curve.
STEAM_TINT_RGB = (238.0, 235.0, 230.0)
STEAM_TINT_ALPHA = (0.10, 0.05)          # (top-left stop, bottom-right stop)
# Fine condensation mist: seeded gaussian noise, blurred to a fine scale and
# re-normalised, added as a luminance wobble so the blanket reads as texture
# rather than a flat wash. Fixed seed — the build stays deterministic.
MIST_AMPLITUDE = 5.5                     # ± luminance at the 1920 tier
MIST_SIGMA = 1.6
MIST_SEED = 20261217
WATER_GAIN = 1.1             # relief strength relative to the rain photograph

# ── Separating the water ───────────────────────────────────────────────
MEDIAN = 45          # background estimate: a median wider than any bead
HP_SIGMA = 1.5       # "fine scale" for the energy measure
E_HI, E_LO = 900.0, 350.0   # hysteresis on fine-scale energy
MIN_BEAD = 10        # px², components smaller than this are noise
MAX_HOLE = 1400      # px², bead interiors to fill; larger holes are background


def imread(path: str) -> np.ndarray:
    im = cv2.imread(path, cv2.IMREAD_COLOR)
    if im is None:
        sys.exit(f'missing source: {path}')
    return im.astype(np.float32)


def water_relief(rain: np.ndarray) -> np.ndarray:
    """The rain photograph's water as a signed luminance relief (H×W).

    1. Residual = photograph − wide median: the beads and runnels, plus a
       faint, smooth ghost of whatever the median could not follow.
    2. Fine-scale energy of the residual, with hysteresis: water is sharp,
       the ghost is smooth, so the ghost never seeds and is discarded.
    3. Close small gaps, fill bead interiors, soften the edge.
    """
    r8 = np.clip(rain, 0, 255).astype(np.uint8)
    resid = rain - cv2.medianBlur(r8, MEDIAN).astype(np.float32)

    hp = resid - cv2.GaussianBlur(resid, (0, 0), HP_SIGMA)
    energy = cv2.GaussianBlur((hp ** 2).sum(axis=2), (0, 0), 2.5)

    low = (energy > E_LO).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(low, connectivity=8)
    seeded = np.zeros(n, bool)
    seeded[np.unique(labels[energy > E_HI])] = True
    seeded[0] = False
    seeded &= stats[:, cv2.CC_STAT_AREA] >= MIN_BEAD
    mask = seeded[labels].astype(np.uint8)

    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))

    holes = (1 - mask).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(holes, connectivity=4)
    fill = stats[:, cv2.CC_STAT_AREA] < MAX_HOLE
    fill[0] = False
    fill[np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))] = False
    mask = mask | fill[labels].astype(np.uint8)

    soft = np.clip(cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 1.2) * 1.15, 0, 1)
    lum = 0.114 * resid[..., 0] + 0.587 * resid[..., 1] + 0.299 * resid[..., 2]
    return lum * soft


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


def diagonal(w: int, h: int) -> np.ndarray:
    """0 at the top-left corner → 1 at the bottom-right, shaped H×W×1.

    The same parameter a canvas linear gradient from (0,0) to (w,h) uses.
    """
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    t = (xx * w + yy * h) / float(w * w + h * h)
    return np.clip(t, 0, 1)[..., None]


def steam_mist(w: int, h: int) -> np.ndarray:
    """Fine condensation texture as a signed luminance wobble (H×W×1).

    Seeded gaussian noise, blurred to a fine scale and re-normalised to one
    standard deviation, so the amplitude is the wobble's true spread and the
    build is bit-for-bit reproducible.
    """
    rng = np.random.default_rng(MIST_SEED)
    n = rng.standard_normal((h, w)).astype(np.float32)
    n = cv2.GaussianBlur(n, (0, 0), MIST_SIGMA)
    n /= float(n.std()) + 1e-6
    return (n * MIST_AMPLITUDE)[..., None]


def build_pane(original: np.ndarray, water: np.ndarray, w: int, h: int) -> np.ndarray:
    photo = cover_resize(original, w, h)
    scale = w / 1920.0
    soft = cv2.GaussianBlur(photo, (0, 0), BLUR_SIGMA * scale)

    # The steam blanket over the softened photograph: the calibrated
    # transfer, then the warm veil along the diagonal the light falls on,
    # then the fine mist that keeps the blanket from reading as a wash.
    glass = soft * STEAM_GAIN + STEAM_LIFT
    t = diagonal(w, h)
    tint = np.array(STEAM_TINT_RGB, np.float32)[::-1]         # BGR
    a0, a1 = STEAM_TINT_ALPHA
    veil = (a0 + (a1 - a0) * t).astype(np.float32)
    glass = glass * (1 - veil) + tint * veil
    glass = glass + steam_mist(w, h)

    # The water, cover-fitted to the same frame so the beads keep their
    # aspect and no edge of the layer is ever inside the pane.
    relief = cover_resize(water[..., None], w, h)
    if relief.ndim == 2:
        relief = relief[..., None]
    return np.clip(glass + relief * WATER_GAIN, 0, 255)


def encode(path: str, img: np.ndarray, budget: int) -> int:
    im = img.astype(np.uint8)
    for q in range(84, 40, -2):
        ok, buf = cv2.imencode('.webp', im, [cv2.IMWRITE_WEBP_QUALITY, q])
        if ok and len(buf) <= budget:
            buf.tofile(path)
            return q
    sys.exit(f'{path}: cannot fit under {budget} bytes')


def main() -> None:
    original = imread(ORIGINAL)
    water = water_relief(imread(RAIN))
    if os.environ.get('HERO_DEBUG'):
        cv2.imwrite(os.path.join(SRC, 'debug-water.png'),
                    np.clip(128 + water * 1.2, 0, 255).astype(np.uint8))

    for w, h, name in TIERS:
        pane = build_pane(original, water, w, h)
        path = os.path.join(OUT, f'hero-rain-pane-{name}.webp')
        budget = BUDGET_TOP if name == 2560 else BUDGET
        q = encode(path, pane, budget)
        print(f'{os.path.relpath(path, ROOT)}  {w}x{h}  q={q}  {os.path.getsize(path) / 1024:.1f} KB')


if __name__ == '__main__':
    main()
