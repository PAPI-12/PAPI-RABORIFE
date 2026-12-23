/**
 * The way to Papi's own Hugging Face Space, where the open model runs.
 *
 * SPACE is public, not a secret: "owner/name", as in the Space's address.
 * VITE_COUNTERPART_SPACE overrides it, and may be a full URL for testing.
 */
const SPACE = ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_COUNTERPART_SPACE || 'Papi-12/papi-ai-counterpart').trim();

export type Problem =
  | 'mic_denied' | 'mic_missing' | 'unsupported' | 'no_service'
  | 'not_configured' | 'away' | 'quota' | 'busy' | 'offline' | 'failed';

export class TalkError extends Error {
  problem: Problem;
  /** When a spent quota comes back, in words. */
  back?: string;
  constructor(problem: Problem, back?: string) { super(problem); this.problem = problem; this.back = back; }
}

export type Said = { who: 'visitor' | 'ai'; text: string };

export const configured = () => SPACE !== '';

const isUrl = /^https?:/.test(SPACE);
const address = isUrl ? SPACE.replace(/\/$/, '') : `https://${SPACE.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.hf.space`;

/** What Gradio or ZeroGPU said, as something a visitor can act on. */
export const problemIn = (message: string): TalkError => {
  if (/SLOW_DOWN|queue is full|no gpu|waiting for a gpu|too many/i.test(message)) return new TalkError('busy');
  if (/DAY_LIMIT|quota/i.test(message)) {
    const left = /in (\d+):(\d\d)/i.exec(message);
    const hours = left ? Number(left[1]) + Number(left[2]) / 60 : 0;
    return new TalkError('quota', !left ? undefined : hours < 1 ? 'within the hour' : `in about ${Math.ceil(hours)} hour${Math.ceil(hours) === 1 ? '' : 's'}`);
  }
  if (/connection|network|fetch/i.test(message)) return new TalkError('offline');
  return new TalkError('failed');
};

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = window.setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { window.clearTimeout(t); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
});

const stopped = (signal: AbortSignal) => new Promise<never>((_, reject) => {
  const stop = () => reject(new DOMException('Stopped', 'AbortError'));
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
});

/** A free Space sleeps when nobody has visited for a while; a visit wakes it. */
const wake = async (signal: AbortSignal, onAsleep: () => void) => {
  if (isUrl) return;
  let knocked = false;
  for (const until = Date.now() + 8 * 60_000; Date.now() < until;) {
    let stage: string;
    try {
      const r = await fetch(`https://huggingface.co/api/spaces/${SPACE}`, { signal });
      if (r.status === 401 || r.status === 404) throw new TalkError('away');
      if (!r.ok) return;
      stage = String((await r.json())?.runtime?.stage ?? '');
    } catch (error) {
      if (error instanceof TalkError || signal.aborted) throw error;
      return; // The status page is not the Space itself: try the door anyway.
    }
    if (stage.startsWith('RUNNING')) return;
    if (stage === 'PAUSED' || stage.endsWith('ERROR')) throw new TalkError('away');
    onAsleep();
    if (!knocked) { knocked = true; void fetch(address, { mode: 'no-cors' }).catch(() => {}); }
    await pause(4000, signal);
  }
  throw new TalkError('away');
};

type App = Awaited<ReturnType<(typeof import('@gradio/client'))['Client']['connect']>>;
let app: App | null = null;

const connect = async (signal: AbortSignal, onAsleep: () => void): Promise<App> => {
  if (app) return app;
  if (!configured()) throw new TalkError('not_configured');
  const [{ Client }] = await Promise.all([import('@gradio/client'), wake(signal, onAsleep)]);
  try {
    app = await Promise.race([Client.connect(address, { events: ['data', 'status'] }), stopped(signal)]);
  } catch (error) {
    if (signal.aborted) throw error;
    throw new TalkError(navigator.onLine === false ? 'offline' : 'away');
  }
  return app;
};

/** Wake the Space while the greeting is being said. Trouble shows up at the first question. */
export const warmUp = (signal: AbortSignal) => { void connect(signal, () => {}).catch(() => {}); };

export const hangUp = () => { app?.close(); app = null; };

/** Ask, and get the answer so far, a little longer each time. */
export async function* ask(turns: Said[], signal: AbortSignal, onAsleep: () => void): AsyncGenerator<string> {
  const space = await connect(signal, onAsleep);
  const job = space.submit('/reply', [turns]);
  const stop = stopped(signal);
  stop.catch(() => {});
  let last = '';
  try {
    for (;;) {
      const { value: event, done } = await Promise.race([job.next(), stop]);
      if (done) break;
      if (event.type === 'data') {
        const text = String(event.data[0] ?? '');
        if (text && text !== last) yield (last = text);
      } else if (event.type === 'status') {
        if (event.stage === 'error') {
          if (event.broken) hangUp();
          throw problemIn(event.broken ? 'connection' : String(event.message ?? ''));
        }
        if (event.stage === 'complete') break;
      }
    }
    if (!last) throw new TalkError('failed');
  } finally {
    // Stops the model too, so an interruption saves the visitor's free time.
    if (signal.aborted) void job.cancel().catch(() => {});
  }
}
