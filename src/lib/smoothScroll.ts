import type Lenis from 'lenis';

/**
 * Shared handle to the site's inertial scroller.
 *
 * The Lenis instance itself is created (and destroyed) in App.tsx — this
 * module only holds the reference so the pieces of the app that must
 * cooperate with it can reach it without importing App (which would make
 * an import cycle) or reaching through props.
 *
 * Cooperating call sites:
 *  - ScrollToTop (App.tsx): resets inertia on every route change.
 *  - useScrollLock: pauses the glide while a modal / menu owns the page.
 *  - WhatIDo: pauses the glide while the machine act holds the scroll.
 *  - Navbar wordmark: kills any in-flight glide before jumping to the top.
 */

let instance: Lenis | null = null;

/** Reference count of active holds (scroll locks + What I Do's hold). */
let holds = 0;

export function setSmoothScroller(lenis: Lenis | null): void {
  instance = lenis;
  // A hold can be taken before the scroller exists (the opening locks the
  // page on first mount); it must apply to the instance that arrives late.
  if (lenis && holds > 0) lenis.stop();
}

export function getSmoothScroller(): Lenis | null {
  return instance;
}

/**
 * Pause the inertial glide (reference-counted).
 *
 * `stop()` also resets Lenis to the real scroll position, so nothing can
 * glide on behind a lock and yank the page the moment it releases — the
 * classic "modal closes, page jumps" residual-inertia bug.
 */
export function holdSmoothScroller(): void {
  holds += 1;
  instance?.stop();
}

/** Release one hold; the glide resumes only when the last one lets go. */
export function releaseSmoothScroller(): void {
  holds = Math.max(0, holds - 1);
  if (holds === 0) instance?.start();
}
