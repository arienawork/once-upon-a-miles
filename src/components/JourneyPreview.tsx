import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveSelectionAudioBuffer } from '../lib/audioLibrary';
import type { ViewportSize } from '../lib/camera';
import type { MalaysiaMapModel } from '../lib/mapProjection';
import { renderFrame } from '../lib/renderFrame';
import { buildRouteLegs } from '../lib/routeGeometry';
import {
  buildTimeline,
  evaluateTimeline,
  type JourneyTimeline,
  type TimelinePhase,
} from '../lib/timeline';
import type {
  DestinationGroup,
  JourneySettings,
  MediaItem,
  PlayerStatus,
} from '../types/trip';

export interface PreviewTimelineSync {
  elapsed: number;
  totalDuration: number;
  phase: TimelinePhase;
  currentGroupIndex: number;
}

interface JourneyPreviewProps {
  mapModel: MalaysiaMapModel;
  settings: JourneySettings;
  groups: DestinationGroup[];
  mediaById: Record<string, MediaItem>;
  playable: boolean;
  blockingReason: string | null;
  status: PlayerStatus;
  reducedMotion: boolean;
  isMuted: boolean;
  loopEnabled: boolean;
  seekCommand: { seq: number; time: number } | null;
  onTimelineSync: (sync: PreviewTimelineSync) => void;
  onFinished: () => void;
  onAutoPauseHiddenTab: () => void;
}

