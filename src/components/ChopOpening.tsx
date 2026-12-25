import React, { useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../hooks/useScrollLock';
import { CHOP, CHOP_BONE, CHOP_LIME, CHOP_O_RADIUS, CHOP_SEAM, CHOP_TAGLINE } from './chopLogo';
import { createVaultSound, type VaultSound } from './vaultSound';
import { getSmoothScroller } from '../lib/smoothScroll';

/**
 * CHOP — the vault on the front door.
 *
 * The four letters of the logo are the combination. The visitor turns each
 * one upright, in order: C, H, O, P. Turning is a *scroll*: the wheel, the
 * trackpad, a drag round the dial, a tap, an arrow key — all of them drive
 * the same weighted wheel, and one long scroll carries on from one letter
 * into the next. Each notch clicks past under the hand; each letter that
 * lands clicks home.
 *
 * When P lands the letters close up into the wordmark and the cut in the O
 * heals. Then the C wakes, and the other three shrink back as it opens its
 * mouth: it runs the length of the word eating them, H then O then P, carries
 * on past the end, turns right round to face the way it came, and glides into
 * the dead centre at the size it has always been — charging from bone to
 * lime as it goes. There it spins: gradually, then fast, until the letter is
 * only motion and real water takes its place with a splash. The water fills
 * the page — photographed, not drawn — and holds. The cursor wipes it away
 * until the hero is standing exactly where it should be, and what the water
 * leaves behind is glass: the rain pane, wet, waiting to be wiped.
 *
 * Or they press Skip. The choice is offered from the first frame.
 *
 * One canvas draws it all; transparent buttons over the dials take pointer,
 * touch and keyboard, and a wheel handler on the root takes the scroll. The
 * page behind is never touched: the hero keeps its own glass sealed until
 * `onReveal` / `onDone` (see Hero's `sealed`).
 */

const LETTERS = ['C', 'H', 'O', 'P'] as const;
const O = 2;
const P = 3;

/** Degrees from upright. All of them reach upright clockwise, by turning. */
const START = [-90, -135, -90, -90];
/** A halved disc looks the same upside down, so the O is home twice a turn. */
const PERIOD = [360, 360, 180, 360];
const NOTCH = 45;
/** This close to upright, the letter is drawn home out of the visitor's hand. */
const CATCH = 10;
/** Marks around each dial; the sound ticks on every one. */
const MARK = 15;
/** Stiffness of a turning letter: a notch takes about a third of a second. */
const TURN_SPEED = 13;
/** How long the visitor must pause before the guide shows the way again. */
const GUIDE_AFTER_MS = 900;
const GUIDE_LOOP_MS = 2400;
/** Degrees of scroll per CSS pixel: a detent every ~90px, so a wheel's own
 *  notch is a detent and a trackpad glide is a run of them. */
const SCROLL_DEG = 0.5;
/** Notches one wheel event may apply, so an inertial blast cannot run away. */
const MAX_NOTCHES = 6;

/**
 * Beats after the last letter lands, in ms.
 *
 * bolt → join → lime → tagline: the vault finishes opening and the logo
 * assembles. devour: the C eats the word, turns round and takes the centre,
 * at the size it has always been. spin: it turns faster and faster until
 * water is all it is. flood: the splash blooms and the photographed water
 * takes the whole page — and holds there until the cursor has wiped enough
 * of it away, or the sheet gives up and drains itself.
 */
const T = {
  bolt: [80, 520],
  join: [430, 1250],
  lime: [1000, 1420],
  tagline: [1300, 1680],
  devour: [1700, 4200],
  spin: [4200, 5500],
  flood: [5500, 6800],
} as const;

/** Fractions of the devour at which each letter goes down. */
const EAT = [0.13, 0.35, 0.57] as const;
/** The C is past the end of the word here, and starts to turn round. */
const RUN_END = 0.68;
/** The turn is done — mouth pointing at the back — from here it only travels. */
const TURN_DONE = 0.84;

/** How long the water is given to live, once it has covered the page, before
 *  the cursor may start pushing it away. The hero stays asleep behind it: it
 *  is only a glimpse of the photograph, no headline, no glass. */
const WIPE_DELAY = 2200;

/* ── Dial geometry, in dial-local units ─────────────────────────────────── */

const RING_R = 146;
/** The letter sits inside the engraved scale with room to breathe. */
const DIAL_LETTER = 0.85;
const BEZEL_OUT = 140;
const BEZEL_IN = 124;
const KNURL_IN = 126;
const FACE_R = 122;
const SCALE_SHORT = 115;
const SCALE_LONG = 108;
const NUM_R = 100;
const SCREW_R = 146;
const INDEX_OUT = 152;
const PROGRESS_R = 150;
const SWEEP_R = 118;
const PITCH = 318;
/** How far the bowl of the P stands off its stem while the vault is locked. */
const BOLT = 20;
/** The C at logo scale — the size it eats at, turns at, and spins at. It
 *  never grows; the water is what gets big. */
const logoScaleOf = (W: number, H: number) =>
  Math.min((Math.min(W * 0.86, 940)) / 718, (H * 0.5) / 235);
/** The C's disc — the radius the flood opens from. */
const blobR = (W: number, H: number) => 101 * logoScaleOf(W, H);

/** Open the site on the hero — exactly, whatever the page was doing. */
const landOnHero = () => {
  try { getSmoothScroller()?.reset(); } catch { /* nothing was gliding */ }
  const root = document.documentElement;
  const prev = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, 0);
  root.style.scrollBehavior = prev;
};

/* The water itself: high-speed photographs on black, loaded the moment the
 * vault mounts — four seconds of vault before they are needed. */
const WATER_SRC = {
  blob: '/images/water/blob.jpg',
  blob2: '/images/water/blob2.jpg',
  splash: '/images/water/splash.jpg',
  flood: '/images/water/flood.jpg',
} as const;
type Water = Record<keyof typeof WATER_SRC, HTMLImageElement>;
const loadWater = (): Water => {
  const one = (src: string) => { const img = new Image(); img.src = src; return img; };
  return {
    blob: one(WATER_SRC.blob),
    blob2: one(WATER_SRC.blob2),
    splash: one(WATER_SRC.splash),
    flood: one(WATER_SRC.flood),
  };
};
/** A photograph that has actually arrived. */
const arrived = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;

