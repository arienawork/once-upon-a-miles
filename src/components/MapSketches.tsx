/**
 * Hand-drawn map doodles & editorial zine SVG sketches inspired by the folded-map palette:
 * Deep Indigo (#4A3B8F), Rose Pink (#F2A2D4), Sky Blue (#6EC3E8), Leaf Green (#6AB87A).
 */

export function TeardropPin({
  number,
  className = 'h-7 w-6',
}: {
  number: number | string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 28 34" className={className} aria-hidden="true">
      <path
        d="M14 1.5C7.1 1.5 1.5 7.1 1.5 14c0 8.5 10.6 17.5 12 18.6a.8.8 0 0 0 1 0c1.4-1.1 12-10.1 12-18.6C26.5 7.1 20.9 1.5 14 1.5Z"
        fill="#6EC3E8"
        stroke="#4A3B8F"
        strokeWidth="1.75"
      />
      <text
        x="14"
        y="17.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="12"
        fontWeight="800"
        fontFamily="Plus Jakarta Sans, sans-serif"
      >
        {number}
      </text>
    </svg>
  );
}

export function SketchTreeBush({ className = 'w-14 h-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 72 44" className={className} aria-hidden="true">
      <path
        d="M12 37c-5 0-9-3.4-9-8 0-3.7 2.6-6.8 6.3-7.6C10.5 13 17.8 7 26.8 7c6.4 0 12 3.3 15 8.2 1.8-1 3.9-1.5 6.2-1.5 7.2 0 13 5.3 13 11.9 0 1.2-.2 2.4-.6 3.5 3.4 1.2 5.6 4.1 5.6 7.4 0 4.4-3.7 7.5-8.5 7.5H12Z"
        fill="#6AB87A"
        stroke="#4A3B8F"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M18 31c3-2 7-2 10 0M42 29c2.5-1.5 6-1.5 8.5 0"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.55"
        fill="none"
      />
    </svg>
  );
}

