import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  ImagePlus,
  Loader2,
  Music,
  Pause,
  Play,
  Square,
  Trash2,
  VolumeX,
} from 'lucide-react';
import {
  decodeCustomAudioFile,
  getPresetAudioBuffer,
  PRESET_TRACKS,
} from '../lib/audioLibrary';
import {
  BACKGROUND_COLOR_PRESETS,
  LAND_COLOR_PRESETS,
  ROUTE_COLOR_PRESETS,
  TITLE_COLOR_PRESETS,
  WATER_COLOR_PRESETS,
} from '../lib/resolveLocation';
import {
  getExportDimensions,
  type ExportCapabilities,
  type VideoExportProgress,
} from '../lib/videoExport';
import type {
  AspectRatioFormat,
  JourneySettings,
  MotionMode,
  RouteStyle,
  TravellerType,
} from '../types/trip';

interface SettingsPanelProps {
  settings: JourneySettings;
  playable: boolean;
  totalDuration: number;
  exportCaps: ExportCapabilities | null;
  exportProgress: VideoExportProgress | null;
  exportError: string | null;
  isExporting: boolean;
  onUpdateSettings: (patch: Partial<JourneySettings>) => void;
  onUploadSelfie: (file: File) => void;
  onUploadOpeningPhoto: (file: File) => void;
  onRemoveOpeningPhoto: () => void;
  onStartMp4Export: () => void;
  onStartWebmExport: () => void;
  onCancelExport: () => void;
}

function SectionHeading({ num, title }: { num: string; title: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#6EC3E8] text-[10px] font-extrabold text-white">
        {num}
      </span>
      <h3 className="text-sm font-extrabold text-[#4A3B8F]">{title}</h3>
    </div>
  );
}

