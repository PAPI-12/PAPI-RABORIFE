/**
 * The living water.
 *
 * Photographs of real water, moving: darkening passes that take the shape of
 * the currents, a light pass on their ridges, drifting glints, a rake of light
 * that travels, air rising through it — and the hero photograph held *inside*
 * the sheet, laid out with the page's own cover maths, so it ripples with the
 * water rather than sitting still beneath it. The whole sheet is then drawn
 * back in bands, each row pushed sideways by a travelling wave, so no
 * highlight in the water is where it was a moment ago.
 *
 * Nothing here touches React. `ChopOpening` paints the launch with it and
 * `waterDemo` drives it from sliders, so what is approved in the lab is
 * literally the same code that ships.
 */

const TAU = Math.PI * 2;
const band = (x: number, a: number, b: number) =>
  Math.min(1, Math.max(0, (x - a) / (b - a)));

/** The tuning. Defaults are what ships; the lab overwrites pieces of it. */
export type WaterLook = {
  /** How much of the hero is held inside the water out of the gate. */
  glimpseBase: number;
  /** And how much more it comes up to as the water settles. */
  glimpse: number;
  /** Depth: how dark the sheet's floor and body are. */
  depth: number;
  /** The light breaking on the surface. */
  light: number;
  /** Speed of every current, glint and wave. 1 is the shipped speed. */
  motion: number;
  /** How far each band is pushed sideways, in CSS pixels. */
  amp: number;
};
export const LOOK: WaterLook = {
  glimpseBase: 0.12,
  glimpse: 0.56,
  depth: 1.3,
  light: 0.45,
  motion: 1,
  amp: 12,
};

export const WATER_TOP = '#171a1c';
export const WATER_SURFACE = '#101314';
export const WATER_MID = '#0a0d0e';
export const WATER_DEEP = '#06080a';
export const WATER_FLOOR = '#040506';

/** How opaque the sheet is ever allowed to get, top to bottom. The page behind
 *  it — the hero, its headline rising — keeps breathing through the water
 *  instead of being switched off behind it. */
const THIN_TOP = 0.9;
const THIN_FLOOR = 0.96;
export const thinDown = (ctx: CanvasRenderingContext2D, W: number, H: number) => {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `rgba(0,0,0,${THIN_TOP})`);
  g.addColorStop(1, `rgba(0,0,0,${THIN_FLOOR})`);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
};
export const WATER_SRC = {
  blob: '/images/water/blob.jpg',
  blob2: '/images/water/blob2.jpg',
  splash: '/images/water/splash.jpg',
  flood: '/images/water/flood.jpg',
} as const;
export type Water = Record<keyof typeof WATER_SRC, HTMLImageElement>;
export const loadWater = (): Water => {
  const one = (src: string) => { const img = new Image(); img.src = src; return img; };
  return {
    blob: one(WATER_SRC.blob),
    blob2: one(WATER_SRC.blob2),
    splash: one(WATER_SRC.splash),
    flood: one(WATER_SRC.flood),
  };
};
/** A photograph that has actually arrived. */
export const arrived = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
export const BUBBLES: Array<{ x: number; y: number; r: number; sp: number }> = (() => {
  let s = 0x3ade0917;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 9 }, () => ({
    x: (rnd() * 2 - 1) * 0.9,
    y: rnd(),
    r: 1.6 + Math.pow(rnd(), 1.6) * 6,
    sp: 0.55 + rnd() * 0.8,
  }));
})();
/** One moving photograph of water, composited into the sheet. */
export const drift = (
  x: CanvasRenderingContext2D, img: HTMLImageElement, W: number, H: number,
  mode: GlobalCompositeOperation, cx: number, cy: number,
  rot: number, zoom: number, alpha: number,
) => {
  if (alpha <= 0.01 || !arrived(img)) return;
  x.save();
  x.globalCompositeOperation = mode;
  x.globalAlpha = alpha;
  x.translate(cx, cy);
  x.rotate(rot);
  x.scale(zoom, zoom);
  x.drawImage(img, -W / 2, -H / 2, W, H);
  x.restore();
};
/** The light breaking on the surface: soft, organic blooms that drift, so the
 *  sheet never wears the same pattern twice — and never a lattice. */
