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
 *   1. The detent — one ball bearing falling into a notch. A narrow band of
 *      noise, three resonances deep (the ring is not one lump of metal), a
 *      few milliseconds long. Its pitch rises with the speed of the turn,
 *      which is what makes it read as *speed* instead of as a loop, and its
 *      level never moves with speed at all — a wheel turning fast is not
 *      louder, there are simply more of them.
 *   2. The wheel — filtered noise tracking the pointer's velocity, the filter
 *      sweeping with speed so that acceleration changes the colour of the
 *      scrape and not only its loudness.
 *   3. Dry friction — a quiet crackle of grains, so a slow, deliberate turn
 *      still has grit under it.
 *   4. Weight — a low body that only really moves once the whole mechanism is
 *      moving. This is the difference between a click wheel and a bank vault.
 *
 * And the moments that are metal on metal rather than detents: a letter
 * dropping onto its notch, the shackle, the bolt, the open, the water, the
 * glass.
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

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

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

export type VaultSound = {
  /** Sound on or off. A true value resumes the context — call it from a press. */
  setEnabled(on: boolean): void;
  /** The wheel turned past one notch. `vel` is how hard it is being turned, 0-1. */
  tick(vel?: number): void;
  /**
   * The whole mechanism's current speed, 0-1 — called every frame. This is
   * what carries the scrape, the grain and the weight under the ticks; the
   * ticks alone are only the top of it.
   */
  setSpeed(vel: number): void;
  /** The whole wheel came to rest against a detent. */
  land(i: number): void;
  /** The shackle lifts, the plate settles. */
  bolt(): void;
  /** The mechanism letting go. */
  unlock(): void;
  /** A letter going down the C's throat. */
  chomp(): void;
  /** The water. */
  splash(): void;
  /** The glass. */
  glass(): void;
  dispose(): void;
};

