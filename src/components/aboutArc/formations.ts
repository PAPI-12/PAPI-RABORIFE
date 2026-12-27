/**
 * The eight formations of the career arc — pure geometry, no DOM.
 *
 * The dossier (FILE: PR-2015) is eight chapters long, and each chapter gets a
 * shape made of the same eighteen thousand grains: a design grid, a Sandton
 * skyline, two figures on a ridge, an architectural crest, three interlocking
 * planes, an orbital ring, a floating interface and a horizon. They are not
 * illustrations that get swapped out — they are eight *positions* for one
 * cloud of points, and scrolling interpolates between them, so the field is
 * always one continuous object re-forming rather than eight rooms in a row.
 *
 * Everything here is deterministic and pure: point `i` of formation `k` is a
 * function of `i` and `k` alone, with no shared random state, so the same
 * array can be rebuilt at any count and any frame can be computed from any
 * other. That is what lets the render loop interpolate two formations without
 * the points ever having to be sorted, matched or tracked.
 */

export type Vec = [number, number, number];

/** A camera pose. `tilt` is the angle above the plane: 0 is eye-level. */
export type Camera = { yaw: number; tilt: number; dist: number };

const TAU = Math.PI * 2;

/**
 * A hash, not a random number: the same (i, salt) always gives the same value
 * in the same frame, and neighbouring particles are uncorrelated. This is why
 * the formations can be interpolated pairwise without any bookkeeping.
 */
const rnd = (i: number, salt: number): number => {
  let x = ((i + 1) * 2654435761 + salt * 40503) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = (x * 2246822519) >>> 0;
  x = (x ^ (x >>> 13)) >>> 0;
  return (x >>> 8) / 16777216;
};

/** Signed, centre-zero version of the hash. */
const sgn = (i: number, salt: number) => rnd(i, salt) - 0.5;

/** The body the figures are cut out of, as capsules in figure-local units. */
const BODY: Array<[number, number, number, number, number]> = [
  [0, 1.6, 0, 1.6, 0.095], //    head
  [0, 1.5, 0, 1.41, 0.11], //    neck and shoulders
  [0, 1.4, 0, 0.92, 0.15], //    torso
  [-0.13, 1.33, -0.27, 0.96, 0.075], // arm down
  [0.13, 1.33, 0.36, 1.28, 0.07], //    arm out, reaching
  [-0.065, 0.92, -0.1, 0.03, 0.085], // left leg
  [0.07, 0.92, 0.11, 0.03, 0.085], //   right leg
];

/** One stipple sample inside the silhouette, in figure-local units. */
const bodyPoint = (i: number): [number, number] => {
  const part = BODY[Math.floor(rnd(i, 41) * BODY.length)];
  const [x0, y0, x1, y1, r] = part;
  const t = rnd(i, 42);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  // A point in the capsule: along the axis, then out to the skin.
  const nx = -dy / len;
  const ny = dx / len;
  const w = Math.sqrt(rnd(i, 43)) * r * (rnd(i, 44) > 0.35 ? 1 : 0.55);
  const side = rnd(i, 45);
  return [x0 + dx * t + nx * w * (side * 2 - 1), y0 + dy * t + ny * w * (side * 2 - 1)];
};

/** The surface the ridge chapters stand on. */
const ridge = (x: number, z: number) =>
  Math.sin(x * 2.4) * 0.11 + Math.sin(x * 4.7 + 1.1) * 0.045 + Math.cos(z * 3.1) * 0.025;

/**
 * One formation, written straight into `out` as x, y, z triples.
 *
 * `phase` is 0-7 and picks the shape; `n` is how many grains this device can
 * afford. Every shape is authored to look right from its own camera rather
 * than from a canonical one, which is why the poses in CAMERAS are not all
 * the same height.
 */
