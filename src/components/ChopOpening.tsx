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
 * assembles. devour: the C eats the word and takes the centre. splash →
 * glass: the water goes everywhere, then draws back onto the pane.
 */
const T = {
  bolt: [80, 520],
  join: [430, 1250],
  lime: [1000, 1420],
  tagline: [1300, 1680],
  devour: [1700, 4600],
  splash: [4600, 5780],
  glass: [5780, 6940],
} as const;

/** The C reaches the end of the corridor here and flips for the centre. */
const RUN_END = 0.62;

/** Where the sheet has drawn back far enough to show the glass — the
 *  homepage is let in here, while the water is still running off the edges. */
const REVEAL_AT = 0.52;
/** Where it has cleared the corners: the overlay itself can go. */
const CLEAR_AT = 0.8;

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
const C_UNIT_H = 210;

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

/**
 * Beads of rain riding ON the sheet.
 *
 * The hero's window is beaded with rain; the water that bursts out of the C
 * is that same glass, so the sheet wears the same beads. They are what makes
 * the burst read as wet glass rather than as a grey wash, and they tie the
 * splash to the pane the homepage opens behind.
 */
const BEADS: Array<{ a: number; d: number; s: number }> = (() => {
  let s = 0x7f4a7c15;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 54 }, () => ({
    a: rnd() * TAU,
    d: 0.14 + Math.pow(rnd(), 0.6) * 0.82,
    s: 0.006 + Math.pow(rnd(), 1.7) * 0.03,
  }));
})();

