import { CHOP } from './chopLogo';

/**
 * What the loose pieces of the CHOP logo can become: UNLOCK CHOP, a face, and
 * the places CHOP comes from. Drawings only; chopSwarm.ts moves them.
 *
 * Every shape is one of the logo's own. Some stretch, to be a cable or a
 * tower; none is drawn specially. Twenty-five spell UNLOCK CHOP, and the rest
 * join in for the places.
 */

export type Kind = 'cTop' | 'cBottom' | 'block' | 'slice' | 'dome' | 'stem' | 'bowl';
export type Figure = 'face' | 'towers' | 'skyline' | 'bridge';

/** Half the width and height of each shape, for touching it. */
export const REACH: Record<Kind, [number, number]> = {
  cTop: [83, 48], cBottom: [86, 50], block: [40, 48], slice: [39, 51], dome: [97, 47], stem: [37, 99], bowl: [40, 74],
};

/** Outline, and the middle of the piece in its letter's own space. */
export const SHAPES: Record<Kind, { d: string; x: number; y: number }> = {
  cTop: { d: CHOP[0].parts[0], x: -18, y: -53 },
  cBottom: { d: CHOP[0].parts[1], x: -15, y: 52 },
  block: { d: CHOP[1].parts[0], x: -43.25, y: -51.5 },
  slice: { d: CHOP[1].parts[2], x: 44.25, y: -54.75 },
  dome: { d: 'M-96.92 -4A97 97 0 0 1 96.92 -4Z', x: 0, y: -50.5 },
  stem: { d: CHOP[3].parts[0], x: -44.25, y: 0 },
  bowl: { d: CHOP[3].parts[1], x: 41.3, y: -25.1 },
};

/** The moving parts of the figures. */
type Part = 'grin' | 'top' | 'sun' | 'jumper' | 'cord' | 'taxi' | 'wheel';
/**
 * Where a piece belongs in a figure. Rotation in degrees; `sy` -1 flips it;
 * `w` and `h` stretch it. `ink` paints it lime or black, in front of the
 * cream ones unless it is at the `back`. `voice` is the shape it sounds like.
 */
export type Place = {
  kind: Kind; x: number; y: number; r?: number; s?: number; sy?: number; w?: number; h?: number;
  ink?: 'lime' | 'black'; back?: boolean; eye?: 0 | 1; part?: Part; voice?: Kind;
};
/** How much room a figure needs; `lift` moves it down to look centred; its sun
    is hidden below the `horizon`. */
export type Box = { w: number; h: number; lift: number; horizon?: number };

/* ── CHOP: the first ten places, letter by letter ── */
// `fit` trims a loose block to the exact size of the block it becomes.
export const LOGO: Array<{ letter: number; kind: Kind; x: number; y: number; r?: number; fit?: [number, number] }> = [
  { letter: 0, kind: 'cTop', x: -18, y: -53 },
  { letter: 0, kind: 'cBottom', x: -15, y: 52 },
  { letter: 1, kind: 'block', x: -43.25, y: -51.5 },
  { letter: 1, kind: 'block', x: -43.25, y: 51.5, fit: [1, 96 / 95] },
  { letter: 1, kind: 'slice', x: 44.25, y: -54.75 },
  { letter: 1, kind: 'block', x: 44.25, y: 51.5, fit: [77.5 / 80.5, 96 / 95] },
  { letter: 2, kind: 'dome', x: 0, y: -50.5 },
  { letter: 2, kind: 'dome', x: 0, y: 50.5, r: 180 },
  { letter: 3, kind: 'stem', x: -44.25, y: 0 },
  { letter: 3, kind: 'bowl', x: 41.3, y: -25.1 },
];

