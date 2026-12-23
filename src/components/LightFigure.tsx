import React, { useEffect, useRef, useState } from 'react';
import { gather, program, STRIDE } from './lightCloud';

/**
 * Papi, made of light.
 *
 * `about-light.webp` is the drawing; every bright pixel in it is a chance for
 * a particle to stand there. They fall in with the light from above as the
 * hero dissolves (`reveal`, 0 to 1, see Dissolve), breathe, turn a little towards the pointer, and part around
 * it. All motion happens in the vertex shader, so the page thread only sends a
 * handful of numbers a frame. Without WebGL the drawing itself is shown.
 */

const STILL = '/images/about-light.webp';
const ASPECT = 896 / 1196;
const DUST = 1500;
const FALLING = 1300;

const POINT_VERTEX = `
attribute vec3 place;
attribute vec4 tint;   // rgb, brightness
attribute vec4 chance; // four random numbers
attribute float kind;  // 0 figure, 1 dust, 2 falling light, 3 glow
uniform vec2 view;     // canvas, css pixels
uniform vec4 frame;    // figure: centre x, centre y, width, height
uniform vec3 pointer;  // css pixels, strength
uniform vec2 look;
uniform float time, arrive, density;
varying vec4 colour;
varying float soft;

void main() {
  vec2 p;
  float alpha = tint.a;
  float z = place.z;
  float size = mix(1.0, 2.1, chance.x * chance.x);
  float here = smoothstep(chance.y * 0.55, chance.y * 0.55 + 0.45, arrive);
  soft = 0.0;

  if (kind == 1.0) {
    p = fract(place.xy + vec2(sin(time * 0.05 + chance.z * 6.3) * 0.02, time * (0.002 + chance.w * 0.005))) * view;
    p += look * (4.0 + 16.0 * chance.x);
    alpha *= 0.35 + 0.65 * abs(sin(time * (0.2 + chance.z * 0.5) + chance.w * 6.3));
    alpha *= smoothstep(0.0, 0.5, arrive);
  } else if (kind == 2.0) {
    // Light, falling from above the frame on to the hand.
    float fall = fract(place.y + time * (0.05 + 0.07 * chance.z));
    vec2 at = vec2(place.x, mix(-0.62, 0.17 + chance.w * 0.05, fall));
    p = frame.xy + at * frame.zw + look * 10.0;
    alpha *= smoothstep(0.0, 0.2, fall) * (1.0 - smoothstep(0.93, 1.0, fall)) * smoothstep(0.1, 0.7, arrive);
    size *= 0.8 * clamp(frame.z / 640.0, 0.6, 1.0);
  } else {
    vec2 at = place.xy;
    // The nearer the edge of the drawing, the looser it holds.
    float loose = smoothstep(0.34, 0.5, abs(at.x)) + smoothstep(0.24, 0.5, at.y);
    float drift = 0.0012 + 0.022 * loose * chance.w;
    at += drift * vec2(sin(time * (0.5 + chance.z) + chance.x * 40.0), cos(time * (0.4 + chance.w) + chance.z * 40.0));
    at.y += sin(time * 0.75) * 0.0022 * (1.0 - at.y);
    float gone = 1.0 - here;
    at += gone * gone * vec2((chance.z - 0.5) * 0.7, -0.35 - 0.8 * chance.w);
    p = frame.xy + at * frame.zw;
    p += look * z * frame.z * 0.045;

    // A hand through dust: they step aside, and come back.
    vec2 away = p - pointer.xy;
    float reach = frame.z * 0.085;
    float push = pointer.z * exp(-dot(away, away) / (reach * reach));
    p += normalize(away + 0.001) * push * reach * (0.3 + 0.7 * chance.x);
    p.y -= push * 14.0 * chance.z;

    alpha *= here * (1.0 - 0.8 * smoothstep(0.42, 0.5, abs(place.x))) * (1.0 - smoothstep(0.32, 0.5, place.y));
    // Few of them twinkle, slowly.
    alpha *= 1.0 - 0.6 * step(0.8, chance.y) * abs(sin(time * (0.6 + chance.x) + chance.z * 6.3));
    alpha *= 1.0 + push * 0.8;
    size *= frame.z / 720.0 * (1.0 + z * 0.35);
    if (kind == 3.0) { size = frame.z * (0.020 + 0.02 * chance.x); soft = 1.0; }
    else size = max(size, 0.75);
  }
  colour = vec4(tint.rgb, alpha);
  gl_Position = vec4(p / view * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = max(1.5, size * density * (soft > 0.5 ? 1.0 : 1.7));
}`;

