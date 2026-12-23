/**
 * One live voice line to the counterpart, over WebRTC.
 *
 * Audio goes straight between the browser and OpenAI. This site's server only
 * hands out the temporary credential, so it never sees or stores a sound.
 */

export type Problem = 'mic_denied' | 'mic_missing' | 'mic_lost' | 'unsupported' | 'not_configured' | 'busy' | 'offline' | 'failed';

export class VoiceError extends Error {
  problem: Problem;
  constructor(problem: Problem) { super(problem); this.problem = problem; }
}

export type RealtimeEvent = { type: string; [key: string]: unknown };

type Hooks = {
  onStage: (stage: 'asking' | 'connecting') => void;
  onEvent: (event: RealtimeEvent) => void;
  onLost: (problem: Problem) => void;
};

export type Line = {
  send: (event: RealtimeEvent) => void;
  setMic: (on: boolean) => void;
  setSound: (on: boolean) => void;
  /** Copies the latest waveform of one side into `out`. */
  wave: (who: 'visitor' | 'ai', out: Float32Array<ArrayBuffer>) => void;
  close: () => void;
};

export const problemFrom = async (response: Response): Promise<Problem> => {
  const error = await response.json().then((b) => b?.error, () => null);
  // A static host with no functions answers 404 or 405.
  if (error === 'not_configured' || response.status === 404 || response.status === 405) return 'not_configured';
  return response.status === 429 || error === 'busy' ? 'busy' : 'failed';
};

const listenIn = async (): Promise<MediaStream> => {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    const name = (error as DOMException)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new VoiceError('mic_denied');
    throw new VoiceError('mic_missing');
  }
};

export const openLine = async (ctx: AudioContext, hooks: Hooks, signal: AbortSignal): Promise<Line> => {
  if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') throw new VoiceError('unsupported');

  let stream: MediaStream | null = null;
  let pc: RTCPeerConnection | null = null;
  let closed = false;
  let dropTimer = 0;
  let openTimer = 0;
  const audio = new Audio();
  audio.autoplay = true;
  const ears: Partial<Record<'visitor' | 'ai', AnalyserNode>> = {};

  const close = () => {
    if (closed) return;
    closed = true;
    window.clearTimeout(dropTimer);
    window.clearTimeout(openTimer);
    signal.removeEventListener('abort', close);
    stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    pc?.close();
    audio.pause();
    audio.srcObject = null;
    if (ctx.state !== 'closed') void ctx.close();
  };
  const lost = (problem: Problem) => {
    if (closed) return;
    close();
    hooks.onLost(problem);
  };
  const live = () => { if (closed || signal.aborted) throw new DOMException('left', 'AbortError'); };
  const hear = (who: 'visitor' | 'ai', from: MediaStream) => {
    const node = ctx.createAnalyser();
    node.fftSize = 2048;
    ctx.createMediaStreamSource(from).connect(node);
    ears[who] = node;
  };

  signal.addEventListener('abort', close);
  try {
    live();
    // Permission first: a visitor who says no should not cost a session.
    hooks.onStage('asking');
    stream = await listenIn();
    if (closed) stream.getTracks().forEach((t) => t.stop());
    live();
    hooks.onStage('connecting');
    void ctx.resume();
    hear('visitor', stream);

    const mic = stream.getAudioTracks()[0];
    if (!mic) throw new VoiceError('mic_missing');
    mic.onended = () => lost('mic_lost');

    pc = new RTCPeerConnection();
    pc.ontrack = ({ streams, track }) => {
      const remote = streams[0] ?? new MediaStream([track]);
      audio.srcObject = remote;
      void audio.play().catch(() => { /* autoplay attribute retries */ });
      if (!closed) hear('ai', remote);
    };
    pc.onconnectionstatechange = () => {
      window.clearTimeout(dropTimer);
      if (pc?.connectionState === 'failed') lost('offline');
      // Phones drop for a moment when they change network; give it a chance.
      if (pc?.connectionState === 'disconnected') dropTimer = window.setTimeout(() => lost('offline'), 6000);
    };
    pc.addTrack(mic, stream);

    const channel = pc.createDataChannel('oai-events');
    channel.onmessage = ({ data }) => {
      if (closed) return;
      try { hooks.onEvent(JSON.parse(data)); } catch { /* not an event */ }
    };
    channel.onclose = () => lost('offline');
    const opened = new Promise<void>((resolve, reject) => {
      channel.onopen = () => resolve();
      openTimer = window.setTimeout(() => reject(new VoiceError('offline')), 20_000);
      signal.addEventListener('abort', () => reject(new DOMException('left', 'AbortError')), { once: true });
    });
    // It may reject while we are still waiting on the network below.
    opened.catch(() => {});

    await pc.setLocalDescription(await pc.createOffer());
    const wait = AbortSignal.timeout(15_000);
    const either = new AbortController();
    const stop = () => either.abort();
    signal.addEventListener('abort', stop, { once: true });
    wait.addEventListener('abort', stop, { once: true });

    const grant = await fetch('/api/voice-session', { method: 'POST', signal: either.signal });
    if (!grant.ok) throw new VoiceError(await problemFrom(grant));
    const { token, url } = await grant.json().catch(() => { throw new VoiceError('not_configured'); });
    live();

    const answer = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/sdp' },
      body: pc.localDescription?.sdp,
      signal: either.signal,
    });
    if (!answer.ok) throw new VoiceError(answer.status === 429 ? 'busy' : 'failed');
    const sdp = await answer.text();
    live();
    await pc.setRemoteDescription({ type: 'answer', sdp });
    await opened;
    window.clearTimeout(openTimer);
    live();

    return {
      send: (event) => { if (channel.readyState === 'open') channel.send(JSON.stringify(event)); },
      setMic: (on) => { mic.enabled = on; },
      setSound: (on) => { audio.muted = !on; },
      wave: (who, out) => { const node = ears[who]; if (node) node.getFloatTimeDomainData(out); else out.fill(0); },
      close,
    };
  } catch (error) {
    close();
    if (signal.aborted) throw new DOMException('left', 'AbortError');
    if (error instanceof VoiceError) throw error;
    throw new VoiceError(navigator.onLine === false || error instanceof TypeError || (error as Error)?.name === 'AbortError' ? 'offline' : 'failed');
  }
};
