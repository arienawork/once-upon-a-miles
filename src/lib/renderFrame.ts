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
import { MAP_ATTRIBUTION, WORLD_MAP_ATTRIBUTION } from './resolveLocation';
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

/** Preserves an image's exact natural aspect ratio (landscape, portrait, or square) inside a bounding box */
function fitAspectDimensions(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  const aspect = Math.max(0.2, Math.min(5, srcW / Math.max(1, srcH)));
  let w = maxW;
  let h = w / aspect;
  if (h > maxH) {
    h = maxH;
    w = h * aspect;
  }
  return { width: Math.max(6, w), height: Math.max(6, h) };
}

interface ChromeLayoutMetrics {
  isPortrait: boolean;
  safeTitleTop: number;
  safeTitleSide: number;
  titleFontSize: number;
  safeContentTop: number;
  safeContentBottom: number;
  footerTopY: number;
  footerSide: number;
  bottomY: number;
  watermarkY: number;
  usableW: number;
  footerFontPx: number;
  footerFont: string;
  watermarkText: string;
  attributionText: string;
  wmW: number;
  minGap: number;
  fitsSingleRow: boolean;
}

/**
 * Single source of truth for top title and bottom watermark/attribution safe zones
 * so photos, city pills, notes, pins, and collage tiles NEVER overlap the watermark or titles
 * on mobile 4:3, desktop 4:3, or 9:16 portrait reels.
 */
