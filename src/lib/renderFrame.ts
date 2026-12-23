import type {
  CustomImageAsset,
  DestinationGroup,
  JourneySettings,
  MediaItem,
  RouteStyle,
  TravellerType,
} from '../types/trip';
import {
  computeCameraForTimeline,
  computeOverviewCamera,
  worldToScreen,
  type CameraState,
  type ViewportSize,
} from './camera';
import type { MalaysiaMapModel } from './mapProjection';
import { MAP_ATTRIBUTION } from './resolveLocation';
import { sampleLegAtProgress, type RouteLeg } from './routeGeometry';
import type { TimelineSample } from './timeline';

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D;
  viewport: ViewportSize;
  mapModel: MalaysiaMapModel;
  settings: JourneySettings;
  groups: DestinationGroup[];
  mediaById: Record<string, MediaItem>;
  groupPoints: Array<[number, number]>;
  legs: RouteLeg[];
  /** Null renders the static overview preview (e.g. while draft is invalid or at idle overview) */
  timelineSample: TimelineSample | null;
  reducedMotion?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : 0));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 180,
      parseInt(clean[1] + clean[1], 16) || 195,
      parseInt(clean[2] + clean[2], 16) || 185,
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 180,
      parseInt(clean.slice(2, 4), 16) || 195,
      parseInt(clean.slice(4, 6), 16) || 185,
    ];
  }
  return [188, 203, 181];
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const r = Math.round(lerp(r1, r2, ratioB));
  const g = Math.round(lerp(g1, g2, ratioB));
  const b = Math.round(lerp(b1, b2, ratioB));
  return `rgb(${r}, ${g}, ${b})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function getDrawableMediaSource(item: MediaItem): {
  source: CanvasImageSource;
  width: number;
  height: number;
} {
  if (
    item.kind === 'video' &&
    item.videoElement &&
    item.videoElement.readyState >= 2 &&
    item.videoElement.videoWidth > 0
  ) {
    return {
      source: item.videoElement,
      width: item.videoElement.videoWidth,
      height: item.videoElement.videoHeight,
    };
  }
  return { source: item.image, width: item.width, height: item.height };
}

function drawCoverSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  if (srcW <= 0 || srcH <= 0 || dw <= 0 || dh <= 0) return;
  const srcAspect = srcW / srcH;
  const dstAspect = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / dstAspect;
    sy = (srcH - sh) * 0.42;
  }
  ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawMapLayers(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportSize,
  camera: CameraState,
  mapModel: MalaysiaMapModel,
  settings: JourneySettings,
): void {
  // 1. Canvas / Background colour (subtle framed outer border when distinct from water)
  ctx.fillStyle = settings.backgroundColor;
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  const frameInset = Math.round(Math.min(viewport.width, viewport.height) * 0.018);
  const mapW = viewport.width - frameInset * 2;
  const mapH = viewport.height - frameInset * 2;
  const frameRadius = Math.round(Math.min(viewport.width, viewport.height) * 0.02);

  ctx.save();
  drawRoundedRect(ctx, frameInset, frameInset, mapW, mapH, frameRadius);
  ctx.fillStyle = settings.waterColor;
  ctx.fill();
  ctx.clip();

  // 2. Transform into world coordinates
  ctx.save();
  ctx.translate(viewport.width / 2, viewport.height / 2);
  ctx.scale(camera.scale, camera.scale);
  ctx.translate(-camera.centerX, -camera.centerY);

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Surrounding Southeast Asian land context (subtly softened toward waterColor so Malaysia stands out)
  if (mapModel.surroundingPaths.length > 0) {
    ctx.fillStyle = mixHex(settings.landColor, settings.waterColor, 0.56);
    ctx.strokeStyle = mixHex(settings.waterColor, '#FFFFFF', 0.45);
    ctx.lineWidth = Math.max(0.45, 0.9 / camera.scale);
    for (const p of mapModel.surroundingPaths) {
      ctx.fill(p);
      ctx.stroke(p);
    }
  }

  // Malaysia 16 ADM1 polygons
  ctx.fillStyle = settings.landColor;
  ctx.strokeStyle = mixHex(settings.landColor, '#FFFFFF', 0.55);
  ctx.lineWidth = Math.max(0.6, 1.15 / camera.scale);
  for (const feat of mapModel.features) {
    if (!feat.path2D) continue;
    ctx.fill(feat.path2D);
    ctx.stroke(feat.path2D);
  }

  ctx.restore();
  ctx.restore();
}

function drawRouteCurve(
  ctx: CanvasRenderingContext2D,
  screenPoints: Array<[number, number]>,
  routeStyle: RouteStyle,
  routeColor: string,
  unitScale: number,
  alpha = 1,
): void {
  if (screenPoints.length < 2) return;
  const lineWidth = Math.max(2.2, 3.1 * unitScale);
  const dash =
    routeStyle === 'dashed'
      ? [9 * unitScale, 7 * unitScale]
      : routeStyle === 'dotted'
        ? [1.2 * unitScale, 7.5 * unitScale]
        : [];

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(screenPoints[0][0], screenPoints[0][1]);
  for (let i = 1; i < screenPoints.length; i += 1) {
    ctx.lineTo(screenPoints[i][0], screenPoints[i][1]);
  }

  // Soft white legibility halo
  ctx.setLineDash(dash);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = lineWidth + 2.4 * unitScale;
  ctx.stroke();

  ctx.strokeStyle = routeColor;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function tracePlanePath(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.bezierCurveTo(24, 2, 20.5, 3.6, 16, 4);
  ctx.lineTo(3.5, 4.8);
  ctx.lineTo(-10, 22);
  ctx.lineTo(-14.5, 20.6);
  ctx.lineTo(-9, 5);
  ctx.lineTo(-18.5, 5.5);
  ctx.lineTo(-23, 11.4);
  ctx.lineTo(-26.5, 10.4);
  ctx.lineTo(-24, 0);
  ctx.lineTo(-26.5, -10.4);
  ctx.lineTo(-23, -11.4);
  ctx.lineTo(-18.5, -5.5);
  ctx.lineTo(-9, -5);
  ctx.lineTo(-14.5, -20.6);
  ctx.lineTo(-10, -22);
  ctx.lineTo(3.5, -4.8);
  ctx.lineTo(16, -4);
  ctx.bezierCurveTo(20.5, -3.6, 24, -2, 24, 0);
  ctx.closePath();
}

function drawTravellerMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  travellerType: TravellerType,
  selfie: CustomImageAsset | null,
  routeColor: string,
  unitScale: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  if (travellerType === 'selfie' && selfie) {
    const r = 18 * unitScale;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
    ctx.shadowBlur = 10 * unitScale;
    ctx.shadowOffsetY = 3 * unitScale;

    ctx.beginPath();
    ctx.arc(0, 0, r + 2.5 * unitScale, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    drawCoverSource(ctx, selfie.image, selfie.width, selfie.height, -r, -r, r * 2, r * 2);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, r + 2.5 * unitScale, 0, Math.PI * 2);
    ctx.strokeStyle = routeColor;
    ctx.lineWidth = 2 * unitScale;
    ctx.stroke();
  } else if (travellerType === 'plane') {
    ctx.rotate(angle);
    ctx.scale(0.54 * unitScale, 0.54 * unitScale);
    tracePlanePath(ctx);
    ctx.fillStyle = '#202124';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fill();
  } else if (travellerType === 'diamond') {
    const s = 11 * unitScale;
    ctx.rotate(Math.PI / 4);
    drawRoundedRect(ctx, -s, -s, s * 2, s * 2, 2.5 * unitScale);
    ctx.fillStyle = routeColor;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6 * unitScale;
    ctx.fill();
    ctx.stroke();
  } else {
    // 'dot' or fallback if selfie missing
    const r = 10 * unitScale;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = routeColor;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6 * unitScale;
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

interface PlacedThumb {
  groupIndex: number;
  pinX: number;
  pinY: number;
  boxX: number;
  boxY: number;
  size: number;
  label: string;
}

function resolveAnchoredThumbnails(
  groups: DestinationGroup[],
  groupPoints: Array<[number, number]>,
  anchoredCount: number,
  camera: CameraState,
  viewport: ViewportSize,
  unitScale: number,
): PlacedThumb[] {
  const thumbSize = Math.round(44 * unitScale);
  const placed: PlacedThumb[] = [];

  for (let i = 0; i < Math.min(groups.length, anchoredCount); i += 1) {
    const pt = groupPoints[i];
    if (!pt) continue;
    const [pinX, pinY] = worldToScreen(pt[0], pt[1], camera, viewport);
    const shortLabel = groups[i].label.split(',')[0].trim();

    // Base placement centered slightly above the geographic pin
    let bx = pinX - thumbSize / 2;
    let by = pinY - thumbSize - 10 * unitScale;

    // Resolve overlaps gently without moving the geographic pin coordinate
    const offsets: Array<[number, number]> = [
      [0, 0],
      [thumbSize * 0.85, -thumbSize * 0.2],
      [-thumbSize * 0.85, -thumbSize * 0.2],
      [0, thumbSize + 22 * unitScale],
      [thumbSize * 0.9, thumbSize * 0.85],
      [-thumbSize * 0.9, thumbSize * 0.85],
    ];

    const marginX = 16 * unitScale;
    const minTop = 52 * unitScale;
    const maxBottom = viewport.height - 46 * unitScale;

    for (const [ox, oy] of offsets) {
      const cx = clamp(bx + ox, marginX, viewport.width - thumbSize - marginX);
      const cy = clamp(by + oy, minTop, maxBottom - thumbSize);
      const collides = placed.some(
        (p) =>
          !(
            cx + thumbSize + 6 < p.boxX ||
            cx - 6 > p.boxX + p.size ||
            cy + thumbSize + 18 < p.boxY ||
            cy - 18 > p.boxY + p.size
          ),
      );
      if (!collides) {
        bx = cx;
        by = cy;
        break;
      }
    }

    placed.push({
      groupIndex: i,
      pinX,
      pinY,
      boxX: bx,
      boxY: by,
      size: thumbSize,
      label: shortLabel,
    });
  }

  return placed;
}

function drawAnchoredThumbnails(
  ctx: CanvasRenderingContext2D,
  placed: PlacedThumb[],
  groups: DestinationGroup[],
  mediaById: Record<string, MediaItem>,
  routeColor: string,
  unitScale: number,
): void {
  for (const item of placed) {
    const grp = groups[item.groupIndex];
    const leadId = grp?.orderedMediaIds[grp.orderedMediaIds.length - 1] ?? grp?.orderedMediaIds[0];
    const media = leadId ? mediaById[leadId] : undefined;

    // Tiny leader line connecting exact geographic coordinate to shifted thumbnail
    const thumbCenterX = item.boxX + item.size / 2;
    const thumbBottomY = item.boxY + item.size;
    ctx.save();
    ctx.strokeStyle = 'rgba(32, 33, 36, 0.35)';
    ctx.lineWidth = Math.max(1, 1.4 * unitScale);
    ctx.beginPath();
    ctx.moveTo(item.pinX, item.pinY);
    ctx.lineTo(thumbCenterX, Math.min(thumbBottomY, Math.max(item.boxY, item.pinY)));
    ctx.stroke();

    // Exact geographic pin dot
    ctx.beginPath();
    ctx.arc(item.pinX, item.pinY, 4.2 * unitScale, 0, Math.PI * 2);
    ctx.fillStyle = routeColor;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.6 * unitScale;
    ctx.fill();
    ctx.stroke();

    // White framed square thumbnail
    ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
    ctx.shadowBlur = 8 * unitScale;
    ctx.shadowOffsetY = 2 * unitScale;
    const r = 6 * unitScale;
    const pad = 2.5 * unitScale;
    drawRoundedRect(ctx, item.boxX, item.boxY, item.size, item.size, r);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    if (media) {
      ctx.save();
      drawRoundedRect(
        ctx,
        item.boxX + pad,
        item.boxY + pad,
        item.size - pad * 2,
        item.size - pad * 2,
        Math.max(2, r - 2),
      );
      ctx.clip();
      drawCoverSource(
        ctx,
        media.image,
        media.width,
        media.height,
        item.boxX + pad,
        item.boxY + pad,
        item.size - pad * 2,
        item.size - pad * 2,
      );
      ctx.restore();
    }

    // Small sky-blue numbered pin badge on top-left corner of thumbnail
    const badgeR = 8 * unitScale;
    ctx.beginPath();
    ctx.arc(item.boxX + 2, item.boxY + 2, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = '#6EC3E8';
    ctx.fill();
    ctx.strokeStyle = '#4A3B8F';
    ctx.lineWidth = 1.4 * unitScale;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(10 * unitScale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(item.groupIndex + 1), item.boxX + 2, item.boxY + 2.5);

    // Compact illustrated city label pill beneath thumbnail
    ctx.font = `700 ${Math.round(11 * unitScale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const lw = ctx.measureText(item.label).width + 12 * unitScale;
    const lh = 18 * unitScale;
    const lx = clamp(thumbCenterX - lw / 2, 8, ctx.canvas.width);
    const ly = item.boxY + item.size + 4 * unitScale;

    drawRoundedRect(ctx, lx, ly, lw, lh, 9 * unitScale);
    ctx.fillStyle = 'rgba(252, 251, 247, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#4A3B8F';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#2E2360';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.label, lx + lw / 2, ly + lh / 2 + 0.5);
    ctx.restore();
  }
}

