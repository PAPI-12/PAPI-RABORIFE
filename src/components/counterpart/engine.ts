import { ask, configured, hangUp, TalkError, warmUp, type Problem } from './space';
import { canHear, Ear, Voice } from './speech';

/**
 * The conversation itself: one transcript, two ways of having it.
 *
 * It takes turns. The visitor speaks or types, the words go to the Space, the
 * answer comes back in pieces and, in a spoken conversation, the browser reads
 * it out. Everything lives in this object: closing it forgets it all.
 */

export type Phase = 'asking' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'ready' | 'ended' | 'error';
export type Mode = 'voice' | 'text';
export type Turn = { id: string; who: 'visitor' | 'ai'; text: string; state: 'open' | 'done' | 'cut' };
export type Snapshot = {
  mode: Mode;
  phase: Phase;
  turns: Turn[];
  sound: boolean;
  /** Why thinking is taking long: the Space was asleep, or the free GPU is busy. */
  wait: 'waking' | 'queue' | null;
  problem: Problem | null;
  back?: string;
};

export const GREETING =
  "Hey, welcome to my portfolio. I'm Papi's AI counterpart. You can ask me anything about his work, his design journey, the projects he's worked on or how he approaches creativity. Or just have a conversation with me. What would you like to know?";

export const MAX_MESSAGE = 600;
const HISTORY = 12;
const SLOW_MS = 7000;
const LONGEST_WAIT_MS = 90_000;

const fresh = (mode: Mode): Snapshot => ({ mode, phase: 'ready', turns: [], sound: true, wait: null, problem: null });

export class Engine {
  private snap: Snapshot = fresh('text');
  private listeners = new Set<() => void>();
  private ear = new Ear();
  private voice = new Voice();
  private job: AbortController | null = null;
  private warm: AbortController | null = null;
  private count = 0;
  private pulse = 0;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  get = () => this.snap;