/* ── UNLOCK CHOP, a poster lockup: UNLOCK set to the full width of CHOP ── */
const BIG = 1.62;
export const WORDS: Place[] = [
  ...LOGO.map((p) => ({
    kind: p.kind, r: p.r, s: BIG,
    x: (CHOP[p.letter].x + p.x) * BIG, y: 112 + (CHOP[p.letter].y + p.y) * BIG,
  })),
  // U: two blocks on a bowl.
  { kind: 'block', x: -540, y: -221 }, { kind: 'block', x: -429, y: -221 }, { kind: 'dome', x: -484.5, y: -120, r: 180 },
  // N: the U, upside down.
  { kind: 'dome', x: -274.5, y: -219 }, { kind: 'block', x: -330, y: -118 }, { kind: 'block', x: -219, y: -118 },
  // L
  { kind: 'stem', x: -124, y: -170 }, { kind: 'block', x: -30, y: -111, r: 90 },
  // O
  { kind: 'dome', x: 134, y: -220.5 }, { kind: 'dome', x: 134, y: -119.5, r: 180 },
  // C
  { kind: 'cTop', x: 330, y: -223 }, { kind: 'cBottom', x: 333, y: -118 },
  // K
  { kind: 'stem', x: 459, y: -170 }, { kind: 'slice', x: 543, y: -219, r: 180 }, { kind: 'slice', x: 543, y: -120, r: 180, sy: -1 },
];
export const WORDS_BOX = { w: 1166, h: 560 };

/* ── The face. Two C's for eyes, a P for a nose, half an O for a smile ── */
export const EYES = [{ x: -128, y: -92 }, { x: 128, y: -92 }];
export const EYE_SCALE = 0.86;
const FACE: Place[] = [
  { kind: 'cTop', x: 0, y: 0, eye: 0 }, { kind: 'cBottom', x: 0, y: 0, eye: 0 },
  { kind: 'cTop', x: 0, y: 0, eye: 1 }, { kind: 'cBottom', x: 0, y: 0, eye: 1 },
  // Brows
  { kind: 'stem', x: -132, y: -222, r: 84, s: 0.8, part: 'top' }, { kind: 'stem', x: 132, y: -222, r: 96, s: 0.8, part: 'top' },
  // Nose: the P, standing on its head
  { kind: 'stem', x: 12, y: 46, s: 0.82 }, { kind: 'bowl', x: -59, y: 67, r: 180, s: 0.82 },
  // Smile
  { kind: 'dome', x: 0, y: 246, r: 180, s: 1.42, ink: 'lime', part: 'grin' },
  // Hair: a flat-top, with curls
  ...[-132, -44, 44, 132].map((x): Place => ({ kind: 'block', x, y: -319, part: 'top' })),
  { kind: 'dome', x: -118, y: -406, s: 0.6, part: 'top' }, { kind: 'dome', x: 0, y: -406, s: 0.6, part: 'top' }, { kind: 'slice', x: 112, y: -425, part: 'top' },
  // Ears
  { kind: 'dome', x: -272, y: -58, r: -90, s: 0.74 }, { kind: 'dome', x: 272, y: -58, r: 90, s: 0.74 },
  // Cheeks and jaw
  { kind: 'block', x: -196, y: 78 }, { kind: 'block', x: 196, y: 78 },
  { kind: 'slice', x: -196, y: 184, sy: -1 }, { kind: 'slice', x: 196, y: 184, r: 180 },
  // Neck
  { kind: 'block', x: -44, y: 392 }, { kind: 'block', x: 44, y: 392 },
];

