import React, { useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../hooks/useScrollLock';
import { CHOP, CHOP_BONE, CHOP_LIME, CHOP_O_RADIUS, CHOP_SEAM, CHOP_TAGLINE } from './chopLogo';
import { createVaultSound, type VaultSound } from './vaultSound';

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
 * on past the end, changes direction and arcs back into the dead centre of
 * the screen — charging from bone to lime as it goes, swelling as it travels.
 * The water inside it bursts through the screen, the splash hangs, then draws
 * back onto the pane and the homepage is behind it: the rain, wet, waiting to
 * be wiped.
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
 * assembles. devour: the C eats the word and takes the centre. water: the C
 * turns to liquid, bursts, holds the frame and drains off the glass — the
 * four stages of it live in the water section, as offsets inside this span.
 */
const T = {
  bolt: [80, 520],
  join: [430, 1250],
  lime: [1000, 1420],
  tagline: [1300, 1680],
  devour: [1700, 4600],
  water: [4600, 7150],
} as const;

/** The C reaches the end of the corridor here and flips for the centre. */
const RUN_END = 0.62;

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
/** The C's own box in logo units — the scale of the devour hangs off it. */
const C_UNIT_W = 172;
/** The C's body radius in logo units: the disc its mouth is cut out of. */
const BODY_R = 101;
const C_UNIT_H = 210;

/** How long the finish may wait for the hero's photographs. */
const MAX_WAIT_MS = 2500;
/** The Skip button fades the overlay out. The water does not: it unmounts. */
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
 * Offsets from the frame the C locks into place, in ms — one timeline, four
 * stages, no crossfade between any two of them and none at the end.
 */
const W_MORPH = 650;
const W_SURGE = 1450;
const W_DRAIN = 2550;

/**
 * The C does not fade out of the opening. It becomes water.
 *
 *   0.00–0.65  THE C TURNS LIQUID. Its own silhouette is pulled off the mark
 *              into an offscreen field, blurred, and cut back with an alpha
 *              threshold — four multiplications of the blurred alpha, so the
 *              halo of the blur is gone but the body has a skin instead of an
 *              edge — with a few rim lobes riding on it so the surface pulls
 *              against itself. Then: travelling internal ripples, wet
 *              specular on the shoulder, and a dark refracting rim, on the
 *              black plate that reads through it as depth.
 *   0.65–1.45  IT DETONATES. A radial impulse throws the body into hundreds of
 *              droplets and torn sheets, with gravity, bouncing off the left,
 *              right and top walls; they are metaballs, so they merge when
 *              they collide and tear apart when they leave. Behind them a
 *              staggered cell grid swells until translucent water holds every
 *              pixel of the frame, and the black plate is withdrawn under it.
 *   1.45–2.55  THE HANDOFF AND THE DRAIN. On the exact frame the sheet closes,
 *              `onReveal` fires (the hero's rain pane is already decoded
 *              underneath) and the sheet starts falling down the glass behind
 *              an undulating meniscus, leaving beads and rivulets, until its
 *              waterline is past the bottom edge.
 *   2.55       GONE. No opacity fade: the canvas unmounts and the visitor's
 *              cursor is on the hero's glass, where the rain is the only thing
 *              left to wipe.
 *
 * Everything is a pure function of the clock — no per-frame state — so a
 * dropped frame can never tear the sequence or leave the water somewhere it
 * cannot be caught up from.
 */

/** Where a thing lands between two walls, as if it had bounced off both. */
const reflect = (v: number, lo: number, hi: number) => {
  const len = Math.max(1, hi - lo);
  const m = (((v - lo) % (2 * len)) + 2 * len) % (2 * len);
  return lo + (m <= len ? m : 2 * len - m);
};

const rngOf = (seed: number) => {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};

/** A droplet, in units of the C's body radius. */
type Spray = { a: number; sp: number; sz: number; lag: number; wob: number };
const SPRAY: Spray[] = (() => {
  const rnd = rngOf(0x51ed270b);
  return Array.from({ length: 240 }, () => ({
    a: rnd() * TAU,
    // Outward impulse: the body lets go all at once, so most of it is fast —
    // slow droplets stay bunched around the mark and the burst reads as a
    // splat with a fringe instead of as spray.
    sp: 2.4 + (rnd() ** 0.6) * 9,
    sz: 0.04 + (rnd() ** 2.4) * 0.13,
    lag: rnd() * 0.16,
    wob: rnd() * TAU,
  }));
})();

/** Torn ligaments — water leaves a body in sheets before it leaves in drops. */
type Ligament = { a: number; len: number; w: number; lag: number };
const LIGAMENTS: Ligament[] = (() => {
  const rnd = rngOf(0x2545f491);
  return Array.from({ length: 40 }, (_, i) => ({
    a: (i / 40) * TAU + (rnd() - 0.5) * 0.42,
    len: 1 + rnd() * 3.2,
    w: 0.2 + rnd() * 0.34,
    lag: rnd() * 0.12,
  }));
})();

/**
 * The cell grid the surge closes the frame with. Fixed, edge to edge, with a
 * staggered delay — a sheet rolls over the screen, it does not pop.
 */
const SURGE: Array<{ x: number; y: number; r: number; d: number }> = (() => {
  const rnd = rngOf(0x6ac24e17);
  const cells: Array<{ x: number; y: number; r: number; d: number }> = [];
  const COLS = 6;
  const ROWS = 4;
  for (let j = 0; j < ROWS; j += 1) {
    for (let i = 0; i < COLS; i += 1) {
      cells.push({
        x: ((i + 0.5) / COLS) * 1.2 - 0.1,
        y: ((j + 0.5) / ROWS) * 1.2 - 0.1,
        r: 0.46 + rnd() * 0.2,
        d: rnd() * 0.36,
      });
    }
  }
  return cells;
})();

/** What the drain leaves on the glass: beads that arrive as it is uncovered. */
type Bead = { x: number; y: number; s: number; run: number; tail: boolean };
const BEADS: Bead[] = (() => {
  const rnd = rngOf(0x1b873593);
  return Array.from({ length: 70 }, () => ({
    x: rnd(),
    y: rnd(),
    s: 2.4 + (rnd() ** 2) * 8,
    run: 12 + rnd() * 80,
    tail: rnd() > 0.72,
  }));
})();

/** How far the body's halves are unioned to close the artwork's hairline. */
const SEAM = 2;

/** The scratch the metaballs are built in, kept across frames. */
type Mask = {
  W: number; H: number; k: number; w: number; h: number;
  field: HTMLCanvasElement;
  mid: HTMLCanvasElement;
  body: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  m1: CanvasRenderingContext2D;
  m2: CanvasRenderingContext2D;
};
let maskCache: Mask | null = null;

/**
 * The field is built at a fraction of the canvas: the blur is a fixed cost in
 * device pixels, small droplets survive the cut better at a smaller size, and
 * the upscale softens the skin in exactly the way water does.
 */
const maskFor = (W: number, H: number): Mask | null => {
  if (maskCache && maskCache.W === W && maskCache.H === H) return maskCache;
  const k = Math.min(0.8, 900 / Math.max(W, H, 1));
  const w = Math.max(2, Math.round(W * k));
  const h = Math.max(2, Math.round(H * k));
  const make = (ww: number, hh: number) => {
    const cv = document.createElement('canvas');
    cv.width = ww;
    cv.height = hh;
    return cv;
  };
  const field = make(w, h);
  const mid = make(w, h);
  const body = make(w, h);
  const g = field.getContext('2d');
  const m1 = mid.getContext('2d');
  const m2 = body.getContext('2d');
  if (!g || !m1 || !m2) return null;
  maskCache = { W, H, k, w, h, field, mid, body, g, m1, m2 };
  return maskCache;
};

/**
 * Blur the fields, then multiply the blurred alpha by itself twice: a halo of
 * a third survives nothing, a body of a half survives once. That is the whole
 * metaball / alpha-threshold pass — soft where the water thins, hard where it
 * holds — and it is done with composite ops, so nothing is read back.
 */
const cutBody = (m: Mask) => {
  m.m1.setTransform(1, 0, 0, 1, 0, 0);
  m.m1.globalCompositeOperation = 'source-over';
  m.m1.globalAlpha = 1;
  m.m1.filter = 'none';
  m.m1.clearRect(0, 0, m.w, m.h);
  m.m1.drawImage(m.field, 0, 0);
  m.m1.globalCompositeOperation = 'source-in';
  m.m1.drawImage(m.field, 0, 0);

  m.m2.setTransform(1, 0, 0, 1, 0, 0);
  m.m2.globalCompositeOperation = 'source-over';
  m.m2.globalAlpha = 1;
  m.m2.filter = 'none';
  m.m2.clearRect(0, 0, m.w, m.h);
  m.m2.drawImage(m.mid, 0, 0);
  m.m2.globalCompositeOperation = 'source-in';
  m.m2.drawImage(m.mid, 0, 0);

  // Close it up. The C is artwork, and artwork has a hairline between its two
  // jaws — the threshold would open that hairline into a black crack running
  // through the water. Three copies, two pixels apart, unioned: water has no
  // seams in it, and at this size the thickening is invisible.
  m.m2.globalCompositeOperation = 'source-over';
  m.m2.drawImage(m.mid, 0, -SEAM);
  m.m2.drawImage(m.mid, 0, SEAM);
  m.m2.globalCompositeOperation = 'source-over';
  return m.m2;
};

/** Water is not a colour: it is a bright rim, a cold middle and a dark edge. */
const tintBody = (m: Mask, dim = 1) => {
  m.m2.globalCompositeOperation = 'source-in';
  const gr = m.m2.createLinearGradient(0, 0, 0, m.h);
  gr.addColorStop(0, `rgba(255,255,255,${0.62 * dim})`);
  gr.addColorStop(0.42, `rgba(240,238,231,${0.54 * dim})`);
  gr.addColorStop(1, `rgba(152,150,142,${0.44 * dim})`);
  m.m2.fillStyle = gr;
  m.m2.fillRect(0, 0, m.w, m.h);

  // Everything after this is clipped to the body without a clip path.
  m.m2.globalCompositeOperation = 'source-atop';

  // One key light, top left. A flat fill of water is grey paint; the same fill
  // under a diagonal that lifts one side and sinks the other reads as a body
  // with a top and a bottom, which is all a sphere needs.
  const light = m.m2.createLinearGradient(0, 0, m.w, m.h);
  light.addColorStop(0, 'rgba(255,255,255,0.5)');
  light.addColorStop(0.42, 'rgba(255,255,255,0.05)');
  light.addColorStop(0.66, 'rgba(16,16,15,0.16)');
  light.addColorStop(1, 'rgba(10,10,9,0.38)');
  m.m2.fillStyle = light;
  m.m2.fillRect(0, 0, m.w, m.h);
  return m.m2;
};

/**
 * One frame of the water.
 *
 * `ms` is the time since the C locked into place. The mark's geometry is the
 * mark's own, recomputed here rather than carried over: the C's body has to be
 * in the same place, at the same size, with the same mouth, or the first frame
 * of the water would jump off the last frame of the devour.
 */
const drawWater = (
  c: CanvasRenderingContext2D, shapes: Shapes,
  W: number, H: number, dpr: number, now: number, ms: number,
) => {
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;

  const k = Math.max(0, ms);
  const x = W / 2;
  const y = H / 2;
  const scale = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  /** The C's body radius — the unit every droplet in the burst is measured in. */
  const r0 = BODY_R * scale;
  const tau = Math.max(0, (k - W_MORPH) / 1000);

  if (k < W_SURGE) {
    /* ── stages 1 and 2: the mark, then the burst ─────────────────────── */

    // The plate the mark stands on. Black is not the absence of water here —
    // it is the depth in it, right up until the sheet closes over the frame.
    const plate = 1 - band(k, W_MORPH + 520, W_SURGE - 60);
    if (plate > 0) {
      c.globalAlpha = plate;
      c.fillStyle = '#000000';
      c.fillRect(0, 0, W, H);
      c.globalAlpha = 1;
    }

    // The lime mark hands over to the liquid one: same silhouette, so what the
    // eye reads is the letter itself going wet.
    // On the first frame this is exactly the frame the devour ended on — same
    // mark, same place, same size, no added glow — so the splice is invisible.
    const flat = 1 - band(k, 100, 430);
    if (flat > 0) {
      drawC(c, shapes, x, y, scale, Math.PI, css(CHOP_LIME), MOUTH_LOGO, flat);
    }

    const mask = maskFor(W, H);
    if (!mask) return;
    const g = mask.g;

    /**
     * The liquid body, built rather than traced.
     *
     * The C is artwork: a disc split in two by a horizontal cut, with a jaw
     * taking a wedge out of the other side. A threshold opens that cut into a
     * black crack running through the middle of the water, and a water body
     * with a crack in it is not water. So the body is the disc with the cut
     * closed and only the MOUTH taken out — which is the mark, since the cut
     * is the only thing the disc does not already have.
     */
    const fillBody = (
      ctx: CanvasRenderingContext2D, cx: number, cy: number, sc: number, mouth: number,
    ) => {
      ctx.beginPath();
      ctx.arc(cx, cy, BODY_R * sc, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, CUT_R * sc, Math.PI - mouth * RAD, Math.PI + mouth * RAD);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    };

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, mask.w, mask.h);
    g.setTransform(mask.k, 0, 0, mask.k, 0, 0);
    g.fillStyle = '#ffffff';
    g.filter = 'none';

    if (k < W_MORPH) {
      /* ── 1. the C, as a liquid body ─────────────────────────────────── */
      const turn = band(k, 0, W_MORPH);
      // Blur is what turns an edge into a skin; it closes down over the morph.
      g.filter = `blur(${mix(2.4, 4.4, turn) * mask.k * 1.6}px)`;

      // The body: the mark itself, breathing, plus lobes riding on its rim so
      // the surface is pulling against itself instead of being a bitmap.
      fillBody(g, x, y, scale * (1 + 0.008 * Math.sin(now / 190)), MOUTH_LOGO);
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * TAU + now / 2800;
        // Nothing rides over the mouth: the C has to stay the C.
        const local = Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI));
        if (Math.abs(local) < (MOUTH_LOGO + 26) * RAD) continue;
        const rr = r0 * (0.87 + 0.055 * Math.sin(now / 230 + i * 1.7));
        const sr = r0 * (0.075 + 0.035 * Math.sin(now / 310 + i));
        g.beginPath();
        g.arc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, sr, 0, TAU);
        g.fill();
      }
      g.filter = 'none';

      cutBody(mask);
      const body = tintBody(mask);
      body.setTransform(mask.k, 0, 0, mask.k, 0, 0);

      // Depth: the rim refracts away into the black behind it.
      const depth = body.createRadialGradient(x, y, r0 * 0.15, x, y, r0 * 1.12);
      depth.addColorStop(0, 'rgba(0,0,0,0)');
      depth.addColorStop(0.58, 'rgba(0,0,0,0)');
      depth.addColorStop(1, 'rgba(14,14,13,0.55)');
      body.fillStyle = depth;
      body.fillRect(0, 0, W, H);

      // Ripples travelling through the body, concentric with its own circle.
      for (let i = 0; i < 5; i += 1) {
        const rr = r0 * (0.24 + i * 0.155) + Math.sin(now / 320 + i * 1.3) * r0 * 0.03;
        body.strokeStyle = `rgba(255,255,255,${0.17 - i * 0.026})`;
        body.lineWidth = 2.4;
        body.beginPath();
        body.arc(x, y, rr, -0.8 + Math.sin(now / 900) * 0.2, 2.1);
        body.stroke();
      }

      // Wet specular: the shoulder catching the key light.
      const hi = body.createRadialGradient(
        x - r0 * 0.34, y - r0 * 0.42, 0,
        x - r0 * 0.34, y - r0 * 0.42, r0 * 0.62,
      );
      hi.addColorStop(0, 'rgba(255,255,255,0.6)');
      hi.addColorStop(0.5, 'rgba(255,255,255,0.16)');
      hi.addColorStop(1, 'rgba(255,255,255,0)');
      body.fillStyle = hi;
      body.fillRect(0, 0, W, H);
      const hi2 = body.createRadialGradient(
        x + r0 * 0.42, y + r0 * 0.3, 0,
        x + r0 * 0.42, y + r0 * 0.3, r0 * 0.3,
      );
      hi2.addColorStop(0, 'rgba(255,255,255,0.34)');
      hi2.addColorStop(1, 'rgba(255,255,255,0)');
      body.fillStyle = hi2;
      body.fillRect(0, 0, W, H);

      // The body arrives under the lime mark rather than instead of it.
      c.globalAlpha = band(k, 30, 260);
      c.drawImage(mask.body, 0, 0, mask.w, mask.h, 0, 0, W, H);
      c.globalAlpha = 1;
      return;
    }

    /* ── 2. detonation: droplets, sheets and the surge ───────────────── */
    const burst = band(k, W_MORPH, W_SURGE);
    const GRAV = 2600;
    const BLUR = `${1.9 * mask.k * 1.6}px`;

    /** Clear the field, ready to be filled in css coordinates. */
    const open = () => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.clearRect(0, 0, mask.w, mask.h);
      g.setTransform(mask.k, 0, 0, mask.k, 0, 0);
      g.fillStyle = '#ffffff';
      g.filter = `blur(${BLUR})`;
      g.beginPath();
    };
    /** Fill what was drawn, cut it, and hand back the tinted body. */
    const shut = (dim: number) => {
      g.fill();
      g.filter = 'none';
      cutBody(mask);
      const body = tintBody(mask, dim);
      body.setTransform(mask.k, 0, 0, mask.k, 0, 0);
      return body;
    };

    const at = (d: Spray) => {
      const tt = Math.max(0, tau - d.lag);
      const v = d.sp * r0;
      const px = reflect(x + Math.cos(d.a) * v * tt, -r0 * 0.6, W + r0 * 0.6);
      const py = reflect(y + Math.sin(d.a) * v * tt + 0.5 * GRAV * tt * tt, -r0 * 0.6, H + r0 * 0.6);
      const rr = r0 * d.sz * (1 + 0.16 * Math.sin(now / 110 + d.wob));
      return { px, py, rr };
    };

    // The air the burst is throwing: a soft body of spray, under everything.
    const mist = Math.min(1, band(k, W_MORPH + 40, W_MORPH + 240));
    if (mist > 0) {
      const mr = r0 * mix(0.4, 1.5, out(band(tau, 0, 0.5)));
      const mg = c.createRadialGradient(x, y, r0 * 0.08, x, y, mr);
      mg.addColorStop(0, `rgba(255,255,255,${0.1 * mist})`);
      mg.addColorStop(0.5, `rgba(238,236,229,${0.05 * mist})`);
      mg.addColorStop(1, 'rgba(238,236,229,0)');
      c.fillStyle = mg;
      c.fillRect(0, 0, W, H);
    }

    // (a) The surge — one wave leaving the mark, closing the frame. It is drawn
    //     on its own, and dimmer, because a sheet as solid as the droplets in
    //     front of it is not water, it is milk on the glass.
    const front = out(band(k, W_MORPH + 470, W_SURGE - 90));
    if (front > 0) {
      open();
      const reach = Math.hypot(W, H) * 0.34;
      for (const s of SURGE) {
        const dist = Math.min(1, Math.hypot(s.x - 0.5, s.y - 0.5) / 0.78);
        const grow = out(band(front, dist * 0.66, Math.min(1, dist * 0.66 + 0.5)));
        if (grow <= 0) continue;
        const rr = reach * s.r * grow;
        const px = s.x * W;
        const py = s.y * H;
        g.moveTo(px + rr, py);
        g.arc(px, py, rr, 0, TAU);
      }
      shut(0.46);
      c.globalAlpha = 1;
      c.drawImage(mask.body, 0, 0, mask.w, mask.h, 0, 0, W, H);
    }

    // (b) The droplets, the sheets torn off the body, and the body itself on
    //     its way apart — solid, lit, and in front of the surge.
    open();

    for (const d of SPRAY) {
      const { px, py, rr } = at(d);
      if (px < -rr * 3 || px > W + rr * 3 || py < -rr * 3 || py > H + rr * 3) continue;
      g.moveTo(px + rr, py);
      g.arc(px, py, rr, 0, TAU);
    }

    // Sheets: each is a chain of discs along its direction, so after the cut
    // it becomes a ligament with a heavy head and a thin, breaking tail.
    for (const s of LIGAMENTS) {
      const tt = Math.max(0, tau - s.lag);
      if (tt <= 0) continue;
      const v = 2.6 * r0;
      const len = Math.min(s.len * r0 * 3.4, v * tt);
      for (let i = 0; i < 6; i += 1) {
        const f = i / 5;
        const d = len * f;
        const px = reflect(x + Math.cos(s.a) * d, -r0, W + r0);
        const py = reflect(y + Math.sin(s.a) * d + 0.5 * GRAV * tt * tt * f, -r0, H + r0);
        const rr = r0 * s.w * (1 - f * 0.72);
        if (rr <= 0.4) continue;
        g.moveTo(px + rr, py);
        g.arc(px, py, rr, 0, TAU);
      }
    }

    const body = shut(1);

    // Caustics: the bright nets that form where the water is thickest.
    for (let i = 0; i < 7; i += 1) {
      const py0 = H * (0.12 + i * 0.13);
      body.strokeStyle = `rgba(255,255,255,${0.16 + 0.09 * Math.sin(now / 500 + i)})`;
      body.lineWidth = 2.2;
      body.beginPath();
      for (let px = 0; px <= W; px += W / 26) {
        const py = py0 + Math.sin(px / (W / 5.5) + now / 620 + i) * H * 0.018;
        if (px === 0) body.moveTo(px, py);
        else body.lineTo(px, py);
      }
      body.stroke();
    }

    // Water has a bright edge: a white shadow is a rim of light around every
    // droplet and every torn sheet, which is the one cue that separates liquid
    // from grey paint on black.
    c.globalAlpha = 1;
    c.shadowColor = 'rgba(255,255,255,0.42)';
    c.shadowBlur = 22;
    c.drawImage(mask.body, 0, 0, mask.w, mask.h, 0, 0, W, H);
    c.shadowBlur = 0;
    c.shadowColor = 'transparent';

    // The mark itself, letting go of itself. It is still the C for the first
    // frames of the burst and is gone inside a sixth of a second, so the
    // explosion starts from the right shape — inside the metaball field the
    // same body would only smear into the droplets and read as a splat.
    const husk = band(tau, 0, 0.16);
    if (husk < 1) {
      drawC(c, shapes, x, y, scale * (1 + 0.06 * out(husk)), Math.PI,
        'rgb(247,246,240)', MOUTH_LOGO, 1 - out(husk));
    }

    // A specular point on every droplet that is still in the air: what makes
    // the burst read as water in motion rather than a white cloud.
    if (tau > 0) {
      c.fillStyle = 'rgba(255,255,255,0.92)';
      for (const d of SPRAY) {
        const { px, py, rr } = at(d);
        if (px < -rr || px > W + rr || py < -rr || py > H + rr || rr < 1.6) continue;
        c.globalAlpha = Math.min(0.95, 0.4 + burst * 0.5) * (1 - burst * 0.3);
        c.beginPath();
        c.ellipse(px - rr * 0.32, py - rr * 0.34, rr * 0.3, rr * 0.22, -0.7, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    return;
  }

  /* ── 3. the handoff and the drain ──────────────────────────────────── */
  const drain = band(k, W_SURGE, W_DRAIN);
  const fall = inOut(drain);
  const amp = mix(5, 22, band(drain, 0, 0.45)) * (1 - band(drain, 0.7, 1));
  const top = mix(-H * 0.09, H + 70, fall);
  const line = (px: number) =>
    top
    + Math.sin(px / (W / 5) + now / 520) * amp
    + Math.sin(px / (W / 11) - now / 340) * amp * 0.45
    + Math.sin(px / (W / 23) + now / 210) * amp * 0.2;

  // The sheet, clipped to what is left below the waterline.
  c.save();
  c.beginPath();
  c.moveTo(-4, H + 90);
  for (let i = 0; i <= 48; i += 1) {
    const px = -4 + ((W + 8) * i) / 48;
    c.lineTo(px, line(px));
  }
  c.lineTo(W + 4, H + 90);
  c.closePath();
  c.clip();

  const sheet = c.createLinearGradient(0, Math.max(top, -H), 0, H);
  sheet.addColorStop(0, 'rgba(255,255,255,0.9)');
  sheet.addColorStop(0.3, 'rgba(244,242,235,0.7)');
  sheet.addColorStop(1, 'rgba(178,176,167,0.5)');
  c.fillStyle = sheet;
  c.fillRect(0, top - 90, W, H - top + 180);

  // Water that went into the sheet is still in it: droplets suspended in the
  // glass, travelling down with it. Without them the handoff would read as the
  // burst being switched off and a grey panel switched on.
  for (let i = 0; i < SPRAY.length; i += 3) {
    const d = SPRAY[i];
    const dx = (0.08 + 0.84 * ((Math.cos(d.a) + 1) / 2)) * W;
    const dy = (0.05 + 0.9 * ((Math.sin(d.a * 1.7) + 1) / 2)) * H + ((Math.sin(d.wob) + 1) / 2) * 40;
    const sz = 2 + d.sz * 46;
    const py = dy + fall * 90;
    if (py < top + sz || py > H + sz) continue;
    const gr = c.createRadialGradient(dx - sz * 0.3, py - sz * 0.3, 0, dx, py, sz);
    gr.addColorStop(0, 'rgba(255,255,255,0.7)');
    gr.addColorStop(0.6, 'rgba(236,233,225,0.32)');
    gr.addColorStop(1, 'rgba(150,148,140,0.08)');
    c.fillStyle = gr;
    c.beginPath();
    c.arc(dx, py, sz, 0, TAU);
    c.fill();
  }

  // The same caustic net, now travelling down with the sheet.
  for (let i = 0; i < 7; i += 1) {
    c.strokeStyle = `rgba(255,255,255,${0.12 + 0.07 * Math.sin(now / 480 + i)})`;
    c.lineWidth = 2;
    c.beginPath();
    const band0 = top + (H - top) * (i / 7);
    for (let px = 0; px <= W; px += W / 24) {
      const py = band0 + Math.sin(px / (W / 5) + now / 560 + i) * 14;
      if (px === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();
  }
  c.restore();

  // Beads: they appear on the glass the moment the waterline uncovers them,
  // then run, then go. This is the seam — the hero is not "behind" a sheet any
  // more, it is the pane the last of the water is still on.
  for (const b of BEADS) {
    const by = b.y * H;
    const age = band(top - by, 4, 130);
    if (age <= 0 || age >= 1) continue;
    const run = out(age) * b.run;
    const px = b.x * W;
    const py = by + run;
    if (py > top - 5) continue;
    const alpha = (1 - age) * 0.9;
    const sz = b.s * (1 - age * 0.3);
    c.globalAlpha = alpha;
    if (b.tail && run > 6) {
      c.strokeStyle = 'rgba(250,248,241,0.55)';
      c.lineWidth = Math.max(1, sz * 0.5);
      c.beginPath();
      c.moveTo(px, py - run * 0.9);
      c.lineTo(px, py - sz * 0.4);
      c.stroke();
    }
    const gr = c.createRadialGradient(px - sz * 0.35, py - sz * 0.35, 0, px, py, sz);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.5, 'rgba(232,229,221,0.6)');
    gr.addColorStop(1, 'rgba(150,148,140,0.12)');
    c.fillStyle = gr;
    c.beginPath();
    c.ellipse(px, py, sz * 0.8, sz, 0, 0, TAU);
    c.fill();
  }
  c.globalAlpha = 1;

  // The meniscus itself: a bright lip of water, hanging where it is still
  // heavy, thinning where the glass is winning.
  c.lineWidth = 2.6;
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.beginPath();
  for (let i = 0; i <= 48; i += 1) {
    const px = -4 + ((W + 8) * i) / 48;
    if (i === 0) c.moveTo(px, line(px));
    else c.lineTo(px, line(px));
  }
  c.stroke();
  c.lineWidth = 1;
  c.strokeStyle = 'rgba(24,24,22,0.28)';
  c.beginPath();
  for (let i = 0; i <= 48; i += 1) {
    const px = -4 + ((W + 8) * i) / 48;
    const py = line(px) + 3;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.stroke();

  // Water still hanging on the lip: it lets go one thread at a time.
  for (let i = 0; i < 22; i += 1) {
    const px = ((i + 0.5) / 22) * W;
    const py = line(px);
    const hold = 0.5 + 0.5 * Math.sin(now / 420 + i * 2.1);
    const sz = 2.4 + hold * 4.4;
    const tail = (8 + hold * 26) * (1 - band(drain, 0.7, 1));
    c.globalAlpha = (0.35 + hold * 0.5) * (1 - band(drain, 0.75, 1));
    const gr = c.createRadialGradient(px - sz * 0.3, py - sz * 0.2, 0, px, py, sz * 1.1);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(1, 'rgba(190,188,180,0.25)');
    c.fillStyle = gr;
    c.beginPath();
    c.ellipse(px, py + sz * 0.4, sz * 0.7, sz, 0, 0, TAU);
    c.fill();
    if (tail > 2) {
      c.fillStyle = 'rgba(248,246,240,0.5)';
      c.beginPath();
      c.moveTo(px - sz * 0.24, py + sz * 0.2);
      c.lineTo(px, py - tail);
      c.lineTo(px + sz * 0.24, py + sz * 0.2);
      c.closePath();
      c.fill();
    }
  }
  c.globalAlpha = 1;
};
/* ── The devour ────────────────────────────────────────────────────────── */

/** The half-angle of the mouth the logo already has. */
const MOUTH_LOGO = 45;
/** How much further the jaw opens when it is working. */
const JAW = 34;
/**
 * The radius the mouth is cut to, in letter units. The C's own parts reach
 * 101; anything past that cuts clean through the mark and nothing else — the
 * cut is a CLIP, so it can never paint anything, least of all black.
 */
const CUT_R = 168;

/**
 * The C, drawn from its own parts with the mouth cut clean out of it.
 *
 * `mouth` is the half-angle of what is MISSING: 45 is the logo's own cut, and
 * anything above that is the jaw working. The cut is a real hole — the plate,
 * or the water, shows through it — and never black paint laid over the mark.
 *
 * Painting the wedge black is what left a black shard hanging in the C's
 * mouth: the wedge was wider than the letter, so it spilled past the artwork
 * and stamped a dark pie-slice across the plate (and across the glow behind
 * it) every time the jaw opened. Clipping to "everything except the wedge" is
 * one even-odd path, needs no offscreen surface, and can only ever remove ink
 * from the letter itself.
 */
const drawC = (
  c: CanvasRenderingContext2D, shapes: Shapes,
  x: number, y: number, scale: number, rot: number,
  fill: string, mouth: number, alpha: number,
) => {
  if (alpha <= 0.004) return;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(scale, scale);
  c.globalAlpha = alpha;

  c.beginPath();
  c.rect(-CUT_R, -CUT_R, CUT_R * 2, CUT_R * 2);
  c.moveTo(0, 0);
  c.arc(0, 0, CUT_R, -mouth * RAD, mouth * RAD);
  c.closePath();
  c.clip('evenodd');

  c.fillStyle = fill;
  shapes.parts[0].forEach((p) => c.fill(p));
  c.restore();
};

/**
 * Where the C is, and where the other three letters fall, at any point of the
 * devour.
 *
 * The run is ONE straight corridor across the word, walked at a constant pace
 * — the way a Pac-Man walks a corridor. It does not crawl from letter to
 * letter, it does not bank into the turn, and it never changes size on the
 * move: it reaches the end of the corridor, flips on the spot, and comes back
 * along the same line to the middle of the screen.
 *
 * The letters go down where the mouth actually arrives (`eats` is derived
 * from the same geometry that moves the C), so the bite and the letter can
 * never drift apart — which is what left letters vanishing before they were
 * touched.
 */
const runOf = (L: Layout, W: number) => {
  const base = L.logo;
  const C_R = 101 * base;
  const at = (i: number) => L.cx + CHOP[i].x * base;
  const startX = at(0);
  // The wall it turns at: past the P by enough for the whole mark to clear it
  // (a narrow phone leaves barely a mark's width between the P and the edge,
  // and the turn used to land on the last bite), and never so far that the
  // body is more than a nose off the screen.
  const turnX = Math.min(Math.max(W - C_R * 1.25, at(3) + C_R * 1.35), W - C_R * 0.5);
  const span = Math.max(1, turnX - startX);
  return {
    startX,
    turnX,
    /** 0..1 of the devour at which each of the other three letters goes down. */
    eats: [1, 2, 3].map((i) => (RUN_END * (at(i) - startX)) / span),
  };
};

/**
 * One frame of the C eating the word.
 *
 * `u` runs 0 → 1 across `T.devour`. The C runs the corridor at the same size
 * from end to end, jaw working, taking H, O and P as the mouth reaches them;
 * at the wall it flips on the spot and comes back to the dead centre of the
 * screen, still at the same size. Only once it is parked — eating over — does
 * it swell, charging from bone to lime with every letter it has had, and the
 * water inside it bursts.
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
  const run = runOf(L, W);

  // One corridor, walked out and walked back — a straight line, at one pace,
  // at one size.
  const x = u <= RUN_END
    ? mix(run.startX, run.turnX, u / RUN_END)
    : mix(run.turnX, homeX, band(u, RUN_END, 1));
  const y = homeY;
  // The whole mark is symmetric under a half turn, so facing the other way is
  // simply a rotation of the mouth: the body never flips or distorts.
  const dir = u <= RUN_END ? 0 : Math.PI;

  // The swell is the only change of scale in the devour, and it happens
  // standing still in the middle once the eating is done.
  const grow = inOut(band(u, 0.88, 1));
  const endScale = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  const scale = mix(base, endScale, grow);

  // The jaw works all the way along the corridor, is flung open as the mouth
  // arrives at a letter, and SNAPS SHUT on it — the chomp is the bite. Then it
  // closes to the logo's own cut as the mark settles, so the frame the water
  // bursts from is the logo itself.
  let jaw = JAW * (0.5 + 0.5 * Math.cos(now / 90));
  for (const e of run.eats) {
    const open = inOut(band(u, e - 0.17, e - 0.07));
    const shut = inOut(band(u, e - 0.028, e + 0.014));
    jaw = Math.max(jaw, JAW * open * (1 - shut));
  }
  for (const e of run.eats) {
    // Never open at the instant of the bite, whatever the free-running jaw
    // was doing: the letter has to go between the jaws, not through them.
    jaw = Math.min(jaw, JAW * (1 - Math.min(1, Math.abs(u - e) / 0.014)));
  }
  // Home at rest on the first frame (so it leaves the assembled wordmark
  // looking exactly as it stood), home again at the end.
  const mouth = MOUTH_LOGO + jaw * inOut(band(u, 0, 0.045)) * (1 - inOut(band(u, 0.94, 1)));

  // Charged by what it has swallowed, completed by the swell at the centre.
  const eaten = run.eats.filter((e) => u >= e).length;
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

  // The three letters stand their ground at FULL size until the mouth is on
  // them — no shrinking back the moment the C opens, no bracing wobble as it
  // comes — and are then drawn into the jaw in the tenth of a second it snaps
  // shut. The C's body is already over them by then, so all the eye sees is
  // the mouth take the letter and close on it.
  CHOP.forEach((_, i) => {
    if (i === 0) return;
    const e = run.eats[i - 1];
    // Drawn down to half size as the mouth opens onto it — a letter smaller
    // than the mouth, so the jaw can actually close around it — and then gone
    // in the tenth of a second the jaw snaps shut.
    const drawn = 1 - 0.5 * inOut(band(u, e - 0.17, e - 0.02));
    const swallow = inOut(band(u, e - 0.03, e + 0.006));
    if (swallow >= 1) return;
    const keep = drawn * (1 - swallow);
    c.save();
    c.translate(L.cx + CHOP[i].x * base, homeY + CHOP[i].y * base);
    c.scale(keep, keep);
    c.globalAlpha = 1 - swallow;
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
  drawC(c, shapes, x, y, scale * aura, dir, css(body), mouth + 5, 0.16);
  drawC(c, shapes, x, y, scale, dir, css(body), mouth, 1);
  c.globalAlpha = 1;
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

/**
 * The hero's photograph and its rain pane: both in, or both given up on. The
 * water opens onto that photograph, and opening onto one that has not decoded
 * leaves a black hole where a face should be.
 */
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
  doneRef.current = onDone;
  const revealRef = useRef(onReveal);
  revealRef.current = onReveal;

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

    const cues: Array<[number, 'bolt' | 'unlock' | 'splash' | 'glass']> = [
      [T.bolt[0], 'bolt'],
      [T.join[0], 'unlock'],
      // The detonation, and the sheet closing over the frame.
      [T.water[0] + W_MORPH, 'splash'],
      [T.water[0] + W_SURGE, 'glass'],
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
        if (before <= T.water[0] && t > T.water[0] && waited < MAX_WAIT_MS && !heroReady()) {
          t = T.water[0];
          waited += dt;
        }
        if (cue < cues.length && t >= cues[cue][0]) {
          soundRef.current?.[cues[cue][1]]();
          cue += 1;
        }
        // Each letter going down is its own small event, on the same
        // geometry the canvas bites on — so the chomp lands with the jaws.
        const eats = runOf(layout as Layout, W).eats;
        if (chewed < eats.length && t >= T.devour[0] + eats[chewed] * (T.devour[1] - T.devour[0])) {
          soundRef.current?.chomp();
          chewed += 1;
        }
        const fadeChrome = String(1 - span(t, [T.devour[0], T.devour[0] + 500]));
        if (controlsRef.current) controlsRef.current.style.opacity = fadeChrome;
        if (readoutRef.current) readoutRef.current.style.opacity = fadeChrome;
        // The handoff is the frame the sheet closes over the viewport: the
        // hero's rain pane is already decoded underneath, and the water that
        // has just filled the screen starts draining off it on the next frame.
        if (!revealed && t >= T.water[0] + W_SURGE) {
          revealed = true;
          revealRef.current();
        }
        // Past the bottom edge. Not a fade and not a transition: the canvas is
        // removed on this frame, so the very next pointer move is already
        // wiping the hero's glass.
        if (t >= T.water[0] + W_DRAIN) {
          if (!revealed) { revealed = true; revealRef.current(); }
          cancelAnimationFrame(raf);
          doneRef.current();
          return;
        }
      }

      const box = layout as Layout;
      if (t >= T.water[0]) {
        drawWater(c, shapes, W, H, dpr, now, t - T.water[0]);
      } else if (t >= T.devour[0]) {
        drawDevour(c, shapes, box, W, H, dpr, now, span(t, T.devour));
      } else {
        drawVault(c, shapes, v, box, W, H, dpr, now, t, out(enter), guide * out(enter));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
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
