import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ACT_SPAN, CAM, buildWorld } from './world';
import { SHOT_COUNT, loadShot, type ShotGeom } from './dioramas';

/**
 * MY JOURNEY — the dossier, flown.
 *
 * The About page's second act. A ten-screen scroll track with a one-screen
 * sticky stage, and inside the stage a single three.js Points cloud laid out
 * as one continuous place: Dobsonville, Maboneng and the Umuzi studio, the
 * Bree rank and the highway to Sandton, the Fuel studio and the ridge, the
 * hubs and the car, the 360 sphere and the horizon. The camera flies through
 * it as you scroll, on GSAP's ticker. It never cuts — the six acts are just
 * where the copy changes — which is the point: a career is not eight slides,
 * it is one long commute.
 *
 * HOW THE SCROLL WORKS, and why it is measured rather than delegated.
 *
 * The first version handed progress to a ScrollTrigger scrub. ScrollTrigger
 * caches the start and end of its trigger when it is created, so anything
 * that changed the page height afterwards — a hero image landing, a webfont
 * reflowing the copy, the sticky stage resizing on a mobile URL bar — left it
 * scrubbing against stale geometry. The visible symptom was exactly the one
 * reported: the section played once and then let you scroll straight past it,
 * skipping chapters, and it never came back.
 *
 * So progress is now measured, every frame, from the DOM: how far the track's
 * top has travelled above the viewport top, over the track's scrollable
 * height. Nothing is cached, nothing needs refreshing, resizing re-measures
 * for free, and scrolling back up runs the journey backwards because it is
 * the same measurement. The smoothing that a scrub used to give is done here
 * as an exponential ease on the measured value — time-based, so it behaves
 * identically at 30fps and 144fps, and it can never overshoot into a
 * different chapter. GSAP is still what drives the frame loop.
 *
 * Three things this revision is built around:
 *
 * 1. IT MUST ALWAYS WORK. No WebGL, a lost context, a failing shader, a
 *    blocked module: the section falls back to its copy on black, close to
 *    the intended design rather than to a hole in the page. The context is
 *    watched, and the renderer is rebuilt if it is ever lost.
 *
 * 2. IT MUST BE READABLE. The grains are bright, they are drawn in two
 *    passes (a body and a wide soft glow), the depth fade is gentle, and the
 *    world itself carries landscape — a rolling veld under every zone, ridge
 *    lines on the horizon, streetlights along the M1 — so there is always
 *    something to read, even in the gaps between places.
 *
 * 3. IT MUST ANSWER THE MOUSE. The pointer is not decoration: it leans the
 *    camera (a real orbit around the flight path, so you can look off to one
 *    side while the journey continues) and it disturbs the grain it passes
 *    over, pushing and lifting it, which is what makes the cloud feel like a
 *    substance rather than a picture.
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

const VERT = /* glsl */ `
  attribute float aSeed;
  attribute float aShade;

  uniform float uFade;
  uniform float uMotion;
  uniform float uEdge;

  uniform float uTime;
  uniform float uSize;
  uniform float uPixel;
  uniform float uSizeMul;
  uniform float uAlphaMul;
  uniform vec2 uPointer;
  uniform float uHover;
  uniform float uAspect;

  varying float vAlpha;
  varying float vSeed;

  void main() {
    vSeed = aSeed;
    vec3 p = position;

    // Ambient drift: everything breathes a few centimetres. It is what makes
    // the world feel like air rather than a model, and it is free — it is
    // vertex work on a cloud that is already being transformed.
    float t = uTime * 0.35 + aSeed * 26.0;
    float amp = 0.09 * uMotion;
    p.x += sin(t) * amp;
    p.y += sin(t * 1.31 + 1.7) * amp * 0.9;
    p.z += cos(t * 0.87 + 0.4) * amp;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float depth = max(0.4, -mv.z);

    // ── the pointer ──────────────────────────────────────────────────────
    // Each grain measures itself against the cursor in screen space, and if
    // it is near it gets pushed outward, swirled, lifted toward the lens and
    // lit. Because the push is scaled by depth, the effect is the same size
    // on screen near and far — a hand drawn through the field, not a bug.
    vec4 clip = projectionMatrix * mv;
    vec2 ndc = clip.xy / max(0.0001, clip.w);
    vec2 d = (ndc - uPointer) * vec2(uAspect, 1.0);
    float dist = length(d);
    float infl = (1.0 - smoothstep(0.0, 0.4, dist)) * uHover;
    if (infl > 0.001) {
      vec2 dir = dist > 0.0001 ? d / dist : vec2(0.0);
      vec2 tang = vec2(-dir.y, dir.x);
      mv.xy += (dir * 0.85 + tang * 0.45) * infl * 0.06 * depth;
      mv.z += infl * 0.55;
      clip = projectionMatrix * mv;
    }

    float size = (uSize * uPixel / depth) * (1.0 + infl * 0.85) * uSizeMul;
    gl_PointSize = clamp(size, 1.0 * uPixel, 3.0 * uPixel * uSizeMul);

    // Depth is brightness, gently: the far city is silver haze, not soot.
    float far = 1.0 - smoothstep(150.0, 460.0, depth);
    float near = 1.0 - smoothstep(2.0, 30.0, depth) * 0.36;
    float twinkle = 0.72 + 0.28 * sin(uTime * 1.1 + aSeed * 40.0);
    // A frame dissolving at its border, so it never reads as a card with an
    // edge: the picture thins into the same dust it is made of.
    float border = max(abs(position.x), abs(position.y)) * 2.0;
    float rim = mix(1.0, smoothstep(1.0, 0.68, border), uEdge);

    vAlpha = far * near * twinkle * uAlphaMul * (1.0 + infl * 1.8) * uFade * aShade * rim;

    gl_Position = clip;
  }
`;

const FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vSeed;

  void main() {
    // A soft round grain with a hot core, additive: white and cold silver,
    // never warm. Multiple grains overlapping bloom into a silver ridge.
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = dot(d, d);
    if (r > 0.25) discard;
    float core = smoothstep(0.25, 0.0, r);
    float halo = smoothstep(0.25, 0.1, r) * 0.35;
    vec3 col = mix(vec3(0.78, 0.83, 0.9), vec3(1.0), core);
    gl_FragColor = vec4(col, (core + halo) * vAlpha);
  }
`;

const smoothstep01 = (k: number) => k * k * (3 - 2 * k);

/** How far in front of the lens a picked frame is hung. */
const SHOT_DIST = 26;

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
    // section degrades to its copy on black rather than to an error.
    if (typeof WebGLRenderingContext === 'undefined') return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1600);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: false,
      });
    } catch {
      return;
    }
    renderer.setClearColor(0x050505, 1);

    // A context can be lost at any time — a tab backgrounded for hours, a
    // laptop switching GPUs. Losing it must not leave a dead frame behind.
    let dead = false;
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        dead = true;
      },
      false,
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        dead = false;
      },
      false,
    );

    // How much grain this device can actually push. The cloud is one draw
    // call either way, so the count is limited by fill rate, not by CPU.
    const grainCount = () => {
      const w = window.innerWidth;
      let base = 300000;
      if (w < 1400) base = 220000;
      if (w < 900) base = 140000;
      if (w < 520) base = 80000;
      // A phone or a low-core laptop can push points happily; it cannot push
      // them at this density. Ask the device rather than assume.
      const cores = navigator.hardwareConcurrency ?? 8;
      const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
      if (cores <= 4 || mem <= 4) base = Math.round(base * 0.62);
      return base;
    };

    let world = buildWorld(grainCount());
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(world.positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(world.seeds, 1));
    geometry.setAttribute('aShade', new THREE.BufferAttribute(new Float32Array(world.count).fill(1), 1));

    const shared = {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(2, 2) },
      uHover: { value: 1 },
      uAspect: { value: 1 },
      uPixel: { value: Math.min(window.devicePixelRatio || 1, 2) },
    };

    const makeMaterial = (
      size: number,
      sizeMul: number,
      alpha: number,
      motion = 1,
      fade: { value: number } | null = null,
      edge = 0,
    ) =>
      new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uSize: { value: size },
          uSizeMul: { value: sizeMul },
          uAlphaMul: { value: alpha },
          uMotion: { value: motion },
          uFade: fade ?? { value: 1 },
          uEdge: { value: edge },
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });

    // Two passes over the same buffer: a tight bright body, and a wide soft
    // glow behind it. Two draw calls, and the field reads as light rather
    // than as dots.
    const bodyMat = makeMaterial(30, 1, 0.46);
    const glowMat = makeMaterial(30, 2.6, 0.17);
    const body = new THREE.Points(geometry, bodyMat);
    const glow = new THREE.Points(geometry, glowMat);
    body.frustumCulled = false;
    glow.frustumCulled = false;
    scene.add(glow);
    scene.add(body);

    const posCurve = new THREE.CatmullRomCurve3(CAM.map((c) => new THREE.Vector3(...c.pos)));
    const tgtCurve = new THREE.CatmullRomCurve3(CAM.map((c) => new THREE.Vector3(...c.tgt)));
    const camPos = new THREE.Vector3();
    const camTgt = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const axis = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    /* ── the approved frames, as grain ──────────────────────────────────
     * Each moment's picked frame is baked into a relief point cloud and hung
     * in the world where the camera stops, facing that stop. Same shader as
     * everything else, so it twinkles, drifts and answers the pointer like
     * the rest of the field. You travel toward it, through it, and out.
     */
    type Shot = {
      body: THREE.Points;
      glow: THREE.Points;
      mats: THREE.ShaderMaterial[];
      fade: { value: number };
    };
    const shots: Shot[] = [];
    const ahead = new THREE.Vector3();
    const right = new THREE.Vector3();
    const lift = new THREE.Vector3();
    const hang = (shot: Shot, zoom: number, sway: number, tilt: number) => {
      ahead.set(0, 0, -1).applyQuaternion(camera.quaternion);
      right.set(1, 0, 0).applyQuaternion(camera.quaternion);
      lift.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const halfH = SHOT_DIST * Math.tan((camera.fov * Math.PI) / 360);
      const halfW = halfH * camera.aspect;
      const h = Math.max(halfH * 2, (halfW * 2) / (16 / 9));
      const w = h * (16 / 9);
      for (const p of [shot.body, shot.glow]) {
        p.position
          .copy(camera.position)
          .addScaledVector(ahead, SHOT_DIST)
          .addScaledVector(right, sway * w)
          .addScaledVector(lift, tilt * h);
        p.quaternion.copy(camera.quaternion);
        p.scale.set(w * zoom, h * zoom, w * zoom * 0.1);
      }
    };

    const placeShot = (k: number, geom: ShotGeom) => {
      const c = CAM[k];
      if (!c) return null;
      const pos = new THREE.Vector3(...c.pos);
      const tgt = new THREE.Vector3(...c.tgt);
      const scale = geom.scaleFor(camera, pos.distanceTo(tgt));
      const fade = { value: 0 };
      const bodyMat = makeMaterial(24, 1, 0.98, 3.6, fade, 0);
      const glowMat = makeMaterial(24, 2.4, 0.24, 3.6, fade, 0);
      const body = new THREE.Points(geom.geometry, bodyMat);
      const glow = new THREE.Points(geom.geometry, glowMat);
      for (const p of [body, glow]) {
        p.position.copy(tgt);
        p.lookAt(pos);
        p.scale.copy(scale);
        p.frustumCulled = false;
        p.visible = false;
        scene.add(p);
      }
      return { body, glow, mats: [bodyMat, glowMat], fade };
    };

    const shotStep = window.innerWidth < 900 ? 2 : 1;
    Promise.all(Array.from({ length: SHOT_COUNT }, (_, k) => loadShot(k, shotStep)))
      .then((list) => {
        if (torn) return;
        list.forEach((geom, k) => {
          if (!geom) return;
          const shot = placeShot(k, geom);
          if (shot) shots[k] = shot;
        });
      })
      .catch(() => {
        /* no binaries: the journey still runs on the procedural world */
      });

    const resizeShots = () => {
      const w = stage.clientWidth || window.innerWidth;
      // one grain per sample pixel: the 720-wide bake is drawn at the size it
      // was sampled for, so the frame is neither blown out nor gappy
      const size = (w * 1.06 * SHOT_DIST) / 720;
      for (const shot of shots) {
        if (!shot) continue;
        for (const m of shot.mats) m.uniforms.uSize.value = size;
      }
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
      resizeShots();
      const want = grainCount();
      if (world.count < want * 0.7) {
        // Crossing into a bigger screen: rebuild once, at the new size.
        world = buildWorld(want);
        geometry.setAttribute('position', new THREE.BufferAttribute(world.positions, 3));
        geometry.setAttribute('aSeed', new THREE.BufferAttribute(world.seeds, 1));
        geometry.setAttribute('aShade', new THREE.BufferAttribute(new Float32Array(world.count).fill(1), 1));
      }
    };
    resize();

    /* ── the mouse: one tracker, two jobs ──────────────────────────────── */
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
    const look = { x: 0, y: 0 };
    const ndc = { x: 2, y: 2 };
    const onMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      ptr.tx = (e.clientX / w - 0.5) * 2;
      ptr.ty = (e.clientY / h - 0.5) * 2;
      const rect = canvas.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    };
    const onLeave = () => {
      ndc.x = 2;
      ndc.y = 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });

    /* ── scroll: measured every frame, eased, never cached ─────────────── */
    let stopTicker: (() => void) | null = null;
    let visible = true;
    let torn = false;
    let lastAct = -1;
    let shown = 0;

    const measure = (): number => {
      const rect = track.getBoundingClientRect();
      const span = track.offsetHeight - window.innerHeight;
      if (span <= 0) return 0;
      return Math.min(1, Math.max(0, -rect.top / span));
    };

    import('gsap')
      .then((mod) => {
        if (torn) return;
        const gsap = mod.gsap ?? mod.default;
        // The ticker is only a clock; it pauses on a hidden tab for free.
        let prev = 0;

        const draw = (time: number) => {
          if (torn || dead) return;
          shared.uTime.value = reduced ? 0 : time;
          shared.uPointer.value.set(ndc.x, ndc.y);

          if (!reduced) {
            ptr.x += (ptr.tx - ptr.x) * 0.05;
            ptr.y += (ptr.ty - ptr.y) * 0.05;
            look.x += (ptr.x - look.x) * 0.07;
            look.y += (ptr.y - look.y) * 0.07;
          }

          // The measurement is the truth. The ease only softens the read:
          // ~110ms of travel, time-based, so a trackpad flick and a scrollbar
          // drag both settle the same way and no boundary can be skipped.
          const raw = measure();
          const dt = prev === 0 ? 16 : Math.min(64, Math.max(4, (time - prev) * 1000));
          prev = time;
          if (shown === 0 && Math.abs(raw) > 0) shown = raw; // first frame: land, don't travel

          // Eased, then rate-limited. The ease is the scrub the site used to
          // get from ScrollTrigger; the cap is the promise that no chapter can
          // be skipped — however hard the wheel or the scrollbar is thrown,
          // the journey cannot advance faster than about one full pass per
          // second, so every act is on screen for at least ~180ms on its way
          // past, and usually far longer.
          const eased = (raw - shown) * (1 - Math.exp(-dt / 110));
          const cap = 0.9 * (dt / 1000);
          shown += Math.sign(eased) * Math.min(Math.abs(eased), cap);
          shown = Math.min(1, Math.max(0, shown));

          if (!visible) return;

          const actFloat = Math.min(5.999, Math.max(0, shown * ACTS.length));
          const idxAct = Math.floor(actFloat);
          const u = smoothstep01(actFloat - idxAct);
          const [from, to] = ACT_SPAN[idxAct];
          const idx = from + (to - from) * u;
          const t = idx / (CAM.length - 1);

          posCurve.getPoint(t, camPos);
          tgtCurve.getPoint(t, camTgt);

          // ── free look ─────────────────────────────────────────────────
          // The camera orbits the point it is looking at, by up to ~18° of
          // yaw and ~9° of pitch. The journey keeps running underneath: the
          // scroll still owns where you are, the mouse only owns where you
          // are looking, which is the difference between a film and a room.
          toCam.copy(camPos).sub(camTgt);
          const yaw = look.x * 0.32;
          const pitch = -look.y * 0.16;
          const cy = Math.cos(yaw);
          const sy = Math.sin(yaw);
          const ox = toCam.x * cy - toCam.z * sy;
          const oz = toCam.x * sy + toCam.z * cy;
          toCam.set(ox, toCam.y, oz);
          axis.copy(toCam).cross(up).normalize();
          toCam.applyAxisAngle(axis, pitch);
          camPos.copy(camTgt).add(toCam);

          if (!reduced) camPos.y += Math.sin(time * 0.3) * 0.16;

          camera.position.copy(camPos);
          camera.lookAt(camTgt);
          camera.updateMatrixWorld();

          /* ── the moments ─────────────────────────────────────────────
           * One picked frame on screen at a time, full bleed, made of the
           * same grain as everything else — it twinkles, it drifts, it parts
           * around the pointer. It pushes in as the journey advances and
           * dissolves at the seam into the frame waiting behind it: the
           * aerial you fall through, the street at the bottom of it.
           */
          let lit = 0;
          for (let k = 0; k < shots.length; k += 1) {
            const shot = shots[k];
            if (!shot) continue;
            const w = idx - (k - 0.5);
            let f = 0;
            if (w > -0.07 && w < 1.07) {
              const edge = Math.min(Math.min((w + 0.07) / 0.19, (1.07 - w) / 0.19), 1);
              f = edge * edge * (3 - 2 * edge);
            }
            shot.fade.value = f;
            const on = f > 0.01;
            shot.body.visible = on;
            shot.glow.visible = on;
            if (on) {
              // every other frame is a plunge: the aerial you fall into,
              // and the street waiting at the bottom of it
              const deep = Math.pow(smoothstep01(Math.min(1, Math.max(0, w))), 1.4);
              const zoom = 1 + (k % 2 === 0 ? 0.5 : 0.09) * deep;
              hang(shot, zoom, (k % 2 === 0 ? -1 : 1) * (w - 0.5) * 0.035, (w - 0.5) * -0.02);
            }
            if (f > lit) lit = f;
          }
          // the world is the connective tissue; under a frame it steps back
          // to a whisper so the picture is never doubled
          bodyMat.uniforms.uAlphaMul.value = 0.46 * (1 - 0.9 * lit);
          glowMat.uniforms.uAlphaMul.value = 0.17 * (1 - 0.9 * lit);
          try {
            renderer.render(scene, camera);
          } catch {
            // A lost context throws here. Stop drawing rather than throwing
            // sixty times a second; the restore handler below revives it.
            dead = true;
            return;
          }

          if (railRef.current) railRef.current.style.transform = `scaleY(${shown.toFixed(4)})`;
          if (idxAct !== lastAct) {
            lastAct = idxAct;
            setAct(idxAct);
          }
        };

        gsap.ticker.add(draw);
        stopTicker = () => gsap.ticker.remove(draw);
      })
      .catch(() => {
        // gsap could not load (a blocked chunk, an odd network). The copy is
        // already on screen and the field holds its first frame, which is
        // still a readable picture rather than a hole in the page.
      });

    /* ── only draw what is on screen ───────────────────────────────────── */
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
    }, { rootMargin: '150px' });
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
      geometry.dispose();
      bodyMat.dispose();
      glowMat.dispose();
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
