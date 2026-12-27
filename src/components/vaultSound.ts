/**
 * The combination sound of the launch vault.
 *
 * Nothing here is a recording: every layer is built in the browser, because
 * the sound has to be *exact*. The tick under a pointer has to land in the
 * same frame as the notch the pointer is turning past, and a sample would
 * always be a frame behind it.
 *
 * What the vault is actually made of decides what you hear:
 *
 *   1. The detent — one ball bearing crossing a notch. A hard transient, then
 *      four *bands* of noise held by narrow filters: bands, not sines, because
 *      a sine is a note and a vault has no notes in it. The bands are
 *      inharmonic, they die at four different rates, and they sit where the
 *      speed of the turn puts them — which is what makes the wheel read as
 *      *speed* instead of as a loop. The level never moves with speed at all:
 *      a wheel turning fast is not louder, there are simply more notches.
 *   2. The wheel — filtered noise tracking the pointer's velocity, the filter
 *      sweeping with speed so that acceleration changes the colour of the
 *      scrape and not only its loudness.
 *   3. Dry friction — grains, not a hiss: separate tiny contacts fired at a
 *      *rate* that follows the hand (a hiss at a level sounds like a synth; a
 *      rate of contacts sounds like two surfaces). Under them, the ball races:
 *      one narrow band whose pitch climbs with the speed of the wheel, which
 *      is the single strongest cue that there is a mass in there spinning.
 *   4. Weight — a low body that only really moves once the whole mechanism is
 *      moving. This is the difference between a click wheel and a bank vault.
 *
 * And the moments that are metal on metal rather than detents: a letter
 * dropping onto its notch, the shackle, the bolt, the open, the water, the
 * glass.
 *
 * There are no notes in here. Nothing in this file is tuned to a scale, no
 * event is transposed to a different pitch because it is the third of four,
 * and no two events are spaced to make a melody: a vault is not an instrument,
 * and a locked door that plays a tune is a toy. It clicks, it clacks, it
 * thumps, and it ticks — including a clock, which is the only sound in here
 * that is allowed to be perfectly regular.
 *
 * Sound stays off until the visitor asks for it (`setEnabled`). The context
 * is created on that first gesture, and resumed on every later one, because
 * mobile Safari will not start audio that is not tied to a press.
 *
 * The whole thing is disposable: `dispose()` closes the context. Leaving it
 * open would leave a suspended audio context and its graph alive for the rest
 * of the page's life.
 */

/** Attack, then decay, in seconds. */
type Shape = [number, number];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Shared white noise, re-seeded rather than re-created.
 *
 * Every noise voice in the file draws on this one pool. Re-seeding instead of
 * allocating keeps a tick cheap enough to fire hundreds of times a second
 * without the graph growing, and each seed is a genuinely different waveform —
 * so two ticks a millisecond apart never sound like the same grain.
 */
class NoiseBank {
  private readonly pool = new Map<number, Float32Array<ArrayBuffer>>();
  private seed = 0x9e3779b9;

  /** A noise buffer whose content differs every time it is asked for. */
  take(samples: number): Float32Array<ArrayBuffer> {
    let buf = this.pool.get(samples);
    if (!buf) {
      buf = new Float32Array(samples);
      this.pool.set(samples, buf);
    }
    let s = this.seed;
    for (let i = 0; i < buf.length; i += 1) {
      s = (s * 1664525 + 1013904223) >>> 0;
      buf[i] = (s >>> 8) / 8388608 - 1;
    }
    this.seed = s;
    return buf;
  }

  reset(): void {
    this.pool.clear();
    this.seed = 0x9e3779b9;
  }
}

const noise = new NoiseBank();

/**
 * A detent.
 *
 * One noise burst through three bandpasses tapped in parallel — a ring is a
 * ring, not a tuning fork, so the three centres are not harmonic — then a
 * highpass, a lowpass that closes over the decay, and a very short
 * exponential. `speed` moves every centre up and shortens the burst, so a
 * fast turn ticks *brighter and tighter* while a slow turn is a dull,
 * individual clack.
 */
