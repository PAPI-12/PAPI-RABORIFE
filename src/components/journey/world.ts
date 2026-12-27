/**
 * THE WORLD — Soweto to now, as one continuous place.
 *
 * This is not eight sets. It is a single volume laid out along +X: the
 * township, the CBD and the Umuzi studio, the Bree rank and the highway up to
 * Sandton, the film studio and the ridge, the creative hubs and the car, the
 * orbital sphere and the final horizon. The camera flies through it, so there
 * is never a cut — only travel — and the act boundaries are simply where the
 * copy changes.
 *
 * Everything here is pure and deterministic: a point is a function of its
 * index and a seed, nothing else. No DOM, no three.js objects, no state. That
 * keeps the geometry testable in Node (see tools/vis/journey.mjs) and means
 * the cloud can be rebuilt at any size — 28,000 grains on a desktop, 9,000 on
 * a phone — without any shape changing meaning.
 *
 * Units are roughly metres, Y is up, and the route runs down the +X axis.
 */

export type Vec3 = [number, number, number];

/* ── determinism ─────────────────────────────────────────────────────────── */

const hash = (i: number, salt: number): number => {
  let x = (i * 374761393 + salt * 668265263) | 0;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

/** Symmetric jitter in [-r, r]. */
const jit = (i: number, salt: number, r: number): number => (hash(i, salt) * 2 - 1) * r;

type Emit = (x: number, y: number, z: number) => void;

/* ── the kit ─────────────────────────────────────────────────────────────── */

/** A straight run of grains. The workhorse: every edge in the world is one. */
const seg = (
  e: Emit,
  a: Vec3,
  b: Vec3,
  n: number,
  seed: number,
  spread = 0,
): void => {
  for (let k = 0; k < n; k += 1) {
    const t = (k + 0.5) / n;
    e(
      a[0] + (b[0] - a[0]) * t + jit(seed + k, 1, spread),
      a[1] + (b[1] - a[1]) * t + jit(seed + k, 2, spread),
      a[2] + (b[2] - a[2]) * t + jit(seed + k, 3, spread),
    );
  }
};

/** A polyline through `pts`, grains spread evenly over the whole length. */
const poly = (e: Emit, pts: Vec3[], n: number, seed: number, spread = 0): void => {
  const legs = pts.length - 1;
  let total = 0;
  for (let s = 0; s < legs; s += 1) {
    total += Math.hypot(pts[s + 1][0] - pts[s][0], pts[s + 1][1] - pts[s][1], pts[s + 1][2] - pts[s][2]);
  }
  let acc = 0;
  for (let s = 0; s < legs; s += 1) {
    const L = Math.hypot(pts[s + 1][0] - pts[s][0], pts[s + 1][1] - pts[s][1], pts[s + 1][2] - pts[s][2]);
    const share = Math.round((n * L) / Math.max(total, 1e-6));
    acc += 1;
    seg(e, pts[s], pts[s + 1], Math.max(1, share), seed + acc * 131, spread);
  }
};

/** Ellipse in the XY plane, optionally tilted; used for wheels, lenses, orbits. */
const ellipse = (
  e: Emit,
  c: Vec3,
  rx: number,
  ry: number,
  n: number,
  seed: number,
  spread = 0,
  axis: 'x' | 'y' | 'z' = 'z',
): void => {
  for (let k = 0; k < n; k += 1) {
    const a = (k / n) * Math.PI * 2;
    const u = Math.cos(a) * rx;
    const v = Math.sin(a) * ry;
    const j1 = jit(seed + k, 4, spread);
    const j2 = jit(seed + k, 5, spread);
    if (axis === 'z') e(c[0] + u + j1, c[1] + v + j2, c[2]);
    else if (axis === 'x') e(c[0], c[1] + u + j1, c[2] + v + j2);
    else e(c[0] + u + j1, c[1], c[2] + v + j2);
  }
};

/** Rectangle outline in the XZ plane — a footprint, a floor plate, a roof. */
const plate = (e: Emit, cx: number, cz: number, w: number, d: number, y: number, n: number, seed: number, spread = 0): void => {
  const per = Math.max(1, Math.round(n / 4));
  poly(
    e,
    [
      [cx - w / 2, y, cz - d / 2],
      [cx + w / 2, y, cz - d / 2],
      [cx + w / 2, y, cz + d / 2],
      [cx - w / 2, y, cz + d / 2],
      [cx - w / 2, y, cz - d / 2],
    ],
    per * 4,
    seed,
    spread,
  );
};

/** Rectangle outline standing up in the XY plane — a screen, a window, a sign. */
const rectXY = (e: Emit, cx: number, cy: number, cz: number, w: number, h: number, n: number, seed: number, spread = 0): void => {
  poly(
    e,
    [
      [cx - w / 2, cy - h / 2, cz],
      [cx + w / 2, cy - h / 2, cz],
      [cx + w / 2, cy + h / 2, cz],
      [cx - w / 2, cy + h / 2, cz],
      [cx - w / 2, cy - h / 2, cz],
    ],
    n,
    seed,
    spread,
  );
};

/** A box shell: twelve edges, no interior. Reads as a wireframe solid. */
const box = (e: Emit, c: Vec3, w: number, h: number, d: number, n: number, seed: number, spread = 0): void => {
  const [x, y, z] = c;
  const hx = w / 2;
  const hz = d / 2;
  const per = Math.max(1, Math.round(n / 12));
  const bot: Vec3[] = [
    [x - hx, y, z - hz],
    [x + hx, y, z - hz],
    [x + hx, y, z + hz],
    [x - hx, y, z + hz],
    [x - hx, y, z - hz],
  ];
  const top: Vec3[] = bot.map((p) => [p[0], y + h, p[2]] as Vec3);
  poly(e, bot, per * 4, seed, spread);
  poly(e, top, per * 4, seed + 4001, spread);
  for (let k = 0; k < 4; k += 1) seg(e, bot[k], top[k], Math.max(1, Math.round(per * 0.9)), seed + 7000 + k * 57, spread);
};

/**
 * A figure: capsule torso, sphere head, two legs, two arms. Silhouette only —
 * these are never seen closer than a few metres, and at that distance the
 * point of one is the stance, not the anatomy.
 */
const human = (e: Emit, base: Vec3, s: number, n: number, seed: number, lean = 0): void => {
  const [x, y, z] = base;
  const head = Math.round(n * 0.09);
  const torso = Math.round(n * 0.33);
  const limbs = n - head - torso;
  const sh = s * 0.2; // half a shoulder
  const drift = (t: number) => lean * t * s * 0.18;

  // head and neck
  for (let k = 0; k < head; k += 1) {
    const a = hash(seed + k, 8) * Math.PI * 2;
    const b = Math.acos(hash(seed + k, 9) * 2 - 1);
    const r = s * 0.072;
    e(
      x + Math.sin(b) * Math.cos(a) * r + drift(0.95),
      y + s * 0.9 + Math.cos(b) * r,
      z + Math.sin(b) * Math.sin(a) * r,
    );
  }
  seg(e, [x + drift(0.85), y + s * 0.8, z], [x + drift(0.9), y + s * 0.86, z], Math.max(3, Math.round(n * 0.012)), seed + 31, s * 0.008);

  // the trunk: hips to shoulders, widest at the top, elliptical in plan
  for (let k = 0; k < torso; k += 1) {
    const t = (k + 0.5) / torso; // 0 hips → 1 shoulders
    const a = hash(seed + k, 12) * Math.PI * 2;
    const w = sh * (0.62 + 0.4 * Math.min(1, t * 1.25));
    e(
      x + Math.cos(a) * w * 0.6 + drift(0.45 + t * 0.4),
      y + s * (0.45 + t * 0.34),
      z + Math.sin(a) * w,
    );
  }
  // the shoulder line, which is what makes a figure read as a figure
  seg(e, [x - sh, y + s * 0.78, z], [x + sh, y + s * 0.78, z], Math.max(4, Math.round(n * 0.03)), seed + 41, s * 0.006);

  const limb = Math.max(4, Math.round(limbs / 8));
  // arms: shoulder → elbow → hand, one hanging, one bent to the door
  seg(e, [x - sh, y + s * 0.77, z], [x - sh * 1.15, y + s * 0.6, z + s * 0.03], limb, seed + 101, s * 0.01);
  seg(e, [x - sh * 1.15, y + s * 0.6, z + s * 0.03], [x - sh * 1.05, y + s * 0.42, z + s * 0.1], limb, seed + 111, s * 0.01);
  seg(e, [x + sh, y + s * 0.77, z], [x + sh * 1.2, y + s * 0.66, z + s * 0.12], limb, seed + 211, s * 0.01);
  seg(e, [x + sh * 1.2, y + s * 0.66, z + s * 0.12], [x + sh * 1.05, y + s * 0.54, z + s * 0.34], limb, seed + 221, s * 0.01);
  // legs: hip → knee → foot
  for (const side of [-1, 1]) {
    const hx = x + side * sh * 0.5;
    seg(e, [hx, y + s * 0.45, z], [hx + side * s * 0.05, y + s * 0.25, z + s * 0.02], limb, seed + 301 + side, s * 0.01);
    seg(e, [hx + side * s * 0.05, y + s * 0.25, z + s * 0.02], [hx + side * s * 0.08, y + s * 0.02, z + s * 0.05], limb, seed + 401 + side, s * 0.01);
  }
};

/** A cable between two poles, sagging the way a cable does. */
const catenary = (e: Emit, a: Vec3, b: Vec3, sag: number, n: number, seed: number): void => {
  for (let k = 0; k < n; k += 1) {
    const t = k / Math.max(1, n - 1);
    e(
      a[0] + (b[0] - a[0]) * t + jit(seed + k, 301, 0.03),
      a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag + jit(seed + k, 302, 0.03),
      a[2] + (b[2] - a[2]) * t + jit(seed + k, 303, 0.03),
    );
  }
};

/** A tree: a stem of grain and a canopy of it. */
const tree = (e: Emit, c: Vec3, h: number, r: number, n: number, seed: number): void => {
  const trunk = Math.max(3, Math.round(n * 0.14));
  for (let k = 0; k < trunk; k += 1) {
    e(c[0] + jit(seed + k, 311, 0.05), c[1] + (k / trunk) * h * 0.52, c[2] + jit(seed + k, 312, 0.05));
  }
  const canopy = Math.max(4, n - trunk);
  for (let k = 0; k < canopy; k += 1) {
    const a = hash(seed + k, 313) * Math.PI * 2;
    const b = Math.acos(hash(seed + k, 314) * 2 - 1);
    const rr = Math.cbrt(hash(seed + k, 315)) * r;
    e(
      c[0] + Math.sin(b) * Math.cos(a) * rr,
      c[1] + h * 0.52 + Math.cos(b) * rr * 0.85,
      c[2] + Math.sin(b) * Math.sin(a) * rr,
    );
  }
};

/** A jojo tank on a stand: the thing every second yard in Soweto has. */
const tank = (e: Emit, c: Vec3, r: number, h: number, n: number, seed: number): void => {
  const side = Math.round(n * 0.66);
  for (let k = 0; k < side; k += 1) {
    const a = (k / side) * Math.PI * 2;
    const y = c[1] + hash(seed + k, 321) * h;
    e(c[0] + Math.cos(a) * r, y, c[2] + Math.sin(a) * r);
  }
  const top = Math.max(3, n - side);
  for (let k = 0; k < top; k += 1) {
    const a = hash(seed + k, 322) * Math.PI * 2;
    const rr = Math.sqrt(hash(seed + k, 323)) * r;
    e(c[0] + Math.cos(a) * rr, c[1] + h, c[2] + Math.sin(a) * rr);
  }
  for (let l = 0; l < 4; l += 1) {
    const a = (l / 4) * Math.PI * 2 + 0.4;
    seg(e, [c[0] + Math.cos(a) * r * 0.8, c[1] - h * 0.5, c[2] + Math.sin(a) * r * 0.8], [c[0] + Math.cos(a) * r * 0.8, c[1], c[2] + Math.sin(a) * r * 0.8], 2, seed + 330 + l, 0.01);
  }
};

/** One house, to the standard of the approved reference: walls, a pitched
 *  roof, a yard wall — the detail that turns a plan into a neighbourhood. */
const house = (e: Emit, cx: number, cz: number, w: number, d: number, h: number, n: number, seed: number): void => {
  const wall = Math.round(n * 0.42);
  const roof = Math.round(n * 0.38);
  const yard = Math.max(3, n - wall - roof);
  // walls: floor line, eave line, four corners
  const per = Math.max(3, Math.round(wall / 12));
  const corners: Vec3[] = [
    [cx - w / 2, 0, cz - d / 2],
    [cx + w / 2, 0, cz - d / 2],
    [cx + w / 2, 0, cz + d / 2],
    [cx - w / 2, 0, cz + d / 2],
    [cx - w / 2, 0, cz - d / 2],
  ];
  for (let k = 0; k < 4; k += 1) {
    seg(e, corners[k], corners[k + 1], per, seed + 340 + k * 7, 0.02);
    seg(e, [corners[k][0], h, corners[k][2]], [corners[k + 1][0], h, corners[k + 1][2]], per, seed + 380 + k * 7, 0.02);
    seg(e, corners[k], [corners[k][0], h, corners[k][2]], Math.max(2, Math.round(per * 0.6)), seed + 420 + k * 7, 0.02);
  }
  // pitched roof: a ridge along the long axis and four slopes to the eaves
  const along = w >= d;
  const rise = Math.min(w, d) * 0.3;
  const rp: Vec3[] = along
    ? [[cx - w / 2, h + rise, cz], [cx + w / 2, h + rise, cz]]
    : [[cx, h + rise, cz - d / 2], [cx, h + rise, cz + d / 2]];
  seg(e, rp[0], rp[1], Math.round(roof * 0.3), seed + 500, 0.02);
  const ribs = 5;
  for (let k = 0; k < ribs; k += 1) {
    const t = k / (ribs - 1);
    const eaveA: Vec3 = along ? [rp[0][0] + (rp[1][0] - rp[0][0]) * t, h, cz - d / 2] : [cx - w / 2, h, rp[0][2] + (rp[1][2] - rp[0][2]) * t];
    const eaveB: Vec3 = along ? [eaveA[0], h, cz + d / 2] : [cx + w / 2, h, eaveA[2]];
    const ridge: Vec3 = along ? [eaveA[0], h + rise, cz] : [cx, h + rise, eaveA[2]];
    seg(e, eaveA, ridge, Math.max(2, Math.round((roof * 0.7) / ribs / 2)), seed + 520 + k * 11, 0.02);
    seg(e, eaveB, ridge, Math.max(2, Math.round((roof * 0.7) / ribs / 2)), seed + 560 + k * 11, 0.02);
  }
  // the roof plane itself, scattered — this is what makes a house read as a
  // solid from the air rather than as a wire box
  const fill = Math.round(n * 0.12);
  for (let k = 0; k < fill; k += 1) {
    const across = hash(seed + k, 701) * 2 - 1; // -1 .. 1 down the slope
    const along01 = hash(seed + k, 702) * 2 - 1;
    const y = h + rise * (1 - Math.abs(across));
    if (along) e(cx + along01 * (w / 2), y, cz + across * (d / 2));
    else e(cx + across * (w / 2), y, cz + along01 * (d / 2));
  }
  // the yard wall, broken by a gate
  const yw = w * 0.62;
  const yd = d * 0.62;
  for (const [ax, az, bx, bz] of [
    [cx - yw, cz - yd, cx + yw, cz - yd],
    [cx + yw, cz - yd, cx + yw, cz + yd],
    [cx - yw, cz + yd, cx - yw, cz - yd],
  ] as Array<[number, number, number, number]>) {
    seg(e, [ax, 0.6, az], [bx, 0.6, bz], Math.max(2, Math.round(yard / 3)), seed + 600 + ax * 3, 0.02);
  }
};

/* ── Act 01: Dobsonville, before the sun ─────────────────────────────────── */

const township = (e: Emit, n: number, seed: number): void => {
  const rows = 8;
  const cols = 8;
  const step = 6.4;
  const streets = Math.round(n * 0.14);
  const infra = Math.round(n * 0.1);
  const houses = n - streets - infra;

  // tarred and dirt: the grid the eye follows into the frame
  const per = Math.max(2, Math.round(streets / 18));
  for (let c = 0; c <= cols; c += 1) {
    const x = -4 + (c - cols / 2) * step;
    seg(e, [x, 0.02, -28], [x, 0.02, 28], per, seed + c * 13, 0.05);
  }
  for (let r = 0; r <= rows; r += 1) {
    const z = -28 + r * 7;
    seg(e, [-30, 0.02, z], [30, 0.02, z], per, seed + 500 + r * 17, 0.05);
  }

  // the houses
  const perHouse = houses / (rows * cols);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      const cx = -4 + (c - cols / 2 + 0.5) * step + jit(i, 21, 0.35);
      const cz = -28 + (r + 0.5) * 7 + jit(i, 22, 0.35);
      const w = 3.4 + hash(i, 23) * 0.9;
      const d = 3.0 + hash(i, 24) * 0.8;
      const h = 2.2 + hash(i, 25) * 0.5;
      house(e, cx, cz, w, d, h, Math.round(perHouse), seed + i * 53);
    }
  }

  // service: poles, cables, streetlights, tanks, trees — and two taxis waiting
  const poles: Array<[number, number]> = [];
  for (let k = 0; k < 5; k += 1) {
    const x = -22 + k * 11;
    const z = 24;
    const hgt = 6.4;
    seg(e, [x, 0, z], [x, hgt, z], Math.round(infra * 0.02), seed + 700 + k * 31, 0.01);
    seg(e, [x - 0.9, hgt - 0.4, z], [x + 0.9, hgt - 0.4, z], Math.round(infra * 0.008), seed + 750 + k * 31, 0.01);
    poles.push([x, z]);
  }
  for (let k = 0; k < poles.length - 1; k += 1) {
    const a: Vec3 = [poles[k][0], 6.1, poles[k][1]];
    const b: Vec3 = [poles[k + 1][0], 6.1, poles[k + 1][1]];
    catenary(e, a, b, 0.9, Math.round(infra * 0.05), seed + 800 + k * 37);
    catenary(e, [a[0], a[1] - 0.9, a[2] + 0.3], [b[0], b[1] - 0.9, b[2] + 0.3], 0.9, Math.round(infra * 0.05), seed + 850 + k * 37);
  }
  // one streetlight with its pool, and the tanks and trees in the yards
  const lampX = -4;
  const lampZ = 3;
  seg(e, [lampX, 0, lampZ], [lampX, 7.2, lampZ], Math.round(infra * 0.02), seed + 900, 0.01);
  for (let k = 0; k < Math.round(infra * 0.12); k += 1) {
    const a = hash(seed + k, 901) * Math.PI * 2;
    const rr = Math.pow(hash(seed + k, 902), 0.55) * 5.4;
    e(lampX + Math.cos(a) * rr, 0.03, lampZ + Math.sin(a) * rr * 0.7);
  }
  for (let k = 0; k < 14; k += 1) {
    const cx = -26 + hash(seed + k, 911) * 56;
    const cz = -26 + hash(seed + k, 912) * 50;
    if (k % 3 === 0) tank(e, [cx, 1.1, cz], 0.55, 1.5, Math.round(infra * 0.05), seed + 920 + k * 13);
    else tree(e, [cx, 0, cz], 2.6 + hash(seed + k, 913) * 1.4, 1.1, Math.round(infra * 0.045), seed + 950 + k * 13);
  }
  van(e, [14, 0.02, 21], 0.4, 1.1, Math.round(infra * 0.22), seed + 980, 0.25);
  van(e, [-14, 0.02, 2], -1.2, 1.05, Math.round(infra * 0.18), seed + 990, 0.1);
};

