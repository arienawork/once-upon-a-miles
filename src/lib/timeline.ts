import type { DestinationGroup, MediaItem, MotionMode } from '../types/trip';
import type { RouteLeg } from './routeGeometry';

export const OPENING_HOLD_DURATION = 1.1;
export const OPENING_SHRINK_DURATION = 0.7;
export const FIRST_ARRIVAL_DURATION = 0.85;
export const SHRINK_TO_PIN_DURATION = 0.42;
export const FLIGHT_DURATION = 1.55;
export const SAME_POSITION_LEG_DURATION = 0.35;
export const OUTRO_DURATION = 4.4;
export const STOP_MOTION_FPS = 7;

export type TimelinePhase =
  | 'opening'
  | 'opening_shrink'
  | 'first_arrival'
  | 'media_reveal'
  | 'media_shrink'
  | 'flight'
  | 'same_position'
  | 'outro';

export interface TimelineSegment {
  phase: TimelinePhase;
  start: number;
  end: number;
  duration: number;
  groupIndex?: number;
  mediaId?: string;
  mediaIndexInGroup?: number;
  groupMediaCount?: number;
  legIndex?: number;
  fromGroupIndex?: number;
  toGroupIndex?: number;
}

export interface JourneyTimeline {
  groupCount: number;
  mediaCount: number;
  hasOpeningPhoto: boolean;
  pace: number;
  segments: TimelineSegment[];
  totalDuration: number;
}

export interface TimelineSample {
  phase: TimelinePhase;
  phaseProgress: number;
  elapsed: number;
  effectiveElapsed: number;
  totalDuration: number;
  overallProgress: number;
  currentGroupIndex: number;
  activeLegIndex: number | null;
  completedLegCount: number;
  /** Progress of opening photo shrinking into traveller [0=full, 1=fully shrunk] */
  openingShrinkProgress: number | null;
  /** Currently enlarged media item over the map */
  activeMediaId: string | null;
  activeMediaAlpha: number;
  /** Progress of current media shrinking into its map pin thumbnail [0=enlarged, 1=anchored pin] */
  mediaShrinkProgress: number;
  /** Time offset inside the active media segment (seconds, used for deterministic video seeking!) */
  mediaLocalTime: number;
  mediaIndexInGroup: number;
  groupMediaCount: number;
  flightProgress: number | null;
  /** Groups whose destination thumbnails are already anchored on the map */
  anchoredGroupCount: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

export function computeMediaItemDuration(
  item: MediaItem | undefined,
  pace: number,
  isFirstInGroup: boolean,
): number {
  const cleanPace = clamp(pace, 0.12, 2.0);
  if (item?.kind === 'video' && item.duration > 0) {
    // Allow video clips to play visibly within their allotted scene (capped cleanly at 3.5s)
    return clamp(Math.max(cleanPace * 2.5, 1.2), 1.0, Math.min(3.5, Math.max(1.0, item.duration)));
  }
  // Arrival lead photo gets a subtle readability minimum while respecting montage pace
  return isFirstInGroup ? Math.max(cleanPace, Math.min(0.65, cleanPace * 1.9)) : cleanPace;
}

/**
 * Builds deterministic timeline shared identically by live preview and MP4 export (PRD v1.3 Section 6 & 9).
 */
export function buildTimeline(
  groups: DestinationGroup[],
  legs: RouteLeg[],
  mediaById: Record<string, MediaItem>,
  options: { pace: number; hasOpeningPhoto: boolean },
): JourneyTimeline {
  const pace = clamp(options.pace, 0.12, 2.0);

  if (groups.length === 0) {
    return {
      groupCount: 0,
      mediaCount: 0,
      hasOpeningPhoto: options.hasOpeningPhoto,
      pace,
      segments: [],
      totalDuration: 0,
    };
  }

  const segments: TimelineSegment[] = [];
  let cursor = 0;
  let totalMedia = 0;

  const push = (seg: Omit<TimelineSegment, 'start' | 'end'>) => {
    const start = cursor;
    const end = cursor + seg.duration;
    segments.push({ ...seg, start, end });
    cursor = end;
  };

  if (options.hasOpeningPhoto) {
    push({ phase: 'opening', duration: OPENING_HOLD_DURATION, groupIndex: 0 });
    push({ phase: 'opening_shrink', duration: OPENING_SHRINK_DURATION, groupIndex: 0 });
  }

  push({ phase: 'first_arrival', duration: FIRST_ARRIVAL_DURATION, groupIndex: 0 });

  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const group = groups[gIdx];
    const count = group.orderedMediaIds.length;
    totalMedia += count;

    for (let mIdx = 0; mIdx < count; mIdx += 1) {
      const mId = group.orderedMediaIds[mIdx];
      const item = mediaById[mId];
      const dur = computeMediaItemDuration(item, pace, mIdx === 0);
      push({
        phase: 'media_reveal',
        duration: dur,
        groupIndex: gIdx,
        mediaId: mId,
        mediaIndexInGroup: mIdx,
        groupMediaCount: count,
      });
    }

    // Shrink the final revealed media of this destination into its anchored map thumbnail!
    const lastId = group.orderedMediaIds[count - 1];
    push({
      phase: 'media_shrink',
      duration: SHRINK_TO_PIN_DURATION,
      groupIndex: gIdx,
      mediaId: lastId,
      mediaIndexInGroup: Math.max(0, count - 1),
      groupMediaCount: count,
    });

    if (gIdx < groups.length - 1) {
      const leg = legs[gIdx];
      if (leg?.isSameLocation) {
        push({
          phase: 'same_position',
          duration: SAME_POSITION_LEG_DURATION,
          legIndex: gIdx,
          fromGroupIndex: gIdx,
          toGroupIndex: gIdx + 1,
          groupIndex: gIdx + 1,
        });
      } else {
        push({
          phase: 'flight',
          duration: FLIGHT_DURATION,
          legIndex: gIdx,
          fromGroupIndex: gIdx,
          toGroupIndex: gIdx + 1,
          groupIndex: gIdx + 1,
        });
      }
    }
  }