  private set(next: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...next };
    this.listeners.forEach((fn) => fn());
  }
  private put(who: Turn['who'], text: string, state: Turn['state']) {
    const id = `t${++this.count}`;
    this.set({ turns: [...this.snap.turns, { id, who, text, state }] });
    return id;
  }
  private patch(id: string, next: Partial<Turn>) { this.set({ turns: this.snap.turns.map((t) => (t.id === id ? { ...t, ...next } : t)) }); }

  /** Stop hearing, speaking and asking. What was half said stays, marked as cut. */
  private quiet() {
    this.job?.abort();
    this.job = null;
    this.ear.close();
    this.voice.stop();
    this.pulse = 0;
    this.set({ wait: null, turns: this.snap.turns.flatMap((t) => (t.state !== 'open' ? [t] : t.text && t.who === 'ai' ? [{ ...t, state: 'cut' as const }] : [])) });
  }

  private fail(error: unknown) {
    this.quiet();
    const known = error instanceof TalkError ? error : new TalkError('failed');
    this.set({ phase: 'error', problem: known.problem, back: known.back });
  }

  private open(mode: Mode, turns: Turn[]) {
    this.quiet();
    this.set({ ...fresh(mode), turns, sound: this.snap.sound });
    if (!configured()) { this.fail(new TalkError('not_configured')); return false; }
    this.warm ??= new AbortController();
    warmUp(this.warm.signal);
    return true;
  }

  /* ---------------------------------------------------------- voice */

  /** Call from inside a click: phones only let a page speak after one. */
  speak(keep = false) {
    const turns = keep ? this.snap.turns.filter((t) => t.state !== 'open') : [];
    this.voice.prime();
    if (!this.open('voice', turns)) return;
    if (!canHear()) { this.fail(new TalkError('unsupported')); return; }
    if (turns[turns.length - 1]?.who === 'visitor') void this.answer();
    else if (turns.length) this.listen();
    else {
      const job = (this.job = new AbortController());
      this.put('ai', GREETING, 'done');
      this.say(job);
      if (this.snap.sound) this.voice.feed(GREETING, true); else this.settle(job);
    }
  }

  /** Get ready to read an answer out. */
  private say(job: AbortController) {
    this.voice.begin();
    this.voice.onStart = () => { if (this.job === job) this.set({ phase: 'speaking', wait: null }); };
    this.voice.onIdle = () => this.settle(job);
  }

  /** The answer has been heard: over to the visitor. */
  private settle(job: AbortController) {
    if (this.job !== job) return;
    this.job = null;
    // With a phone, or when reading along in silence, wait to be tapped.
    if (this.snap.mode === 'voice' && this.snap.sound && window.matchMedia('(pointer: fine)').matches) this.listen();
    else this.set({ phase: 'ready' });
  }

  private listen() {
    this.quiet();
    this.set({ phase: 'asking' });
    let id = '';
    this.ear.listen({
      onOpen: () => this.set({ phase: 'listening' }),
      onWords: (text) => {
        if (id) this.patch(id, { text }); else id = this.put('visitor', text, 'open');
        this.set({ phase: 'hearing' });
      },
      onDone: (text) => {
        if (!text) { this.quiet(); this.set({ phase: 'ready' }); return; }
        if (id) this.patch(id, { text: text.slice(0, MAX_MESSAGE), state: 'done' }); else this.put('visitor', text.slice(0, MAX_MESSAGE), 'done');
        void this.answer();
      },
      onFail: (problem) => this.fail(new TalkError(problem)),
    });
  }

  /** The microphone button: start, finish, or cut in. */
  tap() {
    const { phase } = this.snap;
    if (phase === 'listening' || phase === 'hearing' || phase === 'asking') this.ear.end();
    else { this.voice.prime(); this.listen(); }
  }

  /* ------------------------------------------------------- both ways */

  write(keep = false) {
    const turns = keep ? this.snap.turns.filter((t) => t.state !== 'open') : [];
    if (!this.open('text', turns)) return;
    if (!turns.length) this.put('ai', GREETING, 'done');
    // Moved over with a question still hanging: answer it here.
    if (turns[turns.length - 1]?.who === 'visitor') void this.answer();
  }

  /** Say something in words, in either mode. */
  tell(raw: string) {
    const text = raw.trim().slice(0, MAX_MESSAGE);
    if (!text || this.snap.phase === 'error') return;
    if (this.snap.mode === 'voice') this.voice.prime();
    this.quiet();
    this.put('visitor', text, 'done');
    void this.answer();
  }

  /** Stop the current reply where it is. */
  hush() { this.quiet(); this.set({ phase: 'ready' }); }

  private async answer() {
    const job = (this.job = new AbortController());
    const mine = () => this.job === job;
    const aloud = () => this.snap.mode === 'voice' && this.snap.sound;
    const turns = this.snap.turns.slice(-HISTORY).map(({ who, text }) => ({ who, text }));
    this.set({ phase: 'thinking', wait: null, problem: null });
    if (aloud()) this.say(job);
    let id = '';
    let asleep = false;
    // Never leave someone looking at "Thinking" without a word, or for ever.
    const slow = window.setTimeout(() => { if (mine() && !id && !asleep) this.set({ wait: 'queue' }); }, SLOW_MS);
    let limit = 0;
    const patience = () => { window.clearTimeout(limit); limit = window.setTimeout(() => { if (mine()) this.fail(new TalkError('busy')); }, LONGEST_WAIT_MS); };
    patience();
    try {
      let text = '';
      for await (text of ask(turns, job.signal, () => { asleep = true; patience(); if (mine()) this.set({ wait: 'waking' }); })) {
        if (!mine()) return;
        this.pulse = 1;
        if (id) this.patch(id, { text }); else id = this.put('ai', text, 'open');
        if (aloud()) this.voice.feed(text, false); else this.set({ phase: 'speaking', wait: null });
      }
      if (!mine()) return;
      this.patch(id, { text: text.trim(), state: 'done' });
      if (aloud()) this.voice.feed(text, true); else this.settle(job);
    } catch (error) {
      if (mine()) this.fail(error);
    } finally {
      window.clearTimeout(slow);
      window.clearTimeout(limit);
    }
  }

  /* ------------------------------------------------------ controls */

  toggleSound() {
    const sound = !this.snap.sound;
    this.set({ sound });
    if (this.snap.mode !== 'voice' || !this.job) return;
    // Brought back part way: it reads this answer from the top.
    if (sound) { this.say(this.job); return; }
    // Silenced part way: the words keep coming, and the visitor's turn follows them.
    this.voice.stop();
    if (this.snap.turns[this.snap.turns.length - 1]?.state === 'done' && this.snap.phase === 'speaking') this.settle(this.job);
  }

  finish() { this.quiet(); this.set({ phase: 'ended' }); }

  close() {
    this.quiet();
    this.warm?.abort();
    this.ear.dispose();
    hangUp();
    this.listeners.clear();
  }

  /** What moves the face: who is making a sound, how open, how wide. */
  mouth(): { who: 'visitor' | 'ai'; open: number; wide: number } | null {
    const { phase, mode, sound } = this.snap;
    if (phase === 'listening' || phase === 'hearing') return { who: 'visitor', open: this.ear.level(), wide: 0 };
    if (phase !== 'speaking') return null;
    if (mode === 'voice' && sound) return { who: 'ai', ...this.voice.mouth() };
    this.pulse *= 0.92;
    return { who: 'ai', open: this.pulse * 0.5, wide: 0 };
  }
}