/* ── Home. Towers and skyline stand on GROUND ── */
const GROUND = 300;
/** A block `wide` by `high`, its middle at x and its foot at `foot`. */
const slab = (x: number, foot: number, wide: number, high: number, more: Partial<Place> = {}): Place => ({
  kind: 'block', x, y: foot - high / 2, w: wide / 80.5, h: high / 95, ...more,
});
/** The same from a stem; `beam` lays one on its side. */
const post = (x: number, foot: number, wide: number, high: number): Place => ({
  kind: 'stem', x, y: foot - high / 2, w: wide / 74.5, h: high / 198,
});
const beam = (x: number, foot: number, wide: number, high: number): Place => ({
  kind: 'stem', x, y: foot - high / 2, r: 90, w: high / 74.5, h: wide / 198,
});
/** A sloping slice; `side` 1 climbs to the right, -1 to the left. */
const slope = (x: number, foot: number, wide: number, high: number, side: 1 | -1, more: Partial<Place> = {}): Place => ({
  kind: 'slice', x, y: foot - high / 2, w: wide / 77.5, h: high / 101.5, ...(side < 0 ? { r: 180, sy: -1 } : {}), ...more,
});
/** The same turned over: narrow at the foot, leaning out towards `side`. */
const flare = (x: number, foot: number, wide: number, high: number, side: 1 | -1): Place => ({
  kind: 'slice', x, y: foot - high / 2, w: wide / 77.5, h: high / 101.5, ...(side > 0 ? { r: 180 } : { sy: -1 }),
});
const sun = (x: number, foot: number, s: number): Place => ({
  kind: 'dome', x, y: foot - 46.5 * s, s, ink: 'lime', back: true, part: 'sun',
});

/* Orlando Towers, Soweto: two cooling towers, painted, a bridge slung between
   their rims, and somebody always jumping off it. */
const tower = (x: number): Place[] => [
  slope(x - 121, GROUND, 68, 190, 1), slab(x, GROUND, 166, 190), slope(x + 121, GROUND, 68, 190, -1),
  slab(x, GROUND - 197, 166, 152),
  flare(x - 100, GROUND - 356, 26, 150, -1), slab(x, GROUND - 356, 166, 150), flare(x + 100, GROUND - 356, 26, 150, 1),
  beam(x, GROUND - 513, 244, 24),
  // The mural: a C, on each.
  { kind: 'cTop', x: x - 18 * 0.6, y: 22 - 53 * 0.6, s: 0.6, ink: 'black' }, { kind: 'cBottom', x: x - 15 * 0.6, y: 22 + 52 * 0.6, s: 0.6, ink: 'black' },
];
/** The bridge deck between the towers, where the jump starts. */
export const JUMP = GROUND - 517;
const TOWERS: Place[] = [
  ...tower(-215), ...tower(215),
  beam(0, JUMP, 182, 9),
  slab(0, -160, 26, 30, { part: 'jumper' }), slab(0, -180, 4, 40, { part: 'cord' }),
  sun(0, GROUND, 2.7),
  // Matchbox houses
  ...[-470, 470].flatMap((x) => [slab(x, GROUND, 112, 62), slope(x - 29, GROUND - 67, 56, 44, 1), slope(x + 29, GROUND - 67, 56, 44, -1)]),
];

/* Johannesburg: Hillbrow Tower, the Carlton Centre, Ponte. */
const SKYLINE: Place[] = [
  sun(10, GROUND, 2.9),
  // Hillbrow Tower
  post(-170, GROUND, 36, 236), post(-170, GROUND - 241, 30, 236), beam(-170, GROUND - 482, 118, 40), beam(-170, GROUND - 527, 92, 26),
  { kind: 'dome', x: -170, y: GROUND - 575, s: 0.36 }, slab(-170, GROUND - 598, 7, 92),
  // The Carlton Centre
  post(15, GROUND, 104, 212), post(15, GROUND - 217, 104, 212),
  // Ponte, with its ring round the top
  slab(222, GROUND, 176, 150), slab(222, GROUND - 155, 176, 150), slab(222, GROUND - 310, 176, 90), beam(222, GROUND - 405, 192, 42),
  slab(196, GROUND - 14, 8, 370, { ink: 'black' }), slab(248, GROUND - 14, 8, 370, { ink: 'black' }),
  // The rest of town
  slab(-292, GROUND, 112, 226), slab(-416, GROUND, 116, 128), slope(-416, GROUND - 133, 116, 84, 1),
  slab(374, GROUND, 104, 204), slab(486, GROUND, 102, 112), { kind: 'dome', x: 486, y: GROUND - 142, s: 0.52 },
  // Trees, because Johannesburg is full of them
  { kind: 'dome', x: -82, y: GROUND - 18, s: 0.4 }, { kind: 'dome', x: 100, y: GROUND - 14, s: 0.3 },
];

