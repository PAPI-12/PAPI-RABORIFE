import React, { useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../hooks/useScrollLock';
import { CHOP, CHOP_BONE, CHOP_LIME, CHOP_O_RADIUS, CHOP_TAGLINE } from './chopLogo';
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
 * When P lands the letters close up into the wordmark — solid, sealed, no
 * cuts through any of them. Then the C wakes, and the other three stand their
 * ground as it opens its mouth: it runs the length of the word eating them, H
 * then O then P, charging from bone to lime as it goes, and carries straight
 * on out through the right wall. It never comes back to the middle. The room
 * it leaves behind is empty, the water comes up into it, and the homepage is
 * behind that: the rain, wet, waiting to be wiped.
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
  chop: [1230, 1620],
  tagline: [1300, 1680],
  devour: [1700, 4600],
  water: [4600, 12800],
} as const;

/** The C reaches the end of the corridor here and flips for the centre. */
const RUN_END = 0.62;

/* ── Dial geometry, in dial-local units ─────────────────────────────────── */

const RING_R = 146;
/** Wide enough to bridge the cuts in the glyphs, in logo units. */
const SEAM_SEAL = 13;

/** The letter sits inside the engraved scale with room to breathe — and, since
 *  the plate around it is now busy down to its rim, large enough to be the
 *  thing the eye lands on first. */
const DIAL_LETTER = 0.5;
const BEZEL_OUT = 140;
const BEZEL_IN = 124;
const FACE_R = 122;
const PROGRESS_R = 150;
const SWEEP_R = 118;
const PITCH = 318;

/* The detail rings, in dial-local units. A dial is read at three depths now:
   the bezel that never moves, the scale that turns, and the light on top. */
/** Half the side of a cached layer: the bezel and the scale are painted into
 *  offscreen canvases at the size they are drawn at, and blitted. */
const DIAL_EXT = 156;
/** Ticks in the fixed outer ring. */
const DIAL_FINE = 120;
/** Engraved marks on the turning scale. */
const DIAL_MARKS = 72;
/** Where the micro-type runs round the plate. */
const DIAL_TYPE_R = 128.5;
/** The plate's own legend. Repeated whole, so the ring closes on a full stop
 *  rather than in the middle of a word — and only twice, because the type is
 *  set large enough to actually be read at a glance. */
const DIAL_TYPE = 'CHOP · VAULT No 0158 · CRAFTING AWESOMENESS SINCE 2015 · ';
const DIAL_TYPE_ROUNDS = 2;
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
 * THE CREATIVE HOUSE OF PAPI, over the dials — and the acronym inside it.
 *
 * The words ARE the letters: CREATIVE is the C, HOUSE is the H, OF is the O,
 * PAPI is the P. So each word lights on its own the moment its letter lands —
 * bone to lime, and (on the second line) cut-out to solid — and that one
 * word's glyphs fall in again while the rest of the name sits still. "THE"
 * belongs to none of them, so it stays bone for good, which is what makes the
 * other four read as a combination being spelled out.
 *
 * The colour lives on the word, which is never re-mounted, so it *transitions*;
 * the glyphs live inside it and are keyed on the word's state, so they replay
 * the cascade. Nothing here animates as a whole name.
 */
const VAULT_WORDS = [
  { text: 'THE', letter: -1 },
  { text: 'CREATIVE', letter: 0 },
  { text: 'HOUSE', letter: 1 },
  { text: 'OF', letter: 2 },
  { text: 'PAPI', letter: 3 },
] as const;

const VaultWord = ({ step }: { step: number }) => (
  <h2 className="chop-house" data-step={step} aria-label="The creative house of Papi">
    {([[0, 2], [2, 5]] as const).map(([from, to], line) => (
      <span key={line} className={`chop-house-${line ? 'line' : 'solid'}`} aria-hidden>
        {VAULT_WORDS.slice(from, to).map((word, j) => {
          const live = word.letter >= 0 && step > word.letter;
          return (
            <React.Fragment key={word.text}>
              {j > 0 && ' '}
              <span className={`chop-word${live ? ' chop-word-live' : ''}`}>
                <span key={live ? 'live' : 'wait'} className="chop-word-gain">
                  {[...word.text].map((ch, i) => (
                    <span key={i} className="chop-char" style={{ '--i': i } as React.CSSProperties}>
                      {ch}
                    </span>
                  ))}
                </span>
              </span>
            </React.Fragment>
          );
        })}
      </span>
    ))}
  </h2>
);

/* ── The two painted layers ───────────────────────────────────────────────
 *
 * A dial is drawn from three layers. Two of them never change: the bezel (the
 * ring of a hundred and twenty ticks, the micro-type running round the plate,
 * the four cardinal marks) and the scale that turns with the letter (seventy-
 * two engraved marks, the degree drum, a hairline floor). The third — the
 * bloom, the index, the light that says where the dial is in the combination —
 * is drawn live, because that is the layer that breathes.
 *
 * The first two are text and teeth: sixty glyphs and two hundred strokes a
 * dial, four dials, sixty frames a second. So each is painted once into an
 * offscreen canvas at the size it is actually drawn at and then blitted, and a
 * resize repaints them. Where there is no offscreen canvas to be had, the same
 * two functions paint straight onto the dial every frame instead — the drawing
 * is identical either way, only the cost differs.
 */
type DialLayers = { key: string; bezel: HTMLCanvasElement | null; scale: HTMLCanvasElement | null };
let dialLayers: DialLayers | null = null;

const boneAt = (a: number) => `rgba(245,243,238,${a})`;

/** Paints one layer into its own canvas, centred, in dial-local units. */
const dialLayer = (px: number, paint: (c: CanvasRenderingContext2D, a: number) => void) => {
  try {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(DIAL_EXT * 2 * px));
    cv.height = cv.width;
    const g = cv.getContext('2d');
    if (!g) return null;
    g.setTransform(px, 0, 0, px, DIAL_EXT * px, DIAL_EXT * px);
    paint(g, 1);
    return cv;
  } catch {
    return null;
  }
};

/** The bezel: fixed, and read at every angle. */
const paintBezel = (c: CanvasRenderingContext2D, a: number) => {
  // The graticule. Every tenth long, the way a vernier is cut: the long ones
  // can be counted at a glance and the short ones are what catch the light
  // when the plate behind them turns.
  c.lineCap = 'butt';
  for (let k = 0; k < DIAL_FINE; k += 1) {
    const long = k % 10 === 0;
    const ang = (k / DIAL_FINE) * TAU;
    const sn = Math.sin(ang), co = Math.cos(ang);
    c.globalAlpha = a * (long ? 0.72 : 0.32);
    c.strokeStyle = boneAt(0.95);
    c.lineWidth = long ? 1.35 : 0.85;
    c.beginPath();
    c.moveTo(sn * BEZEL_OUT, -co * BEZEL_OUT);
    c.lineTo(sn * (long ? 133 : 137), -co * (long ? 133 : 137));
    c.stroke();
  }

  // The legend, cut into the plate one glyph at a time, each on its own
  // tangent. Three whole rounds, so it closes on its own full stop.
  const ring = DIAL_TYPE.repeat(DIAL_TYPE_ROUNDS);
  c.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = boneAt(0.95);
  c.globalAlpha = a * 0.62;
  for (let i = 0; i < ring.length; i += 1) {
    const ang = (i / ring.length) * TAU - Math.PI / 2;
    c.save();
    c.rotate(ang + Math.PI / 2);
    c.fillText(ring[i], 0, -DIAL_TYPE_R);
    c.restore();
  }

  // Four cardinal marks, outside the ring: the corners of the frame the dial
  // is measured in.
  c.globalAlpha = a * 0.75;
  c.strokeStyle = boneAt(0.95);
  c.lineWidth = 1.2;
  for (let k = 0; k < 4; k += 1) {
    const ang = (k / 4) * TAU - Math.PI / 2;
    const sn = Math.sin(ang), co = Math.cos(ang);
    c.beginPath();
    c.moveTo(sn * 143, -co * 143);
    c.lineTo(sn * 149, -co * 149);
    c.stroke();
  }
};

/** The scale: seventy-two teeth and the degree drum, turning with the letter. */
const paintScale = (c: CanvasRenderingContext2D, a: number) => {
  c.lineCap = 'butt';
  for (let k = 0; k < DIAL_MARKS; k += 1) {
    const sixth = k % 6 === 0;
    const third = k % 3 === 0;
    const ang = (k / DIAL_MARKS) * TAU;
    const sn = Math.sin(ang), co = Math.cos(ang);
    const inner = sixth ? 106 : third ? 112 : 116;
    c.globalAlpha = a * (sixth ? 0.66 : third ? 0.44 : 0.24);
    c.strokeStyle = boneAt(0.95);
    c.lineWidth = sixth ? 1.4 : 0.95;
    c.beginPath();
    c.moveTo(sn * FACE_R, -co * FACE_R);
    c.lineTo(sn * inner, -co * inner);
    c.stroke();
  }

  // The degree drum: the number under the index is the number the readout
  // beneath the dial is showing, to the degree.
  c.font = '600 8px ui-monospace, SFMono-Regular, Menlo, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = boneAt(0.92);
  for (let k = 0; k < 12; k += 1) {
    const ang = (k / 12) * TAU - Math.PI / 2;
    c.save();
    c.rotate(ang + Math.PI / 2);
    c.globalAlpha = a * 0.7;
    c.fillText(String(k * 30).padStart(3, '0'), 0, -102);
    c.restore();
  }

  // A hairline under the drum, so the scale has a floor to sit on.
  c.globalAlpha = a * 0.36;
  c.strokeStyle = boneAt(0.9);
  c.lineWidth = 0.9;
  c.beginPath();
  c.arc(0, 0, 92, 0, TAU);
  c.stroke();
};

