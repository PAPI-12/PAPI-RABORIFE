/**
 * The launch sequence, executed for real: unlock the vault, then run the
 * whole canvas timeline — devour, the turn, the spin into water, the flood,
 * the curtain the cursor wipes, the drain — against a recording 2D context.
 * This is the guard `tsc` cannot provide: a runtime throw inside a draw
 * function would leave the visitor staring at a frozen frame, and no amount
 * of type-checking sees it.
 *
 * The markers are deliberately phase-specific: `rotate` belongs to the spin
 * (the letter's motion-blur trail and the photographs turning with it),
 * `clip` and `quadraticCurveTo` to the flood (the film clipped, the wavy
 * rim, the caustics under it), and `clearRect` on the main canvas to the
 * wipe, which clears the plate every frame.
 */
import { JSDOM } from 'jsdom';
import fs from 'node:fs';

const code = fs.readFileSync(new URL('./bundle.js', import.meta.url), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://papi.example/',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});
const { window } = dom;
window.matchMedia = (q) => ({
  media: q,
  matches: /pointer: fine|hover: hover|min-width/.test(q) && !/reduce/.test(q),
  addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  dispatchEvent() { return false; }, onchange: null,
});
window.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; }
  observe(el) { this.cb([{ isIntersecting: true, target: el, intersectionRatio: 1 }], this); }
  unobserve() {} disconnect() {} takeRecords() { return []; }
};
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.requestIdleCallback = (cb) => window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 5 }), 0);
window.cancelIdleCallback = (id) => window.clearTimeout(id);
/* The page must land on the hero, not between it and the next section: what
 * the opening does to the scroll is recorded, not thrown away. */
const scrolls = [];
window.scrollTo = (...args) => { scrolls.push(args); };
Object.defineProperty(window.document, 'fonts', { value: { ready: Promise.resolve() }, configurable: true });
/* jsdom ships no Path2D; the browser does, and the recording context
 * swallows every call the stub records. */
window.Path2D = class Path2D {
  moveTo() {} lineTo() {} closePath() {} arc() {} ellipse() {}
  rect() {} roundRect() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {}
};

/* A recording 2D context: every call counted, nothing painted. */
const counts = Object.create(null);
const gradient = { addColorStop() {} };
const makeCtx = () => new Proxy({}, {
  get(_t, p) {
    if (typeof p !== 'string') return undefined;
    return () => {
      counts[p] = (counts[p] || 0) + 1;
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return gradient;
      if (p === 'measureText') return { width: 0 };
      return undefined;
    };
  },
  set() { return true; },
});
window.HTMLCanvasElement.prototype.getContext = function () {
  if (!this.__rec) this.__rec = makeCtx();
  return this.__rec;
};
/* jsdom has no layout: give the canvas a viewport so the loop can run, and
 * the element a box at the origin so pointer coordinates land in it. */
Object.defineProperty(window.HTMLCanvasElement.prototype, 'clientWidth', { get() { return 1280; } });
Object.defineProperty(window.HTMLCanvasElement.prototype, 'clientHeight', { get() { return 800; } });
window.Element.prototype.getBoundingClientRect = function () {
  return {
    x: 0, y: 0, left: 0, top: 0, width: 1280, height: 800,
    right: 1280, bottom: 800, toJSON() { return this; },
  };
};

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.error?.stack || e.message)));
window.console.error = (...a) => errors.push('console.error: ' + a.map(String).join(' ').slice(0, 300));
window.eval(code);
await wait(1200);

/* Unlock: four letters, nine notches — two wheel events carry the lot. */
const root = window.document.querySelector('.chop-opening');
check('the vault is on the front door', !!root);
const wheel = (deltaY) => root.dispatchEvent(
  new window.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }),
);
wheel(900);
wheel(900);
await wait(500);
check('the combination turns over',
  window.document.querySelectorAll('.chop-dial').length === 0,
  `${window.document.querySelectorAll('.chop-dial').length} dials left`);

/* The timeline is driven by its own clock, and jsdom's frames are slower
 * than the wall clock, so every phase is waited for by its own marker rather
 * than by sleeping the exact length of a beat. */
const until = async (fn, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await wait(120);
  }
  return fn();
};
const overlay = () => window.document.querySelector('.chop-opening');

/* The spin (4.2s–5.5s): the letter is turning — its ghosts and the
 * photographs are drawn under a rotation. */
check('the C spins up into water',
  await until(() => (counts.rotate || 0) > 0, 14000), `${counts.rotate || 0} rotations`);

/* The flood (5.5s–6.8s): the sheet is clipped and its rim curves. */
check('the flood runs — the water is clipped and its rim curves',
  await until(() => (counts.clip || 0) > 0 && (counts.quadraticCurveTo || 0) > 0, 14000),
  `${counts.clip || 0} clips, ${counts.quadraticCurveTo || 0} curves`);

/* Nothing wakes behind the water: the hero is asleep, held on its first
 * frame, and all the visitor glimpses is the photograph through the sheet. */
check('the page stays asleep behind the water',
  !!window.document.querySelector('[data-opening]'));

/* The sheet has covered the screen and gone on living: water is painted
 * afresh every frame, and the wipe is not open yet. */
let coveredAtMs = 0;
check('the water covers the page and goes on living',
  await until(() => {
    if ((counts.clearRect || 0) > 0) { coveredAtMs = coveredAtMs || Date.now(); return true; }
    return false;
  }, 16000), `${counts.clearRect || 0} clearRects`);
const wetAt = counts.drawImage || 0;
await wait(400);
check('the water keeps moving, frame after frame',
  (counts.drawImage || 0) > wetAt && (counts.clearRect || 0) > 1,
  `${counts.drawImage || 0} water draws`);

/* Sweep the whole screen with the pointer until the water is gone: the brush
 * strokes it back and the sheet gives up and drains. */
const move = (x, y) => overlay()?.dispatchEvent(new window.MouseEvent('pointermove', {
  clientX: x, clientY: y, bubbles: true, cancelable: true,
}));
const sweep = () => {
  for (let y = 40; y < 800; y += 48) {
    for (let x = 40; x < 1280; x += 48) move(x, y);
  }
};
sweep();
check('the cursor pushes the water aside', (counts.arc || 0) > 0, `${counts.arc || 0} brush strokes`);

let rounds = 0;
while (overlay() && rounds < 40) {
  await wait(400);
  if (overlay()) sweep();
  rounds += 1;
}
check('the sheet drains and the opening lets go of the page', !overlay(),
  `after ${rounds} sweep(s)`);

/* The water is given a beat to live before the cursor may clear it, and the
 * homepage is woken by that push — not by the water. */
check('the water lives a beat before the wipe opens',
  coveredAtMs > 0 && Date.now() - coveredAtMs >= 1500,
  `${Date.now() - coveredAtMs}ms from cover to open`);
check('the homepage wakes only once the water is pushed off it',
  !window.document.querySelector('[data-opening]'));

/* The last word on the scroll is the opening's own: the site is handed over
 * standing on the hero. */
const lastScroll = scrolls[scrolls.length - 1] || [];
check('the page is put back on the hero, not between sections',
  scrolls.length > 0 && lastScroll[0] === 0 && lastScroll[1] === 0,
  `last scrollTo(${lastScroll.join(', ')}) of ${scrolls.length}`);

check('the sequence threw nothing', errors.length === 0,
  errors.slice(0, 3).join(' | '));

window.close();
if (failures) {
  console.error(`\n${failures} water check(s) failed`);
  process.exit(1);
}
console.log('\nTHE LAUNCH SEQUENCE RUNS CLEAN');
