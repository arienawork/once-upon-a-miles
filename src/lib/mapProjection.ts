import {
  geoArea,
  geoBounds,
  geoContains,
  geoMercator,
  geoNaturalEarth1,
  geoPath,
  type GeoProjection,
} from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import type { MapScope } from '../types/trip';

export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 1200;
export const WORLD_PAD_X = 72;
export const WORLD_PAD_Y = 72;

const HEMISPHERE_SR = 2 * Math.PI;

function normalizeRing(ring: Position[], isHole: boolean): Position[] {
  const area = geoArea({ type: 'Polygon', coordinates: [ring] });
  const needsFlip = isHole ? area < HEMISPHERE_SR : area > HEMISPHERE_SR;
  return needsFlip ? [...ring].reverse() : ring;
}

function normalizeGeometryForD3(geometry: Geometry): Geometry {
  if (geometry.type === 'Polygon') {
    return {
      ...geometry,
      coordinates: geometry.coordinates.map((ring, idx) => normalizeRing(ring, idx > 0)),
    };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      ...geometry,
      coordinates: geometry.coordinates.map((poly) =>
        poly.map((ring, idx) => normalizeRing(ring, idx > 0)),
      ),
    };
  }
  return geometry;
}

function normalizeCollectionForD3(
  collection: FeatureCollection<Geometry, Record<string, unknown>>,
): FeatureCollection<Geometry, Record<string, unknown>> {
  return {
    ...collection,
    features: collection.features.map((feat) => ({
      ...feat,
      geometry: normalizeGeometryForD3(feat.geometry),
    })),
  };
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface CompiledMapFeature {
  id: string;
  shapeName: string;
  shapeISO: string;
  feature: Feature<Geometry, Record<string, unknown>>;
  path2D: Path2D | null;
  areaEstimate: number;
  lonLatBounds: [[number, number], [number, number]];
}

export interface MalaysiaMapModel {
  scope: MapScope;
  geojson: FeatureCollection<Geometry, Record<string, unknown>>;
  projection: GeoProjection;
  bounds: WorldBounds;
  features: CompiledMapFeature[];
  /** Surrounding Southeast Asian countries rendered subtly for geographic context */
  surroundingPaths: Path2D[];
  /** Sorted smallest area first so enclaves (KL, Putrajaya, Labuan, Penang) win hit tests */
  hitTestOrder: CompiledMapFeature[];
  project: (lonLat: [number, number]) => [number, number];
  invert: (worldXY: [number, number]) => [number, number] | null;
  /** Boundary-inclusive point-in-polygon check within active map polygons */
  findFeatureAtLonLat: (lonLat: [number, number]) => CompiledMapFeature | null;
}

export type TravelMapModel = MalaysiaMapModel;

/**
 * Documented coastal tolerance (~1.1 km) to forgive simplified GeoJSON coastlines
 * on tiny islands/headlands while still rejecting neighboring countries & open sea.
 */
const BOUNDARY_EPS = 0.01;
const BOUNDARY_OFFSETS: Array<[number, number]> = [
  [BOUNDARY_EPS, 0],
  [-BOUNDARY_EPS, 0],
  [0, BOUNDARY_EPS],
  [0, -BOUNDARY_EPS],
];

function pointNearBounds(
  lon: number,
  lat: number,
  bounds: [[number, number], [number, number]],
): boolean {
  const [[minLon, minLat], [maxLon, maxLat]] = bounds;
  return (
    lon >= minLon - BOUNDARY_EPS &&
    lon <= maxLon + BOUNDARY_EPS &&
    lat >= minLat - BOUNDARY_EPS &&
    lat <= maxLat + BOUNDARY_EPS
  );
}

function buildMapModelInternal(
  scope: MapScope,
  rawGeojson: FeatureCollection<Geometry, Record<string, unknown>>,
  rawSurrounding?: FeatureCollection<Geometry, Record<string, unknown>> | null,
): MalaysiaMapModel {
  const geojson = normalizeCollectionForD3(rawGeojson);

  const baseProjection = scope === 'world' ? geoNaturalEarth1() : geoMercator();
  const padX = scope === 'world' ? 40 : WORLD_PAD_X;
  const padY = scope === 'world' ? 68 : WORLD_PAD_Y;

  const projection = baseProjection.fitExtent(
    [
      [padX, padY],
      [WORLD_WIDTH - padX, WORLD_HEIGHT - padY],
    ],
    geojson,
  );

  const pathGenerator = geoPath(projection);
  const [[minX, minY], [maxX, maxY]] = pathGenerator.bounds(geojson);

  const bounds: WorldBounds = {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };

  const supportsPath2D = typeof Path2D !== 'undefined';

  const features: CompiledMapFeature[] = geojson.features.map((feature, idx) => {
    const props = feature.properties ?? {};
    const shapeName = String(props.shapeName ?? props.name ?? `Region ${idx + 1}`);
    const shapeISO = String(props.shapeISO ?? props.shapeID ?? `${scope.toUpperCase()}-${idx}`);
    const svgPath = pathGenerator(feature) ?? '';
    const path2D = supportsPath2D && svgPath ? new Path2D(svgPath) : null;
    const [[fx0, fy0], [fx1, fy1]] = pathGenerator.bounds(feature);
    const areaEstimate = Math.max(0.01, (fx1 - fx0) * (fy1 - fy0));
    const lonLatBounds = geoBounds(feature);

    return {
      id: shapeISO || shapeName,
      shapeName,
      shapeISO,
      feature,
      path2D,
      areaEstimate,
      lonLatBounds,
    };
  });

  const surroundingPaths: Path2D[] = [];
  if (rawSurrounding && supportsPath2D) {
    const normSurr = normalizeCollectionForD3(rawSurrounding);
    for (const f of normSurr.features) {
      const svg = pathGenerator(f);
      if (svg) surroundingPaths.push(new Path2D(svg));
    }
  }

  const hitTestOrder = [...features].sort((a, b) => a.areaEstimate - b.areaEstimate);

  const project = (lonLat: [number, number]): [number, number] => {
    const pt = projection(lonLat);
    if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      return [bounds.centerX, bounds.centerY];
    }
    return [pt[0], pt[1]];
  };

  const invert = (worldXY: [number, number]): [number, number] | null => {
    if (!projection.invert) return null;
    const res = projection.invert(worldXY);
    if (!res || !Number.isFinite(res[0]) || !Number.isFinite(res[1])) return null;
    return [res[0], res[1]];
  };

  const findFeatureAtLonLat = (lonLat: [number, number]): CompiledMapFeature | null => {
    const [lon, lat] = lonLat;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;

    for (const item of hitTestOrder) {
      if (!pointNearBounds(lon, lat, item.lonLatBounds)) continue;
      if (geoContains(item.feature, lonLat)) {
        return item;
      }
    }

    for (const item of hitTestOrder) {
      if (!pointNearBounds(lon, lat, item.lonLatBounds)) continue;
      for (const [dLon, dLat] of BOUNDARY_OFFSETS) {
        if (geoContains(item.feature, [lon + dLon, lat + dLat])) {
          return item;
        }
      }
    }

    return null;
  };

  return {
    scope,
    geojson,
    projection,
    bounds,
    features,
    surroundingPaths,
    hitTestOrder,
    project,
    invert,
    findFeatureAtLonLat,
  };
}

export function createMalaysiaMapModel(
  rawGeojson: FeatureCollection<Geometry, Record<string, unknown>>,
  rawSurrounding?: FeatureCollection<Geometry, Record<string, unknown>> | null,
): MalaysiaMapModel {
  return buildMapModelInternal('malaysia', rawGeojson, rawSurrounding);
}

export function createWorldMapModel(
  rawGeojson: FeatureCollection<Geometry, Record<string, unknown>>,
): MalaysiaMapModel {
  return buildMapModelInternal('world', rawGeojson, null);
}
