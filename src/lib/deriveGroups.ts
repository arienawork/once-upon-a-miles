import { MAX_GROUPS, MAX_PHOTOS, MIN_GROUPS } from './resolveLocation';
import type {
  DerivedTripState,
  DestinationGroup,
  Location,
  MediaAssignment,
  MediaItem,
} from '../types/trip';

function isSamePlace(a: Location, b: Location): boolean {
  if (a.id === b.id) return true;
  return (
    Math.abs(a.latitude - b.latitude) < 0.0005 &&
    Math.abs(a.longitude - b.longitude) < 0.0005
  );
}

export function countExplicitStarters(items: MediaItem[]): number {
  let count = 0;
  let prevResolved: Location | null = null;
  for (const item of items) {
    if (item.explicitLocationText.trim() !== '') {
      if (item.resolvedLocation && prevResolved && isSamePlace(prevResolved, item.resolvedLocation)) {
        continue;
      }
      count += 1;
      prevResolved = item.resolvedLocation;
    }
  }
  return count;
}

/**
 * Pure positional grouping engine.
 * - Blank location fields inherit the nearest preceding stop (stay at the same place).
 * - Choosing the exact same location consecutively also stays at the same stop/place.
 * - Choosing a different Malaysian district/city/state always starts a new stop at that exact location.
 */
export function deriveGroups(items: MediaItem[]): DerivedTripState {
  const groups: DestinationGroup[] = [];
  const assignmentsByMediaId: Record<string, MediaAssignment> = {};
  const errors: Array<{ mediaId: string; message: string }> = [];

  let current: DestinationGroup | null = null;
  let lastExplicitWasInvalid = false;
  let explicitStarterCount = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const hasExplicitText = item.explicitLocationText.trim() !== '';

    if (hasExplicitText) {
      if (item.resolvedLocation && !item.locationError) {
        // If consecutively set to the exact same location, stay at the same stop/place
        if (current !== null && isSamePlace(current.location, item.resolvedLocation)) {
          current.orderedMediaIds.push(item.id);
          assignmentsByMediaId[item.id] = {
            mediaId: item.id,
            groupId: current.id,
            groupIndex: current.index,
            isGroupStart: false,
            isInherited: true,
            resolvedLocation: current.location,
            error: null,
          };
          lastExplicitWasInvalid = false;
          continue;
        }

        // Different chosen location -> start a new stop at the exact chosen state/district
        explicitStarterCount += 1;
        current = {
          id: item.id,
          index: groups.length,
          orderedMediaIds: [item.id],
          label: item.resolvedLocation.label,
          region: item.resolvedLocation.region,
          latitude: item.resolvedLocation.latitude,
          longitude: item.resolvedLocation.longitude,
          location: item.resolvedLocation,
        };
        groups.push(current);
        assignmentsByMediaId[item.id] = {
          mediaId: item.id,
          groupId: current.id,
          groupIndex: current.index,
          isGroupStart: true,
          isInherited: false,
          resolvedLocation: current.location,
          error: null,
        };
        lastExplicitWasInvalid = false;
        continue;
      } else {
        explicitStarterCount += 1;
        current = null;
        lastExplicitWasInvalid = true;
        const msg =
          item.locationError || 'Resolve this location or clear the field to inherit.';
        errors.push({ mediaId: item.id, message: msg });
        assignmentsByMediaId[item.id] = {
          mediaId: item.id,
          groupId: null,
          groupIndex: null,
          isGroupStart: true,
          isInherited: false,
          resolvedLocation: null,
          error: msg,
        };
        continue;
      }
    }

    // Blank field -> inherit preceding stop
    if (current === null) {
      const msg =
        i === 0 || !lastExplicitWasInvalid
          ? 'Enter a destination for the first item.'
          : 'Waiting on the unresolved location above.';
      errors.push({ mediaId: item.id, message: msg });
      assignmentsByMediaId[item.id] = {
        mediaId: item.id,
        groupId: null,
        groupIndex: null,
        isGroupStart: false,
        isInherited: false,
        resolvedLocation: null,
        error: msg,
      };
    } else {
      current.orderedMediaIds.push(item.id);
      assignmentsByMediaId[item.id] = {
        mediaId: item.id,
        groupId: current.id,
        groupIndex: current.index,
        isGroupStart: false,
        isInherited: true,
        resolvedLocation: current.location,
        error: null,
      };
    }
  }

  let blockingReason: string | null = null;
  if (items.length === 0) {
    blockingReason = 'Add photos or videos and assign at least 2 Malaysian destinations.';
  } else if (items.length > MAX_PHOTOS) {
    blockingReason = `Maximum of ${MAX_PHOTOS} media items allowed.`;
  } else if (errors.length > 0) {
    blockingReason = errors[0].message;
  } else if (groups.length < MIN_GROUPS) {
    blockingReason = `Add at least ${MIN_GROUPS} destination stops (${groups.length}/${MIN_GROUPS}).`;
  } else if (groups.length > MAX_GROUPS) {
    blockingReason = `Maximum of ${MAX_GROUPS} destination stops allowed.`;
  }

  const playable =
    blockingReason === null &&
    groups.length >= MIN_GROUPS &&
    groups.length <= MAX_GROUPS;

  return {
    groups,
    assignmentsByMediaId,
    errors,
    explicitStarterCount,
    playable,
    blockingReason,
  };
}
