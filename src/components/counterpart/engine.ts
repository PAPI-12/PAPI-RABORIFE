import { openLine, problemFrom, VoiceError, type Line, type Problem, type RealtimeEvent } from './realtime';

/**
 * The conversation itself: one transcript, two ways of having it.
 *
 * Voice is a live WebRTC line; writing is a streamed request. Both read and
 * write the same list of turns, so a visitor can move between them without
 * starting again. Everything lives in this object: closing it forgets it all.
 */

export type Phase =
  | 'asking' | 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking'
  | 'ready' | 'ended' | 'error';
export type Mode = 'voice' | 'text';
export type Turn = { id: string; who: 'visitor' | 'ai'; text: string; state: 'open' | 'done' | 'cut' };
export type Ending = 'visitor' | 'quiet' | 'time';
export type Snapshot = {
  mode: Mode;
  phase: Phase;
  turns: Turn[];
  mic: boolean;
  sound: boolean;
  problem: Problem | null;
  ending: Ending | null;
  /** The last minute of a voice call. */
  closing: boolean;
};

export const GREETING =
  "Hey, welcome to my portfolio. I'm Papi's AI counterpart. You can ask me anything about his work, his design journey, the projects he's worked on or how he approaches creativity. Or just have a conversation with me. What would you like to know?";

export const MAX_MESSAGE = 1000;
const QUIET_MS = 75_000;
const CALL_MS = 10 * 60_000;
const HISTORY = 20;

const fresh = (mode: Mode): Snapshot => ({
  mode, phase: mode === 'voice' ? 'asking' : 'ready', turns: [], mic: true, sound: true, problem: null, ending: null, closing: false,
});

export class Engine {
  private snap: Snapshot = fresh('text');
  private listeners = new Set<() => void>();
  private line: Line | null = null;
  private job: AbortController | null = null;
  private quietTimer = 0;
  private callTimers: number[] = [];
  private count = 0;
  /** A reply is being generated right now. */
  private replying = false;
  /** Ask for a reply as soon as the current one has let go. */
  private owed = false;
  private pulse = 0;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  get = () => this.snap;

