import { BOXES, EYES, EYE_SCALE, FIGURES, JUMP, LOGO, PIECES, REACH, SHAPES, WHEEL_SCALE, WORDS, WORDS_BOX, type Box as FigureBox, type Figure, type Kind } from './chopFigures';
import { CHOP_BONE, CHOP_LIME } from './chopLogo';

/**
 * The attract scene: the pieces of the CHOP logo, loose, remembering home.
 *
 * They drift, and gather: into a face that sings and watches the visitor, into
 * Orlando Towers, UNLOCK CHOP, the Johannesburg skyline, and the Nelson
 * Mandela Bridge with a taxi crossing it. Brushed, each piece sounds a note in
 * tune with the choir. Pressed at any moment they fly to the four dials and
 * become the vault (`gather`).
 *
 * The pieces make no sound themselves: they report what they do (`Cue`) and
 * vaultSound.ts plays it. The picture is the same with the sound off.
 */

export type Scene = 'drift' | 'words' | Figure;
/** What the pieces are doing, for the sound. `x` is 0 to 1 across the screen. */
export type Cue =
  | { is: 'scene'; scene: Scene }
  | { is: 'place' | 'touch'; kind: Kind; n: number; x: number };

const LOGO_COUNT = LOGO.length;

const SHOW: Array<{ scene: Scene; ms: number }> = [
  { scene: 'drift', ms: 1500 },
  { scene: 'face', ms: 6600 },
  { scene: 'drift', ms: 1000 },
  { scene: 'towers', ms: 7000 },
  { scene: 'drift', ms: 1000 },
  { scene: 'words', ms: 4800 },
  { scene: 'drift', ms: 1000 },
  { scene: 'skyline', ms: 7000 },
  { scene: 'drift', ms: 1000 },
  { scene: 'bridge', ms: 7600 },
  { scene: 'drift', ms: 1000 },
];
/** How the face sings when the sound is off: [when, how long, mouth open]. */
type Hum = Array<[at: number, ms: number, open: boolean]>;
const HUMS: Hum[] = [
  [[1900, 700, false], [2620, 620, false], [3260, 1500, true], [4900, 1300, false]],
  [[1900, 1100, true], [3040, 560, false], [3620, 700, false], [4360, 1700, true]],
];

/** x, y, rotation, x-scale, y-scale, ink (1 lime, -1 black), alpha: each one its own spring. */
type Seven = [number, number, number, number, number, number, number];
type Piece = {
  now: Seven; speed: Seven; scene: Scene; seed: number; delay: number;
  /** A jelly wobble on top of the springs: how big, and how fast. */
  pop: number; popSpeed: number;
  /** It has reached its place in this figure. */
  home: boolean;
  /** The pointer is on it. */
  under: boolean;
};

/** `moved` since the last frame: a piece drifting under a still mouse is mute. */
export type Pointer = { x: number; y: number; seen: boolean; moved: boolean };
type Box = { W: number; H: number; top: number; bottom: number };
/** The four dials, in screen pixels, for the pieces to become. */
export type DialPose = { x: number; y: number; angle: number; scale: number };

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
/** Repeatable randomness: the same loose, uneven swarm on every visit. */
const random = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

export type Swarm = {
  /** Which figure the pieces are making, for the words around them. */
  scene: () => Scene;
  /** `voice`: how open the singer's mouth is, or null when nobody is singing. */
  step: (now: number, dt: number, box: Box, pointer: Pointer, voice: number | null) => void;
  draw: (c: CanvasRenderingContext2D, now: number) => void;
  /** Pressed: burst away from the finger, then fly to the dials. */
  gather: (now: number, from: { x: number; y: number }, dials: () => DialPose[], bolt: number) => void;
  /** Every piece of CHOP is in its dial. */
  gathered: () => boolean;
};

