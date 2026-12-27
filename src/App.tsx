import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Link } from 'react-router-dom';
import Lenis from 'lenis';
import { MouseProvider } from './context/MouseContext';
import { setSmoothScroller, getSmoothScroller } from './lib/smoothScroll';
import Navbar from './components/Navbar';
import CustomCursor from './components/CustomCursor';
import ChopOpening from './components/ChopOpening';
import Home from './pages/Home';
import ErrorBoundary from './components/ErrorBoundary';

const Work = lazy(() => import('./pages/Work'));
const About = lazy(() => import('./pages/About'));
const Contact = lazy(() => import('./pages/Contact'));
const Cornetto = lazy(() => import('./pages/Cornetto'));
const TauFoods = lazy(() => import('./pages/TauFoods'));
const LouisVuitton = lazy(() => import('./pages/LouisVuitton'));
const Audi = lazy(() => import('./pages/Audi'));
const Nandos = lazy(() => import('./pages/Nandos'));
const Joshua = lazy(() => import('./pages/Joshua'));
const Vodacom = lazy(() => import('./pages/Vodacom'));
const Sars = lazy(() => import('./pages/Sars'));
const Resume = lazy(() => import('./pages/Resume'));
const NotFound = lazy(() => import('./pages/NotFound'));
const Privacy = lazy(() => import('./pages/Privacy'));
const HeroLab = lazy(() => import('./pages/HeroLab'));

/**
 * Open a page at the top of it. Every time, on every route.
 *
 * A single `scrollTo(0, 0)` in an effect is not enough, and the failure is
 * quiet: you click Louis Vuitton, and land half way down it.
 *
 *  - The browser's own `scrollRestoration` is "auto" by default and will put
 *    the offset back after our effect has run.
 *  - Route chunks are lazy. At the moment the pathname changes the incoming
 *    page is still a short Suspense fallback; the real, tall page mounts a
 *    frame or two later, and the offset has to be re-asserted once it has.
 *  - Any stray `scroll-behavior: smooth` on the document turns the jump into
 *    an animation that the very next render interrupts. We force `auto` for
 *    the duration of the jump rather than trusting no one has set it.
 */
/**
 * Land on the hero.
 *
 * The opening ends on the top of the homepage and on nothing else. It cannot
 * assume it is already there: the browser may have restored an offset or
 * honoured an anchor in the URL before React was listening, and the address
 * bar collapsing on a phone changes what "the top" is. So the jump is made
 * here, and re-asserted for a beat afterwards, because the hero's own images
 * and intro can change the height of what is above it.
 */
export const landOnHero = () => {
  getSmoothScroller()?.reset();
  const root = document.documentElement;
  const prev = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, 0);
  root.style.scrollBehavior = prev;
};

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useLayoutEffect(() => {
    const jump = () => {
      // Kill any in-flight Lenis glide FIRST: its rAF loop would otherwise
      // keep writing the previous page's offset for a frame or two after the
      // jump — the residual inertia that made arrivals land mid-page.
      getSmoothScroller()?.reset();
      const root = document.documentElement;
      const prev = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      window.scrollTo(0, 0);
      root.style.scrollBehavior = prev;
    };
    // Immediately, and then re-asserted across the lazy route's mount so a
    // page that lengthens after the first jump can never leave you mid-page.
    jump();
    const raf = requestAnimationFrame(jump);
    const settle = window.setTimeout(jump, 140);
    const late = window.setTimeout(jump, 520);
    const later = window.setTimeout(jump, 1100);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      window.clearTimeout(late);
      window.clearTimeout(later);
    };
  }, [pathname]);

  return null;
};

const PageFallback = () => (
  <div className="min-h-screen bg-[#000000]" aria-hidden />
);

/**
 * Route chunks are fetched once the browser is genuinely idle — never during
 * the hero's first impression. By the time anyone clicks a link the chunk is
 * already in memory, so the matrix panel is never left covering an empty
 * Suspense fallback, and no route feels like it "loads".
 */
const routePrefetchers = [
  () => import('./pages/Work'),
  () => import('./pages/About'),
  () => import('./pages/Contact'),
  () => import('./pages/Resume'),
  () => import('./pages/Cornetto'),
  () => import('./pages/TauFoods'),
  () => import('./pages/LouisVuitton'),
  () => import('./pages/Audi'),
  () => import('./pages/Nandos'),
  () => import('./pages/Joshua'),
  () => import('./pages/Vodacom'),
  () => import('./pages/Sars'),
  () => import('./pages/Privacy'),
  () => import('./pages/NotFound'),
];

