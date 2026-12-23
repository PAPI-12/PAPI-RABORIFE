import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, Keyboard, Mic, MicOff, Volume2, VolumeX, X } from 'lucide-react';
import CTAButton from '../CTAButton';
import { MAX_MESSAGE, type Engine, type Snapshot, type Turn } from './engine';
import type { Problem } from './realtime';

export { Engine } from './engine';

type Props = { engine: Engine; questions: string[]; onSpeak: (keep: boolean) => void; onClose: () => void };

const EMAIL = 'papiraborife@gmail.com';

const PROJECTS: [RegExp, string, string][] = [
  [/\btau foods?\b/i, 'Tau Foods', '/work/tau-foods'],
  [/\bcornetto\b/i, 'Cornetto', '/work/cornetto'],
  [/\baudi\b/i, 'Audi', '/work/audi'],
  [/\blouis vuitton\b/i, 'Louis Vuitton', '/work/louis-vuitton'],
  [/\bnando.?s\b/i, "Nando's", '/work/nandos'],
  [/\bjoshua the i ?am\b/i, 'Joshua The I AM', '/work/joshua'],
  [/\bvodacom\b/i, 'Vodacom', '/work/vodacom'],
  [/\bsars\b/i, 'SARS', '/work/sars'],
];

const status = (s: Snapshot): string => {
  switch (s.phase) {
    case 'asking': return 'Waiting for your microphone';
    case 'connecting': return 'Connecting';
    case 'listening': return s.mic ? 'Listening' : 'Your mic is off';
    case 'hearing': return 'I can hear you';
    case 'thinking': return 'Thinking';
    case 'speaking': return s.mode === 'text' ? 'Writing' : s.sound ? 'Speaking' : 'Speaking, muted';
    case 'ready': return 'Your turn';
    case 'ended': return s.ending === 'quiet' ? 'Ended after a quiet minute' : s.ending === 'time' ? 'Ended at the ten minute limit' : 'Conversation ended';
    case 'error': return 'Something got in the way';
  }
};

const PROBLEMS: Record<Problem, [title: string, help: string]> = {
  mic_denied: ['Your microphone is blocked.', 'Allow it for this site in your browser settings, then try again. Or type to me.'],
  mic_missing: ["I can't find a microphone.", 'Check that one is connected and not in use by another app. Or type to me.'],
  mic_lost: ['Your microphone disconnected.', 'Plug it back in and try again. Or type to me.'],
  unsupported: ["This browser can't do live voice.", 'Typing works just as well.'],
  not_configured: ["I'm not switched on yet.", 'Papi still has to connect me. You can write to him directly.'],
  busy: ['Too many conversations right now.', 'Give it a few minutes and try again, or write to Papi directly.'],
  offline: ['The connection dropped.', 'Check your internet and try again.'],
  failed: ["I couldn't answer that.", 'The problem is on my side. Try again in a moment.'],
};

const quiet = 'min-h-[44px] text-xs md:text-sm text-[#8f8f88] underline decoration-white/20 underline-offset-[6px] transition-colors hover:text-[#f5f3ee] focus-visible:outline-none focus-visible:text-[#d7ff4f]';