const detent = (
  ac: AudioContext,
  out: AudioNode,
  speed: number,
  shape: Shape,
  gain: number,
  noiseSamples = 4096,
  delay = 0,
): void => {
  const t0 = ac.currentTime + delay;
  const vel = clamp(speed, 0, 1);

  const src = ac.createBufferSource();
  src.buffer = ac.createBuffer(1, noiseSamples, ac.sampleRate);
  src.buffer.copyToChannel(noise.take(noiseSamples), 0);

  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1400 + vel * 1200;

  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.7;
  lp.frequency.setValueAtTime(5600 + vel * 4200, t0);
  lp.frequency.exponentialRampToValueAtTime(1600 + vel * 900, t0 + shape[1]);

  const amp = ac.createGain();
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + shape[0]);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + shape[0] + shape[1]);

  src.connect(hp);
  hp.connect(lp);
  lp.connect(amp);
  amp.connect(out);

  [1, 2.7, 5.3].forEach((ratio, i) => {
    const band = ac.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 11 + i * 5;
    band.frequency.value = (2400 + vel * 1700) * ratio;
    const lvl = ac.createGain();
    lvl.gain.value = [1, 0.46, 0.22][i];
    amp.connect(band);
    band.connect(lvl);
    lvl.connect(out);
  });

  src.start(t0);
  src.stop(t0 + shape[0] + shape[1] + 0.02);
};

/**
 * A tone with its own envelope, optionally bent over the note's life — which
 * is what turns a beep into a mechanism settling.
 */
const tone = (
  ac: AudioContext,
  out: AudioNode,
  f0: number,
  shape: Shape,
  gain: number,
  type: OscillatorType = 'sine',
  bend = 1,
  delay = 0,
): void => {
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t0);
  if (bend !== 1) {
    osc.frequency.setValueAtTime(f0, t0 + shape[0]);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f0 * bend), t0 + shape[0] + shape[1]);
  }
  const amp = ac.createGain();
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + shape[0]);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + shape[0] + shape[1]);
  osc.connect(amp);
  amp.connect(out);
  osc.start(t0);
  osc.stop(t0 + shape[0] + shape[1] + 0.02);
};

/** A looping noise bed with a filter and a gain that can be ridden live. */
type Voice = { gain: GainNode; filter: BiquadFilterNode; stop(): void };

const noiseVoice = (
  ac: AudioContext,
  out: AudioNode,
  samples: number,
  type: BiquadFilterType,
  freq: number,
  q: number,
): Voice => {
  const src = ac.createBufferSource();
  src.buffer = ac.createBuffer(1, samples, ac.sampleRate);
  src.buffer.copyToChannel(noise.take(samples), 0);
  src.loop = true;
  const filter = ac.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ac.createGain();
  gain.gain.value = 0;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(ac.currentTime);
  return {
    gain,
    filter,
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    },
  };
};

/** A short noise slap through a filter — the dry part of an impact. */
const slap = (ac: AudioContext, out: AudioNode, freq: number, q: number, shape: Shape, gain: number) => {
  const t0 = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = ac.createBuffer(1, 4096, ac.sampleRate);
  src.buffer.copyToChannel(noise.take(4096), 0);
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + shape[0]);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + shape[0] + shape[1]);
  src.connect(band);
  band.connect(g);
  g.connect(out);
  src.start(t0);
  src.stop(t0 + shape[0] + shape[1] + 0.02);
};

/**
 * A click with a body that rings in it.
 *
 * Noise through a narrow band is a tick; noise through a narrow band that is
 * allowed to ring for sixty milliseconds is a piece of steel. The Q decides
 * how much of it is pitch and how much is just the blow, and every dial sound
 * in this file is built out of three of these at once, because nothing that
 * matters is one lump of metal.
 */
const clack = (
  ac: AudioContext, out: AudioNode,
  freq: number, q: number, decay: number, gain: number, delay = 0,
  samples = 4096,
): void => {
  const t0 = ac.currentTime + delay;
  const src = ac.createBufferSource();
  src.buffer = ac.createBuffer(1, samples, ac.sampleRate);
  src.buffer.copyToChannel(noise.take(samples), 0);
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.0016);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
  src.connect(band);
  band.connect(g);
  g.connect(out);
  src.start(t0);
  src.stop(t0 + decay + 0.03);
};

/** A low body impact — the mass behind something heavy landing. */
const thump = (ac: AudioContext, out: AudioNode, freq: number, shape: Shape, gain: number) => {
  const t0 = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = ac.createBuffer(1, 8192, ac.sampleRate);
  src.buffer.copyToChannel(noise.take(8192), 0);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = freq;
  lp.Q.value = 0.6;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + shape[0]);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + shape[0] + shape[1]);
  src.connect(lp);
  lp.connect(g);
  g.connect(out);
  src.start(t0);
  src.stop(t0 + shape[0] + shape[1] + 0.02);
};

