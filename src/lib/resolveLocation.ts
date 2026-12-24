import type { MalaysiaMapModel } from './mapProjection';
import type { CatalogDestination, Location, MapScope } from '../types/trip';

export const MIN_GROUPS = 2;
export const MAX_GROUPS = 20;
export const MAX_PHOTOS = 20;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB

export const MAP_ATTRIBUTION =
  'Map: geoBoundaries MYS-ADM1 (ODbL) · Natural Earth';

export const WORLD_MAP_ATTRIBUTION = 'Map: Natural Earth (Public Domain)';

export const LAND_COLOR_PRESETS = [
  { label: 'Map Pink', value: '#F2A2D4' },
  { label: 'Leaf Green', value: '#7CC48B' },
  { label: 'Warm Paper', value: '#F4ECE1' },
  { label: 'Sky Pastel', value: '#B5E0F5' },
  { label: 'Soft Lavender', value: '#D6CEF2' },
];

export const WATER_COLOR_PRESETS = [
  { label: 'Map Sky', value: '#E9F5FB' },
  { label: 'Crisp Paper', value: '#FCFBF7' },
  { label: 'Cerulean Tint', value: '#CDEAFB' },
  { label: 'Blush Mist', value: '#FDECF7' },
  { label: 'Deep Indigo', value: '#2E2360' },
];

export const ROUTE_COLOR_PRESETS = [
  { label: 'Royal Indigo', value: '#4A3B8F' },
  { label: 'Rose Pink', value: '#E56BB8' },
  { label: 'Sky Blue', value: '#3BA9DE' },
  { label: 'Leaf Green', value: '#4A9E5C' },
  { label: 'Ink Navy', value: '#1F1842' },
];

export const TITLE_COLOR_PRESETS = [
  { label: 'Royal Indigo', value: '#4A3B8F' },
  { label: 'Deep Ink', value: '#2E2360' },
  { label: 'Rose Pink', value: '#E56BB8' },
  { label: 'White', value: '#FFFFFF' },
];

export const BACKGROUND_COLOR_PRESETS = [
  { label: 'Folded Paper', value: '#FCFBF7' },
  { label: 'Warm Desk', value: '#F1EFEA' },
  { label: 'Sky Wash', value: '#E9F5FB' },
  { label: 'Blush Paper', value: '#FCE6F4' },
  { label: 'Night Atlas', value: '#2E2360' },
];

export interface LocationSuggestion {
  destination: CatalogDestination;
  displayLabel: string;
  subtitle: string;
  matchedViaState: boolean;
}

export interface LocationResolutionResult {
  status: 'empty' | 'resolved' | 'invalid';
  location: Location | null;
  error: string | null;
  normalizedInput?: string;
}

export function formatCatalogLocation(
  dest: CatalogDestination,
  matchedViaState = false,
): Location {
  const label = dest.region === dest.name ? dest.name : `${dest.name}, ${dest.region}`;
  return {
    id: dest.id,
    label,
    region: dest.region,
    latitude: dest.latitude,
    longitude: dest.longitude,
    source: 'catalog',
    isRepresentativeCity: matchedViaState && dest.isDefaultForRegion,
  };
}

