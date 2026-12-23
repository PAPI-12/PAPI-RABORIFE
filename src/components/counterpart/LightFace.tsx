import React, { useEffect, useRef, useState } from 'react';
import type { Engine } from './engine';
import { gather, program, STRIDE } from '../lightCloud';

/**
 * The counterpart's face: Papi's, and his beanie, made of light.
 *
 * Every particle knows where on the face it stands, and the vertex shader is
 * the rig. The mouth is driven by the sound of the reply as it plays: loudness
 * drops the jaw, brightness of the sound spreads the lips. The visitor's own
 * voice runs over the face as a pale ripple. It blinks, glances at the
 * pointer, looks up to think, and closes its eyes when the talk is over.
 *
 * The numbers in the shader are places in `ai-face-light.webp`, measured from
 * its centre, with the picture 1 wide.
 */

const STILL = '/images/ai-face-light.webp';
const DUST = 420;
const SAMPLES = 2048;

const VERTEX = `
attribute vec3 place;
attribute vec4 tint;
attribute vec4 chance;
attribute float kind;
uniform vec2 turn;     // yaw, pitch
uniform vec2 gaze;
uniform float time, arrive, size, density, open, wide, blink, brow, smile, hearing, loose, dim;
varying vec4 colour;
varying float soft;

const float LIPS = 0.2555;
const float HALF = 0.094;

void main() {
  vec2 p = place.xy;
  float alpha = tint.a;
  vec3 rgb = tint.rgb;
  soft = 0.0;

  if (kind == 1.0) {
    p = fract(place.xy + vec2(sin(time * 0.06 + chance.z * 6.3) * 0.03, -time * (0.004 + chance.w * 0.012))) - 0.5;
    alpha *= abs(sin(time * (0.2 + chance.z * 0.5) + chance.w * 6.3)) * smoothstep(0.5, 0.3, length(p));
    gl_Position = vec4(p * vec2(2.0, -2.0), 0.0, 1.0);
    gl_PointSize = max(1.0, (0.8 + 1.4 * chance.x) * density);
    colour = vec4(rgb, alpha * arrive * dim);
    return;
  }

  // -- mouth --
  float mx = p.x - 0.0075;
  float t = p.y - LIPS;
  float lip = max(0.0, 1.0 - (mx * mx) / (HALF * HALF));
  // The line where the lips meet belongs to both: half stays, half goes.
  float lower = t > 0.005 ? 1.0 : (t < -0.005 ? 0.0 : step(0.5, chance.y));
  float jaw = mix(sqrt(lip), exp(-mx * mx / 0.05), smoothstep(0.03, 0.10, t)) * lower;
  float ring = exp(-(mx * mx) / 0.014 - (t * t) / 0.005);
  p.y += open * jaw * 0.043;
  p.y -= open * (1.0 - lower) * lip * 0.012 * smoothstep(-0.07, -0.01, t);
  p.x += mx * ring * (wide * 0.20 - open * 0.10);
  p.y -= smile * smoothstep(0.035, 0.10, abs(mx)) * exp(-(t * t) / 0.003 - mx * mx / 0.04) * 0.011;

  // -- eyes --
  float side = p.x < 0.01 ? -1.0 : 1.0;
  vec2 eye = vec2(side < 0.0 ? -0.1095 : 0.1265, 0.0135);
  vec2 e = place.xy - eye;
  float inEye = step(abs(e.x), 0.062) * step(-0.044, e.y) * step(e.y, 0.024);
  float iris = smoothstep(0.029, 0.024, length(e));
  p += gaze * iris * vec2(0.011, 0.007);
  float shut = 0.021 - e.x * e.x * 3.4;
  p.y = mix(p.y, eye.y + shut + e.y * 0.08, inEye * blink * step(e.y, shut));
  alpha *= 1.0 - 0.75 * inEye * blink * smoothstep(0.05, 0.0, length(e * vec2(1.0, 1.6)));

  // -- brows --
  p.y -= brow * 0.017 * smoothstep(-0.03, -0.05, place.y) * smoothstep(-0.115, -0.09, place.y) * smoothstep(0.02, 0.06, abs(place.x - 0.008));

  // -- the visitor's voice, passing over him --
  float far = length(place.xy - vec2(0.0, 0.05));
  float ripple = sin(far * 46.0 - time * 9.0);
  p += normalize(place.xy + 0.001) * ripple * hearing * 0.011;
  rgb = mix(rgb, vec3(0.96, 0.95, 0.90), clamp(hearing * (0.55 + 0.45 * ripple), 0.0, 1.0));
  alpha *= 1.0 + hearing * 0.5 * max(0.0, ripple);

  // -- the light itself --
  float drift = 0.0009 + loose * 0.0055 * chance.w * chance.w;
  p += drift * vec2(sin(time * (0.6 + chance.z) + chance.x * 40.0), cos(time * (0.5 + chance.w) + chance.z * 40.0));
  p.y -= loose * 0.05 * pow(chance.x, 10.0) * fract(time * 0.25 + chance.z);
  float here = smoothstep(chance.y * 0.5, chance.y * 0.5 + 0.5, arrive);
  float gone = 1.0 - here;
  p += gone * gone * vec2((chance.z - 0.5) * 0.9, (chance.w - 0.5) * 0.9);
  alpha *= here * dim;
  alpha *= 1.0 - 0.5 * step(0.85, chance.y) * abs(sin(time * (0.6 + chance.x) + chance.z * 6.3));

  // -- a head, turning --
  vec3 q = vec3(p, place.z);
  float cy = cos(turn.x), sy = sin(turn.x), cp = cos(turn.y), sp = sin(turn.y);
  q = vec3(q.x * cy + q.z * sy, q.y, q.z * cy - q.x * sy);
  q = vec3(q.x, q.y * cp + q.z * sp, q.z * cp - q.y * sp);
  float near = 1.0 / (1.0 - q.z * 0.35);
  p = q.xy * near * 0.96 + vec2(0.0, sin(time * 0.8) * 0.004);

  float s = mix(0.95, 1.9, chance.x * chance.x) * size / 640.0 * near;
  if (kind == 3.0) { s = size * (0.022 + 0.02 * chance.x); soft = 1.0; } else s = max(s, 0.7) * 1.7;
  colour = vec4(rgb, alpha);
  gl_Position = vec4(p * vec2(2.0, -2.0), 0.0, 1.0);
  gl_PointSize = max(1.4, s * density);
}`;

