import type { FeatureCollection, Geometry } from 'geojson';
import { describe, expect, it, vi } from 'vitest';
import rawDestinationsJson from '../../../public/data/destinations.json?raw';
import rawMalaysiaGeoJson from '../../../public/data/malaysia-adm1.geojson?raw';
import rawSurroundingGeoJson from '../../../public/data/surrounding-sea.geojson?raw';
import rawWorldCountriesGeoJson from '../../../public/data/world-countries.geojson?raw';
import rawWorldDestinationsJson from '../../../public/data/world-destinations.json?raw';
import type {
  CatalogDestination,
  JourneySettings,
  Location,
  MediaItem,
} from '../../types/trip';
import { PRESET_TRACKS } from '../audioLibrary';
import { buildAutoSelectionPlan } from '../autoSelectMedia';
import {
  computeCameraForTimeline,
  computeOverviewCamera,
  screenToWorld,
  worldToScreen,
} from '../camera';
import { countExplicitStarters, deriveGroups } from '../deriveGroups';
import { findNearestCatalogCity, parseExifFromBuffer } from '../exifParser';
import { disposeUnreferencedMedia, validateMediaFile } from '../imageProcessing';
import { createMalaysiaMapModel, createWorldMapModel } from '../mapProjection';
import { renderFrame } from '../renderFrame';
import {
  formatCatalogLocation,
  resolveCommittedLocation,
  searchCatalogSuggestions,
} from '../resolveLocation';
import { buildRouteLegs, sampleLegAtProgress } from '../routeGeometry';
import {
  applyMotionQuantization,
  buildTimeline,
  evaluateTimeline,
  formatTimeMMSS,
} from '../timeline';
import { getExportDimensions, sanitizeVideoFilename } from '../videoExport';

const catalog = JSON.parse(rawDestinationsJson) as CatalogDestination[];
const worldCatalog = JSON.parse(rawWorldDestinationsJson) as CatalogDestination[];
const mysGeojson = JSON.parse(rawMalaysiaGeoJson) as FeatureCollection<
  Geometry,
  Record<string, unknown>
>;
const surrGeojson = JSON.parse(rawSurroundingGeoJson) as FeatureCollection<
  Geometry,
  Record<string, unknown>
>;
const worldGeojson = JSON.parse(rawWorldCountriesGeoJson) as FeatureCollection<
  Geometry,
  Record<string, unknown>
>;
const mapModel = createMalaysiaMapModel(mysGeojson, surrGeojson);
const worldMapModel = createWorldMapModel(worldGeojson);
const catalogById = Object.fromEntries(catalog.map((d) => [d.id, d]));
const worldCatalogById = Object.fromEntries(worldCatalog.map((d) => [d.id, d]));

function loc(id: string): Location {
  return formatCatalogLocation(catalogById[id], false);
}

function makeMedia(
  id: string,
  explicitLocationText = '',
  resolvedLocation: Location | null = null,
  opts?: {
    kind?: 'image' | 'video';
    duration?: number;
    locationError?: string | null;
    width?: number;
    height?: number;
    note?: string;
  },
): MediaItem {
  return {
    id,
    kind: opts?.kind ?? 'image',
    image: { close: vi.fn() } as unknown as ImageBitmap,
    videoElement: null,
    objectUrl: opts?.kind === 'video' ? `blob:vid-${id}` : null,
    width: opts?.width ?? 1200,
    height: opts?.height ?? 900,
    previewUrl: `blob:thumb-${id}`,
    fileName: `${id}.${opts?.kind === 'video' ? 'mp4' : 'jpg'}`,
    duration: opts?.duration ?? 0,
    explicitLocationText,
    resolvedLocation,
    locationError: opts?.locationError ?? null,
    note: opts?.note,
  };
}

function makeSettings(patch?: Partial<JourneySettings>): JourneySettings {
  return {
    travellerType: 'selfie',
    selfie: {
      image: {} as ImageBitmap,
      width: 400,
      height: 400,
      previewUrl: '/assets/demo/sample-selfie.jpg',
      fileName: 'selfie.jpg',
      isSample: true,
    },
    motion: 'smooth',
    openingPhoto: {
      image: {} as ImageBitmap,
      width: 1200,
      height: 900,
      previewUrl: '/assets/demo/opening-cover.jpg',
      fileName: 'opening.jpg',
      isSample: true,
    },
    landColor: '#BCCBB5',
    waterColor: '#E5EDF0',
    routeStyle: 'dashed',
    routeColor: '#E85D9E',
    leftTitle: 'my 2026',
    rightTitle: 'travel map',
    titleColor: '#202124',
    backgroundColor: '#F4F4F0',
    aspectRatio: '4:3',
    pace: 0.24,
    audioSelection: { kind: 'preset', trackId: 'coastal-breeze' },
    watermark: true,
    ...patch,
  };
}

