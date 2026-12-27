import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { getSmoothScroller } from '../../lib/smoothScroll';
import { ACT_SPAN, CAM, buildWorld } from './world';

/**
 * MY JOURNEY — the dossier, flown.
 *
 * The About page's second act. A ten-screen scroll track with a one-screen
 * sticky stage, and inside the stage a single three.js Points cloud of
 * ~28,000 grains laid out as one continuous place: Dobsonville, Maboneng and
 * the Umuzi studio, the Bree rank and the highway to Sandton, the Fuel studio
 * and the ridge, the hubs and the car, the 360 sphere and the horizon. The
 * camera flies through it on GSAP ScrollTrigger. It never cuts — the six acts
 * are just where the copy changes — which is the whole point: a career is not
 * eight separate slides, it is one long commute.
 *
 * Scroll is native and driven by ScrollTrigger with a scrub, so it is
 * bidirectional, works with Lenis (the site's inertial scroller) and on touch.
 * The grains are drawn in a shader: drift, twinkle, depth fade and size are
 * all vertex work, so the CPU per frame is one curve sample and a matrix.
 *
 * House rules kept: pure #050505, monochrome silver grain, acid lime spent
 * only on the chapter tags, the location line and the route tracker; dossier
 * typography; reduced motion honoured.
 */

type Act = {
  n: string;
  years: string;
  title: string;
  place: string;
  body: string;
};

export const ACTS: Act[] = [
  {
    n: '01',
    years: 'BEFORE FIRST LIGHT',
    title: 'Roots & the morning taxi',
    place: 'Dobsonville, Soweto',
    body: 'Dobsonville, before the sun. The HiAce idles at the corner, the door slides shut behind me, and the day starts the way a decade of them would — in a taxi, heading into town.',
  },
  {
    n: '02',
    years: '2015',
    title: 'Maboneng Precinct & Umuzi Academy',
    place: 'Joburg CBD → Maboneng',
    body: 'Umuzi Academy, 2015: graphic design, photography and videography. Two desks, a DSLR on three legs, a pair of softboxes and a brief that was always due on Friday.',
  },
  {
    n: '03',
    years: '2016 — 2019',
    title: 'Bree rank to FCB Joburg',
    place: 'Bree Street → Sandton',
    body: "Bree Street rank, north up the M1, into the Sandton skyline. FCB Joburg — Junior Art Director & Digital Designer, shaping concepts, graphics and websites for Coca-Cola, Toyota, Debonairs and South African Tourism.",
  },
  {
    n: '04',
    years: 'THE LENS',
    title: 'Fuel Content & Freelance',
    place: 'A studio floor → a quiet ridge',
    body: 'Behind the camera: cinematographer and editor at Fuel Content — crane, lens, waveform. Then freelance, and the quiet ridge outside Joburg where the work became entirely my own.',
  },
  {
    n: '05',
    years: '2019 — 2021',
    title: 'The Niche Guys & Monkey & Donkey',
    place: "M&C Saatchi Abel → the hubs",
    body: "M&C Saatchi Abel — Standard Bank and Nando's, big ideas and typography systems. The Niche Guys — print, social, ATL/BTL. Monkey & Donkey, AI agency: “A Curated Lifestyle Inspired by Audi.”",
  },
  {
    n: '06',
    years: '2022 — NOW',
    title: 'Ogilvy, Tau Foods, Bold Agency',
    place: 'Joburg → the horizon',
    body: 'Ogilvy Joburg, 360° campaigns. Tau Foods, UX/UI product systems. Bold Agency, now — over a decade of art direction, cinematography, AI advertising and product design, pointed at one horizon.',
  },
];

/** The route, as the tracker reads it. Soweto at one end, the horizon at the other. */
const STOPS = ['SOWETO', 'MABONENG', 'BREE → SANDTON', 'FUEL', 'THE HUBS', 'BOLD'];

const VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixel;
  varying float vAlpha;
  varying float vSeed;

  void main() {
    vSeed = aSeed;
    vec3 p = position;

    // Ambient drift: everything breathes a few centimetres. It is what makes
    // the world feel like air rather than like a model, and it costs nothing
    // because it happens on the GPU.
    float t = uTime * 0.35 + aSeed * 26.0;
    p.x += sin(t) * 0.085;
    p.y += sin(t * 1.31 + 1.7) * 0.075;
    p.z += cos(t * 0.87 + 0.4) * 0.085;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float depth = max(0.4, -mv.z);

    // Size falls off with distance; the clamp stops far dust from vanishing
    // entirely and keeps near grain from becoming blocks.
    float size = uSize * uPixel / depth;
    gl_PointSize = clamp(size, 1.1 * uPixel, 2.6 * uPixel);

    // Depth is brightness — the far city is a haze, the near ridge is silver.
    float far = 1.0 - smoothstep(70.0, 240.0, depth);
    float near = 1.0 - smoothstep(4.0, 26.0, depth) * 0.25;
    vAlpha = far * near * (0.62 + 0.38 * sin(uTime * 1.1 + aSeed * 40.0));

    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vSeed;

  void main() {
    // A soft round grain: additive white, brightest at the centre.
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = dot(d, d);
    if (r > 0.25) discard;
    float core = smoothstep(0.25, 0.02, r);
    // A trace of cold silver, never warm — the house is monochrome.
    vec3 col = mix(vec3(0.82, 0.86, 0.92), vec3(1.0), core);
    gl_FragColor = vec4(col, core * vAlpha * 0.92);
  }
`;

const smoothstep01 = (k: number) => k * k * (3 - 2 * k);

const Journey = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const [act, setAct] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!section || !track || !stage || !canvas) return;

    const reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ── three ─────────────────────────────────────────────────────────── */
    // No WebGL (an old browser, a headless test, a locked-down device): the
    // section degrades to its copy on black rather than to an error page.
    if (typeof WebGLRenderingContext === 'undefined') return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1400);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    } catch {
      return; // no WebGL: the copy still reads, the field is simply absent
    }
    renderer.setClearColor(0x050505, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const grainCount = () => {
      const w = window.innerWidth;
      if (w < 640) return 9000;
      if (w < 1100) return 16000;
      return 28000;
    };

    let world = buildWorld(grainCount());
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(world.positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(world.seeds, 1));

    const uniforms = {
      uTime: { value: 0 },
      uSize: { value: 30 },
      uPixel: { value: renderer.getPixelRatio() },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);

    const posCurve = new THREE.CatmullRomCurve3(CAM.map((c) => new THREE.Vector3(...c.pos)));
    const tgtCurve = new THREE.CatmullRomCurve3(CAM.map((c) => new THREE.Vector3(...c.tgt)));
    const camPos = new THREE.Vector3();
    const camTgt = new THREE.Vector3();

    const resize = () => {
      const w = stage.clientWidth || window.innerWidth;
      const h = stage.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      uniforms.uPixel.value = renderer.getPixelRatio();
      const want = grainCount();
      if (world.count < want * 0.6) {
        // Crossing into a bigger screen: rebuild once, at the new size.
        world = buildWorld(want);
        geometry.setAttribute('position', new THREE.BufferAttribute(world.positions, 3));
        geometry.setAttribute('aSeed', new THREE.BufferAttribute(world.seeds, 1));
      }
    };
    resize();

    /* ── the pointer leans the camera, it does not move the world ──────── */
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      ptr.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      ptr.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    /* ── scroll: ScrollTrigger scrubs a single number ──────────────────── */
    /* eslint-disable @typescript-eslint/no-explicit-any */
    let st: any = null;
    let stUpdate: (() => void) | null = null;
    const progress = { p: 0 };
    let stopTicker: (() => void) | null = null;
    let lenis: ReturnType<typeof getSmoothScroller> = null;
    let visible = true;
    let torn = false;
    let lastAct = -1;

    import('gsap').then(async (mod) => {
      if (torn) return;
      const gsap = mod.gsap ?? mod.default;
      const stMod = await import('gsap/ScrollTrigger');
      const ScrollTrigger = stMod.ScrollTrigger;
      gsap.registerPlugin(ScrollTrigger);
      stUpdate = () => ScrollTrigger.update();

      st = ScrollTrigger.create({
        trigger: track,
        start: 'top top',
        end: 'bottom bottom',
        // scrub does the easing, so the camera keeps travelling for a beat
        // after the wheel stops — inertia, like the site's own scroller.
        scrub: reduced ? true : 0.55,
        onUpdate: (self: { progress: number }) => {
          progress.p = self.progress;
        },
      });

      // Lenis drives window scroll itself, so ScrollTrigger must hear about it.
      lenis = getSmoothScroller();
      lenis?.on('scroll', stUpdate);

      const draw = (time: number) => {
        if (torn) return;
        uniforms.uTime.value = reduced ? 0 : time;

        if (!reduced) {
          ptr.x += (ptr.tx - ptr.x) * 0.06;
          ptr.y += (ptr.ty - ptr.y) * 0.06;
        }

        if (!visible) return;

        const actFloat = Math.min(5.999, Math.max(0, progress.p * ACTS.length));
        const idxAct = Math.floor(actFloat);
        const u = smoothstep01(actFloat - idxAct);
        const [from, to] = ACT_SPAN[idxAct];
        const idx = from + (to - from) * u;
        const t = idx / (CAM.length - 1);

        posCurve.getPoint(t, camPos);
        tgtCurve.getPoint(t, camTgt);

        // The lean. Two metres at most, in the camera's own frame of
        // reference: enough to feel like glass in front of the field.
        camPos.x += ptr.x * 0.9;
        camPos.y -= ptr.y * 0.45;
        if (!reduced) {
          camPos.y += Math.sin(time * 0.32) * 0.18;
          camTgt.x += ptr.x * 0.35;
        }

        camera.position.copy(camPos);
        camera.lookAt(camTgt);
        renderer.render(scene, camera);

        if (railRef.current) railRef.current.style.transform = `scaleY(${progress.p.toFixed(4)})`;
        if (idxAct !== lastAct) {
          lastAct = idxAct;
          setAct(idxAct);
        }
      };

      gsap.ticker.add(draw);
      stopTicker = () => gsap.ticker.remove(draw);
      ScrollTrigger.refresh();
    });

    /* ── only draw what is on screen ───────────────────────────────────── */
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
      },
      { rootMargin: '120px' },
    );
    io.observe(section);

    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    window.addEventListener('resize', resize);

    return () => {
      torn = true;
      stopTicker?.();
      st?.kill();
      if (lenis && stUpdate) lenis.off('scroll', stUpdate);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = ACTS[act];
  const last = act === ACTS.length - 1;

  return (
    <section
      ref={sectionRef}
      id="my-journey"
      aria-label="My journey, 2015 to now"
      className="relative w-full bg-[#050505] text-white"
    >
      {/* 1100vh of scroll, one screen of picture. */}
      <div ref={trackRef} className="relative h-[1100vh] w-full">
        <div ref={stageRef} className="sticky top-0 h-[100svh] w-full overflow-hidden bg-[#050505]">
          <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" aria-hidden />

          {/* Legibility backing: the grain stays visible across the whole
              screen, the type still reads over the brightest ridges. */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(125%_90%_at_62%_38%,transparent_30%,rgba(5,5,5,0.82)_100%)]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-[#050505] via-[#050505]/78 to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[70%] bg-gradient-to-r from-[#050505]/85 via-[#050505]/25 to-transparent md:w-[46%]" />

          {/* ── top rail ── */}
          <div className="absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-4 px-4 pt-[4.5rem] sm:px-6 md:px-10 md:pt-24">
            <p className="font-mono text-[9px] tracking-[0.32em] text-white/45 md:text-[10px]">
              DOSSIER // FILE: PR-2015
            </p>
            <p className="hidden font-mono text-[9px] tracking-[0.28em] text-white/35 sm:block md:text-[10px]">
              SOWETO — SANDTON — NOW
            </p>
          </div>

          {/* ── the copy ── */}
          <div className="absolute inset-x-0 bottom-0 z-20 px-4 pb-10 sm:px-6 md:px-10 md:pb-12">
            <div className="mx-auto max-w-[1600px]">
              <div key={act} className="journey-copy max-w-[36rem] md:max-w-[42rem]">
                <div className="flex items-end gap-4 md:gap-6">
                  <span className="journey-num font-mono text-[13vw] leading-[0.74] tracking-[-0.06em] text-[#C6F10E] md:text-[5.4vw]">
                    {current.n}
                  </span>
                  <div className="min-w-0 pb-1">
                    <p className="journey-line font-mono text-[9px] tracking-[0.3em] text-[#C6F10E]/90 md:text-[11px]">
                      {current.place.toUpperCase()}
                    </p>
                    <p className="journey-line font-mono text-[9px] tracking-[0.26em] text-white/40 md:text-[10px]">
                      {current.years}
                    </p>
                  </div>
                </div>

                <h2 className="journey-line mt-3 font-display text-[7.6vw] uppercase leading-[0.9] text-white md:text-[2.7vw]">
                  {current.title}
                </h2>
                <p className="journey-line mt-3 max-w-[50ch] text-[13px] leading-relaxed text-white/70 md:text-[15px]">
                  {current.body}
                </p>

                {last && (
                  <div className="journey-line mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 font-mono text-[10px] tracking-[0.22em] md:text-[11px]">
                    <a
                      href="https://read.cv"
                      target="_blank"
                      rel="noreferrer"
                      className="border-b border-[#C6F10E]/50 pb-1 text-[#C6F10E] transition-colors hover:border-[#C6F10E]"
                    >
                      READ.CV ↗
                    </a>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="border-b border-[#C6F10E]/50 pb-1 text-[#C6F10E] transition-colors hover:border-[#C6F10E]"
                    >
                      PRINT
                    </button>
                    <a
                      href="mailto:papiraborife@gmail.com"
                      className="text-white/60 transition-colors hover:text-white"
                    >
                      papiraborife@gmail.com
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── the route tracker: the edge of the sticky viewport ── */}
          <div className="absolute right-4 top-1/2 z-20 hidden -translate-y-1/2 md:right-6 md:block">
            <div className="flex items-stretch gap-3">
              <div className="relative w-[2px] bg-white/15">
                <div
                  ref={railRef}
                  className="absolute inset-x-0 top-0 h-full origin-top bg-[#C6F10E]"
                  style={{ transform: 'scaleY(0)' }}
                />
              </div>
              <ul className="flex flex-col justify-between gap-3 font-mono text-[8px] tracking-[0.22em] text-white/35">
                {STOPS.map((s, i) => (
                  <li
                    key={s}
                    className={`transition-colors duration-500 ${i === act ? 'text-[#C6F10E]' : ''}`}
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* mobile: the same route, flattened */}
          <div className="absolute inset-x-4 bottom-0 z-20 h-[2px] bg-white/12 md:hidden">
            <div
              className="h-full origin-left bg-[#C6F10E] transition-transform duration-200"
              style={{ transform: `scaleX(${(act + 1) / ACTS.length})` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
};

export default Journey;
