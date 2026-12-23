import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CTAButton from '../CTAButton';
import Reveal from '../Reveal';
import LightFace from './LightFace';
import { settledAt } from '../Dissolve';
import type { Engine } from './engine';

type TalkModule = typeof import('./Talk');

const QUESTIONS = [
  'Who is Papi?',
  'What projects has he worked on?',
  'What is his design philosophy?',
  'Does he work with AI?',
  'Is he available for freelance?',
];

const audioContext = (): AudioContext | null => {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
};

/**
 * "Meet my AI counterpart", in the About page.
 *
 * Only the invitation and the face ship with the page. The conversation is
 * fetched, and anything that costs money is touched, when a visitor asks.
 */
const Counterpart: React.FC = () => {
  const [talk, setTalk] = useState<{ engine: Engine; View: TalkModule['default'] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [broken, setBroken] = useState(false);
  const section = useRef<HTMLElement>(null);
  const start = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const alive = useRef(true);
  const returning = useRef(false);

  useEffect(() => {
    alive.current = true;
    // Leaving the page, by any route, always hangs up.
    const leave = () => engine.current?.finish();
    window.addEventListener('pagehide', leave);
    return () => {
      alive.current = false;
      window.removeEventListener('pagehide', leave);
      engine.current?.close();
      engine.current = null;
    };
  }, []);

  const begin = async (mode: 'voice' | 'text', question?: string) => {
    if (loading || talk) return;
    // Made inside the click itself, or phones refuse to make a sound.
    const ctx = mode === 'voice' ? audioContext() : null;
    setLoading(true);
    setBroken(false);
    try {
      const module = await import('./Talk');
      if (!alive.current) { void ctx?.close(); return; }
      const next = (engine.current = new module.Engine());
      if (mode === 'voice' && ctx) void next.speak(ctx);
      else next.write();
      if (question) next.say(question);
      setTalk({ engine: next, View: module.default });
    } catch {
      void ctx?.close();
      if (alive.current) setBroken(true);
    } finally {
      if (alive.current) setLoading(false);
    }
  };

  const speak = useCallback((keep: boolean) => {
    const ctx = audioContext();
    if (ctx) void engine.current?.speak(ctx, keep);
  }, []);

  const close = useCallback(() => {
    engine.current?.close();
    engine.current = null;
    returning.current = true;
    setTalk(null);
  }, []);

  useEffect(() => {
    if (talk && section.current && window.innerWidth < 1024) window.scrollTo({ top: settledAt(section.current), behavior: 'auto' });
    if (!talk && returning.current) {
      returning.current = false;
      start.current?.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [talk]);

  return (
    <section
      ref={section}
      id="counterpart"
      aria-labelledby="counterpart-title"
      className={`flex items-center bg-[#000000] px-4 pt-[calc(var(--nav-h)+0.5rem)] sm:px-6 lg:h-auto lg:min-h-[100svh] lg:px-12 lg:pb-8 xl:px-24 ${
        // Below desktop a conversation is one screen, controls under the thumb.
        talk ? 'h-[100svh] min-h-[500px] pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'min-h-[100svh] pb-8'
      }`}
    >
      <div className={`mx-auto w-full max-w-[1600px] gap-x-12 gap-y-4 lg:grid lg:h-auto lg:grid-cols-12 lg:items-center ${talk ? 'flex h-full flex-col gap-y-0' : 'grid items-center'}`}>
        <div className="flex shrink-0 justify-center lg:col-span-6 xl:col-span-7">
          <LightFace
            engine={talk?.engine ?? null}
            className={`h-auto transition-[width] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
              talk ? 'w-[min(64vw,28svh)] md:w-[min(64vw,40svh)] lg:w-[min(100%,78svh)]' : 'w-[min(88vw,38svh)] lg:w-[min(100%,78svh)]'
            }`}
          />
        </div>

        <div className={`min-w-0 lg:col-span-6 xl:col-span-5 ${talk ? 'flex min-h-0 flex-1 lg:block' : ''}`}>
          <h2 id="counterpart-title" className="sr-only">Want to get to know me?</h2>
          {talk ? (
            <talk.View engine={talk.engine} questions={QUESTIONS} onSpeak={speak} onClose={close} />
          ) : (
            <div ref={start} className="dissolve-words">
              <Reveal>
                <p className="mb-3 text-[10px] md:mb-5 font-bold uppercase tracking-[0.3em] text-[#8f8f88] md:text-xs">Meet my AI counterpart</p>
                <p aria-hidden="true" className="font-display text-[11vw] leading-[0.9] text-[#f5f3ee] sm:text-6xl xl:text-7xl [text-wrap:balance]">Want to get to know me?</p>
                <p className="mt-4 max-w-[44ch] md:mt-6 text-base [text-wrap:balance] leading-relaxed text-[#d7c4aa] md:text-xl">Skip the usual portfolio browsing. Ask me anything.</p>
              </Reveal>
              <div className="mt-6 flex md:mt-8 flex-wrap items-center gap-x-7 gap-y-3" aria-busy={loading}>
                <CTAButton onClick={() => void begin('voice')}>Start a conversation</CTAButton>
                <button type="button" onClick={() => void begin('text')} className="min-h-[44px] text-sm text-[#f5f3ee] underline decoration-white/30 underline-offset-[6px] transition-colors hover:decoration-[#d7ff4f] focus-visible:text-[#d7ff4f] focus-visible:outline-none md:text-base">
                  Type instead
                </button>
              </div>
              {broken && <p role="alert" className="mt-4 text-sm text-[#f5f3ee]">That didn't load. Check your connection and try again.</p>}
              <ul className="mt-6 flex flex-wrap gap-x-6 md:mt-10">
                {QUESTIONS.map((q) => (
                  <li key={q} className="[&:nth-child(n+4)]:hidden sm:[&:nth-child(n+4)]:block">
                    <button type="button" onClick={() => void begin('text', q)} className="min-h-[44px] text-left text-sm text-[#8f8f88] transition-colors hover:text-[#d7ff4f] focus-visible:text-[#d7ff4f] focus-visible:outline-none">{q}</button>
                  </li>
                ))}
              </ul>
              <p className="mt-4 max-w-[52ch] text-xs md:mt-6 leading-relaxed text-[#8f8f88]">
                This is an AI, not Papi. What you say goes to OpenAI to produce the reply; this site keeps no recording. <Link to="/privacy" className="underline underline-offset-4 hover:text-[#f5f3ee]">Privacy</Link>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default Counterpart;
