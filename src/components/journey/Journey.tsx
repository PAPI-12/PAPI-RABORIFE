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
const FRAMES = [1, 2, 3, 4, 5, 6].map((i) => `/journey/act${i}`);

const VERT = /* glsl */ `
  attribute float aShade;

  uniform float uTime;
  uniform float uSize;
  uniform float uPixel;
  uniform float uHover;
  uniform float uAspect;
  uniform float uFogDensity;
  uniform vec3 uPointer;   // x, y in clip space, z = whether it is inside
  uniform vec3 uDrift;

  varying float vAlpha;

  // a cheap 3D value noise, for the curl that keeps the dust alive
  float hash3(vec3 p) {
    return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash3(i);
    float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  void main() {
    vec3 p = position;

    // a stipple should not sit on a lattice: every grain is nudged off its
    // cell by a fraction of a cell, so the field reads as dust, not as grid
    float j1 = hash3(vec3(floor(position.xy * 320.0), 1.0));
    float j2 = hash3(vec3(floor(position.xy * 320.0), 2.0));
    p.x += (j1 - 0.5) * 0.0016;
    p.y += (j2 - 0.5) * 0.0016;

    /* The cloud is sculpted, not printed: every grain already stands out of
     * the plane by its own brightness, and now the whole sculpture breathes
     * on a curl field — grains rise and fall like dust in a light beam. */
    float n = noise3(p * 0.006 + vec3(uTime * 0.05, 0.0, uTime * 0.04));
    p += vec3(
      (n - 0.5) * 26.0,
      (noise3(p * 0.005 + vec3(0.0, uTime * 0.06, 9.2)) - 0.5) * 22.0,
      (noise3(p * 0.007 + vec3(4.7, 2.1, uTime * 0.05)) - 0.5) * 18.0
    );
    // and a slow current through the whole field
    p += uDrift * aShade;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float depth = max(1.0, -mv.z);

    /* ── the cursor: a swirl, not a shove ────────────────────────────────
     * Grains near the pointer are carried around it and lifted toward the
     * lens, on their own phase, so the cloud twists where it is touched. */
    vec4 clip = projectionMatrix * mv;
    vec2 ndc = clip.xy / max(0.0001, clip.w);
    vec2 d = (ndc - uPointer.xy) * vec2(uAspect, 1.0);
    float dist = length(d);
    float infl = (1.0 - smoothstep(0.0, 0.42, dist)) * uPointer.z * uHover;
    if (infl > 0.001) {
      vec2 dir = dist > 0.0001 ? d / dist : vec2(0.0);
      vec2 tang = vec2(-dir.y, dir.x);
      float phase = 0.7 + 0.6 * sin(aShade * 31.0 + uTime);
      mv.xy += (tang * 1.15 + dir * 0.55) * infl * phase * 26.0;
      mv.z += infl * 40.0;
      clip = projectionMatrix * mv;
    }

    gl_Position = clip;

    // perspective-true grain size: one grain is a fixed slice of the plane,
    // so it grows as you travel toward it
    float size = uSize * uPixel * pow(420.0 / depth, 0.85) * (0.5 + aShade * 1.2) * (1.0 + infl * 1.4);
    gl_PointSize = clamp(size, 1.0 * uPixel, 5.0 * uPixel);

    // exponential square fog, the same curve as THREE.FogExp2
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth);
    // grains that have come right up to the lens thin out, so travelling
    // through a sculpture is a pass-through and not a white-out
    float near = smoothstep(70.0, 260.0, depth);
    vAlpha = smoothstep(0.05, 0.45, aShade) * (0.42 + aShade * 0.7) * (1.0 - fog) * near * (1.0 + infl * 1.5);
  }
`;

const FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - vec2(0.5);
    float r = dot(q, q);
    if (r > 0.25) discard;
    float core = smoothstep(0.25, 0.02, r);
    if (vAlpha * core < 0.002) discard;
    gl_FragColor = vec4(vec3(0.96, 0.975, 1.0), core * vAlpha);
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixel;
  uniform float uFogDensity;
  varying float vAlpha;
  void main() {
    vec3 p = position;

    // a lazy drift of its own, on top of the rush the camera gives it
    p.y += sin(uTime * 0.4 + aSeed * 40.0) * 18.0;
    p.x += cos(uTime * 0.33 + aSeed * 27.0) * 16.0;
    p.z += mod(uTime * 120.0 * (0.4 + aSeed), 4200.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float depth = max(1.0, -mv.z);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp((1.2 + aSeed * 2.0) * uPixel * (420.0 / depth), 1.0 * uPixel, 4.0 * uPixel);
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth);
    vAlpha = (0.12 + aSeed * 0.3) * (1.0 - fog);
  }