function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    canvas: { width: 1440, height: 1080 },
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    measureText: (txt: string) => ({ width: txt.length * 7 }),
  } as unknown as CanvasRenderingContext2D;
}

/** Builds a minimal valid little-endian JPEG with an EXIF GPS IFD for testing */
function buildTestExifJpeg(latDeg: number, lonDeg: number): ArrayBuffer {
  const buf = new ArrayBuffer(256);
  const view = new DataView(buf);
  // JPEG SOI + APP1
  view.setUint16(0, 0xffd8, false);
  view.setUint16(2, 0xffe1, false);
  view.setUint16(4, 240, false);
  // "Exif\0\0"
  [0x45, 0x78, 0x69, 0x66, 0x00, 0x00].forEach((b, i) => view.setUint8(6 + i, b));
  const tiff = 12;
  // Little-endian "II", magic 42, IFD0 at offset 8
  view.setUint8(tiff, 0x49);
  view.setUint8(tiff + 1, 0x49);
  view.setUint16(tiff + 2, 42, true);
  view.setUint32(tiff + 4, 8, true);

  // IFD0 at tiff + 8: 1 entry (GPSInfoIFD pointer = 0x8825 -> offset 26)
  const ifd0 = tiff + 8;
  view.setUint16(ifd0, 1, true);
  view.setUint16(ifd0 + 2, 0x8825, true);
  view.setUint16(ifd0 + 4, 4, true);
  view.setUint32(ifd0 + 6, 1, true);
  view.setUint32(ifd0 + 10, 26, true);
  view.setUint32(ifd0 + 14, 0, true);

  // GPS IFD at tiff + 26: 4 entries (LatRef, Lat, LonRef, Lon)
  const gps = tiff + 26;
  view.setUint16(gps, 4, true);
  // Entry 0: GPSLatitudeRef ('N')
  view.setUint16(gps + 2, 0x0001, true);
  view.setUint16(gps + 4, 2, true);
  view.setUint32(gps + 6, 2, true);
  view.setUint8(gps + 10, latDeg >= 0 ? 0x4e : 0x53);
  // Entry 1: GPSLatitude (3 rationals at tiff + 90)
  view.setUint16(gps + 14, 0x0002, true);
  view.setUint16(gps + 16, 5, true);
  view.setUint32(gps + 18, 3, true);
  view.setUint32(gps + 22, 90, true);
  // Entry 2: GPSLongitudeRef ('E')
  view.setUint16(gps + 26, 0x0003, true);
  view.setUint16(gps + 28, 2, true);
  view.setUint32(gps + 30, 2, true);
  view.setUint8(gps + 34, lonDeg >= 0 ? 0x45 : 0x57);
  // Entry 3: GPSLongitude (3 rationals at tiff + 114)
  view.setUint16(gps + 38, 0x0004, true);
  view.setUint16(gps + 40, 5, true);
  view.setUint32(gps + 42, 3, true);
  view.setUint32(gps + 46, 114, true);

  const writeDms = (pos: number, val: number) => {
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const mFloat = (abs - d) * 60;
    const m = Math.floor(mFloat);
    const s = Math.round((mFloat - m) * 60 * 100);
    view.setUint32(pos, d, true);
    view.setUint32(pos + 4, 1, true);
    view.setUint32(pos + 8, m, true);
    view.setUint32(pos + 12, 1, true);
    view.setUint32(pos + 16, s, true);
    view.setUint32(pos + 20, 100, true);
  };
  writeDms(tiff + 90, latDeg);
  writeDms(tiff + 114, lonDeg);

  return buf;
}

