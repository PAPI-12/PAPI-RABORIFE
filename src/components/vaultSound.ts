/**
 * The sound of the vault, synthesised — no audio files to download.
 *
 * Silent until switched on. The AudioContext is only ever created or resumed
 * from a press, which is what browsers require.
 */
export type VaultSound = {
  setEnabled: (on: boolean) => void;
  /** A dial passing one of its marks. */
  tick: () => void;
  /** Letter `i` clicking home; each one a step higher than the last. */
  land: (i: number) => void;
  /** The bolt of the P sliding shut. */
  bolt: () => void;
  /** The O turning lime. */
  unlock: () => void;
  /** The colour sweeping out and the homepage opening. */
  open: () => void;
  dispose: () => void;
};

const STEPS = [392, 493.88, 587.33, 783.99];

export const createVaultSound = (): VaultSound => {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let enabled = false;
  let lastTick = 0;

  const setEnabled = (on: boolean) => {
    enabled = on;
    if (on && !ctx && typeof window.AudioContext === 'function') {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (on) ctx?.resume().catch(() => {});
    if (ctx && master) master.gain.setTargetAtTime(on ? 0.55 : 0, ctx.currentTime, 0.03);
  };

  /** A gain that rises to `peak` and dies away; everything is shaped by it. */
  const envelope = (at: number, attack: number, peak: number, length: number) => {
    const g = ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    g.connect(master!);
    return g;
  };

  const tone = (type: OscillatorType, from: number, to: number, peak: number, length: number, delay = 0, attack = 0.004) => {
    if (!enabled || !ctx) return;
    const at = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + length * 0.7);
    o.connect(envelope(at, attack, peak, length));
    o.start(at);
    o.stop(at + length + 0.02);
  };

  const hiss = (from: number, to: number, q: number, peak: number, length: number, attack: number) => {
    if (!enabled || !ctx || !noise) return;
    const at = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + length);
    n.connect(f);
    f.connect(envelope(at, attack, peak, length));
    n.start(at, Math.random() * 0.4);
    n.stop(at + length + 0.02);
  };

  return {
    setEnabled,
    tick: () => {
      // A fast spin blurs into a purr rather than a machine gun.
      const now = performance.now();
      if (now - lastTick < 28) return;
      lastTick = now;
      hiss(3200, 2400, 3, 0.22, 0.03, 0.001);
    },
    land: (i) => {
      tone('sine', 170, 62, 0.6, 0.2);
      hiss(1500, 700, 1.2, 0.35, 0.06, 0.001);
      tone('sine', STEPS[i], STEPS[i], 0.13, 0.75, 0.02);
    },
    bolt: () => {
      hiss(500, 1300, 2, 0.3, 0.3, 0.12);
      tone('sine', 120, 45, 0.8, 0.34, 0.27);
    },
    unlock: () => {
      [392, 587.33, 783.99, 987.77].forEach((f, i) => tone('sine', f, f, 0.11, 1.8, i * 0.07, 0.03));
    },
    open: () => hiss(240, 2600, 0.7, 0.32, 1.7, 0.7),
    dispose: () => {
      const old = ctx;
      ctx = null;
      // Let the last sound ring out over the homepage before closing.
      if (old) window.setTimeout(() => { old.close().catch(() => {}); }, 1800);
    },
  };
};
