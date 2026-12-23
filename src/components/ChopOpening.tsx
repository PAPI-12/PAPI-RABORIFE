import React, { useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../hooks/useScrollLock';
import { CHOP, CHOP_BONE, CHOP_LIME, CHOP_O_RADIUS, CHOP_SEAM, CHOP_TAGLINE } from './chopLogo';
import { CAPTIONS } from './chopFigures';
import { createSwarm, type Pointer } from './chopSwarm';
import { createVaultSound, type VaultSound } from './vaultSound';

/**
 * CHOP — the vault on the front door.
 *
 * It opens loose: the pieces of the logo drift, make a face, spell UNLOCK
 * CHOP, and build the places CHOP comes from (chopSwarm.ts). A press anywhere sends them to their dials.
 *
 * The four letters of the logo are the combination. The visitor turns each
 * one upright, in order: C, H, O, P. The bowl of the P is the bolt: when P
 * lands it slides home, the letters close up into the logo, the cut in the O
 * heals and the O turns lime. That lime spreads until it is the whole screen,
 * and the homepage opens from the middle of it. One colour, one centre.
 *
 * Or they press Skip. The choice is offered from the first frame.
 *
 * One canvas draws it all; transparent buttons over the dials take pointer,
 * touch and keyboard. The page behind is never touched: the hero keeps its
 * own glass sealed until `onDone` (see Hero's `sealed`).
 */

const LETTERS = ['C', 'H', 'O', 'P'] as const;
const O = 2;
const P = 3;

/** Degrees from upright. All of them reach upright clockwise, by tapping. */
const START = [-90, -135, -90, -90];
/** A halved disc looks the same upside down, so the O is home twice a turn. */
const PERIOD = [360, 360, 180, 360];
const NOTCH = 45;
/** This close to upright, the letter is drawn home out of the visitor's hand. */
const CATCH = 10;
/** Stiffness of a turning letter: a notch takes about a third of a second. */
const TURN_SPEED = 13;
/** How long the visitor must pause before the guide shows the way again. */
const GUIDE_AFTER_MS = 900;
const GUIDE_LOOP_MS = 2400;

/** Beats after the last letter lands, in ms. */
const T = {
  bolt: [120, 480],
  join: [480, 1330],
  tagline: [1250, 1650],
  lime: [1400, 1900],
  flood: [2350, 3350],
  open: [2950, 4150],
} as const;

const RING_R = 146;
const PITCH = 318;
/** How far the bowl of the P stands off its stem while the vault is locked. */
const BOLT = 20;

/** How long the finished logo may wait for the hero's photographs. */
const MAX_WAIT_MS = 2500;
const FADE_MS = 260;

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const span = (t: number, [a, b]: readonly [number, number]) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const out = (k: number) => 1 - (1 - k) ** 4;
const css = (c: readonly number[]) => `rgb(${c.join(',')})`;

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
  /** The loose pieces have become the four dials. */
  ready: boolean;
  /** The letter being turned; 4 once the combination is complete. */
  step: number;
  dials: Dial[];
  dragging: boolean;
  nudgedAt: number;
  /** The last time the visitor turned anything. */
  touchedAt: number;
};
type Layout = { cx: number; cy: number; dial: number; logo: number; spots: Array<[number, number]>; top: number };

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
    logo: Math.min((Math.min(W * 0.86, 940)) / 718, (H * 0.5) / 235),
  };
};

type Shapes = { parts: Path2D[][]; tagline: Path2D };
const buildShapes = (): Shapes => ({
  parts: CHOP.map((l) => l.parts.map((d) => new Path2D(d))),
  tagline: new Path2D(CHOP_TAGLINE),
});