/* ── the taxi: a Toyota HiAce, and the door that slides ──────────────────── *//* ── the taxi: a Toyota HiAce, and the door that slides ──────────────────── */

const taxiProfile: Vec3[] = [
  [0, 0.55, 0],
  [0.05, 1.15, 0],
  [0.55, 1.85, 0],
  [3.9, 1.95, 0],
  [4.55, 1.55, 0],
  [4.6, 0.7, 0],
  [4.35, 0.4, 0],
  [0.6, 0.35, 0],
  [0, 0.55, 0],
];

const van = (e: Emit, c: Vec3, rot: number, s: number, n: number, seed: number, doorOpen = 0): void => {
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  /** The body's own frame: x 0 tail → 4.6 nose, y 0 ground, z ±0.82 flanks. */
  const W = (x: number, y: number, z: number): Vec3 => [
    c[0] + ((x - 2.3) * cs - z * sn) * s,
    c[1] + y * s,
    c[2] + ((x - 2.3) * sn + z * cs) * s,
  ];
  const put = (x: number, y: number, z: number): void => {
    const q = W(x, y, z);
    e(q[0], q[1], q[2]);
  };
  const SIDES: Array<[number, number]> = [
    [-0.82, 11],
    [0.82, 12],
  ];
  /** A quad in the body's own frame. */
  const quad = (pts: Array<[number, number, number]>, count: number, sd: number, spread = 0.006): void => {
    poly(e, pts.map((q) => W(q[0], q[1], q[2])), count, sd, spread);
  };

  // the two flanks, cut from the full silhouette so the body has an outline
  for (const [z, k] of SIDES) {
    quad(
      taxiProfile.map((q) => [q[0], q[1], z] as [number, number, number]),
      Math.round(n * 0.1),
      seed + k,
      0.01,
    );
  }
  // the lines that turn that outline into a solid: roof edges, waist crease,
  // sill, door seams and the rail the sliding door runs on
  for (const [z, k] of SIDES) {
    seg(e, W(0.55, 1.86, z), W(3.9, 1.96, z), Math.round(n * 0.012), seed + 30 + k, 0.01);
    seg(e, W(3.9, 1.96, z), W(4.55, 1.56, z), Math.round(n * 0.008), seed + 34 + k, 0.01);
    seg(e, W(0.6, 0.36, z), W(4.35, 0.41, z), Math.round(n * 0.012), seed + 38 + k, 0.01);
    seg(e, W(0.62, 0.74, z), W(4.5, 0.7, z), Math.round(n * 0.01), seed + 42 + k, 0.006);
    seg(e, W(0.55, 0.4, z), W(0.55, 1.84, z), Math.round(n * 0.006), seed + 46 + k, 0.005);
    seg(e, W(2.62, 0.4, z), W(2.62, 1.9, z), Math.round(n * 0.006), seed + 50 + k, 0.005);
    seg(e, W(1.0, 1.3, z), W(2.8, 1.3, z), Math.round(n * 0.005), seed + 54 + k, 0.005);
    seg(e, W(0.9, 0.46, z), W(4.3, 0.5, z), Math.round(n * 0.008), seed + 58 + k, 0.004);
  }
  // a spray inside each flank, so the panel reads as a surface and not a wire
  const inside = (x: number, y: number): boolean => {
    let hit = false;
    for (let a = 0, b = taxiProfile.length - 1; a < taxiProfile.length; b = a, a += 1) {
      const [ax, ay] = taxiProfile[a];
      const [bx, by] = taxiProfile[b];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
    return hit;
  };
  const fill = Math.round(n * 0.11);
  for (const [z, k] of SIDES) {
    let made = 0;
    for (let i = 0; made < fill && i < fill * 10; i += 1) {
      const x = 0.04 + hash(seed + i, 71 + k) * 4.5;
      const y = 0.36 + hash(seed + i, 73 + k) * 1.56;
      if (!inside(x, y)) continue;
      put(x, y, z * 0.97);
      made += 1;
    }
  }
  // the roof plane, so the top does not read as empty air
  const roof = Math.round(n * 0.055);
  for (let k = 0; k < roof; k += 1) {
    put(0.6 + hash(seed + k, 31) * 3.5, 1.925 + jit(seed + k, 32, 0.018), (hash(seed + k, 33) - 0.5) * 1.58);
  }
  // glass: two side windows, the windscreen, the rear screen
  for (const [z, k] of SIDES) {
    quad(
      [
        [0.72, 1.34, z],
        [3.72, 1.34, z],
        [3.72, 1.74, z],
        [0.72, 1.74, z],
        [0.72, 1.34, z],
      ],
      Math.round(n * 0.038),
      seed + 60 + k,
      0.008,
    );
  }
  quad(
    [
      [3.95, 1.9, -0.72],
      [4.5, 1.56, -0.72],
      [4.5, 1.56, 0.72],
      [3.95, 1.9, 0.72],
      [3.95, 1.9, -0.72],
    ],
    Math.round(n * 0.028),
    seed + 70,
    0.006,
  );
  quad(
    [
      [0.62, 1.4, -0.7],
      [0.62, 1.4, 0.7],
      [0.18, 1.72, 0.7],
      [0.18, 1.72, -0.7],
      [0.62, 1.4, -0.7],
    ],
    Math.round(n * 0.016),
    seed + 74,
    0.005,
  );
  // four wheels, each a tyre, a rim and a hub, with an arch cut above it
  const wheel = Math.round(n * 0.05);
  for (const wx of [1.02, 3.62]) {
    for (const [z, k] of SIDES) {
      const wc = W(wx, 0.34, z * 1.02);
      ellipse(e, wc, 0.33 * s, 0.33 * s, wheel, seed + 80 + Math.round(wx * 31) + k, 0.007, 'z');
      ellipse(e, wc, 0.2 * s, 0.2 * s, Math.round(wheel * 0.5), seed + 84 + Math.round(wx * 17) + k, 0.004, 'z');
      ellipse(e, wc, 0.07 * s, 0.07 * s, Math.round(wheel * 0.2), seed + 88 + k, 0.003, 'z');
      const arch: Vec3[] = [];
      for (let a = 0; a <= 12; a += 1) {
        const ang = Math.PI * (a / 12);
        arch.push(W(wx + Math.cos(ang) * 0.43, 0.38 + Math.sin(ang) * 0.43, z * 1.01));
      }
      poly(e, arch, Math.round(wheel * 0.6), seed + 92 + k + Math.round(wx * 5), 0.004);
    }
  }
  // the nose: grille slats, bumper, plate, both headlamps, wipers
  const det = Math.round(n * 0.05);
  for (let g = 0; g < 3; g += 1) {
    seg(e, W(4.57, 0.84 + g * 0.13, -0.66), W(4.57, 0.84 + g * 0.13, 0.66), Math.round(det * 0.14), seed + 200 + g, 0.004);
  }
  seg(e, W(4.6, 0.44, -0.78), W(4.6, 0.44, 0.78), Math.round(det * 0.16), seed + 205, 0.005);
  for (const z of [-0.55, 0.55]) {
    quad(
      [
        [4.56, 1.0, z - 0.17],
        [4.56, 1.0, z + 0.17],
        [4.56, 1.24, z + 0.17],
        [4.56, 1.24, z - 0.17],
        [4.56, 1.0, z - 0.17],
      ],
      Math.round(det * 0.12),
      seed + 210 + Math.round(z * 10),
      0.003,
    );
  }
  quad(
    [
      [4.6, 0.54, -0.25],
      [4.6, 0.54, 0.25],
      [4.6, 0.74, 0.25],
      [4.6, 0.74, -0.25],
      [4.6, 0.54, -0.25],
    ],
    Math.round(det * 0.1),
    seed + 216,
    0.003,
  );
  for (const z of [-0.58, 0.58]) {
    quad(
      [
        [0.03, 0.92, z - 0.1],
        [0.03, 0.92, z + 0.1],
        [0.03, 1.34, z + 0.1],
        [0.03, 1.34, z - 0.1],
        [0.03, 0.92, z - 0.1],
      ],
      Math.round(det * 0.1),
      seed + 220 + Math.round(z * 10),
      0.003,
    );
  }
  seg(e, W(4.36, 1.66, -0.46), W(4.14, 1.86, -0.24), Math.round(det * 0.08), seed + 230, 0.003);
  seg(e, W(4.36, 1.66, 0.14), W(4.14, 1.86, 0.4), Math.round(det * 0.08), seed + 232, 0.003);
  // mirrors on their stalks
  for (const z of [-1, 1]) {
    seg(e, W(3.8, 1.55, z * 0.86), W(3.76, 1.6, z * 1.04), Math.round(det * 0.06), seed + 240, 0.003);
    quad(
      [
        [3.7, 1.54, z * 1.06],
        [3.84, 1.54, z * 1.06],
        [3.84, 1.68, z * 1.06],
        [3.7, 1.68, z * 1.06],
        [3.7, 1.54, z * 1.06],
      ],
      Math.round(det * 0.1),
      seed + 244 + z,
      0.003,
    );
  }
  // the destination board above the windscreen, and the aerial
  quad(
    [
      [4.04, 1.99, -0.52],
      [4.34, 1.98, -0.52],
      [4.34, 1.98, 0.52],
      [4.04, 1.99, 0.52],
      [4.04, 1.99, -0.52],
    ],
    Math.round(det * 0.34),
    seed + 250,
    0.004,
  );
  seg(e, W(3.95, 1.94, -0.55), W(3.66, 2.44, -0.62), 8, seed + 256, 0.002);
  // the two passengers you can see through the pulled-back door
  for (const x of [1.5, 2.15]) {
    ellipse(e, W(x, 1.3, 0.4), 0.1 * s, 0.11 * s, Math.round(n * 0.012), seed + 260 + Math.round(x * 10), 0.004, 'x');
    seg(e, W(x, 0.98, 0.4), W(x, 1.2, 0.4), Math.round(n * 0.008), seed + 264 + Math.round(x * 10), 0.004);
  }
  // the sliding door — a panel pulled back, so the opening reads as an opening
  const door = Math.round(n * 0.09);
  const slide = 1.05 + doorOpen * 0.9;
  const dz = 0.86; // the panel rides the flank the lens is on
  quad(
    [
      [0.5 + slide, 0.55, dz],
      [2.25 + slide, 0.55, dz],
      [2.25 + slide, 1.9, dz],
      [0.5 + slide, 1.9, dz],
      [0.5 + slide, 0.55, dz],
    ],
    door,
    seed + 901,
    0.008,
  );
  // the door's own window and handle, so the panel is not a blank sheet
  quad(
    [
      [0.66 + slide, 1.38, 0.87],
      [2.1 + slide, 1.38, 0.87],
      [2.1 + slide, 1.76, 0.87],
      [0.66 + slide, 1.76, 0.87],
      [0.66 + slide, 1.38, 0.87],
    ],
    Math.round(n * 0.02),
    seed + 910,
    0.005,
  );
  seg(e, W(1.35 + slide, 1.1, 0.88), W(1.55 + slide, 1.1, 0.88), 6, seed + 920, 0.003);
};

/**
 * Dawn, street level: the road the taxi is stopped on, the wall and the
 * houses behind it, the pole and its cables, the tank and the tree — and the
 * two beams of light that make the moment legible in a field of dots.
 */
const dawnSet = (e: Emit, n: number, seed: number): void => {
  const road = Math.round(n * 0.16);
  for (const z of [-4.6, 4.8]) {
    seg(e, [-8, 0.02, z], [36, 0.02, z], Math.round(road / 2), seed + 11, 0.05);
  }
  // centre dashes, and the grit of the surface near the lens
  const dash = Math.round(n * 0.1);
  for (let k = 0; k < 12; k += 1) {
    const x = -6 + k * 3.4;
    seg(e, [x, 0.02, 0.2], [x + 1.5, 0.02, 0.2], Math.round(dash / 12), seed + 40 + k * 7, 0.03);
  }
  for (let k = 0; k < Math.round(n * 0.06); k += 1) {
    e(-6 + hash(seed + k, 61) * 40, 0.02, -4.4 + hash(seed + k, 62) * 9);
  }

  // across the road: a long yard wall, two houses, a tank, a tree
  const wallN = Math.round(n * 0.16);
  seg(e, [0, 0.9, -7.4], [46, 0.9, -7.4], Math.round(wallN * 0.7), seed + 100, 0.04);
  seg(e, [0, 0.1, -7.4], [46, 0.1, -7.4], Math.round(wallN * 0.3), seed + 130, 0.04);
  house(e, 17.5, -10.2, 5.2, 4.2, 2.8, Math.round(n * 0.1), seed + 200);
  house(e, 24.5, -11.0, 4.6, 3.8, 2.6, Math.round(n * 0.08), seed + 300);
  tank(e, [31, 1.5, -11.2], 0.95, 2.4, Math.round(n * 0.05), seed + 400);
  tree(e, [37.5, 0, -11.6], 5.2, 2.0, Math.round(n * 0.05), seed + 420);

  // the pole, and the cables leaving it in three directions
  seg(e, [20.5, 0, 3.4], [20.5, 10.6, 3.4], Math.round(n * 0.022), seed + 500, 0.02);
  for (const y of [9.2, 9.9, 10.5]) seg(e, [19.6, y, 3.4], [21.4, y, 3.4], Math.round(n * 0.006), seed + 520 + y * 3, 0.02);
  catenary(e, [20.4, 10.4, 3.4], [-30, 9.2, 1.0], 1.2, Math.round(n * 0.03), seed + 540);
  catenary(e, [20.4, 10.0, 3.3], [-30, 8.6, 0.4], 1.4, Math.round(n * 0.03), seed + 560);
  catenary(e, [20.4, 9.5, 3.5], [-30, 8.0, 1.6], 1.5, Math.round(n * 0.03), seed + 580);
  catenary(e, [20.4, 9.0, 3.3], [52, 8.4, 3.0], 0.9, Math.round(n * 0.025), seed + 590);

  // headlights: two beams of lit air, and the pool they throw
  const beam = Math.round(n * 0.06);
  for (const side of [-1, 1]) {
    for (let k = 0; k < beam / 2; k += 1) {
      const t = Math.pow(hash(seed + k + (side > 0 ? 5000 : 0), 601), 0.8);
      const spread = 0.25 + t * 1.9;
      e(
        13.4 + t * 7.5,
        0.95 - t * 0.8 + jit(seed + k, 602, 0.12),
        side * 0.5 + jit(seed + k, 603, spread),
      );
    }
  }
  const pool = Math.round(n * 0.09);
  for (let k = 0; k < pool; k += 1) {
    const a = hash(seed + k, 611) * Math.PI * 2;
    const rr = Math.pow(hash(seed + k, 612), 0.5) * 3.4;
    e(17.5 + Math.cos(a) * rr * 1.5, 0.03, Math.sin(a) * rr * 0.55);
  }
  // dust turning in the beams
  for (let k = 0; k < Math.round(n * 0.05); k += 1) {
    e(12 + hash(seed + k, 621) * 8, 0.2 + hash(seed + k, 622) * 1.8, -2 + hash(seed + k, 623) * 5);
  }
};

/* ── Act 02: the CBD map, into Maboneng, into the studio ─────────────────── */

/**
 * Maboneng: the street itself, not a diagram of a city. Rows of converted
 * warehouses and factories on both sides, windows picked out as dense
 * clusters, sawtooth roofs behind, lamps throwing pools on the road, cables
 * across the sky and a little traffic — the frame the approved reference
 * tracks down.
 */
const cbd = (e: Emit, n: number, seed: number): void => {
  const x0 = 88;
  const x1 = 134;
  const half = 6.4;

  // road, kerbs, centre line
  const road = Math.round(n * 0.14);
  for (const z of [-half, half]) seg(e, [x0, 0.03, z], [x1, 0.03, z], Math.round(road * 0.18), seed + 11, 0.04);
  for (let k = 0; k < 18; k += 1) {
    const x = x0 + k * 2.6;
    seg(e, [x, 0.03, 0], [x + 1.4, 0.03, 0], Math.round(road * 0.03), seed + 40 + k, 0.03);
  }
  for (let k = 0; k < Math.round(road * 0.4); k += 1) {
    e(x0 + hash(seed + k, 61) * (x1 - x0), 0.03, -half + hash(seed + k, 62) * half * 2);
  }

  // two rows of buildings: warehouses, converted factories, a corner block
  const buildings = Math.round(n * 0.52);
  for (const side of [-1, 1]) {
    for (let k = 0; k < 7; k += 1) {
      const bx = x0 + 3 + k * 6.6;
      const bz = side * (half + 5.5 + hash(k + (side > 0 ? 40 : 0), 63) * 1.5);
      const w = 5.4 + hash(k + side, 64) * 1.4;
      const d = 8 + hash(k + side, 65) * 4;
      const h = 5.5 + hash(k + side, 66) * 5;
      const per = Math.round(buildings / 14);
      box(e, [bx, 0, bz], w, h, d, Math.round(per * 0.42), seed + 100 + (k + 7 * (side > 0 ? 1 : 0)) * 37, 0.03);
      // window clusters up the facade that faces the street
      const face = bz - side * (d / 2);
      const rows = Math.max(2, Math.round(h / 2.2));
      const cols = 4;
      for (let r = 1; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const wx = bx - w / 2 + ((c + 0.5) / cols) * w;
          const wy = (r / rows) * h;
          const win = Math.max(2, Math.round((per * 0.34) / (rows * cols)));
          for (let q = 0; q < win; q += 1) e(wx + jit(seed + q + r * 7 + c, 67, 0.22), wy + jit(seed + q + r, 68, 0.26), face);
        }
      }
      // sawtooth roof on the older ones
      if (hash(k + side, 69) > 0.45) {
        const teeth = Math.round(d / 2.2);
        for (let t = 0; t < teeth; t += 1) {
          const z = bz - d / 2 + (t + 0.5) * (d / teeth);
          seg(e, [bx - w / 2, h, z], [bx + w / 2, h, z], Math.max(2, Math.round((per * 0.1) / teeth)), seed + 300 + t, 0.03);
          seg(e, [bx + w / 2, h, z], [bx + w / 2, h + 0.9, z + 0.6], Math.max(2, Math.round((per * 0.06) / teeth)), seed + 340 + t, 0.02);
        }
      }
      // rooftop clutter
      for (let q = 0; q < Math.round(per * 0.05); q += 1) {
        e(bx + jit(seed + q, 70, w / 2), h + 0.4 + jit(seed + q, 71, 0.3), bz + jit(seed + q, 72, d / 2));
      }
    }
  }

  // lamps, poles, cables, traffic
  const infra = Math.round(n * 0.34);
  for (let k = 0; k < 5; k += 1) {
    const lx = x0 + 4 + k * 10;
    const lz = k % 2 ? half + 0.6 : -half - 0.6;
    seg(e, [lx, 0, lz], [lx, 7.4, lz], Math.round(infra * 0.012), seed + 500 + k * 13, 0.02);
    seg(e, [lx, 7.4, lz], [lx - Math.sign(lz) * 1.6, 7.3, lz], Math.round(infra * 0.008), seed + 540 + k * 13, 0.02);
    for (let q = 0; q < Math.round(infra * 0.05); q += 1) {
      const a = hash(seed + q + k * 31, 73) * Math.PI * 2;
      const rr = Math.pow(hash(seed + q + k * 31, 74), 0.6) * 4.2;
      e(lx + Math.cos(a) * rr, 0.04, lz - Math.sign(lz) * 2 + Math.sin(a) * rr * 0.6);
    }
    if (k < 4) catenary(e, [lx, 7.2, lz], [lx + 10, 7.0, lz], 0.7, Math.round(infra * 0.02), seed + 600 + k * 17);
  }
  van(e, [x0 + 12, 0.03, -2.6], 0.02, 1.0, Math.round(infra * 0.1), seed + 700, 0.1);
  van(e, [x0 + 30, 0.03, 2.9], Math.PI, 0.95, Math.round(infra * 0.1), seed + 720, 0.1);
};