/** How long the finish may wait for the hero's photographs. */
const MAX_WAIT_MS = 2500;
const FADE_MS = 260;

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const span = (t: number, [a, b]: readonly [number, number]) => Math.min(1, Math.max(0, (t - a) / (b - a)));
/** The same, but over a 0-1 range rather than milliseconds. */
const band = (u: number, a: number, b: number) => Math.min(1, Math.max(0, (u - a) / (b - a)));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const out = (k: number) => 1 - (1 - k) ** 4;
const css = (c: readonly number[]) => `rgb(${c.map(Math.round).join(',')})`;
const rgb = (a: readonly number[], b: readonly number[], k: number) =>
  [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

type Dial = {
  angle: number;
  target: number;
  velocity: number;
  /** When it came to rest upright; 0 until then. */
  landedAt: number;
  /** How brightly the letter is lit, 0 to 1. Eased, never switched. */
  lit: number;
};

/** Signed degrees from the nearest upright position. */
const offUpright = (i: number, angle: number) => angle - Math.round(angle / PERIOD[i]) * PERIOD[i];

type Vault = {
  started: boolean;
  /** The letter being turned; 4 once the combination is complete. */
  step: number;
  dials: Dial[];
  dragging: boolean;
  nudgedAt: number;
  /** The last time the visitor turned anything. */
  touchedAt: number;
  /** Scroll degrees owed to the wheel but not yet turned into a notch. */
  wheelAcc: number;
};

type Layout = {
  cx: number; cy: number; dial: number; logo: number;
  spots: Array<[number, number]>; top: number; readout: number;
};

/** Four in a row, or two by two where a row would make the dials too small. */
const layoutOf = (W: number, H: number): Layout => {
  const grid = W < 700 && H > W;
  const spots: Array<[number, number]> = LETTERS.map((_, i) =>
    grid ? [((i % 2) - 0.5) * PITCH, (Math.floor(i / 2) - 0.5) * PITCH] : [(i - 1.5) * PITCH, 0]);
  const dial = grid
    ? Math.min((W * 0.9) / (PITCH * 2), (H * 0.56) / (PITCH * 2))
    : Math.min((W * 0.88) / (PITCH * 4), (H * 0.6) / (RING_R * 2), 1.1);
  const cy = H * (grid ? 0.5 : 0.52);
  return {
    cx: W / 2, cy, dial, spots,
    // Where the dials begin: the instruction sits just above.
    top: cy - (RING_R + (grid ? PITCH / 2 : 0)) * dial,
    // Under the whole assembly: on a phone the dials are two deep, so "under"
    // has to clear both rows rather than just one ring.
    readout: cy + (grid ? PITCH / 2 + RING_R + 50 : RING_R + 46) * dial,
    logo: Math.min((Math.min(W * 0.86, 940)) / 718, (H * 0.5) / 235),
  };
};

type Shapes = { parts: Path2D[][]; tagline: Path2D };
const buildShapes = (): Shapes => ({
  parts: CHOP.map((l) => l.parts.map((d) => new Path2D(d))),
  tagline: new Path2D(CHOP_TAGLINE),
});

/* ── The dial ───────────────────────────────────────────────────────────── */

/**
 * One dial, drawn in dial-local space: a fixed bezel with a slotted screw at
 * each corner and an index pointing in from the rim, and inside it a face
 * that turns with the letter — brushed plate, seventy-two engraved marks,
 * numerals whose value under the index is exactly the number the readout
 * below is showing.
 */
const drawDialFace = (
  c: CanvasRenderingContext2D, d: Dial, alpha: number, active: boolean, locked: boolean, now: number,
) => {
  if (alpha <= 0.01) return;
  const lime = css(CHOP_LIME);
  const bone = 'rgba(245,243,238,';

  /* The face: a brushed plate that turns with the letter. */
  c.save();
  c.globalAlpha = alpha;
  c.rotate(d.angle * RAD);
  const brush = c.createRadialGradient(0, -46, 8, 0, 0, FACE_R);
  brush.addColorStop(0, '#171715');
  brush.addColorStop(0.55, '#0c0c0b');
  brush.addColorStop(1, '#050505');
  c.fillStyle = brush;
  c.beginPath();
  c.arc(0, 0, FACE_R, 0, TAU);
  c.fill();
  if (locked) {
    c.globalAlpha = alpha * 0.16;
    c.fillStyle = lime;
    c.beginPath();
    c.arc(0, 0, FACE_R, 0, TAU);
    c.fill();
    c.globalAlpha = alpha;
  }

  // Engraved scale: a mark every five, a longer one every fifteen.
  c.lineCap = 'butt';
  for (let k = 0; k < 72; k += 1) {
    const long = k % 3 === 0;
    c.globalAlpha = alpha * (long ? 0.5 : 0.26);
    c.strokeStyle = bone + (locked ? '0.55)' : '0.9)');
    c.lineWidth = long ? 1.4 : 1;
    const a = (k / 72) * TAU;
    const s = Math.sin(a), co = Math.cos(a);
    c.beginPath();
    c.moveTo(s * FACE_R, -co * FACE_R);
    c.lineTo(s * (long ? SCALE_LONG : SCALE_SHORT), -co * (long ? SCALE_LONG : SCALE_SHORT));
    c.stroke();
  }

  // Numerals every forty-five, so the one under the index reads the dial.
  c.globalAlpha = alpha;
  c.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  let best = -1;
  let bestD = 1e9;
  for (let k = 0; k < 8; k += 1) {
    // How far this numeral's world angle sits from the index at the top,
    // folded into 0-180 whichever way the dial has been wound.
    const a = (((((-90 + k * 45) + d.angle) + 90) % 360) + 360) % 360;
    const dist = Math.min(a, 360 - a);
    if (dist < bestD) { bestD = dist; best = k; }
  }
  for (let k = 0; k < 8; k += 1) {
    const face = -90 + k * 45;
    const reading = ((-90 - face) % 360 + 360) % 360;
    const a = face * RAD;
    const sx = Math.sin(a) * NUM_R;
    const sy = -Math.cos(a) * NUM_R;
    c.fillStyle = k === best && active
      ? lime
      : bone + (locked ? '0.6)' : '0.38)');
    c.fillText(String(reading), sx, sy);
  }

  // The knurl: seventy-two teeth round the bezel, every sixth deeper.
  for (let k = 0; k < 72; k += 1) {
    const deep = k % 6 === 0;
    c.globalAlpha = alpha * (deep ? 0.62 : 0.3);
    c.strokeStyle = bone + '0.95)';
    c.lineWidth = deep ? 1.6 : 1;
    const a = (k / 72) * TAU;
    const s = Math.sin(a), co = Math.cos(a);
    c.beginPath();
    c.moveTo(s * (deep ? KNURL_IN - 2 : KNURL_IN), -co * (deep ? KNURL_IN - 2 : KNURL_IN));
    c.lineTo(s * (deep ? BEZEL_OUT - 1 : BEZEL_OUT - 4), -co * (deep ? BEZEL_OUT - 1 : BEZEL_OUT - 4));
    c.stroke();
  }
  c.restore();

  /* The bezel: fixed, with a light raking across it. */
  c.save();
  c.globalAlpha = alpha;
  const rake = c.createLinearGradient(-BEZEL_OUT, -BEZEL_OUT, BEZEL_OUT, BEZEL_OUT);
  rake.addColorStop(0, bone + '0.55)');
  rake.addColorStop(0.45, bone + '0.16)');
  rake.addColorStop(1, bone + '0.06)');
  c.strokeStyle = rake;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, BEZEL_OUT, 0, TAU);
  c.stroke();
  c.globalAlpha = alpha * 0.5;
  c.strokeStyle = bone + '0.9)';
  c.lineWidth = 1;
  c.beginPath();
  c.arc(0, 0, BEZEL_IN, 0, TAU);
  c.stroke();

  // Four slotted screws, holding the plate down.
  for (let k = 0; k < 4; k += 1) {
    const a = (45 + k * 90) * RAD;
    const sx = Math.cos(a) * SCREW_R;
    const sy = Math.sin(a) * SCREW_R;
    c.globalAlpha = alpha;
    c.fillStyle = '#111110';
    c.beginPath();
    c.arc(sx, sy, 4.6, 0, TAU);
    c.fill();
    c.globalAlpha = alpha * 0.75;
    c.strokeStyle = bone + '0.9)';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(sx, sy, 4.6, 0, TAU);
    c.stroke();
    c.globalAlpha = alpha * 0.55;
    c.beginPath();
    c.moveTo(sx - 3.1, sy - 1.6);
    c.lineTo(sx + 3.1, sy + 1.6);
    c.stroke();
  }

  // The index: a machined pointer sitting over the scale.
  c.globalAlpha = alpha;
  c.fillStyle = locked ? lime : active ? bone + '0.95)' : bone + '0.45)';
  c.beginPath();
  c.moveTo(-7, -INDEX_OUT);
  c.lineTo(7, -INDEX_OUT);
  c.lineTo(0, -BEZEL_OUT + 3);
  c.closePath();
  c.fill();
  c.globalAlpha = alpha * (locked ? 0.9 : active ? 0.7 : 0.3);
  c.strokeStyle = locked ? lime : bone + '0.9)';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(0, -BEZEL_OUT + 3);
  c.lineTo(0, -BEZEL_IN + 2);
  c.stroke();

  // The due dial breathes lime round its rim; a locked one holds it steady.
  if (active) {
    const pulse = mix(0.35, 1, Math.sin(now / 430) * 0.5 + 0.5);
    c.globalAlpha = alpha * (locked ? 0.5 : 0.24 * pulse);
    c.strokeStyle = lime;
    c.lineWidth = 6;
    c.beginPath();
    c.arc(0, 0, KNURL_IN - 5, 0, TAU);
    c.stroke();
    c.globalAlpha = alpha * (locked ? 0.85 : 0.6 * pulse);
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(0, 0, KNURL_IN - 5, 0, TAU);
    c.stroke();
  }
  c.restore();
};

/* ── The water ─────────────────────────────────────────────────────────── */

/**
 * Spray thrown out ahead of the burst, fixed for the life of the page so the
 * explosion is the same shape every time rather than a new random one each
 * frame — which is what makes it read as one event and not as static.
 */
type Drop = { a: number; sp: number; sz: number; lag: number; spin: number };
const DROPS: Drop[] = (() => {
  let s = 0x51ed270b;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 170 }, () => ({
    a: rnd() * TAU,
    sp: 0.34 + rnd() * 0.95,
    sz: 1.4 + Math.pow(rnd(), 2) * 11,
    lag: rnd() * 0.34,
    spin: rnd() * TAU,
  }));
})();

/** Air held in the water: it rises, it sways, it catches the light. */
const BUBBLES: Array<{ x: number; y: number; r: number; sp: number }> = (() => {
  let s = 0x3ade0917;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 9 }, () => ({
    x: (rnd() * 2 - 1) * 0.9,
    y: rnd(),
    r: 1.6 + Math.pow(rnd(), 1.6) * 6,
    sp: 0.55 + rnd() * 0.8,
  }));
})();

/** Long ligaments torn off the leading edge — water does not tear round. */
const FINGERS: Array<{ a: number; w: number; len: number }> = (() => {
  let s = 0x2545f491;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 15 }, (_, i) => ({
    a: (i / 15) * TAU + rnd() * 0.36,
    w: 0.2 + rnd() * 0.3,
    len: 0.1 + Math.pow(rnd(), 1.6) * 0.42,
  }));
})();

/** Perforations: a thin sheet does not stay in one piece. */
const HOLES: Array<{ a: number; d: number; s: number }> = (() => {
  let s = 0x1b873593;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 11 }, () => ({
    a: rnd() * TAU,
    d: 0.16 + rnd() * 0.6,
    s: 0.035 + rnd() * 0.1,
  }));
})();

/**
 * The rim's radius at an angle: a slow tear, plus the ligaments that a real
 * sheet throws off as it comes apart.
 */
const rim = (a: number, r: number, amp: number, phase: number, fingerScale: number) => {
  let k = 1 + amp * (0.5 * Math.sin(a * 3 + phase)
    + 0.32 * Math.sin(a * 5 - phase * 1.4)
    + 0.2 * Math.sin(a * 8 + phase * 0.6)
    + 0.13 * Math.sin(a * 13 + phase * 0.3));
  for (const f of FINGERS) {
    let d = Math.atan2(Math.sin(a - f.a), Math.cos(a - f.a));
    const q = Math.abs(d) / f.w;
    if (q < 1) k += f.len * fingerScale * Math.pow(Math.cos((q * Math.PI) / 2), 2);
  }
  return r * k;
};

/** Anything an outline can be drawn into: a context, or a Path2D. */
type PathSink = Pick<Path2D, 'moveTo' | 'lineTo' | 'closePath'>;

/** A torn circle — water has no perfect edge. */
const wavy = (
  c: PathSink, x: number, y: number, r: number,
  phase: number, amp: number, fingerScale = 1,
) => {
  const N = 176;
  c.moveTo(x + rim(0, r, amp, phase, fingerScale), y);
  for (let i = 1; i <= N; i += 1) {
    const a = (i / N) * TAU;
    const rr = rim(a, r, amp, phase, fingerScale);
    c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
};

/* The sheet itself: deep, near-opaque water — the page lives under it, and
 * the photographs of real water are screened on top for the light. */
const WATER_TOP = '#12324a';
const WATER_SURFACE = '#0b1f32';
const WATER_MID = '#081724';
const WATER_DEEP = '#050f1a';
const WATER_FLOOR = '#030a11';

/** How opaque the sheet is ever allowed to get, top to bottom. The page behind
 *  it — the hero, its headline rising — keeps breathing through the water
 *  instead of being switched off behind it. */
const THIN_TOP = 0.9;
const THIN_FLOOR = 0.96;
const thinDown = (ctx: CanvasRenderingContext2D, W: number, H: number) => {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `rgba(0,0,0,${THIN_TOP})`);
  g.addColorStop(1, `rgba(0,0,0,${THIN_FLOOR})`);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
};

