import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useScrollLock } from '../../hooks/useScrollLock';
import { CAMERAS, buildFormation, buildJitter } from './formations';

/**
 * THE ARC — the dossier, as a field of grain.
 *
 * Eight chapters, 2015 to now, on one cloud of eighteen thousand points that
 * re-forms between them. Scroll is the projector: the stage is sticky inside
 * an 800vh track, so a chapter lasts a screen of scrolling, the camera eases
 * between the poses in formations.ts, and the shapes themselves are
 * interpolated particle by particle — the skyline does not cut to the figures,
 * it *becomes* them.
 *
 * Everything that moves is written straight to the canvas from one rAF loop:
 * no per-frame React, no per-frame layout. React re-renders exactly once per
 * chapter — that is the only thing it is for here — and the progress rail is
 * a transform written by hand.
 *
 * Scroll is native (the track is a real 800vh element in a real scroller), so
 * trackpad momentum, touch flicks and the scrollbar all behave, and scrubbing
 * is bidirectional for free. The page behind is locked by useScrollLock,
 * which also parks Lenis so the wheel cannot advance a page that cannot move.
 */

type Chapter = {
  n: string;
  years: string;
  org: string;
  body: string;
};

/** The dossier, verbatim. Phase 03 carries no dates in the file, so it shows none. */
export const CHAPTERS: Chapter[] = [
  {
    n: '01',
    years: 'FEB — NOV 2015',
    org: 'Umuzi Academy / Umuzi Photo Club',
    body: 'Where it began—learning graphic design, visual storytelling, and building concepts against brief deliverables.',
  },
  {
    n: '02',
    years: 'FEB 2016 — JUL 2019',
    org: 'FCB Joburg (Sandton)',
    body: 'First agency role as Junior Art Director & Digital Designer—shaping concepts, graphics, and websites for Coca-Cola, Toyota, Debonairs, and South African Tourism.',
  },
  {
    n: '03',
    years: '',
    org: 'Fuel Content & Freelance',
    body: 'Stepping behind the lens as a cinematographer and editor at Fuel Content, followed by an independent freelance chapter.',
  },
  {
    n: '04',
    years: 'JUL 2019 — APR 2020',
    org: 'M&C Saatchi Abel',
    body: "Mid Art Director & Digital Designer—conceiving behavior-shifting big ideas and typography systems for Standard Bank and Nando's.",
  },
  {
    n: '05',
    years: 'JUN 2020 — APR 2021',
    org: 'The Niche Guys',
    body: 'UI/UX & Mid Art Director—maintaining CI consistency across print, social, and ATL/BTL campaigns.',
  },
  {
    n: '06',
    years: 'JAN — NOV 2022',
    org: 'Ogilvy Joburg (360 Campaigns)',
    body: 'Mid-Senior Art Director & Digital Designer—directing fast-turnaround above- and below-the-line 360° campaigns.',
  },
  {
    n: '07',
    years: 'MAR 2023 — 2026',
    org: 'Tau Foods (UX/UI)',
    body: 'UI/UX Designer—architecting the Tau Foods web and mobile product experience, prototypes, and API integrations.',
  },
  {
    n: '08',
    years: '2026 — NOW',
    org: 'Bold Agency',
    body: 'Leading UI/UX design across digital products and campaigns—blending over a decade of art direction, cinematography, AI advertising, and product systems.',
  },
];

const LIME = '#C6F10E';
const BG = '#050505';
/** Grains on a good screen. Below 1440 wide it drops, and phones get ~5k. */
const MAX_GRAINS = 18000;
const GRAIN_DENSITY = 62;

const smoothstep = (k: number) => k * k * (3 - 2 * k);

