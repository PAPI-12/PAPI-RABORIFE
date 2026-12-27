import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

/**
 * MY JOURNEY — the dossier, in stipple.
 *
 * Six keyframes, six chapters. Each frame is sampled into a 320 × 180 grid of
 * grains (57,600 of them), and every grain takes its size and its opacity from
 * the brightness of the pixel it stands for — and 95 units of depth as well,
 * which is what makes a silhouette turn into a sculpture when you look around
 * it or travel into it.
 *
 * ONE PLANE, ONE CHAPTER AT A TIME.
 *
 * An earlier build flew the camera down a Z-axis tunnel of six stations and
 * the picture was always somewhere down the tunnel rather than on the page.
 * That is gone. All six frames live on one plane at z = 0. What replaced the
 * tunnel is a chapter-sized dolly: each chapter opens with the lens standing
 * back at 1060, travels in to 760 as you read it — inside the picture, past
 * the near grains — and then draws out again to 1060 while the frame dissolves
 * into the next one. So the travel is always inside a chapter, never between
 * chapters, and the chapter itself can only ever be chosen by scroll.
 *
 * WHAT SCROLL DOES NOW. Scroll picks a chapter, one at a time, and holds it:
 * each chapter owns a stretch of the track, most of it a rest, the last
 * fraction a hand-over. The hand-over cross-dissolves two exposures on the
 * same plane while the grains drift through each other, so the change reads
 * as dust settling into a different picture. Because the chapter is read
 * from the measured scroll every frame, the copy and the picture can never
 * disagree, and a chapter can never be skipped.
 *
 * AND WHAT IT TELLS. Inside each chapter the exposure is not a print — the
 * scroll drives that chapter's own story, from 0 to 1 of its window: the
 * HiAce idles, shuts its door and pulls off with its lights up; the studio
 * comes up from dim to full behind a sweeping flash; the taxi runs at the
 * skyline with the road's light trails streaming backward; the camera dollies
 * and its beam swings; luminous ribbons roll over the Audi's rim; and one
 * long wave crosses the dune. Each act is written so that 0 is the untouched
 * exposure, which is what lets a hand-over leave one pose and land in the
 * next without a jump. Between stories, every grain breathes on its own
 * phase — under a third of a pixel — so nothing is ever quite still.
 *
 * WHAT THE MOUSE DOES NOW. It orbits. The whole plane turns toward the cursor
 * by up to twelve degrees on either axis, with a small camera pan on top, so
 * the 95 units of relief read as real volume. Grains under the pointer lift
 * thirty-five units toward the lens and glow, and a second, slower-sprung
 * pointer trails behind them so a sweep leaves a wake through the dust.
 * None of it can advance a chapter: the chapter is scroll and buttons only.
 *
 * Progress is measured from the DOM every frame — how far the track's top has
 * travelled above the viewport top, over the track's scrollable height —
 * never cached from a ScrollTrigger snapshot, because a cached start/end goes
 * stale the moment the page height changes and that is what used to make the
 * journey play once and then skip.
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
    place: 'Umuzi Academy, Maboneng',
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
    title: 'M&C Saatchi, The Niche Guys & Monkey & Donkey',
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
  attribute float aShadeA;   // the exposure we are leaving
  attribute float aShadeB;   // the exposure we are arriving at
  attribute float aRand;     // one stable random number per grain

  uniform float uTime;
  uniform float uMix;        // 0 = A, 1 = B
  uniform float uSize;       // one grain, in CSS pixels
  uniform float uPixel;      // device pixel ratio
  uniform float uHover;
  uniform float uAspect;
  uniform float uRelief;     // how far a white pixel stands out of the plane
  uniform float uShimmer;    // world units per pixel, for the micro drift
  uniform float uScatter;    // how far grains wander during a hand-over
  uniform float uPush;       // how far the cursor nudges a grain
  uniform float uBreath;     // the idle drift, in plane units
  uniform float uRipple;     // how far the cursor lifts grains toward the lens
  uniform float uZDrift;     // the slow float in Z, in world units
  uniform float uDolly;      // DIST / camera z — grains grow as you travel in
  uniform float uActA;       // the chapter being told
  uniform float uProgA;      // its progress, 0 → 1 across its window
  uniform float uActB;       // the chapter arriving
  uniform float uProgB;      // always its own opening pose
  uniform vec3 uPointer;     // x, y in clip space, z = whether it is inside
  uniform vec3 uTrail;       // the same, one spring behind, for the wake

  varying float vAlpha;

  float ease(float x) { return x * x * (3.0 - 2.0 * x); }

  /* ── the story, per chapter ──────────────────────────────────────────
   * Grain positions run 0 … 1 across the whole frame, so every number
   * below is a fraction of the picture, not a pixel. prog runs 0 → 1
   * across its chapter's own scroll window. A hand-over blends out of the
   * outgoing act's pose at prog = 1 and into the arriving act's pose at
   * prog = 0, and the chapter that takes over then starts at that same
   * prog = 0 — so the two sides of every boundary agree exactly and the
   * picture never jumps. Returns displacement; writes the brightness
   * multiplier through gain. */
  vec2 story(float act, float prog, vec2 p, float shade, float rnd, float t, out float gain) {
    vec2 d = vec2(0.0);
    gain = 1.0;

    // which grains are subject and which are room
    float subject = smoothstep(0.06, 0.30, shade);

    if (act < 0.5) {
      /* 01 · DOBSONVILLE — the HiAce idles at the corner, the door slides
       * shut behind a highlight travelling up its flank, and the van pulls
       * away to the right with its headlights coming up. */
      d.x += prog * 0.055 * subject;
      // engine idle: a tremble that settles as the van gets going
      float idle = (1.0 - prog) * subject;
      d += vec2(sin(t * 24.0 + rnd * 31.0), cos(t * 21.0 + rnd * 17.0)) * 0.0006 * idle;
      // the door: a vertical band of light crossing the flank
      float sweepX = mix(-0.34, 0.16, ease(prog));
      float door = exp(-pow((p.x - sweepX) * 28.0, 2.0)) * smoothstep(-0.38, -0.06, p.y);
      gain += door * 1.25;
      // headlights, rising as the van moves off
      float head = smoothstep(0.10, 0.34, p.x)
                 * smoothstep(-0.30, -0.02, p.y)
                 * smoothstep(0.26, 0.04, p.y);
      gain += head * prog * 1.1;
    } else if (act < 1.5) {
      /* 02 · MABONENG — a warm flash crosses the tripod and the monitor,
       * and the whole studio lifts from dim to full exposure. */
      float flashX = mix(-0.85, 0.85, ease(prog)); // starts and ends off-frame
      float flash = exp(-pow((p.x - flashX) * 2.6, 2.0)) * exp(-pow((p.y - 0.12) * 1.6, 2.0));
      gain = mix(0.62, 1.0, ease(prog)) + flash * 1.35;
    } else if (act < 2.5) {
      /* 03 · BREE RANK — the taxi runs at the skyline and the road throws
       * its light trails backward, past the towers. */
      d.x += prog * 0.030 * subject;
      float road = smoothstep(-0.02, -0.30, p.y);
      d.x -= road * prog * 0.11 * (0.35 + rnd * 0.65);
      gain += road * prog * 0.9;
    } else if (act < 3.5) {
      /* 04 · FUEL CONTENT — the camera dollies along its track and the beam
       * swings with it. */
      d.x += sin(prog * 3.14159) * 0.042 * subject;
      float upper = smoothstep(0.02, 0.30, p.y);
      d.x += upper * prog * 0.05 * subject;
      gain += smoothstep(0.18, 0.55, shade) * prog * 0.5;
    } else if (act < 4.5) {
      /* 05 · THE HUBS — a luminous ribbon sweeps up the frame and lights the
       * Audi's rim as it passes over it. */
      float ribbonY = mix(-0.45, 0.45, ease(prog));
      float ribbon = exp(-pow((p.y - ribbonY - 0.06 * sin(p.x * 7.0 + t * 0.5)) * 4.2, 2.0));
      gain += ribbon * 1.6;
      d.y += ribbon * 0.006;
    } else {
      /* 06 · THE HORIZON — one serene wave rolling along the dune. */
      float horizon = exp(-pow((p.y + 0.05) * 3.2, 2.0));
      float wave = sin(p.x * 5.0 - t * 0.7 + prog * 2.0);
      d.y += wave * 0.005 * horizon;
      gain += (0.5 + 0.5 * wave) * horizon * 0.55 * prog;
    }
    return d;
  }

  void main() {
    vec3 p = position;

    // a stipple should not sit on a lattice: every grain is nudged off its
    // cell by a fraction of a cell, so the field reads as dust, not as grid
    float j1 = fract(sin(aRand * 127.1) * 43758.5453);
    float j2 = fract(sin(aRand * 311.7) * 24634.6345);
    p.x += (j1 - 0.5) * 0.001;
    p.y += (j2 - 0.5) * 0.001;

    // the two exposures, each with its own story, dissolving into one another
    float gA = 1.0;
    float gB = 1.0;
    vec2 dA = story(uActA, uProgA, p.xy, aShadeA, aRand, uTime, gA);
    vec2 dB = story(uActB, uProgB, p.xy, aShadeB, aRand, uTime, gB);
    p.xy += mix(dA, dB, uMix);

    float gain = mix(gA, gB, uMix);
    float shade = clamp(mix(aShadeA * gA, aShadeB * gB, uMix), 0.0, 1.0);

    // sculptural relief: bright grains stand up to 95 units out of the plane,
    // which is what gives the HiAce, the camera and the skyline real volume
    // when you orbit them or travel in
    p.z = shade * uRelief;

    /* The idle: every grain breathes and shimmers on its own phase, so a
     * scene is never quite still while you are reading it. The budgets are
     * a fraction of a pixel — the silhouettes stay razor-sharp. */
    float phase = aRand * 6.2831853;
    p.xy += vec2(sin(uTime * 0.85 + phase), cos(uTime * 0.70 + phase * 1.7)) * uBreath;

    // a slow float in Z, so the sculpture is never perfectly still
    p.z += sin(uTime * 0.4 + phase) * uZDrift;

    // a micro shimmer, a pixel or less
    p.x += sin(uTime * 0.8 + aRand * 62.8) * uShimmer;
    p.y += cos(uTime * 0.7 + aRand * 47.3) * uShimmer;

    // mid hand-over the grains drift through each other, so the swap reads as
    // dust changing its mind rather than two photographs stacked
    float cross = sin(uMix * 3.14159265);
    p.xy += vec2(cos(aRand * 91.3), sin(aRand * 57.1)) * cross * uScatter;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec4 clip = projectionMatrix * mv;

    /* ── the cursor: a small, quiet disturbance ─────────────────────────
     * Grains under the pointer shift by a few pixels and brighten; nothing
     * outside a short radius knows the cursor is there. */
    vec2 ndc = clip.xy / max(0.0001, clip.w);
    vec2 d = (ndc - uPointer.xy) * vec2(uAspect, 1.0);
    float dist = length(d);
    float infl = (1.0 - smoothstep(0.0, 0.16, dist)) * uPointer.z * uHover;

    /* the wake: the same wash of influence, from a pointer that lags further
     * behind, so a sweep across the frame leaves a bright trail through the
     * dust instead of a single bright spot */
    vec2 dt2 = (ndc - uTrail.xy) * vec2(uAspect, 1.0);
    float dist2 = length(dt2);
    float infl2 = (1.0 - smoothstep(0.0, 0.30, dist2)) * uTrail.z * 0.55;
    infl = max(infl, infl2);

    if (infl > 0.001) {
      vec2 dir = dist > 0.0001 ? d / dist : vec2(0.0);
      mv.xy += dir * infl * uPush;
      // and the ripple: grains near the cursor lift toward the lens in Z
      mv.z += infl * uRipple;
      clip = projectionMatrix * mv;
    }

    gl_Position = clip;

    // one grain is one sample cell, so the stipple stays pinned to the image;
    // grains carrying a story highlight grow a little so the light reads
    float size = uSize * uDolly * (0.5 + shade * 0.9) * (1.0 + infl * 0.9)
               * (1.0 + 0.22 * max(0.0, gain - 1.0));
    gl_PointSize = clamp(size, 1.0, 4.4) * uPixel;

    // additive light: two exposures crossing must not double to white
    float dip = 1.0 - 0.30 * (4.0 * uMix * (1.0 - uMix));
    // and the idle shimmer, ±8% of the grain's light, on its own phase
    float flicker = 0.92 + 0.08 * sin(uTime * 1.3 + phase * 2.0);
    vAlpha = smoothstep(0.05, 0.45, shade) * (0.42 + shade * 0.7) * dip * flicker * (1.0 + infl * 1.6);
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

const RIBBON_VERT = /* glsl */ `
  attribute float aLane;     // 0, 1, 2 — three ribbons, each on its own phase
  attribute float aSeed;

  uniform float uTime;
  uniform float uPixel;
  uniform float uProg;       // act 05's own progress
  uniform float uRibbon;     // how much of act 05 is on screen

  varying float vAlpha;

  void main() {
    float x = position.x;
    // the ribbons roll up the frame as the chapter is scrolled, so the wave
    // arrives over the Audi's rim instead of sitting on it
    float y = mix(-0.58, 0.58, uProg) + (aLane - 1.0) * 0.17;
    y += 0.055 * sin(x * 6.2 + uTime * 0.55 + aLane * 2.1 + aSeed * 0.8);
    y += 0.020 * sin(x * 13.0 - uTime * 0.90 + aSeed * 5.0);

    vec4 mv = modelViewMatrix * vec4(x, y, position.z, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(1.0 + aSeed * 1.5, 1.0, 2.4) * uPixel;

    // fade at the sides of the frame, and let the crest carry the light
    float edge = smoothstep(0.0, 0.14, 0.5 - abs(x));
    float crest = 0.30 + 0.70 * pow(0.5 + 0.5 * sin(x * 9.0 + uTime * 0.7 + aSeed * 2.0), 2.0);
    vAlpha = uRibbon * edge * crest * (0.16 + 0.40 * aSeed);
  }
`;

const RIBBON_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - vec2(0.5);
    float r = dot(q, q);
    if (r > 0.25) discard;
    gl_FragColor = vec4(vec3(0.99, 0.99, 0.94), smoothstep(0.25, 0.0, r) * vAlpha);
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixel;
  uniform float uStream;   // how hard the air is moving this chapter
  varying float vAlpha;
  void main() {
    vec3 p = position;
    // ambient dust: it hangs in the dark behind the frame and barely moves
    p.y += sin(uTime * 0.15 + aSeed * 43.0) * 14.0;
    p.x += cos(uTime * 0.11 + aSeed * 29.0) * 11.0;
    /* and in the road chapters it runs toward the lens, so the air outside
     * the frame is travelling too — the headlights have something to catch */
    p.z += uStream * mod(uTime * 120.0 * (0.4 + aSeed), 1800.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(1.1 + aSeed * 1.3, 1.0, 2.6) * uPixel;
    vAlpha = (0.05 + aSeed * 0.13) * (1.0 + uStream * 0.9);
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
  const goToRef = useRef<((index: number) => void) | null>(null);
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

    /* ── one plane, one fixed lens ──────────────────────────────────────
     * The six frames are not stations down a tunnel, they are six exposures
     * of a single plane standing at z = 0. The camera never moves, so the
     * picture is always square on the page and the chapter you are reading is
     * always the chapter you can see. Nothing can be lost on the way. */
    const FOV = 42;
    const DIST = 1000;
    /* Sculptural relief. At 95 units the bright grains of a frame stand roughly
     * a seventh of the picture's height out of the plane, so orbiting or
     * travelling in gives a real silhouette volume rather than a print. */
    const RELIEF = 95;
    const FIT = 0.9; // the frame may occupy nine tenths of the viewport
    const FRAME_RATIO = 16 / 9;
    /* The orbit: the whole plane turns toward the cursor by up to twelve
     * degrees on either axis, with a little camera pan on top. */
    const MAX_ORBIT = (12 * Math.PI) / 180;
    const PAN_X = 26;
    const PAN_Y = 18;
    /* The chapter dolly: every chapter opens with the camera standing back at
     * 1060 and travels in to 760 as you read it, then draws back to 1060 while
     * the frame dissolves into the next one. The pointer adds a small extra
     * lean on top, never more than 60 either way. */
    const DOLLY_START = 1060;
    const DOLLY_IN = 760;
    const LEAN_FWD = 60;
    const LEAN_BACK = 90;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 5000);
    camera.position.set(0, 0, DOLLY_START);
    camera.lookAt(0, 0, 0);

    // the frame sits in this group, and only this group ever turns
    const frame = new THREE.Group();
    scene.add(frame);

    const shared = {
      uTime: { value: 0 },
      uMix: { value: 0 },
      uSize: { value: 2 },
      uPixel: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uHover: { value: 0 },
      uAspect: { value: 1 },
      uRelief: { value: RELIEF },
      uShimmer: { value: 0.3 },
      uScatter: { value: 4 },
      uPush: { value: 4 },
      uBreath: { value: 0.0005 },
      uRipple: { value: 35 },
      uZDrift: { value: 3 },
      uDolly: { value: 1 },
      uActA: { value: 0 },
      uProgA: { value: 0 },
      uActB: { value: 0 },
      uProgB: { value: 0 },
      uPointer: { value: new THREE.Vector3(2, 2, 0) },
      uTrail: { value: new THREE.Vector3(2, 2, 0) },
    };

    /* Every uniform a shader declares has to exist on the material's uniform
     * object. Missing one used to throw inside the ticker, before the draw
     * call, sixty times a second — which is a blank canvas with a clean DOM
     * over it. So say so, loudly, at construction. */
    const checkUniforms = (label: string, shaders: string[], uniforms: Record<string, unknown>) => {
      const missing: string[] = [];
      for (const src of shaders) {
        for (const m of src.matchAll(/\buniform\s+\w+\s+([^;]+);/g)) {
          for (const name of m[1].split(',')) {
            const id = name.trim().match(/^([A-Za-z_]\w*)/);
            if (id && !(id[1] in uniforms) && !missing.includes(id[1])) missing.push(id[1]);
          }
        }
      }
      if (missing.length) console.error(`[journey] ${label}: uniforms not provided — ${missing.join(', ')}`);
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

    /* ── the grid, once — and the six exposures it will hold ──────────── */
    const grid = new Float32Array(COUNT * 2);
    for (let y = 0; y < GH; y += 1) {
      for (let x = 0; x < GW; x += 1) {
        const i = y * GW + x;
        grid[i * 2] = (x + 0.5) / GW - 0.5;
        grid[i * 2 + 1] = 0.5 - (y + 0.5) / GH;
      }
    }

    const shades: Float32Array[] = FRAMES.map(() => new Float32Array(COUNT));

    /* the stand-in, for the second before a frame arrives: a thin seam of lit
     * road with dust hanging over it, faded out at the edges of the plane so
     * there is no rectangle to see. Same exposure language as the photographs,
     * so the swap reads as focus, not as a swap. */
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
    for (const arr of shades) {
      for (let i = 0; i < COUNT; i += 1) {
        const fx = ((i % GW) + 0.5) / GW;
        const fy = ((i / GW) | 0) / GH;
        const n = 0.3 * vnoise(fx * 5.0, fy * 5.0) + 0.7 * vnoise(fx * 26.0, fy * 26.0);
        const haze = Math.exp(-Math.pow((fy - 0.72) * 9.0, 2.0));
        const seam = Math.exp(-Math.pow((fy - 0.72) * 70.0, 2.0));
        const specks = vnoise(fx * 90.0, fy * 90.0) > 0.93 ? 0.09 : 0;
        const vign = Math.min(1, Math.min(fx, 1 - fx) * 7.0) * Math.min(1, Math.min(fy, 1 - fy) * 7.0);
        const v = 0.015 + 0.07 * n * n + 0.13 * haze * (0.3 + 0.7 * n) + 0.1 * seam + specks;
        arr[i] = Math.min(0.3, v * vign);
      }
    }

    const position = new Float32Array(COUNT * 3);
    const shadeA = new Float32Array(COUNT);
    const shadeB = new Float32Array(COUNT);
    const rand = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i += 1) {
      position[i * 3] = grid[i * 2];
      position[i * 3 + 1] = grid[i * 2 + 1];
      position[i * 3 + 2] = 0;
      rand[i] = Math.random();
    }

    const geo = new THREE.BufferGeometry();
    const shadeAttrA = new THREE.BufferAttribute(shadeA, 1);
    const shadeAttrB = new THREE.BufferAttribute(shadeB, 1);
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('aShadeA', shadeAttrA);
    geo.setAttribute('aShadeB', shadeAttrB);
    geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));

    checkUniforms('stipple', [VERT, FRAG], shared);

    const cloud = new THREE.Points(geo, material);
    cloud.frustumCulled = false;
    frame.add(cloud);

    /* ── ambient dust, hanging in the dark behind the frame ───────────── */
    const DUST = 1100;
    const dustPos = new Float32Array(DUST * 3);
    const dustSeed = new Float32Array(DUST);
    for (let i = 0; i < DUST; i += 1) {
      dustPos[i * 3] = (Math.random() - 0.5) * 3000;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 1800;
      dustPos[i * 3 + 2] = -400 - Math.random() * 1800;
      dustSeed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));
    const dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uPixel: shared.uPixel,
        uStream: { value: 0 },
      },
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    checkUniforms('dust', [DUST_VERT, DUST_FRAG], dustMat.uniforms as unknown as Record<string, unknown>);

    const dust = new THREE.Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    scene.add(dust);

    /* ── the ribbons, for act 05 only: three sine lanes of luminous dust that
     * roll up the frame and catch the Audi's rim as they cross it ──────── */
    const RIBBON = 2200;
    const ribPos = new Float32Array(RIBBON * 3);
    const ribLane = new Float32Array(RIBBON);
    const ribSeed = new Float32Array(RIBBON);
    for (let i = 0; i < RIBBON; i += 1) {
      ribPos[i * 3] = Math.random() - 0.5;
      ribPos[i * 3 + 1] = 0;
      ribPos[i * 3 + 2] = 30; // a breath in front of the stipple
      ribLane[i] = Math.floor(Math.random() * 3);
      ribSeed[i] = Math.random();
    }
    const ribGeo = new THREE.BufferGeometry();
    ribGeo.setAttribute('position', new THREE.BufferAttribute(ribPos, 3));
    ribGeo.setAttribute('aLane', new THREE.BufferAttribute(ribLane, 1));
    ribGeo.setAttribute('aSeed', new THREE.BufferAttribute(ribSeed, 1));
    const ribUniforms = {
      uTime: shared.uTime,
      uPixel: shared.uPixel,
      uProg: { value: 0 },
      uRibbon: { value: 0 },
    };
    const ribMat = new THREE.ShaderMaterial({
      uniforms: ribUniforms,
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    checkUniforms('ribbons', [RIBBON_VERT, RIBBON_FRAG], ribUniforms);

    const ribbons = new THREE.Points(ribGeo, ribMat);
    ribbons.frustumCulled = false;
    ribbons.visible = false;
    frame.add(ribbons);

    /* ── sampling: brightness into the exposures ──────────────────────── */
    const pixels: ImageData[] = [];

    /* One exposure rule for all six frames, so they feel like one series:
     * everything under 8% is the room and stays the page's black, everything
     * over 85% is a highlight and goes to full white, and the subject keeps
     * its shape in between. Act 02 is a dark studio, so it gets a 1.35 lift
     * before the curve — the tripod and the softbox have to read. */
    const CONTRAST_IN = 0.08;
    const CONTRAST_OUT = 0.85;
    const CONTRAST_SPAN = CONTRAST_OUT - CONTRAST_IN;
    const tonemap = (arr: Float32Array, a: number) => {
      const lift = a === 1 ? 1.35 : 1;
      for (let i = 0; i < arr.length; i += 1) {
        const t = Math.min(1, Math.max(0, (arr[i] * lift - CONTRAST_IN) / CONTRAST_SPAN));
        arr[i] = t * t * (3 - 2 * t);
      }
    };

    // which two exposures the plane is holding, and the hand-over between them
    let pairFrom = 0;
    let pairTo = 0;

    // write whichever two exposures the plane is holding into the buffers.
    // Called whenever the pair changes, and again whenever a texture lands,
    // because the array behind a pair can change without the pair changing.
    const flushPair = (from: number, to: number) => {
      shadeA.set(shades[from]);
      shadeB.set(shades[to]);
      shadeAttrA.needsUpdate = true;
      shadeAttrB.needsUpdate = true;
      pairFrom = from;
      pairTo = to;
    };
    const uploadPair = (from: number, to: number) => {
      if (from === pairFrom && to === pairTo) return;
      flushPair(from, to);
    };
    flushPair(0, 0);

    const sample = () => {
      const aspect = (stage.clientWidth || 1) / Math.max(1, stage.clientHeight || 1);
      let uw = 1;
      let vh = 1;
      let u0 = 0;
      let v0 = 0;
      if (aspect > FRAME_RATIO) {
        vh = FRAME_RATIO / aspect;
        v0 = (1 - vh) / 2;
      } else {
        uw = aspect / FRAME_RATIO;
        u0 = (1 - uw) / 2;
      }
      pixels.forEach((img, a) => {
        const arr = shades[a];
        if (!arr) return;
        const { data, width, height } = img;
        for (let y = 0; y < GH; y += 1) {
          const sy = Math.min(height - 1, Math.max(0, Math.floor((v0 + ((y + 0.5) / GH) * vh) * height)));
          for (let x = 0; x < GW; x += 1) {
            const i = y * GW + x;
            const sx = Math.min(width - 1, Math.max(0, Math.floor((u0 + ((x + 0.5) / GW) * uw) * width)));
            const o = (sy * width + sx) * 4;
            arr[i] = Math.max(data[o], data[o + 1], data[o + 2]) / 255;
          }
        }
        tonemap(arr, a);
      });
      flushPair(pairFrom, pairTo);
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

    let prev = 0;
    let lastAct = -1;
    let visible = true;
    let dead = false;
    let torn = false;
    let stopTicker: (() => void) | null = null;

    // the route tracker: it scrolls the page, so the chapter it names is the
    // chapter the scroll is actually on. It cannot drift out of sync.
    const routeRef = goToRef;
    routeRef.current = (i: number) => {
      const rect = track.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      const span = Math.max(1, rect.height - window.innerHeight);
      const target = (Math.min(FRAMES.length - 1, Math.max(0, i)) + 0.35) / FRAMES.length;
      window.scrollTo({ top: top + target * span, behavior: reduced ? 'auto' : 'smooth' });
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

      // fit the 16:9 frame inside the viewport, centred, with a margin
      const visibleH = 2 * DIST * Math.tan((FOV * Math.PI) / 360);
      const visibleW = visibleH * camera.aspect;
      const fitH = Math.min(visibleH * FIT, (visibleW * FIT) / FRAME_RATIO);
      frame.scale.set(fitH * FRAME_RATIO, fitH, 1);

      // one grain is one sample cell, so the stipple stays pinned to the image
      const planePx = (fitH / visibleH) * h;
      const cell = planePx / GH;
      shared.uSize.value = Math.max(1.3, cell * 0.62);

      /* The grain positions are in the plane's own units, where 1.0 spans the
       * whole frame — so a budget in pixels has to be divided by the frame's
       * height in pixels before it can be used as an offset. Getting this
       * wrong is what turned the picture into television static: a "sub-pixel"
       * shimmer of 0.45 world units was 0.45 of the frame. */
      const localPerPx = 1 / Math.max(1, planePx);
      shared.uBreath.value = 0.30 * localPerPx;
      // Z is unscaled by the frame, so depth budgets stay in world units:
      // 35 units of ripple toward the lens, 3 units of float
      shared.uRipple.value = 35;
      shared.uZDrift.value = 3;
      shared.uShimmer.value = 0.45 * localPerPx;
      shared.uScatter.value = 6 * localPerPx;
      shared.uPush.value = 5 * localPerPx;
    };

    /* ── the pointer: a tilt, and a sparkle, and nothing more ─────────── */
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      ptr.tx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ptr.ty = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      shared.uPointer.value.set(ptr.tx, ptr.ty, 1);
    };
    const onLeave = () => {
      shared.uPointer.value.z = 0;
      ptr.tx = 0;
      ptr.ty = 0;
    };
    stage.addEventListener('pointermove', onMove, { passive: true });
    stage.addEventListener('pointerleave', onLeave);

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
        let droppedDust = false;
        let droppedRibbons = false;
        let mixCur = 0;
        let ribbonAmt = 0;
        let camZ = DOLLY_START;
        let stream = 0;
        const trail = { x: 0, y: 0 };

        // each chapter owns a stretch of track: mostly a rest, then a short
        // hand-over. A chapter cannot be skimmed past without passing through.
        const HOLD = 0.7;

        let failed = false;

        const draw = (time: number) => {
          if (torn || dead || failed) return;
          try {
            step(time);
          } catch (err) {
            // A throw in here happens before the draw call, so it would leave
            // a blank canvas behind a perfectly good DOM. Say it once and
            // stop, rather than throwing sixty times a second in the dark.
            failed = true;
            console.error('[journey] tick failed:', err);
          }
        };

        const step = (time: number) => {
          shared.uTime.value = reduced ? 0 : time;

          if (!reduced) {
            ptr.x += (ptr.tx - ptr.x) * 0.045;
            ptr.y += (ptr.ty - ptr.y) * 0.045;
          } else {
            ptr.x = 0;
            ptr.y = 0;
            camZ = DIST;
          }
          shared.uHover.value += ((shared.uPointer.value.z > 0.5 ? 1 : 0) - shared.uHover.value) * 0.09;

          const dt = prev === 0 ? 16 : Math.min(64, Math.max(4, (time - prev) * 1000));
          prev = time;

          // whichever chapter the page is resting on, and how far into the
          // hand-over to the next one it has travelled
          const t = measure() * FRAMES.length;
          const from = Math.min(FRAMES.length - 1, Math.max(0, Math.floor(t)));
          const within = Math.min(1, Math.max(0, t - from));
          const handingOver = from < FRAMES.length - 1 && within > HOLD;
          const to = handingOver ? from + 1 : from;
          const target = handingOver ? (within - HOLD) / (1 - HOLD) : 0;

          // each chapter tells its own story: prog runs 0 → 1 across that
          // chapter's window, and the chapter arriving is always shown in its
          // opening pose, so the hand-over has somewhere continuous to land
          shared.uActA.value = from;
          shared.uProgA.value = within;
          shared.uActB.value = to;
          shared.uProgB.value = 0;

          if (to !== pairTo || from !== pairFrom) {
            uploadPair(from, to);
            mixCur = target;
          }
          mixCur += (target - mixCur) * (1 - Math.exp(-dt / 90));
          if (Math.abs(target - mixCur) < 0.002) mixCur = target;
          shared.uMix.value = mixCur;

          /* ── the chapter dolly ────────────────────────────────────────
           * A chapter opens with the lens standing back at 1060 and travels
           * in to 760 as you read it — into the dust, past the near grains.
           * Then, while the frame is dissolving into the next one, it draws
           * back out to 1060 to meet it. The pointer leans a further sixty
           * units either way on top, so you can push in a little yourself. */
          const phase = within <= HOLD ? within / HOLD : 1 - (within - HOLD) / (1 - HOLD);
          const eased = phase * phase * (3 - 2 * phase);
          const chapterZ = DOLLY_START + (DOLLY_IN - DOLLY_START) * eased;
          const lean = ptr.y >= 0 ? -ptr.y * LEAN_FWD : -ptr.y * LEAN_BACK;
          const camTarget = Math.min(1180, Math.max(700, chapterZ + lean));
          camZ += (camTarget - camZ) * (1 - Math.exp(-dt / 180));
          camera.position.z = camZ;
          // a slow cinematic drift on top of the travel, and the pan
          camera.position.x = ptr.x * PAN_X + Math.sin(time * 0.11) * 6;
          camera.position.y = ptr.y * PAN_Y + Math.cos(time * 0.09) * 4;
          shared.uDolly.value = DIST / camZ;

          // the ribbons belong to act 05 and to nothing else
          const onRibbons = from === 4 || to === 4;
          ribbonAmt += ((onRibbons ? 1 : 0) - ribbonAmt) * (1 - Math.exp(-dt / 220));
          ribbons.visible = ribbonAmt > 0.01;
          ribUniforms.uRibbon.value = ribbonAmt;
          ribUniforms.uProg.value = from === 4 ? within : 0;

          /* ── the orbit ───────────────────────────────────────────────
           * Twelve degrees on either axis, damped — the plane turns toward
           * the cursor so the relief reads as volume. The camera only ever
           * pans a few units; it never changes chapter. */
          frame.rotation.y = ptr.x * MAX_ORBIT;
          frame.rotation.x = -ptr.y * MAX_ORBIT;

          /* the wake: a second pointer, sprung further behind, so a sweep
           * leaves a bright trail through the dust */
          trail.x += (ptr.tx - trail.x) * (1 - Math.exp(-dt / 260));
          trail.y += (ptr.ty - trail.y) * (1 - Math.exp(-dt / 260));
          shared.uTrail.value.set(trail.x, trail.y, shared.uPointer.value.z);

          /* the air: the road chapters run the dust toward the lens, the
           * studio chapters let it hang in the beam */
          const streamTarget = from === 0 || from === 2 ? 1 : from === 1 || from === 3 ? 0.22 : 0.08;
          stream += (streamTarget - stream) * (1 - Math.exp(-dt / 320));
          dustMat.uniforms.uStream.value = reduced ? 0 : stream;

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
              } else if (!droppedRibbons) {
                droppedRibbons = true;
                frame.remove(ribbons);
                console.warn('[journey] ribbon layer dropped:', err);
              } else {
                dead = true;
                return;
              }
            }
          }

          // the copy names the chapter the plane is resting on
          const shown = mixCur > 0.5 ? to : from;
          if (shown !== lastAct) {
            lastAct = shown;
            setAct(shown);
          }
          if (railRef.current) {
            const prog = from + (to > from ? mixCur : 0);
            railRef.current.style.transform = `scaleY(${(prog / (FRAMES.length - 1)).toFixed(4)})`;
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
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onLost);
      geo.dispose();
      material.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      ribGeo.dispose();
      ribMat.dispose();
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
      {/* six chapters of dwell, one screen of picture. */}
      <div ref={trackRef} className="relative h-[720vh] w-full">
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
            {/* a dark halo, so the route labels still read when bright grains
                are passing behind them */}
            <div className="pointer-events-none absolute -inset-x-10 -inset-y-8 bg-[radial-gradient(58%_54%_at_72%_50%,rgba(5,5,5,0.94)_0%,rgba(5,5,5,0.72)_52%,rgba(5,5,5,0)_100%)] blur-[2px]" />
            <div className="relative flex items-stretch gap-3">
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
                      onClick={() => goToRef.current?.(i)}
                      aria-current={i === act ? 'true' : undefined}
                      aria-label={`Go to chapter ${i + 1}: ${s}`}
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

          {/* the hint: the frame leans, it does not travel */}
          <p className="absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 font-mono text-[8px] tracking-[0.3em] text-white/25 md:block">
            MOVE TO ORBIT · UP LEANS IN · DOWN LEANS BACK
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
