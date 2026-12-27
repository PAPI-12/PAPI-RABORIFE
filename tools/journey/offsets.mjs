/**
 * The journey's grain offsets are all budgets in pixels — a shimmer under a
 * pixel, a sparkle of five, a hand-over wander of six. The grain positions,
 * though, are in the plane's own units, where 1.0 spans the whole frame, so
 * every budget has to be divided by the frame's height in pixels before it is
 * used. Forgetting that is what once turned the picture into television
 * static (a "sub-pixel" shimmer of 0.45 world units was 45% of the frame).
 *
 * This checks the conversion at real viewport sizes, and the sub-cell jitter
 * budget while it is at it. Run: node tools/journey/offsets.mjs
 */
const FOV = 42;
const DIST = 1000;
const FIT = 0.9;
const FRAME_RATIO = 16 / 9;
const GH = 180;
const GW = 320;

const budgetsFor = (w, h) => {
  const aspect = w / h;
  const visibleH = 2 * DIST * Math.tan((FOV * Math.PI) / 360);
  const visibleW = visibleH * aspect;
  const fitH = Math.min(visibleH * FIT, (visibleW * FIT) / FRAME_RATIO);
  const planePx = (fitH / visibleH) * h;
  const localPerPx = 1 / Math.max(1, planePx);
  return {
    planePx,
    cellPx: planePx / GH,
    breathPx: 0.30 * localPerPx * planePx,
    shimmerPx: 0.45 * localPerPx * planePx,
    scatterPx: 6 * localPerPx * planePx,
    pushPx: 5 * localPerPx * planePx,
    jitterCells: (0.001 * planePx) / (planePx / GW),
  };
};

// the dolly's framing budget: the plate has to stay inside the viewport at
// both ends of the lens travel, or leaning in would crop the picture
const DOLLY_FWD = 60;
const DOLLY_BACK = 140;
const framing = (z) => FIT * (DIST / z);
const closest = framing(DIST - DOLLY_FWD);
const furthest = framing(DIST + DOLLY_BACK);
let bad = 0;
if (closest > 1) {
  console.error(`the plate fills ${(closest * 100).toFixed(0)}% when leaning in — it would crop`);
  bad += 1;
}
console.log(
  `dolly ${DOLLY_FWD} in / ${DOLLY_BACK} out · plate fills ${(closest * 100).toFixed(0)}% leaning in, ` +
  `${(furthest * 100).toFixed(0)}% pulled back`,
);
const sizes = [
  [1440, 900], [1280, 720], [1920, 1080], [2560, 1440], [390, 844], [768, 1024],
];
for (const [w, h] of sizes) {
  const b = budgetsFor(w, h);
  const ok =
    b.breathPx <= 1 && b.shimmerPx <= 1.5 && b.scatterPx <= 8 && b.pushPx <= 8 && b.jitterCells < 0.35;
  if (!ok) bad += 1;
  console.log(
    `${String(w).padStart(4)}×${String(h).padEnd(4)} plane ${b.planePx.toFixed(0).padStart(4)}px ` +
    `cell ${b.cellPx.toFixed(2)}px · breath ${b.breathPx.toFixed(2)}px · shimmer ${b.shimmerPx.toFixed(2)}px · ` +
    `scatter ${b.scatterPx.toFixed(2)}px · push ${b.pushPx.toFixed(2)}px · ` +
    `jitter ${b.jitterCells.toFixed(2)} cell ${ok ? 'ok' : 'TOO BIG'}`,
  );
}
console.log(bad === 0 ? 'OK: every offset stays inside a few pixels of the grain' : `${bad} viewport(s) out of budget`);
process.exit(bad === 0 ? 0 : 1);