export const drawGlints = (
  x: CanvasRenderingContext2D, W: number, H: number, now: number, alpha: number,
) => {
  if (alpha <= 0.01) return;
  x.save();
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i += 1) {
    const px = W * (0.5 + Math.sin(now / (2100 + i * 380) + i * 1.7) * 0.42);
    const py = H * (0.5 + Math.cos(now / (2600 + i * 310) + i * 2.3) * 0.4);
    const r = 90 + i * 46 + Math.sin(now / 1400 + i) * 22;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha * 0.5})`);
    g.addColorStop(0.45, `rgba(232,238,243,${alpha * 0.22})`);
    g.addColorStop(1, 'rgba(200,210,218,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, r, 0, TAU);
    x.fill();
  }
  x.restore();
};
/**
 * The hero photograph, laid out exactly as the page has laid it out, so the
 * sheet can hold it *inside* the water and ripple it — the page itself stays
 * sealed underneath, and the glimpse through the water is this one.
 */
export type HeroPlate = { img: HTMLImageElement; dx: number; dy: number; dw: number; dh: number };
let heroCache: { at: number; W: number; H: number; val: HeroPlate | null } =
  { at: -1e9, W: 0, H: 0, val: null };
export const heroPlate = (W: number, H: number, now: number): HeroPlate | null => {
  if (heroCache.W === W && heroCache.H === H && now - heroCache.at < 300) return heroCache.val;
  let val: HeroPlate | null = null;
  const el = document.querySelector<HTMLImageElement>('#hero img.hero-photo');
  if (el && el.complete && el.naturalWidth > 0) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      // `object-fit: cover`, in the same terms the browser uses.
      const fit = Math.max(r.width / el.naturalWidth, r.height / el.naturalHeight);
      const dw = el.naturalWidth * fit;
      const dh = el.naturalHeight * fit;
      const [px, py] = (getComputedStyle(el).objectPosition || '50% 50%')
        .trim()
        .split(/\s+/)
        .map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : 0.5));
      val = {
        img: el,
        dx: r.left + (r.width - dw) * (px || 0),
        dy: r.top + (r.height - dh) * (py || 0),
        dw,
        dh,
      };
    }
  }
  heroCache = { at: now, W, H, val };
  return val;
};
export type WaterSheet = {
  /** White where the water still is, transparent where it has been pushed. */
  mask: HTMLCanvasElement;
  mctx: CanvasRenderingContext2D;
  /** This frame's water, masked to the sheet, ready to composite. */
  wet: HTMLCanvasElement;
  wctx: CanvasRenderingContext2D;
  /** Its own pixel ratio: water is soft, so it never needs the full one. */
  scale: number;
};
let liveSheet: WaterSheet | null = null;

export const buildSheet = (W: number, H: number, dpr: number): WaterSheet | null => {
  // A fixed pixel budget for the living water: it is soft, so it never needs
  // the full ratio, and the frame must not cost more than the frame before.
  const budget = 4_500_000;
  const scale = Math.min(dpr, 1.5, Math.max(0.75, Math.sqrt(budget / Math.max(1, W * H))));
  const w = Math.max(1, Math.round(W * scale));
  const h = Math.max(1, Math.round(H * scale));
  if (liveSheet && liveSheet.mask.width === w && liveSheet.mask.height === h) return liveSheet;
  try {
    const make = () => {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      return cv;
    };
    const mask = make();
    const mctx = mask.getContext('2d');
    const wet = make();
    const wctx = wet.getContext('2d');
    if (!mctx || !wctx) return null;
    // All water to begin with.
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.fillStyle = '#ffffff';
    mctx.fillRect(0, 0, w, h);
    liveSheet = { mask, mctx, wet, wctx, scale };
    return liveSheet;
  } catch {
    return null;
  }
};

/** Start a fresh sheet: every pixel of the water back where it was. */
export const resetSheet = () => {
  if (!liveSheet) return;
  const { mask, mctx } = liveSheet;
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.globalCompositeOperation = 'source-over';
  mctx.globalAlpha = 1;
  mctx.clearRect(0, 0, mask.width, mask.height);
  mctx.fillStyle = '#ffffff';
  mctx.fillRect(0, 0, mask.width, mask.height);
};

/** Push the water out from under the cursor: a soft brush, eaten away. */
export const eraseAt = (sh: WaterSheet, x: number, y: number, r: number) => {
  const { mctx } = sh;
  // The mask lives at the sheet's own scale: CSS pixels in, mask pixels out.
  // Anything else and the brush trails behind the cursor on a retina screen.
  mctx.setTransform(sh.scale, 0, 0, sh.scale, 0, 0);
  mctx.globalCompositeOperation = 'destination-out';
  // A firm core under a soft edge: one pass opens a clear hole, and what is
  // left behind reads as water being pushed rather than an eraser.
  const g = mctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(0,0,0,0.95)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  mctx.fillStyle = g;
  mctx.beginPath();
  mctx.arc(x, y, r, 0, TAU);
  mctx.fill();
  mctx.globalCompositeOperation = 'source-over';
};
/**
 * Paint the living water for this frame and mask it to what the cursor has
 * left, then hand it back for compositing. `since` is how long the sheet has
 * held (ms): the hero comes up through the water as it settles.
 *
 * The water is not a wash laid over a picture — it darkens and textures what
 * is under it (multiply), its ridges catch the light (screen), and the light
 * on its surface keeps moving. That is what makes it water and not a tint.
 */
export const paintSheet = (
  c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number,
  sh: WaterSheet, water: Water, since: number,
  place?: { y?: number; alpha?: number; glimpse?: number; pointer?: { x: number; y: number } },
  look?: Partial<WaterLook>,
) => {
  const L = { ...LOOK, ...look };
  const t = now * L.motion;
  const { wctx: x, scale } = sh;
  x.setTransform(scale, 0, 0, scale, 0, 0);
  x.globalCompositeOperation = 'source-over';
  x.globalAlpha = 1;
  x.clearRect(0, 0, W, H);

  // The body of the water: deep, and never quite still — the whole sheet
  // breathes by a few pixels, so no edge of it ever reads as a still.
  const bob = Math.sin(t / 2200) * 3;
  const gr = x.createLinearGradient(0, bob - 6, 0, H + bob);
  gr.addColorStop(0, WATER_TOP);
  gr.addColorStop(0.3, WATER_SURFACE);
  gr.addColorStop(0.62, WATER_MID);
  gr.addColorStop(0.86, WATER_DEEP);
  gr.addColorStop(1, WATER_FLOOR);
  x.fillStyle = gr;
  x.fillRect(0, 0, W, H);

  // The hero, held inside the water: the same photograph the page laid out,
  // laid out again here, so it ripples with the sheet instead of sitting
  // still underneath it. It comes up as the water settles over the page.
  const plate = heroPlate(W, H, t);
  const seeing = (L.glimpseBase + L.glimpse * band(since, 0, 1000)) * (place?.glimpse ?? 1);
  if (plate && seeing > 0.01) {
    x.globalAlpha = seeing;
    x.drawImage(plate.img, plate.dx, plate.dy, plate.dw, plate.dh);
    x.globalAlpha = 1;
  }

  // Two currents of the same real water, sliding against each other: each
  // pass darkens the sheet into the shape of its own ripples...
  drift(x, water.flood, W, H, 'multiply',
    W / 2 + Math.sin(t / 2400) * W * 0.09, H / 2 + Math.cos(t / 2900) * H * 0.06,
    0.022 * Math.sin(t / 3800), 1.25, 0.8);
  drift(x, water.flood, W, H, 'multiply',
    W / 2 + Math.cos(t / 1900) * W * 0.1, H / 2 + Math.sin(t / 2300) * H * 0.07,
    -0.03 * Math.cos(t / 3100), 1.5, 0.3);
  // ...and the third catches the light on their ridges.
  drift(x, water.flood, W, H, 'screen',
    W / 2 + Math.cos(t / 2100) * W * 0.11, H / 2 + Math.sin(t / 2600) * H * 0.07,
    -0.02 * Math.cos(t / 2900), 1.3, 0.18);
  drift(x, water.blob2, W, H, 'screen',
    W / 2 + Math.sin(t / 3300) * W * 0.07, H / 2 + Math.cos(t / 2700) * H * 0.08,
    0.03 * Math.sin(t / 5200), 1.7, 0.11);
  const splashK = 1 - band(since, 0, 2400);
  drift(x, water.splash, W, H, 'screen', W / 2, H / 2,
    0.05 * Math.sin(t / 3600), 1.4, 0.1 * splashK);

  // The light of the surface, breaking and drifting.
  drawGlints(x, W, H, t, L.light);

  // One long rake of light travelling across the face of the water, so the
  // sheet is never lit the same way twice.
  x.save();
  x.globalCompositeOperation = 'lighter';
  const bx = ((t / 16) % (W * 2.2)) - W * 0.6;
  const beam = x.createLinearGradient(bx - W * 0.22, 0, bx + W * 0.22, H * 0.5);
  beam.addColorStop(0, 'rgba(255,255,255,0)');
  beam.addColorStop(0.5, 'rgba(244,247,250,0.1)');
  beam.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = beam;
  x.fillRect(0, 0, W, H);
  x.restore();

  // Air still coming up through it.
  x.save();
  x.strokeStyle = 'rgba(255,255,255,0.4)';
  x.fillStyle = 'rgba(234,247,255,0.08)';
  x.lineWidth = 1.1;
  for (const b of BUBBLES) {
    const rise = (t * 0.00024 * b.sp + b.y) % 1;
    const by = H * (1 - rise);
    const bxp = W * (0.5 + b.x * 0.55) + Math.sin(t / 520 + b.y * 17) * 16;
    const rr = b.r * (0.7 + 0.3 * Math.sin(rise * Math.PI));
    x.globalAlpha = 0.45 * Math.sin(rise * Math.PI);
    x.beginPath();
    x.arc(bxp, by, rr, 0, TAU);
    x.fill();
    x.stroke();
  }
  x.restore();

  // Depth: the floor of the sheet is darker than its surface.
  const veil = x.createLinearGradient(0, 0, 0, H);
  veil.addColorStop(0, `rgba(3,10,17,${0.1 * L.depth})`);
  veil.addColorStop(0.55, `rgba(4,13,21,${0.16 * L.depth})`);
  veil.addColorStop(1, `rgba(2,7,12,${0.22 * L.depth})`);
  x.fillStyle = veil;
  x.fillRect(0, 0, W, H);

  // The water knows where the cursor is: a soft light opens under it, so
  // pushing it feels like touching water and not dragging an eraser.
  const at = place?.pointer;
  if (at) {
    const hr = Math.min(W, H) * 0.2;
    const hg = x.createRadialGradient(at.x, at.y, 0, at.x, at.y, hr);
    hg.addColorStop(0, 'rgba(255,255,255,0.16)');
    hg.addColorStop(0.5, 'rgba(230,238,244,0.06)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    x.save();
    x.globalCompositeOperation = 'lighter';
    x.fillStyle = hg;
    x.beginPath();
    x.arc(at.x, at.y, hr, 0, TAU);
    x.fill();
    x.restore();
  }

  // Deep water, not paint — and then the shape the cursor has left of it.
  thinDown(x, W, H);
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'destination-in';
  x.globalAlpha = 1;
  x.drawImage(sh.mask, 0, 0);
  x.globalCompositeOperation = 'source-over';

  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.clearRect(0, 0, W, H);
  c.save();
  c.translate(0, place?.y ?? 0);
  c.globalAlpha = place?.alpha ?? 1;
  // The surface keeps moving: the sheet is drawn back in bands, each row
  // pushed sideways by a travelling wave, so every highlight in the water is
  // somewhere else a moment later. Water, not a photograph of water.
  const bands = 64;
  const amp = L.amp;
  const s = sh.scale;
  const shift = (y: number) =>
    Math.sin(t / 640 + y * 0.013) * 7 + Math.sin(t / 430 + y * 0.029) * 3.5;
  // Whole bands, edge to edge: overlapping them draws the same rows twice and
  // every seam shows as a line across the water.
  for (let i = 0; i < bands; i += 1) {
    const y0 = Math.round((i * H) / bands);
    const y1 = Math.round(((i + 1) * H) / bands);
    if (y1 <= y0) continue;
    const sy = Math.min(sh.wet.height - 1, Math.round(y0 * s));
    const sy1 = Math.min(sh.wet.height, Math.round(y1 * s));
    if (sy1 <= sy) continue;
    c.drawImage(sh.wet,
      0, sy, sh.wet.width, sy1 - sy,
      shift(y0) - amp, y0, W + amp * 2, y1 - y0);
  }
  c.restore();
};