/** One frame. `t` is the time since the last letter landed (0 until then). */
const draw = (
  c: CanvasRenderingContext2D, shapes: Shapes, v: Vault, L: Layout,
  W: number, H: number, dpr: number, now: number, t: number, enter: number, rings: number, guide: number,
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

  const [ox, oy] = at(O);
  const cy = mix(L.cy, H / 2, join);
  c.translate(L.cx, cy);
  c.scale(base, base);

  CHOP.forEach((_, i) => {
    const d = v.dials[i];
    const locked = i < v.step;
    const active = i === v.step;
    const [x, y] = at(i);
    c.save();
    c.translate(x, y);

    const ring = rings * (1 - Math.min(1, span(t, T.join) * 2.5));
    if (ring > 0.01) {
      c.save();
      c.rotate(d.angle * RAD);
      c.lineWidth = 2;
      c.strokeStyle = locked ? css(CHOP_LIME) : '#8f8f88';
      for (let k = 0; k < 24; k++) {
        const notch = k % 3 === 0;
        c.globalAlpha = ring * (notch ? 0.9 : 0.4) * mix(0.3, 1, d.lit);
        c.beginPath();
        c.moveTo(0, -RING_R);
        c.lineTo(0, -RING_R + (notch ? 11 : 6));
        c.stroke();
        c.rotate(TAU / 24);
      }
      c.restore();
      // The fixed index every letter is turned to.
      if (d.lit > 0.01) {
        c.globalAlpha = ring * d.lit;
        c.fillStyle = css(CHOP_LIME);
        c.beginPath();
        c.moveTo(-6, -RING_R - 12); c.lineTo(6, -RING_R - 12); c.lineTo(0, -RING_R - 3);
        c.closePath();
        c.fill();
      }
    }

    // The guide: the outline the letter has to fill, and a fingertip showing
    // which way to take it round, and exactly how far.
    if (active && guide > 0.01) {
      c.globalAlpha = guide * 0.55;
      c.strokeStyle = css(CHOP_LIME);
      c.lineWidth = 1.5;
      c.setLineDash([5, 6]);
      shapes.parts[i].forEach((path) => c.stroke(path));
      if (i === O) { c.beginPath(); c.moveTo(-CHOP_O_RADIUS, 0); c.lineTo(CHOP_O_RADIUS, 0); c.stroke(); }
      c.setLineDash([]);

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
      c.arc(0, 0, RING_R - 5, a0, a1, left < 0);
      c.stroke();
      c.globalAlpha = fade;
      c.fillStyle = css(CHOP_LIME);
      c.beginPath();
      c.arc(Math.cos(a1) * (RING_R - 5), Math.sin(a1) * (RING_R - 5), 11, 0, TAU);
      c.fill();
    }

    // Reaching for a letter out of order: the one that is due shakes.
    const shake = active ? Math.max(0, 1 - (now - v.nudgedAt) / 380) : 0;
    c.rotate((d.angle + Math.sin(shake * 22) * shake * 6) * RAD);
    const click = d.landedAt ? Math.sin(span(now - d.landedAt, [0, 420]) * Math.PI) : 0;
    const turnOn = i === O ? Math.sin(span(t, T.lime) * Math.PI) : 0;
    const pop = 1 + 0.045 * click + 0.05 * turnOn;
    c.scale(pop, pop);

    // Letters still to come wait in the dark, once the vault is being worked.
    c.globalAlpha = enter * mix(1, mix(0.28, 1, d.lit), rings);
    const body = i === O ? CHOP_BONE.map((b, k) => mix(b, CHOP_LIME[k], lime)) : CHOP_BONE;
    c.fillStyle = css(body.map(Math.round));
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
  });

  const tag = inOut(span(t, T.tagline));
  if (tag > 0) {
    c.globalAlpha = tag;
    c.fillStyle = css(CHOP_BONE);
    c.fill(shapes.tagline);
  }

  // The lime leaves the O and takes the screen; the homepage opens inside it.
  const flood = inOut(span(t, T.flood));
  if (flood > 0) {
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const x = L.cx + ox * base;
    const y = cy + oy * base;
    const reach = Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) + 2;
    c.globalAlpha = 1;
    c.fillStyle = css(CHOP_LIME);
    c.beginPath();
    c.arc(x, y, mix(CHOP_O_RADIUS * base, reach, flood), 0, TAU);
    c.fill();
    const hole = inOut(span(t, T.open)) * reach;
    if (hole > 0) {
      c.globalCompositeOperation = 'destination-out';
      c.beginPath();
      c.arc(x, y, hole, 0, TAU);
      c.fill();
      c.globalCompositeOperation = 'source-over';
    }
  }
};

/** The hero's photograph and its rain pane: both in, or both given up on. */
const heroReady = () =>
  Array.from(document.querySelectorAll<HTMLImageElement>('#hero img')).every((img) => img.complete);