export const createSwarm = (tell: (cue: Cue) => void = () => {}): Swarm => {
  const paths = Object.fromEntries(
    Object.entries(SHAPES).map(([k, v]) => [k, new Path2D(v.d)]),
  ) as Record<Kind, Path2D>;

  const pieces: Piece[] = PIECES.map((_, i) => ({
    now: [0, 0, 0, 0, 0, 0, 0], speed: [0, 0, 0, 0, 0, 0, 0],
    scene: 'drift', seed: i, delay: random(i + 50),
    pop: 0, popSpeed: 0, home: true, under: false,
  }));

  let placed = false;
  let beat = 0;
  let beatAt = 0;
  let gaze = 0;
  let blink = 1;
  let faceScale = 1;
  let faceY = 0;
  let centreX = 0;
  let dials: (() => DialPose[]) | null = null;
  let bolt = 0;
  let gatherAt = 0;
  let done = false;
  let figure = { scale: 1, y: 0 };
  /** How many pieces have landed in this figure, and rounds of the show. */
  let landed = 0;
  let round = 0;
  let hum = 0;
  let singing: { at: number; ms: number; open: boolean } | null = null;
  let mouth = 0;
  const shut = [0, 0];

  const bounce = (p: Piece, by: number) => { p.popSpeed += by; };
  /** Where piece `i` wants to be right now. */
  const wish = (p: Piece, i: number, now: number, box: Box, pointer: Pointer): Seven => {
    const { W, H } = box;
    const room = H - box.top - box.bottom;
    const cx = W / 2;
    const cy = box.top + room / 2;
    const wordScale = Math.min((W * 0.88) / WORDS_BOX.w, (room * 0.86) / WORDS_BOX.h, 1);

    if (dials) {
      if (i >= LOGO_COUNT) {
        // The repeats have done their job: out past the edge of the screen.
        const a = Math.atan2(p.now[1] - cy, p.now[0] - cx);
        const far = Math.hypot(W, H) * 0.75;
        return [cx + Math.cos(a) * far, cy + Math.sin(a) * far, p.now[2] + 40, p.now[3], p.now[4], 0, 0];
      }
      const part = LOGO[i];
      const d = dials()[part.letter];
      const [fx, fy] = part.fit ?? [1, 1];
      const ox = part.x + (part.kind === 'bowl' ? bolt : 0);
      const cos = Math.cos(d.angle * RAD);
      const sin = Math.sin(d.angle * RAD);
      return [
        d.x + (ox * cos - part.y * sin) * d.scale, d.y + (ox * sin + part.y * cos) * d.scale,
        d.angle + (part.r ?? 0), d.scale * fx, d.scale * fy, 0, 1,
      ];
    }

    const t = now / 1000;
    if (p.scene === 'drift') {
      // Spread evenly by the golden angle, then set loose on slow, unequal
      // orbits so no two ever move together.
      const ring = Math.sqrt((i + 0.6) / PIECES.length);
      const a = i * 2.39996 + t * 0.09;
      const w = 0.35 + random(i) * 0.5;
      let x = cx + Math.cos(a) * ring * W * 0.45 + Math.sin(t * w + i) * W * 0.04;
      let y = cy + Math.sin(a) * ring * room * 0.5 + Math.cos(t * w * 1.2 + i * 2) * room * 0.06;
      if (pointer.seen) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const away = Math.hypot(dx, dy) || 1;
        const push = Math.max(0, 1 - away / 230) ** 2 * 170;
        x += (dx / away) * push;
        y += (dy / away) * push;
      }
      const s = Math.max(wordScale, 0.34) * (0.6 + random(i + 9) * 0.42);
      return [x, y, random(i + 20) * 360 + t * (random(i + 30) - 0.5) * 80, s, s, 0, 1];
    }

    if (p.scene === 'words') {
      const q = WORDS[i];
      if (!q) return [cx, cy, p.now[2], 0, 0, 0, 0];
      const s = wordScale * (q.s ?? 1);
      const lift = Math.sin(t * 1.6 + q.x * 0.004) * 4 * wordScale;
      return [cx + q.x * wordScale, cy + q.y * wordScale + lift, q.r ?? 0, s, s * (q.sy ?? 1), 0, 1];
    }

    const q = FIGURES[p.scene][i];
    if (!q) return [cx, cy, 0, 0, 0, 0, 0];
    const f = figure.scale;
    let { x, y } = q;
    let r = q.r ?? 0;
    let s = q.s ?? 1;
    let sx = q.w ?? 1;
    let sy = (q.sy ?? 1) * (q.h ?? 1);
    let tilt = 0;
    const spin = (px: number, py: number, deg: number) => {
      const c = Math.cos(deg * RAD);
      const n = Math.sin(deg * RAD);
      [x, y] = [px + (x - px) * c - (y - py) * n, py + (x - px) * n + (y - py) * c];
      r += deg;
    };
    /** Two halves of a C as one disc about (px, py). */
    const disc = (px: number, py: number, deg: number, size: number) => {
      const m = SHAPES[q.kind];
      x = px + m.x * size;
      y = py + m.y * size;
      r = 0;
      s = size;
      spin(px, py, deg);
    };

    if (p.scene === 'face') {
      tilt = Math.sin(t * 0.75) * 2.4;
      if (q.eye !== undefined) {
        // The mouth of each C is where the eye is looking.
        disc(EYES[q.eye].x, EYES[q.eye].y, gaze / RAD, EYE_SCALE);
      } else if (q.part === 'grin') {
        // The flat of the grin stays put; the jaw drops with the voice.
        sy = 0.86 + mouth * 0.3;
        y += Math.sin(t * 1.3) * 3 + mouth * 9;
      } else if (q.part === 'top') {
        // Brows and hair ride up together now and then: interested.
        y -= Math.max(0, Math.sin(t * 1.15)) ** 6 * 9 + mouth * 6;
      }
    } else {
      const since = (now - beatAt) / 1000;
      // The sun is still coming up when everything else has arrived.
      if (q.part === 'sun') y += 100 * s * Math.exp(-Math.max(0, since - 1.2) * 0.7);
      // Down off the bridge, caught, and drawn back up; then again.
      const fall = Math.max(0, since - 2.2) % 3.6;
      const drop = 40 + 250 * Math.sin(Math.min(1, fall / 2.6) * Math.PI) ** 1.4;
      if (q.part === 'jumper') y = JUMP + drop;
      if (q.part === 'cord') { y = JUMP + drop / 2; sy = drop / 95; }
      if (q.part === 'taxi' || q.part === 'wheel') {
        const road = -470 + 118 * Math.max(0, since - 0.9);
        if (q.part === 'wheel') disc(q.x, q.y, road * 0.5, WHEEL_SCALE);
        else y += Math.sin(since * 9) * 1.1;
        x += road;
      }
    }
    const cos = Math.cos(tilt * RAD);
    const sin = Math.sin(tilt * RAD);
    return [
      cx + (x * cos - y * sin) * f, figure.y + (x * sin + y * cos) * f, r + tilt, s * f * sx, s * f * sy,
      q.ink === 'lime' ? 1 : q.ink ? -1 : 0, 1,
    ];
  };

  /** The pointer has just arrived on a piece: it bounces, and answers. */
  const touched = (p: Piece, i: number, now: number, W: number, H: number) => {
    const kind = PIECES[i];
    const x = p.now[0] / W;
    bounce(p, 3);
    const place = p.scene === 'drift' || p.scene === 'words' ? null : FIGURES[p.scene][i];
    // An eye that is touched closes for a moment, and the note still sounds.
    if (place?.eye !== undefined) shut[place.eye] = now + 900;
    // Left to right is low to high, and higher up the screen is higher still.
    tell({ is: 'touch', kind: place?.voice ?? kind, x, n: Math.round(x * 7 + (1 - p.now[1] / H) * 3) });
  };

  return {
    scene: () => SHOW[beat].scene,

    step: (now, dt, box, pointer, voice) => {
      const room = box.H - box.top - box.bottom;
      centreX = box.W / 2;
      const stand = (b: FigureBox) => {
        const scale = Math.min((box.W * 0.88) / b.w, room / b.h);
        return { scale, y: box.top + room / 2 + b.lift * scale };
      };
      const showing = SHOW[beat].scene;
      if (showing !== 'drift' && showing !== 'words') figure = stand(BOXES[showing]);
      const face = stand(BOXES.face);
      faceScale = face.scale;
      faceY = face.y;

      if (!placed) {
        // The first frame: small, unlit, and already on the move.
        placed = true;
        beatAt = now;
        pieces.forEach((p, i) => {
          const w = wish(p, i, now, box, pointer);
          p.now = [mix(box.W / 2, w[0], 0.55), mix(faceY, w[1], 0.55), w[2] - 70, 0, 0, 0, 0];
        });
      }
      if (!dials && now - beatAt > SHOW[beat].ms) {
        beat = (beat + 1) % SHOW.length;
        beatAt = now;
        landed = hum = 0;
        if (beat === 0) round += 1;
        tell({ is: 'scene', scene: SHOW[beat].scene });
      }
      const since = now - beatAt;
      const scene = SHOW[beat].scene;

      const next = HUMS[round % HUMS.length][hum];
      if (!dials && scene === 'face' && next && since > next[0]) {
        const [, ms, open] = next;
        singing = { at: now, ms, open };
        hum += 1;
      }
      const sung = singing ? (now - singing.at) / singing.ms : 1;
      const open = voice ?? (sung < 1 && singing ? Math.sin(sung * Math.PI) ** 0.7 * (singing.open ? 1 : 0.3) : 0);
      mouth += (open - mouth) * (1 - Math.exp(-dt / 90));

      // Eyes on the visitor; without a mouse, they look around by themselves.
      const look = pointer.seen
        ? Math.atan2(pointer.y - (faceY + EYES[0].y * faceScale), pointer.x - centreX)
        : Math.sin(now / 900) * 1.1 + (Math.sin(now / 2300) > 0 ? 0 : Math.PI);
      const turn = Math.atan2(Math.sin(look - gaze), Math.cos(look - gaze));
      gaze += turn * (1 - Math.exp(-dt / 150));
      const wink = (now % 2900) / 130;
      blink = wink < 2 ? Math.max(0.08, Math.abs(wink - 1)) : 1;

      const s = dt / 1000;
      let settled = true;
      pieces.forEach((p, i) => {
        // Pieces leave and arrive one after another, never as a block.
        if (now - beatAt > p.delay * 520 && p.scene !== scene) {
          p.scene = scene;
          p.home = scene === 'drift';
        }
        const to = wish(p, i, now, box, pointer);
        // The short way round.
        to[2] += Math.round((p.now[2] - to[2]) / 360) * 360;
        const waiting = dials && now - gatherAt < 90 + p.delay * 130;
        const pull = waiting ? 1.5 : dials ? 8.5 : p.scene === 'drift' ? 3 : 4.6;
        const e = Math.exp(-pull * s);
        for (let k = 0; k < 7; k++) {
          const x = p.now[k] - to[k];
          const j = p.speed[k] + pull * x;
          p.now[k] = to[k] + (x + j * s) * e;
          p.speed[k] = (p.speed[k] - pull * j * s) * e;
        }

        // The first moment it is all but in place, it clicks in.
        const off = Math.abs(p.now[0] - to[0]) + Math.abs(p.now[1] - to[1]);
        if (!p.home && off < 14 && to[6] && !waiting) {
          p.home = true;
          tell({ is: 'place', kind: PIECES[i], x: p.now[0] / box.W, n: Math.floor(landed * 0.28) });
          landed += 1;
          if (!dials) bounce(p, 0.9);
        }

        // Underneath the pointer? While they drift, coming close is enough.
        if (!dials && pointer.seen && p.now[6] > 0.5) {
          const dx = pointer.x - p.now[0];
          const dy = pointer.y - p.now[1];
          const c = Math.cos(p.now[2] * RAD);
          const n = Math.sin(p.now[2] * RAD);
          const pad = p.scene === 'drift' ? 40 : 5;
          const [hw, hh] = REACH[PIECES[i]];
          const under = Math.abs(dx * c + dy * n) < hw * Math.abs(p.now[3]) + pad && Math.abs(dy * c - dx * n) < hh * Math.abs(p.now[4]) + pad;
          if (under && !p.under && pointer.moved) touched(p, i, now, box.W, box.H);
          p.under = under;
        } else p.under = false;

        // Jelly: a loose spring, stepped finely enough never to blow up.
        for (let left = s; left > 0; left -= 0.008) {
          const h = Math.min(left, 0.008);
          p.popSpeed += (-420 * p.pop - 13 * p.popSpeed) * h;
          p.pop += p.popSpeed * h;
        }
        if (dials) { p.pop *= Math.exp(-9 * s); if (Math.abs(p.pop) < 0.002 && Math.abs(p.popSpeed) < 0.05) p.pop = p.popSpeed = 0; else if (i < LOGO_COUNT) settled = false; }
        if (i < LOGO_COUNT && (Math.abs(p.now[0] - to[0]) + Math.abs(p.now[1] - to[1]) > 0.12 || Math.abs(p.now[2] - to[2]) > 0.06)) settled = false;
      });
      pointer.moved = false;
      if (dials && settled) done = true;
    },

    draw: (c, now) => {
      const paint = (layer: number) => pieces.forEach((p, i) => {
        const [x, y, r, sx, sy, ink, alpha] = p.now;
        const q = dials || p.scene === 'drift' || p.scene === 'words' ? null : FIGURES[p.scene][i];
        if (alpha < 0.01 || (q?.back ? 0 : q?.ink ? 2 : 1) !== layer) return;
        const kind = PIECES[i];
        const m = SHAPES[kind];
        c.save();
        // Still below the horizon, the sun is out of sight.
        const horizon = q?.part === 'sun' && p.scene !== 'drift' && p.scene !== 'words' ? BOXES[p.scene].horizon : undefined;
        if (horizon !== undefined) {
          c.beginPath();
          c.rect(-1e4, -1e4, 2e4, 1e4 + figure.y + horizon * figure.scale);
          c.clip();
        }
        const eye = !dials && p.scene === 'face' ? FIGURES.face[i]?.eye : undefined;
        const lid = eye === undefined ? 1 : now < shut[eye] ? 0.12 : now - beatAt > 1800 ? blink : 1;
        if (eye !== undefined && lid < 1) {
          const ey = faceY + EYES[eye].y * faceScale;
          c.translate(0, ey);
          c.scale(1, lid);
          c.translate(0, -ey);
        }
        c.translate(x, y);
        c.rotate((r + p.pop * 24) * RAD);
        c.scale(sx * (1 + p.pop), sy * (1 + p.pop));
        c.translate(-m.x, -m.y);
        c.globalAlpha = Math.min(1, alpha);
        c.fillStyle = `rgb(${CHOP_BONE.map((b, k) => Math.round(ink < 0 ? mix(b, 0, Math.min(1, -ink)) : mix(b, CHOP_LIME[k], Math.min(1, ink)))).join(',')})`;
        c.fill(paths[kind]);
        c.restore();
      });
      paint(0);
      paint(1);
      paint(2);
    },

    gather: (now, from, poses, gap) => {
      if (dials) return;
      dials = poses;
      bolt = gap;
      gatherAt = now;
      landed = 0;
      pieces.forEach((p, i) => {
        p.home = i >= LOGO_COUNT;
        const a = Math.atan2(p.now[1] - from.y, p.now[0] - from.x) + (random(i) - 0.5) * 0.5;
        const kick = 260 + random(i + 3) * 300;
        p.speed[0] += Math.cos(a) * kick;
        p.speed[1] += Math.sin(a) * kick;
        p.speed[2] += (random(i + 7) - 0.5) * TAU * 60;
      });
    },

    gathered: () => done,
  };
};

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
