import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ScribbleX, ScribbleUnderline, FloatingCross, FloatingWave } from './Scribbles';
import SplitFlapText from './SplitFlapText';
import { useHeroPhysics, type HeroCursor } from '../hooks/useHeroPhysics';
import { createHeroWiper, type HeroWiper } from '../utils/heroWipe';

/** Limit only the effect buffer, never the resolution of the photographs. */
const MAX_PANE_PIXELS = 3_000_000;

/**
 * Where `object-fit: cover` has actually put the photograph inside a box.
 *
 * The rain pane on the canvas must sit EXACTLY over the photograph behind
 * it — a hair of divergence and the wipe reveals a face that has slipped.
 * Read `object-position` rather than assuming centre, so the CSS stays the
 * single source of truth — including the mobile override.
 */
type Cover = { ox: number; oy: number; dw: number; dh: number; scale: number };
const coverOf = (img: HTMLImageElement, boxW: number, boxH: number): Cover | null => {
  if (!img.complete || !img.naturalWidth || boxW < 8 || boxH < 8) return null;
  const scale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  let posX = 50;
  let posY = 50;
  const pos = getComputedStyle(img).objectPosition.trim().split(/\s+/);
  if (pos.length === 2) {
    const px = parseFloat(pos[0]);
    const py = parseFloat(pos[1]);
    if (Number.isFinite(px)) posX = px;
    if (Number.isFinite(py)) posY = py;
  }
  return { ox: (boxW - dw) * (posX / 100), oy: (boxH - dh) * (posY / 100), dw, dh, scale };
};

/**
 * THE GLASS.
 *
 * Condensation, painted — never a second photograph of him. It is what the
 * cursor squeegees away: a veil of beads and a few slow runs, all of it
 * semi-transparent, so the portrait underneath is always the picture and the
 * wipe is a clearing of the glass rather than a swap of one image for another.
 *
 * Deterministic: the same seed paints the same beads at any size, so a resize,
 * a restore from a minimised window or a remount puts back exactly the glass
 * that was there, under exactly the wipe that had been made in it.
 */
const seedRandom = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