const AboutArc = ({ onClose }: { onClose: () => void }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState(0);

  // Page behind is frozen for as long as the dossier is open.
  useScrollLock();

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /**
   * One rAF loop for the whole field.
   *
   * The loop owns three clocks that are allowed to disagree: the scroll
   * (target), the projector (an eased copy of it, so a trackpad flick reads as
   * one movement instead of as its events), and the camera (the same copy,
   * plus a slow drift and the pointer's parallax). Everything else — the rail,
   * the phase, the grain — is derived from those three at draw time.
   */
  useEffect(() => {
    const scroller = scrollerRef.current;
    const canvas = canvasRef.current;
    if (!scroller) return;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    let target = 0;
    const onScroll = () => {
      const span = scroller.scrollHeight - scroller.clientHeight;
      target = span > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / span)) : 0;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    let dpr = 1;
    let W = 0;
    let H = 0;
    let count = 0;
    let P: Array<Float32Array<ArrayBufferLike>> = [];
    let jitter: Float32Array<ArrayBufferLike> = new Float32Array(0);
    let sx = new Float32Array(0);
    let sy = new Float32Array(0);
    let bucket = new Uint8Array(0);

    /** Stars are screen-space and never move with the world: they are the room. */
    const stars = Array.from({ length: 240 }, (_, i) => {
      let s = (i + 1) * 2654435761;
      s = (s ^ (s >>> 15)) >>> 0;
      const a = (s >>> 8) / 16777216;
      s = (s * 2246822519) >>> 0;
      const b = (s >>> 8) / 16777216;
      return [a, b, (s >>> 16) / 65536] as const;
    });

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const want = Math.min(MAX_GRAINS, Math.round((W * H) / GRAIN_DENSITY));
      if (want !== count) {
        count = want;
        P = CAMERAS.map((_, k) => buildFormation(k, count) as Float32Array<ArrayBufferLike>);
        jitter = buildJitter(count) as Float32Array<ArrayBufferLike>;
        sx = new Float32Array(count);
        sy = new Float32Array(count);
        bucket = new Uint8Array(count);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    let shown = 0;
    let phaseShown = -1;
    let raf = 0;
    let last = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(now - last, 60) : 16;
      last = now;

      // The eased projector. Reduced motion gets the raw position, so the
      // field still follows the scroll — it just does not lag behind it.
      const k = reduced ? 1 : 1 - Math.exp(-dt / 90);
      shown += (target - shown) * k;
      if (Math.abs(target - shown) < 0.0002) shown = target;

      pointer.x += (pointer.tx - pointer.x) * (1 - Math.exp(-dt / 240));
      pointer.y += (pointer.ty - pointer.y) * (1 - Math.exp(-dt / 240));

      const t = shown * (CAMERAS.length - 1);
      const k0 = Math.min(CAMERAS.length - 1, Math.floor(t));
      const k1 = Math.min(CAMERAS.length - 1, k0 + 1);
      const blend = smoothstep(Math.min(1, Math.max(0, t - k0)));
      const a = CAMERAS[k0];
      const b = CAMERAS[k1];

      // The pose: interpolated, then drifting very slowly on its own, then
      // leaned on by the pointer. Two degrees of parallax is enough to feel
      // like glass in front of the field rather than like a flat image.
      const yaw = a.yaw + (b.yaw - a.yaw) * blend + Math.sin(now * 0.00012) * 0.05 + pointer.x * 0.06;
      const tilt = a.tilt + (b.tilt - a.tilt) * blend + pointer.y * 0.035;
      const dist = a.dist + (b.dist - a.dist) * blend;
      const cy = Math.cos(yaw);
      const sy2 = Math.sin(yaw);
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      const unit = W > H ? H * 1.05 : W * 0.85;
      const focal = 1.65;
      const cx = W / 2;
      const mid = H * 0.5;

      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = BG;
      c.fillRect(0, 0, W, H);

      // The room.
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        const tw = 0.5 + 0.5 * Math.sin(now * 0.0008 + s[2] * 40);
        c.fillStyle = `rgba(255,255,255,${0.06 + tw * 0.22})`;
        c.fillRect(s[0] * W, s[1] * H, 1, 1);
      }

      const fa = P[k0];
      const fb = P[k1];

      for (let i = 0; i < count; i += 1) {
        const i3 = i * 3;
        const x = fa[i3] + (fb[i3] - fa[i3]) * blend;
        const y = fa[i3 + 1] + (fb[i3 + 1] - fa[i3 + 1]) * blend;
        const z = fa[i3 + 2] + (fb[i3 + 2] - fa[i3 + 2]) * blend;

        const x1 = x * cy - z * sy2;
        const z1 = x * sy2 + z * cy;
        const y2 = y * ct - z1 * st;
        const z2 = y * st + z1 * ct;
        const depth = dist + z2;
        if (depth < 0.2) {
          bucket[i] = 0;
          sx[i] = -1e4;
          continue;
        }
        const kk = focal / depth;
        sx[i] = cx + x1 * kk * unit + jitter[i * 2];
        sy[i] = mid - y2 * kk * unit + jitter[i * 2 + 1];
        // Depth is brightness: the horizon is dim, the near ridge is white.
        const near = Math.min(1, Math.max(0, 1.55 - depth * 0.42));
        bucket[i] = near > 0.72 ? 2 : near > 0.42 ? 1 : 0;
      }

      // Three passes, not eighteen thousand style changes: the grains are
      // grouped by depth into three alphas and each group is one fillStyle.
      const alphas = [0.2, 0.52, 0.95];
      const sizes = [0.9, 1.05, 1.25];
      for (let g = 0; g < 3; g += 1) {
        c.fillStyle = `rgba(255,255,255,${alphas[g]})`;
        const size = sizes[g];
        for (let i = 0; i < count; i += 1) {
          if (bucket[i] !== g) continue;
          const px = sx[i];
          if (px < -4 || px > W + 4) continue;
          const py = sy[i];
          if (py < -4 || py > H + 4) continue;
          c.fillRect(px, py, size, size);
        }
      }

      if (barRef.current) barRef.current.style.transform = `scaleX(${shown.toFixed(4)})`;
      const active = Math.min(CHAPTERS.length - 1, Math.floor(shown * CHAPTERS.length));
      if (active !== phaseShown) {
        phaseShown = active;
        setPhase(active);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', resize);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, []);

  const chapter = CHAPTERS[phase];
  const last = phase === CHAPTERS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Career dossier, 2015 to 2026"
      className="fixed inset-0 z-[9980] bg-[#050505]"
    >
      <div
        ref={scrollerRef}
        className="arc-scroll h-full w-full overflow-y-auto overflow-x-hidden overscroll-contain"
      >
        {/* The 800vh track: one screen of scrolling per chapter. */}
        <div className="relative h-[800svh]">
          <div className="sticky top-0 h-[100svh] w-full overflow-hidden">
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />

            {/* The room's falloff, and the floor the type sits on. */}
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(130%_95%_at_50%_42%,transparent_38%,rgba(5,5,5,0.9)_100%)]" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[46%] bg-gradient-to-t from-[#050505] via-[#050505]/80 to-transparent" />

            <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-5 md:p-8">
              <p className="font-mono text-[9px] tracking-[0.32em] text-white/40 md:text-[10px]">
                DOSSIER // FILE: PR-2015
              </p>
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                className="arc-close group flex items-center gap-2 rounded-full border border-white/25 px-4 py-2 font-mono text-[9px] tracking-[0.24em] text-white/70 transition-colors duration-300 hover:border-[#C6F10E] hover:text-[#C6F10E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C6F10E] md:text-[10px]"
              >
                SKIP / CLOSE
                <span aria-hidden className="transition-transform duration-300 group-hover:rotate-90">×</span>
              </button>
            </div>

            {/* The chapter. Keyed, so each new phase re-mounts and plays its
                own entrance rather than swapping text under a still frame. */}
            <div className="absolute inset-x-0 bottom-0 px-5 pb-16 md:px-10 md:pb-14">
              <div key={phase} className="arc-chapter max-w-[54rem]">
                <div className="flex items-end gap-4 md:gap-6">
                  <span
                    className="arc-num font-mono text-[15vw] leading-[0.72] tracking-[-0.06em] md:text-[7.2vw]"
                    style={{ color: LIME }}
                  >
                    {chapter.n}
                  </span>
                  <div className="min-w-0 pb-1">
                    {chapter.years ? (
                      <p className="arc-line font-mono text-[9px] tracking-[0.28em] text-[#C6F10E]/85 md:text-[11px]">
                        {chapter.years}
                      </p>
                    ) : (
                      <p className="arc-line font-mono text-[9px] tracking-[0.28em] text-[#C6F10E]/85 md:text-[11px]">
                        CINEMATOGRAPHY · EDITING
                      </p>
                    )}
                    <h2 className="arc-line mt-1 font-display text-[7.4vw] uppercase leading-[0.88] text-white md:text-[2.9vw]">
                      {chapter.org}
                    </h2>
                  </div>
                </div>
                <p className="arc-line mt-3 max-w-[52ch] text-[13px] leading-relaxed text-white/65 md:mt-4 md:text-[15px]">
                  {chapter.body}
                </p>
                {last && (
                  <Link
                    to="/about"
                    onClick={onClose}
                    className="arc-line mt-5 inline-flex items-center gap-2 border-b border-[#C6F10E]/50 pb-1 font-mono text-[10px] tracking-[0.24em] text-[#C6F10E] transition-colors hover:border-[#C6F10E] md:text-[11px]"
                  >
                    READ THE FULL PAGE
                    <span aria-hidden>→</span>
                  </Link>
                )}
              </div>

              {phase === 0 && (
                <p className="arc-hint mt-6 font-mono text-[9px] tracking-[0.3em] text-white/35 md:text-[10px]">
                  SCROLL ↓
                </p>
              )}
            </div>

            {/* The rail: one line, eight chapters, and the year at each end. */}
            <div className="absolute inset-x-0 bottom-0">
              <div className="mx-5 h-[2px] overflow-hidden bg-white/12 md:mx-10">
                <div
                  ref={barRef}
                  className="h-full w-full origin-left"
                  style={{ backgroundColor: LIME, transform: 'scaleX(0)' }}
                />
              </div>
              <div className="flex items-center justify-between px-5 pb-3 pt-2 font-mono text-[8px] tracking-[0.28em] text-white/35 md:px-10 md:text-[9px]">
                <span>2015</span>
                <span aria-live="polite">{`CHAPTER ${chapter.n} / 08`}</span>
                <span>2026</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AboutArc;