/**
 * Umuzi: a room you dolly straight down the middle of — desk left, desk
 * right, the DSLR on its legs at the far end, and the lights that taught me
 * graphic design, photography and videography standing either side.
 */
/** A room's wall, running in Z: verticals, a rail, and two courses. */
const wall = (e: Emit, cx: number, y1: number, z: number, w: number, n: number, seed: number): void => {
  const cols = 9;
  const rows = 4;
  const per = Math.max(2, Math.round(n / (cols + rows)));
  for (let c = 0; c <= cols; c += 1) {
    const x = cx - w / 2 + (c / cols) * w;
    seg(e, [x, 0, z], [x, y1, z], per, seed + c * 23, 0.03);
  }
  for (let r = 1; r <= rows; r += 1) {
    const y = (r / rows) * y1;
    seg(e, [cx - w / 2, y, z], [cx + w / 2, y, z], per, seed + 300 + r * 29, 0.03);
  }
};

/** The same wall, standing across X at the far end of a room. */
const wallX = (e: Emit, cz: number, y1: number, x: number, d: number, n: number, seed: number): void => {
  const cols = 9;
  const rows = 4;
  const per = Math.max(2, Math.round(n / (cols + rows)));
  for (let c = 0; c <= cols; c += 1) {
    const z = cz - d / 2 + (c / cols) * d;
    seg(e, [x, 0, z], [x, y1, z], per, seed + c * 23, 0.03);
  }
  for (let r = 1; r <= rows; r += 1) {
    const y = (r / rows) * y1;
    seg(e, [x, y, cz - d / 2], [x, y, cz + d / 2], per, seed + 300 + r * 29, 0.03);
  }
};