/**
 * One dial, as light rather than as machinery, drawn round a technical plate.
 *
 * The plate is real: a fixed bezel with a graticule of a hundred and twenty
 * ticks (every tenth long, the way a vernier is cut), the plate's legend set
 * round it one glyph at a time, a cardinal mark at each quarter; and turning
 * inside it, seventy-two engraved marks, a degree drum whose value under the
 * index is exactly the number the readout beneath the dial is showing, a
 * hairline floor, and a gauge of two arcs cut the way a depth gauge is cut.
 *
 * The reference the opening answers to is soft: a lit point, a halo round it,
 * one hairline circle, and a great deal of black. So a dial here is a bloom
 * standing in the room, a ring drawn with a single hairline, a scale that turns
 * with the letter — every mark the same weight, no bevels and no screws. The
 * one thing actually lit is the index: a white point inside a thin halo at
 * twelve o'clock, the circle-and-ring of the reference, where a fingertip
 * would rest.
 *
 * The state is carried by light, not by ornament: a locked dial keeps its point
 * lime and steady, the dial that is due breathes, the ones still waiting are
 * dim.
 */
const drawDialFace = (
  c: CanvasRenderingContext2D, d: Dial, alpha: number, active: boolean, locked: boolean, now: number,
) => {
  if (alpha <= 0.01) return;
  const lime = css(CHOP_LIME);
  const bone = 'rgba(245,243,238,';
  const glow = locked ? 0.62 : active ? 1 : 0.42;
  const pulse = 0.5 + 0.5 * Math.sin(now / 430);

  /* The bloom: light in the air around the dial, not paint on it. */
  c.save();
  c.globalAlpha = alpha;
  const bloom = c.createRadialGradient(0, 0, FACE_R * 0.08, 0, 0, BEZEL_OUT * 1.7);
  bloom.addColorStop(0, `rgba(255,255,255,${0.13 * glow})`);
  bloom.addColorStop(0.3, `rgba(255,255,255,${0.05 * glow})`);
  bloom.addColorStop(0.66, 'rgba(255,255,255,0.014)');
  bloom.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = bloom;
  c.beginPath();
  c.arc(0, 0, BEZEL_OUT * 1.7, 0, TAU);
  c.fill();
  c.restore();

  /* Two hairlines. The circle is the whole shape; there is nothing behind it. */
  c.save();
  c.globalAlpha = alpha * (0.46 + 0.42 * glow);
  c.strokeStyle = locked ? lime : bone + '0.92)';
  c.lineWidth = 1;
  c.beginPath();
  c.arc(0, 0, BEZEL_OUT, 0, TAU);
  c.stroke();
  c.globalAlpha = alpha * (0.3 + 0.34 * glow);
  c.beginPath();
  c.arc(0, 0, BEZEL_IN, 0, TAU);
  c.stroke();
  c.restore();

  /* The two painted layers. The bezel is fixed and is read at every angle; the
     scale turns with the letter, which is what makes the plate a *plate*. */
  const m = c.getTransform();
  const px = Math.hypot(m.a, m.b) || 1;
  const key = String(Math.round(px * 100));
  if (!dialLayers || dialLayers.key !== key) {
    dialLayers = {
      key,
      bezel: dialLayer(px, paintBezel),
      scale: dialLayer(px, paintScale),
    };
  }
  const dim = locked ? 0.72 : 1;
  c.save();
  if (dialLayers.bezel && dialLayers.scale) {
    c.globalAlpha = alpha * dim;
    c.drawImage(dialLayers.bezel, -DIAL_EXT, -DIAL_EXT, DIAL_EXT * 2, DIAL_EXT * 2);
    c.rotate(d.angle * RAD);
    c.drawImage(dialLayers.scale, -DIAL_EXT, -DIAL_EXT, DIAL_EXT * 2, DIAL_EXT * 2);
  } else {
    // No offscreen canvas: the same two layers, painted onto the dial itself.
    c.globalAlpha = 1;
    paintBezel(c, alpha * dim);
    c.rotate(d.angle * RAD);
    paintScale(c, alpha * dim);
  }
  c.restore();

  /* The gauge: two arcs of turned steel, one bright and one faint, cut the way
     a depth gauge is engraved. They turn with the plate, so a dial that is
     standing still still has a mass and a direction; when the letter is home
     the bright one goes lime and stops being decoration. */
  c.save();
  c.rotate(d.angle * RAD);
  c.lineCap = 'round';
  c.strokeStyle = locked ? lime : bone + '0.85)';
  c.globalAlpha = alpha * (locked ? 0.72 : 0.46);
  c.lineWidth = 2.9;
  c.beginPath();
  c.arc(0, 0, 82, -0.58, 0.58);
  c.stroke();
  c.globalAlpha = alpha * (locked ? 0.4 : 0.26);
  c.lineWidth = 1.2;
  c.beginPath();
  c.arc(0, 0, 78, 1.45, 3.55);
  c.stroke();
  c.lineCap = 'butt';
  c.restore();

  /* The point. In the reference a fingertip rests on a lit dot inside a thin
     ring — and the index of a dial is exactly that: the one place it is
     touched. So the light lives on the ring at twelve o'clock: white and
     steady when the letter is home, lime and breathing when it is due. */
  const lit = locked ? lime : active ? 'rgba(255,255,255,0.97)' : 'rgba(255,255,255,0.5)';
  const dotR = 4.6 + (active ? 1.4 : 0);
  const haloR = dotR * 2.5;
  c.save();
  c.globalAlpha = alpha;
  c.translate(0, -BEZEL_OUT);
  const pointFill = c.createRadialGradient(0, 0, dotR * 0.7, 0, 0, haloR);
  pointFill.addColorStop(0, `rgba(255,255,255,${active ? 0.3 : 0.16})`);
  pointFill.addColorStop(1, 'rgba(255,255,255,0.01)');
  c.fillStyle = pointFill;
  c.beginPath();
  c.arc(0, 0, haloR, 0, TAU);
  c.fill();
  c.strokeStyle = locked ? lime : bone + `${0.4 + 0.25 * glow})`;
  c.lineWidth = 1;
  c.beginPath();
  c.arc(0, 0, haloR, 0, TAU);
  c.stroke();
  c.shadowColor = locked ? lime : 'rgba(255,255,255,0.95)';
  c.shadowBlur = active ? 14 + 8 * pulse : 10;
  c.fillStyle = lit;
  c.beginPath();
  c.arc(0, 0, dotR, 0, TAU);
  c.fill();
  c.restore();

  /* The due dial breathes a lime ring inside its own hairline; a locked one
     holds that ring steady and quiet. */
  if (active || locked) {
    c.save();
    c.globalAlpha = alpha * (locked ? 0.32 : 0.18 + 0.42 * pulse);
    c.strokeStyle = lime;
    c.lineWidth = 1;
    c.beginPath();
    c.arc(0, 0, BEZEL_OUT - 6, 0, TAU);
    c.stroke();
    c.restore();
  }
};

/* ── The water ─────────────────────────────────────────────────────────── */

/**
 * Offsets from the frame the C locks into place, in ms. One timeline, and the
 * canvas is on screen for every frame of it — there is no fade in between and
 * none at the end.
 */
const W_LIQUID = 700;
const W_SURGE = 1500;
const W_DRAIN = 3600;

/* ── The footage ────────────────────────────────────────────────────────────
 * The water is filmed, and it is filmed twice.
 *
 * The delivered take was 1280 wide at ~10.6 Mb/s, and on any screen worth
 * looking at it was being upscaled by two or three times — which is exactly
 * what "the quality is very low" looks like: not a bad encode, a small one.
 * Both files here are that take re-mastered: denoised (the 10 Mb/s source is
 * full of mosquito noise that upscaling would have magnified), upscaled on a
 * lanczos kernel, then sharpened with a contrast-adaptive filter so the
 * edges come back without ringing, and encoded at CRF 17/18 with a slow
 * preset. No detail is invented — no upscaler can — but there is no longer a
 * 1280-wide film being stretched over a 3000-pixel canvas, and the blocking
 * and the halo round every droplet are gone.
 *
 * The file is now 1920×1056 (14.9 MB) at 12.3 Mb/s, from a 1280-wide source
 * at 10.6 — 2.4× the pixels and a fifth more bits, which is the honest ceiling
 * here. A 2560 encode was made and thrown away: past 1920 there is no detail
 * left to carry, only weight.
 *
 * `public/videos/hero-new.mp4` is the hero's own tank:
 * ten seconds behind the wet pane, the room flooding from the floor, breaking
 * over the frame, clearing, and landing on the wet-glass portrait. The opening
 * uses it as a camera would — the doors part onto a shot that was already
 * there — instead of painting water over a photograph.
 */
/** The tank fills the frame from the floor up, in water-phase milliseconds. */
const V_RISE = 820;
/** The clip is called for here, and runs a little ahead of real time. */
const V_PLAY = 200;
const V_RATE = 1.5;
/** The clip's own ten and a bit seconds, 6.7 on screen. */
const V_LEN = 10041 / V_RATE;
/** The shot has run out: the frame is the hero's own frame, and it holds. */
const V_HOLD = V_PLAY + V_LEN;
/** No tail. The shot is not held and never stops: it plays to its last frame,
 *  and the handover happens on the frame it ends on — so there is nothing to
 *  wait out and nothing to jump from. */
const V_GATE = 0;
/** The last of the shot dissolves into the hero underneath. The film is never
 *  held and never stopped: the dissolve runs over the last of it, so the frame
 *  the photograph takes over from is a frame the film was still playing. */
const V_FADE = 300;
/** The shot is done, and so is the opening. */
const V_END = V_HOLD + V_GATE;

/** Vertices around the C's own outline: the arc and the two jaws. */
const RIM_N = 64;
/** Columns of the shallow-water surface. */
const COLS = 96;
/** Droplets the body breaks into. */
const BLOBS = 160;
/** Water running down the glass: x, y, speed, width. */
const DRIPS = 34;
/** Splash thrown up by the pointer. */
const SPARKS = 96;