const formation = (phase: number, i: number): Vec => {
  switch (phase) {
    // 01 — Umuzi, 2015: a design grid. Not a field of dots — RULES, which is
    // what a grid is: two sets of lines crossing, with the brief measured
    // against them. Seen almost flat on, so the discipline of it reads.
    case 0: {
      const rules = 9;
      const kind = i % 5;
      if (kind < 2) {
        const r = Math.floor(rnd(i, 1) * (rules * 2 + 1));
        return [(r / rules - 1) * 1.15, sgn(i, 2) * 0.004, sgn(i, 3) * 0.58];
      }
      if (kind < 4) {
        const r = Math.floor(rnd(i, 4) * (rules + 1));
        return [sgn(i, 5) * 1.15, sgn(i, 6) * 0.004, (r / rules - 0.5) * 1.16];
      }
      // the plate the grid is ruled on, and the crop marks at its corners
      const mark = Math.floor(rnd(i, 7) * 4);
      if (rnd(i, 8) > 0.55) {
        const mx = mark === 0 || mark === 3 ? -1.15 : 1.15;
        const mz = mark < 2 ? -0.58 : 0.58;
        return [mx + sgn(i, 9) * 0.14, sgn(i, 10) * 0.004, mz + sgn(i, 11) * 0.14];
      }
      return [sgn(i, 12) * 1.15, sgn(i, 13) * 0.004, sgn(i, 14) * 0.58];
    }

    // 02 — FCB Joburg: the Sandton skyline. Buildings are blocks of constant
    // height, so the horizon steps rather than rolls; the roofs carry most of
    // the grains, which is what makes it read as a city and not as a hedge.
    case 1: {
      const x = sgn(i, 2) * 1.18;
      const block = Math.floor((x + 1.18) / 0.052);
      const high = -0.08 + Math.floor(rnd(block, 3) * 7) * 0.075;
      const kind = i % 12;
      if (kind < 8) return [x, high + sgn(i, 4) * 0.006, sgn(i, 5) * 0.34];
      if (kind < 10) {
        // a facade, straight down from the roof
        return [x, -0.34 + (high + 0.34) * rnd(i, 6), rnd(i, 7) > 0.5 ? 0.34 : -0.34];
      }
      const z = sgn(i, 8) * 0.58;
      return [x, -0.34 + sgn(i, 9) * 0.02, z];
    }

    // 03 — Fuel Content and the freelance years: two figures on a ridge, one
    // reaching for the other. The camera, and then the lens.
    case 2: {
      if (i % 5 < 3) {
        const x = sgn(i, 10) * 1.2;
        const z = sgn(i, 11) * 0.55;
        return [x, ridge(x, z) - 0.1 + sgn(i, 12) * 0.012, z];
      }
      const right = i % 2 === 0;
      const [bx, by] = bodyPoint(i);
      const at = right ? 0.2 : -0.26;
      const face = right ? -1 : 1; // they turn toward each other
      return [at + bx * 0.36 * face, ridge(at, 0) - 0.12 + by * 0.36, sgn(i, 13) * 0.07];
    }

    // 04 — M&C Saatchi: an architectural crest with a flame standing in it.
    case 3: {
      if (i % 3 < 2) {
        const a = sgn(i, 14) * Math.PI;
        const tube = sgn(i, 15) * 0.07;
        return [
          Math.sin(a) * 0.72 + tube * Math.cos(a),
          Math.cos(a) * 0.34 + tube * Math.sin(a) - 0.16,
          sgn(i, 16) * 0.2,
        ];
      }
      const t = Math.pow(rnd(i, 17), 0.6);
      const w = (1 - t * 0.78) * 0.26;
      return [sgn(i, 18) * w, -0.18 + t * 0.66, sgn(i, 19) * w];
    }

    // 05 — The Niche Guys: print, social and digital as three ruled planes
    // that interlock across one another. Ruled, not filled: three planes have
    // to be legible as three, which a solid cloud of grains never is.
    case 4: {
      // Three sheets in the air. Two lattices on each face — vertical rules
      // and horizontal rules, each grain free along one axis and quantised on
      // the other, so a rule is a continuous line of grains rather than a row
      // of dots at a crossing. The face is mostly empty between the rules:
      // that emptiness is what makes them rules.
      const g = i % 3;
      const a = (g - 1) * 0.24;
      const pick = rnd(i, 25);
      const xRaw = (rnd(i, 21) * 2 - 1) * 0.82;
      const yRaw = (rnd(i, 23) * 2 - 1) * 0.43;
      const isV = pick < 0.44;
      const isH = pick >= 0.44 && pick < 0.88;
      const lx = isV ? (Math.floor(rnd(i, 26) * 11) / 5 - 1) * 0.82 : xRaw;
      const lz = isH ? (Math.floor(rnd(i, 27) * 9) / 4 - 1) * 0.43 : yRaw;
      return [
        lx * Math.cos(a) - lz * Math.sin(a),
        lz * Math.cos(a) + lx * Math.sin(a) + (g - 1) * 0.46,
        (g - 1) * 0.5 + sgn(i, 36) * 0.008,
      ];
    }

    // 06 — Ogilvy, 360: a torus, and a second ring standing on its edge
    // inside it. The pose turns as the chapter is read.
    case 5: {
      if (i % 5 < 4) {
        const a = rnd(i, 25) * TAU;
        const b = rnd(i, 26) * TAU;
        const R = 0.66;
        const r = 0.1;
        return [
          (R + r * Math.cos(b)) * Math.cos(a),
          r * Math.sin(b) + Math.sin(a * 3) * 0.03,
          (R + r * Math.cos(b)) * Math.sin(a),
        ];
      }
      const a = rnd(i, 27) * TAU;
      return [Math.cos(a) * 0.36, Math.sin(a) * 0.36, sgn(i, 28) * 0.05];
    }

    // 07 — Tau Foods: a phone and a browser window, drawn as wireframes and
    // left hanging in the air. The interiors are almost empty on purpose: a
    // frame is an edge, and a filled frame is just a bright rectangle.
    case 6: {
      const phone = i % 4 === 0;
      const w = phone ? 0.24 : 0.66;
      const hh = phone ? 0.46 : 0.36;
      const ox = phone ? -0.34 : 0.16;
      const oy = phone ? 0.04 : 0.1;
      let lx: number;
      let ly: number;
      if (i % 23 === 0) {
        // the content inside the frame
        lx = sgn(i, 29) * w;
        ly = sgn(i, 30) * hh;
      } else {
        const edge = Math.floor(rnd(i, 31) * 4);
        const t = rnd(i, 32);
        lx = edge < 2 ? (t - 0.5) * w : (edge === 2 ? -0.5 : 0.5) * w;
        ly = edge < 2 ? (edge === 0 ? 0.5 : -0.5) * hh : (t - 0.5) * hh;
      }
      return [ox + lx, oy + ly, (phone ? 0.22 : -0.06) + sgn(i, 33) * 0.02];
    }

    // 08 — Bold Agency, now: the horizon opens out, and stays open.
    default: {
      const x = sgn(i, 34) * 1.45;
      const z = sgn(i, 35) * 0.66;
      return [
        x,
        0.2 * Math.sin(x * 2.1 + 0.4) * Math.cos(z * 1.6) + 0.07 * Math.sin(x * 4.6 + z * 2.4) - 0.06,
        z,
      ];
    }
  }
};

