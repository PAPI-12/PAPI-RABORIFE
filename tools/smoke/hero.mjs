/** Rain-pane and bounded-work regressions; exercises the real wipe controller
 * and Hero effects. The photograph is the ORIGINAL portrait and the pane is a
 * plate built on it — drawn once onto a canvas, never a computed glass field —
 * so this guards: the base plate is the original, the pane plate is decoded
 * but never shown, the ring squeegees, opaque wipe cores, cached brushes,
 * unique coverage, completion only when ALL of it is wiped, a remembered wipe
 * that survives resizes / restores / remounts (never vanishing, never
 * re-fogging), the scroll-past rule,
 * grain exclusion over the photo, high-DPI effect budgets, clean mobile and
 * reduced-motion modes, and matching cover-aware image/preload candidates. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

/** 'CULTURE LED CREATIVE ' — including the seam space — is 21 glyphs. */
const RING_GLYPHS = 21;

const code = (await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'tsx',
    contents: `
      import { StrictMode } from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { MemoryRouter } from 'react-router-dom';
      import Hero from '../../src/components/Hero';
      import { createHeroWiper } from '../../src/utils/heroWipe';
      const root = createRoot(document.getElementById('root')!);
      (window as any).heroTest = {
        createHeroWiper,
        mount: () => flushSync(() => root.render(
          <StrictMode><MemoryRouter><div className="mix-grain"><Hero /></div></MemoryRouter></StrictMode>
        )),
        seal: (sealed: boolean) => flushSync(() => root.render(
          <StrictMode><MemoryRouter><div className="mix-grain"><Hero sealed={sealed} /></div></MemoryRouter></StrictMode>
        )),
        unmount: () => flushSync(() => root.unmount()),
      };
    `,
  },
  bundle: true, write: false, format: 'iife', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'silent',
})).outputFiles[0].text;