/**
 * Where the pointer is on the water, and how fast it is going. Filled in by
 * ChopOpening from pointermove/pointerdown on the canvas itself.
 */
export type WaterPointer = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  down: boolean;
  /** performance.now() of the last event, so a parked cursor leaves ripples. */
  seen: number;
};

const NO_POINTER: WaterPointer = { x: -1e5, y: -1e5, vx: 0, vy: 0, down: false, seen: -1e9 };

/**
 * The whole water state, kept across frames.
 *
 * Everything here is simulated rather than drawn from the clock: the rim is a
 * spring-coupled chain, the surface is a shallow-water heightfield, and the
 * droplets are real carriers that collide with the surface and pay it their
 * momentum. That is what makes the water answer the cursor — a function of the
 * clock can be watched, it cannot be touched.
 */
type Sim = {
  W: number;
  H: number;
  /** Rest outline of the C and the live rim, in css px. */
  rest: Float32Array;
  rim: Float32Array;
  rimV: Float32Array;
  /** Surface height per column (css px, y of the waterline) and its velocity. */
  h: Float32Array;
  hv: Float32Array;
  /** Where each column is trying to be, this frame: level + shape. */
  want: Float32Array;
  /** Droplets: x, y, vx, vy, r. */
  b: Float32Array;
  /** The runs down the glass: x, y, speed, width. */
  d: Float32Array;
  /** Seconds to the next run, and which one is being reused. */
  spawn: number;
  dnext: number;
  /** Pointer splash: x, y, vx, vy, life. */
  s: Float32Array;
  next: number;
  last: number;
  rnd: () => number;
};

let sim: Sim | null = null;

const rngOf = (seed: number) => {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};

/**
 * The C's outline, sampled: the arc of its own body, then the two jaws into
 * the apex. These are the 64 points the liquid body starts life as, taken from
 * the same numbers the devour ends on — the centre of the screen, CUT_R of
 * body radius, the mouth at MOUTH_LOGO facing left.
 */
const outline = (W: number, H: number) => {
  const scale = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  const R = BODY_R * scale;
  const cx = W / 2;
  const cy = H / 2;
  const mouth = MOUTH_LOGO * RAD;
  const arc = TAU - mouth * 2;
  const arcLen = R * arc;
  const total = arcLen + R * 2;
  const arcFrac = arcLen / total;
  const p = new Float32Array(RIM_N * 2);
  const a0 = Math.PI + mouth;
  for (let i = 0; i < RIM_N; i += 1) {
    const u = i / RIM_N;
    let x: number;
    let y: number;
    if (u < arcFrac) {
      const a = a0 + (u / arcFrac) * arc;
      x = cx + Math.cos(a) * R;
      y = cy + Math.sin(a) * R;
    } else {
      // Down one jaw to the apex and back up the other: the mouth.
      const e = (u - arcFrac) / (1 - arcFrac) * 2;
      const corner = (a: number) => [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
      const [bx, by] = corner(a0 + arc);
      const [ax, ay] = corner(a0);
      if (e < 1) {
        x = mix(bx, cx, e);
        y = mix(by, cy, e);
      } else {
        x = mix(cx, ax, e - 1);
        y = mix(cy, ay, e - 1);
      }
    }
    p[i * 2] = x;
    p[i * 2 + 1] = y;
  }
  return p;
};

const buildSim = (W: number, H: number): Sim => {
  const rest = outline(W, H);
  const rnd = rngOf(0x51ed270b);
  const scale = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  const R = BODY_R * scale;
  const cx = W / 2;
  const cy = H / 2;

  const b = new Float32Array(BLOBS * 5);
  for (let i = 0; i < BLOBS; i += 1) {
    const a = rnd() * TAU;
    const r = Math.sqrt(rnd()) * R * 0.85;
    const sp = (170 + rnd() * 520) * (0.5 + R / 420);
    b[i * 5] = cx + Math.cos(a) * r;
    b[i * 5 + 1] = cy + Math.sin(a) * r;
    b[i * 5 + 2] = Math.cos(a) * sp;
    b[i * 5 + 3] = Math.sin(a) * sp - 120;
    b[i * 5 + 4] = 2.4 + Math.pow(rnd(), 2) * 13;
  }

  return {
    W,
    H,
    rest,
    rim: Float32Array.from(rest),
    rimV: new Float32Array(RIM_N * 2),
    h: new Float32Array(COLS).fill(H + 60),
    hv: new Float32Array(COLS),
    want: new Float32Array(COLS),
    b,
    s: new Float32Array(SPARKS * 5),
    d: new Float32Array(DRIPS * 4),
    spawn: 0,
    dnext: 0,
    next: 0,
    last: -1,
    rnd,
  };
};

/* ── Paths ─────────────────────────────────────────────────────────────── */

/**
 * A Catmull-Rom run through the points as cubic béziers — closed for the
 * liquid body, open for the waterline. Everything the water is, is one of
 * these paths filled with gradients; there is no filter and no offscreen
 * buffer anywhere in this section.
 */
const spline = (
  c: CanvasRenderingContext2D, p: Float32Array, n: number, closed: boolean,
) => {
  const px = (i: number) => {
    const k = closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i));
    return p[k * 2];
  };
  const py = (i: number) => {
    const k = closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i));
    return p[k * 2 + 1];
  };
  c.beginPath();
  c.moveTo(px(0), py(0));
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i += 1) {
    const x1 = px(i);
    const y1 = py(i);
    const x2 = px(i + 1);
    const y2 = py(i + 1);
    const x0 = px(i - 1);
    const y0 = py(i - 1);
    const x3 = px(i + 2);
    const y3 = py(i + 2);
    c.bezierCurveTo(
      x1 + (x2 - x0) / 6, y1 + (y2 - y0) / 6,
      x2 - (x3 - x1) / 6, y2 - (y3 - y1) / 6,
      x2, y2,
    );
  }
  if (closed) c.closePath();
};

/* ── One step of the water ─────────────────────────────────────────────── */

/**
 * Advance everything by `dt` seconds. `ptr` is where the cursor is on the
 * canvas — it pushes the rim, parts the surface, is pushed back by the
 * droplets, and throws spray.
 */
