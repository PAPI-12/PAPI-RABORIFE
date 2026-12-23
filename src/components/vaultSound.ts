import type { Kind } from './chopFigures';
import type { Cue, Scene } from './chopSwarm';
import { createSteel, type Steel } from './vaultSteel';

/**
 * The sound of CHOP: one quiet song, and the visitor's hand conducting it.
 * An original piece, synthesised as it plays; no recordings, no audio files.
 *
 * The song: G minor, 74 to the minute, no drums. One person in a large place.
 * A harp that leaves most of the bar empty; a near-whispered voice, close by,
 * sighing downward in short lines that nobody answers but its own echo. The
 * bass walks down and never quite gets home. The others (a cello, two low
 * voices, a pair of strings) stay far off unless the hand goes to find them.
 * Wind and a distant city behind it.
 *
 * At the vault there are two things only: this song, and the steel of the
 * mechanism (vaultSteel.ts), which answers the hand at once and not on the beat.
 *
 * The hand (`conduct`):
 * - Height is pitch. The harp climbs and comes down with the pointer.
 * - Left to right is alone to everyone. Far left, one harp close by; further
 *   right the voices, cello and strings come in, and the room opens. Low
 *   brings out the cello, high the strings.
 * - Speed is flow. Still, the harp leaves gaps; moving, it runs.
 * - Stop, and the voice sings the shape just drawn, starting on the beat.
 * - Leave it alone, or have no mouse, and the song plays itself.
 *
 * Why it always makes sense: the hand never makes a sound directly. It only
 * steers players who keep to the beat (every note falls on a sixteenth) and to
 * the chord (every pitch is drawn from the one sounding then). Pieces that are
 * touched join in by the same two rules.
 *
 * Silent until switched on. The AudioContext is only ever created or resumed
 * from a press, which is what browsers require, and rests in a hidden tab.
 */
export type VaultSound = {
  setEnabled: (on: boolean) => void;
  /** Something the loose pieces did. */
  play: (cue: Cue) => void;
  /** Every frame: where the pointer is, 0 to 1 from bottom left, or null. */
  conduct: (hand: { x: number; y: number } | null, dt: number) => void;
  /** How far open the lead voice's mouth is now, 0 to 1. */
  mouth: () => number;
  /** Pressed: the pieces let go. */
  burst: () => void;
  /** The dials are ready to be turned. */
  ready: () => void;
  /**
   * Dial `i` turned from one angle to another, in degrees, in `dt` ms. `near`
   * runs 0 to 1 as the letter comes upright.
   */
  wind: (i: number, from: number, to: number, near: number, dt: number) => void;
  /** Reaching for a letter out of turn. */
  no: () => void;
  /** Letter `i` home: its gate falls, and one more player is heard. */
  land: (i: number) => void;
  /** The bolt of the P sliding for `slide` seconds, the works running on for `run`. */
  bolt: (slide: number, run: number) => void;
  /** The O turning lime. */
  unlock: () => void;
  /** The colour sweeping out and the homepage opening. */
  open: () => void;
  dispose: () => void;
};

const LEVEL = 0.74;
/** B flat below middle C, a shade sharp of concert pitch, for warmth. */
const HOME = 236.8;
/** A sixteenth at 74 bpm: slower than a resting heart. */
const STEP = 60 / 74 / 4;
const STEPS = 16;
/**
 * The chords, in semitones above B flat: `bass` for the cello, `parts` for
 * voices and strings, `scale` for everything played or sung over them.
 */
type Chord = { bass: number; parts: number[]; scale: number[] };
const Gm: Chord = { bass: -15, parts: [-8, 0, 4, 11], scale: [0, 2, 4, 7, 9] };
const GmF: Chord = { bass: -17, parts: [-8, -3, 0, 4], scale: [0, 2, 4, 7, 9] };
const Eb: Chord = { bass: -19, parts: [-7, -3, 0, 4], scale: [0, 4, 5, 7, 9] };
const Dm: Chord = { bass: -20, parts: [-5, -1, 4, 7], scale: [-1, 2, 4, 7, 9] };
const Cm: Chord = { bass: -22, parts: [-7, -3, 0, 4], scale: [0, 2, 4, 5, 9] };
/**
 * The song: two verses and a chorus, one chord to a bar, with the voice's line
 * over each as [sixteenth, semitones above B flat, sixteenths held]. Nearly
 * every line falls, and many bars are left empty.
 */
