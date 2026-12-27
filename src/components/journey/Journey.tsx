import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

/**
 * MY JOURNEY — the dossier, in stipple.
 *
 * Six keyframes, six chapters. Each frame is sampled into a 320 × 180 grid of
 * grains (57,600 of them), and every grain takes its size, its opacity and its
 * depth from the brightness of the pixel it stands for. Nothing is modelled:
 * there is no box, no wireframe, no stick figure anywhere in this file. What
 * is on screen is the photograph itself, cut into dust.
 *
 * Scrolling does not move a camera through a world — it morphs one frame into
 * the next. Two weight uniforms carry the cross-dissolve, and while a morph is
 * in flight every grain is scattered outward by its own random offset, so the
 * picture comes apart and re-forms rather than simply fading. That scatter is
 * what makes it read as particles changing their mind instead of a slideshow.
 *
 * The mouse does two things: it pushes grains aside wherever it passes, and
 * because brighter grains sit nearer the lens, moving the cursor slides the
 * near ones further than the far ones — parallax out of a flat image.
 *
 * HOW THE SCROLL WORKS, and why it is measured rather than delegated.
 *
 * The first version handed progress to a ScrollTrigger scrub. ScrollTrigger
 * caches the start and end of its trigger when it is created, so anything that
 * changed the page height afterwards — a hero image landing, a webfont
 * reflowing the copy, the sticky stage resizing on a mobile URL bar — left it
 * scrubbing against stale geometry. The visible symptom was the one reported:
 * the section played once and then let you scroll straight past it, skipping
 * chapters, and it never came back.
 *
 * So progress is measured, every frame, from the DOM: how far the track's top
 * has travelled above the viewport top, over the track's scrollable height.
 * Nothing is cached, nothing needs refreshing, resizing re-measures for free,
 * and scrolling back up runs the journey backwards because it is the same
 * measurement. The smoothing that a scrub used to give is done here as an
 * exponential ease on the measured value — time-based, so it behaves
 * identically at 30fps and 144fps, and it can never overshoot into a different
 * chapter.
 *
 * If WebGL never arrives, or the context is lost, the stage is still a lit
 * black room with the dossier copy on it — never a hole in the page.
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
    place: 'M&C Saatchi Abel → the hubs',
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

/** The stipple grid: 320 × 180 = 57,600 grains a frame. */
const GW = 320;
const GH = 180;
const COUNT = GW * GH;

/** The frames, in chapter order. */
const FRAMES = [1, 2, 3, 4, 5, 6].map((i) => `/journey/act${i}.jpg`);

const VERT = /* glsl */ `
  attribute vec2 aGrid;
  attribute float aS0;
  attribute float aS1;
  attribute float aS2;
  attribute float aS3;
  attribute float aS4;
  attribute float aS5;

  uniform float uW0;
  uniform float uW1;
  uniform float uW2;
  uniform float uW3;
  uniform float uW4;
  uniform float uW5;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixel;
  uniform float uAspect;
  uniform float uHover;
  uniform float uDepth;
  uniform float uScatter;
  uniform vec2 uPointer;

  varying float vAlpha;

  void main() {
    // the frame's own light, in the mix the scroll is asking for
    float s = aS0 * uW0 + aS1 * uW1 + aS2 * uW2 + aS3 * uW3 + aS4 * uW4 + aS5 * uW5;

    // clip-space position of this grain's cell
    vec2 p = vec2((aGrid.x - 0.5) * 2.0, (0.5 - aGrid.y) * 2.0);

    // ambient: the whole picture breathes, a couple of pixels at a time
    float t = uTime * 0.45;
    p.x += sin(t + aGrid.y * 7.3) * 0.0028;
    p.y += cos(t * 0.78 + aGrid.x * 6.1) * 0.0028;

    // depth: brightness stands toward the lens, and two grains never agree
    float noise = fract(sin(aGrid.x * 127.1 + aGrid.y * 311.7) * 43758.5453);
    float z = s * uDepth + (noise - 0.5) * uDepth * 0.55;

    // a morph throws the grains off their marks, then gathers them again
    vec2 dir = vec2(
      fract(sin(aGrid.x * 269.5 + aGrid.y * 183.3) * 43758.5453) - 0.5,
      fract(sin(aGrid.x * 419.2 + aGrid.y * 371.9) * 43758.5453) - 0.5
    );
    p += dir * uScatter;

    // the cursor: pushed aside where it passes, and lifted by the near grains
    vec2 d = (p - uPointer) * vec2(uAspect, 1.0);
    float dist = length(d);
    float infl = (1.0 - smoothstep(0.0, 0.5, dist)) * uHover;
    p += normalize(d + 1e-5) * infl * 0.045;
    p += vec2(uPointer.x, -uPointer.y) * z * 0.05;

    gl_Position = vec4(p, 0.0, 1.0);

    float size = uSize * uPixel * (0.42 + s * 1.3) * (1.0 + infl * 1.1);
    gl_PointSize = clamp(size, 1.0 * uPixel, 4.2 * uPixel);

    // a dark pixel is not drawn at all: the silhouette stays crisp
    vAlpha = smoothstep(0.06, 0.55, s) * (0.4 + s * 0.62) * (1.0 + infl * 1.6);
  }
`;