/** One offscreen sheet, so the thinning film can be perforated and composited. */
type Sheet = { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
let sheet: Sheet | null = null;
const sheetFor = (W: number, H: number, dpr: number): Sheet | null => {
  const w = Math.round(W * dpr);
  const h = Math.round(H * dpr);
  if (sheet && sheet.cv.width === w && sheet.cv.height === h) return sheet;
  try {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    sheet = { cv, ctx };
    return sheet;
  } catch {
    return null;
  }
};

/** The plate under the water, on its own surface: it dissolves into the page
 *  as the water covers it, which is how the hero arrives behind the water. */
type Plate = { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
let plateSrf: Plate | null = null;
const plateFor = (W: number, H: number, dpr: number): Plate | null => {
  const w = Math.round(W * dpr);
  const h = Math.round(H * dpr);
  if (plateSrf && plateSrf.cv.width === w && plateSrf.cv.height === h) return plateSrf;
  try {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    plateSrf = { cv, ctx };
    return plateSrf;
  } catch {
    return null;
  }
};

/**
 * The flood: the sheet of photographed water opening from the blob's size
 * and running past every corner. The film is drawn onto its own surface so
 * it can tear and perforate the way a real sheet does — with the photograph
 * of water screened into it — then composited over the plate, the plate
 * refracted back through, smeared, which is what sells the depth. Once it
 * has covered the screen the component takes over: the water goes on living
 * while the hero rises behind it, and the cursor pushes the sheet away.
 */
const drawWater = (
  c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number,
  w: number, under: ((ctx: CanvasRenderingContext2D) => void) | null,
  refract: ((c2: CanvasRenderingContext2D) => void) | null,
  water: Water,
) => {
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;

  const x = W / 2;
  const y = H / 2;
  // Well past the corners: the torn rim never leaves a sliver of plate showing
  // on the way out, and the film is still clearing the corners when the
  // homepage is let go.
  const reach = Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) * 1.3 + 10;
  const phase = now / 340;
  const film = sheetFor(W, H, dpr);
  const sctx = film ? film.ctx : null;

  const grad = (ctx: CanvasRenderingContext2D) => {
    const gr = ctx.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, WATER_TOP);
    gr.addColorStop(0.3, WATER_SURFACE);
    gr.addColorStop(0.62, WATER_MID);
    gr.addColorStop(0.86, WATER_DEEP);
    gr.addColorStop(1, WATER_FLOOR);
    return gr;
  };

  {
    // The plate under the water: black, the C it used to be, and the light of
    // the surface writhing across it. It dissolves into the page as the water
    // spreads, so the hero comes up through the water rather than behind it.
    const plate = under ? plateFor(W, H, dpr) : null;
    if (under && plate) {
      const p = plate.ctx;
      p.setTransform(dpr, 0, 0, dpr, 0, 0);
      p.globalCompositeOperation = 'source-over';
      p.globalAlpha = 1;
      p.clearRect(0, 0, W, H);
      under(p);
      const keep = 1 - band(w, 0.42, 0.92);
      if (keep > 0.01) {
        c.globalAlpha = keep;
        c.drawImage(plate.cv, 0, 0, W, H);
        c.globalAlpha = 1;
      }
    } else if (under) under(c);
    else { c.fillStyle = '#000000'; c.fillRect(0, 0, W, H); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;

    // The flood opens at the size of the blob and runs past every corner.
    const r = mix(blobR(W, H) * 1.06, reach, Math.pow(band(w, 0, 0.58), 0.75));
    const fade = 1 - band(w, 0.74, 1);
    const thin = mix(0.5, 1, band(w, 0, 0.4));

    if (film && sctx && r > 2) {
      /* --- the film, on its own surface --- */
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.globalCompositeOperation = 'source-over';
      sctx.clearRect(0, 0, W, H);
      sctx.globalAlpha = thin;
      sctx.fillStyle = grad(sctx);
      const filmPath = new Path2D();
      wavy(filmPath, x, y, r, phase, 0.11, mix(0.2, 1, band(w, 0, 0.5)));
      sctx.fill(filmPath);

      // The photograph of real water, screened into the sheet: this is what
      // makes it water rather than a blue shape.
      if (arrived(water.flood)) {
        sctx.save();
        sctx.clip(filmPath);
        sctx.globalCompositeOperation = 'screen';
        sctx.globalAlpha = 0.55;
        // Never a still: the water in the sheet is already moving as it grows.
        sctx.drawImage(water.flood,
          Math.sin(now / 2600) * W * 0.03, Math.cos(now / 3100) * H * 0.03,
          W * 1.06, H * 1.06);
        sctx.restore();
        // Deep, not milky: the sheet has a floor.
        sctx.save();
        sctx.globalCompositeOperation = 'source-over';
        const deep = sctx.createLinearGradient(0, 0, 0, H);
        deep.addColorStop(0, 'rgba(3,10,17,0.12)');
        deep.addColorStop(0.6, 'rgba(4,13,21,0.2)');
        deep.addColorStop(1, 'rgba(2,7,12,0.28)');
        sctx.fillStyle = deep;
        sctx.clip(filmPath);
        sctx.fillRect(0, 0, W, H);
        sctx.restore();
      }

      // Perforations open as the film thins — you can see the plate through.
      // Then they heal again: a sheet at rest does not stay torn.
      const ph = band(w, 0.4, 0.86) * (1 - band(w, 0.9, 1));
      if (ph > 0) {
        sctx.globalCompositeOperation = 'destination-out';
        sctx.globalAlpha = 1;
        sctx.fillStyle = '#000000';
        for (const h of HOLES) {
          const hr = r * h.s * ph;
          if (hr < 1.5) continue;
          sctx.beginPath();
          sctx.arc(x + Math.cos(h.a) * r * h.d, y + Math.sin(h.a) * r * h.d, hr, 0, TAU);
          sctx.fill();
        }
        sctx.globalCompositeOperation = 'source-over';
      }

      // Deep water, not paint: cap what the sheet can hide, so the hero shows
      // through it — most at the surface, least at the floor.
      thinDown(sctx, W, H);

      // Foam collects on the tear, broken up rather than ruled round.
      sctx.globalAlpha = 0.6 * fade * thin;
      sctx.strokeStyle = '#ffffff';
      sctx.lineCap = 'round';
      sctx.lineWidth = Math.max(2, r * 0.03);
      sctx.setLineDash([r * 0.075, r * 0.05]);
      sctx.beginPath();
      wavy(sctx, x, y, r * 0.985, phase, 0.11, mix(0.2, 1, band(w, 0, 0.5)));
      sctx.stroke();
      sctx.setLineDash([]);
      // A paler crown riding just inside the tear.
      sctx.globalAlpha = 0.24 * fade * thin;
      sctx.fillStyle = 'rgba(226,243,253,0.55)';
      sctx.beginPath();
      wavy(sctx, x, y, r * 0.84, phase * 1.3 + 1.1, 0.16, mix(0, 0.7, band(w, 0.1, 0.6)));
      sctx.fill();

      // Air the water carried in with it, rising through the body — clipped
      // to the film, so a bubble is only ever inside the water.
      sctx.save();
      sctx.clip(filmPath);
      sctx.strokeStyle = 'rgba(255,255,255,0.62)';
      sctx.lineWidth = 1.3;
      for (const b of BUBBLES) {
        const t = (now * 0.00013 * b.sp + b.y) % 1;
        const by = H * (1 - t);
        const bx = x + b.x * reach * 0.55 + Math.sin(now / 640 + b.y * 17) * 9;
        const rr = b.r * (0.7 + 0.3 * Math.sin(t * Math.PI));
        sctx.globalAlpha = 0.5 * Math.sin(t * Math.PI) * fade;
        sctx.fillStyle = 'rgba(234,247,255,0.12)';
        sctx.beginPath();
        sctx.arc(bx, by, rr, 0, TAU);
        sctx.fill();
        sctx.stroke();
        sctx.globalAlpha = 0.8 * Math.sin(t * Math.PI) * fade;
        sctx.fillStyle = '#ffffff';
        sctx.beginPath();
        sctx.arc(bx - rr * 0.34, by - rr * 0.38, Math.max(0.8, rr * 0.24), 0, TAU);
        sctx.fill();
      }
      sctx.globalAlpha = 1;
      sctx.restore();

      c.drawImage(film.cv, 0, 0, W, H);

      // The plate bent through the film: a smeared, magnified copy of what is
      // behind it, which is what gives the sheet its depth. It calms down as
      // the water settles over the page, and is gone by the time it holds.
      if (refract) {
        const k = 1 - band(w, 0.4, 0.95);
        if (k > 0.02) {
          c.save();
          c.beginPath();
          wavy(c, x, y, r, phase, 0.11, mix(0.2, 1, band(w, 0, 0.5)));
          c.clip();
          for (const m of [1.03, 1.07, 1.12]) {
            c.globalAlpha = 0.16 * k;
            c.save();
            c.translate(x, y);
            c.scale(m, m);
            c.translate(-x, -y);
            refract(c);
            c.restore();
          }
          c.restore();
          c.globalAlpha = 1;
        }
      }
    } else if (r > 2) {
      // No offscreen surface available: draw the film straight onto the plate.
      c.globalAlpha = thin;
      c.fillStyle = grad(c);
      c.beginPath();
      wavy(c, x, y, r, phase, 0.11, 1);
      c.fill();
      c.globalAlpha = 1;
    }

    // Specular: the light raking across the face of the moving sheet.
    if (r > 40) {
      c.globalAlpha = 0.3 * fade * thin;
      c.fillStyle = '#ffffff';
      for (let i = 0; i < 4; i += 1) {
        const a = -2.2 + i * 1.5 + Math.sin(now / 1500 + i) * 0.2;
        const rr = r * (0.3 + i * 0.14);
        c.save();
        c.translate(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        c.rotate(a + Math.PI / 2);
        c.beginPath();
        c.ellipse(0, 0, r * 0.16, Math.max(2, r * 0.02), 0, 0, TAU);
        c.fill();
        c.restore();
      }
      c.globalAlpha = 1;
    }

    // Mist and spray: ahead of the tear where it reads against the plate.
    c.fillStyle = '#ffffff';
    for (const d of DROPS) {
      const k = Math.max(0, band(w, d.lag * 0.3, 0.66));
      if (k <= 0) continue;
      const rr = r * d.sp * out(k);
      c.globalAlpha = 0.75 * (1 - k * k) * fade;
      c.beginPath();
      c.ellipse(x + Math.cos(d.a) * rr, y + Math.sin(d.a) * rr,
        d.sz * (1 + k * 1.7), d.sz * 0.6, d.a + d.spin, 0, TAU);
      c.fill();
    }
    // The crown of the burst, still in the air over the rising water.
    drawSplash(c, W, H, now, 0.3 + 0.7 * band(w, 0, 0.45), water.splash);
    c.globalAlpha = 1;
  }
};

/* ── The devour ────────────────────────────────────────────────────────── */

/**
 * The C, drawn from its own parts with the mouth hinged open by a wedge cut
 * out of it. `mouth` is the half-angle of what is missing: 45 is the logo's
 * own cut, and anything above that is the jaw working.
 */
const drawC = (
  c: CanvasRenderingContext2D, shapes: Shapes,
  x: number, y: number, scale: number, rot: number,
  fill: string, mouth: number, squash: number, alpha: number, mirror = 1,
) => {
  if (alpha <= 0.004) return;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(scale * mirror, scale * squash);
  c.globalAlpha = alpha;
  c.fillStyle = fill;
  shapes.parts[0].forEach((p) => c.fill(p));
  c.fillStyle = '#000000';
  c.beginPath();
  c.moveTo(0, 0);
  c.arc(0, 0, 134, -mouth * RAD, mouth * RAD);
  c.closePath();
  c.fill();
  c.restore();
};

/** The C as it stands at the end of the devour — turned right round to
 *  face the back, what the water refracts on its way across the plate. */
const drawFinalC = (c: CanvasRenderingContext2D, shapes: Shapes, W: number, H: number) => {
  drawC(c, shapes, W / 2, H / 2, logoScaleOf(W, H), Math.PI, css(CHOP_LIME), 45, 1, 1);
};

/** Ease along a piecewise path, holding at each anchor to chew. */
const along = (u: number, path: ReadonlyArray<readonly [number, number]>) => {
  if (u <= path[0][0]) return path[0][1];
  for (let i = 1; i < path.length; i += 1) {
    if (u <= path[i][0]) {
      const [a, xa] = path[i - 1];
      const [b, xb] = path[i];
      return mix(xa, xb, inOut((u - a) / (b - a)));
    }
  }
  return path[path.length - 1][1];
};

/**
 * One frame of the C eating the word.
 *
 * `u` runs 0 → 1 across `T.devour`. The other three letters shrink back the
 * moment it opens its mouth; it runs the length of the word taking them one
 * at a time — mouth hinging open on the approach, snapping shut on the bite —
 * carries on past the end, turns right round to face the way it came, and
 * glides into the dead centre — at the size it has always been, charging
 * from bone to lime with every letter it has had.
 */
const drawDevour = (
  c: CanvasRenderingContext2D, shapes: Shapes, L: Layout,
  W: number, H: number, dpr: number, now: number, u: number,
) => {
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.fillStyle = '#000000';
  c.fillRect(0, 0, W, H);

  const base = L.logo;
  const homeX = W / 2;
  const homeY = H / 2;
  const C_R = 101 * base;
  const at = (i: number) => L.cx + CHOP[i].x * base;

  // Left, then along the word, then past the end, then back to the centre.
  const path: Array<readonly [number, number]> = [
    [0, at(0)],
    [EAT[0], at(1)],
    [EAT[1], at(2)],
    [EAT[2], at(3)],
    [RUN_END, at(3) + C_R * 1.25],
    [1, homeX],
  ];
  const x = along(u, path);
  const arc = Math.sin(Math.PI * band(u, RUN_END, 1));
  const y = homeY - arc * Math.min(H * 0.15, 130);

  const grow = inOut(band(u, RUN_END, 1));
  // It does not grow on the way home — same size, all the way to the centre.
  const scale = base;

  // Bank into the carry, then turn right round — mouth now pointing at the
  // back, the way it came — and hold that way up for the centre.
  const flip = inOut(band(u, RUN_END, TURN_DONE));
  const rot = -0.17 * arc + Math.PI * flip + 0.014 * Math.sin(now / 165) * band(u, 0.02, 0.16);

  // The jaw: open on the approach, shut on the bite.
  let jaw = 0;
  for (const e of EAT) {
    const open = inOut(band(u, e - 0.17, e - 0.03));
    const shut = inOut(band(u, e - 0.03, e + 0.05));
    jaw = Math.max(jaw, 36 * open * (1 - 0.8 * shut));
  }
  // One slow gulp through the turn: open as it comes round, shut by the
  // time it is home — the cut back to the logo's own forty-five.
  jaw = Math.max(jaw, 32 * inOut(band(u, RUN_END, 0.88)) * (1 - inOut(band(u, 0.94, 1))));
  const mouth = 45 + jaw;

  let bite = 0;
  for (const e of EAT) bite = Math.max(bite, Math.sin(Math.PI * band(u, e - 0.045, e + 0.045)));
  const squash = 1 - 0.14 * bite + 0.03 * Math.sin(now / 150) * band(u, 0.03, 0.14);

  // Charged by what it has swallowed, completed by the swell at the centre.
  const eaten = EAT.filter((e) => u >= e).length;
  const tint = Math.min(1, 0.18 * eaten + 0.46 * inOut(band(u, 0.66, 0.96)));
  const body = rgb(CHOP_BONE, CHOP_LIME, tint);

  const tag = 1 - band(u, 0, 0.1);
  if (tag > 0) {
    c.globalAlpha = tag;
    c.fillStyle = css(CHOP_BONE);
    c.save();
    c.translate(L.cx, homeY);
    c.scale(base, base);
    c.fill(shapes.tagline);
    c.restore();
  }

  // The three letters, shrinking back the moment the mouth opens, then gone
  // one by one as the C's own body passes over them.
  const shrink = mix(1, 0.64, inOut(band(u, 0.01, 0.11)));
  CHOP.forEach((_, i) => {
    if (i === 0) return;
    const e = i === 1 ? EAT[0] : i === 2 ? EAT[1] : EAT[2];
    const gone = inOut(band(u, e - 0.05, e));
    const s = shrink * (1 - gone);
    if (s <= 0.02) return;
    const brace = 1 + 0.05 * Math.sin(now / 90 + i * 2) * band(u, e - 0.3, e - 0.06);
    c.save();
    c.translate(L.cx + CHOP[i].x * base, homeY + CHOP[i].y * base);
    c.scale(s * brace, s * brace);
    // The O has already turned lime; the rest are still bone.
    c.fillStyle = css(i === O ? rgb(CHOP_BONE, CHOP_LIME, 1) : CHOP_BONE);
    shapes.parts[i].forEach((p) => c.fill(p));
    c.restore();
  });

  // Light spilling off it once it is at size — behind, not over, the mark.
  if (grow > 0.5) {
    const breath = ((grow - 0.5) / 0.5) * (1 - band(u, 0.95, 1));
    const gr = c.createRadialGradient(x, y, scale * 30, x, y, scale * 210);
    gr.addColorStop(0, `rgba(193,230,33,${0.28 * breath})`);
    gr.addColorStop(1, 'rgba(193,230,33,0)');
    c.globalAlpha = 1;
    c.fillStyle = gr;
    c.fillRect(0, 0, W, H);
  }

  const aura = 1 + 0.05 * (1 - grow * 0.45) + 0.012 * Math.sin(now / 140);
  drawC(c, shapes, x, y, scale * aura, rot, css(body), mouth + 5, squash, 0.16);
  drawC(c, shapes, x, y, scale, rot, css(body), mouth, squash, 1);
  c.globalAlpha = 1;
};

/* ── The light under the water ──────────────────────────────────────────── */

/**
 * Caustics: the light the surface bends, writhing on the plate below. Two
 * passes over one wobbling grid — a wide soft stroke and a thin bright one —
 * added in `lighter` so they only ever add light, strongest at the floor.
 */
const drawCaustics = (c: CanvasRenderingContext2D, W: number, H: number, now: number, alpha: number) => {
  if (alpha <= 0.01) return;
  const S = 132;
  const cols = Math.ceil(W / S) + 1;
  const rows = Math.ceil(H / S) + 1;
  const px = (i: number, j: number): [number, number] => [
    i * S + Math.sin(now / 900 + i * 0.9 + j * 0.4) * 22,
    j * S + Math.cos(now / 1150 + j * 0.8 + i * 0.5) * 20,
  ];
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.lineCap = 'round';
  const segment = (a: [number, number], b: [number, number]) => {
    const my = (a[1] + b[1]) / 2;
    // The floor gets the light; the ceiling barely does.
    const depth = 0.22 + 0.78 * Math.min(1, Math.max(0, my / H));
    const glow = 0.3 + 0.7 * Math.abs(Math.sin(now / 640 + a[0] * 0.013 + a[1] * 0.017));
    const k = alpha * depth * glow;
    if (k < 0.02) return;
    c.beginPath();
    c.moveTo(a[0], a[1]);
    c.quadraticCurveTo(
      (a[0] + b[0]) / 2 + Math.sin(now / 500 + my * 0.02) * 12,
      (a[1] + b[1]) / 2,
      b[0], b[1],
    );
    c.globalAlpha = 0.15 * k;
    c.strokeStyle = '#bfe6fb';
    c.lineWidth = 7;
    c.stroke();
    c.globalAlpha = 0.5 * k;
    c.strokeStyle = '#eefaff';
    c.lineWidth = 1.7;
    c.stroke();
  };
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const p = px(i, j);
      if (i < cols - 1) segment(p, px(i + 1, j));
      if (j < rows - 1) segment(p, px(i, j + 1));
    }
  }
  c.restore();
};

