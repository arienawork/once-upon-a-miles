import { extractExifMetadata, findNearestCatalogCity } from './exifParser';
import { validateMediaFile } from './imageProcessing';
import type { MalaysiaMapModel } from './mapProjection';
import { formatCatalogLocation, MAX_GROUPS } from './resolveLocation';
import type { CatalogDestination, Location, MediaMetadata } from '../types/trip';

export interface AutoSelectedCandidate {
  file: File;
  metadata: MediaMetadata;
  /** Resolved Malaysian location if GPS was found inside Malaysia */
  detectedLocation: Location | null;
  /** Explicit text to place on this item (blank if grouped consecutively with same city!) */
  suggestedLocationText: string;
  suggestedResolvedLocation: Location | null;
  sortTime: number;
}

export interface AutoSelectionPlan {
  selected: AutoSelectedCandidate[];
  skippedCount: number;
  rejectedReasons: string[];
  detectedGroupCount: number;
  summary: string;
}

const DEFAULT_SUBSET_TARGET = 12;

/**
 * Resolves GPS coordinates locally against active map polygons (Malaysia or World) + catalog.
 */
export function resolveGpsInMalaysia(
  gps: { latitude: number; longitude: number } | undefined,
  catalog: CatalogDestination[],
  mapModel: MalaysiaMapModel | null,
): Location | null {
  if (!gps || !mapModel) return null;
  const feature = mapModel.findFeatureAtLonLat([gps.longitude, gps.latitude]);

  if (mapModel.scope === 'world') {
    if (feature) {
      const targetName = feature.shapeName.toLowerCase();
      const matchedCountry = catalog.find(
        (d) =>
          d.name.toLowerCase() === targetName ||
          d.aliases.some((a) => a.toLowerCase() === targetName),
      );
      if (matchedCountry) {
        return formatCatalogLocation(matchedCountry, false);
      }
    }
    const nearest = findNearestCatalogCity(gps.latitude, gps.longitude, catalog, 240);
    if (nearest) {
      return formatCatalogLocation(nearest, false);
    }
    if (!feature) return null;
    const formatted = `${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)}`;
    return {
      id: `coord:${gps.latitude.toFixed(5)},${gps.longitude.toFixed(5)}`,
      label: `${feature.shapeName} (${formatted})`,
      region: feature.shapeName,
      latitude: gps.latitude,
      longitude: gps.longitude,
      source: 'coordinates',
    };
  }

  if (!feature) return null;

  const nearest = findNearestCatalogCity(gps.latitude, gps.longitude, catalog, 38);
  if (nearest) {
    return formatCatalogLocation(nearest, false);
  }

  const formatted = `${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)}`;
  return {
    id: `coord:${gps.latitude.toFixed(5)},${gps.longitude.toFixed(5)}`,
    label: `${feature.shapeName} (${formatted})`,
    region: feature.shapeName,
    latitude: gps.latitude,
    longitude: gps.longitude,
    source: 'coordinates',
  };
}

/**
 * Local "Choose images for me" selector (PRD v1.3 Section 5).
 * Operates ONLY on files explicitly picked by the user.
 * Preserves chronology, groups consecutive same-city GPS items, and caps at <= 5 Malaysian groups.
 */
