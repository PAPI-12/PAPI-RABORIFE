import type { Problem } from './space';

/**
 * The browser's own hearing and speaking. No service of this site is involved:
 * Ear is SpeechRecognition, Voice is SpeechSynthesis.
 */

type Recognition = EventTarget & {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start: () => void; stop: () => void; abort: () => void;
};
type Heard = Event & { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const recogniser = () => (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
export const canHear = () => !!recogniser();

/** Phones let one thing at a time use the microphone, so only desktop Chromium also gets a level. */
const canMeasure = () => 'chrome' in window && window.matchMedia('(pointer: fine)').matches && !!navigator.mediaDevices?.getUserMedia;

const FAILURES: Record<string, Problem> = {
  'not-allowed': 'mic_denied', 'audio-capture': 'mic_missing', 'service-not-allowed': 'no_service', network: 'no_service', 'language-not-supported': 'no_service',
};
const NO_WORDS_MS = 12_000;
const LONGEST_MS = 45_000;

type EarHooks = { onOpen: () => void; onWords: (text: string) => void; onDone: (text: string) => void; onFail: (problem: Problem) => void };

export class Ear {
  private current: { end: () => void; drop: () => void } | null = null;
  private ctx: AudioContext | null = null;
  private meter: AnalyserNode | null = null;
  private samples = new Float32Array(1024);
  private beat = 0;

  listen(hooks: EarHooks) {
    this.close();
    const Recogniser = recogniser();
    if (!Recogniser) { hooks.onFail('unsupported'); return; }
    let live = true;
    let text = '';
    let stream: MediaStream | null = null;
    let rec: Recognition | null = null;
    let timer = 0;
    const longest = window.setTimeout(() => rec?.stop(), LONGEST_MS);

    const finish = () => {
      live = false;
      window.clearTimeout(timer);
      window.clearTimeout(longest);
      stream?.getTracks().forEach((t) => t.stop());
      this.meter?.disconnect();
      this.meter = null;
      this.current = null;
    };
    const over = (tell: () => void) => { if (live) { finish(); tell(); } };
    this.current = {
      end: () => {
        if (!rec) { over(() => hooks.onDone(text)); return; }
        rec.stop();
        // Some browsers never say they have stopped.
        window.clearTimeout(timer);
        timer = window.setTimeout(() => over(() => hooks.onDone(text)), 2500);
      },
      drop: () => { const r = rec; finish(); r?.abort(); },
    };

    const start = () => {
      rec = new Recogniser();
      rec.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.addEventListener('start', () => {
        if (!live) return;
        hooks.onOpen();
        timer = window.setTimeout(() => rec?.stop(), NO_WORDS_MS);
      });
      rec.addEventListener('result', (e) => {
        if (!live) return;
        window.clearTimeout(timer);
        text = Array.from((e as Heard).results, (r) => r[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
        this.beat = 1;
        if (text) hooks.onWords(text);
      });
      rec.addEventListener('error', (e) => {
        const problem = FAILURES[(e as Event & { error: string }).error];
        // Silence and being stopped are not failures: 'end' follows them.
        if (problem) over(() => hooks.onFail(problem));
      });
      rec.addEventListener('end', () => over(() => hooks.onDone(text)));
      try { rec.start(); } catch { over(() => hooks.onFail('no_service')); }
    };

    if (!canMeasure()) { start(); return; }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
      if (!live) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      this.ctx ??= new AudioContext();
      void this.ctx.resume();
      this.meter = this.ctx.createAnalyser();
      this.meter.fftSize = this.samples.length;
      this.ctx.createMediaStreamSource(s).connect(this.meter);
      start();
    }, (error: DOMException) => {
      if (!live) return;
      if (error.name === 'NotAllowedError') over(() => hooks.onFail('mic_denied'));
      else if (error.name === 'NotFoundError') over(() => hooks.onFail('mic_missing'));
      else start();
    });
  }

  /** The visitor says they have finished. */
  end() { this.current?.end(); }
  /** Forget it. */
  close() { this.current?.drop(); }
  dispose() { this.close(); void this.ctx?.close(); this.ctx = null; }

  /** 0 to 1: the real microphone where it can be measured, otherwise a beat per word heard. */
  level() {
    if (!this.meter) { this.beat *= 0.93; return this.current ? this.beat * 0.6 : 0; }
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 7);
  }
}

/* ------------------------------------------------------------- speaking */

const LONGEST = 180;

/** Whole sentences ready to be said, and how far they reach. Chrome cuts off long ones, so those are split. */
export const takeSentences = (text: string, from: number, all: boolean): { said: string[]; to: number } => {
  const rest = text.slice(from);
  let end = all ? rest.length : 0;
  // A full stop only counts once something follows it, or "3." might become "3.5".
  if (!all) for (const m of rest.matchAll(/[.!?]["')\]]*\s+/g)) end = m.index + m[0].length;
  const said: string[] = [];
  for (const sentence of rest.slice(0, end).match(/[^.!?]+(?:[.!?]+["')\]]*(?=\s|$)|[.!?]+|$)(?:\s+|$)?/g) ?? []) {
    const last = said[said.length - 1];
    // "e.g" and "3.5" come apart at the dot: put them back.
    if (last && !/\s$/.test(last)) said[said.length - 1] = last + sentence;
    else said.push(sentence);
  }
  const pieces = said.flatMap((s) => {
    const out: string[] = [];
    while (s.length > LONGEST) {
      const cut = Math.max(s.lastIndexOf(', ', LONGEST), s.lastIndexOf('; ', LONGEST), s.lastIndexOf(': ', LONGEST)) + 1 || s.lastIndexOf(' ', LONGEST) || LONGEST;
      out.push(s.slice(0, cut));
      s = s.slice(cut);
    }
    return [...out, s];
  }).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
  return { said: pieces, to: from + end };
};

const MEN = /luke|daniel|male\b|ryan|guy|andrew|brian|christopher|thomas|arthur|aaron|rishi|david|mark|george|james|oliver|gordon/i;
const TOYS = /albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|junior|organ|ralph|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i;
export const pickVoice = <T extends { name: string; lang: string }>(voices: T[]): T | null => {
  const score = (v: T) => (/female/i.test(v.name) ? -2 : MEN.test(v.name) ? 6 : 0)
    + (/natural|online|neural|premium|enhanced|google/i.test(v.name) ? 3 : 0)
    + (/en.za/i.test(v.lang) ? 3 : /en.gb/i.test(v.lang) ? 1 : 0) - (TOYS.test(v.name) ? 12 : 0);
  return voices.filter((v) => /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] ?? null;
};

/** How open and how wide a mouth is for a letter. */
const SHAPES: Record<string, [open: number, wide: number]> = {
  a: [0.85, 0.1], o: [0.7, -0.6], e: [0.5, 0.5], i: [0.4, 0.7], u: [0.38, -0.7], y: [0.35, 0.6], w: [0.25, -0.8], r: [0.28, -0.2], l: [0.32, 0.1],
  m: [0, 0], b: [0, 0], p: [0, 0], f: [0.08, 0.2], v: [0.08, 0.2], ' ': [0.05, 0], ',': [0, 0], '.': [0, 0],
};
const REST: [number, number] = [0.2, 0.2];
const LETTERS_PER_SECOND = 15;

export class Voice {
  private queue: string[] = [];
  private taken = 0;
  private more = false;
  private run = 0;
  private busy = false;
  private now: { text: string; at: number; since: number; exact: boolean } | null = null;
  private watch = 0;
  /** Chrome forgets utterances nobody holds on to, along with their events. */
  private held: SpeechSynthesisUtterance | null = null;
  onStart = () => {};
  onIdle = () => {};

  static available = () => 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

  /** Inside a click, or phones stay silent when the answer comes. */
  prime() {
    if (!Voice.available()) return;
    speechSynthesis.cancel();
    speechSynthesis.getVoices();
    const hush = new SpeechSynthesisUtterance(' ');
    hush.volume = 0;
    speechSynthesis.speak(hush);
  }

  begin() { this.stop(); this.more = true; }

  /** The answer so far. Each sentence is said as soon as it is whole. */
  feed(text: string, all: boolean) {
    const { said, to } = takeSentences(text, this.taken, all);
    this.taken = to;
    this.queue.push(...said);
    if (all) this.more = false;
    if (!this.busy) this.next();
  }

  private next() {
    window.clearTimeout(this.watch);
    this.now = null;
    const text = this.queue.shift();
    if (!text) { this.busy = false; if (!this.more) this.onIdle(); return; }
    this.busy = true;
    const run = this.run;
    if (!Voice.available()) { this.queue = []; this.busy = false; this.next(); return; }
    const u = (this.held = new SpeechSynthesisUtterance(text));
    const voice = pickVoice(speechSynthesis.getVoices());
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? 'en-US';
    const on = (fn: () => void) => () => { if (run === this.run && this.held === u) fn(); };
    const guard = (ms: number) => {
      window.clearTimeout(this.watch);
      this.watch = window.setTimeout(on(() => { this.held = null; speechSynthesis.cancel(); this.next(); }), ms);
    };
    u.onstart = on(() => {
      this.now = { text, at: 0, since: performance.now(), exact: false };
      guard(8000 + text.length * 160);
      this.onStart();
    });
    u.onboundary = (e) => on(() => { if (e.name !== 'sentence') this.now = { text, at: e.charIndex, since: performance.now(), exact: true }; })();
    u.onend = on(() => this.next());
    u.onerror = on(() => this.next());
    guard(6000);
    speechSynthesis.speak(u);
  }

  stop() {
    this.run += 1;
    this.queue = [];
    this.taken = 0;
    this.more = false;
    this.busy = false;
    this.now = null;
    this.held = null;
    window.clearTimeout(this.watch);
    if (Voice.available()) speechSynthesis.cancel();
  }

  /** Browsers do not let a page hear their voice, so the mouth reads along instead. */
  mouth(): { open: number; wide: number } {
    if (!this.now) return { open: 0, wide: 0 };
    const { text, at, since, exact } = this.now;
    let i = at + ((performance.now() - since) / 1000) * LETTERS_PER_SECOND;
    if (exact) {
      // Never past the word being said: the next one announces itself.
      const gap = text.slice(at).search(/\s/);
      if (gap >= 0) i = Math.min(i, at + gap);
    }
    if (i >= text.length) return { open: 0, wide: 0 };
    const [open, wide] = SHAPES[text[Math.floor(i)].toLowerCase()] ?? REST;
    return { open, wide };
  }
}