const step = (m: Sim, W: number, H: number, ms: number, dt: number, ptr: WaterPointer, now: number) => {
  const cx = W / 2;
  const cy = H / 2;
  const scale = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  const R = BODY_R * scale;
  const melt = band(ms, 90, W_LIQUID - 60);
  const live = now - ptr.seen < 140;
  const pdx = ptr.x - cx;
  const pdy = ptr.y - cy;
  const pdist = Math.hypot(pdx, pdy);
  const touch = live && pdist < R * 2.4;

  /* ── the rim: a spring-coupled chain, still the C's shape underneath ── */
  if (ms < W_SURGE) {
    // Water has almost no restoring force of its own: it holds a shape only
    // as long as it is being pushed into one.
    const damp = Math.pow(0.012, dt);
    for (let i = 0; i < RIM_N; i += 1) {
      const l = ((i - 1) + RIM_N) % RIM_N;
      const r = (i + 1) % RIM_N;
      for (let axis = 0; axis < 2; axis += 1) {
        const k = i * 2 + axis;
        const rest = m.rest[k];
        const here = m.rim[k];
        // Surface tension. It is the strongest thing in a liquid and it is
        // what makes a melting body round instead of tearing into a shard:
        // neighbours hold each other far harder than the shape holds itself.
        const couple = ((m.rim[l * 2 + axis] + m.rim[r * 2 + axis]) * 0.5 - here)
          * 44;
        // What it is trying to be: the C, rounding off into a drop. A mark
        // that melts into water stops being a mark on the way — the mouth
        // closes because the shape it is aiming at closes.
        const dl = Math.hypot(rest - cx, m.rest[k + 1 - axis] - cy) || 1;
        const gx = cx + ((rest - cx) / dl) * R * 0.92;
        const gy = cy + ((m.rest[k + 1 - axis] - cy) / dl) * R * 0.92;
        const aim = axis === 0 ? mix(rest, gx, melt * 0.92) : mix(m.rest[k + 1 - axis], gy, melt * 0.92);
        let acc = (aim - here) * mix(34, 11, melt) + couple;
        if (axis === 1) {
          // Gravity grows, and the lower it hangs the harder it pulls.
          acc += mix(500, 1500, melt);
        }
        // A surface wave travelling round the body, vertex by vertex — the
        // difference between water and a mask with a wobble on it.
        acc += Math.sin(now / 300 + i * 0.62) * mix(260, 520, melt);
        if (touch) {
          const dx = here - ptr.x;
          const dy = m.rim[k + 1 - axis] - ptr.y;
          const d = Math.max(40, Math.hypot(dx, dy));
          const push = (1 - Math.min(1, d / (R * 1.5))) * 5200;
          acc += (dx / d) * push * (axis === 0 ? 1 : 0) + (dy / d) * push * (axis === 0 ? 0 : 1);
        }
        m.rimV[k] = (m.rimV[k] + acc * dt) * damp;
        m.rim[k] = here + m.rimV[k] * dt;
      }
    }
  }

  /* ── the surface: 96 coupled columns ────────────────────────────────── */
  const drainK = ms < W_SURGE ? 0 : band(ms, W_SURGE, W_DRAIN);
  let target: number;
  let funnelAmt = 0;
  if (ms < W_SURGE) {
    // The body has to become a sea: the waterline climbs the frame.
    target = mix(H + 50, -H * 0.06, out(band(ms, W_LIQUID + 40, W_SURGE - 40)));
  } else {
    const k3 = band(ms, W_SURGE, W_DRAIN);
    // It starts going down the moment the hero is revealed — no long hold on a
    // full frame — picks up speed as the whirlpool takes, and is out of the
    // frame a beat before the overlay goes, so nothing is cut off on the way.
    const kk = Math.min(1, k3 / 0.9);
    target = mix(-H * 0.06, H + 160, kk * (0.35 + 0.65 * kk));
    funnelAmt = band(ms, W_SURGE, W_SURGE + 700) * (1 - band(k3, 0.82, 1));
  }

  const dx = W / COLS;
  const waveC = 320;

  // The level and the waves are two different things. The level is where the
  // body of water is in the frame — it is driven, not oscillated, or the whole
  // sea sloshes end to end like a bath being carried up the stairs. The waves
  // are what rides on the level, and they are the only thing with inertia.
  let wmean = 0;
  for (let i = 0; i < COLS; i += 1) {
    const x = ((i + 0.5) / COLS) * W;
    // The bathtub: the middle of the frame is pulled down into the vortex.
    const pull = Math.exp(-(((x - cx) / (W * 0.15)) ** 2)) * H * 0.42 * funnelAmt * (1 - drainK * 0.3);
    m.want[i] = target + pull;
    wmean += m.want[i];
  }
  wmean /= COLS;

  for (let i = 0; i < COLS; i += 1) {
    const x = ((i + 0.5) / COLS) * W;
    // Shallow water: vel += (h[i-1] + h[i+1] - 2h) * tension, walls reflective.
    const left = i > 0 ? m.h[i - 1] : m.h[i];
    const right = i < COLS - 1 ? m.h[i + 1] : m.h[i];
    // vel += (h[i-1] + h[i+1] - 2h) * tension, in the units the field is in:
    // c^2 / dx^2 * dt, so the wave travels instead of exploding.
    m.hv[i] += (left + right - 2 * m.h[i]) * (waveC * waveC) / (dx * dx) * dt;
    // …and the shape of the surface about its level: the funnel, the wake.
    m.hv[i] += ((m.want[i] - wmean) - (m.h[i] - wmean)) * 5 * dt;
    // Something is always moving it: a long, slow swell across the frame, so
    // the waterline is never a ruler.
    m.hv[i] += Math.sin(now / 640 + i * 0.42) * 110 * dt;
    m.hv[i] *= Math.pow(0.62, dt);

    if (live) {
      const d = x - ptr.x;
      const ad = Math.abs(d);
      const reach = 120;
      if (ad < reach) {
        const wgt = 1 - ad / reach;
        // Moving through the water parts it and throws a wake.
        m.hv[i] += (ptr.vy * 0.9 + Math.abs(ptr.vx) * 0.5) * wgt * dt * 22;
        if (ptr.down) m.hv[i] += 900 * wgt * dt * 22;
      }
    }
  }

  // Take the sloshing out: whatever mean velocity the field has is the level
  // moving, and the level is not allowed to move on its own.
  let vmean = 0;
  for (let i = 0; i < COLS; i += 1) vmean += m.hv[i];
  vmean /= COLS;
  let level = 0;
  for (let i = 0; i < COLS; i += 1) {
    m.hv[i] -= vmean;
    m.h[i] += m.hv[i] * dt;
    level += m.h[i];
  }
  level = wmean - level / COLS;
  const climb = level * Math.min(1, 9 * dt);
  for (let i = 0; i < COLS; i += 1) {
    m.h[i] += climb;
    if (m.h[i] < -H) { m.h[i] = -H; m.hv[i] = 0; }
    if (m.h[i] > H + 200) { m.h[i] = H + 200; m.hv[i] = 0; }
  }

  /* ── droplets: they splash the surface, and the surface splashes back ── */
  if (ms >= W_LIQUID - 20) for (let i = 0; i < BLOBS; i += 1) {
    const o = i * 5;
    m.b[o + 3] += 1500 * dt;
    if (touch) {
      const dx = m.b[o] - ptr.x;
      const dy = m.b[o + 1] - ptr.y;
      const d = Math.hypot(dx, dy);
      if (d < 130) {
        const k = (1 - d / 130) * 2400 * dt;
        m.b[o + 2] += (dx / (d || 1)) * k + ptr.vx * 0.12;
        m.b[o + 3] += (dy / (d || 1)) * k + ptr.vy * 0.12;
      }
    }
    m.b[o] += m.b[o + 2] * dt;
    m.b[o + 1] += m.b[o + 3] * dt;
    if (drainK > 0) {
      // The bath is emptying: everything is drawn toward the throat.
      m.b[o + 2] += (cx - m.b[o]) * 1.6 * drainK * dt;
      m.b[o + 3] += (H - m.b[o + 1]) * 1.1 * drainK * dt;
    } else {
      // Walls: they come back off them.
      if (m.b[o] < 6) { m.b[o] = 6; m.b[o + 2] = Math.abs(m.b[o + 2]) * 0.55; }
      if (m.b[o] > W - 6) { m.b[o] = W - 6; m.b[o + 2] = -Math.abs(m.b[o + 2]) * 0.55; }
    }
    if (m.b[o + 1] < 6) { m.b[o + 1] = 6; m.b[o + 3] = Math.abs(m.b[o + 3]) * 0.5; }
    // Into the sea: momentum goes into the column it lands in.
    const col = Math.min(COLS - 1, Math.max(0, Math.floor((m.b[o] / W) * COLS)));
    if (ms > W_LIQUID && m.b[o + 1] > m.h[col]) {
      m.hv[col] += Math.min(900, m.b[o + 3] * 0.17);
      if (drainK < 0.3) {
        // …and it is thrown again from behind the waterline, so the surface is
        // never dry of things falling into it.
        m.b[o] = 10 + m.rnd() * (W - 20);
        m.b[o + 1] = m.h[col] - 60 - m.rnd() * H * 0.34;
        m.b[o + 2] = (m.rnd() - 0.5) * 180;
        m.b[o + 3] = 160 + m.rnd() * 320;
        m.b[o + 4] = 2.2 + Math.pow(m.rnd(), 2) * 11;
      } else {
        // Once it is going down the plug, a drop that lands stays down there.
        m.b[o + 1] = -1e4;
        m.b[o + 2] = 0;
        m.b[o + 3] = 0;
      }
    }
    if (m.b[o + 1] > H + 40) {
      if (ms < W_SURGE + 280) { m.b[o + 1] = m.h[col] - 40; m.b[o + 3] = -120; }
      else { m.b[o + 1] = -1e4; m.b[o + 2] = 0; m.b[o + 3] = 0; }
    }
  }

  /* ── water running down the glass ───────────────────────────────────── */
  for (let i = 0; i < DRIPS; i += 1) {
    const o = i * 4;
    if (m.d[o] <= 0) continue;
    // A run gathers speed as it goes, and it is done when it is off the frame.
    m.d[o + 1] += m.d[o + 2] * dt;
    m.d[o + 2] += 40 * dt;
    if (m.d[o + 1] > H + 40) m.d[o] = 0;
  }
  if (ms > W_LIQUID && ms < W_DRAIN) {
    m.spawn -= dt;
    if (m.spawn <= 0) {
      m.spawn = 0.018 + m.rnd() * 0.05;
      const o = m.dnext * 4;
      m.dnext = (m.dnext + 1) % DRIPS;
      const x = 24 + m.rnd() * (W - 48);
      const col = Math.min(COLS - 1, Math.max(0, Math.floor((x / W) * COLS)));
      m.d[o] = x;
      m.d[o + 1] = Math.max(m.h[col], -30) + 8 + m.rnd() * 30;
      m.d[o + 2] = 55 + m.rnd() * 210;
      m.d[o + 3] = 0.7 + m.rnd() * 1.7;
    }
  }

  /* ── the spray the cursor throws ────────────────────────────────────── */
  for (let i = 0; i < SPARKS; i += 1) {
    const o = i * 5;
    if (m.s[o + 4] <= 0) continue;
    m.s[o + 3] += 1800 * dt;
    m.s[o] += m.s[o + 2] * dt;
    m.s[o + 1] += m.s[o + 3] * dt;
    m.s[o + 4] -= dt * 1.5;
    const col = Math.min(COLS - 1, Math.max(0, Math.floor((m.s[o] / W) * COLS)));
    if (m.s[o + 1] > m.h[col] || m.s[o + 4] <= 0) {
      if (m.s[o + 1] > m.h[col] && m.s[o + 1] < H) m.hv[col] += 60;
      m.s[o + 4] = 0;
    }
  }
  // A moving cursor throws water off its wake; a pressed one throws more.
  if (live) {
    const speed = Math.hypot(ptr.vx, ptr.vy);
    if (speed > 240 || ptr.down) {
      const count = ptr.down ? 3 : Math.min(3, Math.round(speed / 900));
      for (let k = 0; k < count; k += 1) {
        const o = m.next * 5;
        m.next = (m.next + 1) % SPARKS;
        m.s[o] = ptr.x + (m.rnd() - 0.5) * 26;
        m.s[o + 1] = ptr.y + (m.rnd() - 0.5) * 18;
        m.s[o + 2] = ptr.vx * 0.13 + (m.rnd() - 0.5) * 190;
        m.s[o + 3] = ptr.vy * 0.13 - 90 - m.rnd() * 220;
        m.s[o + 4] = 1;
      }
    }
  }
};

/* ── Drawing the water ─────────────────────────────────────────────────── */

/**
 * A drop of water on glass.
 *
 * Almost none of it is the drop: a pale lens of a body, a rim that catches the
 * light all the way round, a dark ring where it bends what is behind it, and
 * one hard highlight up and to the left. Painted as a solid ball it is a bead;
 * painted like this it is glass, and the eye reads the difference at once.
 */