const FRAGMENT = `
precision mediump float;
varying vec4 colour;
varying float soft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = soft > 0.5 ? pow(max(0.0, 1.0 - d), 2.0) * 0.07 : smoothstep(1.0, 0.25, d);
  gl_FragColor = vec4(colour.rgb * colour.a * a, 1.0);
}`;

const depth = (x: number, y: number) => {
  const skull = Math.sqrt(Math.max(0, 1 - (x / 0.3) ** 2 - ((y + 0.02) / 0.5) ** 2)) * 0.26;
  const nose = 0.07 * Math.exp(-((x / 0.045) ** 2) - ((y - 0.1) / 0.075) ** 2);
  const mouth = 0.02 * Math.exp(-((x / 0.09) ** 2) - ((y - 0.255) / 0.05) ** 2);
  return skull + nose + mouth - 0.1;
};

type Props = { engine: Engine | null; className?: string };

const UNIFORMS = ['turn', 'gaze', 'time', 'arrive', 'size', 'density', 'open', 'wide', 'blink', 'brow', 'smile', 'hearing', 'loose', 'dim'] as const;

const LightFace: React.FC<Props> = ({ engine, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const [plain, setPlain] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || plain) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const small = window.matchMedia('(max-width: 767px)').matches;
    let stop = () => {};
    let gone = false;

    const begin = (image: HTMLImageElement) => {
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
      const prog = gl && program(gl, VERTEX, FRAGMENT);
      const data = prog ? gather(image, small ? 30000 : 62000, depth, DUST, (add, random) => {
        for (let i = 0; i < DUST; i++) add(random(), random(), 0, 1, 0.62, 0.42, 0.15 + 0.4 * random() ** 3, 1);
      }) : null;
      if (!gl || !prog || !data) { setPlain(true); return; }
      const cloud = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cloud);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.useProgram(prog);
      for (const [name, n, from] of [['place', 3, 0], ['tint', 4, 3], ['chance', 4, 7], ['kind', 1, 11]] as const) {
        const at = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, n, gl.FLOAT, false, STRIDE * 4, from * 4);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.clearColor(0, 0, 0, 1);
      const u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
      const total = data.length / STRIDE;
      const wave = new Float32Array(SAMPLES);

      let raf = 0, last = 0, seen = false, shown = total, slow = 0;
      let size = 0, density = 1, time = 2, arrive = calm ? 1 : 0;
      let open = 0, wide = 0, brow = 0, smile = 0.4, hearing = 0, loose = 0, dim = 1, lids = 0;
      let blinkAt = 3, blinkEnd = 0;
      const look = { x: 0, y: 0 }, turn = { x: 0, y: 0 }, gaze = { x: 0, y: 0 };

      const measure = () => {
        const box = canvas.clientWidth;
        const d = Math.min(window.devicePixelRatio || 1, 2);
        if (Math.round(box * d) === canvas.width && size) return;
        size = box; density = d;
        canvas.width = canvas.height = Math.max(1, Math.round(box * d));
        gl.viewport(0, 0, canvas.width, canvas.height);
      };

      const frame = (dt: number) => {
        measure();
        const phase = engineRef.current?.get().phase;
        const who = engineRef.current?.wave(wave) ?? null;
        let level = 0, bright = 0;
        if (who) {
          let sum = 0, edge = 0;
          for (let i = 1; i < SAMPLES; i++) { const v = wave[i]; sum += v * v; const d = v - wave[i - 1]; edge += d * d; }
          level = Math.sqrt(sum / SAMPLES);
          // How much of the sound is high: "ee" and "s" against "oh" and "m".
          bright = sum > 1e-5 ? Math.min(1, Math.sqrt(edge / sum) * 2.6) : 0;
        }
        const ease = (rate: number) => 1 - Math.exp(-dt * rate);
        const talking = who === 'ai' && phase === 'speaking';
        const heard = who === 'visitor' && (phase === 'hearing' || phase === 'listening');
        const mouth = talking ? 1 - Math.exp(-Math.max(0, level - 0.012) * 8) : 0;
        open += (mouth - open) * ease(mouth > open ? 32 : 17);
        wide += ((talking ? (bright - 0.42) * 1.6 * Math.min(1, level * 12) : 0) - wide) * ease(14);
        hearing += ((heard ? Math.min(1, level * 7) : 0) * (calm ? 0.4 : 1) - hearing) * ease(heard ? 14 : 5);
        const busy = phase === 'thinking' || phase === 'connecting' || phase === 'asking';
        const over = phase === 'ended' || phase === 'error';
        loose += ((busy ? 1 : over ? 0.35 : 0.08) - loose) * ease(2.5);
        dim += ((over ? 0.5 : 1) - dim) * ease(2);
        brow += ((busy ? 0.75 : phase === 'hearing' ? 0.6 : talking ? open * 0.7 : 0) - brow) * ease(6);
        smile += ((over ? 0.2 : busy ? 0.1 : 0.65) - smile) * ease(3);
        lids += ((phase === 'ended' ? 1 : 0) - lids) * ease(4);

        // Not a metronome: every few seconds, sometimes twice.
        if (time > blinkAt) { blinkEnd = time + 0.17; blinkAt = time + (Math.random() < 0.2 ? 0.32 : 2.4 + Math.random() * 3.6); }
        const left = blinkEnd - time;
        const blink = Math.max(lids, !calm && left > 0 ? Math.sin((left / 0.17) * Math.PI) : 0);

        const sway = calm ? 0 : 1;
        const tx = busy ? -0.16 : look.x * 0.34 + Math.sin(time * 0.43) * 0.05 * sway + (talking ? Math.sin(time * 1.7) * 0.05 * sway : 0);
        const ty = busy ? -0.13 : phase === 'ended' ? 0.14 : look.y * 0.2 + Math.sin(time * 0.61) * 0.025 * sway + (talking ? (open - 0.3) * 0.05 * sway : 0);
        turn.x += (tx - turn.x) * ease(3.2);
        turn.y += (ty - turn.y) * ease(3.2);
        gaze.x += ((busy ? -0.7 : Math.max(-1, Math.min(1, look.x * 1.5))) - gaze.x) * ease(9);
        gaze.y += ((busy ? -1 : Math.max(-1, Math.min(1, look.y * 1.5))) - gaze.y) * ease(9);

        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(u.turn, turn.x, turn.y);
        gl.uniform2f(u.gaze, gaze.x, gaze.y);
        const set = { time: calm ? 2 : time, arrive, size, density: density * Math.min(1.35, Math.sqrt(total / shown)), open, wide, blink, brow, smile, hearing, loose: calm ? 0 : loose, dim };
        for (const [n, v] of Object.entries(set)) gl.uniform1f(u[n as keyof typeof set], v);
        gl.drawArrays(gl.POINTS, 0, shown);
      };

      const tick = (now: number) => {
        raf = 0;
        if (!seen || document.hidden) return;
        const gap = last ? now - last : 16;
        last = now;
        const dt = Math.min(0.05, gap / 1000);
        time += dt;
        arrive = Math.min(1, arrive + dt / 2.2);
        slow = gap > 24 ? slow + 1 : Math.max(0, slow - 0.5);
        if (slow > 40 && shown > total * 0.45) { shown = Math.floor(shown * 0.75); slow = 0; }
        frame(dt);
        raf = requestAnimationFrame(tick);
      };
      const wake = () => { if (!raf && seen && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
      const move = (e: PointerEvent) => {
        if (calm || e.pointerType === 'touch') return;
        const box = canvas.getBoundingClientRect();
        look.x = Math.max(-1, Math.min(1, (e.clientX - box.left - box.width / 2) / (window.innerWidth * 0.6)));
        look.y = Math.max(-1, Math.min(1, (e.clientY - box.top - box.height / 2) / (window.innerHeight * 0.6)));
      };
      const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); setPlain(true); };
      const io = new IntersectionObserver(([entry]) => { seen = !!entry?.isIntersecting; wake(); });
      io.observe(canvas);
      document.addEventListener('visibilitychange', wake);
      window.addEventListener('pointermove', move, { passive: true });
      canvas.addEventListener('webglcontextlost', lost);
      stop = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        document.removeEventListener('visibilitychange', wake);
        window.removeEventListener('pointermove', move);
        canvas.removeEventListener('webglcontextlost', lost);
        gl.deleteBuffer(cloud);
        gl.deleteProgram(prog);
      };
    };

    // On the first scroll, or once the hero above has had time to settle.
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
    const timer = window.setTimeout(fetchIt, 2500);
    window.addEventListener('scroll', fetchIt, { passive: true });
    return () => { gone = true; window.clearTimeout(timer); window.removeEventListener('scroll', fetchIt); stop(); };
  }, [plain]);

  return plain
    ? <img src={STILL} alt="" className={`block aspect-square ${className}`} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
    : <canvas ref={canvasRef} aria-hidden="true" className={`block aspect-square ${className}`} />;
};

export default LightFace;
