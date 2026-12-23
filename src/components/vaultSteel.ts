/**
 * The steel of the vault: every sound the mechanism makes.
 *
 * Nothing here is a beep. Each part is worked out as it would happen: a piece
 * of metal is struck by another (a contact lasting a fraction of a
 * millisecond, with a little grit in it), and the struck part rings in its own
 * set of resonances, high ones dying first. Small hard contacts make the
 * clicks; long, heavy ones the bolts and the door.
 *
 * It follows a real combination lock. Turning, a pawl rides over the teeth;
 * every mark is a heavier tooth; every notch the drive pin picks up a wheel.
 * When a letter is home its gate comes round and the fence drops in. After
 * the last, the bolt slides, the boltwork withdraws and the door swings.
 *
 * Several takes of every sound are made once, when the sound is switched on,
 * and no two in a row are the same.
 */
export type Steel = {
  /** The dial went from one angle to another, in degrees, in `dt` ms. */
  wind: (from: number, to: number, near: number, dt: number, pan: number) => void;
  /** The four dials coming to rest in the door. */
  seat: () => void;
  /** The wrong dial: it gives a hair, and holds. */
  refuse: () => void;
  /** Letter `i` home: the fence drops into its gate. */
  gate: (i: number, pan: number) => void;
  /** The P's bolt sliding for `slide` seconds, then the works running on. */
  bolt: (slide: number, run: number) => void;
  /** The heavy bolts drawing back, one after another. */
  release: () => void;
  /** The door, swinging. */
  door: () => void;
  /** The visitor's hand on the handle. */
  grip: () => void;
};

/** One contact: when, how hard, how long the two parts touch, how rough. */
type Hit = { at: number; force: number; ms: number; grit?: number };
/** One resonance: frequency, seconds to fall away, loudness. */
type Mode = [number, number, number];

/** Degrees between teeth. Three to a mark, nine to a notch. */
const TOOTH = 5;

const between = (a: number, b: number) => a + Math.random() * (b - a);

/** Strike a part and record how it rings. */
const ring = (rate: number, seconds: number, hits: Hit[], modes: Mode[]) => {
  const n = Math.round(rate * seconds);
  const push = new Float32Array(n);
  hits.forEach(({ at, force, ms, grit = 0.35 }) => {
    const from = Math.round(at * rate);
    const long = Math.max(3, Math.round((ms / 1000) * rate));
    for (let i = 0; i < long && from + i < n; i++) {
      const press = Math.sin(((i + 0.5) / long) * Math.PI);
      push[from + i] += (force * press * (1 + (Math.random() * 2 - 1) * grit * 2) * Math.PI) / (2 * long);
    }
  });
  const out = new Float32Array(n);
  modes.forEach(([f, fall, level]) => {
    if (f > rate * 0.45) return;
    const w = (2 * Math.PI * f) / rate;
    const r = Math.exp(-6.91 / (fall * rate));
    const a = 2 * r * Math.cos(w);
    const b = r * r;
    const g = level * Math.sin(w);
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < n; i++) {
      // The faintest push keeps a dying resonance out of denormal numbers.
      const y = a * y1 - b * y2 + g * push[i] + 1e-20;
      out[i] += y;
      y2 = y1;
      y1 = y;
    }
  });
  // Even loudness from take to take, and nothing left at the cut.
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const tail = Math.round(rate * Math.min(0.03, seconds * 0.2));
  for (let i = 0; i < n; i++) out[i] *= (1 / (peak || 1)) * Math.min(1, (n - i) / tail);
  return out;
};

/** No two castings are quite alike. */
const cast = (modes: Mode[], spread: number): Mode[] =>
  modes.map(([f, fall, level]) => [f * between(1 - spread, 1 + spread), fall * between(0.85, 1.15), level * between(0.7, 1.3)]);