function ColorRow({
  label,
  value,
  presets,
  onChange,
}: {
  label: string;
  value: string;
  presets: Array<{ label: string; value: string }>;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-bold text-[#2E2360]">{label}</span>
      <div className="flex items-center gap-1.5">
        {presets.map((p) => {
          const active = value.toLowerCase() === p.value.toLowerCase();
          return (
            <button
              key={p.value}
              type="button"
              onClick={() => onChange(p.value)}
              title={`${label}: ${p.label}`}
              aria-label={`${label}: ${p.label}`}
              aria-pressed={active}
              className={`h-5 w-5 rounded-full border-2 border-[#4A3B8F] transition ${
                active ? 'scale-115 ring-2 ring-[#F2A2D4] ring-offset-1' : 'hover:scale-105'
              }`}
              style={{ backgroundColor: p.value }}
            />
          );
        })}
        <label
          title={`Custom ${label.toLowerCase()}`}
          className="relative inline-flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-[#4A3B8F] bg-white text-[10px] font-bold text-[#4A3B8F]"
        >
          <span>+</span>
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-label={`Custom ${label.toLowerCase()}`}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  );
}

export function SettingsPanel({
  settings,
  playable,
  totalDuration,
  exportCaps,
  exportProgress,
  exportError,
  isExporting,
  onUpdateSettings,
  onUploadSelfie,
  onUploadOpeningPhoto,
  onRemoveOpeningPhoto,
  onStartMp4Export,
  onStartWebmExport,
  onCancelExport,
}: SettingsPanelProps) {
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const openingInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const [previewingTrackId, setPreviewingTrackId] = useState<string | null>(null);
  const [audioUploadError, setAudioUploadError] = useState<string | null>(null);
  const [isDecodingAudio, setIsDecodingAudio] = useState(false);

  const trackPreviewCtxRef = useRef<AudioContext | null>(null);
  const trackPreviewSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopTrackCardPreview = () => {
    if (trackPreviewSrcRef.current) {
      try {
        trackPreviewSrcRef.current.stop();
        trackPreviewSrcRef.current.disconnect();
      } catch {
        // ignore
      }
      trackPreviewSrcRef.current = null;
    }
    setPreviewingTrackId(null);
  };

  useEffect(() => {
    return () => {
      stopTrackCardPreview();
      if (trackPreviewCtxRef.current && trackPreviewCtxRef.current.state !== 'closed') {
        void trackPreviewCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const toggleTrackCardPreview = async (trackId: string) => {
    if (previewingTrackId === trackId) {
      stopTrackCardPreview();
      return;
    }
    stopTrackCardPreview();
    setPreviewingTrackId(trackId);

    try {
      const buf = await getPresetAudioBuffer(trackId);
      if (!trackPreviewCtxRef.current || trackPreviewCtxRef.current.state === 'closed') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        trackPreviewCtxRef.current = new AudioCtx();
      }
      const ctx = trackPreviewCtxRef.current;
      if (ctx.state === 'suspended') await ctx.resume();

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0.65;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      trackPreviewSrcRef.current = src;
    } catch {
      setPreviewingTrackId(null);
    }
  };

  const handleCustomAudioUpload = async (file: File) => {
    setAudioUploadError(null);
    setIsDecodingAudio(true);
    stopTrackCardPreview();
    try {
      const decoded = await decodeCustomAudioFile(file);
      if (settings.audioSelection.kind === 'custom') {
        URL.revokeObjectURL(settings.audioSelection.objectUrl);
      }
      onUpdateSettings({
        audioSelection: {
          kind: 'custom',
          fileName: file.name,
          objectUrl: decoded.objectUrl,
          buffer: decoded.buffer,
          duration: decoded.duration,
        },
      });
    } catch (err) {
      setAudioUploadError(err instanceof Error ? err.message : 'Unable to load audio file.');
    } finally {
      setIsDecodingAudio(false);
    }
  };

  const dims = getExportDimensions(settings.aspectRatio);
  const travellerOptions: Array<{ id: TravellerType; label: string }> = [
    { id: 'selfie', label: 'Your selfie' },
    { id: 'plane', label: 'Plane' },
    { id: 'diamond', label: 'Diamond' },
    { id: 'dot', label: 'Dot' },
  ];
  const motionOptions: Array<{ id: MotionMode; label: string }> = [
    { id: 'smooth', label: 'Smooth' },
    { id: 'stop-motion', label: 'Stop-motion' },
  ];
  const routeStyles: Array<{ id: RouteStyle; label: string }> = [
    { id: 'dashed', label: 'Dashed' },
    { id: 'dotted', label: 'Dotted' },
    { id: 'solid', label: 'Solid' },
  ];
  const formatOptions: Array<{ id: AspectRatioFormat; label: string; desc: string }> = [
    { id: '4:3', label: '4:3', desc: '1440×1080' },
    { id: '9:16', label: '9:16 for reels', desc: '1080×1920' },
  ];

  return (
    <div className="space-y-5 border-t-2 border-dashed border-[#4A3B8F]/25 pt-5">
      {/* 1. Traveller */}
      <section aria-label="Traveller style" className="space-y-2">
        <SectionHeading num="1" title="Traveller" />
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {travellerOptions.map((opt) => {
            const active = settings.travellerType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateSettings({ travellerType: opt.id })}
                className={`min-h-[34px] rounded-full border-2 border-[#4A3B8F] px-2.5 py-1 text-xs font-bold transition ${
                  active
                    ? 'bg-[#4A3B8F] text-white shadow-[2px_2px_0_#F2A2D4]'
                    : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="map-subpanel flex items-center justify-between gap-3 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {settings.selfie ? (
              <img
                src={settings.selfie.previewUrl}
                alt="Current traveller selfie"
                className="h-8 w-8 shrink-0 rounded-full border-2 border-[#6EC3E8] object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-[#4A3B8F]/45 bg-white text-[9.5px] font-bold text-[#6C638F]">
                none
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold text-[#2E2360]">
                {settings.selfie?.fileName || 'No selfie selected'}
              </p>
              <p className="text-[10px] text-[#6C638F]">Circular map avatar</p>
            </div>
          </div>
          <input
            ref={selfieInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            aria-label="Add traveller selfie photo"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadSelfie(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => selfieInputRef.current?.click()}
            className="map-btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1.5 px-3 py-1 text-xs font-bold"
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{settings.selfie ? 'Change Photo' : 'Add Photo'}</span>
          </button>
        </div>
      </section>

      {/* 2. Motion */}
      <section aria-label="Motion style" className="space-y-2">
        <SectionHeading num="2" title="Motion" />
        <div className="grid grid-cols-2 gap-1.5">
          {motionOptions.map((opt) => {
            const active = settings.motion === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateSettings({ motion: opt.id })}
                className={`min-h-[34px] rounded-full border-2 border-[#4A3B8F] px-3 py-1 text-xs font-bold transition ${
                  active
                    ? 'bg-[#4A3B8F] text-white shadow-[2px_2px_0_#F2A2D4]'
                    : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Opening photo */}
      <section aria-label="Opening photo" className="space-y-2">
        <SectionHeading num="3" title="Opening Photo" />
        <div className="map-subpanel flex items-center justify-between gap-3 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {settings.openingPhoto ? (
              <img
                src={settings.openingPhoto.previewUrl}
                alt="Opening cover photo"
                className="h-9 w-12 shrink-0 rounded border-2 border-[#6EC3E8] object-cover"
              />
            ) : (
              <div className="flex h-9 w-12 shrink-0 items-center justify-center rounded border-2 border-dashed border-[#4A3B8F]/45 bg-white text-[9.5px] font-bold text-[#6C638F]">
                off
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold text-[#2E2360]">
                {settings.openingPhoto ? settings.openingPhoto.fileName : 'None selected'}
              </p>
              <p className="text-[10px] text-[#6C638F]">Shrinks into traveller at start</p>
            </div>
          </div>

          <input
            ref={openingInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            aria-label="Add opening cover photo"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadOpeningPhoto(f);
              e.target.value = '';
            }}
          />

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => openingInputRef.current?.click()}
              className="map-btn-secondary inline-flex min-h-[32px] items-center gap-1.5 px-3 py-1 text-xs font-bold"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{settings.openingPhoto ? 'Change Photo' : 'Add Photo'}</span>
            </button>
            {settings.openingPhoto && (
              <button
                type="button"
                onClick={onRemoveOpeningPhoto}
                aria-label="Remove opening photo"
                className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-full border-2 border-[#4A3B8F] bg-white text-[#4A3B8F] hover:bg-[#F2A2D4] hover:text-[#2E2360]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4. Land & Water Colours */}
      <section aria-label="Map colours" className="space-y-2">
        <SectionHeading num="4" title="Map Colours" />
        <div className="map-subpanel space-y-2.5 p-3">
          <ColorRow
            label="Land"
            value={settings.landColor}
            presets={LAND_COLOR_PRESETS}
            onChange={(landColor) => onUpdateSettings({ landColor })}
          />
          <ColorRow
            label="Water"
            value={settings.waterColor}
            presets={WATER_COLOR_PRESETS}
            onChange={(waterColor) => onUpdateSettings({ waterColor })}
          />
        </div>
      </section>

      {/* 5. Route Style & Colour */}
      <section aria-label="Route styling" className="space-y-2">
        <SectionHeading num="5" title="Route Trail" />
        <div className="grid grid-cols-3 gap-1.5">
          {routeStyles.map((st) => {
            const active = settings.routeStyle === st.id;
            return (
              <button
                key={st.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateSettings({ routeStyle: st.id })}
                className={`min-h-[34px] rounded-full border-2 border-[#4A3B8F] px-2 py-1 text-xs font-bold transition ${
                  active
                    ? 'bg-[#4A3B8F] text-white shadow-[2px_2px_0_#F2A2D4]'
                    : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
        <div className="map-subpanel p-3">
          <ColorRow
            label="Route colour"
            value={settings.routeColor}
            presets={ROUTE_COLOR_PRESETS}
            onChange={(routeColor) => onUpdateSettings({ routeColor })}
          />
        </div>
      </section>

      {/* 6. Titles */}
      <section aria-label="Titles" className="space-y-2">
        <SectionHeading num="6" title="Map Titles" />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="left-title-input" className="block text-[11px] font-bold text-[#6C638F]">
              Left title
            </label>
            <input
              id="left-title-input"
              type="text"
              maxLength={32}
              value={settings.leftTitle}
              onChange={(e) => onUpdateSettings({ leftTitle: e.target.value })}
              placeholder="my 2026"
              className="mt-1 w-full rounded-lg border-2 border-[#4A3B8F]/50 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#2E2360] focus:border-[#4A3B8F] focus:bg-[#E6F5FC]/40 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="right-title-input" className="block text-[11px] font-bold text-[#6C638F]">
              Right title
            </label>
            <input
              id="right-title-input"
              type="text"
              maxLength={32}
              value={settings.rightTitle}
              onChange={(e) => onUpdateSettings({ rightTitle: e.target.value })}
              placeholder="travel map"
              className="mt-1 w-full rounded-lg border-2 border-[#4A3B8F]/50 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#2E2360] focus:border-[#4A3B8F] focus:bg-[#E6F5FC]/40 focus:outline-none"
            />
          </div>
        </div>
        <div className="map-subpanel p-3">
          <ColorRow
            label="Title colour"
            value={settings.titleColor}
            presets={TITLE_COLOR_PRESETS}
            onChange={(titleColor) => onUpdateSettings({ titleColor })}
          />
        </div>
      </section>

      {/* 7. Format & Canvas Background Colour */}
      <section aria-label="Format and canvas background" className="space-y-2">
        <SectionHeading num="7" title="Format" />
        <div className="grid grid-cols-2 gap-1.5">
          {formatOptions.map((opt) => {
            const active = settings.aspectRatio === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateSettings({ aspectRatio: opt.id })}
                className={`flex min-h-[44px] flex-col items-center justify-center rounded-xl border-2 border-[#4A3B8F] px-2 py-1 text-xs transition ${
                  active
                    ? 'bg-[#4A3B8F] text-white shadow-[2px_2px_0_#F2A2D4]'
                    : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                }`}
              >
                <span className="text-xs font-extrabold">{opt.label}</span>
                <span className="text-[9.5px] opacity-80">{opt.desc}</span>
              </button>
            );
          })}
        </div>
        <div className="map-subpanel p-3">
          <ColorRow
            label="Canvas background"
            value={settings.backgroundColor}
            presets={BACKGROUND_COLOR_PRESETS}
            onChange={(backgroundColor) => onUpdateSettings({ backgroundColor })}
          />
        </div>
      </section>

      {/* 8. Pace Slider */}
      <section aria-label="Pace" className="space-y-2">
        <div className="flex items-center justify-between">
          <SectionHeading num="8" title="Pace" />
          <span className="font-mono-map rounded-full bg-[#FCE6F4] px-2.5 py-0.5 text-[11px] font-bold text-[#4A3B8F]">
            {settings.pace.toFixed(2)}s / photo
          </span>
        </div>
        <div className="map-subpanel px-3 py-3">
          <input
            type="range"
            min={0.12}
            max={2.0}
            step={0.02}
            value={settings.pace}
            onChange={(e) => onUpdateSettings({ pace: Number(e.target.value) })}
            aria-label="Seconds per photo pace"
            className="timeline-scrubber w-full"
          />
          <div className="mt-1.5 flex justify-between text-[10px] font-semibold text-[#6C638F]">
            <span>0.12s (fast)</span>
            <span>2.00s (slow)</span>
          </div>
        </div>
      </section>

      {/* 9. Audio / Music Cards */}
      <section aria-label="Music and audio" className="space-y-2">
        <SectionHeading num="9" title="Music" />
        <div className="space-y-1.5">
          {PRESET_TRACKS.map((track) => {
            const isSelected =
              settings.audioSelection.kind === 'preset' &&
              settings.audioSelection.trackId === track.id;
            const isPreviewing = previewingTrackId === track.id;
            return (
              <div
                key={track.id}
                className={`flex items-center justify-between gap-2 rounded-xl border-2 px-2.5 py-2 transition ${
                  isSelected
                    ? 'border-[#4A3B8F] bg-[#4A3B8F] text-white shadow-[3px_3px_0_#F2A2D4]'
                    : 'border-[#4A3B8F]/35 bg-[#FCFBF7] text-[#2E2360]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleTrackCardPreview(track.id)}
                    aria-label={isPreviewing ? `Stop ${track.title} preview` : `Preview ${track.title}`}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      isSelected
                        ? 'border-[#F2A2D4] bg-[#F2A2D4] text-[#2E2360] hover:bg-white'
                        : 'border-[#4A3B8F] bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                    }`}
                  >
                    {isPreviewing ? (
                      <Pause className="h-3 w-3 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold">{track.title}</p>
                    <p
                      className={`truncate text-[10px] ${
                        isSelected ? 'text-[#E6F5FC]' : 'text-[#6C638F]'
                      }`}
                    >
                      {track.artist} · {track.bpm} BPM
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {track.socialUrl && (
                    <a
                      href={track.socialUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={track.socialLabel || 'Artist link'}
                      aria-label={`${track.title} social link`}
                      className={`inline-flex h-7 w-7 items-center justify-center ${
                        isSelected ? 'text-[#F2A2D4] hover:text-white' : 'text-[#6C638F] hover:text-[#4A3B8F]'
                      }`}
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopTrackCardPreview();
                      onUpdateSettings({
                        audioSelection: { kind: 'preset', trackId: track.id },
                        pace: track.suggestedPace,
                      });
                    }}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border-2 px-2.5 py-0.5 text-[11px] font-bold transition ${
                      isSelected
                        ? 'border-[#6EC3E8] bg-[#6EC3E8] text-white'
                        : 'border-[#4A3B8F] bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3" aria-hidden="true" />}
                    <span>{isSelected ? 'Active' : 'Use'}</span>
                  </button>
                </div>
              </div>
            );
          })}

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              aria-pressed={settings.audioSelection.kind === 'none'}
              onClick={() => {
                stopTrackCardPreview();
                onUpdateSettings({ audioSelection: { kind: 'none' } });
              }}
              className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-full border-2 border-[#4A3B8F] px-2.5 py-1 text-xs font-bold transition ${
                settings.audioSelection.kind === 'none'
                  ? 'bg-[#4A3B8F] text-white'
                  : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
              }`}
            >
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>No Music</span>
            </button>

            <input
              ref={audioInputRef}
              type="file"
              accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/webm,.mp3,.wav,.m4a,.ogg"
              className="hidden"
              aria-label="Upload your own audio track"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleCustomAudioUpload(f);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              disabled={isDecodingAudio}
              className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-full border-2 border-[#4A3B8F] px-2.5 py-1 text-xs font-bold transition ${
                settings.audioSelection.kind === 'custom'
                  ? 'bg-[#4A3B8F] text-white'
                  : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
              }`}
            >
              {isDecodingAudio ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Music className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="truncate">
                {settings.audioSelection.kind === 'custom'
                  ? settings.audioSelection.fileName
                  : 'Your Own Track'}
              </span>
            </button>
          </div>

          {audioUploadError && (
            <p role="alert" className="rounded-lg bg-[#FCE6F4] px-2.5 py-1 text-[11px] font-semibold text-[#C62828]">
              {audioUploadError}
            </p>
          )}
        </div>
      </section>

      {/* 10. Export (Make video) */}
      <section aria-label="Export video" className="space-y-2.5 border-t-2 border-dashed border-[#4A3B8F]/25 pt-4">
        <div className="flex items-center justify-between text-[11px] font-bold text-[#2E2360]">
          <span className="flex items-center gap-1.5">
            <span>Output:</span>
            <span className="rounded-full bg-[#E6F5FC] px-2.5 py-0.5 text-[#4A3B8F]">
              {dims.width}×{dims.height} MP4
            </span>
          </span>
          <span className="font-mono-map rounded-full bg-[#FCE6F4] px-2.5 py-0.5 text-[#4A3B8F]">
            {playable ? `~${totalDuration.toFixed(1)}s` : '—'}
          </span>
        </div>

        {isExporting && exportProgress ? (
          <div className="rounded-xl border-2 border-[#4A3B8F] bg-[#FCFBF7] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#4A3B8F]">
              <span className="flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4A3B8F]" aria-hidden="true" />
                {exportProgress.stage}
              </span>
              <span>{exportProgress.percent}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full border border-[#4A3B8F] bg-[#E6F5FC]">
              <div
                className="h-full bg-[#F2A2D4] transition-[width] duration-150"
                style={{ width: `${exportProgress.percent}%` }}
              />
            </div>
            <button
              type="button"
              onClick={onCancelExport}
              className="map-btn-secondary inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 px-3 py-1 text-xs font-bold"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Cancel Export</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              onClick={onStartMp4Export}
              disabled={!playable || isExporting || exportCaps?.supportsMp4WebCodecs === false}
              className="map-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 px-4 py-2 text-sm font-extrabold sm:text-base disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Make Video (MP4)</span>
            </button>

            {exportCaps && !exportCaps.supportsMp4WebCodecs && (
              <div className="map-subpanel p-2.5 text-[11px] text-[#574E7D]">
                <p>
                  Native H.264 MP4 encoding (WebCodecs) is not supported in this browser.
                  {exportCaps.webmMimeType
                    ? ' You can export an explicit WebM video instead.'
                    : ' Try Chrome, Edge, or Safari 16.4+ for MP4 export.'}
                </p>
                {exportCaps.webmMimeType && (
                  <button
                    type="button"
                    onClick={onStartWebmExport}
                    disabled={!playable || isExporting}
                    className="map-btn-primary mt-2 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 px-3 py-1 text-xs font-bold disabled:opacity-45"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download WebM Fallback</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="rounded-xl border-2 border-[#4A3B8F] bg-[#FCE6F4] p-2.5 text-[11px] text-[#2E2360]"
          >
            <p className="font-bold">{exportError}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onStartMp4Export}
                disabled={!playable}
                className="map-btn-primary px-3 py-1 text-xs font-bold"
              >
                Retry MP4
              </button>
              {exportCaps?.webmMimeType && (
                <button
                  type="button"
                  onClick={onStartWebmExport}
                  disabled={!playable}
                  className="map-btn-secondary px-3 py-1 text-xs font-bold"
                >
                  Try WebM
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
