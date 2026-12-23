import React, { useLayoutEffect, useRef } from 'react';

type Props = {
  /** What is on screen first. Fills the viewport. */
  over: React.ReactNode;
  /** What it dissolves into, already waiting in the same place. */
  under: React.ReactNode;
  /** 0 to 1, for anything underneath that wants to follow along. */
  reveal: React.RefObject<number>;
  /** Slides over `under` afterwards, while that stays pinned. */
  children?: React.ReactNode;
};

/** Of the pinned scroll, the part that dissolves; the rest is a breath. */
const SPAN = 0.87;

/**
 * One scene becoming the next without an edge crossing the screen.
 *
 * Both scenes are pinned in the same place. As the visitor scrolls, the light
 * goes out of the first from the foot upwards, across a feather most of a
 * screen tall, and the second is already standing there. `--reveal` is set on
 * the second one so its words can wait their turn (see .dissolve-words).
 */
const Dissolve: React.FC<Props> = ({ over, under, reveal, children }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const overRef = useRef<HTMLDivElement>(null);
  const underRef = useRef<HTMLDivElement>(null);
  const spaceRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current, top = overRef.current, below = underRef.current, space = spaceRef.current;
    if (!root || !top || !below || !space) return;
    let raf = 0;
    let was = -1;
    const place = () => {
      raf = 0;
      const span = space.offsetHeight * SPAN;
      const p = span > 0 ? Math.min(1, Math.max(0, -root.getBoundingClientRect().top / span)) : 0;
      if (p === was) return;
      was = p;
      reveal.current = p;
      below.style.setProperty('--reveal', p.toFixed(3));
      const from = -80 + 180 * Math.min(1, p / 0.85);
      const mask = p === 0 ? '' : `linear-gradient(to top, ${[[0, 0], [16, 0.06], [32, 0.24], [48, 0.56], [64, 0.86], [80, 1]]
        .map(([at, a]) => `rgba(0,0,0,${a}) ${(from + at).toFixed(1)}%`).join(',')})`;
      top.style.setProperty('mask-image', mask);
      top.style.setProperty('-webkit-mask-image', mask);
      top.style.pointerEvents = p > 0.55 ? 'none' : '';
      // Gone means gone: lifted right off the screen, so everything inside
      // that asks "am I still in view?" gets the honest answer and stops.
      top.style.transform = p === 1 ? 'translate3d(0,-101%,0)' : '';
      top.style.visibility = p === 1 ? 'hidden' : '';
      // The nav's black bar would draw the very line this is here to avoid.
      document.documentElement.toggleAttribute('data-dissolving', p > 0 && p < 0.9);
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(place); };
    // Someone tabbing to a control that is still behind the first scene.
    const focus = () => { if (was < 1) window.scrollTo(0, settledAt(root)); };
    place();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    below.addEventListener('focusin', focus);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      below.removeEventListener('focusin', focus);
      document.documentElement.removeAttribute('data-dissolving');
    };
  }, [reveal]);

  return (
    <div ref={rootRef} data-dissolve className="relative">
      <div className="sticky top-0 z-0">
        <div ref={underRef}>{under}</div>
        <div ref={overRef} className="absolute inset-x-0 top-0 z-20">{over}</div>
      </div>
      <div ref={spaceRef} data-dissolve-space aria-hidden="true" className="pointer-events-none h-[115svh]" />
      {children}
    </div>
  );
};

/** The scroll position at which the second scene has fully arrived. */
export const settledAt = (inside: Element): number => {
  const root = inside.closest('[data-dissolve]');
  if (!root) return window.scrollY + inside.getBoundingClientRect().top;
  const space = root.querySelector<HTMLElement>('[data-dissolve-space]');
  return Math.ceil(window.scrollY + root.getBoundingClientRect().top + (space?.offsetHeight ?? 0) * SPAN) + 1;
};

export default Dissolve;