function computeChromeLayout(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportSize,
  mapModel: MalaysiaMapModel,
  settings: JourneySettings,
  unitScale: number,
): ChromeLayoutMetrics {
  const isPortrait = viewport.height > viewport.width;
  const safeTitleTop = Math.round((isPortrait ? 42 : 24) * unitScale);
  const safeTitleSide = Math.round(28 * unitScale);
  const titleFontSize = Math.round((isPortrait ? 24 : 22) * unitScale);

  const hasTopTitles = Boolean(settings.leftTitle.trim() || settings.rightTitle.trim());
  const safeContentTop = hasTopTitles
    ? safeTitleTop + titleFontSize + Math.max(8, Math.round(12 * unitScale))
    : Math.max(12, Math.round(16 * unitScale));

  const footerSide = Math.max(10, Math.round(22 * unitScale));
  const safeBottom = Math.max(8, Math.round((isPortrait ? 18 : 12) * unitScale));
  const bottomY = viewport.height - safeBottom;
  const usableW = Math.max(80, viewport.width - footerSide * 2);

  const watermarkText = 'made by @arienaworks';
  const attributionText = mapModel.scope === 'world' ? WORLD_MAP_ATTRIBUTION : MAP_ATTRIBUTION;
  const footerFontPx = Math.max(8, Math.round(8.8 * unitScale));
  const footerFont = `500 ${footerFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;

  ctx.save();
  ctx.font = footerFont;
  const wmW = ctx.measureText(watermarkText).width;
  const attrW = ctx.measureText(attributionText).width;
  ctx.restore();

  const minGap = Math.max(12, Math.round(16 * unitScale));
  const fitsSingleRow = !isPortrait && wmW + attrW + minGap <= usableW;

  const rowGap = Math.max(11, Math.round(footerFontPx + 4 * unitScale));
  const watermarkY = fitsSingleRow ? bottomY : bottomY - rowGap;
  const footerTopY = watermarkY - footerFontPx - Math.max(4, Math.round(5 * unitScale));
  const safeContentBottom = footerTopY - Math.max(8, Math.round(10 * unitScale));

  return {
    isPortrait,
    safeTitleTop,
    safeTitleSide,
    titleFontSize,
    safeContentTop,
    safeContentBottom,
    footerTopY,
    footerSide,
    bottomY,
    watermarkY,
    usableW,
    footerFontPx,
    footerFont,
    watermarkText,
    attributionText,
    wmW,
    minGap,
    fitsSingleRow,
  };
}

/** Wraps text cleanly into up to maxLines within maxWidth using the current ctx.font */
function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const limitW = Math.max(24, maxWidth);
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushWord = (word: string) => {
    if (!current) {
      if (ctx.measureText(word).width <= limitW) {
        current = word;
        return;
      }
      // Break an extra-long single token cleanly by character
      let chunk = '';
      for (const ch of word) {
        if (chunk && ctx.measureText(chunk + ch).width > limitW) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
      return;
    }

    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= limitW) {
      current = candidate;
    } else {
      lines.push(current);
      current = '';
      pushWord(word);
    }
  };

  for (const word of words) {
    pushWord(word);
  }
  if (current) lines.push(current);

  if (lines.length <= maxLines) return lines;

  const clamped = lines.slice(0, maxLines);
  let last = clamped[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > limitW) {
    last = last.slice(0, -1).trimEnd();
  }
  clamped[maxLines - 1] = `${last}…`;
  return clamped;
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
  boxW: number;
  boxH: number;
  label: string;
}

function resolveAnchoredThumbnails(
  groups: DestinationGroup[],
  groupPoints: Array<[number, number]>,
  mediaById: Record<string, MediaItem>,
  anchoredCount: number,
  camera: CameraState,
  viewport: ViewportSize,
  unitScale: number,
  chrome: ChromeLayoutMetrics,
): PlacedThumb[] {
  const maxThumbEdge = Math.round(52 * unitScale);
  const placed: PlacedThumb[] = [];

  for (let i = 0; i < Math.min(groups.length, anchoredCount); i += 1) {
    const pt = groupPoints[i];
    if (!pt) continue;
    const [pinX, pinY] = worldToScreen(pt[0], pt[1], camera, viewport);
    const shortLabel = groups[i].label.split(',')[0].trim();

    const leadId =
      groups[i].orderedMediaIds[groups[i].orderedMediaIds.length - 1] ??
      groups[i].orderedMediaIds[0];
    const media = leadId ? mediaById[leadId] : undefined;
    const fitted = media
      ? fitAspectDimensions(media.width, media.height, maxThumbEdge, maxThumbEdge)
      : { width: Math.round(44 * unitScale), height: Math.round(44 * unitScale) };
    const boxW = Math.round(fitted.width);
    const boxH = Math.round(fitted.height);

    // Base placement centered slightly above the geographic pin
    let bx = pinX - boxW / 2;
    let by = pinY - boxH - 10 * unitScale;

    // Resolve overlaps gently without moving the geographic pin coordinate
    const offsets: Array<[number, number]> = [
      [0, 0],
      [boxW * 0.85, -boxH * 0.2],
      [-boxW * 0.85, -boxH * 0.2],
      [0, boxH + 22 * unitScale],
      [boxW * 0.9, boxH * 0.85],
      [-boxW * 0.9, boxH * 0.85],
    ];

    const marginX = 16 * unitScale;
    const minTop = Math.max(52 * unitScale, chrome.safeContentTop);
    const labelReserve = Math.round(24 * unitScale);
    const maxBottom = Math.max(
      minTop + boxH,
      Math.min(viewport.height - 46 * unitScale, chrome.safeContentBottom - labelReserve),
    );

    for (const [ox, oy] of offsets) {
      const cx = clamp(bx + ox, marginX, viewport.width - boxW - marginX);
      const cy = clamp(by + oy, minTop, maxBottom - boxH);
      const collides = placed.some(
        (p) =>
          !(
            cx + boxW + 6 < p.boxX ||
            cx - 6 > p.boxX + p.boxW ||
            cy + boxH + 18 < p.boxY ||
            cy - 18 > p.boxY + p.boxH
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
      boxW,
      boxH,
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
  viewport: ViewportSize,
  unitScale: number,
): void {
  for (const item of placed) {
    const grp = groups[item.groupIndex];
    const leadId = grp?.orderedMediaIds[grp.orderedMediaIds.length - 1] ?? grp?.orderedMediaIds[0];
    const media = leadId ? mediaById[leadId] : undefined;

    // Tiny leader line connecting exact geographic coordinate to shifted thumbnail
    const thumbCenterX = item.boxX + item.boxW / 2;
    const thumbBottomY = item.boxY + item.boxH;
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

    // Aspect-preserving white sticker thumbnail (follows landscape, portrait, or square exactly)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
    ctx.shadowBlur = 8 * unitScale;
    ctx.shadowOffsetY = 2 * unitScale;
    const r = 6 * unitScale;
    const pad = 2.5 * unitScale;
    drawRoundedRect(ctx, item.boxX, item.boxY, item.boxW, item.boxH, r);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    if (media) {
      ctx.save();
      const innerW = Math.max(4, item.boxW - pad * 2);
      const innerH = Math.max(4, item.boxH - pad * 2);
      drawRoundedRect(
        ctx,
        item.boxX + pad,
        item.boxY + pad,
        innerW,
        innerH,
        Math.max(2, r - 2),
      );
      ctx.clip();
      ctx.drawImage(media.image, item.boxX + pad, item.boxY + pad, innerW, innerH);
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

    // Compact illustrated city/country label pill beneath thumbnail
    ctx.font = `700 ${Math.round(11 * unitScale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const lw = Math.min(viewport.width - 16, ctx.measureText(item.label).width + 12 * unitScale);
    const lh = 18 * unitScale;
    const lx = clamp(thumbCenterX - lw / 2, 8, Math.max(8, viewport.width - lw - 8));
    const ly = item.boxY + item.boxH + 4 * unitScale;

    drawRoundedRect(ctx, lx, ly, lw, lh, 9 * unitScale);
    ctx.fillStyle = 'rgba(252, 251, 247, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#4A3B8F';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#2E2360';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.label, lx + lw / 2, ly + lh / 2 + 0.5, lw - 8);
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
  chrome: ChromeLayoutMetrics,
): void {
  const { source, width, height } = getDrawableMediaSource(item);
  const trimmedNote = item.note?.trim() ?? '';
  const isPortrait = chrome.isPortrait;

  const sidePad = Math.max(12, Math.round(20 * unitScale));
  const framePadFull = Math.max(4, Math.round(6 * unitScale));
  const availW = Math.max(100, viewport.width - sidePad * 2);
  const availH = Math.max(80, chrome.safeContentBottom - chrome.safeContentTop);

  // Measure city pill typography
  const pillFontPx = Math.max(11, Math.round(13.5 * unitScale));
  const pillFont = `700 ${pillFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const pillH = cityLabel ? Math.max(22, Math.round(pillFontPx + 11 * unitScale)) : 0;
  const pillGap = cityLabel ? Math.max(7, Math.round(9 * unitScale)) : 0;

  // Measure crisp, high-legibility note typography (Plus Jakarta Sans bold, multi-line wrapped)
  const noteFontPx = Math.max(11, Math.round((isPortrait ? 13.5 : 13) * unitScale));
  const noteFont = `700 ${noteFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const noteLineH = Math.round(noteFontPx * 1.38);
  const notePadX = Math.max(11, Math.round(14 * unitScale));
  const notePadY = Math.max(7, Math.round(9 * unitScale));

  let fullW: number;
  let fullH: number;
  let fullX: number;
  let fullY: number;

  let pillX = 0;
  let pillY = 0;
  let pillW = 0;

  let noteLines: string[] = [];
  let noteX = 0;
  let noteY = 0;
  let noteCardW = 0;
  let noteCardH = 0;

  if (!isPortrait && trimmedNote) {
    // LANDSCAPE (4:3) WITH NOTE:
    // Place the photo + city pill on the left and a dedicated readable note card on the RIGHT SIDE
    // so the note is never covered by the photo, city pill, or bottom watermark on mobile or desktop.
    const cardGap = Math.max(10, Math.round(16 * unitScale));
    const maxNoteW = Math.min(availW * 0.36, Math.max(116, Math.round(230 * unitScale)));
    const minNoteW = Math.min(maxNoteW, Math.max(64, Math.round(76 * unitScale)));

    ctx.save();
    ctx.font = noteFont;
    const innerNoteMaxW = Math.max(40, maxNoteW - notePadX * 2);
    noteLines = wrapTextLines(ctx, trimmedNote, innerNoteMaxW, 4);
    const widestLine = noteLines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
    ctx.restore();

    noteCardW = clamp(widestLine + notePadX * 2, minNoteW, maxNoteW);
    noteCardH = Math.min(availH, noteLines.length * noteLineH + notePadY * 2);

    const photoMaxW = Math.max(60, availW - noteCardW - cardGap - framePadFull * 2);
    const photoMaxH = Math.max(50, availH - pillH - pillGap - framePadFull * 2);
    const full = fitAspectDimensions(width, height, photoMaxW, photoMaxH);
    fullW = full.width;
    fullH = full.height;

    const frameOuterW = fullW + framePadFull * 2;
    const frameOuterH = fullH + framePadFull * 2;
    const pairW = frameOuterW + cardGap + noteCardW;
    const pairLeft = (viewport.width - pairW) / 2;

    const leftColH = frameOuterH + pillGap + pillH;
    const leftColTop = chrome.safeContentTop + Math.max(0, (availH - leftColH) / 2);

    fullX = pairLeft + framePadFull;
    fullY = leftColTop + framePadFull;

    // Right-side note card vertically centered alongside the photo frame and strictly within safe bounds
    noteX = pairLeft + frameOuterW + cardGap;
    noteY = clamp(
      leftColTop + (frameOuterH - noteCardH) / 2,
      chrome.safeContentTop,
      chrome.safeContentBottom - noteCardH,
    );

    if (cityLabel) {
      ctx.save();
      ctx.font = pillFont;
      const maxPillW = Math.max(60, noteX - sidePad - cardGap * 0.5);
      pillW = Math.min(maxPillW, ctx.measureText(cityLabel).width + 22 * unitScale);
      ctx.restore();
      const photoCenterX = fullX + fullW / 2;
      pillX = clamp(photoCenterX - pillW / 2, sidePad, noteX - cardGap * 0.5 - pillW);
      pillY = fullY + fullH + framePadFull + pillGap;
    }
  } else if (!isPortrait) {
    // LANDSCAPE (4:3) WITHOUT NOTE:
    // Center photo and city pill cleanly inside safe bounds above the footer
    const photoMaxW = Math.max(80, Math.min(viewport.width * 0.68, availW - framePadFull * 2));
    const photoMaxH = Math.max(56, availH - pillH - pillGap - framePadFull * 2);
    const full = fitAspectDimensions(width, height, photoMaxW, photoMaxH);
    fullW = full.width;
    fullH = full.height;

    const totalH = fullH + framePadFull * 2 + pillGap + pillH;
    const stackTop = chrome.safeContentTop + Math.max(0, (availH - totalH) / 2);

    fullX = (viewport.width - fullW) / 2;
    fullY = stackTop + framePadFull;

    if (cityLabel) {
      ctx.save();
      ctx.font = pillFont;
      pillW = Math.min(availW, ctx.measureText(cityLabel).width + 24 * unitScale);
      ctx.restore();
      pillX = (viewport.width - pillW) / 2;
      pillY = fullY + fullH + framePadFull + pillGap;
    }
  } else {
    // PORTRAIT / REEL (9:16):
    // Measure city pill + wrapped multi-line note card FIRST, then fit photo in the remaining band
    // so NOTHING overlaps top titles, photo frame, city pill, note text, or bottom watermark!
    const noteGap = trimmedNote ? Math.max(6, Math.round(8 * unitScale)) : 0;

    if (cityLabel) {
      ctx.save();
      ctx.font = pillFont;
      pillW = Math.min(availW, ctx.measureText(cityLabel).width + 24 * unitScale);
      ctx.restore();
    }

    if (trimmedNote) {
      ctx.save();
      ctx.font = noteFont;
      const innerNoteMaxW = Math.max(60, availW - notePadX * 2);
      noteLines = wrapTextLines(ctx, trimmedNote, innerNoteMaxW, 3);
      const widestLine = noteLines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
      ctx.restore();

      const minNoteW = Math.min(availW, Math.max(68, Math.round(84 * unitScale)));
      noteCardW = clamp(widestLine + notePadX * 2, minNoteW, availW);
      noteCardH = noteLines.length * noteLineH + notePadY * 2;
    }

    const captionBlockH = (cityLabel ? pillGap + pillH : 0) + (trimmedNote ? noteGap + noteCardH : 0);
    const photoMaxW = Math.max(72, Math.min(viewport.width * 0.84, availW - framePadFull * 2));
    const photoMaxH = Math.max(
      56,
      Math.min(viewport.height * 0.56, availH - captionBlockH - framePadFull * 2),
    );
    const full = fitAspectDimensions(width, height, photoMaxW, photoMaxH);
    fullW = full.width;
    fullH = full.height;

    const totalStackH = fullH + framePadFull * 2 + captionBlockH;
    const stackTop = chrome.safeContentTop + Math.max(0, (availH - totalStackH) / 2);

    fullX = (viewport.width - fullW) / 2;
    fullY = stackTop + framePadFull;

    let nextY = fullY + fullH + framePadFull;
    if (cityLabel) {
      pillX = (viewport.width - pillW) / 2;
      pillY = nextY + pillGap;
      nextY = pillY + pillH;
    }

    if (trimmedNote) {
      noteX = (viewport.width - noteCardW) / 2;
      noteY = nextY + noteGap;
    }
  }

  // Target anchored pin thumbnail box ALSO matches exact image aspect ratio (zero crop during shrink!)
  const maxThumbEdge = Math.round(52 * unitScale);
  const targetDims = fitAspectDimensions(width, height, maxThumbEdge, maxThumbEdge);
  const targetW = targetDims.width;
  const targetH = targetDims.height;

  const targetX = clamp(
    pinScreenPos[0] - targetW / 2,
    16 * unitScale,
    viewport.width - targetW - 16 * unitScale,
  );
  const targetY = clamp(
    pinScreenPos[1] - targetH - 10 * unitScale,
    Math.max(52 * unitScale, chrome.safeContentTop),
    Math.max(chrome.safeContentTop, chrome.safeContentBottom - targetH - 22 * unitScale),
  );

  const curX = lerp(fullX, targetX, shrinkProgress);
  const curY = lerp(fullY, targetY, shrinkProgress);
  const curW = lerp(fullW, targetW, shrinkProgress);
  const curH = lerp(fullH, targetH, shrinkProgress);
  const framePad = lerp(framePadFull, 2.5 * unitScale, shrinkProgress);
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
  ctx.drawImage(source, curX, curY, curW, curH);
  ctx.restore();

  // City/country pill + optional short travel/date note (anchored in safe zones, fade out smoothly during shrink)
  if (shrinkProgress < 0.6 && (cityLabel || noteLines.length > 0)) {
    const captionAlpha = clamp(alpha * (1 - shrinkProgress / 0.6), 0, 1);
    ctx.globalAlpha = captionAlpha;

    if (cityLabel) {
      // Subtle offset paper shadow behind city pill
      drawRoundedRect(ctx, pillX + 1.5 * unitScale, pillY + 2 * unitScale, pillW, pillH, pillH / 2);
      ctx.fillStyle = 'rgba(74, 59, 143, 0.16)';
      ctx.fill();

      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = 'rgba(252, 251, 247, 0.98)';
      ctx.fill();
      ctx.strokeStyle = '#4A3B8F';
      ctx.lineWidth = Math.max(1.5, 1.8 * unitScale);
      ctx.stroke();

      ctx.font = pillFont;
      ctx.fillStyle = '#2E2360';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cityLabel, pillX + pillW / 2, pillY + pillH / 2 + 0.5, pillW - 14);
    }

    if (noteLines.length > 0) {
      const cardR = Math.min(noteCardH / 2, Math.max(8, Math.round(11 * unitScale)));
      const shadowOff = Math.max(2, Math.round(2.5 * unitScale));

      // Signature rose-pink offset zine shadow
      drawRoundedRect(
        ctx,
        noteX + shadowOff,
        noteY + shadowOff,
        noteCardW,
        noteCardH,
        cardR,
      );
      ctx.fillStyle = '#F2A2D4';
      ctx.fill();

      // Clean, symmetric high-contrast paper note card with crisp indigo border
      drawRoundedRect(ctx, noteX, noteY, noteCardW, noteCardH, cardR);
      ctx.fillStyle = '#FFF9FC';
      ctx.fill();
      ctx.strokeStyle = '#4A3B8F';
      ctx.lineWidth = Math.max(1.5, 1.8 * unitScale);
      ctx.stroke();

      // Crisp, centered wrapped note text with equal horizontal & vertical padding
      ctx.font = noteFont;
      ctx.fillStyle = '#2E2360';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const textAreaW = Math.max(24, noteCardW - notePadX * 2);
      const textCenterX = noteX + noteCardW / 2;
      const blockH = noteLines.length * noteLineH;
      const firstLineCenterY = noteY + (noteCardH - blockH) / 2 + noteLineH / 2 + 0.5;

      for (let i = 0; i < noteLines.length; i += 1) {
        ctx.fillText(noteLines[i], textCenterX, firstLineCenterY + i * noteLineH, textAreaW);
      }
    }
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
  chrome: ChromeLayoutMetrics,
): void {
  const aspect = openingPhoto.width / Math.max(1, openingPhoto.height);
  const availH = Math.max(80, chrome.safeContentBottom - chrome.safeContentTop - 16 * unitScale);
  const maxW = viewport.width * (viewport.height > viewport.width ? 0.84 : 0.72);
  const maxH = Math.min(viewport.height * (viewport.height > viewport.width ? 0.58 : 0.68), availH);
  let fullW = maxW;
  let fullH = fullW / aspect;
  if (fullH > maxH) {
    fullH = maxH;
    fullW = fullH * aspect;
  }

  const fullX = (viewport.width - fullW) / 2;
  const fullY = chrome.safeContentTop + Math.max(0, (chrome.safeContentBottom - chrome.safeContentTop - fullH) / 2);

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
  mapModel: MalaysiaMapModel,
  groups: DestinationGroup[],
  groupPoints: Array<[number, number]>,
  mediaById: Record<string, MediaItem>,
  camera: CameraState,
  phaseProgress: number,
  reducedMotion: boolean,
  unitScale: number,
  chrome: ChromeLayoutMetrics,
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
  const bottomReserve = Math.max(
    viewport.height * (isPortrait ? 0.11 : 0.1),
    viewport.height - chrome.safeContentBottom,
  );
  const gap = Math.round((n > 12 ? 8 : 11) * unitScale);

  const availW = Math.max(120, viewport.width - sideMargin * 2);
  const availH = Math.max(120, viewport.height - topReserve - bottomReserve);

  const cellWMax = Math.max(36 * unitScale, (availW - gap * (cols - 1)) / cols);
  const cellHMax = Math.max(36 * unitScale, (availH - gap * (rows - 1)) / rows);

  const gridH = rows * cellHMax + (rows - 1) * gap;
  const startY = topReserve + Math.max(0, (availH - gridH) / 2);

  // Draw each image gliding smoothly from its map pin into its gathered collage cell,
  // preserving EACH photo's exact natural aspect ratio (landscape, portrait, or square)!
  const gatherSpan = 0.36;
  const maxStagger = Math.min(0.14, n * 0.014);

  for (let i = 0; i < n; i += 1) {
    const { item, groupIndex } = allEntries[i];
    const { source, width, height } = getDrawableMediaSource(item);
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? n - row * cols : cols;
    const rowW = itemsInRow * cellWMax + (itemsInRow - 1) * gap;
    const rowStartX = (viewport.width - rowW) / 2;
    const colInRow = i - row * cols;

    // Fit this individual photo's exact aspect ratio inside its grid cell (uncropped!)
    const fitted = fitAspectDimensions(width, height, cellWMax, cellHMax);
    const tileW = fitted.width;
    const tileH = fitted.height;

    const cellX = rowStartX + colInRow * (cellWMax + gap);
    const cellY = startY + row * (cellHMax + gap);
    const targetX = cellX + (cellWMax - tileW) / 2;
    const targetY = cellY + (cellHMax - tileH) / 2;

    const staggerOffset = n > 1 ? (i / (n - 1)) * maxStagger : 0;
    const localRaw = (phaseProgress - (gatherStart + staggerOffset)) / Math.max(0.16, gatherSpan - maxStagger);
    const t = reducedMotion ? veilAlpha : easeOutCubic(localRaw);

    if (t <= 0.005) continue;

    // Starting position: geographic stop pin on the overview map
    const worldPt = groupPoints[groupIndex] ?? [camera.centerX, camera.centerY];
    const [pinX, pinY] = worldToScreen(worldPt[0], worldPt[1], camera, viewport);
    const startDims = fitAspectDimensions(width, height, 40 * unitScale, 40 * unitScale);

    const curW = reducedMotion ? tileW : lerp(startDims.width, tileW, t);
    const curH = reducedMotion ? tileH : lerp(startDims.height, tileH, t);
    const curX = reducedMotion ? targetX : lerp(pinX - startDims.width / 2, targetX, t);
    const curY = reducedMotion ? targetY : lerp(pinY - startDims.height / 2, targetY, t);

    // Gentle deterministic scrapbook tilt per photo
    const tiltPattern = [-0.032, 0.024, -0.018, 0.03, -0.025, 0.016];
    const angle = reducedMotion ? 0 : tiltPattern[i % tiltPattern.length] * t;

    const framePad = Math.max(2, Math.min(5 * unitScale, Math.min(curW, curH) * 0.05));
    const radius = Math.max(4, Math.min(9 * unitScale, Math.min(curW, curH) * 0.09));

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

    // Uncropped photo/video poster inside frame preserving exact natural aspect ratio
    const cardNote = item.note?.trim() ?? '';
    const showPolaroidNote = Boolean(cardNote) && curH >= 68 * unitScale && curW >= 68 * unitScale;
    const noteStripH = showPolaroidNote ? Math.max(14 * unitScale, Math.min(20 * unitScale, curH * 0.16)) : 0;

    const innerW = Math.max(4, curW - framePad * 2);
    const innerH = Math.max(4, curH - framePad * 2 - noteStripH);
    ctx.save();
    drawRoundedRect(
      ctx,
      -curW / 2 + framePad,
      -curH / 2 + framePad,
      innerW,
      innerH,
      Math.max(2, radius - 2),
    );
    ctx.clip();
    ctx.drawImage(source, -curW / 2 + framePad, -curH / 2 + framePad, innerW, innerH);
    ctx.restore();

    if (showPolaroidNote) {
      ctx.font = `700 ${Math.max(8, Math.round(9.5 * unitScale))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = '#4A3B8F';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        cardNote,
        0,
        curH / 2 - framePad - noteStripH / 2 + 1,
        Math.max(20, curW - framePad * 2 - 4),
      );
    }

    ctx.restore();
  }

  // Stage 3: Reveal the summary headline banner
  const textStart = 0.52;
  if (phaseProgress >= textStart) {
    const textT = easeOutCubic((phaseProgress - textStart) / 0.16);
    const summaryText =
      mapModel.scope === 'world'
        ? 'Sum up of my 2026 Around the World'
        : 'Sum up of my 2026 in Malaysia';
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
  chrome: ChromeLayoutMetrics,
  titleAlpha = 1,
): void {
  const left = settings.leftTitle.trim();
  const right = settings.rightTitle.trim();

  if ((left || right) && titleAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = clamp(titleAlpha, 0, 1);
    ctx.font = `800 ${chrome.titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'top';

    ctx.lineWidth = 4 * unitScale;
    ctx.strokeStyle = 'rgba(252, 251, 247, 0.9)';
    ctx.lineJoin = 'round';
    ctx.fillStyle = settings.titleColor;

    const maxHalf = viewport.width * 0.46;
    if (left) {
      ctx.textAlign = 'left';
      ctx.strokeText(left, chrome.safeTitleSide, chrome.safeTitleTop, maxHalf);
      ctx.fillText(left, chrome.safeTitleSide, chrome.safeTitleTop, maxHalf);
    }
    if (right) {
      ctx.textAlign = 'right';
      ctx.strokeText(right, viewport.width - chrome.safeTitleSide, chrome.safeTitleTop, maxHalf);
      ctx.fillText(right, viewport.width - chrome.safeTitleSide, chrome.safeTitleTop, maxHalf);
    }
    ctx.restore();
  }

  // Permanent discreet watermark ('made by @arienaworks') matching geoBoundaries font, size & muted tone
  // Automatically stacks into two separated lines when narrow so they NEVER overlap!
  const footerColor = 'rgba(74, 59, 143, 0.62)';
  const footerHalo = 'rgba(252, 251, 247, 0.8)';

  ctx.save();
  ctx.font = chrome.footerFont;
  ctx.textBaseline = 'bottom';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.2, 1.8 * unitScale);
  ctx.strokeStyle = footerHalo;
  ctx.fillStyle = footerColor;

  if (chrome.fitsSingleRow) {
    ctx.textAlign = 'left';
    ctx.strokeText(chrome.watermarkText, chrome.footerSide, chrome.bottomY);
    ctx.fillText(chrome.watermarkText, chrome.footerSide, chrome.bottomY);

    ctx.textAlign = 'right';
    const attrMaxW = Math.max(60, chrome.usableW - chrome.wmW - chrome.minGap);
    ctx.strokeText(chrome.attributionText, viewport.width - chrome.footerSide, chrome.bottomY, attrMaxW);
    ctx.fillText(chrome.attributionText, viewport.width - chrome.footerSide, chrome.bottomY, attrMaxW);
  } else {
    ctx.textAlign = 'center';
    ctx.strokeText(chrome.watermarkText, viewport.width / 2, chrome.watermarkY, chrome.usableW);
    ctx.fillText(chrome.watermarkText, viewport.width / 2, chrome.watermarkY, chrome.usableW);

    ctx.strokeText(chrome.attributionText, viewport.width / 2, chrome.bottomY, chrome.usableW);
    ctx.fillText(chrome.attributionText, viewport.width / 2, chrome.bottomY, chrome.usableW);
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
  const chrome = computeChromeLayout(ctx, viewport, mapModel, settings, unitScale);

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
      mediaById,
      anchoredCount,
      camera,
      viewport,
      unitScale,
      chrome,
    );
    drawAnchoredThumbnails(
      ctx,
      placed,
      groups,
      mediaById,
      settings.routeColor,
      viewport,
      unitScale,
    );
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
        chrome,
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
      chrome,
    );
  }

  // 7. Outro Finale: gather all uploaded images & show summary banner
  let titleAlpha = 1;
  if (!isStaticPreview && timelineSample.phase === 'outro') {
    const finaleCoverage = drawOutroCollageFinale(
      ctx,
      viewport,
      mapModel,
      groups,
      groupPoints,
      mediaById,
      camera,
      timelineSample.phaseProgress,
      reducedMotion,
      unitScale,
      chrome,
    );
    titleAlpha = 1 - finaleCoverage;
  }

  // 8. Left & Right Titles (fade cleanly during finale collage), Permanent Watermark, and Attribution
  drawTitlesAndWatermark(ctx, viewport, settings, unitScale, chrome, titleAlpha);

  return camera;
}