export function searchCatalogSuggestions(
  catalog: CatalogDestination[],
  rawQuery: string,
  limit = 24,
  scope: MapScope = 'malaysia',
): LocationSuggestion[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    if (scope === 'world') {
      return catalog.slice(0, limit).map((d) => ({
        destination: d,
        displayLabel: d.name,
        subtitle: 'Country',
        matchedViaState: false,
      }));
    }
    return catalog
      .filter((d) => d.isDefaultForRegion)
      .slice(0, limit)
      .map((d) => ({
        destination: d,
        displayLabel: d.region === d.name ? d.name : `${d.name}, ${d.region}`,
        subtitle:
          d.isDefaultForRegion && d.region !== d.name
            ? `Representative city · type "${d.region}" for all districts`
            : 'Federal Territory, Malaysia',
        matchedViaState: false,
      }));
  }

  const scored: Array<{ item: LocationSuggestion; score: number }> = [];

  for (const dest of catalog) {
    const nameL = dest.name.toLowerCase();
    const regionL = dest.region.toLowerCase();
    const labelL = `${nameL}, ${regionL}`;
    const exactAlias = dest.aliases.some((a) => a.toLowerCase() === query);
    const aliasStartsWith = dest.aliases.some((a) => a.toLowerCase().startsWith(query));
    const partialAlias = dest.aliases.some((a) => a.toLowerCase().includes(query));

    let score = 0;
    let matchedViaState = false;

    if (nameL === query || labelL === query) {
      score = 130;
    } else if (regionL === query && dest.isDefaultForRegion) {
      score = 122;
      matchedViaState = dest.region !== dest.name;
    } else if (regionL === query) {
      score = 116;
    } else if (exactAlias) {
      score = 114 + (dest.isDefaultForRegion ? 4 : 0);
      matchedViaState =
        dest.isDefaultForRegion === true && dest.region !== dest.name && query !== nameL;
    } else if (nameL.startsWith(query)) {
      score = 96 + (dest.isDefaultForRegion ? 4 : 0);
    } else if (regionL.startsWith(query)) {
      score = dest.isDefaultForRegion ? 92 : 84;
      matchedViaState = dest.isDefaultForRegion === true && dest.region !== dest.name;
    } else if (aliasStartsWith) {
      score = 80 + (dest.isDefaultForRegion ? 3 : 0);
    } else if (nameL.includes(query)) {
      score = 72;
    } else if (regionL.includes(query)) {
      score = dest.isDefaultForRegion ? 68 : 60;
      matchedViaState = dest.isDefaultForRegion === true && dest.region !== dest.name;
    } else if (partialAlias) {
      score = 56 + (dest.isDefaultForRegion ? 3 : 0);
    }

    if (score > 0) {
      const displayLabel =
        scope === 'world' || dest.region === dest.name ? dest.name : `${dest.name}, ${dest.region}`;
      const matchedAlias =
        !nameL.includes(query) && !regionL.includes(query)
          ? dest.aliases.find((a) => a.toLowerCase().includes(query))
          : undefined;
      const subtitle =
        scope === 'world'
          ? matchedAlias
            ? `Country · also known as ${matchedAlias}`
            : 'Country'
          : matchedViaState && dest.isDefaultForRegion
            ? `Representative city for ${dest.region}`
            : dest.region === dest.name
              ? 'Federal Territory, Malaysia'
              : matchedAlias
                ? `Includes ${matchedAlias} · ${dest.region}`
                : `District in ${dest.region}`;
      scored.push({
        item: { destination: dest, displayLabel, subtitle, matchedViaState },
        score,
      });
    }
  }

  // If user typed a state name (e.g. Sarawak has 40+ districts), ensure all districts in that state can be shown
  const effectiveLimit =
    scope === 'malaysia' ? Math.max(limit, scored.filter((s) => s.score >= 84).length) : limit;

  return scored
    .sort((a, b) => b.score - a.score || a.item.displayLabel.localeCompare(b.item.displayLabel))
    .slice(0, Math.min(effectiveLimit, 50))
    .map((s) => s.item);
}

const COORD_LOOKALIKE_RE = /^\s*[+-]?\d+(\.\d+)?\s*,/;
const STRICT_COORD_PAIR_RE = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*,\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*$/;