const bead = (c: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) => {
  if (r < 0.4 || alpha <= 0.01) return;
  // A distant drop is three pixels wide: two rings and a dot, no gradients.
  // There are a hundred and sixty of these a frame and the gradients are the
  // only expensive thing in the whole overlay.
  if (r < 2.4) {
    c.fillStyle = `rgba(255,255,255,${0.3 * alpha})`;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    c.strokeStyle = `rgba(255,255,255,${0.5 * alpha})`;
    c.lineWidth = 0.8;
    c.beginPath();
    c.arc(x, y, r * 0.9, 0, TAU);
    c.stroke();
    return;
  }
  const body = c.createLinearGradient(x, y - r, x, y + r);
  body.addColorStop(0, `rgba(255,255,255,${0.2 * alpha})`);
  body.addColorStop(0.5, `rgba(244,243,238,${0.06 * alpha})`);
  body.addColorStop(1, `rgba(28,28,26,${0.2 * alpha})`);
  c.fillStyle = body;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
  // the rim: brightest underneath, where the drop gathers into itself
  c.strokeStyle = `rgba(255,255,255,${0.5 * alpha})`;
  c.lineWidth = Math.max(0.6, r * 0.16);
  c.beginPath();
  c.arc(x, y, r * 0.93, 0.35, Math.PI + 0.5);
  c.stroke();
  c.strokeStyle = `rgba(255,255,255,${0.32 * alpha})`;
  c.beginPath();
  c.arc(x, y, r * 0.93, Math.PI, TAU - 0.2);
  c.stroke();
  // and the dark it bends on the far side
  c.strokeStyle = `rgba(22,22,20,${0.26 * alpha})`;
  c.lineWidth = Math.max(0.5, r * 0.13);
  c.beginPath();
  c.arc(x, y, r * 0.72, 0.5, 3.5);
  c.stroke();
  if (r > 1.7) {
    c.fillStyle = `rgba(255,255,255,${0.8 * alpha})`;
    c.beginPath();
    c.ellipse(x - r * 0.3, y - r * 0.33, r * 0.3, r * 0.21, -0.6, 0, TAU);
    c.fill();
  }
};

/**
 * Grain. Every one of these frames is gradients and strokes, and gradients and
 * strokes are exactly what a rendered surface is not: a photograph has texture.
 * A couple of hundred specks drifting down through the clip is enough to stop
 * the eye reading the water as a vector shape.
 */
const speckle = (
  c: CanvasRenderingContext2D, W: number, H: number, now: number, alpha: number,
) => {
  if (alpha <= 0.01) return;
  c.fillStyle = `rgba(255,255,255,${alpha})`;
  const drift = (now / 70) % H;
  for (let i = 0; i < 150; i += 1) {
    const x = ((i * 0.6180339) % 1) * W;
    const y = (((i * 0.7548776) % 1) * H + drift) % H;
    const r = 0.5 + ((i * 0.4142) % 1) * 1.5;
    c.fillRect(x, y, r, r);
  }
};

/**
 * One frame of the water.
 *
 * `ms` is the time since the C locked into place:
 *
 *   0 – 700     the C liquefies in place: its own 64-point outline, relaxing
 *               into water under springs, gravity and ripples
 *   700 – 1500  it breaks into droplets and the sea comes up under them until
 *               the water holds the whole frame
 *   1500 – 3400 the hero is handed over and the sea drains into a vortex at the
 *               bottom centre — a bathtub you can put your cursor through
 *   3400        nothing left: the canvas unmounts on that frame
 */
/** A drawn frame's own size, whichever kind of source it is. */
const sourceSize = (src: CanvasImageSource) => {
  const v = src as HTMLVideoElement;
  if (v.videoWidth) return { w: v.videoWidth, h: v.videoHeight };
  const i = src as HTMLImageElement;
  return { w: i.naturalWidth || i.width, h: i.naturalHeight || i.height };
};

/** The waterline, as a function of x: a slow swell with a fast chop on it. */
const swellAt = (x: number, now: number) =>
  Math.sin(x * 0.0042 + now * 0.0011) * 9 +
  Math.sin(x * 0.0113 - now * 0.0019) * 3.4 +
  Math.sin(x * 0.0261 + now * 0.0031) * 1.5;

/**
 * The water, as filmed.
 *
 * Full bleed and nothing else: the shot covers the window the way
 * `object-fit: cover` covers one — edge to edge, centred, the whole window and
 * none of it left over to be filled by anything. It holds no scale of its own
 * and carries no offset, because until its last frame there is nothing it has
 * to line up with: the photograph is behind the doors, not behind the film.
 *
 * `end` is when the film stops — its own `ended`, or the running length if the
 * browser is late with it — and the last `V_FADE` of it is the handover onto
 * the hero's photograph underneath.
 */
const drawFootage = (
  c: CanvasRenderingContext2D, clip: CanvasImageSource | null,
  W: number, H: number, now: number, ms: number, end: number,
): number => {
  if (!clip) return 0;
  if (ms < 0) return 0;
  const { w, h } = sourceSize(clip);
  if (!w || !h) return 0;

  const rise = inOut(band(ms, 0, V_RISE));
  // Cover: the larger of the two fits, centred. The shot is never letterboxed,
  // never inset and never carried by a band — the window is the film.
  const sc = Math.max(W / w, H / h);
  const dw = w * sc;
  const dh = h * sc;
  const dx = (W - dw) / 2;
  const dy = (H - dh) / 2;

  const alpha = 1 - band(ms, end - V_FADE, end);
  if (alpha <= 0.004) return rise;

  const level = mix(H + 40, -10, rise);
  c.save();
  c.globalAlpha = alpha;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  if (rise < 1) {
    c.beginPath();
    c.moveTo(0, level + swellAt(0, now));
    for (let x = 24; x <= W; x += 24) c.lineTo(x, level + swellAt(x, now));
    c.lineTo(W, H);
    c.lineTo(0, H);
    c.closePath();
    c.clip();
  }
  c.drawImage(clip, dx, dy, dw, dh);
  c.restore();
  return rise;
};