export function SketchStar({ className = 'w-5 h-5', color = '#F2A2D4' }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M12 2.2l2.8 6.1 6.7.7-5 4.5 1.4 6.6L12 16.7 6.1 20.1l1.4-6.6-5-4.5 6.7-.7L12 2.2Z"
        fill={color}
        stroke="#4A3B8F"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SketchMagnifier({ className = 'w-16 h-14' }: { className?: string }) {
  return (
    <svg viewBox="0 0 84 64" className={className} fill="none" aria-hidden="true">
      <circle cx="38" cy="24" r="15" fill="#FFFFFF" fillOpacity="0.85" stroke="#4A3B8F" strokeWidth="2.5" />
      <circle cx="38" cy="24" r="10.5" stroke="#6EC3E8" strokeWidth="1.4" strokeDasharray="3 3" />
      <path d="M27 35L11 51" stroke="#4A3B8F" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M51 34c8 6 12 14 24 8" stroke="#4A3B8F" strokeWidth="1.6" strokeDasharray="3.5 3.5" strokeLinecap="round" />
      <text
        x="71"
        y="30"
        fill="#4A3B8F"
        fontSize="20"
        fontWeight="800"
        fontFamily="Plus Jakarta Sans, sans-serif"
      >
        ?
      </text>
    </svg>
  );
}

export function SketchCompass({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 56" className={className} fill="none" aria-hidden="true">
      <circle cx="28" cy="28" r="21" fill="#FCFBF7" stroke="#4A3B8F" strokeWidth="1.8" strokeDasharray="4 3" />
      <circle cx="28" cy="28" r="16" stroke="#6EC3E8" strokeWidth="1.2" />
      <path d="M28 9l4 15 15 4-15 4-4 15-4-15-15-4 15-4 4-15Z" fill="#F2A2D4" stroke="#4A3B8F" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="28" cy="28" r="3" fill="#4A3B8F" />
      <text x="28" y="7" textAnchor="middle" fill="#4A3B8F" fontSize="7.5" fontWeight="800">N</text>
    </svg>
  );
}

/** Crisp architectural ink-sketch of Petronas Twin Towers */
export function SketchTwinTowers({ className = 'w-16 h-24' }: { className?: string }) {
  return (
    <svg viewBox="0 0 76 112" className={className} fill="none" aria-hidden="true">
      {/* Sky-blue sticker silhouette backing */}
      <path
        d="M17 104V40l5-10V18l3-13 3 13v12l5 10v16h10V40l5-10V18l3-13 3 13v12l5 10v64H17Z"
        fill="#E6F5FC"
        stroke="#6EC3E8"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {/* Left tower ink sketch */}
      <path d="M25 6v12m-4 12h8m-10 12h12m-13 14h14m-15 16h16M18 104V40l4-10V18h6v12l4 10v64" stroke="#4A3B8F" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      {/* Right tower ink sketch */}
      <path d="M51 6v12m-4 12h8m-10 12h12m-13 14h14m-15 16h16M44 104V40l4-10V18h6v12l4 10v64" stroke="#4A3B8F" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      {/* Skybridge */}
      <path d="M32 58h12M32 62h12M34 62l4 10 4-10" stroke="#4A3B8F" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {/* Ground line */}
      <path d="M10 104h56" stroke="#4A3B8F" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Crisp ink-sketch of Mount Kinabalu & Borneo peak */
export function SketchKinabalu({ className = 'w-24 h-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 112 72" className={className} fill="none" aria-hidden="true">
      {/* Cutout backing */}
      <path
        d="M8 62L32 24l12 10 14-22 14 17 10-8 22 41H8Z"
        fill="#E6F5FC"
        stroke="#6EC3E8"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {/* Peak ink lines */}
      <path d="M10 62L33 25l11 9 14-21 14 16 10-7 20 40" stroke="#4A3B8F" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M58 13l-4 14 6 6M33 25l3 12M72 29l-5 12" stroke="#4A3B8F" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />
      {/* Little clouds */}
      <path d="M16 18c2-3 7-3 9 0 2 0 4 1.5 4 3.5H13c0-2 1.5-3.5 3-3.5Z" fill="#FFFFFF" stroke="#4A3B8F" strokeWidth="1.3" />
      <path d="M84 15c2-2.5 6-2.5 8 0 1.5 0 3 1.2 3 2.8H81.5c0-1.6 1-2.8 2.5-2.8Z" fill="#FFFFFF" stroke="#4A3B8F" strokeWidth="1.3" />
      <path d="M6 62h100" stroke="#4A3B8F" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Crisp ink-sketch of Kelantan's iconic Wau Bulan (crescent moon kite) */
export function SketchWauBulan({ className = 'w-20 h-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 84" className={className} fill="none" aria-hidden="true">
      {/* Sky-blue cutout sticker silhouette backing */}
      <path
        d="M50 7c3 4 4 8 4 12 13-4 27-2 36 7 2 2 1 6-2 7-11 4-20 4-30 9 3 6 4 10 4 14 10-1 18-4 23-10 2-2 5 0 4 3-4 15-19 25-39 25S15 64 11 49c-1-3 2-5 4-3 5 6 13 9 23 10 0-4 1-8 4-14-10-5-19-5-30-9-3-1-4-5-2-7 9-9 23-11 36-7 0-4 1-8 4-12Z"
        fill="#E6F5FC"
        stroke="#6EC3E8"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      {/* Upper sweeping Wau wings (Sayap) */}
      <path
        d="M50 9c2.5 3.5 3.5 7 3.5 11.5C66 17 79 19 88 27.5c1.5 1.4.8 4-1.2 4.8-10.5 3.6-20 3.5-29.8 8.5-3.2 1.6-10.8 1.6-14 0-9.8-5-19.3-4.9-29.8-8.5-2-.8-2.7-3.4-1.2-4.8 9-8.5 22-10.5 34.5-7C46.5 16 47.5 12.5 50 9Z"
        fill="#FFFFFF"
        stroke="#4A3B8F"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Rose-pink traditional wing panels */}
      <path
        d="M23 26.5c6-3 14-3 21-1M77 26.5c-6-3-14-3-21-1"
        stroke="#F2A2D4"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* Slender waist (Pinggang) */}
      <path
        d="M44.5 41.5c1.5 5 1.5 10.5 0 15.5h11c-1.5-5-1.5-10.5 0-15.5"
        fill="#FFFFFF"
        stroke="#4A3B8F"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      {/* Iconic crescent-moon tail (Ekor Bulan) */}
      <path
        d="M50 56c12.5 0 23.5-3.8 31.5-11.2 1.8-1.7 4.4-.2 3.7 2.2C81.2 61.5 67.5 72 50 72S18.8 61.5 14.8 47c-.7-2.4 1.9-3.9 3.7-2.2C26.5 52.2 37.5 56 50 56Z"
        fill="#F2A2D4"
        stroke="#4A3B8F"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Delicate centre spine & batik motifs */}
      <path
        d="M50 11v59M35 61.5c4.5 3 9.5 4.5 15 4.5s10.5-1.5 15-4.5"
        stroke="#4A3B8F"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <circle cx="50" cy="31" r="2.6" fill="#6EC3E8" stroke="#4A3B8F" strokeWidth="1.2" />
      <circle cx="32" cy="27" r="1.8" fill="#4A3B8F" />
      <circle cx="68" cy="27" r="1.8" fill="#4A3B8F" />
      {/* Tiny decorative wing tassels */}
      <path
        d="M14 33.5l-2 5M86 33.5l2 5M50 72c0 4 4 6 8 8"
        stroke="#4A3B8F"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeDasharray="2.5 2.5"
      />
    </svg>
  );
}