const umuzi = (e: Emit, n: number, seed: number): void => {
  const cx = 134.5;
  const cz = 17;
  const backX = cx + 7.4;

  // floor, ruled, and the ceiling strip that lights it
  const floor = Math.round(n * 0.08);
  const lines = 8;
  for (let k = 0; k < lines; k += 1) {
    const t = k / (lines - 1);
    seg(e, [cx - 7, 0, cz - 5 + t * 10], [cx + 7, 0, cz - 5 + t * 10], Math.round(floor / lines), seed + 1000 + k * 17, 0.04);
    seg(e, [cx - 7 + t * 14, 0, cz - 5], [cx - 7 + t * 14, 0, cz + 5], Math.round(floor / lines), seed + 2000 + k * 19, 0.04);
  }
  seg(e, [cx - 2.4, 4.7, cz], [cx + 2.4, 4.7, cz], Math.round(n * 0.012), seed + 2600, 0.02);
  // side wall with a window band on the left, a plain wall right
  wall(e, cx, 4.8, cz + 5.2, 14, Math.round(n * 0.03), seed + 2700);
  for (let q = 0; q < Math.round(n * 0.03); q += 1) {
    e(cx - 6.4 + jit(seed + q, 251, 0.25), 1.6 + hash(seed + q, 252) * 2.0, cz - 4.6 + hash(seed + q, 253) * 9);
  }

  // the projector wall: a poster layout being explained
  wallX(e, cz, 4.8, backX, 10, Math.round(n * 0.018), seed + 2800);
  const poster = Math.round(n * 0.028);
  rectXY(e, backX - 0.06, 2.9, cz, 3.4, 2.2, Math.round(poster * 0.45), seed + 2900, 0.02);
  for (let r = 0; r < 4; r += 1) {
    seg(e, [backX - 0.06, 2.1 + r * 0.4, cz - 1.5], [backX - 0.06, 2.1 + r * 0.4, cz + (r === 0 ? 1.5 : 0.4)], Math.round((poster * 0.4) / 4), seed + 2950 + r, 0.015);
  }

  // two rows of long desks running away from the back of the room
  const rowsZ = [cz - 2.6, cz + 2.4];
  const deskN = Math.round(n * 0.2);
  rowsZ.forEach((dz, r) => {
    const per = Math.round(deskN / 2);
    plate(e, cx + 0.4, dz, 9.4, 1.5, 0.75, Math.round(per * 0.3), seed + 3000 + r * 71, 0.02);
    // six places along the row
    for (let seat = 0; seat < 6; seat += 1) {
      const sx = cx - 3.8 + seat * 1.6;
      // monitor, tipped toward the seat
      rectXY(e, sx, 1.34, dz - 0.45, 1.15, 0.72, Math.round(per * 0.07), seed + 3100 + r * 37 + seat * 13, 0.012);
      for (let q = 0; q < Math.round(per * 0.012); q += 1) {
        e(sx - 0.42 + hash(seed + q + seat * 7, 255) * 0.84, 1.1 + hash(seed + q, 256) * 0.42, dz - 0.42);
      }
      // keyboard, papers, mug
      seg(e, [sx - 0.35, 0.76, dz + 0.2], [sx + 0.35, 0.76, dz + 0.2], Math.max(2, Math.round(per * 0.02)), seed + 3200 + seat, 0.02);
      // and the student, seated, back to us
      if (r === 0 || seat % 2 === 0) {
        human(e, [sx, 0, dz + 1.45], 1.6, Math.round(per * 0.1), seed + 3300 + r * 41 + seat * 17, 0.1);
      }
    }
  });

  // the tutor, standing at the projector wall with an arm out
  human(e, [backX - 1.5, 0, cz - 1.1], 1.74, Math.round(n * 0.05), seed + 4000, 0);
  seg(e, [backX - 1.5, 1.22, cz - 1.1], [backX - 2.4, 1.35, cz - 0.4], Math.round(n * 0.012), seed + 4100, 0.02);

  // the tripod and the DSLR, right of frame near the lens
  const camX = cx - 5.2;
  const camZ = cz + 4.0;
  box(e, [camX, 1.3, camZ], 0.62, 0.4, 0.5, Math.round(n * 0.04), seed + 4200, 0.008);
  ellipse(e, [camX + 0.4, 1.5, camZ], 0.2, 0.2, Math.round(n * 0.02), seed + 4300, 0.005, 'x');
  for (const [ox, oz] of [[-0.5, -0.5], [0.5, -0.35], [0.05, 0.55]]) {
    seg(e, [camX, 1.3, camZ], [camX + ox, 0, camZ + oz], Math.round(n * 0.016), seed + 4400 + ox * 17, 0.008);
  }
  // cables looping on the floor
  for (let c = 0; c < 3; c += 1) {
    const z0 = cz - 4 + c * 3.4;
    poly(e, [[cx - 6.6, 0.02, z0], [cx - 3, 0.02, z0 + 1.4], [cx + 1, 0.02, z0 - 0.8], [cx + 5.6, 0.02, z0 + 0.9]], Math.round(n * 0.02), seed + 4600 + c * 29, 0.02);
  }
};