/* The Nelson Mandela Bridge: two masts, uneven, and cables to play like a harp. */
const DECK = 170;
const cable = (x: number, top: number, to: number): Place => {
  const dx = to - x;
  const dy = DECK - 12 - top;
  return {
    kind: 'block', x: x + dx / 2, y: top + dy / 2, r: Math.atan2(-dx, dy) * (180 / Math.PI),
    w: 5 / 80.5, h: Math.hypot(dx, dy) / 95, voice: 'stem',
  };
};
export const WHEEL_SCALE = 0.16;
const BRIDGE: Place[] = [
  sun(-20, DECK - 12, 2.2),
  post(-230, DECK + 96, 24, 556), post(250, DECK + 96, 24, 446),
  ...[-300, -200, -100, 100, 200].map((d) => cable(-230, DECK - 440 + (300 - Math.abs(d)) * 0.5, -230 + d)),
  ...[-200, -100, 100, 200, 290].map((d) => cable(250, DECK - 332 + (290 - Math.abs(d)) * 0.45, 250 + d)),
  beam(-368, DECK + 14, 364, 24), beam(0, DECK + 14, 364, 24), beam(368, DECK + 14, 364, 24),
  // The taxi
  slab(-14, DECK - 45, 150, 64, { part: 'taxi' }), slope(79, DECK - 45, 32, 64, -1, { part: 'taxi' }),
  slab(-50, DECK - 75, 50, 24, { part: 'taxi', ink: 'black' }), slab(16, DECK - 75, 50, 24, { part: 'taxi', ink: 'black' }),
  ...[-50, 50].flatMap((x): Place[] => [
    { kind: 'cTop', x, y: DECK - 27, part: 'wheel' }, { kind: 'cBottom', x, y: DECK - 27, part: 'wheel' },
  ]),
];

export const BOXES: Record<Figure, Box> = {
  face: { w: 640, h: 1010, lift: 28 },
  towers: { w: 1100, h: 610, lift: -40, horizon: GROUND },
  skyline: { w: 1100, h: 730, lift: 42, horizon: GROUND },
  bridge: { w: 1120, h: 640, lift: 26, horizon: DECK - 12 },
};
/** What each place is called, for the caption under it. */
export const CAPTIONS: Partial<Record<string, string>> = {
  towers: 'Orlando Towers, Soweto',
  skyline: 'Hillbrow Tower and Ponte, Johannesburg',
  bridge: 'Nelson Mandela Bridge, Johannesburg',
};

/** Enough of each shape for every figure: the 25 of UNLOCK CHOP come first. */
export const PIECES: Kind[] = WORDS.map((p) => p.kind);
[FACE, TOWERS, SKYLINE, BRIDGE].forEach((figure) => {
  (Object.keys(SHAPES) as Kind[]).forEach((kind) => {
    const need = figure.filter((p) => p.kind === kind).length;
    while (PIECES.filter((k) => k === kind).length < need) PIECES.push(kind);
  });
});

/** Gives every piece a place of its own shape; null when it is not needed. */
const assign = (places: Place[]): Array<Place | null> => {
  const pool = [...places];
  return PIECES.map((kind) => {
    const at = pool.findIndex((p) => p.kind === kind);
    return at < 0 ? null : pool.splice(at, 1)[0];
  });
};
export const FIGURES: Record<Figure, Array<Place | null>> = {
  face: assign(FACE), towers: assign(TOWERS), skyline: assign(SKYLINE), bridge: assign(BRIDGE),
};