const SONG: Array<[Chord, Array<[number, number, number]>]> = [
  [Gm, [[4, 16, 3], [7, 14, 7]]],
  [GmF, []],
  [Eb, [[4, 12, 3], [7, 9, 8]]],
  [Dm, [[4, 9, 3], [7, 7, 8]]],
  [Gm, [[4, 16, 3], [7, 19, 3], [10, 16, 6]]],
  [GmF, []],
  [Cm, [[4, 14, 3], [7, 12, 3], [10, 9, 6]]],
  [Dm, []],
  [Eb, [[0, 19, 5], [5, 16, 3], [8, 12, 7]]],
  [Dm, [[2, 16, 4], [6, 14, 3], [9, 11, 7]]],
  [Cm, [[2, 17, 4], [6, 16, 3], [9, 14, 7]]],
  [Gm, []],
  [Eb, [[0, 19, 4], [4, 17, 3], [7, 16, 9]]],
  [Dm, [[2, 14, 3], [5, 11, 10]]],
  [Gm, [[4, 12, 3], [7, 9, 10]]],
  [Gm, []],
];
/** Where the unlocking comes to rest: warm, but still asking. */
const REST = 12;
/** The harp's hand: how far each sixteenth sits above where the pointer is.
    It falls, catches itself, and falls again. */
const HARP = [5, 6, 4, 5, 3, 4, 2, 3, 4, 5, 3, 4, 2, 3, 1, 2];
/** The sixteenths it keeps when everything is still. */
const STILL = [0, 6, 10];

type Part = 'cello' | 'voices' | 'strings';
const PARTS: Part[] = ['cello', 'voices', 'strings'];
/** How full the song is under each picture, when nobody is conducting. */
const FULL: Record<Exclude<Scene, 'drift'>, number> = { face: 0, towers: 0.22, words: 0.28, skyline: 0.44, bridge: 0.56 };
/** Who each letter brings in: C the cello, H the voices, O the strings. P is
    the high voice. */
const JOINS: Array<Part | null> = ['cello', 'voices', 'strings', null];
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
/** 0 below `from`, 1 above `to`, and smooth in between. */
const ease = (v: number, from: number, to: number) => { const k = clamp((v - from) / (to - from)); return k * k * (3 - 2 * k); };
const hz = (semitones: number) => HOME * 2 ** (semitones / 12);

type Vowel = 'm' | 'u' | 'o' | 'a';
/** The first three resonances of an adult mouth, in Hz. */
const FORMANTS: Record<Vowel, [number, number, number]> = {
  m: [250, 900, 2100], u: [320, 760, 2250], o: [460, 820, 2400], a: [680, 1100, 2500],
};

const vary = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

type Place = { at: number; pan?: number; room?: number };