/* ── Real water ────────────────────────────────────────────────────────── */

/**
 * The splash crown: the burst caught in the photograph, blooming out of the
 * spin and dying as the flood takes the screen. `k` runs 0 → 1 across the
 * whole event; the picture is only in the air for the middle of it.
 */
const drawSplash = (
  c: CanvasRenderingContext2D, W: number, H: number, now: number,
  k: number, img: HTMLImageElement,
) => {
  if (k <= 0 || k >= 1 || !arrived(img)) return;
  const size = Math.hypot(W, H) * (0.42 + 1.35 * out(k));
  c.save();
  // Light, not paint: the photograph is sprayed onto whatever is under it.
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.06)) ** 0.7;
  c.translate(W / 2, H / 2);
  c.rotate(Math.sin(now / 900) * 0.05);
  c.drawImage(img, -size / 2, -size / 2, size, size);
  c.restore();
};

/**
 * The C at the centre, spinning up into water.
 *
 * `u` runs 0 → 1 across `T.spin`. It arrives facing the back at the size it
 * has always been, then turns — gradually, then fast — with a motion-blur
 * trail widening behind it. Under the same rotation the photograph of the
 * blob crossfades in, a second pose takes over, and by full speed the splash
 * is already blooming out of it.
 */
const drawSpin = (
  c: CanvasRenderingContext2D, shapes: Shapes, W: number, H: number,
  dpr: number, now: number, u: number, water: Water,
) => {
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.fillStyle = '#000000';
  c.fillRect(0, 0, W, H);

  const x = W / 2;
  const y = H / 2;
  const logo = logoScaleOf(W, H);
  const R = 101 * logo;

  // Gradual, then fast: the whole rotation eased in, so it never snaps.
  const rot = Math.PI + TAU * 5.4 * (u * u);
  const step = 0.1 + 1.5 * u * u; // radians between the blur ghosts
  const melt = arrived(water.blob) ? band(u, 0.3, 0.62) : 0;
  const pose2 = band(u, 0.5, 0.78);

  // The lime it swallowed, letting go of the light.
  const glow = band(u, 0, 0.14) * (1 - band(u, 0.3, 0.85));
  if (glow > 0.01) {
    const gr = c.createRadialGradient(x, y, R * 0.4, x, y, R * 3);
    gr.addColorStop(0, `rgba(193,230,33,${0.24 * glow})`);
    gr.addColorStop(1, 'rgba(193,230,33,0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, W, H);
  }

  // The letter, still turning: a trail of itself behind the leading edge.
  const letter = 1 - melt;
  if (letter > 0.01) {
    const ghosts = u > 0.12 ? 4 : 0;
    for (let i = ghosts; i >= 1; i -= 1) {
      drawC(c, shapes, x, y, logo, rot - step * i, css(CHOP_LIME), 45, 1,
        letter * (0.05 + 0.09 * (1 - i / (ghosts + 1))) * (0.4 + u));
    }
    drawC(c, shapes, x, y, logo, rot, css(CHOP_LIME), 45, 1, letter);
  }

  // The photograph of real water, under the same rotation: the crossfade
  // that turns the spin into liquid.
  if (melt > 0.01) {
    const size = R * 3;
    const pulse = 1 + 0.03 * Math.sin(now / 110);
    const pose = (img: HTMLImageElement, a: number) => {
      if (a <= 0.01 || !arrived(img)) return;
      c.save();
      c.globalAlpha = a;
      c.translate(x, y);
      c.rotate(rot);
      c.scale(pulse, 2 - pulse);
      c.drawImage(img, -size / 2, -size / 2, size, size);
      c.restore();
    };
    pose(water.blob, melt * (1 - pose2));
    pose(water.blob2, melt * pose2);
  }

  // The splash, blooming out of the spin — it carries into the flood.
  drawSplash(c, W, H, now, band(u, 0.72, 1) * 0.3, water.splash);
  c.globalAlpha = 1;
};

/* ── The sheet the cursor wipes ────────────────────────────────────────── */

/**
 * The water is never a picture, even at rest: two photographs of real water
 * drift over each other at different speeds and turns, the light of the
 * surface crawls across it, air keeps rising through it. What the sheet
 * remembers is only the *shape* the cursor has opened in it — a mask, kept
 * on its own surface — so the water stays alive wherever it has not been
 * pushed away.
 */
type WaterSheet = {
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

const buildSheet = (W: number, H: number, dpr: number): WaterSheet | null => {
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
const resetSheet = () => {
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
const eraseAt = (sh: WaterSheet, x: number, y: number, r: number, dpr: number) => {
  const s = sh.scale / dpr;
  const { mctx } = sh;
  mctx.setTransform(s, 0, 0, s, 0, 0);
  mctx.globalCompositeOperation = 'destination-out';
  const g = mctx.createRadialGradient(x, y, r * 0.3, x, y, r);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  mctx.fillStyle = g;
  mctx.beginPath();
  mctx.arc(x, y, r, 0, TAU);
  mctx.fill();
  mctx.globalCompositeOperation = 'source-over';
};

/** One moving photograph of water, composited into the sheet. */
const drift = (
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
const drawGlints = (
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
    g.addColorStop(0, `rgba(214,240,253,${alpha * 0.5})`);
    g.addColorStop(0.45, `rgba(160,214,240,${alpha * 0.22})`);
    g.addColorStop(1, 'rgba(120,180,215,0)');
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
type HeroPlate = { img: HTMLImageElement; dx: number; dy: number; dw: number; dh: number };
let heroCache: { at: number; W: number; H: number; val: HeroPlate | null } =
  { at: -1e9, W: 0, H: 0, val: null };
const heroPlate = (W: number, H: number, now: number): HeroPlate | null => {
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

/**
 * Paint the living water for this frame and mask it to what the cursor has
 * left, then hand it back for compositing. `since` is how long the sheet has
 * held (ms): the hero comes up through the water as it settles.
 *
 * The water is not a wash laid over a picture — it darkens and textures what
 * is under it (multiply), its ridges catch the light (screen), and the light
 * on its surface keeps moving. That is what makes it water and not a tint.
 */
const paintSheet = (
  c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number,
  sh: WaterSheet, water: Water, since: number,
  place?: { y?: number; alpha?: number; glimpse?: number },
) => {
  const { wctx: x, scale } = sh;
  x.setTransform(scale, 0, 0, scale, 0, 0);
  x.globalCompositeOperation = 'source-over';
  x.globalAlpha = 1;
  x.clearRect(0, 0, W, H);

  // The body of the water: deep, and never quite still — the whole sheet
  // breathes by a few pixels, so no edge of it ever reads as a still.
  const bob = Math.sin(now / 2200) * 3;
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
  const plate = heroPlate(W, H, now);
  const seeing = (0.12 + 0.56 * band(since, 0, 1000)) * (place?.glimpse ?? 1);
  if (plate && seeing > 0.01) {
    x.globalAlpha = seeing;
    x.drawImage(plate.img, plate.dx, plate.dy, plate.dw, plate.dh);
    x.globalAlpha = 1;
  }

  // Two currents of the same real water, sliding against each other: each
  // pass darkens the sheet into the shape of its own ripples...
  drift(x, water.flood, W, H, 'multiply',
    W / 2 + Math.sin(now / 2400) * W * 0.09, H / 2 + Math.cos(now / 2900) * H * 0.06,
    0.022 * Math.sin(now / 3800), 1.25, 0.7);
  drift(x, water.flood, W, H, 'multiply',
    W / 2 + Math.cos(now / 1900) * W * 0.1, H / 2 + Math.sin(now / 2300) * H * 0.07,
    -0.03 * Math.cos(now / 3100), 1.5, 0.3);
  // ...and the third catches the light on their ridges.
  drift(x, water.flood, W, H, 'screen',
    W / 2 + Math.cos(now / 2100) * W * 0.11, H / 2 + Math.sin(now / 2600) * H * 0.07,
    -0.02 * Math.cos(now / 2900), 1.3, 0.26);
  drift(x, water.blob2, W, H, 'screen',
    W / 2 + Math.sin(now / 3300) * W * 0.07, H / 2 + Math.cos(now / 2700) * H * 0.08,
    0.03 * Math.sin(now / 5200), 1.7, 0.16);
  const splashK = 1 - band(since, 0, 2400);
  drift(x, water.splash, W, H, 'screen', W / 2, H / 2,
    0.05 * Math.sin(now / 3600), 1.4, 0.1 * splashK);

  // The light of the surface, breaking and drifting.
  drawGlints(x, W, H, now, 0.55);

  // One long rake of light travelling across the face of the water, so the
  // sheet is never lit the same way twice.
  x.save();
  x.globalCompositeOperation = 'lighter';
  const bx = ((now / 16) % (W * 2.2)) - W * 0.6;
  const beam = x.createLinearGradient(bx - W * 0.22, 0, bx + W * 0.22, H * 0.5);
  beam.addColorStop(0, 'rgba(255,255,255,0)');
  beam.addColorStop(0.5, 'rgba(206,234,250,0.1)');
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
    const t = (now * 0.00024 * b.sp + b.y) % 1;
    const by = H * (1 - t);
    const bxp = W * (0.5 + b.x * 0.55) + Math.sin(now / 520 + b.y * 17) * 16;
    const rr = b.r * (0.7 + 0.3 * Math.sin(t * Math.PI));
    x.globalAlpha = 0.45 * Math.sin(t * Math.PI);
    x.beginPath();
    x.arc(bxp, by, rr, 0, TAU);
    x.fill();
    x.stroke();
  }
  x.restore();

  // Depth: the floor of the sheet is darker than its surface.
  const veil = x.createLinearGradient(0, 0, 0, H);
  veil.addColorStop(0, 'rgba(3,10,17,0.1)');
  veil.addColorStop(0.55, 'rgba(4,13,21,0.16)');
  veil.addColorStop(1, 'rgba(2,7,12,0.22)');
  x.fillStyle = veil;
  x.fillRect(0, 0, W, H);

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
  const bands = 30;
  const bh = H / bands;
  const amp = 12;
  const s = sh.scale;
  const shift = (y: number) =>
    Math.sin(now / 640 + y * 0.013) * 7 + Math.sin(now / 430 + y * 0.029) * 3.5;
  for (let i = 0; i < bands; i += 1) {
    const y = i * bh;
    const sy = Math.max(0, (y - 1.5) * s);
    const sh2 = Math.min(sh.wet.height - sy, (bh + 3) * s);
    if (sh2 <= 0) continue;
    c.drawImage(sh.wet,
      0, sy, sh.wet.width, sh2,
      shift(y) - amp, y - 1.5, W + amp * 2, bh + 3);
  }
  c.restore();
};
/**
 * The sheet covering the page: the water, alive, with the hero breathing
 * faintly underneath it. The plate is already gone by the time this takes
 * over, so the handover is water into water — no cut, no flash.
 */
const drawSheet = (
  c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number,
  sh: WaterSheet, water: Water, since: number,
  strokes: Array<{ x: number; y: number; at: number; r: number }>,
) => {
  paintSheet(c, W, H, dpr, now, sh, water, since);

  // The rim a stroke pushes up: bright, swelling, gone in under a second.
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    const s = strokes[i];
    const age = now - s.at;
    if (age > 700) { strokes.splice(i, 1); continue; }
    const k = 1 - age / 700;
    c.globalAlpha = 0.5 * k;
    c.strokeStyle = '#eaf7ff';
    c.lineWidth = 1 + 2.5 * k;
    c.beginPath();
    c.arc(s.x, s.y, s.r * (0.72 + 0.3 * (1 - k)), 0, TAU);
    c.stroke();
  }
  c.globalAlpha = 1;
};

/**
 * The sheet leaves: whatever the cursor did not move sheets off the bottom
 * of the screen under its own weight, with a bright lip at the edge where
 * the water is letting go of the glass.
 */
const drawDrain = (
  c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number,
  d: number, sh: WaterSheet | null, water: Water, since: number,
) => {
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.clearRect(0, 0, W, H);
  if (!sh) return;

  // It is still water on the way down, not a picture of water.
  const drop = inOut(d) * H * 1.2;
  paintSheet(c, W, H, dpr, now, sh, water, since,
    // The glimpse goes as the water does: what is left above it is the page
    // itself, at full strength.
    { y: drop, alpha: 1 - band(d, 0.72, 1), glimpse: 1 - inOut(d) * 0.9 });
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;

  // The lip: water letting go of the top of the pane.
  if (d < 0.92 && drop < H + 60) {
    const lip = c.createLinearGradient(0, drop - 26, 0, drop + 34);
    lip.addColorStop(0, 'rgba(234,247,253,0)');
    lip.addColorStop(0.55, `rgba(234,247,253,${0.5 * (1 - d)})`);
    lip.addColorStop(1, 'rgba(160,210,235,0)');
    c.fillStyle = lip;
    c.fillRect(0, drop - 26, W, 60);
    // Drops still hanging off the leaving edge.
    c.fillStyle = '#ffffff';
    for (const dr of DROPS) {
      const fy = drop + ((now * 0.0006 * dr.sp + dr.lag) % 1) * 90;
      c.globalAlpha = 0.5 * (1 - d) * (1 - dr.lag);
      c.beginPath();
      c.ellipse((dr.a / TAU) * W, fy, dr.sz * 0.5, dr.sz * 0.9, 0, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
  }
};

/* ── The vault ─────────────────────────────────────────────────────────── */

/** One vault frame. `t` is the time since the last letter landed (0 until then). */
const drawVault = (
  c: CanvasRenderingContext2D, shapes: Shapes, v: Vault, L: Layout,
  W: number, H: number, dpr: number, now: number, t: number, enter: number, guide: number,
) => {
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.fillStyle = '#000000';
  c.fillRect(0, 0, W, H);

  const join = inOut(span(t, T.join));
  // Across first, then down: from the phone's two rows, no letter ever has to
  // pass through another on its way into the word.
  const joinX = inOut(span(t, [T.join[0], mix(T.join[0], T.join[1], 0.7)]));
  const joinY = inOut(span(t, [mix(T.join[0], T.join[1], 0.4), T.join[1]]));
  const lime = inOut(span(t, T.lime));

  const base = mix(L.dial, L.logo, join);
  const at = (i: number): [number, number] => [
    mix(L.spots[i][0], CHOP[i].x, joinX),
    mix(L.spots[i][1], CHOP[i].y, joinY),
  ];

  const cy = mix(L.cy, H / 2, join);
  c.translate(L.cx, cy);
  c.scale(base, base);

  // The mechanism wakes as the visitor engages with it.
  const chrome = enter * (v.started ? 1 : 0.78);
  const letter = mix(DIAL_LETTER, 1, join);

  CHOP.forEach((_, i) => {
    const d = v.dials[i];
    const locked = i < v.step;
    const active = i === v.step;
    const [x, y] = at(i);
    c.save();
    c.translate(x, y);

    // The dials recede into the word as it assembles.
    const face = chrome * (1 - Math.min(1, span(t, T.join) * 2.5));
    if (face > 0.01) drawDialFace(c, d, face, active, locked, now);

    // How far the due dial still has to go, read round the plate.
    if (active && !locked && face > 0.01) {
      const left = -offUpright(i, d.angle);
      if (Math.abs(left) > 1) {
        c.globalAlpha = face * 0.95;
        c.strokeStyle = css(CHOP_LIME);
        c.lineWidth = 3;
        c.lineCap = 'round';
        c.beginPath();
        c.arc(0, 0, PROGRESS_R, -Math.PI / 2, -Math.PI / 2 + left * RAD, left < 0);
        c.stroke();
        c.lineCap = 'butt';
      }
    }

    // The guide: the outline the letter has to fill, and a fingertip showing
    // which way to take it round, and exactly how far.
    if (active && guide > 0.01) {
      c.save();
      c.scale(letter, letter);
      c.globalAlpha = guide * 0.55;
      c.strokeStyle = css(CHOP_LIME);
      c.lineWidth = 1.5 / letter;
      c.setLineDash([5 / letter, 6 / letter]);
      shapes.parts[i].forEach((path) => c.stroke(path));
      if (i === O) { c.beginPath(); c.moveTo(-CHOP_O_RADIUS, 0); c.lineTo(CHOP_O_RADIUS, 0); c.stroke(); }
      c.setLineDash([]);
      c.restore();

      const loop = (now % GUIDE_LOOP_MS) / GUIDE_LOOP_MS;
      const sweep = inOut(Math.min(1, loop / 0.7));
      const fade = guide * Math.min(1, loop / 0.08) * Math.min(1, (1 - loop) / 0.18);
      const left = -offUpright(i, d.angle) * RAD;
      const a0 = -Math.PI / 2 - left;
      const a1 = a0 + left * sweep;
      c.globalAlpha = fade * 0.6;
      c.lineWidth = 4;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(0, 0, SWEEP_R, a0, a1, left < 0);
      c.stroke();
      c.globalAlpha = fade;
      c.fillStyle = css(CHOP_LIME);
      c.beginPath();
      c.arc(Math.cos(a1) * SWEEP_R, Math.sin(a1) * SWEEP_R, 10, 0, TAU);
      c.fill();
      c.lineCap = 'butt';
    }

    // Reaching for a letter out of order: the one that is due shakes.
    const shake = active ? Math.max(0, 1 - (now - v.nudgedAt) / 380) : 0;
    const click = d.landedAt ? Math.sin(span(now - d.landedAt, [0, 420]) * Math.PI) : 0;
    const turnOn = i === O ? Math.sin(span(t, T.lime) * Math.PI) : 0;
    const pop = 1 + 0.045 * click + 0.05 * turnOn;

    c.save();
    c.scale(letter, letter);
    c.rotate((d.angle + Math.sin(shake * 22) * shake * 6) * RAD);
    c.scale(pop, pop);
    // Letters still to come wait in the dark, once the vault is being worked.
    c.globalAlpha = enter * mix(1, mix(0.28, 1, d.lit), Math.min(1, span(t, T.join) * 2.5));
    const body = i === O ? CHOP_BONE.map((b, k) => mix(b, CHOP_LIME[k], lime)) : CHOP_BONE;
    c.fillStyle = css(body);
    shapes.parts[i].forEach((path, k) => {
      c.save();
      if (i === P && k === 1) c.translate(BOLT * (1 - inOut(span(t, T.bolt))), 0);
      c.fill(path);
      c.restore();
    });
    // The cut across the O. It heals as the O turns lime.
    if (i === O && lime < 1) {
      const h = CHOP_SEAM.h * (1 - lime);
      c.globalAlpha = 1;
      c.fillStyle = '#000000';
      c.fillRect(-100, -h / 2, 200, h);
    }
    c.restore();
    c.restore();
  });

  const tag = inOut(span(t, T.tagline));
  if (tag > 0) {
    c.globalAlpha = tag;
    c.fillStyle = css(CHOP_BONE);
    c.fill(shapes.tagline);
  }
  c.globalAlpha = 1;
};

/** The hero's photograph and its rain pane: both in, or both given up on. */
const heroReady = () =>
  Array.from(document.querySelectorAll<HTMLImageElement>('#hero img')).every((img) => img.complete);

const ChopOpening: React.FC<{ onReveal: () => void; onDone: () => void }> = ({ onReveal, onDone }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const dialRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const degRefs = useRef<Array<HTMLElement | null>>([]);
  const barRefs = useRef<Array<HTMLElement | null>>([]);
  const doneRef = useRef(onDone);
  doneRef.current = () => { landOnHero(); onDone(); };
  const revealRef = useRef(onReveal);
  revealRef.current = () => { landOnHero(); onReveal(); };

  const vault = useRef<Vault>({
    started: false,
    step: 0,
    dials: START.map((a) => ({ angle: a, target: a, velocity: 0, landedAt: 0, lit: 0 })),
    dragging: false,
    nudgedAt: -1e9,
    touchedAt: -1e9,
    wheelAcc: 0,
  });
  // Mirrors of the vault for the markup only; the canvas reads the ref.
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  /** The one line of instruction while the visitor holds the water. */
  const [hint, setHint] = useState(false);

  // Off until asked for: a portfolio should not make noise uninvited.
  const [sound, setSound] = useState(false);
  const soundRef = useRef<VaultSound | null>(null);
  const player = () => (soundRef.current ??= createVaultSound());
  const toggleSound = () => {
    const on = !sound;
    setSound(on);
    player().setEnabled(on);
    if (on) player().land(0);
  };

  useScrollLock();

  const start = () => {
    if (vault.current.started) return;
    vault.current.started = true;
    setStarted(true);
  };

  /** Sends the current letter home if it is upright. It glides the last bit. */
  const tryLock = (tolerance: number) => {
    const v = vault.current;
    const d = v.dials[v.step];
    if (!d) return;
    const off = offUpright(v.step, d.target);
    if (Math.abs(off) > tolerance) return;
    d.angle += off - d.target;
    d.target = 0;
    v.dragging = false;
    v.step += 1;
    setStep(v.step);
  };

  const turn = (i: number, notches: number) => {
    const v = vault.current;
    if (i !== v.step) { v.nudgedAt = performance.now(); return; }
    start();
    v.touchedAt = performance.now();
    const d = v.dials[i];
    d.target = (Math.round(d.target / NOTCH) + notches) * NOTCH;
    tryLock(0.5);
  };

  /**
   * Scroll turns the wheel — the whole point of the interaction.
   *
   * Degrees accumulate until they make a notch, and a notch is applied one at
   * a time so that landing on home is never jumped over; when one letter
   * locks, the rest of the same gesture carries on into the next one. One
   * long, deliberate scroll can walk the entire combination.
   */
  const scrollTurn = (deg: number) => {
    const v = vault.current;
    if (v.step >= LETTERS.length || leavingRef.current) return;
    v.wheelAcc = Math.max(-NOTCH * 8, Math.min(NOTCH * 8, v.wheelAcc + deg));
    let applied = 0;
    while (applied < MAX_NOTCHES && v.step < LETTERS.length) {
      if (v.wheelAcc >= NOTCH) { v.wheelAcc -= NOTCH; turn(v.step, 1); }
      else if (v.wheelAcc <= -NOTCH) { v.wheelAcc += NOTCH; turn(v.step, -1); }
      else break;
      applied += 1;
    }
  };

  /* Drag to turn; a press that never moves is a tap, worth one notch. */
  const onPointerDown = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const v = vault.current;
    if (i !== v.step) { v.nudgedAt = performance.now(); return; }
    start();
    const el = e.currentTarget;
    const d = v.dials[i];
    const box = el.getBoundingClientRect();
    const bearing = (ev: { clientX: number; clientY: number }) =>
      Math.atan2(ev.clientY - box.top - box.height / 2, ev.clientX - box.left - box.width / 2) / RAD;
    const id = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let last = bearing(e);
    let moved = false;
    try { el.setPointerCapture(id); } catch { /* the pointer is already gone */ }

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!moved) { moved = true; v.dragging = true; d.target = d.angle; last = bearing(ev); return; }
      const b = bearing(ev);
      // Close to the middle a tiny movement is a huge angle: calm it down.
      const reach = Math.hypot(ev.clientX - box.left - box.width / 2, ev.clientY - box.top - box.height / 2);
      const delta = (((b - last + 540) % 360) - 180) * Math.min(1, reach / (box.width * 0.2));
      last = b;
      v.touchedAt = performance.now();
      d.target += delta;
      tryLock(CATCH);
      if (v.step !== i) end();
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      v.dragging = false;
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      end();
      // Let go mid-swing and the letter carries on a little, then settles.
      if (moved) d.target += Math.max(-40, Math.min(40, d.velocity * 0.09));
      turn(i, moved ? 0 : 1);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      end();
      turn(i, 0);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
  };

  const onDialKey = (i: number) => (e: React.KeyboardEvent) => {
    const notches = { ArrowRight: 1, ArrowUp: 1, Enter: 1, ' ': 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!notches) return;
    e.preventDefault();
    turn(i, notches);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');
    // No canvas, no vault. Nobody is ever locked out of the site.
    if (!canvas || !c) { doneRef.current(); return; }

    // Whatever brought them here, the site opens ON the hero.
    landOnHero();

    const shapes = buildShapes();
    const v = vault.current;
    let raf = 0;
    let last = 0;
    let t = 0;
    let waited = 0;
    let enter = 0;
    let guide = 0;
    let cue = 0;
    let chewed = 0;
    let revealed = false;
    let layout: Layout | null = null;

    /* The flood, then the water the cursor pushes aside. */
    const water = loadWater();
    resetSheet();
    let sheet: WaterSheet | null = null;
    let wipeAt = 0;
    let covered = false;
    let since = 0;
    let wipeOpen = false;
    let draining = false;
    let coveredAt = 0;
    let drainAt = 0;
    let moved = false;
    let hintOn = false;
    let marked = 0;
    const strokes: Array<{ x: number; y: number; at: number; r: number }> = [];
    const COLS = 48;
    const ROWS = 30;
    const grid = new Uint8Array(COLS * ROWS);

    const cues: Array<[number, 'bolt' | 'unlock' | 'splash' | 'glass']> = [
      [T.bolt[0], 'bolt'],
      [T.join[0], 'unlock'],
      // The glass cue is not on the clock: it fires when the drain lets go.
      [T.flood[0] + 40, 'splash'],
    ];

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Clamped, so a stalled or backgrounded tab resumes instead of jumping.
      const dt = last ? Math.min(now - last, 50) : 0;
      last = now;

      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (!W || !H) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(W * dpr);
      const h = Math.round(H * dpr);
      if (!layout || canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        layout = layoutOf(W, H);
        const { cx, cy, dial, spots, top } = layout;
        const size = (RING_R + 14) * 2 * dial;
        if (guideRef.current) guideRef.current.style.transform = `translateY(calc(${top - 28 * dial}px - 100%))`;
        if (readoutRef.current) readoutRef.current.style.transform = `translateY(${layout.readout}px)`;
        dialRefs.current.forEach((el, i) => {
          if (!el) return;
          el.style.width = el.style.height = `${size}px`;
          el.style.transform = `translate(${cx + spots[i][0] * dial - size / 2}px, ${cy + spots[i][1] * dial - size / 2}px)`;
        });
      }

      enter = Math.min(1, enter + dt / 400);
      v.dials.forEach((d, i) => {
        const before = d.angle;
        if (v.dragging && i === v.step) {
          // In the hand the letter IS the finger: no lag, no smoothing.
          d.angle = d.target;
          if (dt) d.velocity = mix(d.velocity, ((d.angle - before) / dt) * 1000, 0.35);
        } else {
          // Critically damped, solved exactly, so it is equally smooth at 60
          // or 120 Hz, never overshoots, and keeps the speed it was let go at.
          const s = dt / 1000;
          const x = d.angle - d.target;
          const k = d.velocity + TURN_SPEED * x;
          const e = Math.exp(-TURN_SPEED * s);
          d.angle = d.target + (x + k * s) * e;
          d.velocity = (d.velocity - TURN_SPEED * k * s) * e;
          if (Math.abs(d.angle - d.target) < 0.02 && Math.abs(d.velocity) < 0.5) { d.angle = d.target; d.velocity = 0; }
        }
        if (Math.floor(before / MARK) !== Math.floor(d.angle / MARK) && !d.landedAt) {
          soundRef.current?.tick(Math.min(1, Math.abs(d.velocity) / 2200));
        }
        if (i < v.step && !d.landedAt && Math.abs(d.angle) < 1.5) {
          d.landedAt = now;
          soundRef.current?.land(i);
        }
        d.lit += ((i <= v.step ? 1 : 0) - d.lit) * (1 - Math.exp(-dt / 160));
      });

      // The weight under the ticks: the scrape, the grain and the low body
      // follow the dial that is actually being turned, and fall silent the
      // moment it stops.
      const driven = v.dials[v.step];
      soundRef.current?.setSpeed(
        driven && v.step < LETTERS.length ? Math.min(1, Math.abs(driven.velocity) / 2200) : 0,
      );

      // The combination, read live: where each letter stands, and how close
      // it is to home, to the degree.
      degRefs.current.forEach((el, i) => {
        if (!el) return;
        const d = v.dials[i];
        const a = Math.round(((d.angle % 360) + 360) % 360) % 360;
        const s = String(a).padStart(3, '0');
        if (el.textContent !== s) el.textContent = s;
        const near = 1 - Math.min(1, Math.abs(offUpright(i, d.angle)) / (PERIOD[i] / 2));
        const bar = barRefs.current[i];
        if (bar) {
          const p = `${Math.round(near * 100)}%`;
          if (bar.style.getPropertyValue('--p') !== p) bar.style.setProperty('--p', p);
        }
      });

      const showing = !v.dragging && v.step < LETTERS.length && now - v.touchedAt > GUIDE_AFTER_MS;
      guide += ((showing ? 1 : 0) - guide) * (1 - Math.exp(-dt / (showing ? 220 : 70)));

      if (v.dials[P].landedAt) {
        const before = t;
        t += dt;
        // Never open onto a homepage whose glass has not arrived yet.
        if (before <= T.flood[0] && t > T.flood[0] && waited < MAX_WAIT_MS && !heroReady()) {
          t = T.flood[0];
          waited += dt;
        }
        if (cue < cues.length && t >= cues[cue][0]) {
          soundRef.current?.[cues[cue][1]]();
          cue += 1;
        }
        // Each letter going down is its own small event.
        if (chewed < EAT.length && t >= T.devour[0] + EAT[chewed] * (T.devour[1] - T.devour[0])) {
          soundRef.current?.chomp();
          chewed += 1;
        }
        // The chrome steps aside once the C starts its run — and comes back
        // for the wipe, so Skip is there while the visitor is playing.
        const readoutFade = String(1 - span(t, [T.devour[0], T.devour[0] + 500]));
        if (controlsRef.current) {
          controlsRef.current.style.opacity = (wipeOpen && !draining) ? '1' : readoutFade;
        }
        if (readoutRef.current) readoutRef.current.style.opacity = readoutFade;
      }

      // The flood has covered the screen. The water goes on living, and the
      // hero rises behind it; then — and only then — the cursor can push it
      // away. The wipe comes after the title, not before it.
      if (!covered && t >= T.flood[1]) {
        sheet = buildSheet(W, H, dpr);
        covered = true;
        coveredAt = now;
      }
      if (covered) {
        since = now - coveredAt;
        if (!wipeOpen && since >= WIPE_DELAY) {
          wipeOpen = true;
          wipeAt = now;
          hintOn = true;
          setHint(true);
        }
      }
      // Enough has been moved — or nobody is moving it — and the rest of
      // the sheet gives up and drains.
      if (wipeOpen && !draining) {
        // Only the visitor's own hands take the water away — plus a long
        // failsafe, so nobody is ever left holding a screen of water.
        if (marked >= Math.ceil(grid.length * 0.45) || now - wipeAt > 45000) {
          draining = true;
          drainAt = now;
          soundRef.current?.glass();
          if (hintOn) { hintOn = false; setHint(false); }
        }
      }
      // The visitor has pushed the water off the page: only now does the
      // homepage wake up — the split-flap headline, then the glass.
      if (draining && !revealed) {
        revealed = true;
        revealRef.current();
      }
      if (draining && now - drainAt >= 1150) {
        cancelAnimationFrame(raf);
        doneRef.current();
        return;
      }

      const box = layout as Layout;
      if (draining) {
        drawDrain(c, W, H, dpr, now, out(Math.min(1, (now - drainAt) / 1150)),
          sheet, water, since);
      } else if (covered) {
        drawSheet(c, W, H, dpr, now, sheet as WaterSheet, water, since, strokes);
      } else if (t >= T.flood[0]) {
        const w = span(t, T.flood);
        drawWater(c, W, H, dpr, now, w,
          (target) => {
            // The plate the flood runs across: the C, and the light of the
            // surface writhing over it.
            drawDevour(target, shapes, box, W, H, dpr, now, 1);
            drawCaustics(target, W, H, now, 0.55 + 0.35 * band(w, 0, 0.5));
          },
          () => drawFinalC(c, shapes, W, H),
          water);
      } else if (t >= T.spin[0]) {
        drawSpin(c, shapes, W, H, dpr, now, span(t, T.spin), water);
      } else if (t >= T.devour[0]) {
        drawDevour(c, shapes, box, W, H, dpr, now, span(t, T.devour));
      } else {
        drawVault(c, shapes, v, box, W, H, dpr, now, t, out(enter), guide * out(enter));
      }
    };
    /* The cursor is the hand that clears the water: a soft brush that eats
       the sheet away, joined up between move events so a fast flick still
       leaves one continuous stroke. */
    const onMove = (ev: MouseEvent) => {
      if (!wipeOpen || draining || !sheet) return;
      const rect = canvas.getBoundingClientRect();
      const bw = rect.width || canvas.clientWidth;
      const bh = rect.height || canvas.clientHeight;
      if (!bw || !bh) return;
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      if (x < -100 || y < -100 || x > bw + 100 || y > bh + 100) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = Math.min(bw, bh) * 0.07 + 34;
      const prev = strokes[strokes.length - 1];
      const gap = prev ? Math.hypot(x - prev.x, y - prev.y) : 0;
      const steps = gap > 1 ? Math.min(12, Math.ceil(gap / (r * 0.45))) : 1;
      for (let i = 1; i <= steps; i += 1) {
        const f = i / steps;
        eraseAt(sheet, prev ? mix(prev.x, x, f) : x, prev ? mix(prev.y, y, f) : y, r, dpr);
      }
      strokes.push({ x, y, at: performance.now(), r });
      if (strokes.length > 120) strokes.splice(0, strokes.length - 120);
      // What has been moved, counted on a coarse grid — the measure of enough.
      const gx = Math.floor((x / bw) * COLS);
      const gy = Math.floor((y / bh) * ROWS);
      for (let j = -1; j <= 1; j += 1) {
        for (let i = -1; i <= 1; i += 1) {
          const ax = gx + i;
          const ay = gy + j;
          if (ax < 0 || ay < 0 || ax >= COLS || ay >= ROWS) continue;
          const idx = ay * COLS + ax;
          if (!grid[idx]) { grid[idx] = 1; marked += 1; }
        }
      }
      if (!moved) { moved = true; hintOn = false; setHint(false); }
    };
    // Wipe without a pointer: Space or Enter lets the sheet go.
    const onKeyWipe = (e: KeyboardEvent) => {
      if (!wipeOpen || draining) return;
      if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar') return;
      e.preventDefault();
      draining = true;
      drainAt = performance.now();
      soundRef.current?.glass();
      if (hintOn) { hintOn = false; setHint(false); }
    };
    const root = rootRef.current;
    root?.addEventListener('pointermove', onMove as EventListener);
    root?.addEventListener('pointerdown', onMove as EventListener);
    window.addEventListener('keydown', onKeyWipe);

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      root?.removeEventListener('pointermove', onMove as EventListener);
      root?.removeEventListener('pointerdown', onMove as EventListener);
      window.removeEventListener('keydown', onKeyWipe);
      soundRef.current?.dispose();
      soundRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setLeaving(true); };
    const root = rootRef.current;
    const hold = (e: Event) => e.preventDefault();
    // Scroll is the control, not the page: the wheel turns the dial that is
    // due, and the page underneath never moves a pixel.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (vault.current.step >= LETTERS.length) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      scrollTurn(d * unit * SCROLL_DEG);
    };
    window.addEventListener('keydown', onKey);
    root?.addEventListener('wheel', onWheel, { passive: false });
    root?.addEventListener('touchmove', hold, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey);
      root?.removeEventListener('wheel', onWheel);
      root?.removeEventListener('touchmove', hold);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard focus follows the combination from letter to letter.
  useEffect(() => {
    if (started) dialRefs.current[step]?.focus({ preventScroll: true });
  }, [started, step]);

  useEffect(() => {
    leavingRef.current = leaving;
    if (!leaving) return;
    const timer = window.setTimeout(() => doneRef.current(), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  const open = step === LETTERS.length;

  return (
    // Under the site's own cursor (z-9999), above everything else.
    <div
      ref={rootRef}
      role="dialog"
      aria-label="CHOP vault"
      className="chop-opening no-select fixed inset-0 z-[9990] overflow-hidden"
      style={{ opacity: leaving ? 0 : 1, transition: `opacity ${FADE_MS}ms ease` }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />

      {!open && LETTERS.map((letter, i) => (
        <button
          key={letter}
          ref={(el) => { dialRefs.current[i] = el; }}
          type="button"
          aria-label={`Turn the letter ${letter}`}
          tabIndex={started && i === step ? 0 : -1}
          onPointerDown={onPointerDown(i)}
          onKeyDown={onDialKey(i)}
          // Assistive tech presses without a pointer (detail 0): one notch.
          onClick={(e) => { if (e.detail === 0) turn(i, 1); }}
          className="chop-dial absolute left-0 top-0 touch-none rounded-full"
        />
      ))}

      {/* Above the dials: what to do, one letter at a time. */}
      <div ref={guideRef} aria-live="polite" className="pointer-events-none absolute inset-x-6 top-0 text-center">
        <div
          key={open ? 'open' : started ? LETTERS[step] : 'idle'}
          className="chop-guide"
        >
          {!open && (
            <>
              <p className="font-display text-2xl leading-tight text-[#f5f3ee] [word-spacing:0.14em] md:text-4xl">
                {started ? `Turn the ${LETTERS[step]}` : 'Unlock combination'}
              </p>
              <p className="mt-2 text-sm text-[#b9b9b0] md:text-base">
                {started
                  ? 'Scroll, drag or tap it until it stands upright'
                  : 'Scroll, drag or tap each letter until it stands upright'}
              </p>
            </>
          )}
        </div>
      </div>

      {/* Over the water: the one instruction the visitor needs. */}
      <div
        aria-hidden={!hint}
        className="pointer-events-none absolute inset-x-6 bottom-[14vh] flex justify-center text-center transition-opacity duration-500"
        style={{ opacity: hint ? 1 : 0 }}
      >
        <p className="chop-guide font-display text-lg leading-tight text-[#f5f3ee] [word-spacing:0.12em] md:text-2xl">
          Move to sweep the water away
        </p>
      </div>

      {/* Under the dials: the combination as a bank of number wheels. */}
      <div
        ref={readoutRef}
        aria-hidden
        className="chop-combo pointer-events-none absolute inset-x-0 top-0 flex justify-center"
      >
        <div className="chop-combo-rail">
          <span className="chop-combo-label">Combination</span>
          <div className="chop-combo-cells">
            {LETTERS.map((letter, i) => (
              <React.Fragment key={letter}>
                {i > 0 && (
                  <span className="chop-combo-link" data-on={i <= step || undefined} />
                )}
                <span
                  className="chop-combo-cell"
                  data-state={i < step ? 'locked' : i === step ? 'due' : 'idle'}
                >
                  <b>{letter}</b>
                  <i className="chop-combo-drum">
                    <em ref={(el) => { degRefs.current[i] = el; }}>000</em>
                    <s>°</s>
                  </i>
                  <span className="chop-combo-bar" ref={(el) => { barRefs.current[i] = el; }} />
                </span>
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>

      <div
        ref={controlsRef}
        className="absolute inset-x-4 bottom-6 grid grid-cols-[1fr_auto_1fr] items-center md:inset-x-10 md:bottom-8"
      >
        <button
          type="button"
          role="switch"
          aria-checked={sound}
          onClick={toggleSound}
          className="chop-sound flex items-center gap-3 justify-self-start rounded-full py-3 pr-2 text-sm font-bold text-[#f5f3ee]"
        >
          <span
            aria-hidden
            className="relative h-6 w-11 rounded-full transition-colors"
            style={{ backgroundColor: sound ? css(CHOP_LIME) : '#3a3a37' }}
          >
            <span
              className="absolute left-1 top-1 h-4 w-4 rounded-full transition-transform"
              style={{ backgroundColor: sound ? '#000000' : '#f5f3ee', transform: sound ? 'translateX(20px)' : 'none' }}
            />
          </span>
          Sound
        </button>
        <button
          type="button"
          onClick={start}
          disabled={started}
          className="chop-unlock rounded-full px-6 py-3 text-sm font-bold text-[#000000] transition-opacity duration-[400ms] disabled:pointer-events-none disabled:opacity-0"
          style={{ backgroundColor: css(CHOP_LIME) }}
        >
          Unlock combination
        </button>
        <button
          type="button"
          onClick={() => setLeaving(true)}
          className="chop-skip justify-self-end rounded-full px-5 py-3 text-sm font-bold text-[#f5f3ee] hover:bg-white/10"
        >
          Skip
        </button>
      </div>
    </div>
  );
};

export default ChopOpening;