const Control: React.FC<{ label: string; onClick: () => void; pressed?: boolean; tone?: 'end'; children: React.ReactNode }> = ({ label, onClick, pressed, tone, children }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={pressed}
    className="group flex min-h-[64px] flex-1 flex-col items-center justify-center gap-2 text-[#f5f3ee] focus-visible:outline-none sm:flex-none sm:min-w-[84px]"
  >
    <span className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors duration-300 group-focus-visible:ring-2 group-focus-visible:ring-[#d7ff4f] ${
      tone === 'end' ? 'border-[#f5f3ee] bg-[#f5f3ee] text-[#000000] group-hover:border-[#d7ff4f] group-hover:bg-[#d7ff4f]'
        : pressed ? 'border-[#d7ff4f] text-[#d7ff4f]' : 'border-white/25 group-hover:border-[#f5f3ee]'
    }`}>{children}</span>
    <span className="text-[11px] leading-none text-[#8f8f88] transition-colors group-hover:text-[#f5f3ee]">{label}</span>
  </button>
);

const Line: React.FC<{ turn: Turn; last: boolean }> = ({ turn, last }) => {
  const ai = turn.who === 'ai';
  const links = ai && turn.state !== 'open' ? PROJECTS.filter(([re]) => re.test(turn.text)).slice(0, 3) : [];
  return (
    <li className={`transition-opacity duration-700 ${last ? '' : 'opacity-60'}`}>
      <p className="mb-1.5 text-xs text-[#8f8f88]">{ai ? "Papi's AI" : 'You'}</p>
      <p className={`whitespace-pre-line break-words text-lg leading-snug md:text-2xl md:leading-snug ${ai ? 'text-[#f5f3ee]' : 'text-[#d7c4aa]'}`}>
        {turn.text || <span aria-label="Transcribing">…</span>}
        {turn.state === 'cut' && <span className="text-[#8f8f88]"> (interrupted)</span>}
      </p>
      {links.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-5">
          {links.map(([, name, to]) => (
            // A new tab: leaving this page would end the conversation.
            <a key={to} href={to} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center text-sm text-[#d7ff4f] underline decoration-[#d7ff4f]/40 underline-offset-4 hover:decoration-[#d7ff4f]">
              See {name} ↗
            </a>
          ))}
        </p>
      )}
    </li>
  );
};

const Talk: React.FC<Props> = ({ engine, questions, onSpeak, onClose }) => {
  const s = useSyncExternalStore(engine.subscribe, engine.get);
  const [draft, setDraft] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);

  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  // On a phone this would throw the keyboard over the greeting.
  useEffect(() => {
    if (s.mode === 'text' && window.matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, [s.mode]);
  useEffect(() => {
    // Follow the talk, unless the visitor has scrolled back to read.
    if (log.current && pinned.current) log.current.scrollTop = log.current.scrollHeight;
  }, [s.turns, s.phase]);

  const over = s.phase === 'ended' || s.phase === 'error';
  const live = s.mode === 'voice' && !over && s.phase !== 'asking' && s.phase !== 'connecting';
  const asked = new Set(s.turns.filter((t) => t.who === 'visitor').map((t) => t.text));
  const open = questions.filter((q) => !asked.has(q)).slice(0, 3);
  const offer = asked.size < 3 && open.length > 0 && (live || (s.mode === 'text' && s.phase === 'ready'));
  const lastAi = [...s.turns].reverse().find((t) => t.who === 'ai' && t.state === 'done');

  const send = () => {
    if (!draft.trim()) return;
    pinned.current = true;
    engine.say(draft);
    setDraft('');
  };

  return (
    <div ref={root} tabIndex={-1} role="group" aria-label="Conversation with Papi's AI counterpart" className="flex min-h-0 w-full flex-col outline-none">
      <div className="flex min-h-[44px] items-center justify-between gap-4 border-b border-white/15">
        <p className="flex min-w-0 items-center gap-3 text-sm text-[#f5f3ee]">
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full transition-colors duration-300 ${
            s.phase === 'speaking' || s.phase === 'hearing' ? 'bg-[#d7ff4f]' : over ? 'bg-[#8f8f88]' : 'border border-[#d7ff4f]'
          }`} />
          <span role="status">{status(s)}</span>
          {s.closing && <span className="text-[#8f8f88]">Less than a minute left</span>}
        </p>
        <div className="flex shrink-0 gap-5">
          {s.phase === 'speaking' && <button type="button" className={quiet} onClick={() => engine.hush()}>Stop</button>}
          {!over && s.turns.length > 1 && (
            <button type="button" className={quiet} onClick={() => { pinned.current = true; if (s.mode === 'voice') onSpeak(false); else engine.write(); }}>Start over</button>
          )}
        </div>
      </div>

      <div
        ref={log}
        data-lenis-prevent
        tabIndex={0}
        aria-label="Transcript"
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-5 pr-3 md:py-6 [scrollbar-width:thin] [scrollbar-color:#3a3a37_transparent] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 lg:h-[min(400px,44svh)] lg:flex-none"
      >
        {s.turns.length === 0 && !over && (
          <p className="max-w-[26ch] text-lg leading-snug text-[#8f8f88] md:text-2xl md:leading-snug">
            {s.phase === 'asking' ? 'Your browser is asking to use the microphone. Say yes and we can talk.' : 'One moment, waking up.'}
          </p>
        )}
        <ol className="space-y-7">
          {s.turns.map((t, i) => <Line key={t.id} turn={t} last={i >= s.turns.length - 1 - (s.phase === 'thinking' ? 1 : 0)} />)}
        </ol>
        {s.phase === 'error' && s.problem && (
          <div role="alert" className={s.turns.length ? 'mt-8' : ''}>
            <p className="text-lg text-[#f5f3ee] md:text-2xl">{PROBLEMS[s.problem][0]}</p>
            <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-[#8f8f88] md:text-base">{PROBLEMS[s.problem][1]}</p>
          </div>
        )}
      </div>
      {/* Read new written replies out to screen readers; spoken ones are already heard. */}
      <p className="sr-only" aria-live="polite">{s.mode === 'text' ? lastAi?.text : ''}</p>

      {offer && (
        <div className="flex flex-wrap gap-x-6 pb-3">
          {open.map((q) => <button key={q} type="button" className={`${quiet} text-left`} onClick={() => { pinned.current = true; engine.say(q); }}>{q}</button>)}
        </div>
      )}

      {over ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/15 pt-6">
          {s.phase === 'error' ? (
            <>
              {s.problem !== 'not_configured' && s.problem !== 'unsupported' && (
                <CTAButton onClick={() => (s.mode === 'voice' ? onSpeak(true) : engine.write(true))}>Try again</CTAButton>
              )}
              {s.mode === 'voice' && s.problem !== 'not_configured' && s.problem !== 'busy' && (
                <button type="button" className={quiet} onClick={() => engine.write(true)}>Type instead</button>
              )}
              {(s.problem === 'not_configured' || s.problem === 'busy' || s.problem === 'failed') && (
                <a className={`${quiet} inline-flex items-center`} href={`mailto:${EMAIL}`}>Email Papi</a>
              )}
            </>
          ) : (
            <>
              <CTAButton onClick={() => (s.mode === 'voice' ? onSpeak(s.ending !== 'visitor') : engine.write())}>
                {s.ending === 'visitor' ? 'Start again' : 'Carry on'}
              </CTAButton>
              <a className={`${quiet} inline-flex items-center`} href={`mailto:${EMAIL}`}>Email Papi</a>
            </>
          )}
          <button type="button" className={quiet} onClick={onClose}>Close</button>
        </div>
      ) : s.mode === 'text' ? (
        <div className="border-t border-white/15 pt-4">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <label htmlFor="counterpart-message" className="sr-only">Your message</label>
            <textarea
              id="counterpart-message"
              ref={field}
              rows={1}
              value={draft}
              maxLength={MAX_MESSAGE}
              enterKeyHint="send"
              placeholder="Ask me anything"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              className="max-h-32 min-h-[48px] min-w-0 flex-1 resize-none bg-transparent py-3 text-base text-[#f5f3ee] outline-none [field-sizing:content] placeholder:text-[#8f8f88] md:text-lg"
            />
            <button type="submit" disabled={!draft.trim()} aria-label="Send" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#d7ff4f] text-[#000000] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5f3ee] disabled:bg-white/10 disabled:text-[#8f8f88]">
              <ArrowUp size={20} aria-hidden="true" />
            </button>
          </form>
          <div className="mt-3 flex gap-6 border-t border-white/15 pt-2">
            <button type="button" className={quiet} onClick={() => onSpeak(s.turns.some((t) => t.who === 'visitor'))}>Talk instead</button>
            <button type="button" className={quiet} onClick={() => engine.finish()}>End conversation</button>
          </div>
        </div>
      ) : (
        <div className="flex justify-between border-t border-white/15 pt-4 sm:justify-start sm:gap-4">
          {live && (
            <>
              <Control label={s.mic ? 'Mute me' : 'Unmute me'} pressed={!s.mic} onClick={() => engine.toggleMic()}>
                {s.mic ? <Mic size={18} aria-hidden="true" /> : <MicOff size={18} aria-hidden="true" />}
              </Control>
              <Control label={s.sound ? 'Mute AI' : 'Unmute AI'} pressed={!s.sound} onClick={() => engine.toggleSound()}>
                {s.sound ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
              </Control>
            </>
          )}
          <Control label="Type" onClick={() => engine.write(true)}><Keyboard size={18} aria-hidden="true" /></Control>
          <Control label={live ? 'End' : 'Cancel'} tone="end" onClick={() => (live ? engine.finish() : onClose())}><X size={18} aria-hidden="true" /></Control>
        </div>
      )}
    </div>
  );
};

export default Talk;