async function boot({ width = 1200, height = 800, dpr = 1, touch = false, reduce = false, mount = true } = {}) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: 'https://papi.example/', pretendToBeVisual: true, runScripts: 'outside-only',
  });
  const { window } = dom;
  const doc = window.document;
  window.innerWidth = width;
  window.innerHeight = height;
  window.devicePixelRatio = dpr;
  const errors = [];
  window.addEventListener('error', e => errors.push(String(e.error || e.message)));
  window.console.error = (...args) => errors.push(args.join(' '));
  window.matchMedia = q => ({
    matches: q.includes('reduce') ? reduce : !touch, media: q,
    addEventListener() {}, removeEventListener() {},
  });
  window.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(target) { this.cb([{ target, isIntersecting: true }]); }
    unobserve() {}
    disconnect() {}
  };
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return this.id === 'hero'
      ? new window.DOMRect(0, -window.scrollY, window.innerWidth, Math.max(window.innerHeight, 540))
      : new window.DOMRect(0, 0, 0, 0);
  };
  let loaded = false;
  Object.defineProperties(window.HTMLImageElement.prototype, {
    complete: { configurable: true, get: () => loaded },
    naturalWidth: { configurable: true, get: () => loaded ? 1920 : 0 },
    naturalHeight: { configurable: true, get: () => loaded ? 1353 : 0 },
  });
  let resolveFonts;
  Object.defineProperty(doc, 'fonts', { value: { ready: new Promise(resolve => { resolveFonts = resolve; }) } });
  let id = 0;
  let now = 100;
  const frames = new Map();
  const idle = new Map();
  const staleIdle = [];
  window.requestAnimationFrame = cb => { frames.set(++id, cb); return id; };
  window.cancelAnimationFrame = key => frames.delete(key);
  window.requestIdleCallback = cb => { idle.set(++id, cb); staleIdle.push(cb); return id; };
  window.cancelIdleCallback = key => idle.delete(key);
  Object.defineProperty(window.performance, 'now', { value: () => now });
  const contexts = new Map();
  const gradients = [];
  let imageDataCalls = 0;
  let readbacks = 0;
  window.HTMLCanvasElement.prototype.getContext = function () {
    if (contexts.has(this)) return contexts.get(this);
    const stack = [];
    const ctx = {
      canvas: this, globalAlpha: 1, globalCompositeOperation: 'source-over',
      paints: 0, erases: 0, draws: 0, strokes: 0, clears: 0, photoDraws: 0,
      save() { stack.push([this.globalAlpha, this.globalCompositeOperation]); },
      restore() { [this.globalAlpha, this.globalCompositeOperation] = stack.pop(); },
      setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {},
      clearRect() { this.clears++; },
      fillRect() { this.paints++; },
      fill() { if (this.globalCompositeOperation === 'destination-out') this.erases++; else this.paints++; },
      stroke() {
        this.strokes++;
        if (this.globalCompositeOperation === 'destination-out') {
          this.erases++;
          this.core = { alpha: this.globalAlpha, color: this.strokeStyle, cap: this.lineCap, width: this.lineWidth };
        }
      },
      drawImage(image) {
        this.draws++;
        if (image.tagName === 'IMG') this.photoDraws++;
        if (image.tagName === 'CANVAS' && image.width === 1280 && this.globalCompositeOperation === 'destination-out') this.maskCuts = (this.maskCuts || 0) + 1;
        if (this.globalCompositeOperation === 'source-over') this.paints++;
        else this.erases++;
      },
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() {
        const stops = [];
        gradients.push(stops);
        return { addColorStop: (offset, color) => stops.push([offset, color]) };
      },
      createImageData: (w, h) => { imageDataCalls++; return { data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {},
      // Only the tiny one-cell-per-pixel coverage probe may be read back;
      // reading the pane itself would be a GPU stall in the wipe path.
      getImageData(x, y, w, h) {
        if (this.canvas.width * this.canvas.height > 20000) throw new Error('GPU readback is not allowed in the wipe path');
        readbacks++;
        return { data: new Uint8ClampedArray(w * h * 4) };
      },
    };
    contexts.set(this, ctx);
    return ctx;
  };
  window.eval(code);
  if (mount) {
    window.heroTest.mount();
    await wait(40);
    // React flushes the canvas effect on its own schedule; on a busy machine
    // 40 ms is not enough. Wait for the pane itself wherever there is one.
    for (let i = 0; i < 100; i++) {
      const pane = doc.querySelector('canvas.hero-rain');
      if (!pane || contexts.has(pane)) break;
      await wait(20);
    }
  }
  const advance = (count = 30) => {
    for (let i = 0; i < count; i++) {
      now += 1000 / 60;
      for (const [key, callback] of [...frames]) if (frames.delete(key)) callback(now);
    }
  };
  advance();
  const pointer = (x, y) => {
    const event = new window.MouseEvent('pointermove', { clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    window.dispatchEvent(event);
    advance();
  };
  const flushIdle = () => { for (const [key, cb] of [...idle]) if (idle.delete(key)) cb(); };
  const imageLoaded = () => {
    loaded = true;
    for (const img of doc.querySelectorAll('#hero img')) img.dispatchEvent(new window.Event('load'));
  };
  const resize = async (w, h = height) => {
    window.innerWidth = w;
    window.innerHeight = h;
    window.dispatchEvent(new window.Event('resize'));
    advance();
    await wait(220);
    advance();
  };
  const canvas = () => doc.querySelector('canvas.hero-rain');
  const close = () => {
    if (mount) window.heroTest.unmount();
    staleIdle.forEach(cb => cb()); // Even an already-queued callback must be harmless.
    assert.equal(errors.length, 0, errors.join('\n'));
    window.close();
  };
  return { window, doc, contexts, gradients, pointer, advance, canvas, flushIdle, staleIdle, idle, resolveFonts, imageLoaded, resize, close, imageDataCalls: () => imageDataCalls, readbacks: () => readbacks };
}

{
  const t = await boot({ mount: false });
  const canvas = t.doc.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let starts = 0;
  let completions = 0;
  const wiper = t.window.heroTest.createHeroWiper(ctx, {
    width: 1200, height: 800, onStart: () => starts++, onComplete: () => completions++,
  });
  for (let i = 0; i < 100; i++) {
    wiper.erase(1, 100 + i % 2 * 5, 100, 30);
    wiper.erase(2, 200 + i % 2 * 5, 100, 44);
  }
  assert.equal(t.gradients.length, 2, 'alternating ring/letter radii reuse cached brushes');
  assert.equal(starts, 1);
  assert.equal(completions, 0, 'repeatedly rubbing one area cannot clear the whole photograph');
  assert.ok(t.gradients.every(stops => stops[0][1] === 'rgba(0,0,0,1)' && stops[1][1] === 'rgba(0,0,0,1)'), 'brush has a fully opaque core');
  for (let i = 0; i < 40; i++) wiper.erase(100 + i, 40, 40, 20 + i * 2);
  assert.ok([...t.contexts.keys()].filter(c => c !== canvas && c.width > 1).length <= 24, 'many actor sizes cannot grow the brush cache without bound');
  assert.equal(completions, 0, 'different brush sizes over the same corner still do not complete the pane');
  wiper.erase(3, 0, 200, 30);
  const before = ctx.draws;
  wiper.erase(3, 1200, 200, 30);
  assert.ok(ctx.draws - before <= 48, 'fast sweeps cap sprite work');
  assert.equal(ctx.core.alpha, 1, 'the continuous path removes every trace of the rain');
  assert.equal(ctx.core.color, '#000000');
  assert.equal(ctx.core.cap, 'round');
  assert.equal(ctx.globalCompositeOperation, 'source-over', 'compositing state is restored');
  const strokes = ctx.strokes;
  wiper.resetStroke(3);
  wiper.erase(3, 1100, 700, 30);
  assert.equal(ctx.strokes, strokes, 're-entering the hero never connects an old cursor trail');
  {
    // 85–90% wiped is NOT "all of it": the pane must stay. (The old build
    // cleared itself at 85%, which read as the rain vanishing mid-wipe.)
    const c2 = t.doc.createElement('canvas');
    let done = 0;
    const partial = t.window.heroTest.createHeroWiper(c2.getContext('2d'), {
      width: 1200, height: 800, onStart() {}, onComplete: () => done++,
    });
    for (let y = 20; y < 700; y += 35) {
      partial.resetStroke(9);
      partial.erase(9, 0, y, 30);
      partial.erase(9, 1200, y, 30);
    }
    assert.ok(partial.coverage > 0.8 && partial.coverage < 0.95, `a mostly wiped pane (${partial.coverage.toFixed(3)})`);
    assert.equal(done, 0, 'the rain never vanishes before ALL of it has been wiped');
    assert.equal(partial.complete, false);
    // The walls are reachable: a clamped ring pressed against the frame
    // pushes the rain off the edge, so the last strip can always be wiped.
    // (The ring's centre is clamped one radius inside the hero: x∈[30,1170],
    // y∈[30,770] for a 30px ring.)
    for (const y of [700, 735, 770]) {
      partial.resetStroke(9);
      partial.erase(9, 30, y, 30);
      partial.erase(9, 1170, y, 30);
    }
    assert.equal(done, 1, 'wiping the last strip — right up to the walls — clears the pane');
    partial.dispose();
    c2.width = 1;
    c2.height = 1;
  }
  for (let y = 20; y < 800; y += 35) {
    wiper.resetStroke(4);
    wiper.erase(4, 0, y, 30);
    wiper.erase(4, 1200, y, 30);
  }
  assert.equal(wiper.complete, true, 'a fully wiped pane finishes completely clear');
  assert.equal(completions, 1);
  assert.equal(ctx.clears, 1);
  const finishedDraws = ctx.draws;
  wiper.erase(5, 400, 400, 90);
  assert.equal(ctx.draws, finishedDraws, 'completed glass does no further drawing');
  assert.ok([...t.contexts.keys()].filter(c => c !== canvas).every(c => c.width === 1 && c.height === 1), 'brush backing stores are released');
  assert.equal(ctx.photoDraws, 0, 'wiping never redraws/resamples the high-resolution photographs');
  wiper.dispose();
  t.close();
  console.log('PASS  opaque wipe core, continuous fast strokes, cached brushes, unique coverage and zero work after clearing');
}

{
  // The CHOP opening plays over the page: the glass is painted and waiting,
  // and nothing the visitor does up there may mark it.
  const t = await boot();
  t.window.heroTest.seal(true);
  t.imageLoaded();
  t.advance();
  const ctx = t.contexts.get(t.canvas());
  assert.ok(ctx.photoDraws > 0, 'the sealed glass is already painted');
  for (let x = 100; x < 1100; x += 100) t.pointer(x, 300);
  assert.equal(ctx.erases, 0, 'moving the mouse during the opening never wipes the glass');
  assert.equal(t.doc.querySelector('.hero-ring').style.opacity, '0', 'no eraser ring during the opening');
  t.window.heroTest.seal(false);
  t.advance();
  assert.equal(ctx.erases, 0, 'opening the homepage does not itself wipe the glass');
  t.pointer(300, 300);
  t.pointer(700, 300);
  assert.ok(ctx.erases > 0, 'the glass wipes normally once the homepage is open');
  t.close();
  console.log('PASS  the CHOP opening leaves the glass untouched until the homepage opens');
}

{
  const t = await boot();
  const canvas = t.canvas();
  assert.ok(canvas, 'desktop starts with the rain pane over the photograph');
  const photos = [...t.doc.querySelectorAll('#hero img.hero-photo')];
  assert.equal(photos.length, 1, 'the hero shows exactly one photograph: the original');
  const [photo] = photos;
  assert.ok(/hero-landscape/.test(photo.getAttribute('src')), 'the base plate is the original photograph');
  assert.ok(!/rain|clear/.test(photo.getAttribute('src')), 'the base plate is never a re-rendered scene');
  const pane = t.doc.querySelector('#hero img.hero-pane-plate');
  assert.ok(pane && /hero-rain-pane/.test(pane.getAttribute('src')), 'the pane plate is the rain pane built on the original');
  assert.ok(/\bopacity-0\b/.test(pane.className) && pane.getAttribute('aria-hidden') !== null,
    'the pane plate is decoded but never shown — the canvas is the only glass on screen');
  assert.equal(t.imageDataCalls(), 0, 'the pane is a photograph, not a computed glass field');
  assert.equal(t.idle.size, 0, 'no deferred pane work is scheduled');

  const ctx = t.contexts.get(canvas);
  const drawsBefore = ctx.photoDraws;
  t.imageLoaded();
  t.advance();
  assert.ok(ctx.photoDraws > drawsBefore, 'the pane draws the rain plate itself');
  assert.equal(photo.style.visibility, '', 'the original photograph is never hidden');
  const earring = t.doc.querySelector('.hero-earring');
  assert.ok(earring, 'the earring is on the photograph');
  assert.ok(earring.style.transform.length > 0 && earring.style.opacity === '1', 'the earring is pinned on the lobe in image space');

  const paints = ctx.paints;
  t.pointer(180, 160);
  t.pointer(600, 160);
  assert.ok(ctx.erases > 0, 'the real Hero wires its cursor to the wiper');
  assert.equal(t.idle.size, 0, 'wiping schedules no deferred work');
  t.staleIdle.forEach(cb => cb());
  t.resolveFonts();
  await wait(0);
  t.advance();
  assert.equal(ctx.paints, paints, 'idle/font completion never repaints cleared glass');
  // Resizes, minimise/restore and responsive changes rebuild the glass from
  // memory: the rain is still there, and what was wiped is cut back out.
  await t.resize(1000);
  assert.equal(canvas.style.visibility, 'visible', 'a resize never makes the rain vanish');
  assert.ok(canvas.width * canvas.height > 1, 'the pane keeps its buffer through a resize');
  assert.ok(ctx.maskCuts > 0, 'the remembered wipe is cut back out of the redrawn pane — no re-fog');
  assert.ok(t.readbacks() > 0, 'the coverage grid resumes from the remembered wipe');
  let cuts = ctx.maskCuts;
  t.doc.dispatchEvent(new t.window.Event('visibilitychange'));
  t.advance();
  assert.equal(canvas.style.visibility, 'visible', 'restoring a minimised window never makes the rain vanish');
  assert.ok(ctx.maskCuts > cuts, 'a restore rebuilds the glass exactly as it was left');
  await t.resize(600);
  assert.ok(t.canvas() && t.canvas().style.visibility === 'visible', 'an established desktop pane survives the window being dragged narrow');
  assert.equal(t.doc.querySelectorAll('#hero img.hero-photo').length, 1, 'narrow layout keeps the original photograph');
  await t.resize(1200);
  const back = t.contexts.get(t.canvas());
  assert.equal(t.canvas().style.visibility, 'visible', 'returning to full width keeps the rain');
  assert.ok(back.maskCuts > 0, 'returning to full width does not re-fog the window');

  // RULE: scrolling down until the hero has left the screen clears it.
  t.window.scrollY = 300;
  t.window.dispatchEvent(new t.window.Event('scroll'));
  t.advance();
  assert.equal(t.canvas().style.visibility, 'visible', 'part of the hero still on screen: the rain stays');
  t.window.scrollY = 0;
  t.window.dispatchEvent(new t.window.Event('scroll'));
  t.advance();
  t.window.scrollY = 300;
  t.window.dispatchEvent(new t.window.Event('scroll'));
  t.advance();
  const grain = t.doc.querySelector('.mix-grain');
  assert.equal(grain.style.getPropertyValue('--hero-grain-inset'), '500px', 'grain starts below the visible photo');
  t.window.scrollY = 900;
  t.window.dispatchEvent(new t.window.Event('scroll'));
  t.advance();
  assert.equal(grain.style.getPropertyValue('--hero-grain-inset'), '0px', 'other sections retain their texture');
  assert.equal(t.canvas().style.visibility, 'hidden', 'the hero scrolled fully off screen: the rain is cleared (rule)');
  t.window.scrollY = 0;
  t.window.dispatchEvent(new t.window.Event('scroll'));
  t.advance();
  await t.resize(1100);
  assert.equal(t.canvas().style.visibility, 'hidden', 'once cleared by the rules it never comes back on this visit');
  t.window.heroTest.unmount();
  assert.equal(grain.style.getPropertyValue('--hero-grain-inset'), '', 'navigation removes the scoped grain mask');
  t.close();
  console.log('PASS  original photograph, hidden pane plate, StrictMode, late callbacks; resizes, restores and responsive remounts never make the rain vanish; scrolling past the hero clears it');
}

{
  const t = await boot({ width: 3840, height: 2160, dpr: 3 });
  const c = t.canvas();
  assert.ok(c.width * c.height <= 3_000_000, '4K/Retina effect buffer stays within its pixel budget');
  const ctx = t.contexts.get(c);
  const draws = ctx.photoDraws;
  t.pointer(100, 100);
  t.imageLoaded();
  assert.ok(ctx.photoDraws > draws, 'a late decode lays the rain down as soon as the plate exists');
  assert.ok(c.width * c.height <= 3_000_000, 'and stays within the pixel budget');
  t.close();
  console.log('PASS  high-DPI pane has a fixed pixel budget independent of the sharp photographs');
}

{
  // A tablet has no hover and no fine pointer, but it has a thumb: the glass
  // and its wipe are available on every screen wide enough to wipe on.
  const t = await boot({ touch: true, width: 1024, height: 768 });
  assert.ok(t.canvas(), 'a tablet gets the glass too');
  const ctx = t.contexts.get(t.canvas());
  t.imageLoaded();
  t.advance();
  t.pointer(320, 240);
  t.pointer(520, 240);
  assert.ok(ctx.erases > 0, 'and a thumb wipes it exactly like a cursor');
  t.close();
  console.log('PASS  the unlocking glass is on desktop AND tablet, not just where there is a hover');
}

for (const options of [{ touch: true, width: 390 }, { reduce: true }]) {
  const t = await boot(options);
  const photo = t.doc.querySelector('img.hero-photo');
  assert.ok(photo && /hero-landscape/.test(photo.getAttribute('src')), 'every visitor gets the original photograph');
  assert.equal(t.doc.querySelectorAll('#hero img').length, 1, 'no pane plate without a cursor');
  assert.equal(t.canvas(), null, 'no pane without a cursor');
  assert.equal(t.doc.querySelector('.hero-ring'), null, 'no ring without a cursor');
  assert.ok(t.doc.querySelector('.hero-earring'), 'the earring is there too');
  assert.equal(t.idle.size, 0, 'no deferred work is scheduled');
  t.close();
}
console.log('PASS  touch and reduced motion land on the clean original photograph, earring included');

{
  const t = await boot();
  const photo = t.doc.querySelector('img.hero-photo');
  const pane = t.doc.querySelector('img.hero-pane-plate');
  const head = new JSDOM(fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'));
  const preloads = [...head.window.document.querySelectorAll('link[rel="preload"][as="image"]')];
  assert.equal(preloads.length, 2, 'the photograph and the pane are preloaded');
  const plates = [
    { img: photo, width: '2559', height: '1803' },
    { img: pane, width: '1920', height: '1353' },
  ];
  for (const { img, width, height } of plates) {
    const preload = preloads.find(p => p.getAttribute('imagesrcset') === img.getAttribute('srcset'));
    assert.ok(preload, `a preload matches the ${img.getAttribute('src')} family`);
    assert.equal(preload.getAttribute('imagesizes'), img.getAttribute('sizes'));
    assert.equal(img.getAttribute('sizes'), 'max(100vw, 142svh, 767px)', 'portrait screens select for the actual object-cover width');
    assert.equal(img.getAttribute('width'), width);
    assert.equal(img.getAttribute('height'), height);
    assert.equal(img.getAttribute('loading'), 'eager');
    assert.equal(img.getAttribute('decoding'), 'async');
    for (const candidate of img.getAttribute('srcset').split(',')) {
      const [url, descriptor] = candidate.trim().split(/\s+/);
      const file = fs.readFileSync(new URL('../../public' + url, import.meta.url));
      // Honest budgets for a true 4K plate: the photograph's 7680 tier is the
      // heaviest file (only displays needing >3840 device pixels select it);
      // panes stop at 2560.
      const budget = /hero-rain-pane/.test(url) ? 460 : 720;
      assert.ok(file.byteLength < budget * 1024, `${url} stays below ${budget} KB`);
      // The existing lossy WebP's VP8 frame header stores its real width here.
      assert.equal(file.toString('ascii', 12, 16), 'VP8 ');
      assert.equal(file.readUInt16LE(26) & 0x3fff, parseInt(descriptor), 'srcset width matches the actual file, not an invented upscale');
    }
  }
  // The pane and the photograph share one plate: same aspect to the pixel
  // tier, so the canvas can place the pane with the photograph's geometry.
  assert.ok(Math.abs(2559 / 1803 - 1920 / 1353) < 0.002, 'the pane keeps the original plate\'s aspect');
  assert.equal(photo.getAttribute('fetchpriority'), 'high', 'the photograph keeps the high priority');
  assert.notEqual(pane.getAttribute('fetchpriority'), 'high', 'the pane never competes with the first paint');
  const panePreload = preloads.find(p => p.getAttribute('imagesrcset') === pane.getAttribute('srcset'));
  assert.ok(/pointer:\s*fine/.test(panePreload.getAttribute('media') || '') && /min-width/.test(panePreload.getAttribute('media') || ''),
    'the pane preload is gated to the desktop feature so phones never download glass they cannot wipe');
  assert.equal(preloads.find(p => p.getAttribute('imagesrcset') === photo.getAttribute('srcset')).getAttribute('media'), null,
    'the photograph is preloaded for everyone');
  head.window.close();
  t.close();
  console.log('PASS  cover-aware responsive images/preloads, aligned plates, accurate dimensions and small payloads');
}