describe('Malaysia geography, aliases, coordinates & EXIF GPS (Tests 2, 5)', () => {
  it('bundles all 16 Malaysian units, surrounding land context, and all districts across all 13 states', () => {
    expect(mapModel.features).toHaveLength(16);
    expect(surrGeojson.features.length).toBeGreaterThanOrEqual(5);
    expect(catalog.filter((d) => d.isDefaultForRegion)).toHaveLength(16);
    expect(catalog.length).toBeGreaterThanOrEqual(155);

    // Every catalog district coordinate must fall inside Malaysia
    const outside = catalog.filter((d) => !mapModel.findFeatureAtLonLat([d.longitude, d.latitude]));
    expect(outside.map((d) => `${d.name} (${d.region})`)).toEqual([]);

    // Typing a state name surfaces all districts in that state
    const kelantanSuggestions = searchCatalogSuggestions(catalog, 'Kelantan');
    expect(kelantanSuggestions.length).toBeGreaterThanOrEqual(10);
    expect(kelantanSuggestions.some((s) => s.destination.name === 'Gua Musang')).toBe(true);
    expect(kelantanSuggestions.some((s) => s.destination.name === 'Tumpat')).toBe(true);

    // Non-famous districts across all 13 states resolve cleanly
    for (const districtName of [
      'Muar',
      'Baling',
      'Gua Musang',
      'Jasin',
      'Rembau',
      'Bera',
      'Bagan Datuk',
      'Padang Besar',
      'Seberang Perai Utara',
      'Ranau',
      'Belaga',
      'Sabak Bernam',
      'Setiu',
    ]) {
      const res = resolveCommittedLocation(districtName, catalog, mapModel);
      expect(res.status, `District "${districtName}" should resolve`).toBe('resolved');
    }
  });

  it('resolves aliases, representative state cities, and valid Malaysian coordinates while rejecting outside/swapped', () => {
    expect(resolveCommittedLocation('KL', catalog, mapModel).location?.id).toBe('kuala-lumpur');
    expect(resolveCommittedLocation('Kota Bharu', catalog, mapModel).location?.id).toBe('kota-bharu');
    expect(resolveCommittedLocation('Penang', catalog, mapModel).location?.isRepresentativeCity).toBe(true);
    expect(searchCatalogSuggestions(catalog, 'KK')[0]?.destination.id).toBe('kota-kinabalu');

    // Valid Malaysian coordinates from PRD Section 4
    const kbCoord = resolveCommittedLocation('6.1254, 102.2381', catalog, mapModel);
    expect(kbCoord.status).toBe('resolved');
    expect(kbCoord.location?.region).toBe('Kelantan');

    const klCoord = resolveCommittedLocation('3.1390, 101.6869', catalog, mapModel);
    expect(klCoord.status).toBe('resolved');
    expect(klCoord.location?.region).toBe('Kuala Lumpur');

    // Outside Malaysia rejected
    expect(resolveCommittedLocation('41.7, 44.8', catalog, mapModel).status).toBe('invalid');
    // Swapped rejected
    expect(resolveCommittedLocation('102.2381, 6.1254', catalog, mapModel).status).toBe('invalid');
  });

  it('parses EXIF GPS coordinates locally and snaps to nearest Malaysian gazetteer city', () => {
    const jpegBuf = buildTestExifJpeg(6.1254, 102.2381);
    const meta = parseExifFromBuffer(jpegBuf);
    expect(meta.gps).toBeDefined();
    expect(meta.gps!.latitude).toBeCloseTo(6.1254, 3);
    expect(meta.gps!.longitude).toBeCloseTo(102.2381, 3);

    const nearest = findNearestCatalogCity(meta.gps!.latitude, meta.gps!.longitude, catalog);
    expect(nearest?.id).toBe('kota-bharu');
  });
});