/** Builds one formation as a flat x, y, z buffer. */
export const buildFormation = (phase: number, n: number): Float32Array => {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    const [x, y, z] = formation(phase, i);
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
};

/**
 * The eight poses, one per chapter.
 *
 * They are cut to the shape rather than the shape to them: the grid is looked
 * down on so its discipline reads, the skyline is met at eye level, the ring
 * is seen from above the plane of its orbit so it reads as a ring and not a
 * line, and the horizon is met low and wide.
 */
export const CAMERAS: Camera[] = [
  { yaw: 0, tilt: 0.98, dist: 2.55 },
  { yaw: 0.2, tilt: 0.2, dist: 2.6 },
  { yaw: -0.06, tilt: 0.12, dist: 2.35 },
  { yaw: 0.16, tilt: 0.16, dist: 2.6 },
  { yaw: 0.3, tilt: 0.24, dist: 2.75 },
  { yaw: 0.8, tilt: 0.62, dist: 3.05 },
  { yaw: -0.32, tilt: 0.1, dist: 2.5 },
  { yaw: 0.05, tilt: 0.09, dist: 2.35 },
];

/** Per-particle stipple offsets, so the grain never lines up into a lattice. */
export const buildJitter = (n: number): Float32Array => {
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 1) {
    out[i * 2] = sgn(i, 61) * 1.5;
    out[i * 2 + 1] = sgn(i, 62) * 1.5;
  }
  return out;
};
