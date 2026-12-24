export type MapScope = 'malaysia' | 'world';

export type MediaKind = 'image' | 'video';

export type TravellerType = 'selfie' | 'plane' | 'diamond' | 'dot';

export type MotionMode = 'smooth' | 'stop-motion';

export type RouteStyle = 'dashed' | 'dotted' | 'solid';

export type AspectRatioFormat = '4:3' | '9:16';

export type PlayerStatus = 'invalid' | 'ready' | 'playing' | 'paused' | 'finished';

export interface CatalogDestination {
  id: string;
  name: string;
  region: string;
  /** GeoJSON coordinate order: [longitude, latitude] */
  longitude: number;
  latitude: number;
  aliases: string[];
  isDefaultForRegion?: boolean;
}

export interface Location {
  id: string;
  label: string;
  region?: string;
  latitude: number;
  longitude: number;
  source: 'catalog' | 'coordinates';
  isRepresentativeCity?: boolean;
}

export interface MediaMetadata {
  gps?: { latitude: number; longitude: number };
  takenAt?: number;
  autoDetectedCity?: string;
}

export interface CustomImageAsset {
  image: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  previewUrl: string;
  fileName: string;
  isSample?: boolean;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  /** Decoded image bitmap/element for photos, or poster thumbnail for videos */
  image: ImageBitmap | HTMLImageElement;
  /** HTMLVideoElement for video playback & canvas frame drawing */
  videoElement?: HTMLVideoElement | null;
  /** Object URL for local video file (revoked on disposal) */
  objectUrl?: string | null;
  width: number;
  height: number;
  previewUrl: string;
  fileName: string;
  /** Video duration in seconds (0 for images) */
  duration: number;
  isSample?: boolean;
  /** Empty/whitespace string means inherit from preceding valid group; never copied */
  explicitLocationText: string;
  /** Nonempty unresolved input leaves this null (invalid) */
  resolvedLocation: Location | null;
  locationError: string | null;
  /** Optional short travel/date caption shown along the image during playback */
  note?: string;
  metadata?: MediaMetadata;
}

export interface DestinationGroup {
  /** First media item ID in this group */
  id: string;
  /** 0-based stop index */
  index: number;
  orderedMediaIds: string[];
  label: string;
  region?: string;
  latitude: number;
  longitude: number;
  location: Location;
}

export interface PresetTrackInfo {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  durationSeconds: number;
  /** Suggested pace (seconds per photo) synchronized to track beat */
  suggestedPace: number;
  socialUrl?: string;
  socialLabel?: string;
  mood: string;
}

export type AudioSelection =
  | { kind: 'none' }
  | { kind: 'preset'; trackId: string }
  | {
      kind: 'custom';
      fileName: string;
      objectUrl: string;
      buffer: AudioBuffer;
      duration: number;
    };

export interface JourneySettings {
  travellerType: TravellerType;
  selfie: CustomImageAsset | null;
  motion: MotionMode;
  openingPhoto: CustomImageAsset | null;
  landColor: string;
  waterColor: string;
  routeStyle: RouteStyle;
  routeColor: string;
  leftTitle: string;
  rightTitle: string;
  titleColor: string;
  backgroundColor: string;
  aspectRatio: AspectRatioFormat;
  /** Seconds per media item in montage reveal (0.12 - 2.0s; default 0.24s) */
  pace: number;
  audioSelection: AudioSelection;
  watermark: boolean;
}

export interface MediaAssignment {
  mediaId: string;
  groupId: string | null;
  groupIndex: number | null;
  isGroupStart: boolean;
  isInherited: boolean;
  resolvedLocation: Location | null;
  error: string | null;
}

export interface DerivedTripState {
  groups: DestinationGroup[];
  assignmentsByMediaId: Record<string, MediaAssignment>;
  errors: Array<{ mediaId: string; message: string }>;
  explicitStarterCount: number;
  playable: boolean;
  blockingReason: string | null;
}