export function JourneyPreview({
  mapModel,
  settings,
  groups,
  mediaById,
  playable,
  blockingReason,
  status,
  reducedMotion,
  isMuted,
  loopEnabled,
  seekCommand,
  onTimelineSync,
  onFinished,
  onAutoPauseHiddenTab,
}: JourneyPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewport, setViewport] = useState<ViewportSize>({ width: 640, height: 480 });
  const [srStatus, setSrStatus] = useState('');

  const elapsedRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);
  const lastUiReportRef = useRef<{ phase: TimelinePhase | null; groupIdx: number; tick: number }>({
    phase: null,
    groupIdx: -1,
    tick: -1,
  });

  // Web Audio preview playback refs (independent of export audio)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioGainRef = useRef<GainNode | null>(null);
  const audioLoadSeqRef = useRef(0);

  const groupPoints = useMemo(
    () => groups.map((g) => mapModel.project([g.longitude, g.latitude])),
    [groups, mapModel],
  );

  const legs = useMemo(() => buildRouteLegs(groupPoints), [groupPoints]);

  const timeline = useMemo<JourneyTimeline>(
    () =>
      playable
        ? buildTimeline(groups, legs, mediaById, {
            pace: settings.pace,
            hasOpeningPhoto: Boolean(settings.openingPhoto),
          })
        : buildTimeline([], [], {}, { pace: settings.pace, hasOpeningPhoto: false }),
    [playable, groups, legs, mediaById, settings.pace, settings.openingPhoto],
  );

  const latestRef = useRef({
    mapModel,
    settings,
    groups,
    mediaById,
    playable,
    status,
    reducedMotion,
    isMuted,
    loopEnabled,
    groupPoints,
    legs,
    timeline,
    viewport,
    onTimelineSync,
    onFinished,
  });

  latestRef.current = {
    mapModel,
    settings,
    groups,
    mediaById,
    playable,
    status,
    reducedMotion,
    isMuted,
    loopEnabled,
    groupPoints,
    legs,
    timeline,
    viewport,
    onTimelineSync,
    onFinished,
  };

  // Helper: stop Web Audio preview node cleanly
  const stopAudioPreview = () => {
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.stop();
        audioSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      audioSourceRef.current = null;
    }
  };

  // Helper: start/sync Web Audio preview from current elapsed timestamp
  const startAudioPreviewAt = async (offsetSeconds: number) => {
    stopAudioPreview();
    const { settings: curSettings, isMuted: muted } = latestRef.current;
    if (curSettings.audioSelection.kind === 'none') return;

    const seq = ++audioLoadSeqRef.current;
    try {
      const buffer = await resolveSelectionAudioBuffer(curSettings.audioSelection);
      if (
        !buffer ||
        seq !== audioLoadSeqRef.current ||
        latestRef.current.status !== 'playing'
      ) {
        return;
      }

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(muted ? 0 : 0.72, ctx.currentTime);
      gain.connect(ctx.destination);
      audioGainRef.current = gain;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(gain);

      const safeOffset = buffer.duration > 0 ? offsetSeconds % buffer.duration : 0;
      src.start(0, safeOffset);
      audioSourceRef.current = src;
    } catch {
      // ignore autoplay block until user gesture
    }
  };

  // Clean up AudioContext on unmount
  useEffect(() => {
    return () => {
      stopAudioPreview();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Update mute gain smoothly without restarting audio
  useEffect(() => {
    if (audioGainRef.current && audioCtxRef.current) {
      audioGainRef.current.gain.setTargetAtTime(
        isMuted ? 0 : 0.72,
        audioCtxRef.current.currentTime,
        0.04,
      );
    }
  }, [isMuted]);

  // Sync audio playback when status or audioSelection changes
  useEffect(() => {
    if (playable && status === 'playing') {
      void startAudioPreviewAt(elapsedRef.current);
    } else {
      audioLoadSeqRef.current += 1;
      stopAudioPreview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playable, status, settings.audioSelection]);

  // Observe responsive viewport size (4:3 or 9:16) without resetting playback
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(200, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      setViewport((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [settings.aspectRatio]);

  // Pause automatically on hidden tab
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && latestRef.current.status === 'playing') {
        lastFrameTsRef.current = null;
        stopAudioPreview();
        onAutoPauseHiddenTab();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [onAutoPauseHiddenTab]);

  // Draw deterministic frame at elapsedRef.current
  const drawAtCurrentTime = (forceSync = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const {
      mapModel: mm,
      settings: curSettings,
      groups: grps,
      mediaById: byId,
      playable: canPlay,
      status: st,
      reducedMotion: rm,
      groupPoints: pts,
      legs: curLegs,
      timeline: tl,
      viewport: vp,
    } = latestRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(vp.width * dpr);
    const targetH = Math.round(vp.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const showTimeline =
      canPlay && (st === 'playing' || st === 'paused' || st === 'finished' || elapsedRef.current > 0);
    const sample = showTimeline
      ? evaluateTimeline(tl, elapsedRef.current, curSettings.motion)
      : null;

    // Sync any active video item's currentTime gently for live preview
    if (sample?.activeMediaId) {
      const activeItem = byId[sample.activeMediaId];
      if (activeItem?.kind === 'video' && activeItem.videoElement) {
        const vid = activeItem.videoElement;
        const targetT = Math.min(Math.max(0, (vid.duration || 1) - 0.05), sample.mediaLocalTime);
        if (Math.abs(vid.currentTime - targetT) > 0.14) {
          try {
            vid.currentTime = targetT;
          } catch {
            // ignore
          }
        }
      }
    }

    renderFrame({
      ctx,
      viewport: vp,
      mapModel: mm,
      settings: curSettings,
      groups: grps,
      mediaById: byId,
      groupPoints: pts,
      legs: curLegs,
      timelineSample: sample,
      reducedMotion: rm,
    });

    ctx.restore();

    if (canPlay) {
      const currentSample = sample ?? evaluateTimeline(tl, 0, curSettings.motion);
      const tick = Math.round(elapsedRef.current * 15);
      const prev = lastUiReportRef.current;
      const milestoneChanged =
        prev.phase !== currentSample.phase || prev.groupIdx !== currentSample.currentGroupIndex;

      if (forceSync || milestoneChanged || prev.tick !== tick) {
        lastUiReportRef.current = {
          phase: currentSample.phase,
          groupIdx: currentSample.currentGroupIndex,
          tick,
        };
        latestRef.current.onTimelineSync({
          elapsed: elapsedRef.current,
          totalDuration: tl.totalDuration,
          phase: currentSample.phase,
          currentGroupIndex: currentSample.currentGroupIndex,
        });

        if (showTimeline && milestoneChanged) {
          const grp = grps[currentSample.currentGroupIndex];
          if (currentSample.phase === 'media_reveal' && grp) {
            setSrStatus(`Stop ${currentSample.currentGroupIndex + 1} of ${grps.length}: ${grp.label}.`);
          } else if (currentSample.phase === 'flight' && grp) {
            setSrStatus(`Travelling to ${grp.label}.`);
          } else if (currentSample.phase === 'outro') {
            setSrStatus(`Overview of all ${grps.length} destinations across Malaysia.`);
          }
        }
      }
    } else if (forceSync) {
      latestRef.current.onTimelineSync({
        elapsed: 0,
        totalDuration: 0,
        phase: 'opening',
        currentGroupIndex: 0,
      });
    }
  };

  // Explicit seek / reset command
  useEffect(() => {
    if (!seekCommand) return;
    const maxT = timeline.totalDuration;
    elapsedRef.current = Math.max(0, Math.min(maxT, seekCommand.time));
    lastFrameTsRef.current = null;
    drawAtCurrentTime(true);
    if (latestRef.current.status === 'playing') {
      void startAudioPreviewAt(elapsedRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekCommand, timeline]);

  // Keep elapsed clamped & redraw when timeline duration/structure changes
  useEffect(() => {
    if (elapsedRef.current > timeline.totalDuration) {
      elapsedRef.current = 0;
    }
    lastFrameTsRef.current = null;
    lastUiReportRef.current = { phase: null, groupIdx: -1, tick: -1 };
    drawAtCurrentTime(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, playable]);

  // Redraw once bundled fonts finish loading so titles & watermark use the exact typeface
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (active && latestRef.current.status !== 'playing') {
        drawAtCurrentTime(false);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Immediate live redraw whenever any visual setting changes (preserving elapsed!)
  useEffect(() => {
    if (status !== 'playing') {
      drawAtCurrentTime(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, settings, reducedMotion, viewport, groups, mediaById]);

  // Single requestAnimationFrame loop with seamless looping
  useEffect(() => {
    if (!playable || status !== 'playing') {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      lastFrameTsRef.current = null;
      return;
    }

    let cancelled = false;
    lastFrameTsRef.current = null;

    const tick = (now: number) => {
      if (cancelled) return;
      const prev = lastFrameTsRef.current;
      lastFrameTsRef.current = now;

      if (prev !== null) {
        const dt = Math.min(0.1, Math.max(0, (now - prev) / 1000));
        elapsedRef.current += dt;
      }

      const total = latestRef.current.timeline.totalDuration;
      if (total > 0 && elapsedRef.current >= total) {
        if (latestRef.current.loopEnabled) {
          elapsedRef.current = elapsedRef.current % total;
          void startAudioPreviewAt(elapsedRef.current);
        } else {
          elapsedRef.current = total;
          drawAtCurrentTime(true);
          stopAudioPreview();
          rafIdRef.current = null;
          latestRef.current.onFinished();
          return;
        }
      }

      drawAtCurrentTime(false);
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      lastFrameTsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playable, status, timeline]);

  const isPortrait = settings.aspectRatio === '9:16';

  return (
    <div className="w-full">
      {/* Illustrated Sky-Blue Cutout Map Frame */}
      <div className="map-sticker-frame flex w-full justify-center bg-white p-2 sm:p-2.5">
        <div
          ref={containerRef}
          className={`relative overflow-hidden rounded-md border-2 border-[#4A3B8F] bg-[#FCFBF7] ${
            isPortrait
              ? 'map-editor-portrait-screen aspect-[9/16] w-auto max-w-full'
              : 'aspect-[4/3] w-full'
          }`}
        >
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={
              playable
                ? `${mapModel.scope === 'world' ? 'World' : 'Malaysia'} travel map preview showing ${groups.length} stops in ${settings.aspectRatio} format`
                : mapModel.scope === 'world'
                  ? 'World map showing countries around the globe'
                  : 'Map of Malaysia showing Peninsular Malaysia, Sabah, and Sarawak'
            }
            className="block h-full w-full"
          />

          {!playable && blockingReason && (
            <div className="pointer-events-none absolute inset-x-3 bottom-12 flex justify-center">
              <p className="max-w-full rounded-full border-2 border-[#4A3B8F] bg-[#FCFBF7]/95 px-3.5 py-1.5 text-center text-[11px] font-bold text-[#4A3B8F] shadow-[2px_2px_0_#F2A2D4]">
                {blockingReason}
              </p>
            </div>
          )}

          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {srStatus}
          </div>
        </div>
      </div>
    </div>
  );
}