export async function buildAutoSelectionPlan(
  files: File[],
  catalog: CatalogDestination[],
  mapModel: MalaysiaMapModel | null,
  maxItems = DEFAULT_SUBSET_TARGET,
): Promise<AutoSelectionPlan> {
  const rejectedReasons: string[] = [];
  const inspected: Array<{
    file: File;
    metadata: MediaMetadata;
    detectedLocation: Location | null;
    sortTime: number;
  }> = [];

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const err = validateMediaFile(file);
    if (err) {
      rejectedReasons.push(err);
      continue;
    }
    const metadata = await extractExifMetadata(file);
    const detectedLocation = resolveGpsInMalaysia(metadata.gps, catalog, mapModel);
    inspected.push({
      file,
      metadata: {
        ...metadata,
        autoDetectedCity: detectedLocation?.label,
      },
      detectedLocation,
      sortTime: metadata.takenAt ?? file.lastModified ?? i,
    });
  }

  // Sort chronologically (EXIF DateTimeOriginal -> lastModified -> selection order)
  inspected.sort((a, b) => a.sortTime - b.sortTime);

  if (inspected.length === 0) {
    return {
      selected: [],
      skippedCount: 0,
      rejectedReasons,
      detectedGroupCount: 0,
      summary: 'No supported photos or videos were found in your selection.',
    };
  }

  // Group consecutive items sharing the same detected Malaysian city
  const withGps = inspected.filter((item) => item.detectedLocation !== null);
  let chosen: typeof inspected = [];

  if (withGps.length >= 2) {
    // Build chronological runs by detected location label
    const runs: Array<{ label: string; items: typeof inspected }> = [];
    for (const item of withGps) {
      const label = item.detectedLocation!.label;
      const last = runs[runs.length - 1];
      if (last && last.label === label) {
        last.items.push(item);
      } else {
        runs.push({ label, items: [item] });
      }
    }

    // Select up to MAX_GROUPS (5) chronological runs spread evenly across the trip
    let chosenRuns = runs;
    if (runs.length > MAX_GROUPS) {
      const picked: typeof runs = [];
      for (let k = 0; k < MAX_GROUPS; k += 1) {
        const idx = Math.round((k * (runs.length - 1)) / (MAX_GROUPS - 1));
        if (!picked.includes(runs[idx])) {
          picked.push(runs[idx]);
        }
      }
      chosenRuns = picked;
    }

    // Allocate item quota evenly across the chosen runs (chronologically sampled within each run)
    const perRunCap = Math.max(1, Math.floor(maxItems / chosenRuns.length));
    for (const run of chosenRuns) {
      if (run.items.length <= perRunCap) {
        chosen.push(...run.items);
      } else {
        for (let k = 0; k < perRunCap; k += 1) {
          const idx = Math.round((k * (run.items.length - 1)) / Math.max(1, perRunCap - 1));
          chosen.push(run.items[idx]);
        }
      }
    }
  } else {
    // No/insufficient GPS metadata: sample evenly across chronological order
    if (inspected.length <= maxItems) {
      chosen = inspected;
    } else {
      for (let k = 0; k < maxItems; k += 1) {
        const idx = Math.round((k * (inspected.length - 1)) / (maxItems - 1));
        chosen.push(inspected[idx]);
      }
    }
  }

  // Apply consecutive same-city grouping (leave consecutive same-city items blank to inherit!)
  let prevDetectedLabel: string | null = null;
  let detectedGroupCount = 0;

  const selected: AutoSelectedCandidate[] = chosen.map((item) => {
    const loc = item.detectedLocation;
    if (loc) {
      if (loc.label === prevDetectedLabel) {
        return {
          ...item,
          suggestedLocationText: '',
          suggestedResolvedLocation: null,
        };
      }
      prevDetectedLabel = loc.label;
      detectedGroupCount += 1;
      return {
        ...item,
        suggestedLocationText: loc.label,
        suggestedResolvedLocation: loc,
      };
    }

    return {
      ...item,
      suggestedLocationText: '',
      suggestedResolvedLocation: null,
    };
  });

  const skippedCount = Math.max(0, inspected.length - selected.length);
  const summary =
    detectedGroupCount > 0
      ? `Picked ${selected.length} item${selected.length === 1 ? '' : 's'} across ${detectedGroupCount} detected Malaysian stop${detectedGroupCount === 1 ? '' : 's'} in chronological order.`
      : `Picked ${selected.length} item${selected.length === 1 ? '' : 's'} in chronological order. No Malaysian GPS tags were found, so you can enter locations below.`;

  return {
    selected,
    skippedCount,
    rejectedReasons,
    detectedGroupCount,
    summary,
  };
}
