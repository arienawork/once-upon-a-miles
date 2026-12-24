import { ArrowRight, Globe, MapPin } from 'lucide-react';
import type { MapScope } from '../types/trip';
import {
  SketchCompass,
  SketchKinabalu,
  SketchMagnifier,
  SketchStar,
  SketchTreeBush,
  SketchTwinTowers,
  SketchWauBulan,
  TeardropPin,
} from './MapSketches';

interface HomePageProps {
  hasExistingSession: boolean;
  activeScope: MapScope;
  onStartEditor: (scope: MapScope) => void;
}

export function HomePage({ hasExistingSession, activeScope, onStartEditor }: HomePageProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <main
      aria-label="Once Upon a Miles illustrated map homepage"
      className="flex flex-1 flex-col overflow-y-auto bg-[#F1EFEA] p-2 text-[#2E2360] sm:p-5 lg:h-full lg:overflow-hidden"
    >
      {/* Unfolded Tourist-Map Paper Sheet filling the entire homepage on BOTH mobile & desktop */}
      <div className="map-folded-paper relative mx-auto flex w-full max-w-[1360px] flex-1 flex-col items-center justify-between overflow-hidden rounded-2xl border-2 border-[#4A3B8F] px-3 py-3 shadow-[6px_6px_0_rgba(74,59,143,0.14)] sm:px-8 sm:py-6 xl:justify-center">
        {/* Background Illustrated Map Geometry, Marching Trail & Flying Paper Planes */}
        <svg
          viewBox="0 0 1200 640"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="home-pink-wash" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#F8C2E4" stopOpacity="0.62" />
              <stop offset="55%" stopColor="#F2A2D4" stopOpacity="0.54" />
              <stop offset="100%" stopColor="#E68BC7" stopOpacity="0.58" />
            </linearGradient>

            {/* Reusable illustrated folded paper planes (nose pointing +X for rotate="auto") */}
            <g
              id="sketch-paper-plane-sky"
              stroke="#4A3B8F"
              strokeWidth="1.9"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <polygon points="-15,10 18,0 -6,3" fill="#E6F5FC" />
              <polygon points="-10,0 18,0 -6,3 -9,8" fill="#6EC3E8" />
              <polygon points="-16,-11 18,0 -10,0" fill="#FFFFFF" />
            </g>

            <g
              id="sketch-paper-plane-pink"
              stroke="#4A3B8F"
              strokeWidth="1.9"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <polygon points="-15,10 18,0 -6,3" fill="#FCE6F4" />
              <polygon points="-10,0 18,0 -6,3 -9,8" fill="#F2A2D4" />
              <polygon points="-16,-11 18,0 -10,0" fill="#FFFFFF" />
            </g>

            {/* Two smooth closed swirling loops around the map sheet (invisible paths) */}
            <path
              id="plane-swirl-1"
              d="M140,145 C290,35 565,50 795,95 C1065,145 1145,270 1070,415 C995,555 745,595 520,555 C270,510 55,470 70,310 C80,215 70,195 140,145 Z"
            />
            <path
              id="plane-swirl-2"
              d="M1055,500 C910,595 620,585 385,535 C120,480 45,355 125,210 C205,70 465,38 710,82 C955,126 1150,185 1135,345 C1125,435 1125,455 1055,500 Z"
            />
          </defs>

          {/* Signature Rose-Pink Polygon Map Area with soft pink gradient */}
          <polygon
            points="125,215 995,95 1075,265 925,535 675,580 185,545"
            fill="url(#home-pink-wash)"
          />

          {/* Decorative Indigo Stitched / Battlement Map Ridge along top edge */}
          <path
            d="M125,215 L995,95"
            stroke="#4A3B8F"
            strokeWidth="12"
            strokeDasharray="10 8"
            opacity="0.24"
          />

          {/* Winding Animated Marching Dashed Purple Route Trail across the sheet */}
          <path
            d="M-30,455 C140,425 225,525 360,465 C495,405 425,275 590,260 C745,245 775,380 915,320 C1025,272 1030,145 1230,110"
            fill="none"
            stroke="#4A3B8F"
            strokeWidth="3"
            strokeDasharray="9 8"
            strokeLinecap="round"
            opacity="0.72"
            className="map-trail-march"
          />

          {/* Secondary subtle sky-blue map contour dots */}
          <circle cx="195" cy="115" r="7" fill="#6EC3E8" opacity="0.78" />
          <circle cx="1040" cy="155" r="8" fill="#6EC3E8" opacity="0.78" />
          <circle cx="965" cy="495" r="6" fill="#6EC3E8" opacity="0.78" />
          <circle cx="290" cy="575" r="9" fill="#4A3B8F" opacity="0.22" />
          <circle cx="322" cy="586" r="6" fill="#4A3B8F" opacity="0.22" />

          {/* 2 Clean Sketched Paper Planes Swirling Around the Page */}
          {prefersReducedMotion ? (
            <>
              <use href="#sketch-paper-plane-sky" transform="translate(265 110) rotate(-12) scale(1)" />
              <use href="#sketch-paper-plane-pink" transform="translate(935 305) rotate(-26) scale(0.92)" />
            </>
          ) : (
            <>
              <g opacity="0.95">
                <use href="#sketch-paper-plane-sky" transform="scale(1)" />
                <animateMotion dur="22s" begin="-3s" repeatCount="indefinite" rotate="auto">
                  <mpath href="#plane-swirl-1" />
                </animateMotion>
              </g>

              <g opacity="0.92">
                <use href="#sketch-paper-plane-pink" transform="scale(0.88)" />
                <animateMotion dur="26s" begin="-12s" repeatCount="indefinite" rotate="auto">
                  <mpath href="#plane-swirl-2" />
                </animateMotion>
              </g>
            </>
          )}
        </svg>

        {/* TOP DECORATION BAR (Mobile/Tablet flow + Desktop absolute corners) */}
        <div className="relative z-10 flex w-full items-start justify-between xl:static">
          {/* Top-Left Sketched Magnifier + Margin Note */}
          <div className="group flex cursor-default items-center gap-0.5 transition-transform duration-200 hover:scale-105 xl:absolute xl:left-8 xl:top-6">
            <div className="sketch-magnifier-peek">
              <SketchMagnifier className="h-10 w-12 sm:h-14 sm:w-16" />
            </div>
            <span className="font-sketch -ml-1.5 -mt-3.5 rotate-[-6deg] rounded-full px-1.5 text-xs font-semibold text-[#4A3B8F] transition-colors group-hover:bg-gradient-to-r group-hover:from-[#FFF0F9] group-hover:to-[#F2A2D4] sm:-ml-2 sm:-mt-5 sm:text-sm">
              Where next?
            </span>
          </div>

          {/* Top-Right Compass & Star Sticker */}
          <div className="flex cursor-default items-center gap-1.5 transition-transform duration-200 hover:scale-110 xl:absolute xl:right-8 xl:top-6">
            <div className="sketch-twinkle">
              <SketchStar className="h-4 w-4 -rotate-12 sm:h-5 sm:w-5" />
            </div>
            <div className="sketch-compass-wiggle">
              <SketchCompass className="h-9 w-9 sm:h-12 sm:w-12" />
            </div>
          </div>
        </div>

        {/* MOBILE & TABLET TOP LANDMARK SKETCHES (Twin Towers + Kinabalu above center card) */}
        <div className="relative z-10 my-2 flex w-full max-w-[480px] items-end justify-between px-2 xl:hidden">
          <div className="map-landmark-sticker flex cursor-default flex-col items-center">
            <div className="sketch-pin-bob">
              <TeardropPin number={1} className="mb-0.5 h-5 w-4.5 -rotate-6" />
            </div>
            <div className="sketch-float-soft">
              <SketchTwinTowers className="h-16 w-12" />
            </div>
            <span className="map-landmark-label mt-0.5 rounded-full bg-white/90 px-2 py-0.5 text-[9.5px] font-bold text-[#4A3B8F] shadow-sm transition">
              Kuala Lumpur
            </span>
          </div>

          <div className="map-landmark-sticker flex cursor-default flex-col items-center">
            <div className="sketch-pin-bob" style={{ animationDelay: '0.6s' }}>
              <TeardropPin number={2} className="mb-0.5 h-5 w-4.5 rotate-6" />
            </div>
            <div className="sketch-float-soft" style={{ animationDelay: '0.8s' }}>
              <SketchKinabalu className="h-12 w-20" />
            </div>
            <span className="map-landmark-label mt-0.5 rounded-full bg-white/90 px-2 py-0.5 text-[9.5px] font-bold text-[#4A3B8F] shadow-sm transition">
              Sabah &amp; Sarawak
            </span>
          </div>
        </div>

        {/* DESKTOP LEFT MARGIN LANDMARK: Petronas Twin Towers + Bush + Pin 1 */}
        <div className="absolute left-12 top-1/2 z-10 hidden -translate-y-1/2 flex-col items-center xl:flex">
          <div className="map-landmark-sticker relative flex cursor-default flex-col items-center">
            <div className="sketch-pin-bob">
              <TeardropPin number={1} className="mb-1 h-7 w-6 -rotate-6" />
            </div>
            <div className="sketch-float-soft">
              <SketchTwinTowers className="h-28 w-20" />
            </div>
            <div className="sketch-bush-sway -mt-4 ml-12">
              <SketchTreeBush className="h-8 w-14" />
            </div>
            <span className="map-landmark-label mt-1 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-[#4A3B8F] shadow-sm transition">
              Kuala Lumpur
            </span>
          </div>
        </div>

        {/* DESKTOP UPPER-RIGHT LANDMARK: Mount Kinabalu + Pin 2 */}
        <div className="absolute right-14 top-24 z-10 hidden flex-col items-center xl:flex">
          <div className="map-landmark-sticker relative flex cursor-default flex-col items-center">
            <div className="sketch-pin-bob" style={{ animationDelay: '0.6s' }}>
              <TeardropPin number={2} className="mb-1 h-7 w-6 rotate-6" />
            </div>
            <div className="sketch-float-soft" style={{ animationDelay: '0.8s' }}>
              <SketchKinabalu className="h-16 w-28" />
            </div>
            <span className="map-landmark-label mt-1 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-[#4A3B8F] shadow-sm transition">
              Sabah &amp; Sarawak
            </span>
          </div>
        </div>

        {/* DESKTOP LOWER-RIGHT LANDMARK: Kelantan Wau Bulan + Bush + Pin 3 */}
        <div className="absolute bottom-10 right-16 z-10 hidden flex-col items-center xl:flex">
          <div className="map-landmark-sticker relative flex cursor-default flex-col items-center">
            <div className="flex items-end gap-1">
              <div className="sketch-bush-sway" style={{ animationDelay: '0.4s' }}>
                <SketchTreeBush className="h-7 w-12" />
              </div>
              <div className="sketch-pin-bob" style={{ animationDelay: '1.1s' }}>
                <TeardropPin number={3} className="h-7 w-6 -rotate-3" />
              </div>
            </div>
            <div className="sketch-wau-sway -mt-1">
              <SketchWauBulan className="h-18 w-22" />
            </div>
            <span className="map-landmark-label mt-0.5 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-[#4A3B8F] shadow-sm transition">
              Kelantan
            </span>
          </div>
        </div>

        {/* Center Hero Collage Card with soft pink gradient hover */}
        <section className="relative z-10 mx-auto my-2 flex w-full max-w-[540px] flex-col items-center text-center xl:my-0">
          <div className="map-card map-hero-card relative w-full px-5 py-5 sm:px-8 sm:py-7">
            {/* Corner Sticker Pin + Botanical Accent (animated on mobile & desktop) */}
            <div
              className="sketch-pin-bob pointer-events-none absolute -left-2.5 -top-3.5 sm:-left-3 sm:-top-4"
              style={{ animationDelay: '0.3s' }}
            >
              <TeardropPin number="★" className="h-7 w-6 -rotate-12 sm:h-8 sm:w-7" />
            </div>
            <div
              className="sketch-bush-sway pointer-events-none absolute -bottom-3 -right-2.5 sm:-right-3"
              style={{ animationDelay: '0.7s' }}
            >
              <SketchTreeBush className="h-7 w-12 sm:h-8 sm:w-14" />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#4A3B8F]/30 bg-[#E6F5FC] px-3 py-0.5 text-[10px] font-bold text-[#4A3B8F] transition-colors hover:bg-gradient-to-r hover:from-[#FFF0F9] hover:to-[#F2A2D4] sm:text-[11px]">
              <span className="h-2 w-2 rounded-full bg-[#6AB87A]" aria-hidden="true" />
              <span>MALAYSIA &amp; WORLDWIDE · PHOTOS &amp; VIDEOS · 100% LOCAL</span>
            </div>

            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#4A3B8F] sm:mt-3 sm:text-4xl">
              Once Upon a Miles
            </h1>

            <p className="font-sketch mt-1.5 text-sm font-semibold text-[#6C638F] sm:text-base">
              Not all those who wander are lost. — J.R.R. Tolkien
            </p>

            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#574E7D] sm:mt-2.5 sm:text-[13px]">
              Drop your own photos and video clips in any size, connect your destinations, and
              export an animated MP4 right in your browser. Choose your map below:
            </p>

            {/* Two Map Mode Options: 1. Malaysia (all states & districts) | 2. Worldwide (countries) */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => onStartEditor('malaysia')}
                className="map-legend-pill group relative flex min-h-[104px] flex-col items-start rounded-xl border-2 border-[#4A3B8F] bg-white p-2.5 text-left shadow-[3px_3px_0_#F2A2D4] sm:p-3.5"
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#4A3B8F] bg-[#FCE6F4] text-[#4A3B8F] sm:h-8 sm:w-8">
                    <MapPin className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#4A3B8F] px-2 py-0.5 text-[9.5px] font-extrabold text-white transition-transform group-hover:translate-x-0.5 sm:px-2.5 sm:text-[10px]">
                    {hasExistingSession && activeScope === 'malaysia' ? 'Resume' : 'Start'}
                    <ArrowRight className="h-2.5 w-2.5 sm:h-3 sm:w-3" aria-hidden="true" />
                  </span>
                </div>
                <span className="mt-2 text-sm font-extrabold text-[#4A3B8F] sm:text-base">
                  Malaysia
                </span>
                <span className="mt-0.5 text-[10px] leading-snug font-medium text-[#574E7D] sm:text-[11px]">
                  All 13 states &amp; 160+ districts
                </span>
              </button>

              <button
                type="button"
                onClick={() => onStartEditor('world')}
                className="map-legend-pill group relative flex min-h-[104px] flex-col items-start rounded-xl border-2 border-[#4A3B8F] bg-white p-2.5 text-left shadow-[3px_3px_0_#6EC3E8] sm:p-3.5"
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#4A3B8F] bg-[#E6F5FC] text-[#4A3B8F] sm:h-8 sm:w-8">
                    <Globe className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#4A3B8F] px-2 py-0.5 text-[9.5px] font-extrabold text-white transition-transform group-hover:translate-x-0.5 sm:px-2.5 sm:text-[10px]">
                    {hasExistingSession && activeScope === 'world' ? 'Resume' : 'Start'}
                    <ArrowRight className="h-2.5 w-2.5 sm:h-3 sm:w-3" aria-hidden="true" />
                  </span>
                </div>
                <span className="mt-2 text-sm font-extrabold text-[#4A3B8F] sm:text-base">
                  Worldwide
                </span>
                <span className="mt-0.5 text-[10px] leading-snug font-medium text-[#574E7D] sm:text-[11px]">
                  200+ countries by name
                </span>
              </button>
            </div>

            {/* 3 Illustrated Map Legend Badges with pink gradient hover */}
            <div className="mt-4 grid grid-cols-3 gap-1.5 border-t border-dashed border-[#4A3B8F]/25 pt-3.5 text-center sm:mt-5 sm:gap-2 sm:pt-4">
              <div className="map-legend-pill cursor-default rounded-lg border border-[#6EC3E8] bg-[#E6F5FC]/60 px-1.5 py-1.5 sm:px-2">
                <p className="text-xs font-extrabold text-[#4A3B8F] sm:text-sm">Malaysia</p>
                <p className="text-[9.5px] font-medium text-[#574E7D] sm:text-[10px]">
                  13 states · all districts
                </p>
              </div>
              <div className="map-legend-pill cursor-default rounded-lg border border-[#F2A2D4] bg-[#FCE6F4]/60 px-1.5 py-1.5 sm:px-2">
                <p className="text-xs font-extrabold text-[#4A3B8F] sm:text-sm">Worldwide</p>
                <p className="text-[9.5px] font-medium text-[#574E7D] sm:text-[10px]">
                  200+ countries
                </p>
              </div>
              <div className="map-legend-pill cursor-default rounded-lg border border-[#6AB87A] bg-[#E7F6EA]/70 px-1.5 py-1.5 sm:px-2">
                <p className="text-xs font-extrabold text-[#4A3B8F] sm:text-sm">Any Photo</p>
                <p className="text-[9.5px] font-medium text-[#574E7D] sm:text-[10px]">
                  Landscape · Portrait · 1:1
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* BOTTOM BAR: Pink Ribbon Banner (ALL screens) + Mobile Wau Bulan Sketch */}
        <div className="relative z-10 mt-2 flex w-full items-end justify-between xl:static xl:mt-0">
          <div className="group flex cursor-default items-center gap-1.5 transition-transform duration-200 hover:scale-105 xl:absolute xl:bottom-7 xl:left-8">
            <div className="map-ribbon px-4 py-1 text-[10.5px] font-extrabold tracking-wider uppercase shadow-sm transition-all group-hover:bg-gradient-to-r group-hover:from-[#F487CA] group-hover:via-[#F2A2D4] group-hover:to-[#D58AF0] sm:px-5 sm:py-1.5 sm:text-xs">
              MALAYSIA ROUTE ATLAS
            </div>
            <div className="sketch-twinkle" style={{ animationDelay: '0.9s' }}>
              <SketchStar className="h-3.5 w-3.5 sm:h-4 sm:w-4" color="#6EC3E8" />
            </div>
          </div>

          <div className="map-landmark-sticker flex cursor-default flex-col items-center xl:hidden">
            <div className="flex items-end gap-0.5">
              <div className="sketch-bush-sway" style={{ animationDelay: '0.4s' }}>
                <SketchTreeBush className="h-5 w-9" />
              </div>
              <div className="sketch-pin-bob" style={{ animationDelay: '1.1s' }}>
                <TeardropPin number={3} className="h-5 w-4.5 -rotate-3" />
              </div>
            </div>
            <div className="sketch-wau-sway -mt-1">
              <SketchWauBulan className="h-13 w-16" />
            </div>
            <span className="map-landmark-label mt-0.5 rounded-full bg-white/90 px-2 py-0.5 text-[9.5px] font-bold text-[#4A3B8F] shadow-sm transition">
              Kelantan
            </span>
          </div>
        </div>
      </div>
    </main>
  );
}