function drawEnlargedOrShrinkingMedia(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportSize,
  item: MediaItem,
  cityLabel: string,
  alpha: number,
  shrinkProgress: number,
  pinScreenPos: [number, number],
  unitScale: number,
): void {
  const { source, width, height } = getDrawableMediaSource(item);
  const aspect = width / Math.max(1, height);

  // Full reveal box inside safe margins (works cleanly in 4:3 AND 9:16!)
  const maxW = viewport.width * (viewport.height > viewport.width ? 0.82 : 0.62);
  const maxH = viewport.height * (viewport.height > viewport.width ? 0.56 : 0.64);
  let fullW = maxW;
  let fullH = fullW / aspect;
  if (fullH > maxH) {
    fullH = maxH;
    fullW = fullH * aspect;
  }

  const fullX = (viewport.width - fullW) / 2;
  const fullY = (viewport.height - fullH) / 2 + 6 * unitScale;

  // Target anchored pin thumbnail box
  const thumbSize = 44 * unitScale;
  const targetX = clamp(
    pinScreenPos[0] - thumbSize / 2,
    16 * unitScale,
    viewport.width - thumbSize - 16 * unitScale,
  );
  const targetY = clamp(
    pinScreenPos[1] - thumbSize - 10 * unitScale,
    52 * unitScale,
    viewport.height - thumbSize - 46 * unitScale,
  );

  const curX = lerp(fullX, targetX, shrinkProgress);
  const curY = lerp(fullY, targetY, shrinkProgress);
  const curW = lerp(fullW, thumbSize, shrinkProgress);
  const curH = lerp(fullH, thumbSize, shrinkProgress);
  const framePad = lerp(6 * unitScale, 2.5 * unitScale, shrinkProgress);
  const radius = lerp(12 * unitScale, 6 * unitScale, shrinkProgress);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
  ctx.shadowBlur = lerp(24, 8, shrinkProgress) * unitScale;
  ctx.shadowOffsetY = lerp(10, 2, shrinkProgress) * unitScale;

  drawRoundedRect(ctx, curX - framePad, curY - framePad, curW + framePad * 2, curH + framePad * 2, radius);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.save();
  drawRoundedRect(ctx, curX, curY, curW, curH, Math.max(2, radius - 3));
  ctx.clip();
  drawCoverSource(ctx, source, width, height, curX, curY, curW, curH);
  ctx.restore();

  // City label tag below enlarged reveal (fades out gently during shrink)
  if (shrinkProgress < 0.7 && cityLabel) {
    ctx.globalAlpha = clamp(alpha * (1 - shrinkProgress / 0.7), 0, 1);
    ctx.font = `700 ${Math.round(14 * unitScale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const pillW = Math.min(viewport.width - 36, ctx.measureText(cityLabel).width + 26 * unitScale);
    const pillH = 28 * unitScale;
    const pillX = (viewport.width - pillW) / 2;
    const pillY = Math.min(viewport.height - pillH - 28 * unitScale, curY + curH + 14 * unitScale);

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 14 * unitScale);
    ctx.fillStyle = 'rgba(252, 251, 247, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#4A3B8F';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#4A3B8F';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cityLabel, pillX + pillW / 2, pillY + pillH / 2 + 0.5, pillW - 16);
  }

  ctx.restore();
}

function drawOpeningPhotoScene(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportSize,
  openingPhoto: CustomImageAsset,
  settings: JourneySettings,
  shrinkProgress: number,
  targetTravellerPos: [number, number],
  unitScale: number,
): void {
  const aspect = openingPhoto.width / Math.max(1, openingPhoto.height);
  const maxW = viewport.width * (viewport.height > viewport.width ? 0.84 : 0.72);
  const maxH = viewport.height * (viewport.height > viewport.width ? 0.58 : 0.68);
  let fullW = maxW;
  let fullH = fullW / aspect;
  if (fullH > maxH) {
    fullH = maxH;
    fullW = fullH * aspect;
  }

  const fullX = (viewport.width - fullW) / 2;
  const fullY = (viewport.height - fullH) / 2;

  const endSize = 36 * unitScale;
  const curW = lerp(fullW, endSize, shrinkProgress);
  const curH = lerp(fullH, endSize, shrinkProgress);
  const curX = lerp(fullX, targetTravellerPos[0] - endSize / 2, shrinkProgress);
  const curY = lerp(fullY, targetTravellerPos[1] - endSize / 2, shrinkProgress);
  const radius = lerp(14 * unitScale, endSize / 2, shrinkProgress);
  const alpha = shrinkProgress > 0.82 ? 1 - (shrinkProgress - 0.82) / 0.18 : 1;

  if (alpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 22 * unitScale;
    ctx.shadowOffsetY = 8 * unitScale;

    const pad = lerp(7 * unitScale, 2 * unitScale, shrinkProgress);
    drawRoundedRect(ctx, curX - pad, curY - pad, curW + pad * 2, curH + pad * 2, radius);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.save();
    drawRoundedRect(ctx, curX, curY, curW, curH, Math.max(2, radius - 3));
    ctx.clip();
    drawCoverSource(
      ctx,
      openingPhoto.image,
      openingPhoto.width,
      openingPhoto.height,
      curX,
      curY,
      curW,
      curH,
    );
    ctx.restore();
    ctx.restore();
  }

  // Small traveller badge overlaid on opening photo, smoothly gliding into stop 1 position!
  const badgeStartX = fullX + fullW - 26 * unitScale;
  const badgeStartY = fullY + fullH - 26 * unitScale;
  const tx = lerp(badgeStartX, targetTravellerPos[0], shrinkProgress);
  const ty = lerp(badgeStartY, targetTravellerPos[1], shrinkProgress);
  drawTravellerMarker(
    ctx,
    tx,
    ty,
    0,
    settings.travellerType,
    settings.selfie,
    settings.routeColor,
    unitScale * lerp(1.12, 1, shrinkProgress),
  );
}

function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

/**
 * Outro Finale:
 * 1) Brief Malaysia overview beat (0.00 -> 0.24)
 * 2) All uploaded photos/videos gather from their map pins into a clean illustrated collage (0.22 -> 0.62)
 * 3) Displays the summary ribbon banner: "Sum up of my 2026 in Malaysia" (0.55 -> 1.00)
 */
function drawOutroCollageFinale(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportSize,
  groups: DestinationGroup[],
  groupPoints: Array<[number, number]>,
  mediaById: Record<string, MediaItem>,
  camera: CameraState,
  phaseProgress: number,
  reducedMotion: boolean,
  unitScale: number,
): number {
  const gatherStart = 0.22;
  if (phaseProgress < gatherStart) return 0;

  // Gather all ordered media items across every stop in the journey
  const allEntries: Array<{ item: MediaItem; groupIndex: number }> = [];
  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const grp = groups[gIdx];
    for (const mId of grp.orderedMediaIds) {
      const item = mediaById[mId];
      if (item) {
        allEntries.push({ item, groupIndex: gIdx });
      }
    }
  }
  if (allEntries.length === 0) return 0;

  const isPortrait = viewport.height > viewport.width;
  const veilAlpha = easeOutCubic((phaseProgress - gatherStart) / 0.16);

  // Soft folded-map translucent paper veil over the Malaysia overview map
  ctx.save();
  ctx.globalAlpha = veilAlpha * 0.86;
  ctx.fillStyle = '#FCFBF7';
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  // Subtle decorative pink polygon wash behind collage echoing the illustrated map theme
  ctx.globalAlpha = veilAlpha * 0.28;
  ctx.fillStyle = '#F2A2D4';
  ctx.beginPath();
  ctx.moveTo(viewport.width * 0.08, viewport.height * 0.18);
  ctx.lineTo(viewport.width * 0.92, viewport.height * 0.12);
  ctx.lineTo(viewport.width * 0.95, viewport.height * 0.84);
  ctx.lineTo(viewport.width * 0.12, viewport.height * 0.88);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Compute balanced grid layout for all N gathered images
  const n = allEntries.length;
  let cols: number;
  if (isPortrait) {
    cols = n <= 2 ? 1 : n <= 6 ? 2 : n <= 15 ? 3 : 4;
  } else {
    cols = n <= 2 ? 2 : n <= 6 ? 3 : n <= 12 ? 4 : 5;
  }
  const rows = Math.ceil(n / cols);

  const sideMargin = viewport.width * (isPortrait ? 0.08 : 0.075);
  const topReserve = viewport.height * (isPortrait ? 0.16 : 0.18);
  const bottomReserve = viewport.height * (isPortrait ? 0.11 : 0.1);
  const gap = Math.round((n > 12 ? 8 : 11) * unitScale);

  const availW = Math.max(120, viewport.width - sideMargin * 2);
  const availH = Math.max(120, viewport.height - topReserve - bottomReserve);

  const cellWMax = (availW - gap * (cols - 1)) / cols;
  const cellHMax = (availH - gap * (rows - 1)) / rows;
  // Clean 4:3 card aspect ratio (or slightly taller on portrait when few images)
  const targetRatio = isPortrait && n <= 2 ? 1.15 : 4 / 3;
  let tileW = cellWMax;
  let tileH = tileW / targetRatio;
  if (tileH > cellHMax) {
    tileH = cellHMax;
    tileW = tileH * targetRatio;
  }
  tileW = Math.max(36 * unitScale, tileW);
  tileH = Math.max(28 * unitScale, tileH);

  const gridH = rows * tileH + (rows - 1) * gap;
  const startY = topReserve + Math.max(0, (availH - gridH) / 2);

  // Draw each image gliding smoothly from its map pin into its gathered collage tile
  const gatherSpan = 0.36;
  const maxStagger = Math.min(0.14, n * 0.014);

  for (let i = 0; i < n; i += 1) {
    const { item, groupIndex } = allEntries[i];
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? n - row * cols : cols;
    const rowW = itemsInRow * tileW + (itemsInRow - 1) * gap;
    const rowStartX = (viewport.width - rowW) / 2;
    const colInRow = i - row * cols;

    const targetX = rowStartX + colInRow * (tileW + gap);
    const targetY = startY + row * (tileH + gap);

    const staggerOffset = n > 1 ? (i / (n - 1)) * maxStagger : 0;
    const localRaw = (phaseProgress - (gatherStart + staggerOffset)) / Math.max(0.16, gatherSpan - maxStagger);
    const t = reducedMotion ? veilAlpha : easeOutCubic(localRaw);

    if (t <= 0.005) continue;

    // Starting position: geographic stop pin on the Malaysia overview map
    const worldPt = groupPoints[groupIndex] ?? [camera.centerX, camera.centerY];
    const [pinX, pinY] = worldToScreen(worldPt[0], worldPt[1], camera, viewport);
    const startSize = 36 * unitScale;

    const curW = reducedMotion ? tileW : lerp(startSize, tileW, t);
    const curH = reducedMotion ? tileH : lerp(startSize, tileH, t);
    const curX = reducedMotion ? targetX : lerp(pinX - startSize / 2, targetX, t);
    const curY = reducedMotion ? targetY : lerp(pinY - startSize / 2, targetY, t);

    // Gentle deterministic scrapbook tilt per photo
    const tiltPattern = [-0.032, 0.024, -0.018, 0.03, -0.025, 0.016];
    const angle = reducedMotion ? 0 : tiltPattern[i % tiltPattern.length] * t;

    const framePad = Math.max(2, Math.min(5 * unitScale, curW * 0.045));
    const radius = Math.max(4, Math.min(9 * unitScale, curW * 0.08));
    const { source, width, height } = getDrawableMediaSource(item);

    ctx.save();
    ctx.globalAlpha = clamp(t * 1.35, 0, 1);
    ctx.translate(curX + curW / 2, curY + curH / 2);
    ctx.rotate(angle);

    // Tactile offset zine shadow
    ctx.shadowColor = 'rgba(74, 59, 143, 0.22)';
    ctx.shadowBlur = 10 * unitScale;
    ctx.shadowOffsetY = 4 * unitScale;

    // Crisp white sticker card framed in signature sky blue (#6EC3E8)
    drawRoundedRect(ctx, -curW / 2, -curH / 2, curW, curH, radius);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#6EC3E8';
    ctx.lineWidth = Math.max(1.5, 2.2 * unitScale);
    ctx.stroke();

    // Clipped photo/video poster inside frame
    ctx.save();
    drawRoundedRect(
      ctx,
      -curW / 2 + framePad,
      -curH / 2 + framePad,
      Math.max(4, curW - framePad * 2),
      Math.max(4, curH - framePad * 2),
      Math.max(2, radius - 2),
    );
    ctx.clip();
    drawCoverSource(
      ctx,
      source,
      width,
      height,
      -curW / 2 + framePad,
      -curH / 2 + framePad,
      Math.max(4, curW - framePad * 2),
      Math.max(4, curH - framePad * 2),
    );
    ctx.restore();

    ctx.restore();
  }

  // Stage 3: Reveal the summary headline banner: "Sum up of my 2026 in Malaysia"
  const textStart = 0.52;
  if (phaseProgress >= textStart) {
    const textT = easeOutCubic((phaseProgress - textStart) / 0.16);
    const summaryText = 'Sum up of my 2026 in Malaysia';
    const subText = `${groups.length} ${groups.length === 1 ? 'stop' : 'stops'} · ${n} ${n === 1 ? 'memory' : 'memories'}`;

    ctx.save();
    ctx.globalAlpha = textT;

    const titleSize = Math.round((isPortrait ? 24 : 25) * unitScale);
    const subSize = Math.round((isPortrait ? 12 : 12.5) * unitScale);
    ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

    const maxBannerW = viewport.width - sideMargin * 1.4;
    const measuredW = ctx.measureText(summaryText).width;
    const bannerW = Math.min(maxBannerW, measuredW + 46 * unitScale);
    const bannerH = (isPortrait ? 66 : 64) * unitScale;
    const bannerX = (viewport.width - bannerW) / 2;
    const slideY = reducedMotion ? 0 : (1 - textT) * 14 * unitScale;
    const bannerY = Math.max(16 * unitScale, (topReserve - bannerH) / 2) + slideY;

    // Rose-pink offset print shadow behind the crisp paper banner
    drawRoundedRect(
      ctx,
      bannerX + 4 * unitScale,
      bannerY + 4 * unitScale,
      bannerW,
      bannerH,
      14 * unitScale,
    );
    ctx.fillStyle = '#F2A2D4';
    ctx.fill();

    // Main paper banner with royal indigo border
    drawRoundedRect(ctx, bannerX, bannerY, bannerW, bannerH, 14 * unitScale);
    ctx.fillStyle = '#FCFBF7';
    ctx.fill();
    ctx.strokeStyle = '#4A3B8F';
    ctx.lineWidth = 2.4 * unitScale;
    ctx.stroke();

    // Small decorative sky-blue dots on left & right of banner
    ctx.fillStyle = '#6EC3E8';
    ctx.beginPath();
    ctx.arc(bannerX + 14 * unitScale, bannerY + bannerH / 2, 4 * unitScale, 0, Math.PI * 2);
    ctx.arc(bannerX + bannerW - 14 * unitScale, bannerY + bannerH / 2, 4 * unitScale, 0, Math.PI * 2);
    ctx.fill();

    // Main summary headline
    ctx.fillStyle = '#4A3B8F';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      summaryText,
      viewport.width / 2,
      bannerY + bannerH * 0.4,
      bannerW - 38 * unitScale,
    );

    // Subtle stop/memory count subtitle
    ctx.font = `700 ${subSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#6C638F';
    ctx.fillText(
      subText,
      viewport.width / 2,
      bannerY + bannerH * 0.76,
      bannerW - 38 * unitScale,
    );

    ctx.restore();
  }

  return veilAlpha;
}

function drawTitlesAndWatermark(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportSize,
  settings: JourneySettings,
  unitScale: number,
  titleAlpha = 1,
): void {
  const isPortrait = viewport.height > viewport.width;
  const safeTop = Math.round((isPortrait ? 42 : 24) * unitScale);
  const safeSide = Math.round(28 * unitScale);
  const fontSize = Math.round((isPortrait ? 24 : 22) * unitScale);

  const left = settings.leftTitle.trim();
  const right = settings.rightTitle.trim();

  if ((left || right) && titleAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = clamp(titleAlpha, 0, 1);
    ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'top';

    ctx.lineWidth = 4 * unitScale;
    ctx.strokeStyle = 'rgba(252, 251, 247, 0.9)';
    ctx.lineJoin = 'round';
    ctx.fillStyle = settings.titleColor;

    const maxHalf = viewport.width * 0.46;
    if (left) {
      ctx.textAlign = 'left';
      ctx.strokeText(left, safeSide, safeTop, maxHalf);
      ctx.fillText(left, safeSide, safeTop, maxHalf);
    }
    if (right) {
      ctx.textAlign = 'right';
      ctx.strokeText(right, viewport.width - safeSide, safeTop, maxHalf);
      ctx.fillText(right, viewport.width - safeSide, safeTop, maxHalf);
    }
    ctx.restore();
  }

  // Permanent discreet watermark ('made by @arienaworks') matching geoBoundaries font, size & muted tone
  // Automatically stacks into two separated lines when narrow so they NEVER overlap!
  const footerSide = Math.max(10, Math.round(22 * unitScale));
  const safeBottom = Math.max(8, Math.round((isPortrait ? 18 : 12) * unitScale));
  const bottomY = viewport.height - safeBottom;
  const usableW = Math.max(80, viewport.width - footerSide * 2);

  const watermarkText = 'made by @arienaworks';
  const footerFontPx = Math.max(8, Math.round(8.8 * unitScale));
  const footerFont = `500 ${footerFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const footerColor = 'rgba(74, 59, 143, 0.62)';
  const footerHalo = 'rgba(252, 251, 247, 0.8)';

  ctx.save();
  ctx.font = footerFont;
  const wmW = ctx.measureText(watermarkText).width;
  const attrW = ctx.measureText(MAP_ATTRIBUTION).width;

  const minGap = Math.max(12, Math.round(16 * unitScale));
  const fitsSingleRow = !isPortrait && wmW + attrW + minGap <= usableW;

  ctx.textBaseline = 'bottom';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.2, 1.8 * unitScale);
  ctx.strokeStyle = footerHalo;
  ctx.fillStyle = footerColor;

  if (fitsSingleRow) {
    ctx.textAlign = 'left';
    ctx.strokeText(watermarkText, footerSide, bottomY);
    ctx.fillText(watermarkText, footerSide, bottomY);

    ctx.textAlign = 'right';
    const attrMaxW = Math.max(60, usableW - wmW - minGap);
    ctx.strokeText(MAP_ATTRIBUTION, viewport.width - footerSide, bottomY, attrMaxW);
    ctx.fillText(MAP_ATTRIBUTION, viewport.width - footerSide, bottomY, attrMaxW);
  } else {
    const rowGap = Math.max(11, Math.round(footerFontPx + 4 * unitScale));
    const watermarkY = bottomY - rowGap;

    ctx.textAlign = 'center';
    ctx.strokeText(watermarkText, viewport.width / 2, watermarkY, usableW);
    ctx.fillText(watermarkText, viewport.width / 2, watermarkY, usableW);

    ctx.strokeText(MAP_ATTRIBUTION, viewport.width / 2, bottomY, usableW);
    ctx.fillText(MAP_ATTRIBUTION, viewport.width / 2, bottomY, usableW);
  }

  ctx.restore();
}

/**
 * Shared deterministic Canvas 2D renderer for BOTH live preview and MP4 export (PRD v1.3 Sections 6–10).
 */
export function renderFrame(params: RenderFrameParams): CameraState {
  const {
    ctx,
    viewport,
    mapModel,
    settings,
    groups,
    mediaById,
    groupPoints,
    legs,
    timelineSample,
    reducedMotion = false,
  } = params;

  // Scale strokes, labels, pins proportionally between preview (~640px) and 1440/1080 export!
  const minDim = Math.min(viewport.width, viewport.height);
  const unitScale = clamp(minDim / 540, 0.58, 2.3);

  const isStaticPreview = timelineSample === null;
  const camera: CameraState = isStaticPreview
    ? computeOverviewCamera(mapModel.bounds, viewport)
    : computeCameraForTimeline(
        timelineSample,
        groupPoints,
        legs,
        mapModel.bounds,
        viewport,
        reducedMotion,
      );

  // 1. Background, Water, Surrounding Land Context, and Malaysia ADM1 Polygons
  drawMapLayers(ctx, viewport, camera, mapModel, settings);

  // 2. Routes (preview or progressive during playback)
  if (isStaticPreview) {
    for (const leg of legs) {
      if (leg.isSameLocation) continue;
      const pts = leg.samples.map((s) => worldToScreen(s.x, s.y, camera, viewport));
      drawRouteCurve(ctx, pts, settings.routeStyle, settings.routeColor, unitScale, 0.85);
    }
  } else {
    for (let i = 0; i < timelineSample.completedLegCount && i < legs.length; i += 1) {
      const leg = legs[i];
      if (leg.isSameLocation) continue;
      const pts = leg.samples.map((s) => worldToScreen(s.x, s.y, camera, viewport));
      drawRouteCurve(ctx, pts, settings.routeStyle, settings.routeColor, unitScale, 0.82);
    }

    if (
      timelineSample.phase === 'flight' &&
      timelineSample.activeLegIndex !== null &&
      timelineSample.flightProgress !== null
    ) {
      const leg = legs[timelineSample.activeLegIndex];
      if (leg && !leg.isSameLocation) {
        if (reducedMotion) {
          const pts = leg.samples.map((s) => worldToScreen(s.x, s.y, camera, viewport));
          drawRouteCurve(
            ctx,
            pts,
            settings.routeStyle,
            settings.routeColor,
            unitScale,
            clamp(timelineSample.flightProgress, 0.25, 1),
          );
        } else {
          const pos = sampleLegAtProgress(leg, timelineSample.flightProgress);
          const traveled = pos.traveledPoints.map(([wx, wy]) =>
            worldToScreen(wx, wy, camera, viewport),
          );
          drawRouteCurve(ctx, traveled, settings.routeStyle, settings.routeColor, unitScale, 1);
        }
      }
    }
  }

  // 3. Anchored Destination Thumbnails & Labels
  const anchoredCount = isStaticPreview ? groups.length : timelineSample.anchoredGroupCount;
  if (anchoredCount > 0) {
    const placed = resolveAnchoredThumbnails(
      groups,
      groupPoints,
      anchoredCount,
      camera,
      viewport,
      unitScale,
    );
    drawAnchoredThumbnails(ctx, placed, groups, mediaById, settings.routeColor, unitScale);
  }

  // 4. Traveller Marker during first arrival, flight, or idle without opening photo
  if (!isStaticPreview && groupPoints.length > 0) {
    if (timelineSample.phase === 'first_arrival') {
      const [sx, sy] = worldToScreen(groupPoints[0][0], groupPoints[0][1], camera, viewport);
      drawTravellerMarker(
        ctx,
        sx,
        sy,
        0,
        settings.travellerType,
        settings.selfie,
        settings.routeColor,
        unitScale,
      );
    } else if (
      timelineSample.phase === 'flight' &&
      timelineSample.activeLegIndex !== null &&
      timelineSample.flightProgress !== null &&
      !reducedMotion
    ) {
      const leg = legs[timelineSample.activeLegIndex];
      if (leg && !leg.isSameLocation) {
        const pos = sampleLegAtProgress(leg, timelineSample.flightProgress);
        const [tx, ty] = worldToScreen(pos.x, pos.y, camera, viewport);
        drawTravellerMarker(
          ctx,
          tx,
          ty,
          pos.angle,
          settings.travellerType,
          settings.selfie,
          settings.routeColor,
          unitScale,
        );
      }
    }
  }

  // 5. Enlarged Media Reveal & Shrink-to-Pin Animation
  if (
    !isStaticPreview &&
    timelineSample.activeMediaId &&
    (timelineSample.phase === 'media_reveal' || timelineSample.phase === 'media_shrink')
  ) {
    const item = mediaById[timelineSample.activeMediaId];
    const group = groups[timelineSample.currentGroupIndex];
    const pt = groupPoints[timelineSample.currentGroupIndex];
    if (item && group && pt) {
      const pinScreen = worldToScreen(pt[0], pt[1], camera, viewport);
      drawEnlargedOrShrinkingMedia(
        ctx,
        viewport,
        item,
        group.label,
        timelineSample.activeMediaAlpha,
        timelineSample.mediaShrinkProgress,
        pinScreen,
        unitScale,
      );
    }
  }

  // 6. Optional Opening Photo Scene + Traveller Overlay
  if (
    !isStaticPreview &&
    settings.openingPhoto &&
    (timelineSample.phase === 'opening' || timelineSample.phase === 'opening_shrink') &&
    timelineSample.openingShrinkProgress !== null
  ) {
    const targetPt = groupPoints[0]
      ? worldToScreen(groupPoints[0][0], groupPoints[0][1], camera, viewport)
      : ([viewport.width / 2, viewport.height / 2] as [number, number]);
    drawOpeningPhotoScene(
      ctx,
      viewport,
      settings.openingPhoto,
      settings,
      timelineSample.openingShrinkProgress,
      targetPt,
      unitScale,
    );
  }

  // 7. Outro Finale: gather all uploaded images & show "Sum up of my 2026 in Malaysia"
  let titleAlpha = 1;
  if (!isStaticPreview && timelineSample.phase === 'outro') {
    const finaleCoverage = drawOutroCollageFinale(
      ctx,
      viewport,
      groups,
      groupPoints,
      mediaById,
      camera,
      timelineSample.phaseProgress,
      reducedMotion,
      unitScale,
    );
    titleAlpha = 1 - finaleCoverage;
  }

  // 8. Left & Right Titles (fade cleanly during finale collage), Optional Watermark, and Attribution
  drawTitlesAndWatermark(ctx, viewport, settings, unitScale, titleAlpha);

  return camera;
}