/**
 * The room the vault is in.
 *
 * Everything in this file was dry, and a dry mechanism is a mechanism on a
 * phone: close, small, and — because nothing it does has a tail — faintly
 * comic. A vault is a hard box: it has a floor, it has a metre of air in front
 * of the door, and it answers you. This impulse is concrete: dark, dense, one
 * lowpass over the whole tail, and close early reflections so the first
 * millisecond reads as a wall rather than as a wash.
 */
const roomIR = (ac: AudioContext, seconds: number): AudioBuffer => {
  const n = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(2, n, ac.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = buf.getChannelData(ch);
    let seed = 0x2545f491 ^ (ch * 0x9e3779b9);
    let lp = 0;
    for (let i = 0; i < n; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed >>> 8) / 8388608 - 1;
      lp += (white - lp) * 0.34;
      const t = i / n;
      // The tail loses its top before it loses its level: concrete, not air.
      d[i] = lp * Math.pow(1 - t, 3.1) * (0.6 + 0.4 * Math.cos(t * 9));
    }
    // Three early reflections off the floor and the two walls of the corridor.
    const hits: Array<[number, number]> = [[0.011, 0.5], [0.019, 0.34], [0.031, 0.22]];
    for (const [at, amp] of hits) {
      const i = Math.floor(at * ac.sampleRate);
      if (i < n) d[i] += amp * (ch ? -1 : 1);
      if (i + 7 < n) d[i + 7] -= amp * 0.5;
    }
  }
  return buf;
};


/** The weight under a heavy thing: a sine that falls, not a filter that opens. */
const sub = (
  ac: AudioContext,
  out: AudioNode,
  f0: number,
  f1: number,
  shape: Shape,
  gain: number,
  delay = 0,
): void => {
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(f0, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(18, f1), t0 + shape[1]);
  const amp = ac.createGain();
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + shape[0]);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + shape[0] + shape[1]);
  osc.connect(amp);
  amp.connect(out);
  osc.start(t0);
  osc.stop(t0 + shape[0] + shape[1] + 0.05);
};