const PAWL: Mode[] = [
  [340, 0.05, 0.3], [610, 0.045, 0.32], [1480, 0.04, 0.55], [2390, 0.045, 0.8], [3720, 0.035, 0.75],
  [5260, 0.028, 0.5], [7340, 0.02, 0.32], [9850, 0.014, 0.18],
];
const TOOTH_HEAVY: Mode[] = [
  [168, 0.09, 0.6], [292, 0.08, 0.5], [655, 0.07, 0.55], [1120, 0.08, 0.6], [1890, 0.09, 0.55],
  [2870, 0.07, 0.45], [4410, 0.045, 0.3], [6900, 0.025, 0.15],
];
const PIN: Mode[] = [
  [112, 0.14, 0.9], [187, 0.13, 0.7], [334, 0.12, 0.6], [590, 0.1, 0.5], [960, 0.11, 0.4],
  [1640, 0.12, 0.3], [2750, 0.08, 0.2], [4300, 0.04, 0.1],
];
/** The door itself. Its two lowest notes are the song's own G and D. */
const DOOR: Mode[] = [
  [49.8, 0.9, 0.9], [99.6, 0.75, 0.8], [149.2, 0.6, 0.45], [233, 0.42, 0.4], [371, 0.36, 0.34], [548, 0.4, 0.26],
  [823, 0.46, 0.2], [1190, 0.5, 0.15], [1730, 0.42, 0.11], [2480, 0.3, 0.08], [3610, 0.18, 0.06], [5200, 0.09, 0.04],
];

