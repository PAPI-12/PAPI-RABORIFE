import { useLayoutEffect, type RefObject } from 'react';

/**
 * Publish a sticky case-study sub-nav's height as `--casenav-h`.
 *
 * Every in-page anchor on the site resolves its `scroll-margin-top` to
 * `calc(var(--nav-h) + var(--casenav-h))` (index.css), so a section title
 * always lands below BOTH bars: the fixed site navbar and the sticky
 * case-study nav under it. Without this, clicking "Research" on the Tau
 * case study tucked the heading under the sub-nav.
 *
 * The variable exists only while the sub-nav is mounted, so regular pages
 * fall back to just the navbar height.
 */
export function useCasenavHeight<T extends HTMLElement>(ref: RefObject<T | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--casenav-h', `${el.offsetHeight}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--casenav-h');
    };
  }, [ref]);
}

export default useCasenavHeight;
