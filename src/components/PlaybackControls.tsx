import { Pause, Play, Repeat, Volume2, VolumeX } from 'lucide-react';
import { formatTimeMMSS } from '../lib/timeline';
import type { PlayerStatus } from '../types/trip';

interface PlaybackControlsProps {
  status: PlayerStatus;
  playable: boolean;
  elapsed: number;
  totalDuration: number;
  isMuted: boolean;
  loopEnabled: boolean;
  hasAudioTrack: boolean;
  onPlayPause: () => void;
  onSeek: (seconds: number) => void;
  onToggleMute: () => void;
  onToggleLoop: () => void;
}

export function PlaybackControls({
  status,
  playable,
  elapsed,
  totalDuration,
  isMuted,
  loopEnabled,
  hasAudioTrack,
  onPlayPause,
  onSeek,
  onToggleMute,
  onToggleLoop,
}: PlaybackControlsProps) {
  const isPlaying = status === 'playing';
  const maxVal = Math.max(0.1, totalDuration);
  const clampedElapsed = Math.min(maxVal, Math.max(0, elapsed));

  return (
    /* Illustrated Map Playback Bar beneath frame — fits cleanly on mobile & desktop */
    <div className="map-card mt-2 flex items-center gap-1.5 px-2.5 py-2 sm:gap-2 sm:px-3">
      {/* Play / Pause */}
      <button
        type="button"
        onClick={onPlayPause}
        disabled={!playable}
        aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
        className="map-btn-primary inline-flex min-h-[36px] shrink-0 items-center gap-1.5 px-3 py-1 text-xs font-bold sm:px-3.5 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
      >
        {isPlaying ? (
          <>
            <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="hidden min-[380px]:inline">Pause</span>
          </>
        ) : (
          <>
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="hidden min-[380px]:inline">Play</span>
          </>
        )}
      </button>

      {/* Seekable Timeline */}
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-[#4A3B8F]/35 bg-[#FCFBF7] px-2.5 py-1.5 sm:gap-2.5 sm:px-3">
        <input
          type="range"
          min={0}
          max={playable ? totalDuration : 1}
          step={0.02}
          value={playable ? clampedElapsed : 0}
          disabled={!playable}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek preview timeline"
          className="timeline-scrubber min-w-0 w-full"
        />
        <span className="font-mono-map shrink-0 text-[10px] font-semibold tabular-nums text-[#4A3B8F] sm:text-[10.5px]">
          {playable
            ? `${formatTimeMMSS(clampedElapsed)}/${formatTimeMMSS(totalDuration)}`
            : '0:00/0:00'}
        </span>
      </div>

      {/* Loop toggle */}
      <button
        type="button"
        onClick={onToggleLoop}
        aria-pressed={loopEnabled}
        title={loopEnabled ? 'Loop playback: On' : 'Loop playback: Off'}
        aria-label="Toggle loop playback"
        className={`inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border-2 border-[#4A3B8F] transition ${
          loopEnabled
            ? 'bg-[#6EC3E8] text-white'
            : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
        }`}
      >
        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {/* Sound On / Off */}
      <button
        type="button"
        onClick={onToggleMute}
        aria-pressed={!isMuted}
        title={
          !hasAudioTrack
            ? 'No music selected'
            : isMuted
              ? 'Unmute preview sound'
              : 'Mute preview sound'
        }
        aria-label={isMuted ? 'Unmute preview sound' : 'Mute preview sound'}
        className={`inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full border-2 border-[#4A3B8F] transition ${
          !isMuted && hasAudioTrack
            ? 'bg-[#F2A2D4] text-[#2E2360]'
            : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
        }`}
      >
        {isMuted || !hasAudioTrack ? (
          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