export const createSteel = (ctx: AudioContext, to: AudioNode, hall: AudioNode, noise: AudioBuffer): Steel => {
  const rate = ctx.sampleRate;
  const buffer = (data: Float32Array) => {
    const b = ctx.createBuffer(1, data.length, rate);
    b.getChannelData(0).set(data);
    return b;
  };
  const takes = (n: number, make: (i: number) => Float32Array) => {
    const all = Array.from({ length: n }, (_, i) => buffer(make(i)));
    let last = -1;
    return () => {
      last = (last + 1 + Math.floor(Math.random() * (n - 1))) % n;
      return all[last];
    };
  };

  // The pawl is lifted by the tooth, then its spring snaps it down behind it.
  const pawl = takes(12, () => ring(rate, 0.09, [
    { at: 0.0005, force: between(0.16, 0.3), ms: 0.14 },
    { at: between(0.006, 0.0095), force: 1, ms: between(0.1, 0.16), grit: 0.6 },
  ], cast(PAWL, 0.035)));
  const heavy = takes(8, () => ring(rate, 0.16, [
    { at: 0.0005, force: 0.3, ms: 0.2 },
    { at: between(0.009, 0.013), force: 1, ms: between(0.22, 0.34), grit: 0.5 },
    { at: between(0.028, 0.036), force: 0.13, ms: 0.2 },
  ], cast(TOOTH_HEAVY, 0.03)));
  const pin = takes(6, () => ring(rate, 0.26, [
    { at: 0.0005, force: 1, ms: between(0.5, 0.75), grit: 0.4 },
    { at: between(0.017, 0.024), force: 0.32, ms: 0.35 },
  ], cast(PIN, 0.03)));
  // The fence is let go, falls, lands in the gate and settles.
  const fence = Array.from({ length: 4 }, (_, i) => buffer(ring(rate, 1.3, [
    { at: 0.0005, force: 0.1, ms: 0.12 },
    { at: 0.034, force: 1, ms: 0.75 - i * 0.04, grit: 0.7 },
    { at: 0.037, force: 0.3, ms: 0.16, grit: 0.9 },
    { at: 0.098 + i * 0.006, force: 0.24, ms: 0.5 },
    { at: 0.139 + i * 0.008, force: 0.08, ms: 0.3 },
  ], cast(DOOR, 0.006))));
  const thud = takes(5, () => ring(rate, 1.1, [
    { at: 0.0005, force: 1, ms: between(0.9, 1.3), grit: 0.8 },
    { at: between(0.03, 0.045), force: 0.3, ms: 0.5 },
  ], cast(DOOR, 0.02)));

  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(to);
  const far = ctx.createGain();
  far.gain.value = 0.13;
  out.connect(far).connect(hall);
  // The inside of the door: a small steel box, gone in a quarter of a second.
  const box = ctx.createBuffer(2, Math.round(rate * 0.28), rate);
  for (let side = 0; side < 2; side++) {
    const d = box.getChannelData(side);
    let soft = 0;
    for (let i = 0; i < d.length; i++) {
      const k = i / d.length;
      soft += (Math.random() * 2 - 1 - soft) * (0.75 - 0.5 * k);
      d[i] = soft * Math.exp(-6 * k) * (1 - k) * (i < rate * 0.0025 ? 0 : 1);
    }
  }
  const inside = ctx.createConvolver();
  inside.buffer = box;
  const boxed = ctx.createGain();
  boxed.gain.value = 0.22;
  out.connect(inside).connect(boxed).connect(to);

  const strike = (b: AudioBuffer, at: number, level: number, pan = 0, speed = 1, dark = 16000) => {
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = speed * between(0.985, 1.015);
    const g = ctx.createGain();
    g.gain.value = level;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    // Struck softer, metal is also duller.
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(dark, rate * 0.45);
    f.Q.value = 0.5;
    s.connect(f).connect(g).connect(p).connect(out);
    s.start(at);
  };

  /** Metal sliding on oiled metal: noise in the resonances of the plate. */
  const slide = (at: number, long: number, level: number, low: number, high: number, top = 0.5) => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + long * top);
    g.gain.linearRampToValueAtTime(0, at + long);
    [[low, 2.2, 1], [low * 2.63, 5, 0.55], [high, 7, 0.22]].forEach(([f, q, l]) => {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.Q.value = q;
      b.frequency.setValueAtTime(f * 0.86, at);
      b.frequency.linearRampToValueAtTime(f * 1.1, at + long);
      const v = ctx.createGain();
      v.gain.value = l;
      s.connect(b).connect(v).connect(g);
    });
    g.connect(out);
    s.start(at, Math.random() * 3);
    s.stop(at + long + 0.02);
  };

  // The spindle in its bearing: only there while something turns.
  const spindle = ctx.createGain();
  spindle.gain.value = 0;
  spindle.connect(out);
  const oil = ctx.createBufferSource();
  oil.buffer = noise;
  oil.loop = true;
  [[210, 1.6, 0.8], [760, 6, 0.4], [2150, 9, 0.12]].forEach(([f, q, l]) => {
    const b = ctx.createBiquadFilter();
    b.type = 'bandpass';
    b.frequency.value = f;
    b.Q.value = q;
    const v = ctx.createGain();
    v.gain.value = l;
    oil.connect(b).connect(v).connect(spindle);
  });
  oil.start();

  const now = () => ctx.currentTime + 0.004;

  return {
    wind: (from, to, near, dt, pan) => {
      const at = now();
      const way = to > from ? 1 : -1;
      const speed = Math.min(1, Math.abs(to - from) / Math.max(1, dt) / 0.36);
      spindle.gain.cancelScheduledValues(at);
      spindle.gain.setTargetAtTime(0.02 + speed * 0.09, at, 0.03);
      spindle.gain.setTargetAtTime(0, at + 0.05, 0.05);
      const first = way > 0 ? Math.floor(from / TOOTH) + 1 : Math.ceil(from / TOOTH) - 1;
      const last = way > 0 ? Math.floor(to / TOOTH) : Math.ceil(to / TOOTH);
      const count = (last - first) * way + 1;
      // Past a dozen in one frame the ear hears a whirr; no need for them all.
      const skip = Math.max(1, Math.ceil(count / 8));
      for (let k = 0; k < count; k += skip) {
        const tooth = first + k * way;
        // Where in the frame the tooth went by, so the rhythm is the hand's.
        const when = at + (((tooth * TOOTH - from) / (to - from)) * Math.min(dt, 34)) / 1000;
        const force = 1.15 + speed * 0.45;
        const back = way > 0 ? 1 : 0.93;
        if (tooth % 9 === 0) {
          strike(pin(), when, 0.4 * force, pan, back);
          strike(heavy(), when + 0.002, 0.24 * force, pan, back);
        } else if (tooth % 3 === 0) strike(heavy(), when, 0.32 * force, pan, back, 9000 + speed * 6000);
        else strike(pawl(), when, 0.2 * force * between(0.8, 1.1), pan, back, 7000 + speed * 8000);
        // Listen closely: the nearer the letter is to home, the more of the
        // wheel's weight can be heard behind each tooth.
        if (near > 0.6) strike(pin(), when + 0.003, 0.42 * ((near - 0.6) / 0.4) ** 2, pan, 0.84, 1400);
      }
    },

    seat: () => {
      const at = now();
      [-0.45, -0.15, 0.15, 0.45].forEach((pan, i) => {
        strike(heavy(), at + i * 0.085, 0.26, pan, 0.94);
        strike(pin(), at + i * 0.085 + 0.004, 0.24, pan, 0.9);
      });
      strike(thud(), at + 0.36, 0.26, 0, 0.95, 1800);
    },

    refuse: () => {
      const at = now();
      strike(pin(), at, 0.34, 0, 0.88, 2600);
      strike(pin(), at + 0.085, 0.24, 0, 0.82, 1900);
      strike(heavy(), at + 0.092, 0.1, 0, 0.8, 3000);
    },

    gate: (i, pan) => {
      const at = now();
      strike(fence[i], at, 0.62 + i * 0.04, pan, 1 - i * 0.02);
      strike(pin(), at + 0.034, 0.3, pan, 0.8);
    },

    bolt: (long, run) => {
      const at = now();
      slide(at, long, 0.5, 260, 2300, 0.55);
      // The bolt chatters in its guides, most where it moves fastest.
      for (let t = 0.03; t < long - 0.03; t += between(0.018, 0.04)) {
        const k = Math.sin((t / long) * Math.PI);
        strike(pawl(), at + t, 0.07 * k * between(0.5, 1.2), between(-0.05, 0.3), 0.7, 6000);
      }
      strike(thud(), at + long, 0.8, 0.12);
      strike(fence[3], at + long - 0.03, 0.4, 0.12, 0.92);
      // The letters draw together on a geared wheel that spins up and settles.
      const teeth = 22;
      for (let k = 1; k <= teeth; k++) {
        const x = k / teeth;
        const t = x < 0.5 ? Math.cbrt(x / 4) : 1 - Math.cbrt((1 - x) * 2) / 2;
        const when = at + long + t * run;
        const calm = Math.sin(Math.min(1, x + 0.15) * Math.PI * 0.8);
        if (k === teeth) { strike(pin(), when, 0.42, 0, 0.8); strike(heavy(), when, 0.26); }
        else strike(k % 4 ? pawl() : heavy(), when, (k % 4 ? 0.13 : 0.2) * (0.6 + calm * 0.4), (x - 0.5) * 0.5, 0.86);
      }
      slide(at + long + run * 0.15, run * 0.7, 0.13, 190, 1500);
    },

    release: () => {
      const at = now();
      // Top, bottom, left, right: never exactly even, as heavy things are not.
      [[0, 0.62, -0.3], [0.105, 0.55, 0.35], [0.195, 0.6, -0.1], [0.305, 0.85, 0.1]].forEach(([late, level, pan], i) => {
        slide(at + late, 0.09, 0.3, 300 - i * 25, 2000);
        strike(thud(), at + late + 0.07, level, pan, 1.04 - i * 0.05, 9000 - i * 1200);
      });
    },

    door: () => {
      const at = now();
      // Tons, on good hinges: more felt than heard, and the air it moves.
      strike(thud(), at, 0.4, 0, 0.72, 700);
      slide(at + 0.05, 2.6, 0.42, 62, 340, 0.3);
      slide(at + 0.2, 2.2, 0.1, 420, 1900, 0.35);
      for (let t = 0.12, gap = 0.05; t < 1.7; t += gap, gap *= 1.13) {
        strike(pin(), at + t, 0.07 * (1 - t / 1.8), Math.sin(t * 2) * 0.3, 0.55, 700);
      }
    },

    grip: () => {
      const at = now();
      strike(heavy(), at, 0.24, 0, 0.9);
      strike(thud(), at + 0.045, 0.42, 0, 0.86, 2400);
    },
  };
};