describe('media grouping, inheritance, auto-select & limits (Tests 3, 4, 13)', () => {
  it('groups Kota Bharu + 2 blanks -> KL + blank -> George Town into 3 groups (PRD Section 5 example)', () => {
    const items = [
      makeMedia('m1', 'Kota Bharu, Kelantan', loc('kota-bharu')),
      makeMedia('m2', ''),
      makeMedia('m3', ''),
      makeMedia('m4', 'Kuala Lumpur', loc('kuala-lumpur')),
      makeMedia('m5', ''),
      makeMedia('m6', 'George Town, Pulau Pinang', loc('george-town')),
    ];
    const d = deriveGroups(items);
    expect(d.playable).toBe(true);
    expect(d.groups).toHaveLength(3);
    expect(d.groups[0].orderedMediaIds).toEqual(['m1', 'm2', 'm3']);
    expect(d.groups[1].orderedMediaIds).toEqual(['m4', 'm5']);
    expect(d.groups[2].orderedMediaIds).toEqual(['m6']);
  });

  it('recomputes inheritance on reorder/deletion, merges consecutive same places, and supports 6+ stops across different states', () => {
    const a = makeMedia('a', 'Kota Bharu, Kelantan', loc('kota-bharu'));
    const b = makeMedia('b', '');
    const c = makeMedia('c', 'Kuala Lumpur', loc('kuala-lumpur'));
    const reordered = deriveGroups([a, c, b]);
    expect(reordered.groups[1].orderedMediaIds).toEqual(['c', 'b']);

    // Blank first blocks export/play
    expect(deriveGroups([b, a, c]).playable).toBe(false);

    // 6+ different stops across Malaysia (e.g. Jasin, Melaka -> KL -> Besut, Terengganu + blank)
    const multiState = [
      makeMedia('1', 'Kota Bharu, Kelantan', loc('kota-bharu')),
      makeMedia('2', 'George Town, Pulau Pinang', loc('george-town')),
      makeMedia('3', 'Kota Kinabalu, Sabah', loc('kota-kinabalu')),
      makeMedia('4', 'Jasin, Melaka', loc('jasin')),
      makeMedia('5', 'Kuala Lumpur', loc('kuala-lumpur')),
      makeMedia('6', 'Besut, Terengganu', loc('besut')),
      makeMedia('7', ''),
    ];
    expect(countExplicitStarters(multiState)).toBe(6);
    const derivedSix = deriveGroups(multiState);
    expect(derivedSix.playable).toBe(true);
    expect(derivedSix.groups).toHaveLength(6);
    expect(derivedSix.groups[5].label).toBe('Besut, Terengganu');
    expect(derivedSix.groups[5].orderedMediaIds).toEqual(['6', '7']);
    expect(derivedSix.assignmentsByMediaId['6'].isGroupStart).toBe(true);
    expect(derivedSix.assignmentsByMediaId['7'].resolvedLocation?.label).toBe('Besut, Terengganu');

    // Consecutive identical locations stay at the exact same stop/place
    const samePlace = deriveGroups([
      makeMedia('s1', 'Kuala Lumpur', loc('kuala-lumpur')),
      makeMedia('s2', 'Kuala Lumpur', loc('kuala-lumpur')),
      makeMedia('s3', 'Besut, Terengganu', loc('besut')),
    ]);
    expect(samePlace.groups).toHaveLength(2);
    expect(samePlace.groups[0].orderedMediaIds).toEqual(['s1', 's2']);
    expect(samePlace.groups[1].label).toBe('Besut, Terengganu');
  });

  it('auto-selects chronologically from user-chosen files, grouping consecutive same-city GPS photos', async () => {
    const f1 = new File([buildTestExifJpeg(6.1254, 102.2381)], 'kb1.jpg', {
      type: 'image/jpeg',
      lastModified: 1000,
    });
    const f2 = new File([buildTestExifJpeg(6.126, 102.239)], 'kb2.jpg', {
      type: 'image/jpeg',
      lastModified: 2000,
    });
    const f3 = new File([buildTestExifJpeg(3.139, 101.6869)], 'kl1.jpg', {
      type: 'image/jpeg',
      lastModified: 3000,
    });
    const bad = new File([new Uint8Array(16)], 'notes.txt', { type: 'text/plain' });

    const plan = await buildAutoSelectionPlan([f3, bad, f1, f2], catalog, mapModel, 10);
    expect(plan.selected).toHaveLength(3);
    expect(plan.rejectedReasons).toHaveLength(1);
    // Chronological order: kb1, kb2 (inherited blank!), kl1
    expect(plan.selected[0].file.name).toBe('kb1.jpg');
    expect(plan.selected[0].suggestedLocationText).toBe('Kota Bharu, Kelantan');
    expect(plan.selected[1].file.name).toBe('kb2.jpg');
    expect(plan.selected[1].suggestedLocationText).toBe(''); // grouped consecutively!
    expect(plan.selected[2].file.name).toBe('kl1.jpg');
    expect(plan.selected[2].suggestedLocationText).toBe('Kuala Lumpur');
  });
});