const paintCondensation = (f: CanvasRenderingContext2D, W: number, H: number) => {
  const r = seedRandom(0x9e3779b9);
  const minDim = Math.min(W, H);
  const unit = Math.max(0.78, minDim / 760);

  // The breath on the glass: a film of moisture, thicker where it pools.
  const veil = f.createLinearGradient(0, 0, 0, H);
  veil.addColorStop(0, 'rgba(236,238,240,0.28)');
  veil.addColorStop(0.45, 'rgba(236,238,240,0.16)');
  veil.addColorStop(1, 'rgba(236,238,240,0.32)');
  f.fillStyle = veil;
  f.fillRect(0, 0, W, H);

  // Runs: the drops that got too heavy and went down the glass.
  const runs = Math.max(4, Math.round(W / 190));
  f.lineCap = 'round';
  for (let i = 0; i < runs; i += 1) {
    const x = r() * W;
    const y0 = H * (0.28 + r() * 0.55);
    const len = H * (0.08 + r() * 0.3);
    const width = (1 + r() * 3.4) * unit;
    const g = f.createLinearGradient(x, y0, x, y0 + len);
    g.addColorStop(0, 'rgba(250,251,252,0.34)');
    g.addColorStop(0.45, 'rgba(250,251,252,0.16)');
    g.addColorStop(1, 'rgba(250,251,252,0)');
    f.strokeStyle = g;
    f.lineWidth = width;
    f.beginPath();
    f.moveTo(x, y0);
    f.bezierCurveTo(x + (r() - 0.5) * 16, y0 + len * 0.4, x + (r() - 0.5) * 16, y0 + len * 0.72, x, y0 + len);
    f.stroke();
  }

  // Beads: the body of the condensation, settled low as the film pools. A
  // bead is not a white dot — it is clear water: a bright rim where the light
  // bends at its edge, a shadowed centre that carries the glass behind it, and
  // one specular point where the room is in it.
  const count = Math.max(600, Math.min(2200, Math.round((W * H) / 780)));
  for (let i = 0; i < count; i += 1) {
    const x = r() * W;
    const y = Math.pow(r(), 1.3) * H;
    const rad = (1 + Math.pow(r(), 2.2) * 6.6) * unit;
    const a = 0.3 + r() * 0.55;

    // the fog thickening where the water gathers
    const halo = f.createRadialGradient(x, y, rad * 0.5, x, y, rad * 2.2);
    halo.addColorStop(0, `rgba(242,245,247,${(a * 0.16).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(242,245,247,0)');
    f.fillStyle = halo;
    f.beginPath();
    f.arc(x, y, rad * 2.2, 0, Math.PI * 2);
    f.fill();

    // the water: dark centre, bright edge, the light of the room in the rim
    const body = f.createRadialGradient(x, y, 0, x, y, rad);
    body.addColorStop(0, `rgba(74,86,96,${(a * 0.16).toFixed(3)})`);
    body.addColorStop(0.62, `rgba(120,134,144,${(a * 0.1).toFixed(3)})`);
    body.addColorStop(0.86, `rgba(255,255,255,${(a * 0.5).toFixed(3)})`);
    body.addColorStop(1, 'rgba(255,255,255,0)');
    f.fillStyle = body;
    f.beginPath();
    f.arc(x, y, rad, 0, Math.PI * 2);
    f.fill();

    // the specular point
    if (rad > 1.9) {
      f.fillStyle = `rgba(255,255,255,${(a * 0.85).toFixed(3)})`;
      f.beginPath();
      f.arc(x - rad * 0.3, y - rad * 0.34, Math.max(0.4, rad * 0.2), 0, Math.PI * 2);
      f.fill();
    }
  }
};

/** The stud, in normalised photograph coordinates: the centre of his lobe.
    Measured against the shipped 1920×1353 plate — re-measured when the
    hi-res plate replaced the original, which shifted the ear ~10 px left
    and ~25 px up and left the cross hanging off the lobe. The lobe is the
    fleshy lower part of the ear — above the jaw, below the tragus. */
const EAR_U = 747 / 1920;
const EAR_V = 653 / 1353;

const RING_WORD = 'CULTURE LED CREATIVE';
/**
 * One label laid around the FULL circumference. Word spacing is real: each
 * letter keeps its own advance and the leftover arc is distributed between
 * words only, so CULTURE, LED and CREATIVE each read as a continuous word and
 * the gaps between them close the ring — never a half-circle of letters that
 * ends mid-word. The trailing space is the seam; the word gap there is what
 * hides the wrap. Rotating the group is one transform, so the loop costs no
 * SVG text re-layout per frame.
 */
const RING_TEXT = `${RING_WORD} `;

/** Eraser stroke key reserved for the cursor ring; bodies use their own keys. */
const RING_STROKE = -1;

/**
 * The wipe is remembered in PHOTOGRAPH space, not screen space, so a resize
 * that re-crops the photograph re-crops the wipe identically. Same aspect as
 * the 1920×1353 plate the pane is built on.
 */
const PANE_MASK_W = 1280;
const PANE_MASK_H = Math.round((PANE_MASK_W * 1353) / 1920);
/** A cell counts as already wiped when the mask is (nearly) opaque there. */
const MASK_COVERED_ALPHA = 230;
/** The last of the glass lifts away rather than blinking out. */
const PANE_FADE_MS = 450;

type PaneMemory = { mask: HTMLCanvasElement | null; touched: boolean; cleared: boolean };

const HeroLetters: React.FC<{ text: string }> = ({ text }) => (
  <>
    {Array.from(text).map((ch, i) =>
      ch === ' ' ? (
        <span key={i}>{' '}</span>
      ) : (
        <span key={i} data-hero-physics="letter" className="hero-physics-letter">
          {ch}
        </span>
      ),
    )}
  </>
);

/**
 * `sealed` — the CHOP opening is still playing over the page. The rain pane is
 * painted and ready, but nothing may touch it: no cursor wipes, no ring, no
 * physics, no headline intro. All of it starts when the homepage opens.
 */
const Hero: React.FC<{ sealed?: boolean }> = ({ sealed = false }) => {
  const sealedRef = useRef(sealed);
  sealedRef.current = sealed;
  const heroRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const ringSpinRef = useRef<SVGGElement>(null);
  const earringRef = useRef<HTMLDivElement>(null);
  const eraserRef = useRef<HTMLCanvasElement>(null);
  const photoRef = useRef<HTMLImageElement>(null);
  /**
   * The memory of the rain pane, for as long as this page is open. Lives
   * outside the canvas effect so it survives everything that rebuilds the
   * canvas — resizes, minimise/restore, the responsive gate flipping, a
   * discarded backing store:
   *
   *  - `mask`    — every wiped stroke, in photograph space (see PANE_MASK_W).
   *  - `touched` — the visitor has wiped at least once.
   *  - `cleared` — the rain has gone for this visit. Set by THE RULES only:
   *                (1) the visitor wiped all of it while on the hero, or
   *                (2) they scrolled down until the hero had fully left the
   *                    screen. (3) Leaving for another page unmounts it.
   *                Nothing else may ever set it.
   */
  const paneMemoryRef = useRef<PaneMemory>({ mask: null, touched: false, cleared: false });

  const [introComplete, setIntroComplete] = useState(false);
  const [interactive, setInteractive] = useState(false);

  /**
   * Shared cursor state. The ring, the eraser stroke and the physics pusher
   * all read this exact object, so the three can never disagree about where
   * the cursor "is" — that de-sync was the source of the disconnect glitch.
   */
  const cursorRef = useRef<HeroCursor>({ x: 0, y: 0, r: 28, active: false });

  /**
   * Set by the eraser effect, read by the physics solver. Going through a ref
   * means the solver is never restarted just because this callback changes.
   */
  const bodyTrailRef = useRef<((key: number, x: number, y: number, r: number) => void) | null>(null);

  const handleIntroComplete = useCallback(() => setIntroComplete(true), []);

  // The fixed site grain must not sit over the hero photograph. Clip it
  // BELOW the hero, on desktop and mobile, instead of grading the photo or
  // disabling the texture on the rest of the page.
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const grain = hero?.closest<HTMLElement>('.mix-grain');
    if (!hero || !grain) return;
    let frame = 0;
    let lastBottom = -1;
    const place = () => {
      frame = 0;
      const rect = hero.getBoundingClientRect();
      const bottom = Math.round(rect.top < window.innerHeight ? Math.max(0, Math.min(window.innerHeight, rect.bottom)) : 0);
      // The clip-path follows the scroll, but an UNCHANGED value must not
      // rewrite the property: each write invalidates the grain layer.
      if (bottom === lastBottom) return;
      lastBottom = bottom;
      grain.style.setProperty('--hero-grain-inset', `${bottom}px`);
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(place); };
    place();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      grain.style.removeProperty('--hero-grain-inset');
    };
  }, []);

  /**
   * Is this the web version?
   *
   * The rain pane and the wipe are one desktop feature, gated together. A
   * fine pointer that can hover, no reduced-motion preference, and a viewport
   * wide enough to be a computer. Anything else — every phone, every tablet —
   * lands on the original photograph, clean: there is nothing to wipe with,
   * so a pane would be a photograph they could never see.
   *
   * This re-evaluates, so a desktop browser that becomes eligible later
   * (resized up from a narrow start) gains the pane — but once a visit has
   * the pane it is never taken away by the environment (see `established`).
   */
  useEffect(() => {
    const fine = window.matchMedia('(pointer: fine)');
    const hover = window.matchMedia('(hover: hover)');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer = 0;
    /**
     * Once this visit has a real desktop pane, it KEEPS it. A window dragged
     * narrow, a pointer/hover media query flickering (hybrid laptops,
     * docking, remote desktops) or a minimise must never take the rain away
     * — the rules decide when it goes, not the environment. Phones and
     * tablets never qualify in the first place; an explicit reduced-motion
     * preference is the only thing that switches it off again.
     */
    let established = false;
    const evaluate = () => {
      // A minimised or hidden window can report a zero-sized viewport. That
      // is not a phone, and must never tear the pane down: decide again once
      // the window is genuinely back.
      if (document.hidden || window.innerWidth < 1) return;
      if (fine.matches && hover.matches && window.innerWidth >= 768) established = true;
      setInteractive(established && !reduce.matches);
    };
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(evaluate, 160);
    };
    evaluate();
    fine.addEventListener('change', evaluate);
    hover.addEventListener('change', evaluate);
    reduce.addEventListener('change', evaluate);
    window.addEventListener('resize', settle, { passive: true });
    document.addEventListener('visibilitychange', settle);
    return () => {
      window.clearTimeout(timer);
      fine.removeEventListener('change', evaluate);
      hover.removeEventListener('change', evaluate);
      reduce.removeEventListener('change', evaluate);
      window.removeEventListener('resize', settle);
      document.removeEventListener('visibilitychange', settle);
    };
  }, []);

  // Physics starts only once the headline has finished settling, so the intro
  // is never fighting the solver for the same glyphs.
  useHeroPhysics(heroRef, introComplete && interactive && !sealed, { cursorRef, onBodyTrail: bodyTrailRef });

  // Safety net: if the split-flap never reports completion (backgrounded tab,
  // throttled timers) hand control over anyway.
  useEffect(() => {
    if (sealed) return;
    const t = window.setTimeout(() => setIntroComplete(true), 4200);
    return () => window.clearTimeout(t);
  }, [sealed]);

  /**
   * The earring.
   *
   * A lime cross on the subject's lobe, pinned in IMAGE space so it stays on
   * his ear at every viewport instead of drifting off his face the moment the
   * crop changes — and the crop does change: the photograph is framed
   * differently on a phone so his head survives the portrait cut.
   *
   * This lives in its own effect, deliberately. It runs for every visitor,
   * not only the ones with a cursor, and it is static by design: no float,
   * no spin, no physics, the same stillness as the PAPI RABORIFE line. On a
   * desktop it sits under the rain pane — you have to wipe the window to
   * find it.
   */
  useEffect(() => {
    const hero = heroRef.current;
    const el = earringRef.current;
    const img = photoRef.current;
    if (!hero || !el || !img) return;

    const place = () => {
      const r = hero.getBoundingClientRect();
      const geo = coverOf(img, r.width, r.height);
      if (!geo) { el.style.opacity = '0'; return; }
      const x = geo.ox + geo.dw * EAR_U;
      const y = geo.oy + geo.dh * EAR_V;
      // Scales with the picture, so it reads as the same physical stud whether
      // the hero is a phone or a 2560 display.
      const size = Math.max(9, Math.min(20, geo.dw * 0.0075));
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.transform =
        `translate3d(${(x - size / 2).toFixed(1)}px, ${(y - size / 2).toFixed(1)}px, 0)`;
      // Off the edge of a heavy crop: hide rather than float in the margin.
      el.style.opacity = x > 0 && y > 0 && x < r.width && y < r.height ? '1' : '0';
    };

    place();
    const onLoad = () => place();
    if (!img.complete) img.addEventListener('load', onLoad);

    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(place, 140);
    };
    window.addEventListener('resize', onResize, { passive: true });
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready.then(place).catch(() => {});

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      img.removeEventListener('load', onLoad);
    };
  }, []);

  useEffect(() => {
    const hero = heroRef.current;
    const ring = ringRef.current;
    const canvas = eraserRef.current;
    if (!hero || !ring || !canvas) return;

    let boxLeft = 0;
    let boxTop = 0;
    let boxW = 0;
    let boxH = 0;
    let radius = 28;
    let dpr = 1;

    // Ring spring state (hero-local centre).
    let cx = 0;
    let cy = 0;
    let tx = 0;
    let ty = 0;
    let vx = 0;
    let vy = 0;
    let primed = false;
    let pointerSeen = false;
    // Pointer history: the real client position (for re-anchoring targets
    // when the hero moves under a stationary cursor) and a smoothed velocity
    // (for the feed-forward that cancels the spring's ramp lag).
    let lastClientX = -1;
    let lastClientY = -1;
    let lastMoveT = 0;
    let mVelX = 0;
    let mVelY = 0;

    let ctx: CanvasRenderingContext2D | null = null;
    let wiper: HeroWiper | null = null;
    let disposed = false;

    /**
     * Wiped glass stays wiped — and UNWIPED glass stays rained-on.
     *
     * There is deliberately no re-fogging pass: rain creeping back over a
     * cleared patch fights the visitor for the photograph they uncovered.
     * Equally, the rain never disappears on its own. Every rebuild of the
     * canvas redraws the pane and cuts the remembered wipe back out of it.
     */
    const memory = paneMemoryRef.current;
    let fadeTimer = 0;

    let raf = 0;
    let lastT = 0;
    let spin = 0;
    let ringC = 0;

    const syncBox = () => {
      const r = hero.getBoundingClientRect();
      boxLeft = r.left;
      boxTop = r.top;
      boxW = r.width;
      boxH = r.height;
    };

    /**
     * Ring diameter tracks the "O" of AWESOMENESS, a touch smaller so it reads
     * as nested inside the counter rather than covering it.
     */
    const measureRing = () => {
      const o = hero.querySelector<HTMLElement>('[data-ring-gauge="O"]');
      if (o) {
        // Cap height of Inter Black is ~0.73em; that is the visual diameter of
        // an uppercase O. Deriving it from font-size is exact, whereas the
        // element box includes line-height leading.
        const fs = parseFloat(getComputedStyle(o).fontSize) || 0;
        const glyphDiameter = fs * 0.73;
        // ~0.68× cap height so the CULTURE loop sits tightly inside the O
        // rather than spilling past it.
        radius = Math.max((glyphDiameter * 0.68) / 2, 20);
      } else {
        radius = Math.max(Math.min(boxW, boxH) * 0.034, 22);
      }
      cursorRef.current.r = radius;

      const size = Math.ceil(radius * 2);
      ring.style.width = `${size}px`;
      ring.style.height = `${size}px`;

      const svg = ring.querySelector('svg');
      const glyphs = Array.from(ring.querySelectorAll<SVGTextElement>('.hero-ring-glyph'));
      if (svg) svg.setAttribute('viewBox', `0 0 ${size} ${size}`);

      const px = Math.max(10, Math.min(17, radius * 0.32));
      // The label orbits the invisible eraser centre, and the site's own lime
      // cursor circle reads inside the orbit.
      const pr = radius + px * 0.68;
      const c = size / 2;
      ringC = c;
      if (glyphs.length) {
        const circumference = 2 * Math.PI * pr;
        // Real per-glyph advances where the browser can measure them; a
        // proportional fallback for jsdom so the smoke harness still lays the
        // label around a full circle.
        const widths = glyphs.map((g, i) => {
          g.setAttribute('font-size', String(px));
          g.style.fontSize = `${px}px`;
          const measured = typeof g.getComputedTextLength === 'function' ? g.getComputedTextLength() : 0;
          if (measured) return measured;
          const chn = RING_TEXT[i] || '';
          return chn === ' ' ? px * 0.32 : chn === '\u00B7' ? px * 0.5 : px * 0.62;
        });
        const total = widths.reduce((a, b) => a + b, 0);
        // Distribute the leftover circumference between the WORD SEAMS only,
        // never inside a word. The trailing space is the seam between the last
        // word and the first, so the wrap is invisible and the circle reads
        // CULTURE · LED · CREATIVE around the full 360 degrees.
        const seamCount = Array.from(RING_TEXT).filter((ch) => ch === ' ' || ch === '\u00B7').length;
        const seamGap = seamCount > 0 ? (circumference - total) / seamCount : 0;
        let arc = 0;
        glyphs.forEach((g, i) => {
          const w = widths[i];
          const mid = arc + w / 2;
          const theta = (mid / circumference) * Math.PI * 2 - Math.PI / 2;
          const gx = c + pr * Math.cos(theta);
          const gy = c + pr * Math.sin(theta);
          g.setAttribute(
            'transform',
            `translate(${gx.toFixed(3)} ${gy.toFixed(3)}) rotate(${(theta * 180 / Math.PI + 90).toFixed(3)})`,
          );
          arc += w;
          if (RING_TEXT[i] === ' ' || RING_TEXT[i] === '\u00B7') arc += seamGap;
        });
      }
    };

    /**
     * ── The rain pane ─────────────────────────────────────────────────
     *
     * The wet glass is a photograph of the ORIGINAL portrait behind a
     * rained-on window: the same plate, softened and darkened to graphite
     * glass, wearing the droplets and runnels of a real rain window (built
     * by tools/hero/build-rain-pane.py). It is drawn ONCE onto this canvas at
     * exactly the cover geometry of the sharp photograph underneath. No
     * fields, no runnels, no beads are painted here. The cursor ring and
     * every displaced letter squeegee the rain away with `destination-out`
     * strokes, and the portrait shows through where they have been.
     */
    const hideOverlay = () => {
      window.clearTimeout(fadeTimer);
      fadeTimer = 0;
      canvas.style.visibility = 'hidden';
      // Drop the large backing store as well as its compositing layer.
      canvas.width = 1;
      canvas.height = 1;
      bodyTrailRef.current = null;
    };

    /**
     * THE ONLY WAY THE RAIN GOES. Called by exactly two rules: the visitor
     * wiped all of it (`fade`: the last of the glass lifts away), or they
     * scrolled the hero fully out of view (instant — nobody is looking).
     * The third rule, leaving for another page, is the unmount itself.
     */
    const finishWipe = (fade: boolean) => {
      if (memory.cleared) return;
      memory.cleared = true;
      wiper?.dispose();
      wiper = null;
      bodyTrailRef.current = null;
      // The memory is no longer needed: the pane will never be drawn again.
      if (memory.mask) { memory.mask.width = 1; memory.mask.height = 1; memory.mask = null; }
      if (!fade || canvas.style.visibility === 'hidden') { hideOverlay(); return; }
      canvas.style.transition = `opacity ${PANE_FADE_MS}ms ease`;
      canvas.style.opacity = '0';
      fadeTimer = window.setTimeout(hideOverlay, PANE_FADE_MS + 40);
    };

    /** The wipe's memory, created on first use and kept for the visit. */
    const maskContext = () => {
      if (!memory.mask) {
        const m = document.createElement('canvas');
        m.width = PANE_MASK_W;
        m.height = PANE_MASK_H;
        memory.mask = m;
      }
      return memory.mask.getContext('2d');
    };

    /**
     * Paint the glass over the photograph. Nothing of him is drawn here — the
     * plate under the canvas is the only copy of the portrait on the page, and
     * the wipe clears the water off it rather than uncovering a second one.
     */
    const drawPane = (f: CanvasRenderingContext2D) => {
      if (boxW < 8 || boxH < 8) return false;
      paintCondensation(f, boxW, boxH);
      return true;
    };

    /**
     * Build (or rebuild) the glass: the pane, minus everything the visitor
     * has already wiped. Safe to call at any time and any number of times —
     * it is how a resize, a restore from a minimised window or a remount
     * puts back EXACTLY what was on screen, never more and never less.
     */
    const paintPane = () => {
      if (disposed) return;
      if (memory.cleared) { hideOverlay(); return; }
      syncBox();
      // A minimised / zero-sized window: leave everything as it is and
      // rebuild when there is a real box again.
      if (boxW < 8 || boxH < 8) return;
      // The photographs stay native and sharp; only this disposable pane is
      // capped, so large and Retina displays never allocate a full-resolution
      // copy of the rain window.
      dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(MAX_PANE_PIXELS / (boxW * boxH)));
      const pxW = Math.floor(boxW * dpr);
      const pxH = Math.floor(boxH * dpr);

      wiper?.dispose();
      wiper = null;
      if (canvas.width !== pxW || canvas.height !== pxH) { canvas.width = pxW; canvas.height = pxH; }
      canvas.style.width = `${boxW}px`;
      canvas.style.height = `${boxH}px`;
      canvas.style.transition = '';
      canvas.style.opacity = '1';
      canvas.style.visibility = 'visible';

      ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, boxW, boxH);
      const painted = drawPane(ctx);

      // Map hero coordinates into photograph (mask) space with the same
      // cover geometry that just placed the pane.
      const photo = photoRef.current;
      const geo = photo ? coverOf(photo, boxW, boxH) : null;
      const mctx = geo ? maskContext() : null;
      if (geo && mctx) {
        const s = PANE_MASK_W / geo.dw;
        mctx.setTransform(s, 0, 0, s, -geo.ox * s, -geo.oy * s);
        if (painted && memory.touched && memory.mask) {
          // Cut the remembered wipe back out of the freshly drawn pane.
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out';
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(memory.mask, geo.ox, geo.oy, geo.dw, geo.dh);
          ctx.restore();
        }
      }

      // Reads the wipe back from the mask: seeds a rebuilt pane, and lets
      // the completion rule follow the pixels rather than a lagging grid.
      const sample = geo && memory.mask
        ? (columns: number, rows: number) => (memory.touched ? sampleMask(geo, columns, rows) : null)
        : null;

      wiper = createHeroWiper(ctx, {
        width: boxW,
        height: boxH,
        mirror: mctx,
        sample,
        onStart: () => { memory.touched = true; },
        onComplete: () => finishWipe(true),
      });
    };

    /**
     * Which grid cells of the CURRENT view are already wiped, read once from
     * the mask when the pane is rebuilt (never in the wipe's hot path).
     */
    const sampleMask = (geo: Cover, columns: number, rows: number) => {
      const mask = memory.mask;
      if (!mask) return null;
      try {
        const probe = document.createElement('canvas');
        probe.width = columns;
        probe.height = rows;
        const pctx = probe.getContext('2d', { willReadFrequently: true });
        if (!pctx) return null;
        const s = PANE_MASK_W / geo.dw;
        pctx.imageSmoothingEnabled = true;
        pctx.drawImage(mask, -geo.ox * s, -geo.oy * s, boxW * s, boxH * s, 0, 0, columns, rows);
        const data = pctx.getImageData(0, 0, columns, rows).data;
        const out = new Uint8Array(columns * rows);
        for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3] >= MASK_COVERED_ALPHA ? 1 : 0;
        probe.width = 1;
        probe.height = 1;
        return out;
      } catch {
        return null;
      }
    };

    const erase = (key: number, x: number, y: number, radius: number) =>
      wiper?.erase(key, x, y, radius);

    // Handed to the physics solver so every displaced letter carves its own
    // path through the rain, exactly like the ring does.
    bodyTrailRef.current = erase;

    const centre = () => {
      tx = boxW / 2;
      ty = boxH / 2;
      // A retarget must not carry feed-forward momentum with it.
      mVelX = 0;
      mVelY = 0;
      if (!primed) {
        primed = true;
        cx = tx;
        cy = ty;
      }
    };

    syncBox();
    measureRing();
    paintPane();
    centre();

    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.ready
      .then(() => {
        if (disposed) return;
        measureRing();
        if (!pointerSeen) centre();
      })
      .catch(() => {});

    // The glass is painted when the photograph has decoded, so it is never
    // drawn over an empty box and then repainted under the visitor's cursor.
    const plates = [photoRef.current].filter(
      (el): el is HTMLImageElement => !!el && !el.complete,
    );
    const onImgLoad = () => paintPane();
    plates.forEach((el) => el.addEventListener('load', onImgLoad));

    let resizeTimer = 0;
    let rzW = window.innerWidth;
    let rzH = window.innerHeight;
    const onResize = () => {
      // Height-only deltas under 160px are a phone URL bar, not a resize:
      // rebuilding the pane/box for them mid-scroll is pure hitch.
      const w = window.innerWidth;
      const h = window.innerHeight;
      const meaningful = Math.abs(w - rzW) > 1 || Math.abs(h - rzH) > 160;
      rzW = w; rzH = h;
      if (!meaningful) return;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        primed = false;
        syncBox();
        measureRing();
        paintPane();
        if (!pointerSeen) {
          centre();
        } else if (lastClientX >= 0) {
          // Keep the ring on the cursor through a resize instead of
          // retargeting it to the centre and letting it swim across.
          tx = lastClientX - boxLeft;
          ty = lastClientY - boxTop;
          primed = true;
        } else {
          primed = true;
        }
      }, 140);
    };
    window.addEventListener('resize', onResize, { passive: true });

    let pointerEver = false;
    let shown: boolean | null = null;

    let scrollTick = false;
    const onScroll = () => {
      if (scrollTick) return;
      scrollTick = true;
      requestAnimationFrame(() => {
        scrollTick = false;
        if (disposed) return;
        const prevLeft = boxLeft;
        const prevTop = boxTop;
        syncBox();
        // The ring and the eraser live in hero-local pixels. When the hero
        // moves under a stationary cursor, shift them by the same delta so
        // the ring never slides off the mouse and then springs back — that
        // slide-and-snap read as the ring jumping every time the page moved.
        const dx = boxLeft - prevLeft;
        const dy = boxTop - prevTop;
        if ((dx !== 0 || dy !== 0) && pointerSeen) {
          cx -= dx;
          cy -= dy;
        }
        // Re-anchor the target to the cursor's real client position too:
        // the same screen point is a different local point after a scroll.
        if (pointerSeen && !exiting && lastClientX >= 0) {
          const x = lastClientX - boxLeft;
          const y = lastClientY - boxTop;
          if (x < 0 || y < 0 || x > boxW || y > boxH) beginExit(x, y);
          else {
            tx = x;
            ty = y;
          }
        }
        // RULE: scrolling down into the next section until the hero has
        // fully left the screen clears the rain for the rest of the visit.
        if (!memory.cleared && !sealedRef.current && boxH >= 8 && boxTop + boxH <= 0) finishWipe(false);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    /**
     * Minimising, switching tabs or sleeping the machine can make the browser
     * discard a canvas's backing store. Coming back, rebuild the glass from
     * memory — the visitor sees exactly what they left.
     */
    const onVisible = () => {
      scheduleFrame();
      if (document.hidden || disposed || memory.cleared) return;
      paintPane();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    canvas.addEventListener('contextrestored', onVisible);

    /**
     * Leaving the hero is a squeegee stroke OFF the glass, not a lift.
     *
     * The ring trails the cursor on a spring. If erasing stopped the instant
     * the cursor crossed the edge, the ring would stop short of the wall
     * every time and the rim of the pane could never be wiped — the visitor
     * could never clear ALL of it. So on exit the ring finishes its travel
     * to the exit point on the wall (still wiping), and only then parks.
     */
    let exiting = false;
    let exitStarted = 0;
    const EXIT_MAX_MS = 450;

    const park = () => {
      exiting = false;
      pointerSeen = false;
      // Break only the ring's stroke; re-entering elsewhere must not wipe a
      // straight line of rain away from the old exit point. Letter trails
      // are keyed separately and are unaffected.
      wiper?.resetStroke(RING_STROKE);
      centre();
    };

    const beginExit = (x: number, y: number) => {
      if (!pointerSeen) { centre(); return; }
      if (exiting) return;
      exiting = true;
      exitStarted = performance.now();
      tx = Math.max(0, Math.min(boxW, x));
      ty = Math.max(0, Math.min(boxH, y));
      mVelX = 0;
      mVelY = 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || sealedRef.current) return;

      // Smoothed cursor velocity from the real event stream (client space —
      // translation-invariant, so scrolling cannot poison it). The frame
      // loop aims the spring this far ahead of the target; see TAU below.
      if (lastClientX >= 0) {
        const dtm = Math.max((performance.now() - lastMoveT) / 1000, 0.004);
        const rawVX = (e.clientX - lastClientX) / dtm;
        const rawVY = (e.clientY - lastClientY) / dtm;
        mVelX += (Math.max(-3200, Math.min(3200, rawVX)) - mVelX) * 0.28;
        mVelY += (Math.max(-3200, Math.min(3200, rawVY)) - mVelY) * 0.28;
      }
      lastMoveT = performance.now();
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const x = e.clientX - boxLeft;
      const y = e.clientY - boxTop;

      // Outside the hero: the ring finishes its stroke to the wall, then
      // parks back at centre and hands the cursor back to the site.
      if (x < 0 || y < 0 || x > boxW || y > boxH) {
        beginExit(x, y);
        return;
      }

      const first = !pointerSeen;
      if (first) {
        // First frame back inside. Without this the ring would spring across
        // the whole hero from wherever it was parked, wiping a stripe of rain
        // on the way — the single ugliest thing the old build did.
        cx = x;
        cy = y;
        vx = 0;
        vy = 0;
      }
      exiting = false;
      pointerEver = true;
      pointerSeen = true;
      tx = x;
      ty = y;
      if (first) {
        mVelX = 0;
        mVelY = 0;
      }
    };

    // The cursor left the browser window altogether (no pointermove ever
    // reports that): same squeegee-off-the-edge exit, instead of a ring
    // left hanging mid-hero.
    //
    // This must be `pointerleave` on the document ROOT. The previous
    // `pointerout` + null-relatedTarget test also fired whenever the element
    // under a stationary cursor was removed or rearranged — the split-flap
    // intro, the physics letters shoving glyphs around — so the ring kept
    // flying to the wall and teleporting back in the MIDDLE of the hero:
    // the cursor bouncing all over instead of following the mouse.
    // `pointerleave` on <html> fires only for a genuine window exit.
    const onWindowOut = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      beginExit(e.clientX - boxLeft, e.clientY - boxTop);
    };
    document.documentElement.addEventListener('pointerleave', onWindowOut, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    // Critically-damped spring (ζ = DAMP / 2√(STIFF·MASS) = 1.0, ω = 60 rad/s).
    // The old 300/30 trailed a fast cursor by 250–750 px — measured in a
    // real browser — so the ring whipped across the hero to catch up instead
    // of following it. At 1800/60 the raw ramp lag is ~33 ms of travel, and
    // the feed-forward below cancels even that. dt ≤ 0.032 stays inside the
    // explicit-integration stability bound (2/ω = 33 ms).
    const STIFF = 1800;
    const DAMP = 60;
    const MASS = 0.5;

    // The hero keeps a per-frame spring + writes running the whole page life,
    // which is wasted work once it has scrolled away — gate the loop on
    // visibility so sections below the hero never pay for it.
    let heroVisible = true;
    const io = new IntersectionObserver(
      ([entry]) => { heroVisible = !!entry?.isIntersecting; if (heroVisible) { lastT = 0; scheduleFrame(); } },
      { rootMargin: '10% 0px' },
    );

    // Sleeps when the hero is off screen; IO / visibilitychange restart it.
    const scheduleFrame = () => { if (disposed || raf) return; raf = requestAnimationFrame(frame); };
    const frame = (now: number) => {
      raf = 0;
      if (!heroVisible || document.hidden) { lastT = 0; return; }
      const dt = lastT ? Math.min((now - lastT) / 1000, 0.032) : 1 / 60;
      lastT = now;

      // Feed-forward: aim the spring exactly the distance it would lag a
      // ramping target (τ = DAMP/STIFF) ahead of the cursor, so riding a
      // fast sweep leaves the ring ON the mouse instead of trailing it and
      // snapping back. Velocity decays the instant the mouse stops, so the
      // aim falls back to the plain target with no visible overshoot.
      const TAU = DAMP / STIFF;
      mVelX *= Math.exp(-dt * 32);
      mVelY *= Math.exp(-dt * 32);
      const aimX = tx + Math.max(-72, Math.min(72, mVelX * TAU));
      const aimY = ty + Math.max(-72, Math.min(72, mVelY * TAU));

      // Four substeps keep the explicit integrator inside its stability
      // bound even on a dropped frame: the damping term needs
      // (DAMP/MASS)·h < 2, i.e. h < 16.7 ms — 32/4 = 8 ms with room to
      // spare. A single step at the dt clamp diverges (measured: the ring
      // slammed corner to corner).
      const h = dt / 4;
      for (let s = 0; s < 4; s++) {
        vx += ((-STIFF * (cx - aimX) - DAMP * vx) / MASS) * h;
        vy += ((-STIFF * (cy - aimY) - DAMP * vy) / MASS) * h;
        cx += vx * h;
        cy += vy * h;
      }

      // Hard clamp: the ring can never leave the hero rectangle.
      const r = radius;
      cx = Math.max(r, Math.min(boxW - r, cx));
      cy = Math.max(r, Math.min(boxH - r, cy));

      // Publish before anything reads it, so ring / eraser / physics all use
      // one identical position this frame.
      const c = cursorRef.current;
      c.x = cx;
      c.y = cy;
      c.r = radius;
      c.active = pointerSeen;

      ring.style.transform = `translate3d(${(cx - r).toFixed(2)}px, ${(cy - r).toFixed(2)}px, 0)`;

      // Visible while the pointer is in the hero, plus on landing — before the
      // first mouse move the ring sits at the centre as an invitation. What it
      // must NOT do is hang in the middle of the headline after you have moved
      // away; that reads as a stuck element, not a cursor.
      const show = primed && !sealedRef.current && (pointerSeen || !pointerEver);
      if (show !== shown) {
        shown = show;
        ring.style.opacity = show ? '1' : '0';
      }

      if (!show) { scheduleFrame(); return; }

      // Gentle continuous rotation of the label. Rotating the group (one
      // transform) instead of shifting text along the path keeps every frame
      // free of SVG text re-layout — the big lag source while sweeping. The
      // circumference-pinned label makes the loop seamless.
      spin = (spin + dt * 14) % 360;
      ringSpinRef.current?.setAttribute(
        'transform',
        `rotate(${spin.toFixed(2)} ${ringC} ${ringC})`,
      );

      // The ring is the squeegee: what its path crosses, it clears.
      if (pointerSeen) erase(RING_STROKE, cx, cy, radius);

      // Exit stroke complete (the ring has reached the wall): park it.
      if (exiting) {
        const ex = Math.max(r, Math.min(boxW - r, tx));
        const ey = Math.max(r, Math.min(boxH - r, ty));
        if (Math.hypot(cx - ex, cy - ey) < 1.5 || now - exitStarted > EXIT_MAX_MS) park();
      }
      scheduleFrame();
    };
    io.observe(hero);
    scheduleFrame();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      wiper?.dispose();
      io.disconnect();
      bodyTrailRef.current = null;
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onWindowOut);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
      canvas.removeEventListener('contextrestored', onVisible);
      window.clearTimeout(fadeTimer);
      plates.forEach((el) => el.removeEventListener('load', onImgLoad));
    };
  }, [interactive]);

  return (
    <section
      id="hero"
      ref={heroRef}
      className="relative h-screen w-screen min-h-[540px] flex items-center justify-center overflow-hidden bg-[#e6e4de]"
    >
      <div id="hero-stage" className="absolute inset-0 z-0">
        {/* The original photograph — the one plate every visitor lands on,
            and what the desktop wipe reveals. Never filtered, never
            re-rendered: this is the real me. */}
        <img
          ref={photoRef}
          src="/images/hero-landscape-1920.webp"
          srcSet="/images/hero-landscape-1280.webp 1280w, /images/hero-landscape-1920.webp 1920w, /images/hero-landscape-2560.webp 2559w, /images/hero-landscape-3840.webp 3840w, /images/hero-landscape-7680.webp 7680w"
          sizes="max(100vw, 142svh, 767px)"
          alt="Papi Raborife"
          className="hero-photo absolute inset-0 h-full w-full object-cover"
          width="2559"
          height="1803"
          loading="eager"
          fetchPriority="high"
          decoding="async"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
        {/* The stud. Positioned in image space by the earring effect, so it
            stays on the lobe at every viewport. Above the photograph, below
            the rain pane — on a desktop you have to wipe the window to find
            it. */}
        <div
          ref={earringRef}
          className="hero-earring absolute top-0 left-0 z-[1]"
          style={{ opacity: 0 }}
          aria-hidden
        />
        {/* The glass is a DESKTOP effect, and only a desktop effect: a pane of
            condensation painted straight onto the canvas, so the cursor ring
            and the flying letters can squeegee it away and clear the portrait
            underneath. There is no rain photograph anywhere — one plate of him
            on the page, one copy, no seam to slip. Touch, coarse-pointer and
            reduced-motion visitors land on the clean photograph: there is
            nothing to wipe with, so condensation they cannot clear is not an
            effect, it is a smudge. */}
        {interactive && (
          <canvas ref={eraserRef} className="hero-rain absolute inset-0 w-full h-full pointer-events-none z-[3]" aria-hidden />
        )}
      </div>

      {/* Ambient floating crosses */}
      <FloatingCross className="absolute top-[12%] left-[7%] z-20 hidden sm:block" size={38} duration={6.5} delay={0} />
      <FloatingCross className="absolute top-[18%] right-[11%] z-20 hidden md:block" size={24} duration={5.5} delay={0.5} />
      <FloatingCross className="absolute top-[32%] left-[15%] z-20 hidden md:block" size={28} duration={7} delay={0.3} />
      <FloatingCross className="absolute top-[8%] right-[26%] z-20 hidden lg:block" size={18} duration={6} delay={0.9} />
      <FloatingCross className="absolute bottom-[24%] right-[8%] z-20 hidden sm:block" size={30} duration={7.5} delay={0.2} />
      <FloatingCross className="absolute bottom-[16%] left-[11%] z-20 hidden sm:block" size={22} duration={5.8} delay={1} />
      <FloatingCross className="absolute top-[48%] left-[4%] z-20 hidden lg:block" size={16} duration={6.2} delay={1.2} />
      <FloatingCross className="absolute top-[58%] right-[17%] z-20 hidden md:block" size={20} duration={6.4} delay={0.8} />
      <FloatingCross className="absolute bottom-[38%] left-[22%] z-20 hidden lg:block" size={14} duration={5.2} delay={1.4} />
      <FloatingCross className="absolute top-[70%] left-[40%] z-20 hidden xl:block" size={16} duration={6.8} delay={0.6} />

      {/* Ambient floating waves */}
      <FloatingWave className="absolute top-[24%] right-[15%] z-20 hidden md:block" width={140} duration={7.5} delay={0} />
      <FloatingWave className="absolute top-[44%] left-[3%] z-20 hidden lg:block" width={110} duration={8.5} delay={0.4} />
      <FloatingWave className="absolute bottom-[32%] right-[5%] z-20 hidden md:block" width={130} duration={7} delay={0.9} />
      <FloatingWave className="absolute bottom-[14%] left-[17%] z-20 hidden sm:block" width={100} duration={8} delay={0.6} />
      <FloatingWave className="absolute top-[62%] right-[23%] z-20 hidden lg:block" width={90} duration={6.5} delay={1.1} />

      {/* Static scribbles for depth */}
      <ScribbleX data-hero-physics="deco" className="absolute top-[20%] left-[28%] w-6 h-6 z-20 opacity-50 rotate-12 hidden md:block" />
      <ScribbleUnderline data-hero-physics="deco" className="absolute top-[28%] right-[22%] w-28 h-3 z-20 opacity-60 rotate-3 hidden md:block" />

      <div className="relative z-10 text-center px-4 w-full max-w-[96vw]">
        <h1 className="sr-only">CRAFTING AWESOMENESS SINCE 2015</h1>
        <p className="hero-rise text-[10px] sm:text-xs md:text-sm font-bold tracking-[0.35em] uppercase mb-6 md:mb-8 text-[#9a9a93]">
          Papi Raborife
        </p>

        <div className="relative flex flex-col items-center justify-center w-full">
          <h1
            aria-hidden="true"
            className="hero-pop font-display text-[#f5f3ee] text-[clamp(2.2rem,10.8vw,10rem)] md:text-[clamp(3.5rem,8.6vw,9.5rem)] leading-[0.86] tracking-[-0.04em] whitespace-nowrap"
          >
            <HeroLetters text="CRAFTING" />
          </h1>

          <h1
            className="hero-fade font-display text-[clamp(2.2rem,10.8vw,10rem)] md:text-[clamp(3.5rem,8.6vw,9.5rem)] leading-[0.86] tracking-[-0.04em] max-w-full whitespace-nowrap"
            aria-hidden="true"
          >
            <SplitFlapText
              target="AWESOMENESS"
              startDelay={815}
              step={163}
              interval={70}
              inView={!sealed}
              onComplete={handleIntroComplete}
            />
          </h1>

          <h1
            aria-hidden="true"
            className="hero-pop hero-pop-late font-display text-[#d7ff4f] text-[clamp(2.2rem,10.8vw,10rem)] md:text-[clamp(3.5rem,8.6vw,9.5rem)] leading-[0.86] tracking-[-0.04em] whitespace-nowrap"
          >
            <HeroLetters text="SINCE 2015" />
          </h1>
        </div>
      </div>

      {/* CULTURE LED CREATIVE. No lime rim, no SVG path, no second circle:
          the label itself is the only body of the ring, orbiting the eraser
          centre, and the site's own lime cursor circle reads inside the
          orbit. The ring is still the squeegee — what its path crosses, it
          clears. No lens, no magnification: the rain wipes away, it does not
          enlarge. Only rendered where there is a real cursor. */}
      {interactive && (
        <div
          ref={ringRef}
          className="hero-ring absolute top-0 left-0 z-30 pointer-events-none"
          style={{ opacity: 0 }}
          aria-hidden
        >
          <svg width="100%" height="100%" className="absolute inset-0 overflow-visible block">
            {/* The label rides a circle around the invisible eraser centre. */}
            <g ref={ringSpinRef}>
              {/* Inter Black, not the mono. JetBrains Mono's bold is a
                  narrow-stemmed 700 and at this size it simply does not read
                  as bold — the label kept looking light however the weight
                  was declared. Inter ships a real 900, and a hairline stroke
                  in the same lime under the fill thickens the stems further
                  without touching the letterforms. Each glyph is placed
                  individually along the orbit (no <path>), so the loop is
                  seamless and the label can grow large without an SVG path
                  element in the DOM. */}
              {RING_TEXT.split('').map((ch, i) => (
                <text
                  key={i}
                  className="hero-ring-glyph"
                  fill="#d7ff4f"
                  stroke="#d7ff4f"
                  strokeWidth="0.7"
                  paintOrder="stroke"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontFamily="Inter, system-ui, sans-serif"
                  fontWeight="900"
                >
                  {ch}
                </text>
              ))}
            </g>
          </svg>
        </div>
      )}

      <div className="absolute left-4 sm:left-6 bottom-10 md:bottom-12 hidden md:flex flex-col gap-4 text-[10px] md:text-xs font-bold text-[#8f8f88] z-30">
        <Link to="/resume" className="hover:text-[#f5f3ee] transform -rotate-90 tracking-[0.2em]">
          RESUME
        </Link>
      </div>

      <div className="absolute right-4 sm:right-6 bottom-10 md:bottom-12 hidden md:flex items-center gap-2 text-[10px] font-bold text-[#8f8f88] tracking-[0.25em] z-30">
        <span>STUDIO MODE</span>
        <div className="flex gap-[2px] h-3 items-end">
          <div className="w-[2px] h-full bg-[#d7ff4f] animate-pulse" />
          <div className="w-[2px] h-1/2 bg-[#d7c4aa] animate-pulse" />
          <div className="w-[2px] h-3/4 bg-[#f5f3ee] animate-pulse" />
        </div>
      </div>
    </section>
  );
};

export default Hero;