export function createVaultSound(): VaultSound {
  let ac: AudioContext | null = null;
  let master: GainNode | null = null;
  let wheel: Voice | null = null;
  let grains: Voice | null = null;
  let body: Voice | null = null;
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
    return ac;
  };

  /** The context has to be resumed from inside a gesture to make any sound. */
  const resume = () => {
    const ctx = boot();
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => {});
  };

  /** Build the three continuous voices once the context exists. */
  const voices = () => {
    const ctx = ac;
    const out = master;
    if (!ctx || !out) return;
    if (!wheel) wheel = noiseVoice(ctx, out, 4096, 'bandpass', 1100, 0.9);
    if (!grains) grains = noiseVoice(ctx, out, 2048, 'highpass', 3200, 0.4);
    if (!body) body = noiseVoice(ctx, out, 4096, 'lowpass', 170, 0.5);
  };

  /** Ride the continuous voices to the pointer's current speed. */
  const setWheel = (vel: number) => {
    const ctx = ac;
    if (!ctx || !wheel) return;
    const v = clamp(vel, 0, 1);
    const now = ctx.currentTime;
    // Audible, never loud enough to bury the detents: the tick is the thing
    // you are listening to, the scrape is the thing you are feeling.
    wheel.gain.gain.setTargetAtTime(v * 0.085, now, 0.02);
    wheel.filter.frequency.setTargetAtTime(700 + v * 3400, now, 0.03);
    body?.gain.gain.setTargetAtTime(Math.pow(v, 1.4) * 0.16, now, 0.05);
    grains?.gain.gain.setTargetAtTime(v * 0.02, now, 0.06);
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
    },

    tick(vel = 0) {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const v = clamp(vel, 0, 1);
      // A burst, not a single click: two or three grains a few milliseconds
      // apart is what makes a wheel sound like it has balls in it rather than
      // like a metronome.
      const grainsInBurst = v > 0.55 ? 3 : v > 0.2 ? 2 : 1;
      const gap = 0.0044 - v * 0.0018;
      for (let i = 0; i < grainsInBurst; i += 1) {
        const at = ctx.currentTime + i * gap;
        const lvl = 0.05 * (1 - i * 0.34);

        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1024, ctx.sampleRate);
        src.buffer.copyToChannel(noise.take(1024), 0);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1500 + v * 1300;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.linearRampToValueAtTime(lvl, at + 0.0012);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.012);
        src.connect(hp);
        hp.connect(g);
        g.connect(out);
        src.start(at);
        src.stop(at + 0.03);

        // Three resonances, none of them harmonic — a ring, not a fork.
        [1, 2.7, 5.3].forEach((ratio, r) => {
          const band = ctx.createBiquadFilter();
          band.type = 'bandpass';
          band.Q.value = 12 + r * 5;
          band.frequency.value = (2300 + v * 1900) * ratio;
          const lvl2 = 0.06 * [1, 0.45, 0.2][r];
          const rg = ctx.createGain();
          rg.gain.setValueAtTime(0.0001, at);
          rg.gain.linearRampToValueAtTime(lvl2, at + 0.0012);
          rg.gain.exponentialRampToValueAtTime(0.0001, at + 0.009);
          g.connect(band);
          band.connect(rg);
          rg.connect(out);
        });
      }
    },

    land(i: number) {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      // The heavier the letter, the lower and longer the landing: C is the
      // wordmark's weight, P the lightest.
      const weight = [1.15, 1, 0.92, 0.86][clamp(i, 0, 3)];
      detent(ctx, out, 0.2, [0.004, 0.05], 0.34 / weight);
      tone(ctx, out, midi(43) / weight, [0.004, 0.11], 0.1, 'sine', 0.72);
      slap(ctx, out, 900, 0.8, [0.004, 0.085], 0.16);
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
      tone(ctx, out, midi(38), [0.006, 0.3], 0.13, 'triangle', 0.55);
      // Bolt: a metallic knock with a ring in it.
      tone(ctx, out, 190, [0.002, 0.07], 0.12, 'square', 0.8);
      tone(ctx, out, 760, [0.002, 0.34], 0.05, 'triangle', 1.24);
      // The whole plate settling into the frame.
      thump(ctx, out, 320, [0.006, 0.5], 0.3);
    },

    unlock() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const t0 = ctx.currentTime;
      // Gears finding each other: a rising series, each one a little higher.
      [1, 1.19, 1.41, 1.68, 2, 2.38, 2.83].forEach((r, i) => {
        detent(ctx, out, 0.5 + i * 0.07, [0.003, 0.05], 0.24 - i * 0.02, 1024, i * 0.048);
        tone(ctx, out, midi(50) * r * 0.5, [0.01, 0.1], 0.03, 'triangle', 1.01, i * 0.048);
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

      // A slow, deep note under it — the vault's own pitch.
      const drone = ctx.createOscillator();
      drone.type = 'sine';
      drone.frequency.setValueAtTime(midi(26), t0);
      drone.frequency.linearRampToValueAtTime(midi(24), t0 + 1.4);
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.0001, t0);
      dg.gain.linearRampToValueAtTime(0.16, t0 + 0.08);
      dg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
      drone.connect(dg);
      dg.connect(out);
      drone.start(t0);
      drone.stop(t0 + 1.55);

      setWheel(0);
    },


    chomp() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const t0 = ctx.currentTime;
      // A wet, low gulp: a short body drop with a filtered slap on top.
      thump(ctx, out, 420, [0.008, 0.22], 0.36);
      slap(ctx, out, 620, 1.4, [0.006, 0.13], 0.24);
      tone(ctx, out, 150, [0.008, 0.26], 0.16, 'sine', 0.42);
      // The swallow going down.
      const g = ctx.createBufferSource();
      g.buffer = ctx.createBuffer(1, 4096, ctx.sampleRate);
      g.buffer.copyToChannel(noise.take(4096), 0);
      g.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3;
      bp.frequency.setValueAtTime(1800, t0);
      bp.frequency.exponentialRampToValueAtTime(320, t0 + 0.3);
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.0001, t0);
      gg.gain.linearRampToValueAtTime(0.28, t0 + 0.02);
      gg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
      g.connect(bp);
      bp.connect(gg);
      gg.connect(out);
      g.start(t0);
      g.stop(t0 + 0.36);
    },

    splash() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const t0 = ctx.currentTime;

      // The burst: white through a filter that opens and then closes, so the
      // water arrives as a wall and leaves as a hiss.
      const burst = ctx.createBufferSource();
      burst.buffer = ctx.createBuffer(1, 8192, ctx.sampleRate);
      burst.buffer.copyToChannel(noise.take(8192), 0);
      burst.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.5;
      lp.frequency.setValueAtTime(600, t0);
      lp.frequency.exponentialRampToValueAtTime(9000, t0 + 0.12);
      lp.frequency.exponentialRampToValueAtTime(1400, t0 + 1.4);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t0);
      bg.gain.linearRampToValueAtTime(0.48, t0 + 0.05);
      bg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);
      burst.connect(hp);
      hp.connect(lp);
      lp.connect(bg);
      bg.connect(out);
      burst.start(t0);
      burst.stop(t0 + 1.65);

      // The body of the water — a low whoosh carrying the mass.
      const mass = ctx.createBufferSource();
      mass.buffer = ctx.createBuffer(1, 4096, ctx.sampleRate);
      mass.buffer.copyToChannel(noise.take(4096), 0);
      mass.loop = true;
      const mlp = ctx.createBiquadFilter();
      mlp.type = 'lowpass';
      mlp.frequency.setValueAtTime(400, t0);
      mlp.frequency.exponentialRampToValueAtTime(120, t0 + 1.2);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(0.0001, t0);
      mg.gain.linearRampToValueAtTime(0.4, t0 + 0.06);
      mg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
      mass.connect(mlp);
      mlp.connect(mg);
      mg.connect(out);
      mass.start(t0);
      mass.stop(t0 + 1.55);

      // Droplets: high, short, scattered across the first second.
      for (let i = 0; i < 26; i += 1) {
        tone(ctx, out, 1400 + Math.random() * 3200, [0.002, 0.03 + Math.random() * 0.05],
          0.05 * (1 - i / 34), 'sine', 1.9, 0.06 + Math.pow(i / 26, 1.7) * 1.1);
      }
    },

    glass() {
      const l = live();
      if (!l) return;
      resume();
      const { ctx, out } = l;
      const t0 = ctx.currentTime;
      // A thin sheet of glass singing as the water leaves it.
      [1, 2.02, 3.31, 4.9].forEach((r, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 1180 * r;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.05 / (i + 1), t0 + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9 - i * 0.25);
        osc.connect(g);
        g.connect(out);
        osc.start(t0);
        osc.stop(t0 + 2);
      });
      // The last of the water running off.
      const run = ctx.createBufferSource();
      run.buffer = ctx.createBuffer(1, 4096, ctx.sampleRate);
      run.buffer.copyToChannel(noise.take(4096), 0);
      run.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(4000, t0);
      hp.frequency.exponentialRampToValueAtTime(900, t0 + 1.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.1, t0 + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.7);
      run.connect(hp);
      hp.connect(g);
      g.connect(out);
      run.start(t0);
      run.stop(t0 + 1.75);
    },

    dispose() {
      disposed = true;
      wheel?.stop();
      grains?.stop();
      body?.stop();
      wheel = null;
      grains = null;
      body = null;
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