`;

const DUST_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - vec2(0.5);
    float r = dot(q, q);
    if (r > 0.25) discard;
    gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), smoothstep(0.25, 0.0, r) * vAlpha);
  }
`;

const Journey = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const flyToRef = useRef<((index: number) => void) | null>(null);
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

    /* ── one world, six landmarks along it ──────────────────────────────
     * The six frames are not swapped in front of the lens. They are six
     * places standing on the same Z-axis, six hundred units apart, and the
     * camera flies forward through them. What you see between two chapters
     * is the air between two chapters, and the fog is what tells you it is
     * far away. The copy is never told what to say: it reads the camera's
     * own Z and names whichever landmark is nearest.
     */
    const STEP = 600;
    const STAND = 420;
    const FOG = 0.00085;
    const FOV = 55;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050505, FOG);

    const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 10000);
    camera.position.set(0, 0, STAND);
    camera.lookAt(0, 0, 0);

    const shared = {
      uTime: { value: 0 },
      uSize: { value: 2.6 },
      uPixel: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uHover: { value: 0 },
      uAspect: { value: 1 },
      uFogDensity: { value: FOG },
      uPointer: { value: new THREE.Vector3(2, 2, 0) },
      uDrift: { value: new THREE.Vector3(0, 0, 0) },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    /* ── the six sculptures ───────────────────────────────────────────── */
    const grid = new Float32Array(COUNT * 2);
    for (let y = 0; y < GH; y += 1) {
      for (let x = 0; x < GW; x += 1) {
        const i = y * GW + x;
        grid[i * 2] = (x + 0.5) / GW - 0.5;
        grid[i * 2 + 1] = 0.5 - (y + 0.5) / GH;
      }
    }

    type Landmark = {
      cloud: THREE.Points;
      shades: Float32Array;
      shadeAttr: THREE.BufferAttribute;
      posAttr: THREE.BufferAttribute;
    };
    const landmarks: Landmark[] = [];

    for (let k = 0; k < FRAMES.length; k += 1) {
      const position = new Float32Array(COUNT * 3);
      for (let i = 0; i < COUNT; i += 1) {
        position[i * 3] = grid[i * 2];
        position[i * 3 + 1] = grid[i * 2 + 1];
        position[i * 3 + 2] = 0;
      }
      const shades = new Float32Array(COUNT);
      /* the stand-in, for the second before a frame arrives: a thin seam of
       * lit road with dust hanging over it, faded out at the edges of the
       * plane so there is no rectangle to see. Same exposure language as the
       * photographs, so the swap reads as focus, not as a swap. */
      const rnd = (x: number, y: number) => {
        const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };
      const vnoise = (x: number, y: number) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const u = xf * xf * (3 - 2 * xf);
        const w = yf * yf * (3 - 2 * yf);
        const a = rnd(xi, yi);
        const b = rnd(xi + 1, yi);
        const c = rnd(xi, yi + 1);
        const d = rnd(xi + 1, yi + 1);
        return (a + (b - a) * u) * (1 - w) + (c + (d - c) * u) * w;
      };
      for (let i = 0; i < COUNT; i += 1) {
        const fx = ((i % GW) + 0.5) / GW;
        const fy = ((i / GW) | 0) / GH;
        const n = 0.3 * vnoise(fx * 5.0, fy * 5.0) + 0.7 * vnoise(fx * 26.0, fy * 26.0);
        const haze = Math.exp(-Math.pow((fy - 0.72) * 9.0, 2.0));
        const seam = Math.exp(-Math.pow((fy - 0.72) * 70.0, 2.0));
        const specks = vnoise(fx * 90.0, fy * 90.0) > 0.93 ? 0.09 : 0;
        const vign = Math.min(1, Math.min(fx, 1 - fx) * 7.0) * Math.min(1, Math.min(fy, 1 - fy) * 7.0);
        const v = 0.015 + 0.07 * n * n + 0.13 * haze * (0.3 + 0.7 * n) + 0.1 * seam + specks;
        shades[i] = Math.min(0.3, v * vign);
        position[i * 3 + 2] = shades[i] * 140;
      }
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(position, 3);
      const shadeAttr = new THREE.BufferAttribute(shades, 1);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('aShade', shadeAttr);
      const cloud = new THREE.Points(geo, material);
      cloud.frustumCulled = false;
      cloud.position.set(0, 0, -STEP * k);
      scene.add(cloud);
      landmarks.push({ cloud, shades, shadeAttr, posAttr });
    }

    /* ── the stream: dust and road marks rushing past ──────────────────── */
    const DUST = 2400;
    const dustPos = new Float32Array(DUST * 3);
    const dustSeed = new Float32Array(DUST);
    for (let i = 0; i < DUST; i += 1) {
      const r = 60 + Math.random() * 840;
      const a = Math.random() * Math.PI * 2;
      dustPos[i * 3] = Math.cos(a) * r;
      dustPos[i * 3 + 1] = Math.sin(a) * r * 0.6;
      dustPos[i * 3 + 2] = -3600 + Math.random() * 4000;
      dustSeed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));
    const dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uPixel: shared.uPixel,
        uFogDensity: shared.uFogDensity,
      },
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

    /* ── sampling: brightness into depth ──────────────────────────────── */
    const pixels: ImageData[] = [];

    // Each frame is exposed to the same ceiling from its own lit pixels, so
    // a dark studio and a bright skyline read at the same weight.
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
        const lm = landmarks[a];
        if (!lm) return;
        const { data, width, height } = img;
        const arr = lm.shades;
        const pos = lm.posAttr.array as Float32Array;
        for (let y = 0; y < GH; y += 1) {
          const sy = Math.min(height - 1, Math.max(0, Math.floor((v0 + ((y + 0.5) / GH) * vh) * height)));
          for (let x = 0; x < GW; x += 1) {
            const i = y * GW + x;
            const sx = Math.min(width - 1, Math.max(0, Math.floor((u0 + ((x + 0.5) / GW) * uw) * width)));
            const o = (sy * width + sx) * 4;
            const lum = Math.max(data[o], data[o + 1], data[o + 2]) / 255;
            arr[i] = lum;
            // the sculpture: the brighter the pixel, the further it stands
            // out of the plane, toward the lens
            pos[i * 3 + 2] = lum * 140;
          }
        }
        expose(arr);
        for (let i = 0; i < COUNT; i += 1) pos[i * 3 + 2] = arr[i] * 140;
        lm.shadeAttr.needsUpdate = true;
        lm.posAttr.needsUpdate = true;
      });
    };

    const buffer = document.createElement('canvas');
    buffer.width = 720;
    buffer.height = 405;
    const bctx = buffer.getContext('2d', { willReadFrequently: true });

    FRAMES.forEach((base, a) => {
      const candidates = [`${base}.jpg`, `${base}.png`, `${base}.webp`, `${base}.jpeg`];
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!bctx) return;
        bctx.fillStyle = '#050505';
        bctx.fillRect(0, 0, buffer.width, buffer.height);
        bctx.imageSmoothingQuality = 'high';
        bctx.drawImage(img, 0, 0, buffer.width, buffer.height);
        pixels[a] = bctx.getImageData(0, 0, buffer.width, buffer.height);
        sample();
      };
      img.onerror = () => {
        // next extension; the stand-in stays in place meanwhile
        const next = candidates.shift();
        if (next) img.src = next;
        else console.warn(`[journey] no texture for act${a + 1}; keeping the procedural field`);
      };
      img.src = candidates.shift() as string;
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

    // the fly-to-target the route tracker sets
    let flyTo: number | null = null;
    let lastMeasured = -1;
    const flyRef = flyToRef;
    flyRef.current = (i: number) => {
      flyTo = Math.min(5, Math.max(0, i));
    };

    const resize = () => {
      const w = stage.clientWidth || window.innerWidth;
      const h = stage.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      shared.uPixel.value = dpr;
      shared.uAspect.value = camera.aspect;
      // the plane each sculpture is built on, sized to fill the lens at the
      // moment the camera reaches it
      // sized for the front of the sculpture, not its floor: the brightest
      // grains stand 140 toward the lens, and the frame must still hold them
      const planeH = 2 * (STAND - 80) * Math.tan((FOV * Math.PI) / 360);
      const planeW = planeH * camera.aspect;
      for (const lm of landmarks) lm.cloud.scale.set(planeW, planeH, 1);
      // one grain per sample cell at the moment of arrival
      shared.uSize.value = (stage.clientHeight / GH) * 1.15;
      if (pixels.length) sample();
    };

    /* ── the pointer: steer, and lean forward ─────────────────────────── */
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      ptr.tx = x;
      ptr.ty = -y;
      shared.uPointer.value.set(x, -y, 1);
    };
    const onLeave = () => {
      shared.uPointer.value.z = 0;
      ptr.tx = 0;
      ptr.ty = 0;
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
        let boost = 0;
        let droppedDust = false;

        const draw = (time: number) => {
          if (torn || dead) return;
          shared.uTime.value = reduced ? 0 : time;

          if (!reduced) {
            ptr.x += (ptr.tx - ptr.x) * 0.05;
            ptr.y += (ptr.ty - ptr.y) * 0.05;
          }
          shared.uHover.value += ((shared.uPointer.value.z > 0.5 ? 1 : 0) - shared.uHover.value) * 0.08;

          const measured = measure() * (FRAMES.length - 1);
          const dt = prev === 0 ? 16 : Math.min(64, Math.max(4, (time - prev) * 1000));
          prev = time;

          // a scroll cancels any fly-to that is still running
          if (lastMeasured >= 0 && Math.abs(measured - lastMeasured) > 0.004) flyTo = null;
          lastMeasured = measured;

          let base = shown < 0 ? measured : shown;
          if (flyTo !== null) {
            base += (flyTo - base) * (1 - Math.exp(-dt / 240));
            if (Math.abs(flyTo - base) < 0.004) {
              base = flyTo;
              flyTo = null;
            }
          } else {
            const eased = (measured - base) * (1 - Math.exp(-dt / 110));
            const cap = 3.2 * (dt / 1000);
            base += Math.sign(eased) * Math.min(Math.abs(eased), cap);
          }
          shown = Math.min(FRAMES.length - 1, Math.max(0, base));

          /* ── the flight ───────────────────────────────────────────────
           * Scroll owns how far along the axis you are. The pointer owns
           * where you lean and how hard you push: hold it high and the
           * camera keeps drifting forward into the next landmark.
           */
          if (!reduced) {
            boost += ptr.y * 0.55 * (dt / 1000);
            boost *= Math.exp(-dt / 2200);
            boost = Math.min(1.1, Math.max(-0.5, boost));
          } else {
            boost = 0;
          }

          const p = Math.min(FRAMES.length - 1, Math.max(0, shown + boost));
          const z = -STEP * p;

          camera.position.set(ptr.x * 250, ptr.y * 150, z + STAND);
          camera.lookAt(0, 0, z - 40);
          camera.updateMatrixWorld();

          // a slow current through the grains, so nothing is ever still
          shared.uDrift.value.set(
            Math.sin(time * 0.21) * 6,
            Math.cos(time * 0.17) * 5,
            Math.sin(time * 0.13) * 4,
          );

          // off screen: keep the state, skip the draw call
          if (visible) {
            try {
              renderer.render(scene, camera);
            } catch (err) {
              // A single failed program (a bad uniform, a driver quirk) must
              // not take the whole journey down. Shed the optional layer
              // first; only give up if the world itself refuses to draw.
              if (!droppedDust) {
                droppedDust = true;
                scene.remove(dust);
                console.warn('[journey] dust layer dropped:', err);
              } else {
                dead = true;
                return;
              }
            }
          }

          if (railRef.current) {
            railRef.current.style.transform = `scaleY(${(shown / (FRAMES.length - 1)).toFixed(4)})`;
          }
          // the copy names whichever landmark the camera is nearest
          const idx = Math.round(p);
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
      for (const lm of landmarks) lm.cloud.geometry.dispose();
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
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => flyToRef.current?.(i)}
                      aria-current={i === act ? 'true' : undefined}
                      aria-label={`Fly to chapter ${i + 1}: ${s}`}
                      className={`group flex items-center gap-2 text-left font-mono text-[8px] tracking-[0.22em] transition-colors duration-500 hover:text-white/80 ${
                        i === act ? 'text-[#C6F10E]' : 'text-white/35'
                      }`}
                    >
                      <span
                        className={`block h-[1px] w-3 transition-all duration-500 ${
                          i === act ? 'w-5 bg-[#C6F10E]' : 'bg-white/25 group-hover:bg-white/50'
                        }`}
                      />
                      {s}
                    </button>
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