const POINT_FRAGMENT = `
precision mediump float;
varying vec4 colour;
varying float soft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = soft > 0.5 ? pow(max(0.0, 1.0 - d), 2.0) * 0.085 : smoothstep(1.0, 0.25, d);
  gl_FragColor = vec4(colour.rgb * colour.a * a, 1.0);
}`;

const SHAFT_VERTEX = `
attribute vec2 corner;
varying vec2 at;
uniform vec2 view, look;
uniform vec4 frame;
void main() {
  at = vec2(corner.x, corner.y * 0.5 + 0.5);
  vec2 p = frame.xy + vec2(corner.x * 0.24 + 0.05, mix(-0.75, 0.24, at.y)) * frame.zw + look * 10.0;
  gl_Position = vec4(p / view * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;

const SHAFT_FRAGMENT = `
precision highp float;
varying vec2 at;
uniform float time, arrive;
float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
float streak(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  float x = at.x;
  float lines = streak(x * 9.0 + time * 0.05) * 0.5 + pow(streak(x * 34.0 - time * 0.04 + 20.0), 4.0) * 0.8;
  float sides = pow(max(0.0, 1.0 - x * x), 2.0);
  float down = smoothstep(0.0, 0.3, at.y) * mix(0.25, 1.0, at.y * at.y) * (1.0 - smoothstep(0.88, 1.0, at.y));
  // Where it lands, in the hand.
  vec2 pool = vec2(x / 0.42, (at.y - 0.89) / 0.05);
  float land = exp(-dot(pool, pool)) * 0.36;
  float light = (lines * sides * down * 0.62 + land) * smoothstep(0.1, 0.9, arrive) * (0.92 + 0.08 * sin(time * 0.6));
  gl_FragColor = vec4(vec3(0.80, 0.88, 0.95) * light, 1.0);
}`;

/** Roughly how near the viewer each part of the drawing is, -0.5 to 1. */
const depth = (x: number, y: number) => {
  const hill = (cx: number, cy: number, w: number, h: number) => Math.exp(-(((x - cx) / w) ** 2) - ((y - cy) / h) ** 2);
  return -0.45 + 0.75 * hill(0.05, -0.17, 0.2, 0.2) + 1.3 * hill(0.06, 0.15, 0.15, 0.14) + 0.2 * hill(0, 0.3, 0.5, 0.2);
};

/** The air around him, first, so thinning the figure never empties it. */
const air: NonNullable<Parameters<typeof gather>[4]> = (add, random) => {
  for (let i = 0; i < DUST; i++) {
    const warm = random() < 0.45;
    add(random(), random(), 0, 1, warm ? 0.5 : 0.92, warm ? 0.3 : 0.86, 0.12 + 0.5 * random() ** 3, 1);
  }
  for (let i = 0; i < FALLING; i++) {
    const x = 0.05 + (random() + random() + random() - 1.5) * 0.17;
    add(x, random(), 0, 0.86, 0.93, 1, 0.2 + 0.6 * random() ** 2, 2);
  }
};

const LightFigure: React.FC<{ reveal: React.RefObject<number>; className?: string }> = ({ reveal, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [plain, setPlain] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const section = canvas?.closest('section');
    if (!canvas || !section || plain) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const small = window.matchMedia('(max-width: 767px)').matches;
    let stop = () => {};
    let gone = false;

    const begin = (image: HTMLImageElement) => {
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
      const points = gl && program(gl, POINT_VERTEX, POINT_FRAGMENT);
      const shafts = gl && program(gl, SHAFT_VERTEX, SHAFT_FRAGMENT);
      const data = points && shafts ? gather(image, small ? 34000 : 72000, depth, DUST + FALLING, air) : null;
      if (!gl || !points || !shafts || !data) { setPlain(true); return; }

      const cloud = gl.createBuffer(), sheet = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cloud);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, sheet);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      const total = data.length / STRIDE;
      const layout = ([['place', 3, 0], ['tint', 4, 3], ['chance', 4, 7], ['kind', 1, 11]] as const)
        .map(([name, n, from]) => [gl.getAttribLocation(points, name), n, from * 4] as const);
      const corner = gl.getAttribLocation(shafts, 'corner');
      const spot = (p: WebGLProgram, names: string[]) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
      const pu = spot(points, ['view', 'frame', 'pointer', 'look', 'time', 'arrive', 'density']);
      const su = spot(shafts, ['view', 'frame', 'look', 'time', 'arrive']);

      let W = 0, H = 0, density = 1, frame: [number, number, number, number] = [0, 0, 1, 1];
      let raf = 0, last = 0, time = 3, arrive = calm ? 1 : 0, shown = total, slow = 0;
      let seen = false;
      const aim = { x: 0, y: 0, on: 0 }, now = { x: 0, y: 0, on: 0, lx: 0, ly: 0 };

      const measure = () => {
        W = canvas.clientWidth; H = canvas.clientHeight;
        density = Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2);
        canvas.width = Math.round(W * density);
        canvas.height = Math.round(H * density);
        gl.viewport(0, 0, canvas.width, canvas.height);
        if (W < 768 || H > W) {
          // Upright screens: above the words, which sit at the foot of the section.
          const w = Math.min(W * 1.12, H * 0.76 * ASPECT), h = w / ASPECT;
          frame = [W / 2, H * 0.06 + h / 2, w, h];
        } else {
          const h = Math.min(H * 1.04, W * 0.62 / ASPECT), w = h * ASPECT;
          frame = [Math.min(W * 0.71, W - w * 0.46), H - h / 2 + H * 0.05, w, h];
        }
      };

      const paint = () => {
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(shafts);
        gl.bindBuffer(gl.ARRAY_BUFFER, sheet);
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(su.view, W, H);
        gl.uniform4f(su.frame, ...frame);
        gl.uniform2f(su.look, now.lx, now.ly);
        gl.uniform1f(su.time, time);
        gl.uniform1f(su.arrive, arrive);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(corner);

        gl.useProgram(points);
        gl.bindBuffer(gl.ARRAY_BUFFER, cloud);
        for (const [at, n, from] of layout) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, STRIDE * 4, from); }
        gl.uniform2f(pu.view, W, H);
        gl.uniform4f(pu.frame, ...frame);
        gl.uniform3f(pu.pointer, now.x, now.y, now.on);
        gl.uniform2f(pu.look, now.lx, now.ly);
        gl.uniform1f(pu.time, time);
        gl.uniform1f(pu.arrive, arrive);
        // Fewer particles, drawn a little larger, so a thinner figure is as bright.
        gl.uniform1f(pu.density, density * Math.min(1.35, Math.sqrt(total / shown)));
        gl.drawArrays(gl.POINTS, 0, shown);
        for (const [at] of layout) gl.disableVertexAttribArray(at);
      };

      // The section stays pinned while What I Do slides over it, so being "in
      // view" is not enough: once it is fully covered there is nothing to draw.
      const cover = section.closest('[data-dissolve]')?.lastElementChild;
      const hidden = () => reveal.current <= 0.02 || (cover?.getBoundingClientRect().top ?? 1) <= 0;
      const tick = (t: number) => {
        raf = 0;
        if (!seen || document.hidden || hidden()) return;
        const gap = last ? t - last : 16;
        last = t;
        const dt = Math.min(0.05, gap / 1000);
        time += dt;
        const ease = (rate: number) => 1 - Math.exp(-dt * rate);
        // Scrolled, not timed: he gathers as far as the photograph has gone.
        const due = Math.min(1, Math.max(0, (reveal.current - 0.12) / 0.8));
        arrive += (due - arrive) * ease(7);
        now.x += (aim.x - now.x) * ease(9);
        now.y += (aim.y - now.y) * ease(9);
        now.on += (aim.on - now.on) * ease(aim.on ? 5 : 1.8);
        now.lx += ((aim.on ? aim.x / W - 0.5 : 0) * 1.6 - now.lx) * ease(2.5);
        now.ly += ((aim.on ? aim.y / H - 0.5 : 0) * 1.2 - now.ly) * ease(2.5);
        // A struggling machine gets a thinner figure rather than a slow one.
        slow = gap > 24 ? slow + 1 : Math.max(0, slow - 0.5);
        if (slow > 40 && shown > total * 0.4) { shown = Math.floor(shown * 0.75); slow = 0; }
        paint();
        raf = requestAnimationFrame(tick);
      };
      const wake = () => {
        if (raf || !seen || document.hidden) return;
        if (calm) { paint(); return; }
        last = 0;
        raf = requestAnimationFrame(tick);
      };
      const move = (e: PointerEvent) => {
        const box = canvas.getBoundingClientRect();
        aim.x = e.clientX - box.left; aim.y = e.clientY - box.top;
        if (!aim.on && now.on < 0.05) { now.x = aim.x; now.y = aim.y; }
        aim.on = 1;
      };
      const leave = () => { aim.on = 0; };
      const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); setPlain(true); };

      measure();
      const ro = new ResizeObserver(() => { measure(); if (seen) paint(); });
      const io = new IntersectionObserver(([entry]) => { seen = !!entry?.isIntersecting; wake(); }, { threshold: 0.15 });
      ro.observe(canvas);
      io.observe(section);
      window.addEventListener('scroll', wake, { passive: true });
      document.addEventListener('visibilitychange', wake);
      canvas.addEventListener('webglcontextlost', lost);
      if (!calm) {
        section.addEventListener('pointermove', move, { passive: true });
        section.addEventListener('pointerleave', leave);
        section.addEventListener('pointerup', leave);
        section.addEventListener('pointercancel', leave);
      }
      stop = () => {
        cancelAnimationFrame(raf);
        ro.disconnect(); io.disconnect();
        window.removeEventListener('scroll', wake);
        document.removeEventListener('visibilitychange', wake);
        canvas.removeEventListener('webglcontextlost', lost);
        section.removeEventListener('pointermove', move);
        section.removeEventListener('pointerleave', leave);
        section.removeEventListener('pointerup', leave);
        section.removeEventListener('pointercancel', leave);
        gl.deleteBuffer(cloud); gl.deleteBuffer(sheet);
        gl.deleteProgram(points); gl.deleteProgram(shafts);
      };
    };

    // Built on the first scroll, or in a quiet moment once the opening is over:
    // never with the first paint, and never in the middle of the vault.
    let timer = 0;
    let fetched = false;
    const fetchIt = () => {
      if (fetched || gone) return;
      fetched = true;
      window.clearTimeout(timer);
      window.removeEventListener('scroll', fetchIt);
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => { if (!gone) begin(image); };
      image.onerror = () => { if (!gone) setPlain(true); };
      image.src = STILL;
    };
    const later = () => { timer = window.setTimeout(() => (document.querySelector("[data-opening='true']") ? later() : fetchIt()), 3000); };
    window.addEventListener('scroll', fetchIt, { passive: true });
    later();

    return () => { gone = true; window.clearTimeout(timer); window.removeEventListener('scroll', fetchIt); stop(); };
  }, [plain, reveal]);

  return plain ? (
    <img
      src={STILL}
      alt="Papi Raborife, hand on chin, drawn in particles of light"
      className={`absolute inset-x-0 top-[6%] mx-auto h-[60%] w-auto max-w-none object-contain md:landscape:left-auto md:landscape:right-[4%] md:landscape:top-[2%] md:landscape:mx-0 md:landscape:h-full ${className}`}
      onError={(e) => { e.currentTarget.style.display = 'none'; }}
    />
  ) : (
    <canvas ref={canvasRef} role="img" aria-label="Papi Raborife, hand on chin, made of particles of light" className={`absolute inset-0 h-full w-full ${className}`} />
  );
};

export default LightFigure;