export function tryParseManualCoordinates(
  rawInput: string,
  mapModel: MalaysiaMapModel | null,
  scope?: MapScope,
): LocationResolutionResult | null {
  const effectiveScope: MapScope = scope ?? mapModel?.scope ?? 'malaysia';
  const trimmed = rawInput.trim();
  const hasComma = trimmed.includes(',');
  const looksNumericPair = COORD_LOOKALIKE_RE.test(trimmed);

  const strictMatch = STRICT_COORD_PAIR_RE.exec(trimmed);
  if (!strictMatch) {
    if (looksNumericPair || (hasComma && /^[\d\s.,+-]+$/.test(trimmed))) {
      return {
        status: 'invalid',
        location: null,
        error: 'Invalid coordinates. Enter latitude, longitude (e.g. 6.1254, 102.2381).',
      };
    }
    return null;
  }

  const lat = Number(strictMatch[1]);
  const lon = Number(strictMatch[2]);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return {
      status: 'invalid',
      location: null,
      error: 'Coordinates must be two finite numbers in latitude, longitude order.',
    };
  }

  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return {
      status: 'invalid',
      location: null,
      error:
        'Coordinates are out of range. Use latitude (-90 to 90), longitude (-180 to 180).',
    };
  }

  if (!mapModel) {
    return {
      status: 'invalid',
      location: null,
      error: 'Map boundaries are still loading.',
    };
  }

  const matchedFeature = mapModel.findFeatureAtLonLat([lon, lat]);
  const formattedCoords = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

  if (!matchedFeature) {
    if (effectiveScope === 'world') {
      return {
        status: 'resolved',
        location: {
          id: `coord:${lat.toFixed(5)},${lon.toFixed(5)}`,
          label: formattedCoords,
          region: 'World',
          latitude: lat,
          longitude: lon,
          source: 'coordinates',
        },
        error: null,
        normalizedInput: formattedCoords,
      };
    }

    const swappedWouldHit =
      lon >= -90 && lon <= 90 && lat >= -180 && lat <= 180
        ? mapModel.findFeatureAtLonLat([lat, lon])
        : null;

    if (swappedWouldHit) {
      return {
        status: 'invalid',
        location: null,
        error: `Coordinates appear swapped. Enter latitude first, then longitude (e.g. ${lon.toFixed(4)}, ${lat.toFixed(4)}).`,
      };
    }

    return {
      status: 'invalid',
      location: null,
      error:
        'Coordinates must fall inside Malaysia (1.1 km coastal tolerance). Choose a nearby Malaysian city if needed.',
    };
  }

  const regionName = matchedFeature.shapeName;

  return {
    status: 'resolved',
    location: {
      id: `coord:${lat.toFixed(5)},${lon.toFixed(5)}`,
      label: `${regionName} (${formattedCoords})`,
      region: regionName,
      latitude: lat,
      longitude: lon,
      source: 'coordinates',
    },
    error: null,
    normalizedInput: formattedCoords,
  };
}

export function resolveCommittedLocation(
  rawInput: string,
  catalog: CatalogDestination[],
  mapModel: MalaysiaMapModel | null,
  scope?: MapScope,
): LocationResolutionResult {
  const effectiveScope: MapScope = scope ?? mapModel?.scope ?? 'malaysia';
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { status: 'empty', location: null, error: null };
  }

  const coordAttempt = tryParseManualCoordinates(trimmed, mapModel, effectiveScope);
  if (coordAttempt) {
    return coordAttempt;
  }

  const normalized = trimmed.toLowerCase();

  const exactNameMatches = catalog.filter((d) => {
    const n = d.name.toLowerCase();
    const full = `${n}, ${d.region.toLowerCase()}`;
    return n === normalized || full === normalized;
  });
  if (exactNameMatches.length === 1) {
    const dest = exactNameMatches[0];
    const loc = formatCatalogLocation(dest, false);
    return {
      status: 'resolved',
      location: loc,
      error: null,
      normalizedInput: loc.label,
    };
  }

  const exactStateDefault = catalog.filter(
    (d) => d.isDefaultForRegion && d.region.toLowerCase() === normalized,
  );
  if (exactStateDefault.length === 1) {
    const dest = exactStateDefault[0];
    const loc = formatCatalogLocation(dest, dest.region !== dest.name);
    return {
      status: 'resolved',
      location: loc,
      error: null,
      normalizedInput: loc.label,
    };
  }

  const exactAliasMatches = catalog.filter((d) =>
    d.aliases.some((a) => a.toLowerCase() === normalized),
  );
  if (exactAliasMatches.length === 1) {
    const dest = exactAliasMatches[0];
    const matchedViaState =
      effectiveScope === 'malaysia' &&
      dest.isDefaultForRegion === true &&
      dest.region !== dest.name &&
      dest.name.toLowerCase() !== normalized;
    const loc = formatCatalogLocation(dest, matchedViaState);
    return {
      status: 'resolved',
      location: loc,
      error: null,
      normalizedInput: loc.label,
    };
  }

  return {
    status: 'invalid',
    location: null,
    error:
      effectiveScope === 'world'
        ? 'Country not found. Pick a country from the list or enter latitude, longitude.'
        : 'Location not found in Malaysia. Pick a district/city or enter latitude, longitude.',
  };
}
