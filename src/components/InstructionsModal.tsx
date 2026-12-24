import { useEffect, useRef } from 'react';
import { Download, ImagePlus, Lock, MapPin, Sliders, X } from 'lucide-react';
import { MAP_ATTRIBUTION } from '../lib/resolveLocation';
import { TeardropPin } from './MapSketches';

interface InstructionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function InstructionsModal({ open, onClose }: InstructionsModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2E2360]/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="instructions-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="map-card flex max-h-[86dvh] w-full max-w-2xl flex-col overflow-hidden">
        {/* Illustrated Map Guide Header */}
        <div className="flex items-center justify-between border-b-2 border-[#4A3B8F] bg-[#4A3B8F] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <TeardropPin number="?" className="h-6 w-5 shrink-0" />
            <h2
              id="instructions-modal-title"
              className="text-base font-extrabold text-white sm:text-lg"
            >
              Field Guide &amp; Instructions
            </h2>
            <span className="hidden rounded-full bg-[#F2A2D4] px-2.5 py-0.5 text-[10px] font-extrabold text-[#2E2360] sm:inline-block">
              MALAYSIA &amp; WORLDWIDE · 100% LOCAL
            </span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close instructions"
            className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white/80 text-white transition hover:bg-[#F2A2D4] hover:border-[#F2A2D4] hover:text-[#2E2360]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Folded-Paper Manual Body */}
        <div className="map-folded-paper map-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 text-xs leading-relaxed text-[#574E7D] sm:px-5">
          {/* 4 Steps Grid */}
          <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <li className="rounded-xl border-2 border-[#4A3B8F]/80 bg-white p-3.5 shadow-[3px_3px_0_#E6F5FC]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#6EC3E8] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  STEP 1
                </span>
                <ImagePlus className="h-4 w-4 text-[#4A3B8F]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-sm font-extrabold text-[#4A3B8F]">
                Add your photos &amp; videos
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#574E7D]">
                Add as many JPG, PNG, WebP, MP4, or WebM files as you want (up to 20 max). GPS
                EXIF tags auto-fill locations locally.
              </p>
            </li>

            <li className="rounded-xl border-2 border-[#4A3B8F]/80 bg-white p-3.5 shadow-[3px_3px_0_#FCE6F4]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F2A2D4] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#2E2360]">
                  STEP 2
                </span>
                <MapPin className="h-4 w-4 text-[#4A3B8F]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-sm font-extrabold text-[#4A3B8F]">Blank = same stop</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#574E7D]">
                In <strong>Malaysia</strong> mode, type any state, district, or alias (<code>KL</code>,{' '}
                <code>Penang</code>, <code>KK</code>). In <strong>Worldwide</strong> mode, type any
                country name (<code>Japan</code>, <code>France</code>, <code>South Korea</code>).
                Leave follow-up fields blank (or repeat the same place) to stay at that stop.
              </p>
            </li>

            <li className="rounded-xl border-2 border-[#4A3B8F]/80 bg-white p-3.5 shadow-[3px_3px_0_#E7F6EA]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#6AB87A] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  STEP 3
                </span>
                <Sliders className="h-4 w-4 text-[#4A3B8F]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-sm font-extrabold text-[#4A3B8F]">
                Reorder, style &amp; audio
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#574E7D]">
                Drag or use ← / → arrows (with Undo). Add optional short notes (trip, date, or
                memory) under each photo, and pick traveller, motion, colours, format &amp; music.
              </p>
            </li>

            <li className="rounded-xl border-2 border-[#4A3B8F]/80 bg-white p-3.5 shadow-[3px_3px_0_#E6F5FC]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#4A3B8F] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  STEP 4
                </span>
                <Download className="h-4 w-4 text-[#4A3B8F]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-sm font-extrabold text-[#4A3B8F]">Preview &amp; make MP4</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#574E7D]">
                Press Play to loop and scrub live, then hit <strong>Make Video (MP4)</strong> to
                render <code>1440×1080</code> or <code>1080×1920</code> locally.
              </p>
            </li>
          </ol>

          {/* Grouping Cheat Sheet */}
          <div className="rounded-xl border-2 border-[#4A3B8F]/80 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="map-ribbon px-3.5 py-0.5 text-[11px] font-extrabold tracking-wide uppercase">
                Grouping Example
              </span>
              <span className="rounded-full bg-[#E6F5FC] px-2.5 py-0.5 text-[10.5px] font-bold text-[#4A3B8F]">
                6 items → 3 stops
              </span>
            </div>
            <p className="mt-2 text-[11px] text-[#574E7D]">
              Each new location starts a new stop. Blank fields—or repeating the same location—stay
              at the current stop.
            </p>

            <div className="mt-2.5 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {[
                { idx: '01', stop: 'Stop 1', input: 'Kota Bharu', explicit: true },
                { idx: '02', stop: 'Stop 1', input: 'blank', explicit: false },
                { idx: '03', stop: 'Stop 1', input: 'blank', explicit: false },
                { idx: '04', stop: 'Stop 2', input: 'KL', explicit: true },
                { idx: '05', stop: 'Stop 2', input: 'blank', explicit: false },
                { idx: '06', stop: 'Stop 3', input: 'Penang', explicit: true },
              ].map((cell) => (
                <div
                  key={cell.idx}
                  className="rounded-lg border border-[#4A3B8F]/35 bg-[#FCFBF7] p-1.5 text-center"
                >
                  <div className="font-mono-map text-[9.5px] font-semibold text-[#6C638F]">
                    {cell.idx}
                  </div>
                  <div
                    className={`mt-0.5 rounded-full px-1 py-0.5 text-[9.5px] font-extrabold ${
                      cell.explicit
                        ? 'bg-[#6EC3E8] text-white'
                        : 'bg-[#FCE6F4] text-[#4A3B8F]'
                    }`}
                  >
                    {cell.stop}
                  </div>
                  <div
                    className={`mt-1 truncate text-[10px] ${
                      cell.explicit ? 'font-bold text-[#2E2360]' : 'italic text-[#8E86AE]'
                    }`}
                  >
                    {cell.input}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Coverage, Coordinates & Privacy */}
          <div className="rounded-xl border-2 border-[#4A3B8F]/80 bg-white p-3.5 space-y-2 text-[11.5px]">
            <h3 className="text-sm font-extrabold text-[#4A3B8F]">
              Districts, Coordinates &amp; Privacy
            </h3>
            <p>
              <strong className="text-[#2E2360]">Map Modes:</strong> Choose{' '}
              <strong>Malaysia</strong> for all 13 states, 3 federal territories, and every official
              district, or choose <strong>Worldwide</strong> to plot routes across 200+ countries by
              country name.
            </p>
            <p>
              <strong className="text-[#2E2360]">Manual Coordinates:</strong> Enter decimal{' '}
              <code>latitude, longitude</code> inside Malaysia — e.g.{' '}
              <code className="rounded bg-[#E6F5FC] px-1.5 py-0.5 font-semibold text-[#4A3B8F]">
                6.1254, 102.2381
              </code>{' '}
              or{' '}
              <code className="rounded bg-[#E6F5FC] px-1.5 py-0.5 font-semibold text-[#4A3B8F]">
                3.1390, 101.6869
              </code>
              .
            </p>
            <p className="flex items-start gap-1.5">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6AB87A]" aria-hidden="true" />
              <span>
                All media, EXIF GPS tags, audio, and MP4 exports stay strictly in browser memory.
                Refreshing clears unsaved edits.
              </span>
            </p>
            <p className="pt-1 text-[10px] text-[#6C638F]">
              Once Upon a Miles · {MAP_ATTRIBUTION}
            </p>
          </div>
        </div>

        {/* Footer Close Button */}
        <div className="flex justify-end border-t-2 border-[#4A3B8F]/20 bg-[#FCFBF7] px-4 py-2.5 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="map-btn-primary min-h-[34px] px-5 py-1 text-xs font-bold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