describe('timeline, motion modes, pace, audio & renderer (Tests 6, 7, 8, 9, 10, 11)', () => {
  it('updates duration with pace and opening photo, quantizes stop-motion, and handles coincident stops', () => {
    const items = [
      makeMedia('m1', 'Kota Bharu, Kelantan', loc('kota-bharu')),
      makeMedia('m2', ''),
      makeMedia('m3', 'Kuala Lumpur', loc('kuala-lumpur')),
      makeMedia('m4', 'Besut, Terengganu', loc('besut')),
    ];
    const derived = deriveGroups(items);
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    const pts = derived.groups.map((g) => mapModel.project([g.longitude, g.latitude]));
    const legs = buildRouteLegs(pts);
    // Coincident leg helper safety check
    const dupLegs = buildRouteLegs([pts[0], pts[1], pts[1]]);
    expect(dupLegs[1].isSameLocation).toBe(true);
    expect(sampleLegAtProgress(dupLegs[1], 0.5).angle).toBe(0);

    const tlFastWithOpen = buildTimeline(derived.groups, legs, byId, {
      pace: 0.24,
      hasOpeningPhoto: true,
    });
    const tlFastNoOpen = buildTimeline(derived.groups, legs, byId, {
      pace: 0.24,
      hasOpeningPhoto: false,
    });
    const tlSlowWithOpen = buildTimeline(derived.groups, legs, byId, {
      pace: 1.2,
      hasOpeningPhoto: true,
    });

    expect(tlFastWithOpen.totalDuration).toBeGreaterThan(tlFastNoOpen.totalDuration);
    expect(tlSlowWithOpen.totalDuration).toBeGreaterThan(tlFastWithOpen.totalDuration);

    // Stop-motion quantizes continuous timestamps cleanly
    const q1 = applyMotionQuantization(2.01, tlFastWithOpen.totalDuration, 'stop-motion');
    const q2 = applyMotionQuantization(2.05, tlFastWithOpen.totalDuration, 'stop-motion');
    expect(q1).toBeCloseTo(q2, 5);

    // Seeking backwards is purely deterministic
    const mid = evaluateTimeline(tlFastWithOpen, 3.2, 'smooth');
    const afterEnd = evaluateTimeline(tlFastWithOpen, tlFastWithOpen.totalDuration, 'smooth');
    const back = evaluateTimeline(tlFastWithOpen, 3.2, 'smooth');
    expect(afterEnd.phase).toBe('outro');
    expect(back).toEqual(mid);
    expect(formatTimeMMSS(18)).toBe('0:18');
  });

  it('renders all 4 travellers, both motion modes, 4:3 (1440x1080) & 9:16 (1080x1920), route styles, and watermark', () => {
    const items = [
      makeMedia('1', 'Kota Bharu, Kelantan', loc('kota-bharu')),
      makeMedia('2', 'Kuala Lumpur', loc('kuala-lumpur')),
      makeMedia('3', 'George Town, Pulau Pinang', loc('george-town')),
      makeMedia('4', 'Kota Kinabalu, Sabah', loc('kota-kinabalu')),
      makeMedia('5', 'Kuching, Sarawak', loc('kuching')),
    ];
    const derived = deriveGroups(items);
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    const pts = derived.groups.map((g) => mapModel.project([g.longitude, g.latitude]));
    const legs = buildRouteLegs(pts);
    const ctx = createMockCanvasContext();

    expect(getExportDimensions('4:3')).toEqual({ width: 1440, height: 1080 });
    expect(getExportDimensions('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(sanitizeVideoFilename('my 2026', 'travel map', 'mp4')).toBe('my-2026-travel-map.mp4');
    expect(PRESET_TRACKS[0].suggestedPace).toBe(0.24);

    for (const travellerType of ['selfie', 'plane', 'diamond', 'dot'] as const) {
      for (const aspectRatio of ['4:3', '9:16'] as const) {
        const settings = makeSettings({
          travellerType,
          aspectRatio,
          motion: travellerType === 'diamond' ? 'stop-motion' : 'smooth',
          routeStyle: travellerType === 'dot' ? 'dotted' : travellerType === 'plane' ? 'solid' : 'dashed',
          watermark: travellerType !== 'dot',
          openingPhoto: travellerType === 'dot' ? null : makeSettings().openingPhoto,
        });
        const tl = buildTimeline(derived.groups, legs, byId, {
          pace: settings.pace,
          hasOpeningPhoto: Boolean(settings.openingPhoto),
        });
        const vp = getExportDimensions(aspectRatio);

        for (const t of [0.3, 1.4, 2.8, 4.5, tl.totalDuration - 2.2, tl.totalDuration]) {
          const sample = evaluateTimeline(tl, t, settings.motion);
          const cam = renderFrame({
            ctx,
            viewport: vp,
            mapModel,
            settings,
            groups: derived.groups,
            mediaById: byId,
            groupPoints: pts,
            legs,
            timelineSample: sample,
            reducedMotion: false,
          });
          expect(Number.isFinite(cam.centerX)).toBe(true);
          expect(cam.scale).toBeGreaterThan(0);
        }

        // Verify the outro finale draws the summary headline and permanent @arienaworks watermark
        const fillTextMock = ctx.fillText as unknown as ReturnType<typeof vi.fn>;
        expect(
          fillTextMock.mock.calls.some((args) => args[0] === 'Sum up of my 2026 in Malaysia'),
        ).toBe(true);
        const watermarkCalls = fillTextMock.mock.calls.filter(
          (args) => args[0] === 'made by @arienaworks',
        );
        const attrCalls = fillTextMock.mock.calls.filter(
          (args) => typeof args[0] === 'string' && args[0].includes('geoBoundaries'),
        );
        expect(watermarkCalls.length).toBeGreaterThan(0);
        expect(attrCalls.length).toBeGreaterThan(0);
        // In 9:16 portrait mode, watermark sits on a separate row above geoBoundaries attribution
        if (aspectRatio === '9:16') {
          const lastWm = watermarkCalls[watermarkCalls.length - 1];
          const lastAttr = attrCalls[attrCalls.length - 1];
          expect(lastWm[2]).toBeLessThan(lastAttr[2]);
        }
      }
    }

    const ov = computeOverviewCamera(mapModel.bounds, { width: 1440, height: 1080 });
    const [sx, sy] = worldToScreen(500, 400, ov, { width: 1440, height: 1080 });
    const [wx, wy] = screenToWorld(sx, sy, ov, { width: 1440, height: 1080 });
    expect(wx).toBeCloseTo(500, 5);
    expect(wy).toBeCloseTo(400, 5);
    expect(
      computeCameraForTimeline(
        evaluateTimeline(
          buildTimeline(derived.groups, legs, byId, { pace: 0.24, hasOpeningPhoto: false }),
          2.0,
        ),
        pts,
        legs,
        mapModel.bounds,
        { width: 1440, height: 1080 },
        true,
      ).scale,
    ).toBeCloseTo(ov.scale, 5);
  });

  it('validates image & video formats and releases only unreferenced resources on undo/reset (Test 14)', () => {
    expect(validateMediaFile(new File([new Uint8Array(64)], 'a.jpg', { type: 'image/jpeg' }))).toBeNull();
    expect(validateMediaFile(new File([new Uint8Array(64)], 'clip.mp4', { type: 'video/mp4' }))).toBeNull();
    expect(validateMediaFile(new File([new Uint8Array(64)], 'clip.webm', { type: 'video/webm' }))).toBeNull();
    expect(validateMediaFile(new File([new Uint8Array(64)], 'doc.pdf', { type: 'application/pdf' }))).toMatch(/Unsupported/i);

    const m1 = makeMedia('m1', 'Kuala Lumpur', loc('kuala-lumpur'));
    const m2 = makeMedia('m2', '');
    const close1 = (m1.image as unknown as { close: ReturnType<typeof vi.fn> }).close;
    const close2 = (m2.image as unknown as { close: ReturnType<typeof vi.fn> }).close;

    disposeUnreferencedMedia([m1, m2], [m1]);
    expect(close1).not.toHaveBeenCalled();
    expect(close2).toHaveBeenCalledTimes(1);
  });

  it('supports Worldwide country mode and preserves landscape, portrait, and square image proportions', () => {
    expect(worldMapModel.scope).toBe('world');
    expect(worldMapModel.features.length).toBeGreaterThanOrEqual(170);
    expect(worldCatalog.length).toBeGreaterThanOrEqual(200);

    // Country name resolution & aliases in worldwide mode
    expect(resolveCommittedLocation('Japan', worldCatalog, worldMapModel, 'world').location?.label).toBe('Japan');
    expect(resolveCommittedLocation('UK', worldCatalog, worldMapModel, 'world').location?.label).toBe('United Kingdom');
    expect(resolveCommittedLocation('Singapore', worldCatalog, worldMapModel, 'world').location?.label).toBe('Singapore');
    expect(searchCatalogSuggestions(worldCatalog, 'Mal', 10, 'world').some((s) => s.displayLabel === 'Malaysia')).toBe(true);

    // Landscape, Portrait, and Square photos across 3 countries
    const landscapeItem = makeMedia(
      'w1',
      'Malaysia',
      formatCatalogLocation(worldCatalogById['country-malaysia'], false),
      { width: 1600, height: 900, note: 'Road trip · 14 Mar' },
    );
    const portraitItem = makeMedia(
      'w2',
      'Japan',
      formatCatalogLocation(worldCatalogById['country-japan'], false),
      { width: 900, height: 1600 },
    );
    const squareItem = makeMedia(
      'w3',
      'France',
      formatCatalogLocation(worldCatalogById['country-france'], false),
      { width: 1080, height: 1080 },
    );

    const derived = deriveGroups([landscapeItem, portraitItem, squareItem]);
    expect(derived.playable).toBe(true);
    const byId = Object.fromEntries([landscapeItem, portraitItem, squareItem].map((i) => [i.id, i]));
    const pts = derived.groups.map((g) => worldMapModel.project([g.longitude, g.latitude]));
    const legs = buildRouteLegs(pts);
    const tl = buildTimeline(derived.groups, legs, byId, { pace: 0.24, hasOpeningPhoto: false });
    const ctx = createMockCanvasContext();
    const vp = getExportDimensions('4:3');

    // Render reveal for w1 (with short note) and outro finale
    const revealSeg = tl.segments.find((s) => s.phase === 'media_reveal' && s.mediaId === 'w1')!;
    const revealSample = evaluateTimeline(tl, revealSeg.start + revealSeg.duration * 0.5, 'smooth');
    renderFrame({
      ctx,
      viewport: vp,
      mapModel: worldMapModel,
      settings: makeSettings({ openingPhoto: null }),
      groups: derived.groups,
      mediaById: byId,
      groupPoints: pts,
      legs,
      timelineSample: revealSample,
      reducedMotion: false,
    });

    const outroSample = evaluateTimeline(tl, tl.totalDuration, 'smooth');
    renderFrame({
      ctx,
      viewport: vp,
      mapModel: worldMapModel,
      settings: makeSettings({ openingPhoto: null }),
      groups: derived.groups,
      mediaById: byId,
      groupPoints: pts,
      legs,
      timelineSample: outroSample,
      reducedMotion: true,
    });

    const fillTextMock = ctx.fillText as unknown as ReturnType<typeof vi.fn>;
    expect(
      fillTextMock.mock.calls.some((args) => args[0] === 'Sum up of my 2026 Around the World'),
    ).toBe(true);
    expect(
      fillTextMock.mock.calls.some((args) => args[0] === 'Road trip · 14 Mar'),
    ).toBe(true);

    // Confirm drawImage was called with landscape (w > h), portrait (h > w), and square (w ≈ h) dimensions
    const drawImageMock = ctx.drawImage as unknown as ReturnType<typeof vi.fn>;
    const drawnDims = drawImageMock.mock.calls
      .filter((args) => args.length === 5)
      .map((args) => ({ w: Number(args[3]), h: Number(args[4]) }));
    expect(drawnDims.some((d) => d.w > d.h * 1.4)).toBe(true);
    expect(drawnDims.some((d) => d.h > d.w * 1.4)).toBe(true);
    expect(drawnDims.some((d) => Math.abs(d.w - d.h) < 1)).toBe(true);
  });

  it('places notes on the right side in 4:3 landscape and keeps all text clear of titles & watermark in mobile 4:3 and 9:16 reels', () => {
    const bera = resolveCommittedLocation('Bera, Pahang', catalog, mapModel);
    expect(bera.status).toBe('resolved');
    const kl = loc('kuala-lumpur');

    const m1 = makeMedia('n1', 'Bera, Pahang', bera.location!, {
      width: 1200,
      height: 900,
      note: 'Road trip to Bera with family · 14 Mar 2026',
    });
    const m2 = makeMedia('n2', 'Kuala Lumpur', kl, {
      width: 900,
      height: 1600,
      note: 'Evening walk at KLCC · 16 Mar 2026',
    });

    const derived = deriveGroups([m1, m2]);
    expect(derived.playable).toBe(true);
    const byId = { n1: m1, n2: m2 };
    const pts = derived.groups.map((g) => mapModel.project([g.longitude, g.latitude]));
    const legs = buildRouteLegs(pts);
    const tl = buildTimeline(derived.groups, legs, byId, { pace: 0.24, hasOpeningPhoto: false });
    const revealSeg = tl.segments.find((s) => s.phase === 'media_reveal' && s.mediaId === 'n1')!;
    const revealSample = evaluateTimeline(tl, revealSeg.start + revealSeg.duration * 0.5, 'smooth');

    // 1) Mobile 4:3 landscape preview (narrow 360x270 where footer stacks into 2 rows)
    const mobile43Ctx = createMockCanvasContext();
    renderFrame({
      ctx: mobile43Ctx,
      viewport: { width: 360, height: 270 },
      mapModel,
      settings: makeSettings({ openingPhoto: null, aspectRatio: '4:3' }),
      groups: derived.groups,
      mediaById: byId,
      groupPoints: pts,
      legs,
      timelineSample: revealSample,
      reducedMotion: false,
    });

    const m43Text = (mobile43Ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const m43Img = (mobile43Ctx.drawImage as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c) => c.length === 5,
    );
    const photoCall43 = m43Img[m43Img.length - 1];
    const photoRight43 = Number(photoCall43[1]) + Number(photoCall43[3]);
    const photoBottom43 = Number(photoCall43[2]) + Number(photoCall43[4]);

    const wmCall43 = m43Text.find((c) => c[0] === 'made by @arienaworks')!;
    const attrCall43 = m43Text.find((c) => typeof c[0] === 'string' && c[0].includes('geoBoundaries'))!;
    const cityCall43 = m43Text.find((c) => c[0] === 'Bera, Pahang')!;
    const noteCalls43 = m43Text.filter(
      (c) =>
        typeof c[0] === 'string' &&
        (c[0].includes('Road') || c[0].includes('Bera with') || c[0].includes('2026')) &&
        c[0] !== 'my 2026' &&
        c[0] !== 'Bera, Pahang',
    );

    expect(wmCall43).toBeDefined();
    expect(attrCall43).toBeDefined();
    expect(cityCall43).toBeDefined();
    expect(noteCalls43.length).toBeGreaterThan(0);

    // Note must be placed on the RIGHT side of the enlarged photo in 4:3 landscape
    for (const nc of noteCalls43) {
      expect(Number(nc[1])).toBeGreaterThan(photoRight43);
      expect(Number(nc[2])).toBeLessThan(Number(wmCall43[2]) - 12);
    }
    // City pill must sit cleanly below photo and strictly above the stacked watermark
    expect(Number(cityCall43[2])).toBeGreaterThan(photoBottom43);
    expect(Number(cityCall43[2])).toBeLessThan(Number(wmCall43[2]) - 12);
    expect(Number(wmCall43[2])).toBeLessThan(Number(attrCall43[2]));

    // 2) Portrait / Reel 9:16 (both narrow mobile 220x391 and export 1080x1920)
    for (const reelVp of [
      { width: 220, height: 391 },
      { width: 1080, height: 1920 },
    ]) {
      const reelCtx = createMockCanvasContext();
      renderFrame({
        ctx: reelCtx,
        viewport: reelVp,
        mapModel,
        settings: makeSettings({ openingPhoto: null, aspectRatio: '9:16' }),
        groups: derived.groups,
        mediaById: byId,
        groupPoints: pts,
        legs,
        timelineSample: revealSample,
        reducedMotion: false,
      });

      const reelText = (reelCtx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const reelImgs = (reelCtx.drawImage as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        (c) => c.length === 5,
      );
      const photoReel = reelImgs[reelImgs.length - 1];
      const photoTopReel = Number(photoReel[2]);
      const photoBottomReel = Number(photoReel[2]) + Number(photoReel[4]);

      const titleReel = reelText.find((c) => c[0] === 'my 2026')!;
      const cityReel = reelText.find((c) => c[0] === 'Bera, Pahang')!;
      const wmReel = reelText.find((c) => c[0] === 'made by @arienaworks')!;
      const attrReel = reelText.find(
        (c) => typeof c[0] === 'string' && c[0].includes('geoBoundaries'),
      )!;
      const noteCallsReel = reelText.filter(
        (c) =>
          typeof c[0] === 'string' &&
          (c[0].includes('Road') || c[0].includes('family') || c[0].includes('Mar 2026')) &&
          c[0] !== 'my 2026' &&
          c[0] !== 'Bera, Pahang',
      );

      expect(titleReel).toBeDefined();
      expect(cityReel).toBeDefined();
      expect(wmReel).toBeDefined();
      expect(attrReel).toBeDefined();
      expect(noteCallsReel.length).toBeGreaterThan(0);

      // Strict top-to-bottom non-overlapping vertical order:
      // Top Title < Photo < City Pill < Note Lines < Watermark < GeoBoundaries Attribution
      expect(photoTopReel).toBeGreaterThan(Number(titleReel[2]));
      expect(Number(cityReel[2])).toBeGreaterThan(photoBottomReel);
      for (const nc of noteCallsReel) {
        expect(Number(nc[2])).toBeGreaterThan(Number(cityReel[2]));
        expect(Number(nc[2])).toBeLessThan(Number(wmReel[2]) - 12);
      }
      expect(Number(wmReel[2])).toBeLessThan(Number(attrReel[2]));
    }
  });
});