const drawWater = (
  c: CanvasRenderingContext2D, shapes: Shapes,
  W: number, H: number, dpr: number, now: number, ms: number, ptr: WaterPointer,
  clip: CanvasImageSource | null = null, end: number = V_END,
) => {
  // Every frame starts from nothing: the water draws itself, it never stacks
  // on the last one — which is what keeps a dropping frame rate from leaving
  // a sheet of old water behind.
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, Math.round(W * dpr), Math.round(H * dpr));
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.shadowBlur = 0;
  c.shadowColor = 'transparent';

  if (!sim || sim.W !== W || sim.H !== H || sim.last < 0 || ms < sim.last - 40) {
    sim = buildSim(W, H);
  }
  const m = sim;
  const dt = Math.min(0.05, Math.max(0.001, (ms - m.last) / 1000));
  step(m, W, H, ms, dt, ptr, now);
  m.last = ms;

  const cx = W / 2;
  const cy = H / 2;
  /** How much of the water's own light is on screen: none before it exists,
   *  none as it goes. */
  const dropVis = band(ms, W_LIQUID, W_LIQUID + 200) * (1 - band(ms, W_DRAIN - 380, W_DRAIN + 60));
  const scale = Math.min((H * 0.66) / C_UNIT_H, (W * 0.8) / C_UNIT_W);
  const R = BODY_R * scale;

  // The plate. Black is the depth the water refracts. It does not go out on a
  // frame — it lifts: the hero is handed over just underneath the water while
  // the plate is still opaque, and then the black drains out of the shot at the
  // speed of the sheet, which is what makes it a develop and not a cut.
  if (ms < W_SURGE + 460) {
    const lift = 1 - band(ms, W_SURGE - 200, W_SURGE + 460);
    if (lift > 0.002) {
      c.fillStyle = `rgba(0,0,0,${lift})`;
      c.fillRect(0, 0, W, H);
    }
  }

  // The shot. It is the water, the room, and, on its last frame, the hero it
  // hands over to.
  if (clip) {
    const rise = inOut(band(ms, 0, V_RISE));
    // While the tank is filling there is only the room: the mark has already
    // left through the right wall, and nothing is waiting in the middle of the
    // screen for the water to take.
    if (rise < 1) {
      c.fillStyle = '#000';
      c.fillRect(0, 0, W, H);
    }
    // and the tank coming up over it until there is nothing but the shot
    drawFootage(c, clip, W, H, now, ms, end);
    return;
  }

  // No shot: the water has to be drawn, so the doors open onto a drawn sea.
  const cover = 0;

  /* ── the vault: the C turns its mouth up, splits on its own seam, and the
     two halves pull the door apart ─────────────────────────────────────── */
  if (ms < W_LIQUID + 260) {
    // Frame zero is the frame the devour ended on, pixel for pixel: the glyph
    // itself, drawn by the same routine the mark has always been drawn with.
    const exact = 1 - band(ms, 30, 190);
    if (exact > 0) {
      drawC(c, shapes, cx, cy, scale, Math.PI, css(CHOP_LIME), MOUTH_LOGO, exact);
    }

    // It stands on its mouth — the C turns until the cut faces the ceiling —
    // and then it comes apart along that cut, because the C already is two
    // halves: the mark has been a disc with a mouth in it since the day it was
    // drawn, and the mouth is the seam.
    const turn = inOut(band(ms, 40, 400));
    const split = inOut(band(ms, 300, W_LIQUID + 120));
    if (turn > 0) {
      const rot = Math.PI + turn * (Math.PI / 2);
      const apart = split * R * 1.02;
      const swing = split * 0.66;
      // and it lets go of them: the shot widens and the handles go into it
      const hang = (1 - band(ms, W_LIQUID - 40, W_LIQUID + 240)) * (1 - cover) ** 1.4;
      for (let i = 0; i < 2 && hang > 0.02; i += 1) {
        const dir = i === 0 ? 1 : -1;
        // The two halves are the handles: they leave the centre together and
        // swing out, and the dark they were covering comes up between them.
        c.save();
        c.translate(cx + dir * apart, cy + dir * apart * 0.16);
        c.rotate(rot + dir * swing);
        c.globalAlpha = hang;
        c.scale(scale, scale);
        const g = c.createLinearGradient(-101, -101, 101, 101);
        g.addColorStop(0, i === 0 ? '#e9f7b6' : css(CHOP_LIME));
        g.addColorStop(0.5, css(CHOP_LIME));
        g.addColorStop(1, i === 0 ? '#8fb015' : '#6c8a10');
        c.fillStyle = g;
        c.fill(shapes.parts[0][i]);
        // the machined edge the split leaves behind
        c.lineWidth = 2.4 / scale;
        c.strokeStyle = 'rgba(255,255,255,0.5)';
        c.stroke(shapes.parts[0][i]);
        // As the shot comes through, the halves are between the camera and the
        // light: the lime goes to the shadow of a door, and then to nothing.
        const shadow = Math.min(1, cover * 2.6);
        if (shadow > 0.004) {
          c.globalAlpha = hang * shadow;
          c.fillStyle = '#000';
          c.fill(shapes.parts[0][i]);
        }
        c.restore();
      }
    }

    // What the halves were holding shut. It opens as they part, and the water
    // in it is already coming out.
    const gap = cover > 0 ? 0 : inOut(band(ms, 340, 980));
    if (gap > 0) {
      const h = R * (0.5 + gap * 1.5);
      const w = R * (0.16 + gap * 0.5);
      const hole = c.createLinearGradient(0, cy - h, 0, cy + h);
      hole.addColorStop(0, 'rgba(0,0,0,0)');
      hole.addColorStop(0.35, `rgba(0,0,0,${0.92 * gap})`);
      hole.addColorStop(1, 'rgba(0,0,0,0.98)');
      c.fillStyle = hole;
      c.beginPath();
      c.ellipse(cx, cy + h * 0.2, w, h, 0, 0, TAU);
      c.fill();
    }

    // The first of it escaping: a column of water coming through the gap, and
    // the drops it throws off as it finds the air.
    const spill = cover > 0 ? 0 : inOut(band(ms, 480, W_LIQUID + 260));
    if (spill > 0) {
      const top = cy - R * 0.2;
      const bottom = mix(cy + R * 0.1, H + 40, spill);
      const w0 = R * 0.1 * spill;
      const w1 = R * 0.22 * spill;
      const fall = c.createLinearGradient(0, top, 0, bottom);
      fall.addColorStop(0, `rgba(255,255,255,${0.5 * spill})`);
      fall.addColorStop(0.4, `rgba(240,239,233,${0.34 * spill})`);
      fall.addColorStop(1, `rgba(200,200,193,${0.1 * spill})`);
      c.fillStyle = fall;
      c.beginPath();
      c.moveTo(cx - w0, top);
      c.bezierCurveTo(cx - w1, top + (bottom - top) * 0.4, cx - w1 * 1.4, bottom - 40, cx - w1, bottom);
      c.lineTo(cx + w1, bottom);
      c.bezierCurveTo(cx + w1 * 1.4, bottom - 40, cx + w1, top + (bottom - top) * 0.4, cx + w0, top);
      c.closePath();
      c.fill();
      for (let i = 0; i < 14; i += 1) {
        const t = i / 14;
        const y = mix(top, bottom, t) + Math.sin(now / 200 + i) * 6;
        const x = cx + Math.sin(now / 260 + i * 1.7) * w1 * 1.6;
        bead(c, x, y, 1.8 + (i % 3), 0.5 * spill);
      }
    }
  }

  // A shot needs no sea drawn over it. When there is footage, the sea below is
  // dead code kept alive for exactly one purpose: the frame where the clip has
  // not arrived yet. That is the only water that still has to be invented.
  if (clip) return;

  /* ── the sea ────────────────────────────────────────────────────────── */
  let wet0 = H;
  let lowest = H + 100;
  for (let i = 0; i < COLS; i += 1) {
    if (m.h[i] < wet0) wet0 = m.h[i];
    if (m.h[i] > lowest) lowest = m.h[i];
  }
  const seaVisible = wet0 < H - 2;

  if (seaVisible) {
    // Surface, then down to the bottom of the frame: one closed path.
    const surf = new Float32Array((COLS + 2) * 2);
    surf[0] = -12;
    surf[1] = m.h[0];
    for (let i = 0; i < COLS; i += 1) {
      surf[(i + 1) * 2] = ((i + 0.5) / COLS) * W;
      surf[(i + 1) * 2 + 1] = m.h[i];
    }
    surf[(COLS + 1) * 2] = W + 12;
    surf[(COLS + 1) * 2 + 1] = m.h[COLS - 1];

    c.save();
    c.beginPath();
    spline(c, surf, COLS + 2, false);
    c.lineTo(W + 12, H + 40);
    c.lineTo(-12, H + 40);
    c.closePath();
    c.clip();

    const top = Math.min(wet0, H);
    // How much of the sheet is visible at all. On the black plate the water is
    // the only thing in the frame, so it has to carry its own light; over the
    // photograph it is an edge, a distortion and a net of caustics — not mist.
    const under = band(ms, W_SURGE - 150, W_SURGE + 560);
    const sheet = mix(0.42, 0.3, under);
    // Deep water is dark water. On the plate the sheet has to stay lit or the
    // frame goes black; over the photograph it takes the light away instead.
    const floor = Math.round(mix(150, 14, under));
    const g = c.createLinearGradient(0, -H * 0.12, 0, H * 1.08);
    g.addColorStop(0, `rgba(255,255,255,${0.95 * sheet})`);
    g.addColorStop(0.34, `rgba(238,237,232,${0.72 * sheet})`);
    g.addColorStop(0.78, `rgba(${floor},${floor},${floor - 5},${(mix(0.52, 0.44, under)) * sheet})`);
    g.addColorStop(1, `rgba(${Math.round(floor * 0.8)},${Math.round(floor * 0.8)},${Math.round(floor * 0.75)},${0.7 * sheet})`);
    c.fillStyle = g;
    c.fillRect(-12, -40, W + 24, H + 130);

    speckle(c, W, H, now, 0.13 * (0.4 + sheet));

    // Glints lying on the surface: hard ends, no fade. Water mirrors the sky in
    // shapes, and a shape stops somewhere.
    for (let i = 0; i < 14; i += 1) {
      const t = ((now / (2400 + i * 620) + i * 0.371) % 1);
      const gx = t * (W + 360) - 180;
      const col = Math.min(COLS - 1, Math.max(0, Math.floor((gx / W) * COLS)));
      const gy = m.h[col] + 3 + (i % 3) * 3;
      if (gy < top || gy > H) continue;
      const len = 54 + (i % 5) * 46;
      c.strokeStyle = `rgba(255,255,255,${0.5 * (1 - under * 0.3)})`;
      c.lineWidth = 1.4 + (i % 2) * 0.6;
      c.beginPath();
      c.moveTo(gx - len / 2, gy);
      c.lineTo(gx + len / 2, gy);
      c.stroke();
    }

    // A litre of water in the frame catches the light in swells, not in one
    // even ramp: broad bands of it, drifting.
    for (let i = 0; i < 4; i += 1) {
      const bw = (H - top) * 0.26;
      const by = top + ((i * 0.31 + now / 5200) % 1) * (H - top + bw) - bw;
      const g2 = c.createLinearGradient(0, by, 0, by + bw);
      g2.addColorStop(0, 'rgba(255,255,255,0)');
      g2.addColorStop(0.5, `rgba(255,255,255,${0.07 * (1 - under * 0.4)})`);
      g2.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g2;
      c.fillRect(-12, by, W + 24, bw);
    }

    // The band of dark right under the surface. Water bends the light coming
    // at it and throws it down — that shadow under a waterline is the one thing
    // fog never has, and it is what makes the surface read as a surface.
    const deep = Math.min(H - top, Math.max(24, H * 0.17));
    if (deep > 4) {
      const cut = c.createLinearGradient(0, top, 0, top + deep);
      cut.addColorStop(0, `rgba(6,6,6,${0.26 * (1 - under * 0.35)})`);
      cut.addColorStop(0.45, `rgba(6,6,6,${0.12 * (1 - under * 0.35)})`);
      cut.addColorStop(1, 'rgba(6,6,6,0)');
      c.fillStyle = cut;
      c.fillRect(-12, top, W + 24, deep);
    }

    // Water on glass runs. Of everything here this is the cue that reads as
    // water at a glance: the rest is light, this is the bit that moves.
    for (let i = 0; i < DRIPS; i += 1) {
      const o = i * 4;
      const x = m.d[o];
      const y = m.d[o + 1];
      const sp = m.d[o + 2];
      const w = m.d[o + 3];
      if (x <= 0 || y < top - 30 || y > H + 30) continue;
      const len = 26 + sp * 0.6;
      const tail = y - len;
      const trail = c.createLinearGradient(0, tail, 0, y);
      trail.addColorStop(0, 'rgba(255,255,255,0)');
      trail.addColorStop(0.6, `rgba(255,255,255,${0.08 * dropVis})`);
      trail.addColorStop(1, `rgba(255,255,255,${0.3 * dropVis})`);
      c.strokeStyle = trail;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(x + Math.sin(y / 190) * 2.5, tail);
      c.lineTo(x, y);
      c.stroke();
      c.strokeStyle = `rgba(18,18,16,${0.12 * dropVis})`;
      c.lineWidth = w * 0.9;
      c.beginPath();
      c.moveTo(x + w * 1.2, tail);
      c.lineTo(x + w * 1.2, y);
      c.stroke();
      c.lineCap = 'butt';
      bead(c, x, y, 1.5 + w * 1.6, 0.85 * dropVis);
    }

    // The bath: a dark throat at the bottom centre, and the light going round
    // it, which is what makes the drain a whirlpool and not a hole.
    if (ms > W_SURGE) {
      const k3 = band(ms, W_SURGE, W_DRAIN);
      const throat = c.createRadialGradient(cx, H, W * 0.01, cx, H, W * (0.08 + 0.26 * k3));
      throat.addColorStop(0, `rgba(0,0,0,${0.62 * (1 - k3 * 0.4)})`);
      throat.addColorStop(0.5, `rgba(18,18,17,${0.34 * (1 - k3 * 0.4)})`);
      throat.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = throat;
      c.fillRect(0, top - 40, W, H - top + 90);

      // The spin: log-spiral streaks winding into the throat, squashed to the
      // perspective of a floor draining away from the camera.
      c.lineCap = 'round';
      for (let i = 0; i < 16; i += 1) {
        const a0 = now / 540 + i * 2.37;
        const r0 = W * (0.1 + 0.026 * i) * (1 - k3 * 0.6);
        c.strokeStyle = `rgba(255,255,255,${(0.34 - i * 0.016) * (1 - k3 * 0.45)})`;
        c.lineWidth = 1.4 + (i % 3) * 0.9;
        c.beginPath();
        for (let k = 0; k <= 12; k += 1) {
          const f = k / 12;
          const ang = a0 + f * 1.9;
          const rad = r0 * (1 - 0.78 * f);
          const px = cx + Math.cos(ang) * rad;
          const py = H - 26 + Math.sin(ang) * rad * 0.3 + f * 20;
          if (k === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.stroke();
      }
      c.lineCap = 'butt';
    }

    // Caustics: the bright net that lives under the surface.
    for (let i = 0; i < 11; i += 1) {
      const y0 = top + (H - top) * ((i + 0.7) / 12);
      c.strokeStyle = `rgba(255,255,255,${0.3 + 0.12 * Math.sin(now / 480 + i)})`;
      c.lineWidth = 2 - (i % 3) * 0.5;
      c.beginPath();
      for (let px = -12; px <= W + 12; px += W / 26) {
        const py = y0
          + Math.sin(px / (W / 3.1) + now / 560 + i * 1.7) * H * 0.05
          + Math.sin(px / (W / 7.3) - now / 380 + i) * H * 0.026;
        if (px === -12) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
    }
    // The sheen just under the waterline: water does not have a flat top.
    const sheenH = Math.min(150, H - top);
    if (sheenH > 4) {
      const sheen = c.createLinearGradient(0, top, 0, top + sheenH);
      sheen.addColorStop(0, `rgba(255,255,255,${0.3 * sheet})`);
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = sheen;
      c.fillRect(-12, top, W + 24, sheenH);
    }

    // The waterline itself: a lit meniscus with foam on its crests.
    c.beginPath();
    spline(c, surf, COLS + 2, false);
    c.lineJoin = 'round';
    c.strokeStyle = `rgba(255,255,255,${0.2 * (1 - under * 0.4)})`;
    c.lineWidth = 9;
    c.stroke();
    c.strokeStyle = `rgba(255,255,255,${0.7 * (1 - under * 0.15)})`;
    c.lineWidth = 1.8;
    c.stroke();
    c.save();
    c.translate(0, 3);
    c.strokeStyle = 'rgba(20,20,19,0.2)';
    c.lineWidth = 1;
    c.stroke();
    c.restore();

    for (let i = 1; i < COLS - 1; i += 1) {
      const crest = m.h[i] < m.h[i - 1] && m.h[i] < m.h[i + 1];
      if (!crest) continue;
      const x = ((i + 0.5) / COLS) * W;
      bead(c, x, m.h[i] - 1, 2.2 + Math.min(5, m.hv[i] * 0.02), 0.6 * dropVis);
    }
    c.restore();
  }

  // The hero comes up under the sheet, not in place of it: for a beat the
  // water is at its densest, and then it lets the picture up through itself.
  // Without that the plate going out reads as a cut, however good the water is.
  const murk = band(ms, W_SURGE - 220, W_SURGE + 80) * (1 - band(ms, W_SURGE + 80, W_SURGE + 620));
  if (murk > 0) {
    c.fillStyle = `rgba(12,12,11,${0.3 * murk})`;
    c.fillRect(0, 0, W, H);
  }

  /* ── droplets, and the spray the cursor throws ──────────────────────── */
  const dropAlpha = 0.9 * band(ms, W_LIQUID, W_LIQUID + 120) * (1 - band(ms, W_DRAIN - 420, W_DRAIN));
  for (let i = 0; i < BLOBS; i += 1) {
    const o = i * 5;
    const x = m.b[o];
    const y = m.b[o + 1];
    if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
    bead(c, x, y, m.b[o + 4], dropAlpha);
  }
  for (let i = 0; i < SPARKS; i += 1) {
    const o = i * 5;
    if (m.s[o + 4] <= 0) continue;
    bead(c, m.s[o], m.s[o + 1], 1.6 + m.s[o + 4] * 2.6, Math.min(1, m.s[o + 4]));
  }

  /* ── the cursor in the water ────────────────────────────────────────── */
  if (ms > 300 && now - ptr.seen < 160) {
    const ring = c.createRadialGradient(ptr.x, ptr.y, 2, ptr.x, ptr.y, 46);
    ring.addColorStop(0, 'rgba(255,255,255,0.34)');
    ring.addColorStop(0.6, 'rgba(240,238,231,0.12)');
    ring.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = ring;
    c.beginPath();
    c.arc(ptr.x, ptr.y, 46, 0, TAU);
    c.fill();
  }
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
  // Two halves, sealed into one body: the C is a disc with a mouth, not a disc
  // with a slot through the middle of it.
  shapes.parts[0].forEach((p) => {
    c.fill(p);
    c.lineWidth = SEAM_SEAL;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.strokeStyle = fill;
    c.stroke(p);
  });
  c.restore();
};

/**
 * Where the C is, and where the other three letters fall, at any point of the
 * devour.
 *
 * The run is ONE straight corridor across the word, walked at a constant pace
 * — the way a Pac-Man walks a corridor. It does not crawl from letter to
 * letter, it does not bank, it never changes size on the move, and it does not
 * turn round: it eats the word on its way past and carries straight on out
 * through the right wall of the page.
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
  const homeY = H / 2;
  const run = runOf(L, W);

  // One corridor, walked out and OFF THE PAGE. The mark does not turn back
  // towards the middle of the screen: it eats the word on its way past and
  // keeps going, so the last thing the room sees of it is its back leaving
  // through the right wall. Straight line, one pace, one size.
  const exitX = W + 101 * base * 2;
  const x = u <= RUN_END
    ? mix(run.startX, run.turnX, u / RUN_END)
    : mix(run.turnX, exitX, inOut(band(u, RUN_END, 1)));
  const y = homeY;
  // It never turns: the mouth stays on the leading edge all the way out.
  const dir = 0;

  // One size, from the first frame to the frame it leaves on.
  const scale = base;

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
    shapes.parts[i].forEach((p) => {
      c.fill(p);
      // Sealed, like the wordmark they were standing in: four solid letters,
      // never four letters with slots cut through them.
      c.lineWidth = SEAM_SEAL;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = c.fillStyle;
      c.stroke(p);
    });
    c.restore();
  });

  const aura = 1 + 0.012 * Math.sin(now / 140);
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

    // The dial is a circle of light standing in the dark, not a drum: the
    // reference is soft, luminous and empty — a lit core, a halo, two
    // hairlines, and as much black around it as the layout can afford. No
    // metal, no screws, no machined edges. The depth is the glow.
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
    // The mark is ONE piece. The blades used to take this outline away and
    // leave the cuts showing; the cuts are not part of the wordmark, so the
    // seal stays on and the letters read solid from the first frame to the
    // last.
    const seal = 1;
    shapes.parts[i].forEach((path, k) => {
      c.save();
      if (i === P && k === 1) c.translate(BOLT * (1 - inOut(span(t, T.bolt))), 0);
      c.fill(path);
      // While the word is whole, each piece is outlined in its own colour: the
      // outline spans the cut, so the letter reads as one solid shape. The
      // blades take the outline away and the cut is there.
      if (seal > 0.01) {
        c.lineWidth = seal * SEAM_SEAL;
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.strokeStyle = c.fillStyle;
        c.stroke(path);
      }
      c.restore();
    });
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
  /** The hero's own footage, drawn into the water's place. */
  const videoRef = useRef<HTMLVideoElement>(null);
  /** True once the clip has actually produced a frame we could draw. */
  const footageOn = useRef(false);
  const guideRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const letterRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const dialRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const degRefs = useRef<Array<HTMLElement | null>>([]);
  const barRefs = useRef<Array<HTMLElement | null>>([]);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  /**
   * The cursor on the water: position in canvas space, and the velocity the
   * surface is pushed with — measured from the events themselves, because a
   * rAF frame can be 40 ms behind them and the push would lag the hand.
   */
  const pointer = useRef<WaterPointer>({ ...NO_POINTER });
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
    if (on) player().click();
  };

  useScrollLock();

  const start = () => {
    if (vault.current.started) return;
    vault.current.started = true;
    setStarted(true);
    // The first touch of the vault is the invitation: a mechanism that answers
    // your hand is the point of it, and the water's own sound is the reward at
    // the end. The toggle is still there for anyone who wants it quiet.
    if (!sound) {
      setSound(true);
      player().setEnabled(true);
    }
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
    // The photograph the shot is laid on, fetched while the dials are turning.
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
    let revealed = false;
    /** The water bed is started once and ridden for the whole sequence. */
    let waterSound = false;
    let waterSoundAt = 0;
    /** The clip is wired into the audio graph once, and never twice. */
    let mediaOn = false;
    /** When the escapement is next due to let a tooth go. */
    let clockAt = 0;
    let layout: Layout | null = null;
    /** When the film itself stops. The film decides its own length: the first
     *  frame the browser reports `ended` on is the last frame, and the dissolve
     *  onto the photograph runs over the last V_FADE of it, so the handover
     *  lands on the frame the film actually finished on rather than on a clock
     *  that guessed at it. V_END is the ceiling, for a browser that never says. */
    let shotEnd = V_END;

    const cues: Array<[number, 'bolt' | 'unlock']> = [
      [T.bolt[0], 'bolt'],
      [T.join[0], 'unlock'],
      // The body breaking up, and the water closing over the frame.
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
        // The letter goes in the empty band between the combination and the
        // buttons, centred in whatever height that band happens to have on
        // this screen. The controls are measured rather than guessed at, so
        // the plate can never end up under them on a short laptop window.
        if (letterRef.current) {
          const plate = W >= 768 ? 88 : 80;
          const floor = layout.readout + 32;
          const controlsTop = controlsRef.current ? controlsRef.current.offsetTop : H - 60;
          const room = controlsTop - plate - floor;
          const bandTop = room > 0 ? floor + room / 2 : floor;
          // On a short window the band can be a few pixels too shallow for the
          // plate. It shrinks rather than colliding — anchored by its top edge,
          // so it grows down into the gap and never over the rail above it.
          const fit = room > 0 ? 1 : Math.max(0.7, (controlsTop - floor) / plate);
          letterRef.current.style.transform = `translateY(${bandTop}px) scale(${fit})`;
        }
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

      // The clock inside the door. One tooth a second for as long as the vault
      // is armed and nobody's hand is on it — an escapement does not care
      // whether the visitor is ready, which is the whole reason it is
      // unsettling. It stops under a turn (a tick inside the detents blurs
      // both, and the detents are the instrument) and it stops for good when
      // the last letter lands.
      if (v.step < LETTERS.length && !leavingRef.current && t < T.devour[0]) {
        if (now - v.touchedAt > 520) {
          if (!clockAt) clockAt = now + 700;
          else if (now >= clockAt) {
            soundRef.current?.clock();
            clockAt = now + 1000;
          }
        } else {
          clockAt = now + 700;
        }
      }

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

      // Nothing behind this overlay is allowed to move — not while a dial is
      // being turned, not when the unlock button takes focus, not at the
      // handover. Whatever the browser restored, the answer is the top.
      if (window.scrollY !== 0) window.scrollTo(0, 0);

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
        const fadeChrome = String(1 - span(t, [T.devour[0], T.devour[0] + 500]));
        if (controlsRef.current) controlsRef.current.style.opacity = fadeChrome;
        if (readoutRef.current) readoutRef.current.style.opacity = fadeChrome;
        if (letterRef.current) letterRef.current.style.opacity = fadeChrome;
        // The house line goes with the wordmark it describes: the C devours
        // the logo, and the name of the house goes with the logo. It is at
        // zero long before the water takes the frame, so there is no frame at
        // which those words are on top of the hero.
        if (guideRef.current) guideRef.current.style.opacity = fadeChrome;
        // The film's own end, read off the film. `ended` is only reported once
        // the last frame has been presented, so this is the real length of the
        // shot and the dissolve is timed off it rather than off a constant.
        const film = videoRef.current;
        if (film && film.ended) shotEnd = Math.min(shotEnd, t - T.water[0]);
        // The handoff: the hero goes live exactly one V_FADE before the film is
        // over, on the same frame the film starts handing itself back — the
        // photograph comes up under a shot that is still playing, so the last
        // thing on film dissolves into the first thing in the hero and there is
        // no frame at which the picture is either held or cut. That moment is
        // also when the hero's own intro is let go, which is what puts the
        // split-flap on screen at the handover instead of behind the film.
        if (!revealed && t >= T.water[0] + shotEnd - V_FADE) {
          revealed = true;
          revealRef.current();
        }
        // Past the last frame. Not a fade and not a transition: the canvas is
        // removed on this frame, so the very next pointer move is already
        // wiping the hero's glass.
        const waterEnd = footageOn.current ? shotEnd : W_DRAIN + 400;
        if (t >= T.water[0] + waterEnd) {
          if (!revealed) { revealed = true; revealRef.current(); }
          cancelAnimationFrame(raf);
          doneRef.current();
          return;
        }
      }

      const box = layout as Layout;
      if (t >= T.water[0]) {
        const ms = t - T.water[0];
        // The shot runs on its own clock once it is called for, so the water
        // moves at the speed it was filmed at rather than at the speed the
        // doors happened to open.
        const clip = videoRef.current;
        if (clip) {
          if (!mediaOn) {
            mediaOn = true;
            soundRef.current?.attachMedia(clip);
          }
          if (ms > V_PLAY && clip.paused && !clip.ended) {
            clip.playbackRate = V_RATE;
            void clip.play().catch(() => {});
          }
          if (clip.readyState >= 2) {
            if (!footageOn.current) {
              // the first frame we can actually draw: put it on its mark
              try { clip.currentTime = Math.max(0, (ms - V_PLAY) / 1000 * V_RATE); } catch { /* seeking is a nicety */ }
            }
            footageOn.current = true;
          }
        }
        drawWater(c, shapes, W, H, dpr, now, ms, pointer.current, footageOn.current ? clip : null, shotEnd);
        // The water sounds like water because it is the water: the clip's own
        // track, routed through the room and ridden by how much of it is on
        // screen. Nothing is invented here.
        if (now - waterSoundAt > 70) {
          waterSoundAt = now;
          const level = Math.max(
            Math.min(1, ms / V_RISE),
            1 - Math.max(0, Math.min(1, (ms - (V_END - 1200)) / 1200)),
          );
          if (!waterSound) { waterSound = true; }
          soundRef.current?.mediaAt(level);
        }
      } else if (t >= T.devour[0]) {
        drawDevour(c, shapes, box, W, H, dpr, now, span(t, T.devour));
      } else {
        drawVault(c, shapes, v, box, W, H, dpr, now, t, out(enter), guide * out(enter));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      videoRef.current?.pause();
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

  /**
   * Where the cursor is in the water, and how fast.
   *
   * Velocity is the displacement over the time between events, smoothed very
   * slightly — a raw per-event delta is spiky enough to make the surface
   * chatter. It decays on its own: a cursor that stops pushing stops.
   */
  const onWaterMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pointer.current;
    const stamp = performance.now();
    const dt = Math.max(4, Math.min(90, stamp - (p.seen > 0 ? p.seen : stamp - 16)));
    const prevX = p.x;
    const prevY = p.y;
    p.x = e.nativeEvent.offsetX;
    p.y = e.nativeEvent.offsetY;
    if (p.seen > 0) {
      p.vx = mix(p.vx, ((p.x - prevX) / dt) * 1000, 0.5);
      p.vy = mix(p.vy, ((p.y - prevY) / dt) * 1000, 0.5);
    }
    if (e.type === 'pointerdown') { p.down = true; p.vx *= 0.4; p.vy -= 120; }
    p.seen = stamp;
  };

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
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full touch-none"
        aria-hidden
        onPointerMove={onWaterMove}
        onPointerDown={onWaterMove}
        onPointerUp={() => { pointer.current.down = false; }}
        onPointerLeave={() => { pointer.current.down = false; pointer.current.seen = -1e9; }}
      />

      {/* The water. Filmed, preloaded during the vault, and drawn into the
          canvas by hand — it is never shown as a video element.
          `?v=2` because the film was replaced and its path was not: a browser
          that has the last one cached would go on playing it for as long as the
          cache holds, and nothing on screen would say why. */}
      <video
        ref={videoRef}
        src="/videos/hero-new.mp4"
        className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0"
        muted
        playsInline
        preload="auto"
        aria-hidden
        tabIndex={-1}
      />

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

      {/* Above the dials: the house, and then what to do, one letter at a
          time. The wordmark sits outside the live region — it is the same
          words every time — and is keyed to the combination so that every
          letter that lands sets it off again. */}
      <div ref={guideRef} className="pointer-events-none absolute inset-x-6 top-0 text-center">
        <VaultWord step={step} />
        <div aria-live="polite">
          <div
            key={open ? 'open' : started ? LETTERS[step] : 'idle'}
            className="chop-guide"
          >
            {!open && (
              <>
                <p className="font-display text-2xl leading-tight text-[#f5f3ee] [word-spacing:0.14em] md:text-4xl">
                  {`Turn the ${LETTERS[step]}`}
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
      </div>

      {/* Under the dials: four letters. Only the one being turned carries an
          instrument — a degree drum and a bar — so there is one thing to read. */}
      <div
        ref={readoutRef}
        aria-hidden
        className="chop-combo pointer-events-none absolute inset-x-0 top-0 flex justify-center"
      >
        <div className="chop-combo-rail">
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

      {/* The letter that is being unlocked, standing in the empty band between
          the combination and the buttons — it belongs with the readout, not
          with the controls, and the band under the rail was the one piece of
          the screen with nothing in it. It is placed from the same layout
          numbers the rail is (see the frame loop), so it can never drift away
          from it, and it is a readout rather than a control: every way of
          turning a dial starts the vault, so there is nothing here to press. */}
      <div
        ref={letterRef}
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 flex justify-center"
        style={{ transformOrigin: 'top center' }}
      >
        <span
          key={step}
          className="chop-letter chop-letter-live flex h-20 w-20 items-center justify-center rounded-full md:h-[5.5rem] md:w-[5.5rem]"
          style={{ backgroundColor: css(CHOP_LIME) }}
        >
          <b className="font-display text-[2.5rem] leading-none text-[#000000] md:text-[2.9rem]">
            {LETTERS[Math.min(step, P)]}
          </b>
        </span>
      </div>

      <div
        ref={controlsRef}
        className="absolute inset-x-4 bottom-6 flex items-center justify-between md:inset-x-10 md:bottom-8"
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