  push({
    phase: 'outro',
    duration: OUTRO_DURATION,
    groupIndex: groups.length - 1,
  });

  return {
    groupCount: groups.length,
    mediaCount: totalMedia,
    hasOpeningPhoto: options.hasOpeningPhoto,
    pace,
    segments,
    totalDuration: cursor,
  };
}

export function applyMotionQuantization(
  rawElapsed: number,
  totalDuration: number,
  motion: MotionMode,
): number {
  const clamped = clamp(rawElapsed, 0, totalDuration);
  if (motion === 'smooth' || totalDuration <= 0) return clamped;
  if (clamped >= totalDuration - 0.02) return totalDuration;
  return Math.floor(clamped * STOP_MOTION_FPS) / STOP_MOTION_FPS;
}

export function evaluateTimeline(
  timeline: JourneyTimeline,
  rawElapsed: number,
  motion: MotionMode = 'smooth',
): TimelineSample {
  if (timeline.segments.length === 0 || timeline.totalDuration <= 0) {
    return {
      phase: 'opening',
      phaseProgress: 0,
      elapsed: 0,
      effectiveElapsed: 0,
      totalDuration: 0,
      overallProgress: 0,
      currentGroupIndex: 0,
      activeLegIndex: null,
      completedLegCount: 0,
      openingShrinkProgress: null,
      activeMediaId: null,
      activeMediaAlpha: 0,
      mediaShrinkProgress: 0,
      mediaLocalTime: 0,
      mediaIndexInGroup: 0,
      groupMediaCount: 0,
      flightProgress: null,
      anchoredGroupCount: 0,
    };
  }

  const elapsed = clamp(rawElapsed, 0, timeline.totalDuration);
  const effectiveElapsed = applyMotionQuantization(elapsed, timeline.totalDuration, motion);

  let activeSeg = timeline.segments[timeline.segments.length - 1];
  for (const seg of timeline.segments) {
    if (effectiveElapsed < seg.end) {
      activeSeg = seg;
      break;
    }
  }

  const phaseProgress =
    activeSeg.duration > 0
      ? clamp((effectiveElapsed - activeSeg.start) / activeSeg.duration, 0, 1)
      : 1;
  const overallProgress = clamp(elapsed / timeline.totalDuration, 0, 1);

  switch (activeSeg.phase) {
    case 'opening':
      return {
        phase: 'opening',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: 0,
        activeLegIndex: null,
        completedLegCount: 0,
        openingShrinkProgress: 0,
        activeMediaId: null,
        activeMediaAlpha: 0,
        mediaShrinkProgress: 0,
        mediaLocalTime: 0,
        mediaIndexInGroup: 0,
        groupMediaCount: 0,
        flightProgress: null,
        anchoredGroupCount: 0,
      };

    case 'opening_shrink':
      return {
        phase: 'opening_shrink',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: 0,
        activeLegIndex: null,
        completedLegCount: 0,
        openingShrinkProgress: easeOutCubic(phaseProgress),
        activeMediaId: null,
        activeMediaAlpha: 0,
        mediaShrinkProgress: 0,
        mediaLocalTime: 0,
        mediaIndexInGroup: 0,
        groupMediaCount: 0,
        flightProgress: null,
        anchoredGroupCount: 0,
      };

    case 'first_arrival':
      return {
        phase: 'first_arrival',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: 0,
        activeLegIndex: null,
        completedLegCount: 0,
        openingShrinkProgress: null,
        activeMediaId: null,
        activeMediaAlpha: 0,
        mediaShrinkProgress: 0,
        mediaLocalTime: 0,
        mediaIndexInGroup: 0,
        groupMediaCount: 0,
        flightProgress: null,
        anchoredGroupCount: 0,
      };

    case 'media_reveal': {
      const gIdx = activeSeg.groupIndex ?? 0;
      const mIdx = activeSeg.mediaIndexInGroup ?? 0;
      const gCount = activeSeg.groupMediaCount ?? 1;
      // Snappy pop-in for first photo, crisp montage cut for subsequent photos
      const enterAlpha = mIdx === 0 ? easeOutCubic(phaseProgress / 0.22) : 1;
      return {
        phase: 'media_reveal',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: gIdx,
        activeLegIndex: null,
        completedLegCount: gIdx,
        openingShrinkProgress: null,
        activeMediaId: activeSeg.mediaId ?? null,
        activeMediaAlpha: enterAlpha,
        mediaShrinkProgress: 0,
        mediaLocalTime: Math.max(0, effectiveElapsed - activeSeg.start),
        mediaIndexInGroup: mIdx,
        groupMediaCount: gCount,
        flightProgress: null,
        anchoredGroupCount: gIdx,
      };
    }

    case 'media_shrink': {
      const gIdx = activeSeg.groupIndex ?? 0;
      return {
        phase: 'media_shrink',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: gIdx,
        activeLegIndex: null,
        completedLegCount: gIdx,
        openingShrinkProgress: null,
        activeMediaId: activeSeg.mediaId ?? null,
        activeMediaAlpha: 1,
        mediaShrinkProgress: easeOutCubic(phaseProgress),
        mediaLocalTime: 0,
        mediaIndexInGroup: activeSeg.mediaIndexInGroup ?? 0,
        groupMediaCount: activeSeg.groupMediaCount ?? 1,
        flightProgress: null,
        anchoredGroupCount: phaseProgress >= 0.92 ? gIdx + 1 : gIdx,
      };
    }

    case 'flight': {
      const legIdx = activeSeg.legIndex ?? 0;
      const fromIdx = activeSeg.fromGroupIndex ?? legIdx;
      const toIdx = activeSeg.toGroupIndex ?? legIdx + 1;
      return {
        phase: 'flight',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: toIdx,
        activeLegIndex: legIdx,
        completedLegCount: legIdx,
        openingShrinkProgress: null,
        activeMediaId: null,
        activeMediaAlpha: 0,
        mediaShrinkProgress: 0,
        mediaLocalTime: 0,
        mediaIndexInGroup: 0,
        groupMediaCount: 0,
        flightProgress: phaseProgress,
        anchoredGroupCount: fromIdx + 1,
      };
    }

    case 'same_position': {
      const legIdx = activeSeg.legIndex ?? 0;
      const toIdx = activeSeg.toGroupIndex ?? legIdx + 1;
      return {
        phase: 'same_position',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: toIdx,
        activeLegIndex: legIdx,
        completedLegCount: legIdx + 1,
        openingShrinkProgress: null,
        activeMediaId: null,
        activeMediaAlpha: 0,
        mediaShrinkProgress: 0,
        mediaLocalTime: 0,
        mediaIndexInGroup: 0,
        groupMediaCount: 0,
        flightProgress: null,
        anchoredGroupCount: toIdx,
      };
    }

    case 'outro':
      return {
        phase: 'outro',
        phaseProgress,
        elapsed,
        effectiveElapsed,
        totalDuration: timeline.totalDuration,
        overallProgress,
        currentGroupIndex: Math.max(0, timeline.groupCount - 1),
        activeLegIndex: null,
        completedLegCount: Math.max(0, timeline.groupCount - 1),
        openingShrinkProgress: null,
        activeMediaId: null,
        activeMediaAlpha: 0,
        mediaShrinkProgress: 0,
        mediaLocalTime: 0,
        mediaIndexInGroup: 0,
        groupMediaCount: 0,
        flightProgress: null,
        anchoredGroupCount: timeline.groupCount,
      };
  }
}

export function formatTimeMMSS(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