/* ── Act 03: the rank, the highway, the skyline ──────────────────────────── */

/**
 * Bree Street rank, morning rush: the shed, the taxis queued nose to tail
 * under it, the crowd between them, and the city behind — the approved
 * reference, built.
 */
const breeRank = (e: Emit, n: number, seed: number): void => {
  const x0 = 184;
  const x1 = 212;
  // paving: a lattice of dots, with pools where the roof lights fall
  const paving = Math.round(n * 0.12);
  for (let k = 0; k < 7; k += 1) {
    const z = -9 + k * 3;
    seg(e, [x0, 0.02, z], [x1, 0.02, z], Math.round(paving / 7), seed + 100 + k * 13, 0.05);
  }
  for (let k = 0; k < 8; k += 1) {
    const x = x0 + (k / 7) * (x1 - x0);
    seg(e, [x, 0.02, -9], [x, 0.02, 9], Math.round(paving / 8), seed + 200 + k * 17, 0.05);
  }
  // the shed: columns, a shallow roof, fascia and purlins
  const shed = Math.round(n * 0.18);
  for (let k = 0; k < 7; k += 1) {
    const x = x0 + 1.5 + k * 4.2;
    seg(e, [x, 0, -3.4], [x, 4.2, -3.4], Math.round(shed * 0.02), seed + 300 + k * 31, 0.02);
    seg(e, [x, 0, 3.4], [x, 4.2, 3.4], Math.round(shed * 0.02), seed + 350 + k * 31, 0.02);
  }
  for (let k = 0; k < 9; k += 1) {
    const x = x0 + (k / 8) * (x1 - x0);
    seg(e, [x, 4.3, -4.2], [x, 4.3, 4.2], Math.round(shed * 0.02), seed + 400 + k * 29, 0.02);
  }
  seg(e, [x0, 4.35, -4.2], [x1, 4.35, -4.2], Math.round(shed * 0.06), seed + 480, 0.02);
  seg(e, [x0, 4.35, 4.2], [x1, 4.35, 4.2], Math.round(shed * 0.06), seed + 490, 0.02);
  // roof plane, thinned with distance from the fascia
  for (let k = 0; k < Math.round(shed * 0.3); k += 1) {
    e(x0 + hash(seed + k, 501) * (x1 - x0), 4.4, -4.2 + hash(seed + k, 502) * 8.4);
  }
  // the queue: taxis nose to tail under the shed
  const taxiN = Math.round(n * 0.3);
  for (let k = 0; k < 4; k += 1) {
    van(e, [x0 + 4 + k * 7.2, 0.02, k % 2 === 0 ? -1.6 : 1.6], k % 2 === 0 ? 0.02 : Math.PI * 0.99, 1.15, Math.round(taxiN / 4), seed + 600 + k * 71, 0.6);
  }
  // commuters, in a loose queue and a crowd
  const crowd = Math.round(n * 0.18);
  for (let k = 0; k < 12; k += 1) {
    const px = x0 + 2 + hash(seed + k, 511) * (x1 - x0 - 4);
    const pz = (hash(seed + k, 512) - 0.5) * 8;
    human(e, [px, 0.02, pz], 1.55 + hash(seed + k, 513) * 0.2, Math.round(crowd / 12), seed + 700 + k * 41, jit(seed + k, 514, 0.2));
  }
  // rank signage: hand-painted boards on posts
  for (let k = 0; k < 2; k += 1) {
    const sx = x0 + 6 + k * 12;
    seg(e, [sx, 0, -8.4], [sx, 2.2, -8.4], Math.round(n * 0.006), seed + 800 + k * 19, 0.02);
    rectXY(e, sx, 2.9, -8.35, 2.6, 1.2, Math.round(n * 0.02), seed + 820 + k * 19, 0.02);
  }
  // the city behind: warehouse walls and a few towers
  const back = Math.round(n * 0.2);
  for (let k = 0; k < 5; k += 1) {
    const bx = x0 + 2 + k * 6;
    box(e, [bx, 0, -14], 5.6, 6 + (k % 3) * 3, 6, Math.round(back / 10), seed + 900 + k * 53, 0.03);
    box(e, [bx, 0, 14], 5.6, 5 + (k % 2) * 4, 6, Math.round(back / 10), seed + 950 + k * 53, 0.03);
  }
  // cables across the rank
  catenary(e, [x0, 7.2, -10], [x1, 7.0, -10], 0.6, Math.round(n * 0.02), seed + 990);
  catenary(e, [x0, 7.4, 10], [x1, 7.1, 10], 0.6, Math.round(n * 0.02), seed + 995);
};

const highway = (e: Emit, n: number, seed: number): void => {
  const x0 = 196;
  const x1 = 252;
  const half = 3.4;
  const edge = Math.round(n * 0.2);
  // the road's two edges, running with a slight camber
  for (const z of [-half, half]) {
    for (let k = 0; k < edge; k += 1) {
      const t = k / edge;
      e(x0 + t * (x1 - x0), 0.05 + Math.cos(t * Math.PI) * 0.06, z + jit(seed + k, 62, 0.03));
    }
  }
  // dashes down the middle
  const dash = Math.round(n * 0.22);
  const dashes = 16;
  for (let d = 0; d < dashes; d += 1) {
    const x = x0 + ((d + 0.2) / dashes) * (x1 - x0);
    seg(e, [x, 0.06, 0], [x + 1.6, 0.06, 0], Math.round(dash / dashes), seed + 700 + d * 23, 0.02);
  }
  // gantry signs and the M1's guard rail, for speed cues
  const rail = Math.round(n * 0.18);
  for (let k = 0; k < rail; k += 1) {
    const t = k / rail;
    e(x0 + t * (x1 - x0), 1.1 + Math.sin(t * 40) * 0.05, half + 0.35);
  }
  // gantries with sign boards, crossing the road
  for (let g = 0; g < 3; g += 1) {
    const gx = 202 + g * 16;
    seg(e, [gx, 0, -half - 0.9], [gx, 6.4, -half - 0.9], Math.round(n * 0.012), seed + 8300 + g * 7, 0.02);
    seg(e, [gx, 0, half + 0.9], [gx, 6.4, half + 0.9], Math.round(n * 0.012), seed + 8320 + g * 7, 0.02);
    seg(e, [gx, 6.3, -half - 0.9], [gx, 6.3, half + 0.9], Math.round(n * 0.014), seed + 8340 + g * 7, 0.02);
    rectXY(e, gx, 5.4, -1.6, 5.0, 1.5, Math.round(n * 0.02), seed + 8360 + g * 7, 0.02);
  }
  // the taxi, mid-run, with dust off its rear wheel
  van(e, [214, 0.05, 0], 0, 1.15, Math.round(n * 0.3), seed + 8000, 0.15);
  for (let k = 0; k < Math.round(n * 0.06); k += 1) {
    const t = hash(seed + k, 831);
    e(211 - t * 5, 0.1 + hash(seed + k, 832) * 1.2, (hash(seed + k, 833) - 0.5) * 3.4 * (1 - t));
  }
};

