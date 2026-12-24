import { useRef, useState } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { MAX_PHOTOS } from '../lib/resolveLocation';
import type {
  CatalogDestination,
  Location,
  MapScope,
  MediaAssignment,
  MediaItem,
} from '../types/trip';
import { PhotoCard } from './PhotoCard';

interface PhotoGridProps {
  items: MediaItem[];
  assignmentsByMediaId: Record<string, MediaAssignment>;
  catalog: CatalogDestination[];
  mapScope: MapScope;
  isUploading: boolean;
  onAddFiles: (files: FileList | File[]) => void;
  onCommitLocationText: (mediaId: string, rawText: string) => void;
  onSelectLocation: (mediaId: string, location: Location, inputText: string) => void;
  onUpdateNote: (mediaId: string, note: string) => void;
  onReplaceMedia: (mediaId: string, file: File) => void;
  onDeleteMedia: (mediaId: string) => void;
  onReorderMedia: (fromIndex: number, toIndex: number) => void;
}

export function PhotoGrid({
  items,
  assignmentsByMediaId,
  catalog,
  mapScope,
  isUploading,
  onAddFiles,
  onCommitLocationText,
  onSelectLocation,
  onUpdateNote,
  onReplaceMedia,
  onDeleteMedia,
  onReorderMedia,
}: PhotoGridProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [isFileDragging, setIsFileDragging] = useState(false);

  const canAddMore = items.length < MAX_PHOTOS;

  const handleContainerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsFileDragging(true);
    }
  };

  const handleContainerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      setIsFileDragging(false);
      onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={handleContainerDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsFileDragging(false);
        }
      }}
      onDrop={handleContainerDrop}
      className={`space-y-3 rounded-xl transition ${
        isFileDragging ? 'bg-[#E6F5FC]/70 ring-2 ring-[#6EC3E8]' : ''
      }`}
    >
      {/* Hidden file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
        multiple
        className="hidden"
        aria-label="Add photos and videos from device"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onAddFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Primary Add action */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={!canAddMore || isUploading}
          className="map-btn-primary inline-flex min-h-[38px] items-center gap-2 px-4 py-1.5 text-xs font-bold sm:text-sm disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
        >
          {isUploading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
          )}
          <span>Add Photos / Videos</span>
        </button>
      </div>

      <p className="map-subpanel px-3 py-2 text-[11px] leading-relaxed text-[#574E7D]">
        <strong className="text-[#4A3B8F]">Tip:</strong>{' '}
        {mapScope === 'world'
          ? 'Type any country name (e.g. Japan, France, South Korea). GPS-tagged photos auto-fill countries locally. Leave blank beneath follow-up items to stay in the same country.'
          : 'Type any Malaysian district or state name to browse all districts. GPS-tagged photos auto-fill locations locally. Leave blank beneath follow-up items to inherit the stop.'}
      </p>

      {/* Empty-state prompt when user hasn't added any media yet */}
      {items.length === 0 ? (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#6EC3E8] bg-[#FCFBF7] px-5 py-8 text-center text-[#4A3B8F] transition hover:border-[#4A3B8F] hover:bg-[#E6F5FC]/55 disabled:opacity-60"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#4A3B8F] bg-[#F2A2D4]/70 text-[#2E2360]">
            {isUploading ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            ) : (
              <ImagePlus className="h-6 w-6" aria-hidden="true" />
            )}
          </span>
          <span className="text-base font-extrabold text-[#4A3B8F]">
            {isUploading ? 'Loading your media…' : 'Add Your Own Photos & Videos'}
          </span>
          <span className="font-sketch text-sm font-semibold text-[#6C638F]">
            click or drag &amp; drop onto your map sheet
          </span>
          <span className="max-w-sm text-[11px] text-[#574E7D]">
            {mapScope === 'world'
              ? `JPG, PNG, WebP, MP4, or WebM · Add any number of items (max ${MAX_PHOTOS})`
              : `JPG, PNG, WebP, MP4, or WebM · Add any number of items (max ${MAX_PHOTOS})`}
          </span>
        </button>
      ) : (
        /* Responsive 1-column (small phone) -> 2-column -> 3-column media grid */
        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-3 sm:gap-2.5">
          {items.map((item, idx) => (
            <PhotoCard
              key={item.id}
              item={item}
              index={idx}
              total={items.length}
              assignment={assignmentsByMediaId[item.id]}
              catalog={catalog}
              mapScope={mapScope}
              isDragTarget={dragOverIdx === idx && draggedIdx !== null && draggedIdx !== idx}
              onCommitLocationText={onCommitLocationText}
              onSelectLocation={onSelectLocation}
              onUpdateNote={onUpdateNote}
              onReplaceMedia={onReplaceMedia}
              onDeleteMedia={onDeleteMedia}
              onMovePrev={() => onReorderMedia(idx, idx - 1)}
              onMoveNext={() => onReorderMedia(idx, idx + 1)}
              onDragStart={() => setDraggedIdx(idx)}
              onDragOver={(e) => {
                if (draggedIdx !== null && draggedIdx !== idx) {
                  e.preventDefault();
                  setDragOverIdx(idx);
                }
              }}
              onDragLeave={() => {
                if (dragOverIdx === idx) setDragOverIdx(null);
              }}
              onDrop={() => {
                if (draggedIdx !== null && draggedIdx !== idx) {
                  onReorderMedia(draggedIdx, idx);
                }
                setDraggedIdx(null);
                setDragOverIdx(null);
              }}
              onDragEnd={() => {
                setDraggedIdx(null);
                setDragOverIdx(null);
              }}
            />
          ))}

          {/* Dashed Add Tile always visible under cap */}
          {canAddMore && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="flex min-h-[142px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#6EC3E8] bg-[#FCFBF7] p-3 text-center text-[#4A3B8F] transition hover:border-[#4A3B8F] hover:bg-[#E6F5FC]/60 disabled:opacity-60"
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ImagePlus className="h-5 w-5 text-[#4A3B8F]" aria-hidden="true" />
              )}
              <span className="text-xs font-extrabold">
                {isUploading ? 'Adding…' : 'Add Media'}
              </span>
              <span className="text-[9.5px] text-[#6C638F]">JPG, PNG, WebP, MP4, WebM</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