export type VaultSound = {
  /** Sound on or off. A true value resumes the context — call it from a press. */
  setEnabled(on: boolean): void;
  /** The wheel turned past one notch. `vel` is how hard it is being turned, 0-1. */
  tick(vel?: number): void;
  /**
   * One tooth of the clock. Ticks and tocks alternate, because the two pallets
   * of an escapement are not the same pallet — one catches the tooth on its
   * face and the other on its back. Nothing else in here is allowed to be
   * regular; this is, and that is the whole of what it means.
   */
  clock(): void;
  /** The switch itself, thrown. Not a note, not a chime: a switch. */
  click(): void;
  /** The whole mechanism's speed, 0-1 — called every frame. */
  setSpeed(vel: number): void;
  /** The whole wheel came to rest against a detent. */
  land(i: number): void;
  /** The shackle lifts, the plate settles. */
  bolt(): void;
  /** The mechanism letting go. */
  unlock(): void;
  /**
   * The water's own soundtrack. The clip that is the water is also the only
   * sound the water has: routed into this graph so it can be filtered, given a
   * room and faded with the picture, rather than played as-is.
   */
  attachMedia(el: HTMLMediaElement): void;
  /** How much of the shot is on screen (0-1): the water gets louder with it. */
  mediaAt(level: number): void;
  /** Everything down, and the context closed. */
  dispose(): void;
};
export function createVaultSound(): VaultSound {
  let ac: AudioContext | null = null;
  let master: GainNode | null = null;
  let wheel: Voice | null = null;
  let grains: Voice | null = null;
  let body: Voice | null = null;
  let bearing: Voice | null = null;
  let mediaEl: HTMLMediaElement | null = null;
  /** Notches gone by, so the drive cam's gate can be one of them. */
  let notches = 0;
  /** Which pallet the clock's tooth is on: tick, then tock. */
  let tock = false;
  let mediaGain: GainNode | null = null;
  let enabled = false;
  let disposed = false;

  const boot = (): AudioContext | null => {
    if (disposed) return null;
    if (ac) return ac;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ac = new Ctor();
    } catch {
      return null;
    }
    master = ac.createGain();
    master.gain.value = 0.9;
    master.connect(ac.destination);

    // The room. A convolver and one generated impulse, fed from the master so
    // every voice in the file is in the same box without knowing it.
    try {
      const room = ac.createConvolver();
      room.buffer = roomIR(ac, 2.6);
      // Tighter than a hall: the door is a metre away, and a mechanism that
      // swims in reverb reads as a pad rather than as a mechanism.
      const send = ac.createGain();
      send.gain.value = 0.34;
      const wet = ac.createGain();
      wet.gain.value = 0.5;
      master.connect(send);
      send.connect(room);
      room.connect(wet);
      wet.connect(ac.destination);
    } catch {
      /* no convolver: the vault is dry, it still speaks */
    }
    return ac;
  };

  /** The context has to be resumed from inside a gesture to make any sound. */
  const resume = () => {
    const ctx = boot();
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => {});
  };

  /** Build the continuous voices once the context exists. */
  const voices = () => {
    const ctx = ac;
    const out = master;
    if (!ctx || !out) return;
    if (!wheel) wheel = noiseVoice(ctx, out, 4096, 'bandpass', 1100, 0.9);
    if (!grains) grains = noiseVoice(ctx, out, 2048, 'highpass', 3200, 0.4);
    if (!body) body = noiseVoice(ctx, out, 4096, 'lowpass', 170, 0.5);
    if (!bearing) bearing = noiseVoice(ctx, out, 2048, 'bandpass', 2400, 11);
  };

  /**
   * Ride the continuous voices to the pointer's current speed.
   *
   * This is the layer that makes a turn sound like a thing being turned
   * rather than a row of clicks being played in order. Four of them, and none
   * is a hiss:
   *
   *   body    — the door's mass, a lowpass at 170 Hz that only arrives once
   *             the whole assembly is actually moving.
   *   wheel   — the friction of the disc against its plate: a bandpass whose
   *             centre climbs with speed, so acceleration changes the colour
   *             of the scrape and not only its level.
   *   bearing — the ball races. Narrow (Q 11) and high, so as the wheel comes
   *             up you hear the *pitch* of the bearing climbing: this is the
   *             one sound in the file that says a real mass is spinning.
   *   grains  — dry friction under all of it: not a hiss but a rate (see
   *             setSpeed), contact by contact.
   *
   * Fast attack, slow release. A real wheel does not stop when the hand does;
   * it coasts, and the release is one of the strongest cues that there is a
   * wheel in there at all.
   */
  const setWheel = (vel: number) => {
    const ctx = ac;
    if (!ctx || !wheel) return;
    const v = clamp(vel, 0, 1);
    const now = ctx.currentTime;
    // Audible, never loud enough to bury the detents: the tick is the thing
    // you are listening to, the scrape is the thing you are feeling.
    wheel.gain.gain.setTargetAtTime(v * 0.1, now, 0.018);
    wheel.filter.frequency.setTargetAtTime(600 + v * 3800, now, 0.03);
    body?.gain.gain.setTargetAtTime(Math.pow(v, 1.4) * 0.18, now, 0.06);
    grains?.gain.gain.setTargetAtTime(v * 0.022, now, 0.06);
    if (bearing) {
      bearing.gain.gain.setTargetAtTime(Math.pow(v, 1.6) * 0.05, now, 0.05);
      bearing.filter.frequency.setTargetAtTime(1500 + v * 2300, now, 0.04);
    }
  };

  /** Ready-to-use bindings, or null when there is no context. */
  const live = (): { ctx: AudioContext; out: GainNode } | null => {
    const ctx = ac;
    const out = master;
    if (!enabled || !ctx || !out) return null;
    return { ctx, out };
  };

  return {
    setEnabled(on: boolean) {
      enabled = on;
      if (on) {
        resume();
        voices();
        const ctx = ac;
        if (ctx && master) master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.01);
      } else if (ac && master) {
        master.gain.setTargetAtTime(0, ac.currentTime, 0.01);
      }
    },

    setSpeed(vel: number) {
      if (!enabled) return;
      if (!wheel) voices();
      setWheel(vel);
      // Dry friction, one contact at a time. A hiss at a level sounds like a
      // synth; a *rate* of separate tiny contacts sounds like two surfaces.
      // Poisson, so the spacing is random rather than periodic, and scaled by
      // the hand so a slow turn is a few grains and a flick is a rattle.
      const ctx = ac;
      const out = master;
      if (ctx && out && vel > 0.05 && Math.random() < clamp(vel, 0, 1) * 0.5) {
        clack(
          ctx, out,
          1800 + Math.random() * 5600,
          4 + Math.random() * 4,
          0.003 + Math.random() * 0.007,
          0.012 + clamp(vel, 0, 1) * 0.035,
          0, 512,
        );
      }
    },

    tick(vel = 0) {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const v = clamp(vel, 0, 1);
      // A bank vault's wheel is a ball bearing crossing a notch cut in a steel
      // disc, and it happens twice: the ball strikes the wall of the notch,
      // and a few milliseconds later the spring takes it up.
      //
      // What it is NOT is a note. Three decaying sines at 566 / 1032 / 1673 was
      // the old version, and three sines with tidy decays is an instrument
      // being played — the sound of a glockenspiel, which is why a mechanism
      // built out of them sounds like a machine pretending. Steel is broadband:
      // it answers in *bands*, each narrow enough to have a pitch and wide
      // enough that the pitch is a smear, all of them inharmonic, none of them
      // dying at the same rate, and all of them sitting under a transient that
      // is over in eight milliseconds. So the modes below are noise through
      // narrow filters, not oscillators, and there is not one tuned frequency
      // in the whole event.
      const j = 0.982 + Math.random() * 0.036;
      const late = 0.006 + Math.random() * 0.009;

      // The blow, heard through four inches of door: three bands, the top one
      // an edge rather than a body, all of them gone in under ten milliseconds.
      slap(ctx, out, 1400 + v * 700, 1.0, [0.0004, 0.0085], 0.075);
      slap(ctx, out, 3300 + v * 900, 0.85, [0.0004, 0.007], 0.15);
      slap(ctx, out, 6400, 0.5, [0.0003, 0.0045], 0.055);

      // The disc answering: four bands, spread far apart, dying at four
      // different rates, brighter and tighter the faster the wheel is moving.
      clack(ctx, out, (2210 + v * 380) * j, 21, 0.034, 0.055, 0, 1024);
      clack(ctx, out, (3970 + v * 640) * j, 16, 0.024, 0.038, 0, 1024);
      clack(ctx, out, (5680 + v * 900) * j, 13, 0.016, 0.022, 0, 1024);
      // The low mode of the disc: short, quiet, and felt in the hand rather
      // than heard as a pitch.
      clack(ctx, out, 1120 * j, 24, 0.045, 0.026, 0, 1024);

      // The door behind the dial, one thud: the room's weight, not the notch's.
      tone(ctx, out, (188 + v * 16) * j, [0.0014, 0.055], 0.045, 'sine', 0.99);
      // The spring taking up, late and small. Take this away and the ticks
      // line up like a metronome; leave it in and they are a mechanism.
      clack(ctx, out, (1480 + v * 320) * j, 7, 0.02, 0.028, late, 1024);
      // The mass, only once the wheel is genuinely moving.
      if (v > 0.42) sub(ctx, out, 84 + v * 16, 46, [0.002, 0.07], (v - 0.42) * 0.13);
      // Once a revolution the drive cam's gate goes by: one notch deeper than
      // the rest, under the hand and under the sound.
      notches += 1;
      if (notches % 16 === 0) {
        tone(ctx, out, 186 * j, [0.002, 0.15], 0.09, 'sine', 0.99);
        clack(ctx, out, 388 * j, 9, 0.07, 0.05);
      }
    },

    clock() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      // An escapement, once a second, for as long as the vault is armed and
      // nobody's hand is on it. The tooth drops off the pallet and the wheel
      // is arrested a tooth later: one dry click with a little brass in it,
      // and the two pallets are cut differently, so the tick and the tock are
      // not the same event twice.
      tock = !tock;
      const j = 0.99 + Math.random() * 0.02;
      detent(ctx, out, tock ? 0.68 : 0.61, [0.0014, 0.03], 0.1, 2048);
      clack(ctx, out, (tock ? 3400 : 2870) * j, 9, 0.02, 0.05, 0.0016, 1024);
      clack(ctx, out, (tock ? 1430 : 1160) * j, 6, 0.055, 0.032, 0.004, 1024);
      if (tock) sub(ctx, out, 116, 72, [0.002, 0.06], 0.018);
    },

    click() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      // A switch, thrown: the contact closes and the case answers. It is the
      // smallest sound in the file on purpose — it is the sound of the sound
      // being allowed, not a fanfare for it.
      detent(ctx, out, 0.55, [0.0016, 0.024], 0.16, 2048);
      clack(ctx, out, 2650, 8, 0.045, 0.09, 0.0015, 1024);
      clack(ctx, out, 780, 5, 0.03, 0.04, 0.003, 1024);
    },

    land(i: number) {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      // The whole wheel arriving, not one ball: a harder blow, resonances an
      // octave down and ringing three times as long, and the mass underneath
      // all of it. Every letter stops at the same pitch — the pitch of the
      // disc and the room, which do not know which letter is landing. `i`
      // moves the level by a few per cent and nothing else, because the only
      // thing that should differ between four identical stops is how hard the
      // hand let go.
      const weight = 1;
      const played = 0.94 + clamp(i, 0, 3) * 0.02;
      const j = 0.992 + Math.random() * 0.016;
      // The same event as a tick, with the whole wheel behind it: the blow is
      // harder, the modes are an octave down, and they ring for three times as
      // long, because this is not one bearing — it is the disc coming to rest.
      slap(ctx, out, 980 / weight, 1.1, [0.001, 0.022], 0.13 * played);
      slap(ctx, out, 2600, 0.8, [0.0008, 0.014], 0.28 * played);
      slap(ctx, out, 5200, 0.5, [0.0006, 0.008], 0.15 * played);
      // The disc coming to rest, as bands rather than as notes: the same four
      // resonances a tick has, an octave's worth of distance apart, wider and
      // allowed to ring for five times as long because this is the whole wheel
      // arriving. Identical on all four stops — a lump of steel does not know
      // which letter just landed on it.
      clack(ctx, out, 318 * j, 11, 0.19, 0.115 * played, 0, 2048);
      clack(ctx, out, 737 * j, 16, 0.13, 0.075 * played, 0, 2048);
      clack(ctx, out, 1291 * j, 14, 0.08, 0.045 * played, 0, 2048);
      clack(ctx, out, 2109 * j, 11, 0.05, 0.028 * played, 0, 2048);
      // One low mode under them, so the stop has a floor.
      tone(ctx, out, 148 * j, [0.002, 0.22], 0.06 * played, 'sine', 0.99);
      thump(ctx, out, 320 / weight, [0.003, 0.17], 0.17 * played);
      sub(ctx, out, 80 / weight, 38, [0.003, 0.26], 0.1 * played);
    },

    bolt() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      // Shackle: a small rattle climbing, then a hard seat.
      for (let i = 0; i < 5; i += 1) {
        detent(ctx, out, 0.35 + i * 0.12, [0.002, 0.02], 0.1, 1024, i * 0.022);
      }
      detent(ctx, out, 0.6, [0.003, 0.1], 0.32, 4096, 0.13);
      // Where a bass note used to sit, the bolt seats: a hard knock with the
      // plate's ring in it, and no pitch that could be sung back.
      clack(ctx, out, 470, 5.5, 0.28, 0.16, 0.128);
      clack(ctx, out, 1180, 9, 0.16, 0.07, 0.134);
      // Bolt: a metallic knock with a ring in it — the ring is a band of
      // noise held by a filter, not a tone, because a tone here is a beep.
      clack(ctx, out, 190, 5.5, 0.075, 0.13, 0.128, 2048);
      clack(ctx, out, 760, 9, 0.3, 0.055, 0.128, 2048);
      // The whole plate settling into the frame.
      thump(ctx, out, 320, [0.006, 0.5], 0.3);
    },

    unlock() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const t0 = ctx.currentTime;
      // A bank of relays throwing in sequence, then the gears they let go.
      // The old version climbed a scale — seven notes, each a little higher,
      // which is a tune and not a mechanism. A mechanism is not in tune: it is
      // seven identical steel contacts closing at uneven intervals, and the
      // unevenness is the only thing carrying the sense of a sequence.
      [0, 0.041, 0.093, 0.14, 0.205, 0.238, 0.31].forEach((at, i) => {
        detent(ctx, out, 0.44 + (i % 3) * 0.09, [0.003, 0.045], 0.2 - i * 0.014, 1024, at);
        clack(ctx, out, 210 + i * 37, 6, 0.05, 0.05 - i * 0.004, at + 0.004, 1024);
      });

      // The shackle lifts: a band sweeping upward under a short envelope.
      const slide = ctx.createBufferSource();
      slide.buffer = ctx.createBuffer(1, 4096, ctx.sampleRate);
      slide.buffer.copyToChannel(noise.take(4096), 0);
      slide.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(700, t0);
      bp.frequency.exponentialRampToValueAtTime(2600, t0 + 0.3);
      bp.Q.value = 4;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t0);
      sg.gain.linearRampToValueAtTime(0.2, t0 + 0.03);
      sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
      slide.connect(bp);
      bp.connect(sg);
      sg.connect(out);
      slide.start(t0);
      slide.stop(t0 + 0.36);

      // The open: a low body that decays for a second and a half.
      const open = ctx.createBufferSource();
      open.buffer = ctx.createBuffer(1, 4096, ctx.sampleRate);
      open.buffer.copyToChannel(noise.take(4096), 0);
      open.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, t0);
      lp.frequency.exponentialRampToValueAtTime(180, t0 + 1.4);
      lp.Q.value = 0.6;
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.linearRampToValueAtTime(0.5, t0 + 0.04);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
      open.connect(lp);
      lp.connect(og);
      og.connect(out);
      open.start(t0);
      open.stop(t0 + 1.55);

      // Where a drone used to sit — a sine sweeping down to 32 Hz — the body
      // of the door does the same job as a lowpass noise sweep that is already
      // in the graph above. A vault's opening is air and mass, and neither of
      // those is an oscillator: this event now creates none, which is the
      // cleanest way to say that nothing in here is in a key.

      setWheel(0);
    },


    /**
     * The water's own sound. The footage is not played as a video: it is
     * decoded, routed into this graph and treated as a recording — a high pass
     * for the rumble, a shelf for the low end, a compressor to hold it, a send
     * into the same room as the mechanism, and a gain the picture rides.
     */
    attachMedia(el: HTMLMediaElement) {
      const ctx = boot();
      if (!ctx || !master) return;
      if (mediaEl === el && mediaGain) {
        el.muted = false;
        return;
      }
      try {
        const src = ctx.createMediaElementSource(el);
        // The film arrived about nine decibels under the one it replaces
        // (mean −35.6 dBFS against −26.3, peak −13.1 against −4.7), so the
        // water would have dropped out of the room the moment the picture
        // came up. The trim lives here, in the mix, and not in the file.
        const trim = ctx.createGain();
        trim.gain.value = 2.6;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 42;
        const shelf = ctx.createBiquadFilter();
        shelf.type = 'lowshelf';
        shelf.frequency.value = 180;
        shelf.gain.value = 3.5;
        const presence = ctx.createBiquadFilter();
        presence.type = 'highshelf';
        presence.frequency.value = 4200;
        presence.gain.value = -1.5;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -22;
        comp.knee.value = 18;
        comp.ratio.value = 3.5;
        comp.attack.value = 0.006;
        comp.release.value = 0.22;
        const g = ctx.createGain();
        g.gain.value = 0.0001;
        src.connect(trim);
        trim.connect(hp);
        hp.connect(shelf);
        shelf.connect(presence);
        presence.connect(comp);
        comp.connect(g);
        g.connect(master);
        try {
          const send = ctx.createGain();
          send.gain.value = 0.25;
          const room = ctx.createConvolver();
          room.buffer = roomIR(ctx, 2.6);
          g.connect(send);
          send.connect(room);
          room.connect(master);
        } catch { /* dry is fine */ }
        mediaEl = el;
        mediaGain = g;
        el.muted = false;
        el.volume = 1;
        resume();
      } catch {
        /* no media source: the picture still runs, silently */
      }
    },

    /** The picture rides the water: no water on screen, no water in the mix. */
    mediaAt(level: number) {
      const ctx = ac;
      if (!ctx || !mediaGain) return;
      const v = clamp(level, 0, 1);
      mediaGain.gain.setTargetAtTime(Math.pow(v, 0.8) * 0.85, ctx.currentTime, 0.09);
    },

    dispose() {
      disposed = true;
      mediaGain = null;
      mediaEl = null;
      wheel?.stop();
      grains?.stop();
      body?.stop();
      bearing?.stop();
      wheel = null;
      grains = null;
      body = null;
      bearing = null;
      noise.reset();
      // Let the last of the water ring out over the homepage before the
      // context goes — closing it would cut the finale dead.
      const old = ac;
      ac = null;
      master = null;
      enabled = false;
      if (old) window.setTimeout(() => { void old.close().catch(() => {}); }, 2200);
    },
  };
}