const sandton = (e: Emit, n: number, seed: number): void => {
  const towers: Array<[number, number, number, number]> = [
    // x, z, width, height
    [262, -8, 5, 12],
    [268, 0, 6.4, 24], // FCB Joburg, the tall one
    [275, 7, 5, 15],
    [280, -3, 4.4, 20],
    [258, 8, 4, 9],
    [286, 5, 4.6, 11],
  ];
  const per = n / towers.length;
  towers.forEach(([x, z, w, h], i) => {
    box(e, [x, 0, z], w, h, w * 0.9, Math.round(per * 0.62), seed + i * 181, 0.03);
    // lit windows, in a grid up the face
    for (let wr = 1; wr < Math.max(4, Math.round(h / 2.0)); wr += 1) {
      for (let wc = 0; wc < 4; wc += 1) {
        if (hash(i * 31 + wr * 7 + wc, 951) > 0.45) continue;
        const wx = x - w / 2 + ((wc + 0.5) / 4) * w;
        const wy = (wr / Math.max(4, Math.round(h / 2.0))) * h;
        for (let q = 0; q < Math.max(2, Math.round(per * 0.02)); q += 1) {
          e(wx + jit(seed + q + wc, 952, 0.2), wy + jit(seed + q + wr, 953, 0.22), z - w * 0.45);
        }
      }
    }
    // floor lines up the facade
    const floors = Math.max(3, Math.round(h / 2.4));
    const lines = Math.round(per * 0.38);
    for (let f = 1; f < floors; f += 1) {
      const y = (f / floors) * h;
      seg(e, [x - w / 2, y, z - w * 0.45], [x + w / 2, y, z - w * 0.45], Math.max(1, Math.round(lines / floors)), seed + 9000 + i * 131 + f, 0.02);
    }
  });
  // the ground: a plate of blocks, seen from the air on the way in
  const grid = Math.round(n * 0.001);
  for (let k = 0; k < grid; k += 1) {
    e(252 + hash(seed + k, 71) * 40, 0, -18 + hash(seed + k, 72) * 36);
  }
};

/* ── Act 04: Fuel Content, then the ridge ────────────────────────────────── */

const filmStudio = (e: Emit, n: number, seed: number): void => {
  const cx = 356;
  const cz = 18;
  // stage floor, ruled — and a doorway of light behind it
  const fl = Math.round(n * 0.08);
  for (let k = 0; k < 7; k += 1) {
    seg(e, [cx - 7, 0, cz - 4.4 + k * 1.5], [cx + 7, 0, cz - 4.4 + k * 1.5], Math.round(fl / 7), seed + 50 + k * 7, 0.04);
    seg(e, [cx - 7 + k * 2.33, 0, cz - 4.4], [cx - 7 + k * 2.33, 0, cz + 4.6], Math.round(fl / 7), seed + 90 + k * 11, 0.04);
  }
  wallX(e, cz, 5.6, cx + 7.6, 9.6, Math.round(n * 0.03), seed + 180);
  wall(e, cx, 5.6, cz + 5.4, 14, Math.round(n * 0.04), seed + 140);
  rectXY(e, cx + 6.5, 2.0, cz - 3.6, 2.0, 4.0, Math.round(n * 0.02), seed + 160, 0.02);

  // the crane: mast, a long arm across the top of frame, counterweight, head
  const mast: Vec3 = [cx - 4.6, 0, cz + 3.4];
  seg(e, mast, [mast[0], 5.8, mast[2]], Math.round(n * 0.06), seed + 100, 0.02);
  const head: Vec3 = [cx + 2.2, 6.9, cz + 0.6];
  seg(e, [mast[0], 5.8, mast[2]], head, Math.round(n * 0.08), seed + 200, 0.02);
  box(e, [mast[0] - 1.9, 4.5, mast[2]], 1.1, 1.7, 1.1, Math.round(n * 0.05), seed + 300, 0.01);
  // the cinema camera on the head: body, matte box, lens ring, magazine
  box(e, head, 1.9, 1.15, 1.05, Math.round(n * 0.12), seed + 400, 0.008);
  ellipse(e, [head[0] + 1.05, head[1], head[2]], 0.5, 0.5, Math.round(n * 0.055), seed + 500, 0.005, 'x');
  ellipse(e, [head[0] + 0.75, head[1], head[2]], 0.34, 0.34, Math.round(n * 0.03), seed + 520, 0.005, 'x');
  ellipse(e, [head[0] - 0.6, head[1] + 0.66, head[2]], 0.34, 0.34, Math.round(n * 0.035), seed + 560, 0.006, 'x');

  // the big soft light, and the wide cone of dust it throws
  const lx = cx + 6.0;
  const lz = cz - 3.6;
  seg(e, [lx, 0, lz], [lx, 5.8, lz], Math.round(n * 0.025), seed + 700, 0.01);
  const cone = Math.round(n * 0.1);
  for (let k = 0; k < cone; k += 1) {
    const t = Math.pow(hash(seed + k, 81), 0.75);
    const a = hash(seed + k, 82) * Math.PI * 2;
    const r = t * 2.2;
    e(lx + Math.cos(a) * r - t * 1.2, 5.8 - t * 5.6, lz + Math.sin(a) * r * 0.8 - t * 0.6);
  }

  // the edit suite: two monitors with timelines and a waveform, and the chair
  const dx = cx - 0.6;
  const dz = cz + 4.2;
  plate(e, dx, dz, 5.0, 1.5, 0.76, Math.round(n * 0.035), seed + 800, 0.02);
  for (const [ox, sd] of [[-1.3, 880], [1.3, 960]] as Array<[number, number]>) {
    const mx = dx + ox;
    rectXY(e, mx, 1.48, dz - 0.36, 1.9, 1.15, Math.round(n * 0.04), seed + sd, 0.008);
    for (let k = 0; k < Math.round(n * 0.02); k += 1) {
      e(mx - 0.85 + hash(seed + k + sd, 861) * 1.7, 1.06 + hash(seed + k + sd, 862) * 0.16, dz - 0.35);
    }
    for (let k = 0; k < Math.round(n * 0.02); k += 1) {
      const t = k / Math.round(n * 0.02);
      e(mx - 0.85 + t * 1.7, 1.5 + Math.sin(t * 40 + sd) * 0.12 + jit(seed + k, 863, 0.04), dz - 0.35);
    }
  }
  seg(e, [dx - 0.5, 0.78, dz + 0.3], [dx + 0.5, 0.78, dz + 0.3], Math.round(n * 0.012), seed + 870, 0.02);
  ellipse(e, [dx + 1.9, 0.79, dz + 0.15], 0.1, 0.1, Math.round(n * 0.006), seed + 875, 0.004, 'x');
  box(e, [dx + 1.9, 0.78, dz + 0.7], 0.34, 0.22, 0.5, Math.round(n * 0.012), seed + 880, 0.006);
  ellipse(e, [dx - 2.2, 0.9, dz - 0.1], 0.22, 0.26, Math.round(n * 0.012), seed + 890, 0.004, 'z');

  // the operator, back to us, close to the lens
  human(e, [dx + 0.4, 0, dz + 1.5], 1.72, Math.round(n * 0.05), seed + 900, 0.05);
};

const waveform = (e: Emit, cx: number, cy: number, cz: number, w: number, n: number, seed: number): void => {
  for (let k = 0; k < n; k += 1) {
    const t = k / n;
    const x = cx - w / 2 + t * w;
    const a = Math.sin(t * 26) * 0.32 + Math.sin(t * 61 + 1.2) * 0.12;
    e(x, cy + a * (0.5 + Math.abs(Math.sin(t * 7))), cz);
    if (k % 3 === 0) e(x, cy - a * 0.6, cz + jit(seed + k, 3, 0.05));
  }
};

const ridge = (e: Emit, n: number, seed: number): void => {
  // A quiet Joburg ridge: a long soft crest running away in Z, with two
  // figures standing on it — the same two as the About page's own still.
  for (let k = 0; k < n * 0.82; k += 1) {
    const t = hash(seed + k, 91);
    const z = -46 + t * 92;
    const y = Math.sin(z * 0.11) * 1.6 + Math.sin(z * 0.31 + 1.1) * 0.5 + 0.4;
    const depth = hash(seed + k, 92);
    e(392 + depth * 26 - 6, y - depth * 2.2, z);
  }
  human(e, [394, 2.05, 2.2], 1.7, Math.round(n * 0.09), seed + 300, 0);
  human(e, [396.4, 2.35, 4.6], 1.65, Math.round(n * 0.09), seed + 400, 0);
};

/* ── Act 05: the hubs, and the car ───────────────────────────────────────── */

