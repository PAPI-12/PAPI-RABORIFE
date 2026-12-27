import React, { useEffect, useRef, useState } from 'react';
import { useMouse } from '../context/MouseContext';

/* The lime circle's ring runs the SAME spring as the hero's orbiting label
   (Hero.tsx frame loop: STIFF 1800 / DAMP 60 / MASS 0.5 — critically damped,
   ω = 60 rad/s). Both chase the same mouse with the same feed-forward, so
   they move as one: a softer circle here led the orbit while moving and
   drifted out of it, and the old shared softness trailed a fast cursor by
   hundreds of pixels and whipped back — the ring "jumping around". */
const RING_STIFF = 1800;
const RING_DAMP = 60;
const RING_MASS = 0.5;
/* The dot used to be 1000/50/0.1 — ζ = 2.5 at ω = 100 rad/s, whose explicit
   Euler update DIVERGES at any real frame time (damping term (DAMP/MASS)·dt
   = 8.4 ≫ 2): after every fast move the dot vibrated off across the screen.
   This is ζ = 1 at ω ≈ 94 — the snap the old constants only nominally had —
   and it is integrated with the same four substeps as the ring. */
const DOT_STIFF = 880;
const DOT_DAMP = 18.8;
const DOT_MASS = 0.1;
// The spring's own ramp lag, cancelled by aiming this far ahead of the
// target (Hero.tsx uses DAMP/STIFF the same way).
const RING_TAU = RING_DAMP / RING_STIFF;
const DOT_TAU = DOT_DAMP / DOT_STIFF;

/**
 * Custom cursor.
 *
 * Two framer-motion springs used to run here on every route. It is now a
 * single rAF loop integrating two springs by hand and writing transforms
 * directly, which:
 *   - keeps the motion runtime off the critical path entirely,
 *   - never re-renders React while the pointer moves,
 *   - sleeps when the pointer is idle so it costs nothing at rest,
 *   - and only mounts at all on real fine-pointer devices.
 */