const useRoutePrefetch = (enabled: boolean) => {
  useEffect(() => {
    if (!enabled) return;
    // Phones keep their bandwidth and first-scroll parse budget: chunks
    // still load on demand when a link is actually tapped. Slow/data-saver
    // connections on any device skip the speculative downloads too.
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (
      window.matchMedia('(pointer: coarse)').matches ||
      conn?.saveData ||
      conn?.effectiveType === 'slow-2g' ||
      conn?.effectiveType === '2g' ||
      conn?.effectiveType === '3g'
    ) return;
    let cancelled = false;
    let i = 0;
    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    const idle = (cb: () => void) => {
      const w = window as IdleWindow;
      if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(cb, { timeout: 2500 });
      else window.setTimeout(cb, 400);
    };
    // One chunk per idle slice, so prefetching can never contend with a
    // scroll or an animation frame.
    const pump = () => {
      if (cancelled || i >= routePrefetchers.length) return;
      routePrefetchers[i++]().catch(() => {});
      idle(pump);
    };
    const kick = window.setTimeout(() => idle(pump), 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(kick);
    };
  }, [enabled]);
};

/**
 * Scroll progress bar.
 *
 * Was framer-motion's useScroll + useSpring. That pulled the whole motion
 * runtime onto the initial route just to scale one div. It is now a passive,
 * rAF-throttled scroll listener writing a single transform.
 */