/** Droplets left clinging to the pane as the sheet draws back. */
const CLING: Array<{ a: number; d: number; sz: number; drop: number }> = (() => {
  let s = 0x6ac24e17;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: 54 }, () => ({
    a: rnd() * TAU,
    d: 0.12 + Math.pow(rnd(), 0.75) * 0.95,
    sz: 2.5 + Math.pow(rnd(), 2) * 9,
    drop: rnd() * 46,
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

/** A torn circle — water has no perfect edge. */
const wavy = (
  c: CanvasRenderingContext2D, x: number, y: number, r: number,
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

/**
 * Clear water, not blue water.
 *
 * The splash is the SAME water that is waiting on the hero's window: warm
 * bone highlights over graphite, which is the palette of the rained-on pane
 * the homepage opens behind (public/images/hero-rain-pane-*.webp). It used to
 * be blue — the reflex — and no amount of foam could stop it reading as paint
 * on a black plate, in a palette the rest of the site never uses. Water has no
 * colour of its own; what gives it a body is the light it throws and what it
 * refracts, so the sheet is drawn as a pale glass with the plate bent through
 * it, and the hue is the pane's own.
 */
const WATER_TOP = 'rgba(247,244,237,0.92)';
const WATER_MID = 'rgba(233,228,217,0.62)';
const WATER_DEEP = 'rgba(203,198,188,0.46)';
const WATER_FLOOR = 'rgba(120,117,110,0.52)';

/** One offscreen sheet, so the thinning film can be composited as one body. */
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

/**
 * The burst, then the recession.
 *
 * The film is drawn onto its own surface so it can thin and tear the way a
 * real sheet does, then composited over the plate — with the plate refracted
 * back through it, smeared, which is what sells water as water rather than as
 * paint. During the recession there is no plate at all: the hole in the film
 * is the homepage showing through, and it leaves droplets clinging to the
 * glass behind it.
 */
const drawWater = (
  c: CanvasRenderingContext2D, W: number, H: number, dpr: number, now: number,
  w: number, g: number, under: (() => void) | null,
  refract: ((c2: CanvasRenderingContext2D) => void) | null,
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
    gr.addColorStop(0.3, 'rgba(240,236,226,0.74)');
    gr.addColorStop(0.62, WATER_MID);
    gr.addColorStop(0.86, WATER_DEEP);
    gr.addColorStop(1, WATER_FLOOR);
    return gr;
  };

  if (g <= 0) {
    // The plate, and the C still standing on it: without that underlay the
    // single frame between the devour and the burst would be an empty plate.
    if (under) under();
    else { c.fillStyle = '#000000'; c.fillRect(0, 0, W, H); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;

    const r = reach * Math.pow(band(w, 0, 0.55), 0.75);
    const fade = 1 - band(w, 0.74, 1);
    const thin = mix(0.42, 1, band(w, 0, 0.4));

    if (film && sctx && r > 2) {
      /* --- the film, on its own surface --- */
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.globalCompositeOperation = 'source-over';
      sctx.clearRect(0, 0, W, H);
      sctx.globalAlpha = thin;
      sctx.fillStyle = grad(sctx);
      sctx.beginPath();
      wavy(sctx, x, y, r, phase, 0.11, mix(0.2, 1, band(w, 0, 0.5)));
      sctx.fill();

      // The beads, riding the sheet and clipped to it.
      if (r > 60) {
        sctx.save();
        sctx.beginPath();
        wavy(sctx, x, y, r * 0.98, phase, 0.11, mix(0.2, 1, band(w, 0, 0.5)));
        sctx.clip();
        for (const b of BEADS) {
          const bs = Math.max(1.6, r * b.s);
          const bx = x + Math.cos(b.a) * r * b.d;
          const by = y + Math.sin(b.a) * r * b.d;
          const bg = sctx.createRadialGradient(bx - bs * 0.35, by - bs * 0.35, 0, bx, by, bs);
          // A bead, not a bokeh: a bright core, a wet body and a darker
          // rim, which is what makes a droplet read at any size.
          bg.addColorStop(0, 'rgba(255,255,255,0.9)');
          bg.addColorStop(0.5, 'rgba(250,247,240,0.5)');
          bg.addColorStop(0.84, 'rgba(126,123,116,0.3)');
          bg.addColorStop(1, 'rgba(126,123,116,0)');
          sctx.globalAlpha = 0.75 * fade;
          sctx.fillStyle = bg;
          sctx.beginPath();
          sctx.ellipse(bx, by, bs * 0.9, bs, b.a, 0, TAU);
          sctx.fill();
        }
        sctx.restore();
        sctx.globalAlpha = thin;
      }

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
      sctx.fillStyle = WATER_TOP;
      sctx.beginPath();
      wavy(sctx, x, y, r * 0.84, phase * 1.3 + 1.1, 0.16, mix(0, 0.7, band(w, 0.1, 0.6)));
      sctx.fill();

      c.drawImage(film.cv, 0, 0, W, H);

      // The plate bent through the film: a smeared, magnified copy of what is
      // behind it, which is the single strongest cue that this is water.
      if (refract) {
        const k = 1 - band(w, 0.35, 0.75);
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
    c.globalAlpha = 1;
    return;
  }

  /* --- The recession: the film is the whole screen, and the homepage is the
         hole opening in the middle of it. --- */
  const hole = reach * inOut(g);
  if (film && sctx) {
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, W, H);
    sctx.globalAlpha = mix(1, 0.9, g);
    sctx.fillStyle = grad(sctx);
    sctx.beginPath();
    sctx.rect(0, 0, W, H);
    if (hole > 2) wavy(sctx, x, y, hole, phase, 0.13, mix(1, 0.35, g));
    sctx.fill('evenodd');

    if (hole > 2) {
      // The torn edge of the retreating film.
      sctx.globalAlpha = 0.55 * (1 - g * 0.55);
      sctx.strokeStyle = '#ffffff';
      sctx.lineCap = 'round';
      sctx.lineWidth = Math.max(2, hole * 0.022);
      sctx.setLineDash([hole * 0.07, hole * 0.05]);
      sctx.beginPath();
      wavy(sctx, x, y, hole, phase, 0.13, mix(1, 0.35, g));
      sctx.stroke();
      sctx.setLineDash([]);
      sctx.globalAlpha = 0.14 * (1 - g);
      sctx.fillStyle = WATER_TOP;
      sctx.beginPath();
      wavy(sctx, x, y, hole * 1.09, phase * 1.4 + 2, 0.15, mix(1, 0.3, g));
      sctx.fill();
    }
    c.drawImage(film.cv, 0, 0, W, H);
  } else {
    c.globalAlpha = mix(1, 0.9, g);
    c.fillStyle = grad(c);
    c.beginPath();
    c.rect(0, 0, W, H);
    if (hole > 2) wavy(c, x, y, hole, phase, 0.13, mix(1, 0.35, g));
    c.fill('evenodd');
  }
  c.globalAlpha = 1;

  // What the water leaves behind on the glass: droplets that appear as the
  // tear passes them, hang for a beat, then run and fade into the rain that
  // is already there. This is the seam between the splash and the pane.
  const cleared = inOut(g) * reach;
  for (const d of CLING) {
    const px = x + Math.cos(d.a) * d.d * reach;
    const py = y + Math.sin(d.a) * d.d * reach;
    if (px < -30 || px > W + 30 || py < -30 || py > H + 30) continue;
    const past = cleared - d.d * reach;
    if (past <= 0) continue;
    const age = band(past, 0, 420);
    if (age >= 1) continue;
    const alpha = (1 - age) * 0.85;
    const sz = d.sz * (1 - age * 0.35);
    const run = out(band(past, 40, 420)) * d.drop;
    c.globalAlpha = alpha;
    const gr = c.createRadialGradient(px - sz * 0.3, py - run - sz * 0.3, 0, px, py + run, sz);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.45, 'rgba(234,231,222,0.55)');
    gr.addColorStop(1, 'rgba(150,148,140,0.14)');
    c.fillStyle = gr;
    c.beginPath();
    c.ellipse(px, py + run, sz * 0.78, sz, 0, 0, TAU);
    c.fill();
    // The tail it leaves running down.
    if (run > 2) {
      c.globalAlpha = alpha * 0.5;
      c.strokeStyle = 'rgba(242,239,231,0.8)';
      c.lineWidth = Math.max(1, sz * 0.34);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px, py + run);
      c.stroke();
    }
  }

  // The last of the spray, falling back.
  c.globalAlpha = 1;
  c.fillStyle = '#ffffff';
  const spray = band(g, 0, 0.4);
  if (spray < 1) {
    for (const d of DROPS) {
      const k = band(g, 0, 0.45);
      c.globalAlpha = 0.45 * (1 - k) * (1 - d.lag);
      c.beginPath();
      c.ellipse(x + Math.cos(d.a) * reach * d.sp, y + Math.sin(d.a) * reach * d.sp,
        d.sz * (1 + k * 2), d.sz * 0.6, d.a + d.spin, 0, TAU);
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

/** The C as it stands at the end of the devour — what the film refracts. */
const drawFinalC = (c: CanvasRenderingContext2D, shapes: Shapes, W: number, H: number) => {
  const end = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  // Facing the way it came in, mouth home at the logo's own cut: the last
  // frame of the devour, exactly, so the burst has nothing to snap to.
  drawC(c, shapes, W / 2, H / 2, end, Math.PI, css(CHOP_LIME), MOUTH_LOGO, 1);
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
      [T.splash[0] + 40, 'splash'],
      [T.glass[0], 'glass'],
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
        if (before <= T.splash[0] && t > T.splash[0] && waited < MAX_WAIT_MS && !heroReady()) {
          t = T.splash[0];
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
        // Two moments, because they are two different things. The homepage
        // is let in while the sheet is still running off the edges, so the
        // headline rises through the water rather than after it. The overlay
        // goes once the sheet has cleared the corners.
        if (!revealed && t >= mix(T.glass[0], T.glass[1], REVEAL_AT)) {
          revealed = true;
          revealRef.current();
        }
        if (t >= mix(T.glass[0], T.glass[1], CLEAR_AT)) { cancelAnimationFrame(raf); doneRef.current(); return; }
      }

      const box = layout as Layout;
      if (t >= T.splash[0]) {
        drawWater(c, W, H, dpr, now, span(t, T.splash), span(t, T.glass),
          () => drawDevour(c, shapes, box, W, H, dpr, now, 1),
          () => drawFinalC(c, shapes, W, H));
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
