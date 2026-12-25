/**
 * The water lab — `/water.html`.
 *
 * The launch's living water, driven by hand, over the real hero section:
 * exactly the same `src/lib/livingWater.ts` the opening paints with, so what
 * is approved here is what ships. No vault, no timeline, no wipe logic of the
 * opening's own — just the water, the hero underneath it, and sliders.
 *
 * Not part of the site: nothing links here, `index.html` is the only entry
 * Vite builds for production.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import Hero from './components/Hero';
import CustomCursor from './components/CustomCursor';
import {
  LOOK, buildSheet, eraseAt, loadWater, paintSheet, resetSheet,
  type Water, type WaterSheet, type WaterLook,
} from './lib/livingWater';
import './index.css';

const RIM_MS = 700;

/** A fallback that is still the real thing: the photograph, if the section
 *  ever fails to mount in this lab. */
class HeroBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <img
        src="/images/hero-landscape-1920.webp"
        alt="Papi Raborife"
        className="h-[100svh] w-full object-cover"
      />
    );
  }
}

const Slider = ({
  label, value, min, max, step, onChange, hint,
}: {
  label: string; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void; hint?: string;
}) => (
  <label className="block">
    <span className="flex items-baseline justify-between gap-3">
      <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#b9b9b0]">{label}</span>
      <span className="font-mono text-[10px] text-[#d7ff4f]">{value.toFixed(2)}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="mt-1 w-full accent-[#d7ff4f]"
    />
    {hint && <span className="mt-0.5 block text-[10px] leading-snug text-[#7e7e78]">{hint}</span>}
  </label>
);

const Lab = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [look, setLook] = useState<WaterLook>(LOOK);
  const lookRef = useRef(look);
  lookRef.current = look;
  const [lift, setLift] = useState(0);
  const liftRef = useRef(0);
  liftRef.current = lift;
  const [fps, setFps] = useState(0);
  const resetTick = useRef(0);
  const [since, setSince] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const water: Water = loadWater();
    let sheet: WaterSheet | null = null;
    let raf = 0;
    const start = performance.now();
    let since = 0;
    const strokes: Array<{ x: number; y: number; at: number; r: number }> = [];
    const at = { x: -9999, y: -9999, on: false };
    let frames = 0;
    let mark = performance.now();
    let tick = resetTick.current;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (!W || !H) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(W * dpr);
      const h = Math.round(H * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        sheet = buildSheet(W, H, dpr);
      }
      if (!sheet) return;
      if (tick !== resetTick.current) {
        tick = resetTick.current;
        resetSheet();
        since = now - start;
        strokes.length = 0;
      }
      const held = now - start - since;
      const vis = 1 - liftRef.current;
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (vis <= 0.001) { c.clearRect(0, 0, w, h); return; }
      paintSheet(c, W, H, dpr, now, sheet, water, held,
        { alpha: vis, pointer: at.on ? { x: at.x, y: at.y } : undefined },
        lookRef.current);

      // The rim a stroke pushes up, so the wipe reads as water and not an
      // eraser — the opening draws the same thing.
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (let i = strokes.length - 1; i >= 0; i -= 1) {
        const s = strokes[i];
        const age = now - s.at;
        if (age > RIM_MS) { strokes.splice(i, 1); continue; }
        const k = 1 - age / RIM_MS;
        c.globalAlpha = 0.5 * k;
        c.strokeStyle = '#eaf7ff';
        c.lineWidth = 1 + 2.5 * k;
        c.beginPath();
        c.arc(s.x, s.y, s.r * (0.72 + 0.3 * (1 - k)), 0, Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;

      frames += 1;
      if (now - mark > 500) {
        setFps(Math.round((frames * 1000) / (now - mark)));
        setSince(Math.round(held));
        frames = 0;
        mark = now;
      }
    };
    raf = requestAnimationFrame(frame);

    const onMove = (ev: PointerEvent) => {
      if (!sheet) return;
      const rect = canvas.getBoundingClientRect();
      const W = rect.width || canvas.clientWidth;
      const H = rect.height || canvas.clientHeight;
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      if (x < 0 || y < 0 || x > W || y > H) return;
      const r = Math.min(W, H) * 0.08 + 40;
      eraseAt(sheet, x, y, r);
      strokes.push({ x, y, at: performance.now(), r });
      if (strokes.length > 120) strokes.splice(0, 120);
      at.x = x;
      at.y = y;
      at.on = true;
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onMove);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onMove);
    };
  }, []);

  const set = <K extends keyof WaterLook>(k: K) => (v: WaterLook[K]) =>
    setLook((prev) => ({ ...prev, [k]: v }));

  return (
    <>
      <HeroBoundary>
        <Hero sealed />
      </HeroBoundary>
      <CustomCursor />

      <canvas
        ref={canvasRef}
        className="fixed inset-0 z-[60] h-full w-full touch-none"
        style={{ opacity: lift >= 1 ? 0 : 1 }}
        aria-hidden
      />

      <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex justify-center p-3">
        <p className="rounded-full bg-black/70 px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.24em] text-[#d7ff4f] backdrop-blur">
          Water lab — move the cursor to push it, watch the hero come through
        </p>
      </div>

      <div className="fixed bottom-4 left-4 z-[70] w-[19rem] rounded-xl border border-white/12 bg-black/80 p-4 backdrop-blur">
        <div className="mb-3 flex items-baseline justify-between">
          <h1 className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#f5f3ee]">The water</h1>
          <span className="font-mono text-[10px] text-[#7e7e78]">{fps} fps · {(since / 1000).toFixed(1)}s</span>
        </div>

        <div className="space-y-3">
          <Slider
            label="Motion" value={look.motion} min={0} max={2.5} step={0.05}
            onChange={set('motion')}
            hint="0 freezes it — drag it back up to see how much of the life is here"
          />
          <Slider
            label="Ripple distance" value={look.amp} min={0} max={34} step={1}
            onChange={set('amp')}
            hint="How far each band of the surface is pushed sideways"
          />
          <Slider
            label="Hero through the water" value={look.glimpse} min={0} max={0.95} step={0.01}
            onChange={set('glimpse')}
            hint="How much of the hero is held inside the water"
          />
          <Slider
            label="Depth" value={look.depth} min={0} max={2} step={0.05}
            onChange={set('depth')}
            hint="Darker floor, darker body"
          />
          <Slider
            label="Light" value={look.light} min={0} max={1.6} step={0.05}
            onChange={set('light')}
            hint="The light breaking on the surface"
          />
          <Slider
            label="Water lifted" value={lift} min={0} max={1} step={0.02}
            onChange={setLift}
            hint="Slide to 1 to see the hero alone — the target it has to work with"
          />
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => { resetTick.current += 1; }}
            className="flex-1 rounded-md bg-[#d7ff4f] px-3 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-black"
          >
            Reset water
          </button>
          <button
            type="button"
            onClick={() => setLook(LOOK)}
            className="flex-1 rounded-md border border-white/20 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#f5f3ee]"
          >
            Shipped values
          </button>
        </div>
      </div>
    </>
  );
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* The real hero is a page component: it expects a router around it. */}
    <BrowserRouter>
      <Lab />
    </BrowserRouter>
  </React.StrictMode>,
);