const hubs = (e: Emit, n: number, seed: number): void => {
  const clusters: Array<[number, number, number]> = [
    [460, -9, 1], // M&C Saatchi Abel — the flame
    [472, 7, 2], // The Niche Guys — the ruled system
    [484, -2, 3], // Monkey & Donkey — the nodes
  ];
  const per = n / clusters.length;
  clusters.forEach(([x, z, kind], idx) => {
    plate(e, x, z, 6, 6, 0, Math.round(per * 0.16), seed + idx * 211, 0.02);
    if (kind === 1) {
      // the arch, and the flame standing in it
      ellipse(e, [x, 1.2, z], 3.2, 3.2, Math.round(per * 0.2), seed + idx * 211 + 10, 0.02, 'x');
      for (let k = 0; k < per * 0.2; k += 1) {
        const t = hash(seed + idx * 7 + k, 101);
        const w = (1 - t * 0.7) * 0.9;
        e(x + (hash(seed + idx * 7 + k, 102) - 0.5) * w, 0.2 + t * 3.4, z + (hash(seed + idx * 7 + k, 103) - 0.5) * w);
      }
    } else if (kind === 2) {
      // three ruled sheets — print, social, ATL
      for (let s = 0; s < 3; s += 1) {
        const gx = x + (s - 1) * 0.4;
        const gy = 0.6 + s * 1.9;
        const gz = z + (s - 1) * 1.8;
        const cnt = Math.round(per * 0.2);
        for (let k = 0; k < cnt; k += 1) {
          if (k % 2 === 0) e(gx - 2.4, gy + hash(seed + k + s * 31, 111) * 1.5, gz - 2.4 + (k / cnt) * 4.8);
          else e(gx - 2.4 + (k / cnt) * 4.8, gy + hash(seed + k + s * 31, 112) * 1.5, gz - 2.4);
        }
      }
    } else {
      // an AI network: a core, and nodes on the wire
      for (let k = 0; k < per * 0.34; k += 1) {
        const a = hash(seed + idx * 3 + k, 121) * Math.PI * 2;
        const r = 0.4 + hash(seed + idx * 3 + k, 122) * 3.2;
        const y = hash(seed + idx * 3 + k, 123) * 3.6;
        e(x + Math.cos(a) * r, 0.3 + y, z + Math.sin(a) * r);
      }
      seg(e, [x, 0.2, z], [x, 4.2, z], Math.round(per * 0.04), seed + idx * 17, 0.02);
    }
    // each cluster sits on its own plinth of grain
    const skirt = Math.round(per * 0.1);
    for (let k = 0; k < skirt; k += 1) {
      e(x + (hash(seed + idx * 5 + k, 131) - 0.5) * 9, 0.02, z + (hash(seed + idx * 5 + k, 132) - 0.5) * 9);
    }
  });
};

/** A long, low silhouette — the Audi, from the side, extruded thin. */
const audiProfile: [number, number][] = [
  [-2.6, 0.42],
  [-2.45, 0.72],
  [-1.5, 0.86],
  [-0.75, 1.18],
  [0.35, 1.22],
  [1.15, 0.9],
  [2.2, 0.82],
  [2.6, 0.6],
  [2.62, 0.4],
  [2.3, 0.28],
  [-2.3, 0.28],
  [-2.6, 0.42],
];

const audi = (e: Emit, c: Vec3, s: number, n: number, seed: number): void => {
  const shape: Vec3[] = audiProfile.map(([x, y]) => [c[0] + x * s, c[1] + y * s, c[2] - 0.92 * s]);
  poly(e, shape, Math.round(n * 0.42), seed, 0.008);
  const far: Vec3[] = audiProfile.map(([x, y]) => [c[0] + x * s, c[1] + y * s, c[2] + 0.92 * s]);
  poly(e, far, Math.round(n * 0.3), seed + 500, 0.008);
  // the greenhouse and the shoulder, tying the two sides together
  for (let k = 0; k < n * 0.14; k += 1) {
    const t = hash(seed + k, 141);
    const x = c[0] + (-0.75 + t * 1.1) * s;
    e(x, c[1] + (1.18 + Math.sin(t * Math.PI) * 0.04) * s, c[2] + (hash(seed + k, 142) - 0.5) * 1.84 * s);
  }
  ellipse(e, [c[0] - 1.6 * s, c[1] + 0.42 * s, c[2] - 0.95 * s], 0.42 * s, 0.42 * s, Math.round(n * 0.05), seed + 200, 0.006, 'z');
  ellipse(e, [c[0] + 1.7 * s, c[1] + 0.42 * s, c[2] - 0.95 * s], 0.42 * s, 0.42 * s, Math.round(n * 0.05), seed + 300, 0.006, 'z');
  ellipse(e, [c[0] - 1.6 * s, c[1] + 0.42 * s, c[2] + 0.95 * s], 0.42 * s, 0.42 * s, Math.round(n * 0.5 * 0.08), seed + 400, 0.006, 'z');
};

const trails = (e: Emit, n: number, seed: number): void => {
  const lines = 7;
  for (let l = 0; l < lines; l += 1) {
    const y = 0.15 + hash(seed + l, 151) * 1.4;
    const z = -12 + hash(seed + l, 152) * 24;
    const from = 470 + hash(seed + l, 153) * 12;
    const to = from + 14 + hash(seed + l, 154) * 28;
    const cnt = Math.max(4, Math.round(n / lines));
    for (let k = 0; k < cnt; k += 1) {
      const t = k / cnt;
      e(from + t * (to - from), y + Math.sin(t * 3 + l) * 0.3, z + Math.sin(t * 2.2 + l) * 1.6);
    }
  }
};

/* ── Act 06: the 360°, the product, the horizon ──────────────────────────── */

const orbitSphere = (e: Emit, c: Vec3, r: number, n: number): void => {
  const shell = Math.round(n * 0.55);
  for (let k = 0; k < shell; k += 1) {
    // fibonacci shell: even, no clumps
    const y = 1 - (k / (shell - 1)) * 2;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = k * 2.399963229728653;
    e(c[0] + Math.cos(phi) * rad * r, c[1] + y * r, c[2] + Math.sin(phi) * rad * r);
  }
  // three orbit rings at different inclinations — 360, in all directions
  const rings: Array<[number, number]> = [[0.18, 0], [1.05, 1.3], [2.2, -0.6]];
  const per = Math.round((n - shell) / rings.length);
  rings.forEach(([inc, phase], i) => {
    for (let k = 0; k < per; k += 1) {
      const a = (k / per) * Math.PI * 2;
      const x = Math.cos(a) * r * 1.42;
      const z = Math.sin(a) * r * 1.42;
      const y = z * Math.sin(inc);
      e(c[0] + x, c[1] + y + phase * 0.3, c[2] + z * Math.cos(inc));
    }
    void i;
  });
};

const wireframes = (e: Emit, c: Vec3, n: number, seed: number): void => {
  // a phone and a browser, floating, at two depths
  const phone: Vec3 = [c[0] - 3.0, c[1], c[2] + 2.2];
  const pn = Math.round(n * 0.34);
  rectXY(e, phone[0], phone[1], phone[2], 3.0, 6.0, Math.round(pn * 0.5), seed + 100, 0.006);
  const rows = 5;
  for (let r = 0; r < rows; r += 1) {
    const y = phone[1] + 1.6 - r * 0.75;
    seg(e, [phone[0] - 0.85, y, phone[2]], [phone[0] + (r % 2 === 0 ? 0.85 : 0.35), y, phone[2]], Math.round((pn * 0.5) / rows), seed + 200 + r, 0.006);
  }
  // the browser window
  const win: Vec3 = [c[0] + 3.4, c[1] + 1.2, c[2] - 1.8];
  const bn = Math.round(n * 0.44);
  rectXY(e, win[0], win[1], win[2], 7.6, 4.8, Math.round(bn * 0.5), seed + 300, 0.006);
  seg(e, [win[0] - 3.2, win[1] + 1.35, win[2]], [win[0] + 3.2, win[1] + 1.35, win[2]], Math.round(bn * 0.08), seed + 400, 0.006);
  for (let r = 0; r < 3; r += 1) {
    const y = win[1] + 0.7 - r * 0.8;
    seg(e, [win[0] - 2.6, y, win[2]], [win[0] + (r === 0 ? 2.2 : 0.9), y, win[2]], Math.round((bn * 0.25) / 3), seed + 500 + r, 0.006);
  }
  // a cursor, between them
  poly(
    e,
    [
      [c[0] - 0.3, c[1] - 0.6, c[2] + 0.4],
      [c[0] + 0.35, c[1] - 1.35, c[2] + 0.4],
      [c[0] - 0.15, c[1] - 1.5, c[2] + 0.4],
      [c[0] - 0.3, c[1] - 0.6, c[2] + 0.4],
    ],
    Math.round(n * 0.06),
    seed + 600,
    0.004,
  );
};

/** The corridor between the 360° and the product: cards in the air, in flow. */
const corridor = (e: Emit, n: number): void => {
  const cards = 4;
  const per = n / cards;
  for (let c = 0; c < cards; c += 1) {
    const x = 586 + c * 5.4;
    const y = 3.4 + Math.sin(c * 1.7) * 1.6;
    const z = Math.cos(c * 2.1) * 3.2;
    const rot = 0.5 + c * 0.35;
    const w = 2.2;
    const h = 3.0;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const cnt = Math.round(per * 0.62);
    for (let k = 0; k < cnt; k += 1) {
      const edge = k % 4;
      const t = (k >> 2) / Math.max(1, cnt >> 2);
      const lx = edge < 2 ? (edge === 0 ? -w / 2 : w / 2) : -w / 2 + t * w;
      const ly = edge < 2 ? -h / 2 + t * h : edge === 2 ? -h / 2 : h / 2;
      e(x + lx * cs - ly * sn, y + lx * sn + ly * cs, z);
    }
    // a line of grain linking each card to the next — the flow itself
    if (c < cards - 1) {
      const link = Math.round(per * 0.38);
      const nx = 586 + (c + 1) * 5.4;
      const ny = 3.4 + Math.sin((c + 1) * 1.7) * 1.6;
      const nz = Math.cos((c + 1) * 2.1) * 3.2;
      for (let k = 0; k < link; k += 1) {
        const t = k / link;
        e(x + (nx - x) * t, y + (ny - y) * t + Math.sin(t * Math.PI) * 0.5, z + (nz - z) * t);
      }
    }
  }
};

const horizon = (e: Emit, c: Vec3, n: number, seed: number): void => {
  for (let k = 0; k < n; k += 1) {
    const t = hash(seed + k, 161);
    const z = (hash(seed + k, 162) - 0.5) * 150;
    const depth = hash(seed + k, 163);
    const y =
      Math.sin(z * 0.045 + t * 2) * 0.8 +
      Math.sin(z * 0.11 + 1.4) * 0.35 +
      Math.sin(t * Math.PI * 2 + z * 0.02) * 0.2;
    e(c[0] + depth * 44 - 10, y + 0.2, c[2] + z);
  }
};

/* ── the ground ──────────────────────────────────────────────────────────── */

/** x-ranges that are built on — under these the veld goes flat. */
const URBAN: Array<[number, number]> = [
  [-24, 30],
  [88, 146],
  [190, 296],
  [340, 372],
  [376, 412],
  [446, 512],
  [552, 620],
  [632, 706],
];

/** 0 inside a built zone, ramping to 1 over fourteen units outside it. */
const wildness = (x: number): number => {
  for (const [a, b] of URBAN) {
    const pad = 16;
    if (x > a - pad && x < b + pad) {
      const d = x < a ? a - x : x > b ? x - b : 0;
      return Math.min(1, d / pad);
    }
  }
  return 1;
};