const FRAG = /* glsl */ `
  varying float vAlpha;

  void main() {
    vec2 q = gl_PointCoord - vec2(0.5);
    float r = dot(q, q);
    if (r > 0.25) discard;
    float core = smoothstep(0.25, 0.02, r);
    gl_FragColor = vec4(vec3(0.96, 0.975, 1.0), core * vAlpha);
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixel;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.12 + aSeed * 12.0) * 0.06;
    p.x += cos(uTime * 0.09 + aSeed * 21.0) * 0.05;
    vec4 clip = vec4(p.xy, 0.0, 1.0);
    gl_Position = clip;
    gl_PointSize = (0.9 + aSeed * 1.5) * uPixel;
    vAlpha = 0.1 + aSeed * 0.18;
  }
`;

const DUST_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - vec2(0.5);
    if (dot(q, q) > 0.25) discard;
    gl_FragColor = vec4(vec3(0.9, 0.94, 1.0), vAlpha);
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

    // Headless runs (the smoke test) have no WebGL at all. The copy is the
    // fallback, so leave quietly rather than throwing on construction.
    if (typeof WebGLRenderingContext === 'undefined') return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    // Clip space is the picture frame: an orthographic camera at unit scale
    // means a grain's grid coordinate is its final screen coordinate.
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const shared = {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(2, 2) },
      uHover: { value: 0 },
      uAspect: { value: 1 },
      uPixel: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uSize: { value: 2.4 },
      uDepth: { value: 0.05 },
      uScatter: { value: 0 },
      uW0: { value: 1 },
      uW1: { value: 0 },
      uW2: { value: 0 },
      uW3: { value: 0 },
      uW4: { value: 0 },
      uW5: { value: 0 },
    };

    /* ── the grid ─────────────────────────────────────────────────────── */
    const grid = new Float32Array(COUNT * 2);
    for (let y = 0; y < GH; y += 1) {
      for (let x = 0; x < GW; x += 1) {
        const i = y * GW + x;
        grid[i * 2] = (x + 0.5) / GW;
        grid[i * 2 + 1] = (y + 0.5) / GH;
      }
    }

    const shades = FRAMES.map(() => new Float32Array(COUNT));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geometry.setAttribute('aGrid', new THREE.BufferAttribute(grid, 2));
    const shadeAttrs = shades.map((arr, i) => {
      const attr = new THREE.BufferAttribute(arr, 1);
      geometry.setAttribute(`aS${i}`, attr);
      return attr;
    });

    const material = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    const cloud = new THREE.Points(geometry, material);
    cloud.frustumCulled = false;
    scene.add(cloud);

    /* ── the dust that floats in front of the picture ──────────────────── */
    const DUST = 900;
    const dustPos = new Float32Array(DUST * 3);
    const dustSeed = new Float32Array(DUST);
    for (let i = 0; i < DUST; i += 1) {
      dustPos[i * 3] = Math.random() * 2 - 1;
      dustPos[i * 3 + 1] = Math.random() * 2 - 1;
      dustPos[i * 3 + 2] = 0;
      dustSeed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));
    const dustMat = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uPixel: shared.uPixel },
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    scene.add(dust);

    /* ── sampling the frames ───────────────────────────────────────────── */
    const pixels: ImageData[] = [];
    let loaded = 0;

    // Each frame is exposed to the same ceiling, using its own highlights,
    // so a dark frame is not lost and a bright one is not blown to paper.
    const expose = (arr: Float32Array) => {
      const probe: number[] = [];
      for (let i = 0; i < arr.length; i += 3) if (arr[i] > 0.05) probe.push(arr[i]);
      probe.sort((a, b) => a - b);
      const mid = probe[Math.floor(probe.length * 0.7)] || 0.5;
      const gain = Math.min(2.0, Math.max(0.9, 0.55 / Math.max(0.08, mid)));
      for (let i = 0; i < arr.length; i += 1) arr[i] = Math.min(1, arr[i] * gain);
    };

    const sample = () => {
      const aspect = (stage.clientWidth || 1) / Math.max(1, stage.clientHeight || 1);
      const frameRatio = 16 / 9;
      // cover, never letterbox: the frame always fills the stage
      let uw = 1;
      let vh = 1;
      let u0 = 0;
      let v0 = 0;
      if (aspect > frameRatio) {
        vh = frameRatio / aspect;
        v0 = (1 - vh) / 2;
      } else {
        uw = aspect / frameRatio;
        u0 = (1 - uw) / 2;
      }
      pixels.forEach((img, a) => {
        const { data, width, height } = img;
        const arr = shades[a];
        for (let y = 0; y < GH; y += 1) {
          const sy = Math.min(height - 1, Math.max(0, Math.floor((v0 + ((y + 0.5) / GH) * vh) * height)));
          for (let x = 0; x < GW; x += 1) {
            const sx = Math.min(width - 1, Math.max(0, Math.floor((u0 + ((x + 0.5) / GW) * uw) * width)));
            const o = (sy * width + sx) * 4;
            arr[y * GW + x] = Math.max(data[o], data[o + 1], data[o + 2]) / 255;
          }
        }
        expose(arr);
        shadeAttrs[a].needsUpdate = true;
      });
    };

    const buffer = document.createElement('canvas');
    buffer.width = 720;
    buffer.height = 405;
    const bctx = buffer.getContext('2d', { willReadFrequently: true });

    FRAMES.forEach((src, a) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!bctx) return;
        bctx.fillStyle = '#050505';
        bctx.fillRect(0, 0, buffer.width, buffer.height);
        bctx.imageSmoothingQuality = 'high';
        bctx.drawImage(img, 0, 0, buffer.width, buffer.height);
        pixels[a] = bctx.getImageData(0, 0, buffer.width, buffer.height);
        loaded += 1;
        if (loaded === FRAMES.length || a === 0) sample();
      };
      img.src = src;
    });

    /* ── the scroll: measured from the DOM, never cached ───────────────── */
    const measure = (): number => {
      const rect = track.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      if (span <= 0) return 0;
      return Math.min(1, Math.max(0, -rect.top / span));
    };

    let shown = -1;
    let prev = 0;
    let lastAct = -1;
    let visible = true;
    let dead = false;
    let torn = false;
    let stopTicker: (() => void) | null = null;

    const resize = () => {
      const w = stage.clientWidth || window.innerWidth;
      const h = stage.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      shared.uPixel.value = dpr;
      shared.uAspect.value = w / Math.max(1, h);
      // one grain per sample cell, at whatever the stage actually is
      shared.uSize.value = (w / GW) * 1.15;
      if (pixels.length) sample();
    };

    /* ── the pointer: it disturbs the grain and slides the near ones ───── */
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      ptr.tx = x;
      ptr.ty = -y;
      shared.uPointer.value.set(x, -y);
      shared.uHover.value = 1;
    };
    const onLeave = () => {
      shared.uHover.value = 0;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);

    resize();

    const onLost = (e: Event) => {
      e.preventDefault();
      dead = true;
    };
    canvas.addEventListener('webglcontextlost', onLost);

    import('gsap')
      .then((mod) => {
        if (torn) return;
        const gsap = mod.gsap ?? mod.default;

        const draw = (time: number) => {
          if (torn || dead) return;
          shared.uTime.value = reduced ? 0 : time;

          if (!reduced) {
            ptr.x += (ptr.tx - ptr.x) * 0.06;
            ptr.y += (ptr.ty - ptr.y) * 0.06;
          }

          const raw = measure();
          const dt = prev === 0 ? 16 : Math.min(64, Math.max(4, (time - prev) * 1000));
          prev = time;
          if (shown < 0) shown = raw; // first frame: land, don't travel

          const eased = (raw - shown) * (1 - Math.exp(-dt / 110));
          const cap = 0.9 * (dt / 1000);
          shown += Math.sign(eased) * Math.min(Math.abs(eased), cap);
          shown = Math.min(1, Math.max(0, shown));

          if (!visible) return;

          /* ── the morph ────────────────────────────────────────────────
           * Six chapters, one frame each. Progress picks the pair and the
           * mix; the scatter peaks exactly halfway between two frames, so
           * the picture comes apart as it changes and is whole when it
           * arrives.
           */
          const actFloat = Math.min(5.999, Math.max(0, shown * 6));
          const idx = Math.floor(actFloat);
          const u = smoothstep01(actFloat - idx);
          const w = [
            idx === 0 ? 1 - u : 0,
            idx === 1 ? 1 - u : 0,
            idx === 2 ? 1 - u : 0,
            idx === 3 ? 1 - u : 0,
            idx === 4 ? 1 - u : 0,
            idx === 5 ? 1 - u : 0,
          ];
          if (idx < 5) w[idx + 1] = u;
          shared.uW0.value = w[0];
          shared.uW1.value = w[1];
          shared.uW2.value = w[2];
          shared.uW3.value = w[3];
          shared.uW4.value = w[4];
          shared.uW5.value = w[5];
          shared.uScatter.value = reduced ? 0 : Math.sin(Math.PI * u) * 0.028;

          try {
            renderer.render(scene, camera);
          } catch {
            dead = true;
            return;
          }

          if (railRef.current) railRef.current.style.transform = `scaleY(${shown.toFixed(4)})`;
          if (idx !== lastAct) {
            lastAct = idx;
            setAct(idx);
          }
        };

        gsap.ticker.add(draw);
        stopTicker = () => gsap.ticker.remove(draw);
      })
      .catch(() => {
        // gsap could not load; the copy is already on screen
      });

    /* ── only draw what is on screen ───────────────────────────────────── */
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
      },
      { rootMargin: '150px' },
    );
    io.observe(section);

    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    window.addEventListener('resize', resize);

    return () => {
      torn = true;
      stopTicker?.();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onLost);
      geometry.dispose();
      material.dispose();
      dustGeo.dispose();
      dustMat.dispose();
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
          {/* If WebGL never arrives, this is what the stage is: a lit black
              room with the type on it — never a blank rectangle. */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_30%,#141414_0%,#080808_45%,#050505_100%)]" />
          <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" aria-hidden />

          {/* Legibility backing: the grain stays visible across the whole
              screen, the type still reads over the brightest ridges. */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(130%_95%_at_60%_40%,transparent_42%,rgba(5,5,5,0.72)_100%)]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[58%] bg-gradient-to-t from-[#050505] via-[#050505]/72 to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 left-0 w-[72%] bg-gradient-to-r from-[#050505]/80 via-[#050505]/18 to-transparent md:w-[48%]" />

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
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-4 pb-10 sm:px-6 md:px-10 md:pb-12">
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
                  <div className="journey-line pointer-events-auto mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 font-mono text-[10px] tracking-[0.22em] md:text-[11px]">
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

          {/* the hint: the field answers the mouse */}
          <p className="absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 font-mono text-[8px] tracking-[0.3em] text-white/25 md:block">
            MOVE TO LOOK · HOVER TO DISTURB
          </p>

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