const ChopOpening: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLParagraphElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const dialRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const vault = useRef<Vault>({
    started: false,
    ready: false,
    step: 0,
    dials: START.map((a) => ({ angle: a, target: a, velocity: 0, landedAt: 0, lit: 0 })),
    dragging: false,
    nudgedAt: -1e9,
    touchedAt: -1e9,
  });
  // Mirrors of the vault for the markup only; the canvas reads the ref.
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);

  // Off until asked for: a portfolio should not make noise uninvited.
  const [sound, setSound] = useState(false);
  const soundRef = useRef<VaultSound | null>(null);
  const player = () => (soundRef.current ??= createVaultSound());
  const soundOn = useRef(false);
  const toggleSound = () => {
    const on = !sound;
    soundOn.current = on;
    setSound(on);
    player().setEnabled(on);
  };

  useScrollLock();

  const pointer = useRef<Pointer>({ x: 0, y: 0, seen: false, moved: false });
  /** Where the visitor pressed; the pieces burst away from it. */
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const start = (e?: React.MouseEvent) => {
    if (vault.current.started) return;
    vault.current.started = true;
    pressRef.current = e && e.detail > 0
      ? { x: e.clientX, y: e.clientY }
      : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    soundRef.current?.burst();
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
    if (!v.ready) return;
    if (i !== v.step) { v.nudgedAt = performance.now(); soundRef.current?.no(); return; }
    v.touchedAt = performance.now();
    const d = v.dials[i];
    d.target = (Math.round(d.target / NOTCH) + notches) * NOTCH;
    tryLock(0.5);
  };

  /* Drag to turn; a press that never moves is a tap, worth one notch. */
  const onPointerDown = (i: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    const v = vault.current;
    if (e.button !== 0 || !v.ready) return;
    if (i !== v.step) { v.nudgedAt = performance.now(); soundRef.current?.no(); return; }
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
    const swarm = createSwarm((cue) => soundRef.current?.play(cue));
    let guideMode = '';
    const v = vault.current;
    let raf = 0;
    let last = 0;
    let t = 0;
    let waited = 0;
    let enter = 0;
    let rings = 0;
    let guide = 0;
    let cue = 0;
    let layout: Layout | null = null;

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
        const { cx, cy, dial, spots } = layout;
        const size = (RING_R + 10) * 2 * dial;
        guideMode = '';
        dialRefs.current.forEach((el, i) => {
          if (!el) return;
          el.style.width = el.style.height = `${size}px`;
          el.style.transform = `translate(${cx + spots[i][0] * dial - size / 2}px, ${cy + spots[i][1] * dial - size / 2}px)`;
        });
      }

      // The instruction: at the top over the loose pieces, just above the dials
      // once there are dials, and out of the way while the pieces say it.
      const mode = v.started ? 'dials' : swarm.scene();
      if (mode !== guideMode && guideRef.current) {
        guideMode = mode;
        guideRef.current.style.transform = v.started
          ? `translateY(calc(${layout.top - 26 * layout.dial}px - 100%))`
          : `translateY(${Math.max(14, H * 0.055)}px)`;
        guideRef.current.style.opacity = mode === 'words' ? '0' : '1';
        const name = CAPTIONS[mode];
        if (captionRef.current) {
          if (name) captionRef.current.textContent = name;
          captionRef.current.style.opacity = name ? '1' : '0';
        }
      }

      // The hand conducts the song, from the first frame to the last.
      const hand = pointer.current;
      soundRef.current?.conduct(hand.seen ? { x: hand.x / W, y: 1 - hand.y / H } : null, dt);

      if (!v.ready) {
        if (v.started && pressRef.current) {
          const { cx, cy, dial, spots } = layout;
          const poses = () => {
            const l = layout ?? { cx, cy, dial, spots };
            return l.spots.map(([x, y], i) => ({ x: l.cx + x * l.dial, y: l.cy + y * l.dial, angle: START[i], scale: l.dial }));
          };
          swarm.gather(now, pressRef.current, poses, BOLT);
          pressRef.current = null;
        }
        swarm.step(now, dt, { W, H, top: Math.max(14, H * 0.055) + 78, bottom: 128 }, pointer.current, soundOn.current ? soundRef.current?.mouth() ?? null : null);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000000';
        c.fillRect(0, 0, W, H);
        swarm.draw(c, now);
        if (!swarm.gathered()) return;
        v.ready = true;
        // The dial buttons have mounted since the last layout: place them.
        layout = null;
        soundRef.current?.ready();
        return;
      }

      enter = 1;
      rings = Math.min(1, rings + dt / 450);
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
        if (!d.landedAt && Math.abs(d.angle - before) > 0.01) {
          soundRef.current?.wind(i, before, d.angle, 1 - Math.abs(offUpright(i, d.angle)) / (PERIOD[i] / 2), dt);
        }
        if (i < v.step && !d.landedAt && Math.abs(d.angle) < 1.5) {
          d.landedAt = now;
          soundRef.current?.land(i);
        }
        d.lit += ((i <= v.step ? 1 : 0) - d.lit) * (1 - Math.exp(-dt / 160));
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
        const cues: Array<[number, (s: VaultSound) => void]> = [
          [T.bolt[0], (s) => s.bolt((T.bolt[1] - T.bolt[0]) / 1000, (T.join[1] - T.join[0]) / 1000)],
          [T.lime[0], (s) => s.unlock()],
          [T.flood[0] + 1, (s) => s.open()],
        ];
        if (cue < cues.length && t >= cues[cue][0]) {
          if (soundRef.current) cues[cue][1](soundRef.current);
          cue += 1;
        }
        if (controlsRef.current) controlsRef.current.style.opacity = String(1 - span(t, [T.flood[0] - 250, T.flood[0]]));
        if (t >= T.open[1]) { cancelAnimationFrame(raf); doneRef.current(); return; }
      }

      draw(c, shapes, v, layout, W, H, dpr, now, t, out(enter), rings, guide * out(enter));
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
    // The page underneath must not travel while it is out of sight.
    const root = rootRef.current;
    const hold = (e: Event) => e.preventDefault();
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY, seen: true, moved: true };
    };
    // A finger can strum the pieces too; lifted, it is no longer there.
    const onLift = (e: PointerEvent) => { if (e.pointerType === 'touch') pointer.current.seen = false; };
    window.addEventListener('pointerup', onLift);
    window.addEventListener('pointercancel', onLift);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', onKey);
    root?.addEventListener('wheel', hold, { passive: false });
    root?.addEventListener('touchmove', hold, { passive: false });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onLift);
      window.removeEventListener('pointercancel', onLift);
      window.removeEventListener('keydown', onKey);
      root?.removeEventListener('wheel', hold);
      root?.removeEventListener('touchmove', hold);
    };
  }, []);

  // Keyboard focus follows the combination from letter to letter.
  useEffect(() => {
    if (started) dialRefs.current[step]?.focus({ preventScroll: true });
  }, [started, step]);

  useEffect(() => {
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

      {/* The loose pieces are all one target. The Unlock CHOP button below is
          the same action for keyboards and screen readers. */}
      {!started && <div className="chop-stage absolute inset-0 cursor-pointer touch-none" onClick={start} />}

      {started && !open && LETTERS.map((letter, i) => (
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

      {/* Above the logo: what to do, one letter at a time. */}
      <div ref={guideRef} aria-live="polite" className="pointer-events-none absolute inset-x-6 top-0 text-center transition-opacity duration-[400ms]">
        <div
          key={open ? 'open' : started ? LETTERS[step] : 'idle'}
          className="chop-guide"
        >
          {!open && (
            <>
              <p className="font-display text-2xl leading-tight text-[#f5f3ee] [word-spacing:0.14em] md:text-4xl">
                {started ? `Turn the ${LETTERS[step]}` : 'Try unlocking CHOP'}
              </p>
              <p className="mt-2 text-sm text-[#b9b9b0] md:text-base">
                {started ? 'Drag or tap it until it fills the outline' : sound ? 'Move to play the song. Click to begin' : 'Click the pieces to begin'}
              </p>
            </>
          )}
        </div>
      </div>

      {/* Where the pieces are now. */}
      <p
        ref={captionRef}
        aria-hidden
        className="chop-place pointer-events-none absolute inset-x-6 bottom-[88px] text-center text-sm font-bold text-[#f5f3ee] opacity-0 transition-opacity duration-700 md:text-base md:bottom-[96px]"
      />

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
          Unlock CHOP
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