/**
 * The veld. A continuous rolling ground under the whole route — this is the
 * landscape the journey was missing. It flattens to a plate wherever
 * something is built on it, so the township and the city still sit on level
 * ground, and it rolls between and beyond them.
 */
const terrain = (e: Emit, n: number, seed: number): void => {
  for (let k = 0; k < n; k += 1) {
    const x = -50 + hash(seed + k, 201) * 780;
    const z = (hash(seed + k, 202) - 0.5) * 320;
    const wild = wildness(x);
    if (wild < 0.02) continue;
    const hill =
      Math.sin(x * 0.018 + 0.6) * 3.4 +
      Math.sin(z * 0.045 + 1.2) * 2.2 +
      Math.sin(x * 0.061 + z * 0.021) * 0.95 +
      Math.sin(z * 0.14 + 2.0) * 0.4;
    // thin with distance from the route: the far field is haze, not carpet
    if (hash(seed + k, 203) > 1.05 - Math.min(1, Math.abs(z) / 170) * 0.5) continue;
    e(x, 0.02 + wild * hill, z);
  }
};

/** Ridge lines on the horizon, all the way round, so the world has an edge. */
const farRidges = (e: Emit, n: number, seed: number): void => {
  const layers: Array<[number, number, number]> = [
    [-215, 30, 0],
    [-150, 18, 1],
    [155, 20, 2],
    [220, 34, 3],
  ];
  const per = n / layers.length;
  layers.forEach(([z, h, i]) => {
    for (let k = 0; k < per; k += 1) {
      const x = -70 + (k / per) * 840;
      const crest =
        0.4 +
        Math.abs(Math.sin(x * 0.011 + i * 1.7)) * h * (0.55 + 0.45 * Math.sin(x * 0.028 + i * 2.3)) +
        Math.sin(x * 0.09 + i) * 0.6;
      const d = hash(seed + k, 212) * 4;
      e(x, crest - d, z + jit(seed + k, 213, 3.5));
    }
  });
};

/** Streetlights along the M1: poles, arms, and the pool of light they throw. */
const streetlights = (e: Emit, n: number, seed: number): void => {
  const lamps = 6;
  const per = n / lamps;
  for (let i = 0; i < lamps; i += 1) {
    const x = 198 + i * 10.5;
    const z = i % 2 ? 4.6 : -4.6;
    const h = 6.2 + (i % 3) * 0.5;
    seg(e, [x, 0, z], [x, h, z], Math.round(per * 0.5), seed + i * 31, 0.01);
    seg(e, [x, h, z], [x - Math.sign(z) * 1.3, h - 0.25, z], Math.round(per * 0.18), seed + i * 37, 0.01);
    const glow = Math.round(per * 0.32);
    for (let k = 0; k < glow; k += 1) {
      const a = hash(seed + i * 7 + k, 221) * Math.PI * 2;
      const r = Math.pow(hash(seed + i * 7 + k, 222), 0.6) * 2.6;
      e(x + Math.cos(a) * r, 0.04, z - Math.sign(z) * 1.6 + Math.sin(a) * r * 0.5);
    }
  }
};

/* ── the camera ──────────────────────────────────────────────────────────── */

export type Pose = { pos: Vec3; tgt: Vec3 };

/**
 * The flight. Each act is a span of these waypoints, and consecutive acts
 * share the waypoint they meet on — so the path is one continuous curve with
 * no cut and no jump, and the act boundaries are simply where the copy
 * changes. Act 06 gets the most room, because it is the finale and it has
 * three separate beats: the sphere, the orbit round it, and the horizon.
 */
export const CAM: Pose[] = [
  { pos: [-19, 24, 41], tgt: [11, 0, -5] }, // 00 raking aerial over Dobsonville
  { pos: [4.1, 1.42, 4.5], tgt: [8.9, 1.12, 0.1] }, // 01 street level, the taxi
  { pos: [76, 11, 9], tgt: [112, 3.4, -1] }, // 02 low aerial down the Maboneng street
  { pos: [127.9, 2.15, 17.0], tgt: [139.4, 1.95, 17.0] }, // 03 from the back of the classroom
  { pos: [190, 3.6, 11], tgt: [214, 2.4, 0] }, // 04 Bree rank, tracking north
  { pos: [243, 17, 26], tgt: [270, 10, 0] }, // 05 up into Sandton
  { pos: [351.6, 1.2, 14.2], tgt: [357.4, 4.6, 20.4] }, // 06 crane into Fuel
  { pos: [384, 5.0, 16], tgt: [394, 1.8, 0] }, // 07 out onto the ridge
  { pos: [448, 26, 30], tgt: [472, 2.5, 0] }, // 08 isometric over the hubs
  { pos: [493.5, 2.6, 10], tgt: [500, 1.4, 6] }, // 09 the car, and its trails
  { pos: [560, 6.5, 17], tgt: [578, 7.5, 0] }, // 10 the 360 sphere
  { pos: [582, 9, -15], tgt: [578, 7.5, 0] }, // 11 orbit round it
  { pos: [596, 5.2, 12], tgt: [604, 5.2, 0] }, // 12 the product
  { pos: [634, 10, 24], tgt: [652, 1, 0] }, // 13 the horizon
];

/** Where each act starts and ends in CAM. Acts share their boundary waypoint. */
export const ACT_SPAN: Array<[number, number]> = [
  [0, 2],
  [2, 4],
  [4, 6],
  [6, 8],
  [8, 10],
  [10, 13],
];

/* ── assembly ────────────────────────────────────────────────────────────── */

/** Share of the cloud each structure gets. Sums to ~1; normalised below. */
const SHARE: Array<[string, number]> = [
  ['terrain', 0.09],
  ['farRidges', 0.045],
  ['township', 0.225],
  ['taxi', 0.105],
  ['taxiFigures', 0.026],
  ['cbd', 0.13],
  ['umuzi', 0.1],
  ['highway', 0.052],
  ['bree', 0.088],
  ['streetlights', 0.014],
  ['sandton', 0.064],
  ['fuel', 0.105],
  ['waveform', 0.012],
  ['ridge', 0.055],
  ['hubs', 0.068],
  ['audi', 0.026],
  ['trails', 0.014],
  ['sphere', 0.055],
  ['wireframes', 0.04],
  ['corridor', 0.02],
  ['horizon', 0.05],
  ['dust', 0.06],
];

export type World = {
  positions: Float32Array;
  seeds: Float32Array;
  count: number;
};

/**
 * Build the whole world at (approximately) `count` grains. The last few
 * percent are dust — a thin volume of motes along the whole route, which is
 * what keeps the frame alive between structures and makes the emptiness feel
 * like air rather than like a void.
 */
export const buildWorld = (count: number): World => {
  const total = SHARE.reduce((s, [, v]) => s + v, 0);
  const pts: number[] = [];
  const emit: Emit = (x, y, z) => {
    pts.push(x, y, z);
  };
  let seed = 1;

  for (const [name, share] of SHARE) {
    const n = Math.max(24, Math.round((count * share) / total));
    switch (name) {
      case 'terrain':
        terrain(emit, n, (seed += 1000));
        break;
      case 'farRidges':
        farRidges(emit, n, (seed += 1000));
        break;
      case 'streetlights':
        streetlights(emit, n, (seed += 1000));
        break;
      case 'township':
        township(emit, n, (seed += 1000));
        break;
      case 'taxi':
        van(emit, [10, 0, 0], 0.06, 1.35, Math.round(n * 0.62), (seed += 1000), 0.85);
        dawnSet(emit, Math.round(n * 0.38), seed + 4000);
        break;
      case 'taxiFigures':
        human(emit, [7.05, 0, 1.55], 1.8, Math.round(n * 0.55), (seed += 1000), 0.34);
        human(emit, [7.95, 0, 1.95], 1.56, Math.round(n * 0.45), (seed += 1000), 0.2);
        break;
      case 'cbd':
        cbd(emit, n, (seed += 1000));
        break;
      case 'umuzi':
        umuzi(emit, n, (seed += 1000));
        break;
      case 'bree':
        breeRank(emit, n, (seed += 1000));
        break;
      case 'highway':
        highway(emit, n, (seed += 1000));
        break;
      case 'sandton':
        sandton(emit, n, (seed += 1000));
        break;
      case 'fuel':
        filmStudio(emit, n, (seed += 1000));
        break;
      case 'waveform':
        waveform(emit, 356, 1.5, 21.9, 3.4, n, (seed += 1000));
        break;
      case 'ridge':
        ridge(emit, n, (seed += 1000));
        break;
      case 'hubs':
        hubs(emit, n, (seed += 1000));
        break;
      case 'audi':
        audi(emit, [500, 0.05, 6], 1.5, n, (seed += 1000));
        break;
      case 'trails':
        trails(emit, n, (seed += 1000));
        break;
      case 'sphere':
        orbitSphere(emit, [578, 7.5, 0], 9, n);
        seed += 1000;
        break;
      case 'wireframes':
        wireframes(emit, [604, 5.2, 0], n, (seed += 1000));
        break;
      case 'corridor':
        corridor(emit, n);
        seed += 1000;
        break;
      case 'horizon':
        horizon(emit, [664, 0, 0], n, (seed += 1000));
        break;
      default: {
        // dust, laid along the route and everywhere above and beside it
        for (let k = 0; k < n; k += 1) {
          const x = -30 + hash(seed + k, 171) * 720;
          // a tube around the route, denser near the floor and the camera line
          const z = (hash(seed + k, 172) - 0.5) * (hash(seed + k, 174) > 0.2 ? 60 : 150);
          const y = Math.pow(hash(seed + k, 173), 0.7) * (hash(seed + k, 175) > 0.3 ? 18 : 54);
          emit(x, y, z);
        }
        seed += 1000;
      }
    }
  }

  const have = pts.length / 3;
  const positions = new Float32Array(Math.min(have, count) * 3);
  const seeds = new Float32Array(Math.min(have, count));
  // Even thinning if the builders overshot; the shapes keep their proportions.
  const stride = have / Math.min(have, count);
  for (let i = 0; i < Math.min(have, count); i += 1) {
    const src = Math.floor(i * stride);
    positions[i * 3] = pts[src * 3];
    positions[i * 3 + 1] = pts[src * 3 + 1];
    positions[i * 3 + 2] = pts[src * 3 + 2];
    seeds[i] = hash(i, 999);
  }
  return { positions, seeds, count: Math.min(have, count) };
};