export const createVaultSound = (makeContext: () => AudioContext = () => new AudioContext()): VaultSound => {
  let ctx: AudioContext | null = null;
  let master: GainNode;
  let dry: GainNode;
  let hall: GainNode;
  let steel: Steel;
  /** Wind and city. They hold back at the vault, so the steel can be heard. */
  let outside: GainNode;
  /** The surroundings and the choir, apart from what the visitor plays. */
  let bed: GainNode;
  let noise: AudioBuffer;
  const plucked = new Map<number, AudioBuffer>();
  let enabled = false;
  let opened = false;
  let bus: Record<Part, GainNode>;
  let answer: GainNode;
  /** When each part's present note runs out. */
  const until: Record<Part, number> = { cello: 0, voices: 0, strings: 0 };
  const joined: Array<Part | null> = [];
  let sung = false;

  /* The hand, eased; `energy` rises with speed and falls away in stillness. */
  const hand = { x: 0.1, y: 0.5, energy: 0, seen: false, still: 1e9, lastX: 0, lastY: 0 };
  let full = FULL.face;
  let drawn: Array<{ y: number; t: number }> = [];
  let clockMs = 0;
  /** Where the harp's hand is on the strings; it walks, it does not jump. */
  let centre = 1;
  /** The line the visitor drew, waiting for the beat, and what follows it. */
  let line: number[] | null = null;
  let restUntil = 0;
  let mouths: Array<{ at: number; end: number; open: number }> = [];
  let taken = { at: 0, count: 0 };
  let atDials = false;
  let timer = 0;
  let step = 0;
  let nextStep = 0;
  let bar = 0;
  let playing = true;
  /** The next free moment for a landing, so a crowd becomes a slow run. */
  let slot = 0;
  const chordNow = () => SONG[bar][0];
  const barOf = (count: number) => Math.floor(count / STEPS) % SONG.length;

  /**
   * Updated 375 times a second and not 48 000. Nobody can hear it on a moving
   * mouth or a bow, and a phone can carry the whole orchestra.
   */
  const slowly = (p: AudioParam) => { try { p.automationRate = 'k-rate'; } catch { /* the full rate, then */ } };
  const filter = (type: BiquadFilterType, frequency: number, q = 0.7) => {
    const f = ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    slowly(f.frequency);
    return f;
  };
  const gain = (value: number) => {
    const g = ctx!.createGain();
    g.gain.value = value;
    return g;
  };

  const build = () => {
    const c = ctx!;
    const rate = c.sampleRate;
    master = gain(LEVEL);
    // Glue, not loudness: a slow, gentle hand on the total.
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.knee.value = 14;
    limit.ratio.value = 6;
    limit.attack.value = 0.008;
    limit.release.value = 0.3;
    limit.connect(master).connect(c.destination);
    dry = gain(1);
    dry.connect(limit);

    noise = c.createBuffer(1, rate * 4, rate);
    const white = noise.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;

    // A big open space: five and a half seconds, dark, and wide.
    const length = Math.round(rate * 5.5);
    const walls = c.createBuffer(2, length, rate);
    for (let side = 0; side < 2; side++) {
      const data = walls.getChannelData(side);
      let soft = 0;
      for (let i = 0; i < length; i++) {
        const k = i / length;
        soft += (Math.random() * 2 - 1 - soft) * (0.42 - 0.34 * k);
        data[i] = soft * Math.min(1, i / (rate * 0.02)) * (1 - k) * Math.exp(-4.9 * k);
      }
    }
    const reverb = c.createConvolver();
    reverb.buffer = walls;
    hall = gain(1);
    hall.connect(reverb).connect(limit);

    // Past the limiter: a click must neither be softened nor duck the song.
    steel = createSteel(c, master, hall, noise);

    bed = gain(0.0001);
    bed.gain.setValueAtTime(0.0001, c.currentTime);
    bed.gain.exponentialRampToValueAtTime(1, c.currentTime + 2.2);
    bed.connect(dry);
    const bedHall = gain(0.75);
    bed.connect(bedHall).connect(hall);

    // Each part on its own fader, for the hand to bring up and down.
    bus = { cello: gain(0), voices: gain(0), strings: gain(0) };
    PARTS.forEach((part) => bus[part].connect(bed));
    // The voice's answer: itself, three eighths later, darker, further off.
    answer = gain(0.42);
    const late = c.createDelay(2);
    late.delayTime.value = STEP * 6;
    const again = gain(0.42);
    answer.connect(filter('lowpass', 1250)).connect(late);
    late.connect(again).connect(late);
    late.connect(gain(0.4)).connect(dry);
    late.connect(gain(1.15)).connect(hall);

    outside = gain(atDials ? 0.3 : 1);
    outside.connect(bed);
    const air = (type: BiquadFilterType, frequency: number, q: number, level: number, swell: number, every: number) => {
      const n = c.createBufferSource();
      n.buffer = noise;
      n.loop = true;
      const g = gain(level);
      const slow = c.createOscillator();
      const depth = gain(swell);
      slow.frequency.value = 1 / every;
      slow.connect(depth).connect(g.gain);
      n.connect(filter(type, frequency, q)).connect(g).connect(outside);
      n.start(0, Math.random() * 3);
      slow.start();
    };
    air('bandpass', 380, 0.8, 0.026, 0.017, 13); // wind in the grass
    air('lowpass', 95, 0.5, 0.09, 0.035, 19); // the city, a long way off

    // Crickets: short trains of a high, soft pulse, never quite regular.
    const night = c.createBuffer(2, rate * 7, rate);
    for (let side = 0; side < 2; side++) {
      const data = night.getChannelData(side);
      for (let at = side * 0.31; at < 6.7; at += 0.62 + Math.random() * 0.5) {
        const pitch = 4150 + side * 260 + Math.random() * 40;
        for (let k = 0; k < 3; k++) {
          const from = Math.round((at + k * 0.045) * rate);
          const n = Math.round(rate * 0.03);
          for (let i = 0; i < n; i++) data[from + i] = Math.sin((i / rate) * pitch * Math.PI * 2) * Math.sin((i / n) * Math.PI) ** 2;
        }
      }
    }
    const crickets = c.createBufferSource();
    crickets.buffer = night;
    crickets.loop = true;
    crickets.connect(gain(0.0035)).connect(outside);
    crickets.start();

    nextStep = c.currentTime + 0.25;
    timer = window.setInterval(compose, 50);
  };

  const rest = () => {
    if (!ctx) return;
    if (document.hidden || !enabled) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  };

  const setEnabled = (on: boolean) => {
    enabled = on;
    if (on && !ctx && typeof window.AudioContext === 'function') {
      ctx = makeContext();
      build();
      document.addEventListener('visibilitychange', rest);
    }
    if (!ctx) return;
    if (on) rest();
    else window.setTimeout(() => { if (!enabled) rest(); }, 500);
    master.gain.setTargetAtTime(on ? LEVEL : 0, ctx.currentTime, on ? 0.2 : 0.1);
  };

  /** The time now, or null when nothing should sound. */
  const clock = () => (enabled && ctx ? ctx.currentTime + 0.004 : null);
  /** Note `n` of the chord being hummed, counted up from the F below middle C. */
  const note = (n: number, at?: number) => {
    const i = Math.round(n);
    const octave = Math.floor(i / 5);
    // The song is written a moment ahead: go by the bar this note falls in.
    const inBar = at === undefined || !playing ? bar : barOf(Math.max(0, Math.floor(step + (at - nextStep) / STEP + 0.05)));
    const { scale } = SONG[inBar][0];
    return hz(octave * 12 + scale[i - octave * 5]);
  };

  /* ── Building blocks ── */

  const seat = ({ pan = 0, room = 0.35 }: Place): AudioNode => {
    const p = ctx!.createStereoPanner();
    p.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    p.connect(dry);
    p.connect(gain(room)).connect(hall);
    return p;
  };

  /** Loudness over time: up to `peak`, then dying away. */
  const shape = (to: AudioNode, at: number, attack: number, peak: number, length: number) => {
    const g = ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(length, attack + 0.01));
    g.connect(to);
    return g;
  };

  const sine = (to: AudioNode, at: number, from: number, end: number, peak: number, length: number, attack = 0.004, glide = length * 0.6) => {
    const o = ctx!.createOscillator();
    o.frequency.setValueAtTime(from, at);
    if (end !== from) o.frequency.exponentialRampToValueAtTime(end, at + glide);
    o.connect(shape(to, at, attack, peak, length));
    o.start(at);
    o.stop(at + length + 0.02);
  };

  const hiss = (to: AudioNode, at: number, type: BiquadFilterType, from: number, end: number, q: number, peak: number, length: number, attack = 0.004) => {
    const n = ctx!.createBufferSource();
    n.buffer = noise;
    n.loop = true;
    const f = filter(type, from, q);
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(end, at + length);
    n.connect(f).connect(shape(to, at, attack, peak, length));
    n.start(at, Math.random() * 3);
    n.stop(at + length + 0.02);
  };

  /* ── Instruments ── */

  /** The harp, Karplus-Strong: noise round a loop until it is a string. */
  const harp = (f: number, level: number, place: Place, ring = 2.8) => {
    const c = ctx!;
    const key = Math.round(f * 10);
    let buffer = plucked.get(key);
    if (!buffer) {
      const rate = c.sampleRate;
      const loop = Math.max(2, Math.round(rate / f - 0.5));
      const length = Math.round(rate * 3);
      buffer = c.createBuffer(1, length, rate);
      const d = buffer.getChannelData(0);
      // A string pulled aside a third of the way along and let go, with a
      // little of the fingertip in it.
      let soft = 0;
      for (let i = 0; i < loop; i++) {
        const k = i / loop;
        soft += (Math.random() * 2 - 1 - soft) * 0.3;
        d[i] = (k < 0.3 ? k / 0.3 : (1 - k) / 0.7) + soft * 0.3;
      }
      // Centred and evened out, so every string is as loud as the next.
      const mean = d.subarray(0, loop).reduce((a, b) => a + b, 0) / loop;
      const power = Math.sqrt(d.subarray(0, loop).reduce((a, b) => a + (b - mean) ** 2, 0) / loop) || 1;
      for (let i = 0; i < loop; i++) d[i] = ((d[i] - mean) / power) * 0.3;
      for (let i = loop; i < length; i++) d[i] = (d[i - loop] + d[Math.max(0, i - loop - 1)]) * 0.4988;
      plucked.set(key, buffer);
    }
    const s = c.createBufferSource();
    s.buffer = buffer;
    // The loop is a whole number of samples long; this makes up the rest.
    s.playbackRate.value = f / (c.sampleRate / (Math.max(2, Math.round(c.sampleRate / f - 0.5)) + 0.5));
    const to = seat({ room: 0.6, ...place });
    // Played softer, a string is also darker.
    s.connect(filter('lowpass', 1000 + 2300 * Math.min(1, level))).connect(shape(to, place.at, 0.003, 0.9 * level, ring));
    s.start(place.at);
    // The soundboard under it.
    sine(to, place.at, f, f, 0.12 * level, ring * 0.5, 0.006);
  };

  /** An upright piano with felt over the strings, in somebody's front room. */
  const piano = (f: number, level: number, place: Place) => {
    const to = seat({ room: 0.4, ...place });
    const { at } = place;
    [1, 2.002, 3.008, 4.02].forEach((k, i) => sine(to, at, f * k, f * k, [0.42, 0.12, 0.045, 0.015][i] * level, 1.9 / (1 + i * 0.7), 0.009));
    hiss(to, at, 'lowpass', 420, 200, 0.5, 0.1 * level, 0.05, 0.004);
  };

  /**
   * A desk of strings: three players who do not quite agree, bows starting
   * soft and dark, opening in the middle of the note.
   */
  const bowed = (f: number, level: number, length: number, place: Place, to: AudioNode, bright = 1) => {
    const c = ctx!;
    const { at } = place;
    const end = at + length;
    const swell = gain(0);
    swell.gain.setValueAtTime(0, at);
    swell.gain.linearRampToValueAtTime(level * 0.7, at + length * 0.3);
    swell.gain.linearRampToValueAtTime(level, at + length * 0.58);
    swell.gain.linearRampToValueAtTime(0, end);
    const open = filter('lowpass', 500, 0.4);
    const top = Math.min(3600, f * 5 + 500) * bright;
    open.frequency.setValueAtTime(top * 0.45, at);
    open.frequency.linearRampToValueAtTime(top, at + length * 0.55);
    open.frequency.linearRampToValueAtTime(top * 0.4, end);
    const p = c.createStereoPanner();
    p.pan.value = place.pan ?? 0;
    open.connect(swell).connect(p).connect(to);
    // One hand's vibrato, reaching each player by a different amount.
    const hand = c.createOscillator();
    hand.frequency.value = 5.3 * vary(0.12);
    hand.start(at);
    hand.stop(end + 0.02);
    [-8, 1, 7].forEach((cents, i) => {
      const o = c.createOscillator();
      const depth = gain(0);
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = cents * vary(0.3);
      slowly(o.detune);
      depth.gain.setValueAtTime(0, at);
      depth.gain.linearRampToValueAtTime(5 + i * 2, at + length * 0.5);
      hand.connect(depth).connect(o.detune);
      o.connect(gain(0.33)).connect(open);
      o.start(at);
      o.stop(end + 0.02);
    });
  };

  const strike = (kind: Kind, n: number, level: number, place: Place) => {
    const f = note(n, place.at);
    if (kind === 'stem' || kind === 'cTop' || kind === 'cBottom') harp(f, level, place);
    else piano(f, level * 0.9, place);
  };

  /**
   * One singer. Two slightly different buzzes (nobody sings a perfectly
   * steady note) through the resonances of a mouth moving `from` to `into`.
   */
  const sing = (f: number, level: number, length: number, from: Vowel, into: Vowel, place: Place, rise = 0.9, fall = 1.4, to?: AudioNode, breath = 0, slideFrom = f * 0.985) => {
    const c = ctx!;
    const { at } = place;
    const end = at + length;
    const voice = gain(0);
    voice.gain.setValueAtTime(0, at);
    voice.gain.linearRampToValueAtTime(level, at + rise);
    voice.gain.setValueAtTime(level, Math.max(at + rise, end - fall));
    voice.gain.linearRampToValueAtTime(0, end);
    if (to) {
      const p = c.createStereoPanner();
      p.pan.value = place.pan ?? 0;
      voice.connect(p).connect(to);
    } else voice.connect(seat({ room: 0.6, ...place }));
    if (breath) voice.connect(answer);

    const chest = filter('lowpass', Math.max(260, f * 1.3), 0.5);
    chest.connect(gain(0.34)).connect(voice);
    const mouth = FORMANTS[from].map((hzFrom, i) => {
      const b = filter('bandpass', hzFrom, [4, 6, 8][i]);
      b.frequency.setValueAtTime(hzFrom, at);
      b.frequency.linearRampToValueAtTime(FORMANTS[into][i], at + Math.min(length * 0.5, 1.6));
      b.connect(gain([0.95, 0.4, 0.1][i])).connect(voice);
      return b;
    });
    const shake = c.createOscillator();
    const depth = gain(0);
    shake.frequency.value = 4.7 * vary(0.08);
    depth.gain.setValueAtTime(0, at);
    depth.gain.linearRampToValueAtTime(f * 0.007, at + Math.min(length, rise + 0.7));
    shake.connect(depth);
    [-1, 1].forEach((side) => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = side * 5 * vary(0.5);
      slowly(o.frequency);
      // Arriving from just underneath, as a voice does.
      o.frequency.setValueAtTime(slideFrom, at);
      o.frequency.exponentialRampToValueAtTime(f, at + Math.min(0.28, length / 3));
      depth.connect(o.frequency);
      o.connect(chest);
      mouth.forEach((m) => o.connect(m));
      o.start(at);
      o.stop(end + 0.02);
    });
    shake.start(at);
    shake.stop(end + 0.02);
    if (breath) {
      const n = c.createBufferSource();
      n.buffer = noise;
      n.loop = true;
      const airy = gain(breath);
      n.connect(filter('highpass', 700)).connect(airy);
      airy.connect(gain(0.12)).connect(voice);
      mouth.forEach((m) => airy.connect(m));
      n.start(at, Math.random() * 3);
      n.stop(end + 0.02);
    }
  };

  /** Close to the ear, more air than note: the one voice. */
  const whisper = (f: number, level: number, length: number, place: Place, vowels: [Vowel, Vowel] = ['u', 'o'], slideFrom?: number) => {
    const rise = Math.min(0.16, length * 0.3);
    sing(f, level, length, ...vowels, { room: 0.3, ...place }, rise, length * 0.42, undefined, 0.32, slideFrom);
    sing(f * 1.003, level * 0.16, length, ...vowels, { room: 0.8, at: place.at + 0.024, pan: (place.pan ?? 0) + 0.35 }, rise * 1.4, length * 0.42, undefined, 0, slideFrom);
    mouths.push({ at: place.at, end: place.at + length, open: vowels[1] === 'm' ? 0.3 : 1 });
  };
  /** A line of the song: notes that lean into one another. */
  const phrase = (notes: Array<[number, number, number]>, from: number, level: number) => {
    const shapes: Array<[Vowel, Vowel]> = [['u', 'o'], ['o', 'u'], ['a', 'o'], ['o', 'u']];
    notes.forEach(([when, tone, long], i) => {
      const before = i ? hz(notes[i - 1][1]) : undefined;
      const last = i === notes.length - 1;
      whisper(hz(tone), level * (last ? 1 : 0.88), long * STEP + (last ? 0.4 : 0.1), { at: from + when * STEP + 0.015, pan: -0.05 }, shapes[(i + bar) % 4], before);
    });
  };

  /* ── The music underneath, written a moment ahead of itself ── */

  /** One part's notes for the chord, from `at`, for `length` seconds. */
  const enter = (part: Part, at: number, length: number) => {
    const { bass, parts } = chordNow();
    until[part] = at + length;
    if (part === 'cello') {
      bowed(hz(bass), 0.25, length + 0.8, { at }, bus.cello, 0.8);
    } else if (part === 'voices') {
      [bass + 12, parts[1]].forEach((n, i) =>
        sing(hz(n), [0.1, 0.08][i], length + 0.9, 'm', 'u', { at: at + i * 0.05, pan: [-0.35, 0.4][i] }, Math.min(1, length * 0.4), 1.2, bus.voices));
    } else {
      [parts[0], parts[3]].forEach((n, i) => bowed(hz(n), [0.1, 0.07][i], length + 0.9, { at: at + i * 0.04, pan: [0.4, -0.45][i] }, bus.strings, 0.72));
    }
  };

  /** How loud each part should be, from where the hand is. */
  const wanted = (part: Part): number => {
    if (atDials) return joined.includes(part) ? 0.55 : 0;
    // The picture has a say, but the hand has the last word.
    const amount = hand.seen ? hand.x * 0.88 + full * 0.12 : full;
    const lift = (0.75 + hand.energy * 0.45) * (hand.seen ? 1.4 : 1);
    if (part === 'voices') return ease(amount, 0.16, 0.46) * (1.05 - Math.abs(hand.y - 0.45) * 0.7) * lift;
    if (part === 'cello') return ease(amount, 0.34, 0.68) * clamp(1.35 - hand.y * 1.15) * lift;
    return ease(amount, 0.5, 0.88) * (0.5 + hand.y * 0.7) * lift;
  };

  /** The shape the hand has just drawn, as four notes of the voice's range. */
  const hear = () => {
    const from = drawn[0].t;
    const long = drawn[drawn.length - 1].t - from;
    const ys = drawn.map((d) => d.y);
    const range = Math.max(...ys) - Math.min(...ys);
    if (long < 300 || range < 0.1) return null;
    let before = 0;
    return [0, 1 / 3, 2 / 3, 1].map((k, i) => {
      const y = (drawn.find((d) => d.t >= from + long * k) ?? drawn[drawn.length - 1]).y;
      const want = Math.round(2 + clamp(y, 0.08, 0.92) * 6.5);
      // A voice moves by steps and small leaps.
      before = i ? clamp(want, before - 2, before + 2) : want;
      return before;
    });
  };

  const conduct = (at: { x: number; y: number } | null, dt: number) => {
    if (!dt) return;
    clockMs += dt;
    if (!at) {
      hand.seen = false;
      hand.still += dt;
      hand.energy *= Math.exp(-dt / 900);
      hand.y += (0.5 + 0.22 * Math.sin(clockMs / 5200) - hand.y) * (1 - Math.exp(-dt / 900));
      return;
    }
    if (!hand.seen) { hand.seen = true; hand.lastX = at.x; hand.lastY = at.y; }
    const moved = Math.hypot(at.x - hand.lastX, at.y - hand.lastY);
    hand.lastX = at.x;
    hand.lastY = at.y;
    // A sweep across the screen in about a second is all the flow there is.
    const speed = clamp((moved / dt) * 1000 / 0.9);
    hand.energy += (speed - hand.energy) * (1 - Math.exp(-dt / (speed > hand.energy ? 160 : 1100)));
    const follow = 1 - Math.exp(-dt / 110);
    hand.x += (at.x - hand.x) * follow;
    hand.y += (at.y - hand.y) * follow;
    if (moved > 0.0008) {
      if (hand.still > 260) drawn = [];
      hand.still = 0;
      drawn.push({ y: at.y, t: clockMs });
      // Only the last two bars or so are the phrase.
      while (drawn[0].t < clockMs - 2600) drawn.shift();
    } else {
      const was = hand.still;
      hand.still += dt;
      if (was < 260 && hand.still >= 260 && drawn.length > 4) { line = hear() ?? line; drawn = []; }
    }
  };

  const compose = () => {
    if (!ctx || !enabled || !playing || ctx.state === 'suspended') return;
    const now = ctx.currentTime;
    // After a stall, pick the song up where it is now.
    if (nextStep < now - 0.1) nextStep = now + 0.03;
    PARTS.forEach((part) => bus[part].gain.setTargetAtTime(wanted(part), now, 0.3));
    hall.gain.setTargetAtTime(0.7 + (hand.seen && !atDials ? hand.x : full) * 0.6, now, 0.5);
    mouths = mouths.filter((m) => m.end > now);

    while (nextStep < now + 0.14) {
      const at = nextStep;
      const s = step % STEPS;
      if (s === 0) bar = barOf(step);
      // A part comes in with the bar, or on the next beat if it is called for.
      if (s % 4 === 0) PARTS.forEach((part) => {
        const left = (STEPS - s) * STEP;
        if (wanted(part) > 0.05 && (s === 0 || (until[part] < at + 0.05 && left > 0.9))) enter(part, at, left);
      });

      // The harp, round the place on its strings where the hand is.
      centre += clamp(-4 + hand.y * 9 - centre, -1.7, 1.7);
      // By itself, and under the work at the vault, it is nearly bare.
      const flow = hand.seen && !atDials ? hand.energy : 0.1;
      const on = s % 4 === 0 ? 1 : s % 2 === 0 ? 0.74 : 0.5;
      const plays = s % 2 ? flow > 0.42 : flow > 0.12 || STILL.includes(s);
      if (plays) {
        const n = Math.round(centre) + HARP[s];
        harp(note(n), (0.2 + flow * 0.12) * on * vary(0.14), { at: at + Math.random() * 0.012, pan: clamp(n * 0.07 - 0.2, -0.5, 0.5) }, 2.8);
      }
      if (s === 0) harp(hz(chordNow().bass + (chordNow().bass < -16 ? 12 : 0)), 0.32, { at, pan: -0.2 }, 3.4);

      // The voice: the visitor's line if there is one, otherwise the song's.
      if (line && s % 4 === 0 && s <= 8 && at >= restUntil && (!atDials || sung)) {
        const tones = line.map((n) => { const o = Math.floor(n / 5); return o * 12 + chordNow().scale[n - o * 5]; });
        // It comes to rest on a note of the chord itself.
        const rest = chordNow().parts.flatMap((n) => [n, n + 12, n + 24]).reduce((a, b) => (Math.abs(b - tones[3]) < Math.abs(a - tones[3]) ? b : a));
        phrase([[0, tones[0], 2], [2, tones[1], 2], [4, tones[2], 2], [6, rest, s === 8 ? 3 : 6]], at, 0.15);
        line = null;
        restUntil = at + STEP * 20;
      } else if (s === 0 && at >= restUntil && hand.still > 3500 && (!atDials || sung)) {
        phrase(SONG[bar][1], at, 0.12);
      }
      step += 1;
      nextStep += STEP;
    }
  };

  /** The next place on the grid: everything the visitor plays falls in time. */
  const onBeat = (now: number) => {
    const t = nextStep - Math.floor((nextStep - now + 0.035) / STEP) * STEP;
    return Math.max(now, t);
  };

  return {
    setEnabled,

    play: (cue) => {
      if (cue.is === 'scene') {
        // Between pictures the song stays as full as it was.
        if (cue.scene !== 'drift') full = FULL[cue.scene];
        return;
      }
      const now = clock();
      if (now === null) return;
      const pan = (cue.x - 0.5) * 1.3;
      if (cue.is === 'place') {
        // Landings take a sixteenth each; the crowd is let go.
        const at = Math.max(onBeat(now), slot);
        if (at - now > 0.6) return;
        slot = at + STEP * 0.98;
        harp(note(cue.n, at), 0.15 * vary(0.2), { at, pan, room: 0.8 }, 1.8);
      } else if (cue.is === 'touch') {
        // Two hands at most on any one beat.
        const at = onBeat(now);
        if (Math.abs(at - taken.at) > 0.02) taken = { at, count: 0 };
        if (taken.count++ < 2) strike(cue.kind, cue.n, 0.4 * vary(0.1), { at, pan, room: 0.8 });
      }
    },

    conduct,
    mouth: () => {
      const now = ctx?.currentTime ?? 0;
      return mouths.reduce((most, m) => {
        if (!enabled || now < m.at || now > m.end) return most;
        return Math.max(most, m.open * Math.sin(((now - m.at) / (m.end - m.at)) ** 0.7 * Math.PI) ** 0.6);
      }, 0);
    },

    burst: () => {
      atDials = true;
      line = null;
      const at = clock();
      if (at === null) return;
      outside.gain.setTargetAtTime(0.3, at, 0.8);
      steel.grip();
      for (let i = 0; i < 5; i++) harp(note(8 - i * 2, at), 0.26 - i * 0.02, { at: at + 0.12 + i * STEP, pan: 0.3 - i * 0.12 }, 3);
    },

    ready: () => { if (clock() !== null) steel.seat(); },
    wind: (i, from, to, near, dt) => { if (clock() !== null) steel.wind(from, to, near, dt, (i - 1.5) * 0.22); },
    no: () => { if (clock() !== null) steel.refuse(); },

    land: (i) => {
      const at = clock();
      if (at === null) return;
      steel.gate(i, (i - 1.5) * 0.22);
      // One more player, far off, for what is left of this chord, and with
      // the song from the next.
      const left = Math.max(1.6, (STEPS - (step % STEPS)) * STEP);
      const part = JOINS[i];
      joined.push(part);
      if (part) enter(part, at + 0.2, left);
      else sung = true;
    },

    bolt: (slide, run) => {
      const at = clock();
      if (at === null) return;
      steel.bolt(slide, run);
      // The song holds its breath.
      playing = false;
      bed.gain.cancelScheduledValues(at);
      bed.gain.setTargetAtTime(0.2, at, 0.3);
    },

    unlock: () => {
      const now = clock();
      if (now === null) return;
      steel.release();
      // When the last bolt has rung, a few players on a chord that is kind but
      // does not say it is over, and the voice alone on top.
      const at = now + 0.42;
      playing = false;
      bar = REST;
      const all = gain(0.8);
      all.connect(dry);
      all.connect(gain(0.9)).connect(hall);
      bowed(hz(-19), 0.22, 5, { at }, all, 0.8);
      [-7, -3, 4].forEach((n, i) => bowed(hz(n), [0.12, 0.09, 0.08][i], 5, { at: at + i * 0.05, pan: [0.4, -0.2, -0.5][i] }, all, 0.8));
      sing(hz(0), 0.1, 4.8, 'm', 'u', { at, pan: 0.3 }, 0.9, 2.6, all);
      whisper(hz(19), 0.14, 1.9, { at: at + 0.3 });
      whisper(hz(16), 0.14, 3, { at: at + 1.6 }, ['u', 'o'], hz(19));
      for (let i = 0; i < 6; i++) harp(note(10 - i * 2), 0.34 - i * 0.02, { at: at + i * STEP, pan: (3 - i) * 0.12 }, 3);
    },

    open: () => {
      const at = clock();
      if (at === null) return;
      opened = true;
      steel.door();
    },

    dispose: () => {
      const old = ctx;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', rest);
      ctx = null;
      plucked.clear();
      if (!old) return;
      // After an opening the last chord rings out over the homepage; after a
      // skip it simply leaves the room.
      master.gain.setTargetAtTime(0, old.currentTime + (opened ? 1.2 : 0), opened ? 0.8 : 0.15);
      window.setTimeout(() => { old.close().catch(() => {}); }, opened ? 5000 : 1000);
    },
  };
};