const CustomCursor: React.FC = () => {
  const { subscribe, position, cursorSize } = useMouse();
  const [enabled, setEnabled] = useState(false);
  const ringRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef(false);
  const wakeRef = useRef<() => void>(() => {});
  const sizeRef = useRef(cursorSize);
  sizeRef.current = cursorSize;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Re-evaluate on media changes, not once at mount: a page loaded while a
    // query was false (hybrid laptops, docking, remote desktops) must gain
    // the circle the moment the environment becomes eligible — otherwise the
    // site cursor never appears at all.
    const fine = window.matchMedia('(pointer: fine)');
    const hover = window.matchMedia('(hover: hover)');
    const evaluate = () => setEnabled(fine.matches && hover.matches);
    evaluate();
    fine.addEventListener('change', evaluate);
    hover.addEventListener('change', evaluate);
    return () => {
      fine.removeEventListener('change', evaluate);
      hover.removeEventListener('change', evaluate);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const ring = ringRef.current;
    const dot = dotRef.current;
    if (!ring || !dot) return;

    let rx = position.current.x;
    let ry = position.current.y;
    let rvx = 0;
    let rvy = 0;
    let dx = rx;
    let dy = ry;
    let dvx = 0;
    let dvy = 0;
    let raf = 0;
    let lastT = 0;
    let idle = 0;
    let size = 24;
    let lastSizePx = -1;
    let targetSize = 24;
    /**
     * Nothing shows until the visitor actually moves the pointer.
     *
     * Both springs start at (0, 0) — the top-left corner — so a cursor that
     * renders on mount either parks in the corner while the page loads or, on
     * the first mouse move, streaks the width of the screen from the corner to
     * the pointer to catch up. Either one reads as a broken cursor. `placed`
     * keeps the circle invisible until there is a real position to be at, and
     * teleports it there instead of springing to it.
     */
    let placed = false;
    let shown = false;
    // Previous target + smoothed target velocity for the feed-forward.
    let ptX = position.current.x;
    let ptY = position.current.y;
    let mvx = 0;
    let mvy = 0;

    const resolveSize = () =>
      hoverRef.current ? 60 : sizeRef.current === 'large' ? 56 : 24;

    /** Put both springs exactly on the pointer, with no travel. */
    const place = () => {
      rx = position.current.x;
      ry = position.current.y;
      rvx = 0; rvy = 0;
      dx = rx; dy = ry;
      dvx = 0; dvy = 0;
      ptX = rx; ptY = ry;
      mvx = 0; mvy = 0;
      placed = true;
    };

    // The native arrow hides only while the circle is really on screen (see
    // the `html.papi-custom-cursor` rule in index.css). Hiding it from mount
    // meant the first seconds of a visit had no cursor at all: the arrow was
    // gone and the circle had not been placed yet.
    const root = document.documentElement;

    const showCursor = (on: boolean) => {
      if (on === shown) return;
      shown = on;
      root.classList.toggle('papi-custom-cursor', on);
      ring.style.opacity = on ? '1' : '0';
      if (!on) {
        dot.style.opacity = '0';
        // Re-entering the window somewhere else must not drag the circle
        // across the screen from where it left.
        placed = false;
      }
      wake();
    };

    const step = (now: number) => {
      const dt = lastT ? Math.min((now - lastT) / 1000, 0.032) : 1 / 60;
      lastT = now;

      const tx = position.current.x;
      const ty = position.current.y;

      // Target velocity from this frame's displacement (mousemove events
      // update position.current between frames; the loop sleeps only when
      // nothing has moved, so a wake never sees a phantom jump). Smoothed
      // and clamped — the aim below rides this far ahead of the target so
      // a fast sweep leaves the circle ON the cursor, not trailing it.
      const rawVX = (tx - ptX) / dt;
      const rawVY = (ty - ptY) / dt;
      ptX = tx;
      ptY = ty;
      mvx += (Math.max(-2600, Math.min(2600, rawVX)) - mvx) * 0.25;
      mvy += (Math.max(-2600, Math.min(2600, rawVY)) - mvy) * 0.25;

      const aimRX = tx + Math.max(-56, Math.min(56, mvx * RING_TAU));
      const aimRY = ty + Math.max(-56, Math.min(56, mvy * RING_TAU));
      const aimDX = tx + Math.max(-28, Math.min(28, mvx * DOT_TAU));
      const aimDY = ty + Math.max(-28, Math.min(28, mvy * DOT_TAU));

      // Four substeps: with dt clamped to 32 ms a single explicit step puts
      // the damping term (DAMP/MASS)·h over its stability bound and the
      // springs vibrate apart (the old dot did exactly that — see the
      // constants above). 32/4 = 8 ms keeps both comfortably inside.
      const h = dt / 4;
      for (let s = 0; s < 4; s++) {
        rvx += ((-RING_STIFF * (rx - aimRX) - RING_DAMP * rvx) / RING_MASS) * h;
        rvy += ((-RING_STIFF * (ry - aimRY) - RING_DAMP * rvy) / RING_MASS) * h;
        rx += rvx * h;
        ry += rvy * h;

        dvx += ((-DOT_STIFF * (dx - aimDX) - DOT_DAMP * dvx) / DOT_MASS) * h;
        dvy += ((-DOT_STIFF * (dy - aimDY) - DOT_DAMP * dvy) / DOT_MASS) * h;
        dx += dvx * h;
        dy += dvy * h;
      }

      targetSize = resolveSize();
      size += (targetSize - size) * Math.min(1, dt * 14);

      ring.style.transform = `translate3d(${rx - size / 2}px, ${ry - size / 2}px, 0)`;
      const sizePx = Math.round(size);
      if (sizePx !== lastSizePx) {
        lastSizePx = sizePx;
        ring.style.width = `${sizePx}px`;
        ring.style.height = `${sizePx}px`;
      }
      dot.style.transform = `translate3d(${dx - 3}px, ${dy - 3}px, 0)`;
      dot.style.opacity = shown && sizeRef.current !== 'large' ? '1' : '0';

      const settled =
        Math.abs(rx - tx) < 0.1 &&
        Math.abs(ry - ty) < 0.1 &&
        Math.abs(dx - tx) < 0.1 &&
        Math.abs(dy - ty) < 0.1 &&
        Math.abs(size - targetSize) < 0.2;

      idle = settled ? idle + 1 : 0;
      if (idle > 6) {
        raf = 0;
        lastT = 0;
        return;
      }
      raf = requestAnimationFrame(step);
    };

    const wake = () => {
      if (!raf) {
        // Reset the velocity sampler at the CURRENT pointer: the loop may
        // have slept for seconds, and ptX/mvx from before the sleep would
        // otherwise read as one enormous velocity on the first frame —
        // the aim lunged ±120px ahead and snapped back ("jump on pickup").
        lastT = 0;
        ptX = position.current.x;
        ptY = position.current.y;
        mvx = 0;
        mvy = 0;
        raf = requestAnimationFrame(step);
      }
    };

    wakeRef.current = wake;

    /**
     * Every real pointer move: show the circle (first move after load, or
     * after a trip out of the window) and, if it has never been placed, put it
     * straight on the pointer rather than letting it fly in from the corner.
     */
    const onPointer = () => {
      if (!placed) place();
      showCursor(true);
      wake();
    };
    const unsubscribe = subscribe(onPointer);

    // Out of the browser window: the circle goes with the pointer. It used to
    // stay frozen against the last edge it touched, which reads as a stuck
    // element over the page.
    const hide = () => showCursor(false);
    document.documentElement.addEventListener('pointerleave', hide, { passive: true });
    window.addEventListener('blur', hide);

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const next =
        target.tagName === 'A' ||
        target.tagName === 'BUTTON' ||
        !!target.closest('a,button,[role="button"],.cursor-pointer');
      if (next === hoverRef.current) return;
      hoverRef.current = next;
      wake();
    };

    window.addEventListener('mouseover', handleMouseOver, { passive: true });
    if (placed) wake();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      unsubscribe();
      window.removeEventListener('mouseover', handleMouseOver);
      document.documentElement.removeEventListener('pointerleave', hide);
      window.removeEventListener('blur', hide);
      root.classList.remove('papi-custom-cursor');
    };
  }, [enabled, subscribe, position]);

  // The loop sleeps when idle; a size-mode change must wake it so the ring
  // actually resizes even if the pointer has not moved.
  useEffect(() => {
    if (enabled) wakeRef.current();
  }, [cursorSize, enabled]);

  if (!enabled) return null;

  return (
    <>
      <div
        ref={ringRef}
        className="custom-cursor fixed top-0 left-0 rounded-full border-[3px] border-[#d7ff4f] z-[9999] pointer-events-none"
        style={{ width: 24, height: 24, opacity: 0, willChange: 'transform', backfaceVisibility: 'hidden' }}
        aria-hidden
      />
      <div
        ref={dotRef}
        className="custom-cursor fixed top-0 left-0 w-1.5 h-1.5 bg-[#d7c4aa] rounded-full z-[9999] pointer-events-none"
        style={{ opacity: 0, willChange: 'transform' }}
        aria-hidden
      />
    </>
  );
};

export default CustomCursor;
