import type { WorldBounds } from './mapProjection';
import { sampleLegAtProgress, type RouteLeg } from './routeGeometry';
import type { TimelineSample } from './timeline';

export interface ViewportSize {
  width: number;
  height: number;
}

export interface CameraState {
  centerX: number;
  centerY: number;
  /** Pixels per world unit */
  scale: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

function lerpCamera(a: CameraState, b: CameraState, t: number): CameraState {
  const e = clamp(t, 0, 1);
  const logScale = lerp(
    Math.log(Math.max(0.01, a.scale)),
    Math.log(Math.max(0.01, b.scale)),
    e,
  );
  return {
    centerX: lerp(a.centerX, b.centerX, e),
    centerY: lerp(a.centerY, b.centerY, e),
    scale: Math.exp(logScale),
  };
}

export function computeOverviewCamera(
  bounds: WorldBounds,
  viewport: ViewportSize,
  options?: { topReserveRatio?: number; bottomReserveRatio?: number },
): CameraState {
  const isPortrait = viewport.height > viewport.width;
  const topReserve = (options?.topReserveRatio ?? (isPortrait ? 0.14 : 0.12)) * viewport.height;
  const bottomReserve =
    (options?.bottomReserveRatio ?? (isPortrait ? 0.14 : 0.1)) * viewport.height;
  const padX = Math.max(20, viewport.width * 0.065);
  const availW = Math.max(80, viewport.width - padX * 2);
  const availH = Math.max(80, viewport.height - topReserve - bottomReserve);

  const scale = Math.min(availW / bounds.width, availH / bounds.height);
  const verticalShiftPx = (bottomReserve - topReserve) / 2;
  const centerY = bounds.centerY + verticalShiftPx / Math.max(0.01, scale);

  return {
    centerX: bounds.centerX,
    centerY,
    scale,
  };
}

function computeStopFocusCamera(
  stopPoint: [number, number],
  overview: CameraState,
  viewport: ViewportSize,
): CameraState {
  const isPortrait = viewport.height > viewport.width;
  const mult = isPortrait ? 2.8 : 2.3;
  const scale = clamp(overview.scale * mult, overview.scale * 1.5, overview.scale * 3.4);

  return {
    centerX: stopPoint[0],
    centerY: stopPoint[1],
    scale,
  };
}

function computeLegFitCamera(
  leg: RouteLeg,
  overview: CameraState,
  focusScale: number,
  viewport: ViewportSize,
): CameraState {
  const legW = Math.max(120, leg.bounds.maxX - leg.bounds.minX);
  const legH = Math.max(100, leg.bounds.maxY - leg.bounds.minY);
  const padX = Math.max(32, viewport.width * 0.16);
  const padY = Math.max(32, viewport.height * 0.2);
  const availW = Math.max(80, viewport.width - padX * 2);
  const availH = Math.max(80, viewport.height - padY * 2);

  const fitScale = Math.min(availW / legW, availH / legH);
  const scale = clamp(fitScale, overview.scale * 0.94, focusScale * 0.9);

  return {
    centerX: (leg.bounds.minX + leg.bounds.maxX) / 2,
    centerY: (leg.bounds.minY + leg.bounds.maxY) / 2,
    scale,
  };
}

export function computeCameraForTimeline(
  sample: TimelineSample,
  groupPoints: Array<[number, number]>,
  legs: RouteLeg[],
  bounds: WorldBounds,
  viewport: ViewportSize,
  reducedMotion: boolean,
): CameraState {
  const overview = computeOverviewCamera(bounds, viewport);

  if (reducedMotion || groupPoints.length === 0) {
    return overview;
  }

  const firstCam = computeStopFocusCamera(groupPoints[0], overview, viewport);

  switch (sample.phase) {
    case 'opening':
      return overview;

    case 'opening_shrink':
      return lerpCamera(overview, firstCam, easeInOutCubic(sample.phaseProgress * 0.55));

    case 'first_arrival':
      return lerpCamera(
        lerpCamera(overview, firstCam, 0.55),
        firstCam,
        easeInOutCubic(sample.phaseProgress),
      );

    case 'media_reveal':
    case 'media_shrink':
    case 'same_position': {
      const idx = clamp(sample.currentGroupIndex, 0, groupPoints.length - 1);
      return computeStopFocusCamera(groupPoints[idx], overview, viewport);
    }

    case 'flight': {
      const legIdx = sample.activeLegIndex ?? 0;
      const leg = legs[legIdx];
      if (!leg) return overview;

      const fromCam = computeStopFocusCamera(groupPoints[leg.fromIndex], overview, viewport);
      const toCam = computeStopFocusCamera(groupPoints[leg.toIndex], overview, viewport);
      const legFit = computeLegFitCamera(leg, overview, fromCam.scale, viewport);

      const pos = sampleLegAtProgress(leg, sample.flightProgress ?? 0);
      const trackCam: CameraState = {
        centerX: lerp(legFit.centerX, pos.x, 0.5),
        centerY: lerp(legFit.centerY, pos.y, 0.5),
        scale: legFit.scale,
      };

      const p = sample.phaseProgress;
      if (p < 0.28) {
        return lerpCamera(fromCam, trackCam, easeInOutCubic(p / 0.28));
      }
      if (p > 0.72) {
        return lerpCamera(trackCam, toCam, easeInOutCubic((p - 0.72) / 0.28));
      }
      return trackCam;
    }

    case 'outro': {
      const lastIdx = groupPoints.length - 1;
      const lastCam = computeStopFocusCamera(groupPoints[lastIdx], overview, viewport);
      return lerpCamera(
        lastCam,
        overview,
        easeOutCubic(Math.min(1, sample.phaseProgress / 0.26)),
      );
    }
  }
}

export function worldToScreen(
  wx: number,
  wy: number,
  camera: CameraState,
  viewport: ViewportSize,
): [number, number] {
  return [
    (wx - camera.centerX) * camera.scale + viewport.width / 2,
    (wy - camera.centerY) * camera.scale + viewport.height / 2,
  ];
}

export function screenToWorld(
  sx: number,
  sy: number,
  camera: CameraState,
  viewport: ViewportSize,
): [number, number] {
  return [
    (sx - viewport.width / 2) / Math.max(0.001, camera.scale) + camera.centerX,
    (sy - viewport.height / 2) / Math.max(0.001, camera.scale) + camera.centerY,
  ];
}
