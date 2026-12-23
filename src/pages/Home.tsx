import React, { useRef } from 'react';
import Hero from '../components/Hero';
import Dissolve from '../components/Dissolve';
import LightFigure from '../components/LightFigure';
import Clients from '../components/Clients';
import SelectedWork from '../components/SelectedWork';
import WhatIDo, { type MatrixHandoff } from '../components/WhatIDo';
import CTAButton from '../components/CTAButton';
import { ScribbleX } from '../components/Scribbles';
import Reveal from '../components/Reveal';

const projects = [
  { title: 'TAU FOODS', subtitle: 'UX/UI', image: '/images/tau-hero-phones.webp', link: '/work/tau-foods' },
  { title: 'CORNETTO', subtitle: 'UI/UX, ART DIRECTION & ILLUSTRATION', image: '/images/cornetto-truck.webp', link: '/work/cornetto' },
  { title: 'SARS', subtitle: 'ART DIRECTION', image: '/images/sars-cover.webp', link: '/work/sars' },
];

const Home: React.FC<{ sealed?: boolean }> = ({ sealed }) => {
  const revealRef = useRef(0);
  const matrixHandoffRef = useRef<MatrixHandoff>({ source: null, active: false, revealed: false });

  return (
    // A single, viewport-locked ambient wash spans the ENTIRE home page — the
    // grain film used to be per-section, and each section's own film sliding
    // into view read as the site "jittering" while scrolling.
    <div
      className="relative z-10 bg-[#000000]"
      style={{
        backgroundImage:
          'radial-gradient(90% 60% at 85% -10%, rgba(215,255,79,0.16), transparent 55%), radial-gradient(70% 50% at -10% 30%, rgba(215,196,170,0.1), transparent 60%), radial-gradient(80% 60% at 50% 120%, rgba(245,243,238,0.06), transparent 62%)',
      }}
    >
      {/* The photograph dissolves and he is standing there, made of light.
          He holds while What I Do — a full opaque page — scrolls over him. */}
      <Dissolve reveal={revealRef} over={<Hero sealed={sealed} />} under={
        <section className="relative h-[100svh] min-h-[540px] w-full overflow-hidden bg-[#000000]">
          <div className="absolute inset-0">
            <LightFigure reveal={revealRef} />
            {/* Only behind the words: the figure is lit by its own light. */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#000000] from-20% via-[#000000]/75 via-38% to-transparent to-54% md:landscape:bg-gradient-to-r md:landscape:from-[#000000]/80 md:landscape:from-0% md:landscape:via-[#000000]/40 md:landscape:via-35% md:landscape:to-55%" />
          </div>

          <div className="relative z-10 h-full flex items-end md:landscape:items-center px-4 sm:px-6 lg:px-12 xl:px-24 py-20 md:py-32">
            <div className="dissolve-words max-w-[1600px] w-full mx-auto">
              <div className="max-w-3xl">
                <p className="text-[10px] md:text-xs font-bold tracking-[0.3em] uppercase mb-5 md:mb-6 text-[#8f8f88]">
                  About
                </p>
                <h2 className="text-[11vw] sm:text-[9vw] md:text-[5.5vw] font-display leading-[0.88] text-[#f5f3ee] mb-5 md:mb-6">
                  CRAFTING<br />
                  <span className="text-[#d7c4aa]">AWESOMENESS</span><br />
                  <span className="text-[#d7ff4f]">SINCE 2015</span>
                </h2>
                <p className="text-[#d0d0c8] text-sm md:text-lg max-w-md mb-7 md:mb-8 leading-relaxed">
                  A selectively skilled product designer with strong focus on producing high quality & impactful digital experiences — culture-led, systems-minded.
                </p>
                <div className="flex flex-wrap items-center gap-5 md:gap-6">
                  <CTAButton to="/about">MORE ABOUT ME</CTAButton>
                  <span className="hand-note text-[#d7c4aa] text-lg md:text-2xl rotate-[-3deg]">the maker · JHB SA</span>
                </div>
              </div>
            </div>
          </div>

          <ScribbleX className="absolute top-20 md:top-24 right-6 md:right-16 w-8 h-8 md:w-10 md:h-10 z-20 opacity-70" />
        </section>
      }>
        <WhatIDo matrixHandoffRef={matrixHandoffRef} />
      </Dissolve>

      <SelectedWork projects={projects} matrixHandoffRef={matrixHandoffRef} />

      <Clients />

      <section className="px-4 sm:px-6 lg:px-12 xl:px-24 py-20 md:py-32 bg-[#000000]">
        <div className="max-w-[1600px] mx-auto text-center">
          <Reveal>
            <p className="hand-note text-[#d7c4aa] text-2xl md:text-4xl mb-4">let's build something unforgettable</p>
            <h2 className="text-[13vw] md:text-[8vw] font-display leading-[0.85] text-[#f5f3ee] mb-8">
              READY TO<br /><span className="text-[#d7ff4f]">COLLABORATE?</span>
            </h2>
            <CTAButton to="/contact">GET IN TOUCH</CTAButton>
          </Reveal>
        </div>
      </section>
    </div>
  );
};

export default Home;
