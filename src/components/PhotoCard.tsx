import { useRef } from 'react';
import { ArrowLeft, ArrowRight, Film, RefreshCw, X } from 'lucide-react';
import type {
  CatalogDestination,
  Location,
  MediaAssignment,
  MediaItem,
} from '../types/trip';
import { LocationInput } from './LocationInput';

interface PhotoCardProps {
  item: MediaItem;
  index: number;
  total: number;
  assignment: MediaAssignment | undefined;
  catalog: CatalogDestination[];
  isDragTarget: boolean;
  onCommitLocationText: (mediaId: string, rawText: string) => void;
  onSelectLocation: (mediaId: string, location: Location, inputText: string) => void;
  onReplaceMedia: (mediaId: string, file: File) => void;
  onDeleteMedia: (mediaId: string) => void;
  onMovePrev: () => void;
  onMoveNext: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

export function PhotoCard({
  item,
  index,
  total,
  assignment,
  catalog,
  isDragTarget,
  onCommitLocationText,
  onSelectLocation,
  onReplaceMedia,
  onDeleteMedia,
  onMovePrev,
  onMoveNext,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: PhotoCardProps) {
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const isGroupStart = assignment?.isGroupStart ?? false;
  const isInherited = assignment?.isInherited ?? false;
  const groupNumber =
    assignment?.groupIndex !== null && assignment?.groupIndex !== undefined
      ? assignment.groupIndex + 1
      : null;
  const errorMsg = assignment?.error ?? item.locationError;
  const hasError = Boolean(errorMsg);
  const inheritedLabel = isInherited ? (assignment?.resolvedLocation?.label ?? null) : null;
  const isRepCity =
    isGroupStart &&
    assignment?.resolvedLocation?.source === 'catalog' &&
    assignment.resolvedLocation.isRepresentativeCity;

  return (
    <article
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      aria-label={`Media item ${index + 1} of ${total}`}
      className={`group flex flex-col rounded-xl border-2 border-[#4A3B8F]/80 bg-[#FCFBF7] p-1.5 shadow-[2px_2px_0_rgba(74,59,143,0.12)] transition ${
        isDragTarget ? 'ring-2 ring-[#F2A2D4]' : ''
      }`}
    >
      {/* Sky-Blue Cutout Sticker Thumbnail */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border-[2.5px] border-[#6EC3E8] bg-[#E6F5FC]">
        <img
          src={item.previewUrl}
          alt={
            assignment?.resolvedLocation
              ? `Item ${index + 1} at ${assignment.resolvedLocation.label}`
              : `Item ${index + 1}`
          }
          draggable={false}
          className="h-full w-full object-cover"
        />

        {/* Top-left pin badges */}
        <div className="absolute left-1 top-1 flex items-center gap-1">
          {isGroupStart && groupNumber !== null && (
            <span
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[#4A3B8F] bg-[#6EC3E8] px-1 text-[10.5px] font-extrabold text-white shadow-sm"
              title={`Stop ${groupNumber}`}
            >
              {groupNumber}
            </span>
          )}
          {isInherited && groupNumber !== null && (
            <span
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[#4A3B8F] bg-[#FCE6F4] px-1 text-[10px] font-extrabold text-[#4A3B8F]"
              title={`Inherited from stop ${groupNumber}`}
            >
              {groupNumber}
            </span>
          )}
          {item.kind === 'video' && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-white/80 bg-[#4A3B8F] px-1.5 py-0.5 text-[9px] font-bold text-white">
              <Film className="h-2.5 w-2.5" aria-hidden="true" />
              {Math.max(1, Math.round(item.duration))}s
            </span>
          )}
        </div>

        {/* Replace & Remove */}
        <div className="absolute right-1 top-1 flex items-center gap-1">
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
            className="hidden"
            aria-label={`Replace media ${index + 1}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onReplaceMedia(item.id, file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => replaceInputRef.current?.click()}
            title="Replace media (keeps location)"
            aria-label={`Replace media ${index + 1}`}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#4A3B8F] bg-white/95 text-[#4A3B8F] transition hover:bg-[#4A3B8F] hover:text-white"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteMedia(item.id)}
            title="Remove media"
            aria-label={`Remove media ${index + 1}`}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#4A3B8F] bg-white/95 text-[#4A3B8F] transition hover:bg-[#F2A2D4] hover:text-[#2E2360]"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        {/* Accessible keyboard/touch reorder controls */}
        <div className="absolute bottom-1 right-1 flex items-center gap-1">
          <button
            type="button"
            onClick={onMovePrev}
            disabled={index === 0}
            title="Move earlier"
            aria-label={`Move item ${index + 1} earlier`}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#4A3B8F] bg-white/95 text-[#4A3B8F] transition hover:bg-[#4A3B8F] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onMoveNext}
            disabled={index === total - 1}
            title="Move later"
            aria-label={`Move item ${index + 1} later`}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#4A3B8F] bg-white/95 text-[#4A3B8F] transition hover:bg-[#4A3B8F] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Location Input */}
      <div className="mt-1.5">
        <LocationInput
          photoIndex={index}
          value={item.explicitLocationText}
          inheritedLabel={inheritedLabel}
          isFirstPhoto={index === 0}
          hasError={hasError}
          catalog={catalog}
          onCommitText={(raw) => onCommitLocationText(item.id, raw)}
          onSelectLocation={(loc, text) => onSelectLocation(item.id, loc, text)}
        />
      </div>

      {/* Inline Status / Error / Representative City / Inherited Hint */}
      <div className="mt-1 min-h-[15px] px-0.5 text-[10.5px] leading-tight">
        {hasError ? (
          <p role="alert" className="font-semibold text-[#C62828]">
            {errorMsg}
          </p>
        ) : isRepCity && assignment?.resolvedLocation?.region ? (
          <p
            className="truncate text-[#6C638F]"
            title={`Representative city for ${assignment.resolvedLocation.region}`}
          >
            Rep. city for {assignment.resolvedLocation.region}
          </p>
        ) : isInherited && inheritedLabel ? (
          <p className="truncate text-[#6C638F]" title={`Same as ${inheritedLabel}`}>
            Same as {inheritedLabel.split(',')[0]}
          </p>
        ) : item.metadata?.gps && isGroupStart ? (
          <p className="truncate font-semibold text-[#3C8A4E]">GPS detected</p>
        ) : assignment?.resolvedLocation?.source === 'coordinates' ? (
          <p className="truncate font-semibold text-[#3C8A4E]" title={assignment.resolvedLocation.label}>
            {assignment.resolvedLocation.region}
          </p>
        ) : null}
      </div>
    </article>
  );
}