  private set(next: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...next };
    this.listeners.forEach((fn) => fn());
  }

  private phase(phase: Phase) {
    window.clearTimeout(this.quietTimer);
    if (phase === 'listening') this.quietTimer = window.setTimeout(() => this.finish('quiet'), QUIET_MS);
    // Never leave someone looking at "Thinking" for ever.
    if (phase === 'thinking' && this.snap.mode === 'voice') this.quietTimer = window.setTimeout(() => this.fail(new VoiceError('failed')), 30_000);
    if (this.snap.phase !== phase) this.set({ phase });
  }

  private put(turn: Turn) { this.set({ turns: [...this.snap.turns, turn] }); }
  private patch(id: string, change: (t: Turn) => Turn | null) {
    this.set({ turns: this.snap.turns.flatMap((t) => { if (t.id !== id) return [t]; const n = change(t); return n ? [n] : []; }) });
  }
  private id = () => `local-${++this.count}`;

  /** Let go of the microphone, the connection and any request. */
  private hangUp() {
    window.clearTimeout(this.quietTimer);
    this.callTimers.forEach((t) => window.clearTimeout(t));
    this.callTimers = [];
    this.job?.abort();
    this.job = null;
    this.line?.close();
    this.line = null;
    this.replying = false;
    this.owed = false;
    this.snap = { ...this.snap, closing: false, turns: this.snap.turns.flatMap((t) => t.state === 'open' ? (t.text ? [{ ...t, state: 'cut' as const }] : []) : [t]) };
  }

  private fail(error: unknown) {
    if ((error as Error)?.name === 'AbortError') return;
    this.hangUp();
    this.set({ phase: 'error', problem: error instanceof VoiceError ? error.problem : 'failed' });
  }

  /* ---------------------------------------------------------- voice */

  /** `ctx` must be made inside the visitor's click, or phones keep it silent. */
  async speak(ctx: AudioContext, keep = false) {
    this.hangUp();
    this.set({ ...fresh('voice'), turns: keep ? this.snap.turns : [] });
    const job = (this.job = new AbortController());
    let line: Line;
    try {
      line = await openLine(ctx, {
        onStage: (stage) => this.phase(stage),
        onEvent: (event) => { if (this.job === job) this.hear(event); },
        onLost: (problem) => { if (this.job === job) this.fail(new VoiceError(problem)); },
      }, job.signal);
    } catch (error) {
      if (this.job === job) this.fail(error);
      return;
    }
    if (this.job !== job) { line.close(); return; }
    this.line = line;
    line.setMic(this.snap.mic);
    line.setSound(this.snap.sound);
    this.callTimers = [
      window.setTimeout(() => this.set({ closing: true }), CALL_MS - 60_000),
      window.setTimeout(() => this.finish('time'), CALL_MS),
    ];

    const past = this.snap.turns.filter((t) => t.text).slice(-HISTORY);
    for (const t of past) {
      line.send({ type: 'conversation.item.create', item: {
        type: 'message', role: t.who === 'ai' ? 'assistant' : 'user',
        content: [{ type: t.who === 'ai' ? 'output_text' : 'input_text', text: t.text }],
      } });
    }
    if (!past.length) {
      this.phase('thinking');
      this.replying = true;
      line.send({ type: 'response.create', response: {
        instructions: `Say exactly this, warmly and naturally, and nothing else: "${GREETING}"`,
      } });
    } else if (past[past.length - 1].who === 'visitor') this.reply();
    else this.phase('listening');
  }

  private reply() {
    this.phase('thinking');
    if (this.replying) { this.owed = true; return; }
    this.replying = true;
    this.line?.send({ type: 'response.create' });
  }

  private aiTurn(id: string) {
    if (!this.snap.turns.some((t) => t.id === id)) this.put({ id, who: 'ai', text: '', state: 'open' });
  }

  private hear(e: RealtimeEvent) {
    const item = String(e.item_id ?? '');
    switch (e.type) {
      case 'input_audio_buffer.speech_started':
        this.phase('hearing');
        break;
      case 'input_audio_buffer.speech_stopped':
        this.phase('thinking');
        break;
      case 'input_audio_buffer.committed':
        // Placed now, filled in when the transcript arrives: the reply can
        // start before the words of the question are known.
        this.put({ id: item, who: 'visitor', text: '', state: 'open' });
        break;
      case 'conversation.item.input_audio_transcription.delta':
        this.patch(item, (t) => ({ ...t, text: t.text + String(e.delta ?? '') }));
        break;
      case 'conversation.item.input_audio_transcription.completed': {
        const text = String(e.transcript ?? '').trim();
        this.patch(item, (t) => (text ? { ...t, text, state: 'done' } : null));
        break;
      }
      case 'conversation.item.input_audio_transcription.failed':
        this.patch(item, (t) => ({ ...t, text: '(spoken)', state: 'done' }));
        break;
      case 'response.created':
        this.replying = true;
        if (this.snap.phase !== 'speaking' && this.snap.phase !== 'hearing') this.phase('thinking');
        break;
      case 'response.output_audio_transcript.delta':
        this.aiTurn(item);
        this.patch(item, (t) => (t.state === 'cut' ? t : { ...t, text: t.text + String(e.delta ?? '') }));
        break;
      case 'response.output_audio_transcript.done':
        this.patch(item, (t) => (t.state === 'cut' ? t : { ...t, text: String(e.transcript ?? t.text), state: 'done' }));
        break;
      case 'output_audio_buffer.started':
        this.phase('speaking');
        break;
      case 'output_audio_buffer.stopped':
        if (this.snap.phase === 'speaking') this.phase('listening');
        break;
      case 'output_audio_buffer.cleared':
        this.cutLast();
        if (this.snap.phase === 'speaking') this.phase('listening');
        break;
      case 'response.done': {
        const response = e.response as { status?: string; status_details?: { error?: { code?: string } } } | undefined;
        this.replying = false;
        if (response?.status === 'cancelled') this.cutLast();
        if (this.owed) { this.owed = false; this.reply(); break; }
        if (response?.status === 'failed') {
          const code = response.status_details?.error?.code ?? '';
          this.fail(new VoiceError(/quota|rate/.test(code) ? 'busy' : 'failed'));
        } else if (response?.status === 'cancelled' && this.snap.phase === 'thinking') this.phase('listening');
        break;
      }
      case 'error': {
        const code = (e.error as { code?: string } | undefined)?.code;
        // Most errors are about one event and the line carries on.
        if (code === 'conversation_already_has_active_response') { this.replying = true; this.owed = true; }
        else if (code === 'session_expired') this.finish('time');
        break;
      }
    }
  }

  /** The reply that was playing was talked over: show that it stops there. */
  private cutLast() {
    const last = [...this.snap.turns].reverse().find((t) => t.who === 'ai');
    if (last && last.state !== 'cut') this.patch(last.id, (t) => (t.text ? { ...t, state: 'cut' } : null));
  }

  /* ------------------------------------------------------- writing */

  write(keep = false) {
    this.hangUp();
    const turns = keep ? this.snap.turns : [];
    this.set({ ...fresh('text'), turns: turns.length ? turns : [{ id: this.id(), who: 'ai', text: GREETING, state: 'done' }] });
    // Moved over with a question still hanging: answer it here.
    if (turns[turns.length - 1]?.who === 'visitor') void this.answer();
  }

  /** Say something in words, in either mode. */
  say(raw: string) {
    const text = raw.trim().slice(0, MAX_MESSAGE);
    if (!text) return;
    if (this.snap.mode === 'voice') {
      if (!this.line) return;
      this.hush();
      this.put({ id: this.id(), who: 'visitor', text, state: 'done' });
      this.line.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
      this.reply();
      return;
    }
    this.hush();
    this.put({ id: this.id(), who: 'visitor', text, state: 'done' });
    void this.answer();
  }

  /** Stop the current reply where it is. */
  hush() {
    if (this.snap.mode === 'voice') {
      if (this.replying) this.line?.send({ type: 'response.cancel' });
      if (this.snap.phase === 'speaking') this.line?.send({ type: 'output_audio_buffer.clear' });
      if (this.replying || this.snap.phase === 'speaking') { this.cutLast(); this.phase('listening'); }
      return;
    }
    if (!this.job) return;
    this.job.abort();
    this.job = null;
    this.set({ turns: this.snap.turns.flatMap((t) => t.state !== 'open' ? [t] : t.text ? [{ ...t, state: 'cut' as const }] : []), phase: 'ready' });
  }

  private async answer() {
    const job = (this.job = new AbortController());
    const mine = () => this.job === job;
    const turns = this.snap.turns.slice(-HISTORY).map(({ who, text }) => ({ who, text }));
    this.set({ phase: 'thinking', problem: null });
    const id = this.id();
    const timer = window.setTimeout(() => { if (mine()) { this.fail(new VoiceError('offline')); } }, 50_000);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns }), signal: job.signal,
      });
      if (!response.ok) throw new VoiceError(await problemFrom(response));
      // A static host may answer any path with the page itself.
      if (!response.body || !response.headers.get('content-type')?.includes('ndjson')) throw new VoiceError('not_configured');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done || !mine()) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const raw of lines) {
          if (!raw) continue;
          const message = JSON.parse(raw) as { delta?: string; done?: boolean; error?: string };
          if (message.error) throw new VoiceError('failed');
          if (message.done) finished = true;
          if (message.delta) {
            this.aiTurn(id);
            if (this.snap.phase !== 'speaking') this.phase('speaking');
            this.pulse = 1;
            this.patch(id, (t) => ({ ...t, text: t.text + message.delta }));
          }
        }
      }
      if (!mine()) return;
      if (!finished || !this.snap.turns.some((t) => t.id === id)) throw new VoiceError('failed');
      this.patch(id, (t) => ({ ...t, state: 'done' }));
      this.job = null;
      this.set({ phase: 'ready' });
    } catch (error) {
      if (mine()) this.fail(error instanceof TypeError ? new VoiceError('offline') : error);
    } finally {
      window.clearTimeout(timer);
    }
  }

  /* ------------------------------------------------------ controls */

  toggleMic() { this.line?.setMic(!this.snap.mic); this.set({ mic: !this.snap.mic }); }
  toggleSound() { this.line?.setSound(!this.snap.sound); this.set({ sound: !this.snap.sound }); }

  finish(ending: Ending = 'visitor') {
    this.hangUp();
    this.set({ phase: 'ended', ending });
  }

  close() {
    this.hangUp();
    this.listeners.clear();
  }

  /** What moves the face: the real waveform, or a beat per word when writing. */
  wave(out: Float32Array<ArrayBuffer>): 'visitor' | 'ai' | null {
    if (this.line) {
      const who = this.snap.phase === 'speaking' ? 'ai' : 'visitor';
      this.line.wave(who, out);
      return who;
    }
    if (this.snap.mode === 'text' && this.pulse > 0.01) {
      this.pulse *= 0.92;
      for (let i = 0; i < out.length; i++) out[i] = Math.sin(i * 0.021) * this.pulse * 0.14;
      return 'ai';
    }
    return null;
  }
}