const ScrollProgress: React.FC = () => {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ticking = false;
    const write = () => {
      ticking = false;
      const bar = barRef.current;
      if (!bar) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      bar.style.transform = `scaleX(${p})`;
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(write);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    write();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return <div ref={barRef} className="scroll-progress fixed top-0 left-0 right-0 h-1 bg-accent z-50" aria-hidden />;
};

const AppContent: React.FC = () => {
  /**
   * Inertial scrolling — Lenis, configured once here.
   *
   * Replaces the old hand-rolled wheel interceptor (hooks/useSmoothScroll),
   * which fought every other scroll writer on the page. Lenis drives the
   * real scroll position, so scroll events, IntersectionObservers, sticky
   * headers and anchor jumps all keep working untouched; it only smooths
   * the wheel/trackpad gesture itself.
   *
   *  - `lerp: 0.08` gives the weighted, gliding feel; programmatic
   *    travels (anchor glides) run 1.5s on an expo-out curve — the same
   *    settle the wheel glide lands with, slowed to the site's calm
   *    tempo (the mont-fort register: long expo settles, one motion).
   *  - Reduced-motion visitors get native scrolling — no instance at all.
   *  - Destroyed on unmount: listeners, rAF loop and root classes go with it.
   */
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const lenis = new Lenis({
      lerp: 0.08,
      duration: 1.5,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    });
    setSmoothScroller(lenis);

    let rafId = requestAnimationFrame(function raf(time: number) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    });

    /**
     * What I Do's compact collapse moves the document under the visitor's
     * feet and announces it (see enterCompact). Re-sync the glide to the
     * corrected offset in the same task, so an in-flight wheel animation
     * can never pull the page back toward the pre-collapse position.
     */
    const onScrollShift = (e: Event) => {
      const dy = Number((e as CustomEvent<number>).detail) || 0;
      if (dy) lenis.reset();
    };

    /**
     * In-page anchors (#section) GLIDE on the expo curve instead of
     * teleporting (the old reset+native-jump read as a snap). The one
     * exception is the home page itself: a glided journey there travels
     * THROUGH the pinned What I Do sequence, which re-arms under it (the
     * same hazard as the navbar wordmark) — home anchors keep the
     * instant jump, and case-study anchors (the only ones that exist)
     * glide. Offset comes from the live bar heights, exactly as
     * scroll-padding-top positions native jumps.
     */
    const onAnchorClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.pathname !== window.location.pathname || !url.hash) return;
      if (window.location.pathname === '/') { lenis.reset(); return; }
      let id = '';
      try { id = decodeURIComponent(url.hash).slice(1); } catch { return; }
      const target = id ? document.getElementById(id) : null;
      if (!target) { lenis.reset(); return; }
      const rootStyle = getComputedStyle(document.documentElement);
      const offset = -((parseFloat(rootStyle.getPropertyValue('--nav-h')) || 0) +
        (parseFloat(rootStyle.getPropertyValue('--casenav-h')) || 0));
      e.preventDefault();
      try { window.history.pushState(null, '', url.hash); } catch { /* hash is cosmetic here */ }
      lenis.scrollTo(target, { offset, duration: 1.6 });
    };

    window.addEventListener('papi:scroll-shift', onScrollShift);
    // Not passive: the glide path must preventDefault the native jump.
    window.addEventListener('click', onAnchorClick, { capture: true });

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('papi:scroll-shift', onScrollShift);
      window.removeEventListener('click', onAnchorClick, { capture: true });
      lenis.destroy();
      setSmoothScroller(null);
    };
  }, []);

  const location = useLocation();
  /**
   * The CHOP opening plays once per page load, and only for arrivals on the
   * homepage: deep links go straight to their page, and coming back Home from
   * inside the site never replays it. Reduced-motion visitors skip it.
   */
  const [opening, setOpening] = useState(
    () => location.pathname === '/' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  /**
   * The vault plays over a sealed homepage, and it lets go in two moves.
   * `sealed` lifts the moment the splash has drawn back far enough to show
   * the rain pane, so the hero's own headline rises *through* the last of the
   * water instead of after it. `opening` — the overlay itself, and the inert
   * page under it — lasts until the sheet has finished running off.
   */
  const [sealed, setSealed] = useState(opening);
  const handleReveal = useCallback(() => {
    setSealed(false);
    // The instant the hero goes live under the water, it is the hero at the
    // top of the page. Not whatever a restored offset, a hash, or a focused
    // button left the document at.
    landOnHero();
    requestAnimationFrame(landOnHero);
  }, []);
  /**
   * The overlay is gone — the homepage is open. Whatever the document offset
   * was when it lifted, it is the hero now and only the hero.
   */
  const handleOpened = useCallback(() => {
    setOpening(false);
    setSealed(false);
    landOnHero();
    requestAnimationFrame(landOnHero);
    window.setTimeout(landOnHero, 160);
    window.setTimeout(landOnHero, 520);
  }, []);
  /**
   * The vault plays over the top of the homepage — never over wherever the
   * browser decided to put the document on the way in (a restored offset, an
   * anchor in the URL, a phone that had already scrolled). The water drains
   * onto the hero and nothing above or below it.
   */
  useEffect(() => {
    if (!opening) return;
    landOnHero();
    const raf = requestAnimationFrame(landOnHero);
    const settle = window.setTimeout(landOnHero, 240);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(settle); };
  }, [opening]);

  // Browser back/forward mid-opening: the homepage is gone, so is its door.
  useEffect(() => {
    if (location.pathname !== '/') { setOpening(false); setSealed(false); }
  }, [location.pathname]);

  useRoutePrefetch(!opening);
  /**
   * The reveal belongs to the transition, not to arriving at the site. On a
   * cold load the hero runs its own intro, so replaying page-enter on top of
   * it would only hold the largest text on the page back by another beat.
   */
  const firstPaint = useRef(true);
  useEffect(() => { firstPaint.current = false; }, []);

  return (
    <div className="relative min-h-screen bg-[#000000] mix-grain" data-opening={sealed || undefined}>
      {opening && <ChopOpening onReveal={handleReveal} onDone={handleOpened} />}
      <ScrollProgress />
      <CustomCursor />
      <div inert={opening}><Navbar /></div>
      {/* `relative` WITHOUT a z-index: page content must participate in the
          root stacking context so full-screen layers inside the route (Audi
          modals, LV lightbox, Tau prototype) can rise above the fixed navbar
          and grain instead of being trapped underneath them by this wrapper's
          old `z-10`. */}
      <main className="relative" inert={opening}>
        <Suspense fallback={<PageFallback />}>
          {/* Keyed on the path so every arrival replays the reveal: the new
              page's typography rises through the contracting matrix panel
              rather than simply being there. */}
          <div key={location.pathname} className={firstPaint.current ? undefined : 'page-enter'}>
            <Routes location={location}>
              <Route path="/" element={<Home sealed={sealed} />} />
              <Route path="/work" element={<Work />} />
              <Route path="/about" element={<About />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/work/cornetto" element={<Cornetto />} />
              <Route path="/work/tau-foods" element={<TauFoods />} />
              <Route path="/work/louis-vuitton" element={<LouisVuitton />} />
              <Route path="/work/audi" element={<Audi />} />
              <Route path="/work/nandos" element={<Nandos />} />
              <Route path="/work/joshua" element={<Joshua />} />
              <Route path="/work/vodacom" element={<Vodacom />} />
              <Route path="/work/sars" element={<Sars />} />
              <Route path="/resume" element={<Resume />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/_lab" element={<HeroLab />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </div>
        </Suspense>
      </main>
      <footer className="site-footer relative z-10 border-t border-white/10 py-8 text-center text-[11px] uppercase tracking-[0.3em] text-[#8f8f88] bg-[#000000]">
        <p>© {new Date().getFullYear()} Papi Raborife — Crafted with culture, clarity and motion. <Link to="/privacy" className="hover:text-[#d7ff4f]">Privacy</Link></p>
      </footer>
    </div>
  );
};

const App: React.FC = () => {
  return (
    <Router>
      <MouseProvider>
        <ErrorBoundary>
          <ScrollToTop />
          <AppContent />
        </ErrorBoundary>
      </MouseProvider>
    </Router>
  );
};

export default App;
