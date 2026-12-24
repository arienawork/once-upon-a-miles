import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection, Geometry } from 'geojson';
import { AlertCircle, Globe, HelpCircle, Loader2, MapPin, RotateCcw, Undo2, X } from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { HomePage } from './components/HomePage';
import { InstructionsModal } from './components/InstructionsModal';
import { JourneyPreview, type PreviewTimelineSync } from './components/JourneyPreview';
import { TeardropPin } from './components/MapSketches';
import { PhotoGrid } from './components/PhotoGrid';
import { PlaybackControls } from './components/PlaybackControls';
import { SettingsPanel } from './components/SettingsPanel';
import { resolveGpsInMalaysia } from './lib/autoSelectMedia';
import { deriveGroups } from './lib/deriveGroups';
import {
  decodeImageAsset,
  decodeUploadedMedia,
  disposeCustomImage,
  disposeMediaAsset,
  disposeUnreferencedMedia,
  ImageValidationError,
} from './lib/imageProcessing';
import {
  createMalaysiaMapModel,
  createWorldMapModel,
  type MalaysiaMapModel,
} from './lib/mapProjection';
import {
  MAX_GROUPS,
  MAX_PHOTOS,
  resolveCommittedLocation,
} from './lib/resolveLocation';
import {
  detectExportCapabilities,
  exportJourneyMp4,
  exportJourneyWebmFallback,
  sanitizeVideoFilename,
  triggerBlobDownload,
  type ExportCapabilities,
  type VideoExportProgress,
} from './lib/videoExport';
import type {
  CatalogDestination,
  JourneySettings,
  Location,
  MapScope,
  MediaItem,
  PlayerStatus,
} from './types/trip';

let nextMediaSeq = 1;
function createMediaId(): string {
  return `media-${nextMediaSeq++}`;
}

function getInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createDefaultSettings(): JourneySettings {
  const year = new Date().getFullYear();
  return {
    travellerType: 'plane',
    selfie: null,
    motion: 'smooth',
    openingPhoto: null,
    landColor: '#F2A2D4',
    waterColor: '#E9F5FB',
    routeStyle: 'dashed',
    routeColor: '#4A3B8F',
    leftTitle: `my ${year}`,
    rightTitle: 'travel map',
    titleColor: '#4A3B8F',
    backgroundColor: '#FCFBF7',
    aspectRatio: '4:3',
    pace: 0.24,
    audioSelection: { kind: 'preset', trackId: 'coastal-breeze' },
    watermark: true,
  };
}

interface UndoSnapshot {
  items: MediaItem[];
  label: string;
}

export function App() {
  const [activeView, setActiveView] = useState<'home' | 'editor'>(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#editor')) {
      return 'editor';
    }
    return 'home';
  });
  const [mapScope, setMapScope] = useState<MapScope>(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#editor-world') {
      return 'world';
    }
    return 'malaysia';
  });
  const [instructionsOpen, setInstructionsOpen] = useState(false);

  const [malaysiaMapModel, setMalaysiaMapModel] = useState<MalaysiaMapModel | null>(null);
  const [worldMapModel, setWorldMapModel] = useState<MalaysiaMapModel | null>(null);
  const [malaysiaCatalog, setMalaysiaCatalog] = useState<CatalogDestination[]>([]);
  const [worldCatalog, setWorldCatalog] = useState<CatalogDestination[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);

  const mapModel = mapScope === 'world' ? worldMapModel : malaysiaMapModel;
  const catalog = mapScope === 'world' ? worldCatalog : malaysiaCatalog;

  const [items, setItems] = useState<MediaItem[]>([]);
  const [settings, setSettings] = useState<JourneySettings>(createDefaultSettings);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const [status, setStatus] = useState<PlayerStatus>('invalid');
  const [reducedMotion, setReducedMotion] = useState<boolean>(getInitialReducedMotion);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(true);

  const [timelineSync, setTimelineSync] = useState<PreviewTimelineSync>({
    elapsed: 0,
    totalDuration: 0,
    phase: 'opening',
    currentGroupIndex: 0,
  });
  const [seekCommand, setSeekCommand] = useState<{ seq: number; time: number } | null>(null);
  const seekSeqRef = useRef(1);

  const [isUploading, setIsUploading] = useState(false);

  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  const [groupAnnouncement, setGroupAnnouncement] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [muteConfirm, setMuteConfirm] = useState<
    'preview' | 'no-music' | 'export-mp4' | 'export-webm' | null
  >(null);

  // Export states
  const [exportCaps, setExportCaps] = useState<ExportCapabilities | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<VideoExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const sessionGenRef = useRef(1);
  const replaceTokensRef = useRef<Record<string, number>>({});
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const undoRef = useRef(undoSnapshot);
  undoRef.current = undoSnapshot;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Boot: load Malaysia ADM1 + surrounding land + districts AND World countries GeoJSON + country list
  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/data/malaysia-adm1.geojson').then((r) => {
        if (!r.ok) throw new Error(`Map HTTP ${r.status}`);
        return r.json() as Promise<FeatureCollection<Geometry, Record<string, unknown>>>;
      }),
      fetch('/data/surrounding-sea.geojson')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/data/destinations.json').then((r) => {
        if (!r.ok) throw new Error(`Catalog HTTP ${r.status}`);
        return r.json() as Promise<CatalogDestination[]>;
      }),
      fetch('/data/world-countries.geojson').then((r) => {
        if (!r.ok) throw new Error(`World Map HTTP ${r.status}`);
        return r.json() as Promise<FeatureCollection<Geometry, Record<string, unknown>>>;
      }),
      fetch('/data/world-destinations.json').then((r) => {
        if (!r.ok) throw new Error(`World Catalog HTTP ${r.status}`);
        return r.json() as Promise<CatalogDestination[]>;
      }),
    ])
      .then(([mysGeo, surrGeo, destinations, worldGeo, worldDestinations]) => {
        if (!active) return;
        setMalaysiaMapModel(
          createMalaysiaMapModel(
            mysGeo,
            surrGeo as FeatureCollection<Geometry, Record<string, unknown>> | null,
          ),
        );
        setMalaysiaCatalog(destinations);
        setWorldMapModel(createWorldMapModel(worldGeo));
        setWorldCatalog(worldDestinations);
      })
      .catch(() => {
        if (!active) return;
        setBootError('Unable to load bundled map data. Please reload the page.');
      });

    return () => {
      active = false;
    };
  }, []);

  // Detect browser MP4 / WebM export capabilities whenever format changes
  useEffect(() => {
    let active = true;
    void detectExportCapabilities(settings.aspectRatio).then((caps) => {
      if (active) setExportCaps(caps);
    });
    return () => {
      active = false;
    };
  }, [settings.aspectRatio]);

  // Dispose all media, custom images, and custom audio on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      const all = [
        ...itemsRef.current,
        ...(undoRef.current ? undoRef.current.items : []),
      ];
      disposeUnreferencedMedia(all, []);
      disposeCustomImage(settingsRef.current.selfie);
      disposeCustomImage(settingsRef.current.openingPhoto);
      if (settingsRef.current.audioSelection.kind === 'custom') {
        URL.revokeObjectURL(settingsRef.current.audioSelection.objectUrl);
      }
    };
  }, []);

  const derived = useMemo(() => deriveGroups(items), [items]);
  const mediaById = useMemo<Record<string, MediaItem>>(
    () => Object.fromEntries(items.map((it) => [it.id, it])),
    [items],
  );

  const hasUserContent = useMemo(
    () =>
      items.length > 0 ||
      Boolean(settings.selfie) ||
      Boolean(settings.openingPhoto) ||
      settings.audioSelection.kind === 'custom',
    [items.length, settings.selfie, settings.openingPhoto, settings.audioSelection],
  );

  // Warn before browser refresh/navigation when user has uploaded personal media
  useEffect(() => {
    if (!hasUserContent) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUserContent]);

  useEffect(() => {
    setStatus((prev) => {
      if (!derived.playable) return 'invalid';
      if (prev === 'invalid') return 'ready';
      return prev;
    });
  }, [derived.playable]);

  const commitItemsChange = useCallback(
    (
      nextItems: MediaItem[],
      options?: { recordUndoLabel?: string; announcement?: string; clearUndo?: boolean },
    ) => {
      const prevItems = itemsRef.current;
      const prevUndo = undoRef.current;

      setItems(nextItems);

      if (options?.clearUndo) {
        if (prevUndo) disposeUnreferencedMedia(prevUndo.items, nextItems);
        disposeUnreferencedMedia(prevItems, nextItems);
        setUndoSnapshot(null);
      } else if (options?.recordUndoLabel) {
        if (prevUndo) {
          disposeUnreferencedMedia(prevUndo.items, [...prevItems, ...nextItems]);
        }
        setUndoSnapshot({ items: prevItems, label: options.recordUndoLabel });
      } else {
        const retained = [...nextItems, ...(prevUndo ? prevUndo.items : [])];
        disposeUnreferencedMedia(prevItems, retained);
      }

      const nextDerived = deriveGroups(nextItems);
      setStatus(nextDerived.playable ? 'ready' : 'invalid');
      seekSeqRef.current += 1;
      setSeekCommand({ seq: seekSeqRef.current, time: 0 });
      setExportError(null);

      if (options?.announcement) {
        setGroupAnnouncement(options.announcement);
      }
    },
    [],
  );

  // Batch upload photos/videos with local EXIF GPS detection & consecutive same-city grouping
  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;

      const gen = sessionGenRef.current;
      setIsUploading(true);
      setUploadErrors([]);
      setEditorNotice(null);

      const baseItems = itemsRef.current;

      const remainingSlots = Math.max(0, MAX_PHOTOS - baseItems.length);
      const errors: string[] = [];

      if (remainingSlots === 0) {
        setUploadErrors([
          `Limit of ${MAX_PHOTOS} media items reached. Remove an item to add more.`,
        ]);
        setIsUploading(false);
        return;
      }

      const toProcess = incoming.slice(0, remainingSlots);
      if (incoming.length > remainingSlots) {
        errors.push(
          `${incoming.length - remainingSlots} extra file(s) skipped — maximum is ${MAX_PHOTOS} items.`,
        );
      }

      // Track last active location label so consecutive GPS-tagged files from the same city inherit automatically!
      const baseDerived = deriveGroups(baseItems);
      let explicitCount = baseDerived.explicitStarterCount;
      let prevDetectedLabel: string | null =
        baseDerived.groups[baseDerived.groups.length - 1]?.label ?? null;

      const addedItems: MediaItem[] = [];
      for (const file of toProcess) {
        try {
          const decoded = await decodeUploadedMedia(file);
          if (sessionGenRef.current !== gen) {
            disposeMediaAsset(decoded);
            return;
          }

          const gpsLoc = resolveGpsInMalaysia(decoded.metadata?.gps, catalog, mapModel);
          let explicitLocationText = '';
          let resolvedLocation: Location | null = null;

          if (gpsLoc) {
            if (gpsLoc.label !== prevDetectedLabel && explicitCount < MAX_GROUPS) {
              explicitLocationText = gpsLoc.label;
              resolvedLocation = gpsLoc;
              explicitCount += 1;
              prevDetectedLabel = gpsLoc.label;
            }
            // Same city as preceding stop -> leave blank so it inherits cleanly!
          }

          addedItems.push({
            id: createMediaId(),
            kind: decoded.kind,
            image: decoded.image,
            videoElement: decoded.videoElement ?? null,
            objectUrl: decoded.objectUrl ?? null,
            width: decoded.width,
            height: decoded.height,
            previewUrl: decoded.previewUrl,
            fileName: decoded.fileName,
            duration: decoded.duration,
            isSample: false,
            explicitLocationText,
            resolvedLocation,
            locationError: null,
            metadata: {
              ...decoded.metadata,
              autoDetectedCity: gpsLoc?.label,
            },
          });
        } catch (err) {
          errors.push(
            err instanceof ImageValidationError
              ? err.message
              : `${file.name}: Unable to decode media file.`,
          );
        }
      }

      if (sessionGenRef.current !== gen) {
        for (const it of addedItems) disposeMediaAsset(it);
        return;
      }

      if (addedItems.length > 0) {
        commitItemsChange([...baseItems, ...addedItems], {
          recordUndoLabel: `adding ${addedItems.length} item${addedItems.length === 1 ? '' : 's'}`,
          announcement: `Added ${addedItems.length} media item${addedItems.length === 1 ? '' : 's'}.`,
        });
      }

      if (errors.length > 0) setUploadErrors(errors);
      setIsUploading(false);
    },
    [catalog, mapModel, mapScope, commitItemsChange],
  );

  // Replace individual media item while preserving location & order
  const handleReplaceMedia = useCallback(
    async (mediaId: string, file: File) => {
      const gen = sessionGenRef.current;
      const token = (replaceTokensRef.current[mediaId] ?? 0) + 1;
      replaceTokensRef.current[mediaId] = token;
      setUploadErrors([]);
      setEditorNotice(null);

      try {
        const decoded = await decodeUploadedMedia(file);
        const exists = itemsRef.current.some((it) => it.id === mediaId);
        if (
          sessionGenRef.current !== gen ||
          replaceTokensRef.current[mediaId] !== token ||
          !exists
        ) {
          disposeMediaAsset(decoded);
          return;
        }

        const nextItems = itemsRef.current.map((it) =>
          it.id === mediaId
            ? {
                ...it,
                kind: decoded.kind,
                image: decoded.image,
                videoElement: decoded.videoElement ?? null,
                objectUrl: decoded.objectUrl ?? null,
                width: decoded.width,
                height: decoded.height,
                previewUrl: decoded.previewUrl,
                fileName: decoded.fileName,
                duration: decoded.duration,
                isSample: false,
                metadata: decoded.metadata,
              }
            : it,
        );

        commitItemsChange(nextItems, {
          recordUndoLabel: 'replacing media',
          announcement: 'Media replaced. Location and position preserved.',
        });
      } catch (err) {
        if (replaceTokensRef.current[mediaId] !== token) return;
        setUploadErrors([
          err instanceof ImageValidationError
            ? err.message
            : `${file.name}: Could not decode replacement. Existing item kept.`,
        ]);
      }
    },
    [commitItemsChange],
  );

  // Commit typed location text
  const handleCommitLocationText = useCallback(
    (mediaId: string, rawText: string) => {
      setEditorNotice(null);
      const cur = itemsRef.current;
      const target = cur.find((it) => it.id === mediaId);
      if (!target) return;

      const trimmed = rawText.trim();
      const resolution = resolveCommittedLocation(rawText, catalog, mapModel, mapScope);
      const nextItems = cur.map((it) => {
        if (it.id !== mediaId) return it;
        if (resolution.status === 'empty') {
          return {
            ...it,
            explicitLocationText: '',
            resolvedLocation: null,
            locationError: null,
          };
        }
        if (resolution.status === 'resolved' && resolution.location) {
          return {
            ...it,
            explicitLocationText: resolution.normalizedInput ?? trimmed,
            resolvedLocation: resolution.location,
            locationError: null,
          };
        }
        return {
          ...it,
          explicitLocationText: trimmed,
          resolvedLocation: null,
          locationError: resolution.error ?? 'Resolve location.',
        };
      });

      const nextDerived = deriveGroups(nextItems);
      commitItemsChange(nextItems, {
        recordUndoLabel: 'changing location',
        announcement:
          resolution.status === 'resolved' && resolution.location
            ? `Location set to ${resolution.location.label}. ${nextDerived.groups.length} stops active.`
            : resolution.status === 'empty'
              ? 'Location cleared. Item inherits preceding stop.'
              : 'Location could not be resolved.',
      });
    },
    [catalog, mapModel, mapScope, commitItemsChange],
  );

  const handleSelectLocation = useCallback(
    (mediaId: string, location: Location, inputText: string) => {
      setEditorNotice(null);
      const cur = itemsRef.current;
      const target = cur.find((it) => it.id === mediaId);
      if (!target) return;

      const nextItems = cur.map((it) =>
        it.id === mediaId
          ? {
              ...it,
              explicitLocationText: inputText,
              resolvedLocation: location,
              locationError: null,
            }
          : it,
      );

      const nextDerived = deriveGroups(nextItems);
      commitItemsChange(nextItems, {
        recordUndoLabel: 'selecting destination',
        announcement: `Selected ${location.label}. ${nextDerived.groups.length} stops active.`,
      });
    },
    [commitItemsChange],
  );

  const handleReorderMedia = useCallback(
    (fromIndex: number, toIndex: number) => {
      setEditorNotice(null);
      const cur = itemsRef.current;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= cur.length ||
        toIndex >= cur.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const nextItems = [...cur];
      const [moved] = nextItems.splice(fromIndex, 1);
      nextItems.splice(toIndex, 0, moved);

      const nextDerived = deriveGroups(nextItems);
      commitItemsChange(nextItems, {
        recordUndoLabel: 'reordering items',
        announcement: `Moved item to position ${toIndex + 1}. ${nextDerived.groups.length} valid stops.`,
      });
    },
    [commitItemsChange],
  );

  const handleDeleteMedia = useCallback(
    (mediaId: string) => {
      setEditorNotice(null);
      const nextItems = itemsRef.current.filter((it) => it.id !== mediaId);
      const nextDerived = deriveGroups(nextItems);
      commitItemsChange(nextItems, {
        recordUndoLabel: 'removing item',
        announcement: `Removed item. ${nextDerived.groups.length} valid stops.`,
      });
    },
    [commitItemsChange],
  );

  const handleUpdateNote = useCallback((mediaId: string, note: string) => {
    setItems((prev) => prev.map((it) => (it.id === mediaId ? { ...it, note } : it)));
  }, []);

  const handleUndo = useCallback(() => {
    const snap = undoRef.current;
    if (!snap) return;
    setEditorNotice(null);
    const undone = itemsRef.current;
    setItems(snap.items);
    setUndoSnapshot(null);
    disposeUnreferencedMedia(undone, snap.items);

    const nextDerived = deriveGroups(snap.items);
    setStatus(nextDerived.playable ? 'ready' : 'invalid');
    seekSeqRef.current += 1;
    setSeekCommand({ seq: seekSeqRef.current, time: 0 });
    setGroupAnnouncement(`Undid ${snap.label}.`);
  }, []);

  // Settings handlers
  const handleUpdateSettings = useCallback((patch: Partial<JourneySettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUploadSelfie = useCallback(async (file: File) => {
    setEditorNotice(null);
    try {
      const asset = await decodeImageAsset(file);
      setSettings((prev) => {
        disposeCustomImage(prev.selfie);
        return { ...prev, selfie: asset, travellerType: 'selfie' };
      });
    } catch (err) {
      setEditorNotice(err instanceof Error ? err.message : 'Unable to decode selfie image.');
    }
  }, []);

  const handleUploadOpeningPhoto = useCallback(async (file: File) => {
    setEditorNotice(null);
    try {
      const asset = await decodeImageAsset(file);
      setSettings((prev) => {
        disposeCustomImage(prev.openingPhoto);
        return { ...prev, openingPhoto: asset };
      });
    } catch (err) {
      setEditorNotice(err instanceof Error ? err.message : 'Unable to decode opening photo.');
    }
  }, []);

  const handleRemoveOpeningPhoto = useCallback(() => {
    setSettings((prev) => {
      disposeCustomImage(prev.openingPhoto);
      return { ...prev, openingPhoto: null };
    });
  }, []);

  // Reset clears everything cleanly and frees resources
  const executeReset = useCallback(() => {
    setResetConfirmOpen(false);
    exportAbortRef.current?.abort();
    sessionGenRef.current += 1;
    const allOld = [
      ...itemsRef.current,
      ...(undoRef.current ? undoRef.current.items : []),
    ];
    disposeUnreferencedMedia(allOld, []);

    setSettings((prev) => {
      disposeCustomImage(prev.selfie);
      disposeCustomImage(prev.openingPhoto);
      if (prev.audioSelection.kind === 'custom') {
        URL.revokeObjectURL(prev.audioSelection.objectUrl);
      }
      return createDefaultSettings();
    });

    setItems([]);
    setUndoSnapshot(null);
    setUploadErrors([]);
    setEditorNotice(null);
    setExportError(null);
    setStatus('invalid');
    seekSeqRef.current += 1;
    setSeekCommand({ seq: seekSeqRef.current, time: 0 });
    setGroupAnnouncement('Journey reset. All media released from memory.');
  }, []);

  // Playback handlers
  const handlePlayPause = useCallback(() => {
    if (!derived.playable) return;
    setStatus((prev) => {
      if (prev === 'playing') return 'paused';
      if (prev === 'finished') {
        seekSeqRef.current += 1;
        setSeekCommand({ seq: seekSeqRef.current, time: 0 });
        return 'playing';
      }
      return 'playing';
    });
  }, [derived.playable]);

  const handleSeek = useCallback(
    (seconds: number) => {
      if (!derived.playable) return;
      seekSeqRef.current += 1;
      setSeekCommand({ seq: seekSeqRef.current, time: seconds });
      setStatus((prev) => (prev === 'ready' || prev === 'finished' ? 'paused' : prev));
    },
    [derived.playable],
  );

  // Video Export (MP4 via WebCodecs + mp4-muxer, or explicit WebM fallback)
  const executeMp4Export = useCallback(
    async (forceSilent = false) => {
      if (!mapModel || !derived.playable || isExporting) return;
      setStatus((prev) => (prev === 'playing' ? 'paused' : prev));
      setIsExporting(true);
      setExportError(null);
      setExportProgress({ percent: 0, stage: 'Starting MP4 export…' });

      const controller = new AbortController();
      exportAbortRef.current = controller;

      try {
        const exportSettings = forceSilent
          ? { ...settingsRef.current, audioSelection: { kind: 'none' as const } }
          : settingsRef.current;
        const result = await exportJourneyMp4({
          mapModel,
          settings: exportSettings,
          groups: derived.groups,
          mediaById,
          reducedMotion,
          signal: controller.signal,
          onProgress: setExportProgress,
        });

        const filename = sanitizeVideoFilename(
          settingsRef.current.leftTitle,
          settingsRef.current.rightTitle,
          'mp4',
        );
        triggerBlobDownload(result.blob, filename);
        setGroupAnnouncement(
          `Exported ${result.width} by ${result.height} MP4 video (${result.durationSeconds.toFixed(1)} seconds).`,
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setExportError(null);
        } else {
          setExportError(
            err instanceof Error
              ? err.message
              : 'MP4 export failed in this browser. Try WebM fallback or another supported browser.',
          );
        }
      } finally {
        setIsExporting(false);
        setExportProgress(null);
        exportAbortRef.current = null;
      }
    },
    [mapModel, derived.playable, derived.groups, mediaById, reducedMotion, isExporting],
  );

  const handleStartMp4Export = useCallback(() => {
    if (!mapModel || !derived.playable || isExporting) return;
    if (settingsRef.current.audioSelection.kind === 'none' || isMuted) {
      setMuteConfirm('export-mp4');
      return;
    }
    void executeMp4Export(false);
  }, [mapModel, derived.playable, isExporting, isMuted, executeMp4Export]);

  const executeWebmExport = useCallback(
    async (forceSilent = false) => {
      if (!mapModel || !derived.playable || isExporting || !exportCaps?.webmMimeType) return;
      setStatus((prev) => (prev === 'playing' ? 'paused' : prev));
      setIsExporting(true);
      setExportError(null);
      setExportProgress({ percent: 0, stage: 'Starting WebM fallback export…' });

      const controller = new AbortController();
      exportAbortRef.current = controller;

      try {
        const exportSettings = forceSilent
          ? { ...settingsRef.current, audioSelection: { kind: 'none' as const } }
          : settingsRef.current;
        const result = await exportJourneyWebmFallback({
          mapModel,
          settings: exportSettings,
          groups: derived.groups,
          mediaById,
          reducedMotion,
          mimeType: exportCaps.webmMimeType,
          signal: controller.signal,
          onProgress: setExportProgress,
        });

        const filename = sanitizeVideoFilename(
          settingsRef.current.leftTitle,
          settingsRef.current.rightTitle,
          'webm',
        );
        triggerBlobDownload(result.blob, filename);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setExportError(null);
        } else {
          setExportError(err instanceof Error ? err.message : 'WebM export failed.');
        }
      } finally {
        setIsExporting(false);
        setExportProgress(null);
        exportAbortRef.current = null;
      }
    },
    [mapModel, derived.playable, derived.groups, mediaById, reducedMotion, isExporting, exportCaps],
  );

  const handleStartWebmExport = useCallback(() => {
    if (!mapModel || !derived.playable || isExporting || !exportCaps?.webmMimeType) return;
    if (settingsRef.current.audioSelection.kind === 'none' || isMuted) {
      setMuteConfirm('export-webm');
      return;
    }
    void executeWebmExport(false);
  }, [mapModel, derived.playable, isExporting, exportCaps, isMuted, executeWebmExport]);

  const handleToggleMuteWithConfirm = useCallback(() => {
    if (settingsRef.current.audioSelection.kind === 'none') {
      setIsMuted((prev) => !prev);
      return;
    }
    if (!isMuted) {
      setMuteConfirm('preview');
      return;
    }
    setIsMuted(false);
  }, [isMuted]);

  const handleRequestNoMusic = useCallback(() => {
    if (settingsRef.current.audioSelection.kind === 'none') return;
    setMuteConfirm('no-music');
  }, []);

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const handleSelectMapScope = useCallback(
    (nextScope: MapScope) => {
      if (nextScope === mapScope) return;
      setStatus((prev) => (prev === 'playing' ? 'paused' : prev));
      setMapScope(nextScope);
      setEditorNotice(null);
      setExportError(null);

      // Keep uploaded photos/videos, but clear incompatible locations from the previous map scope
      if (itemsRef.current.length > 0) {
        const cleared = itemsRef.current.map((it) => ({
          ...it,
          explicitLocationText: '',
          resolvedLocation: null,
          locationError: null,
        }));
        commitItemsChange(cleared, {
          clearUndo: true,
          announcement:
            nextScope === 'world'
              ? 'Switched to Worldwide map. Choose country names for your items.'
              : 'Switched to Malaysia map. Choose Malaysian districts for your items.',
        });
      }
      if (typeof window !== 'undefined' && activeView === 'editor') {
        window.history.replaceState(
          null,
          '',
          nextScope === 'world' ? '#editor-world' : '#editor',
        );
      }
    },
    [mapScope, activeView, commitItemsChange],
  );

  const navigateToEditor = useCallback(
    (scope: MapScope) => {
      if (scope !== mapScope) {
        handleSelectMapScope(scope);
      }
      setActiveView('editor');
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', scope === 'world' ? '#editor-world' : '#editor');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [mapScope, handleSelectMapScope],
  );

  const navigateToHome = useCallback(() => {
    setStatus((prev) => (prev === 'playing' ? 'paused' : prev));
    setActiveView('home');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '#home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#F1EFEA] text-[#2E2360] lg:h-[100dvh] lg:overflow-hidden">
      {/* Illustrated Folded-Map Header Bar */}
      <header className="z-30 shrink-0 border-b-2 border-[#4A3B8F] bg-[#FCFBF7]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-1.5 px-3 py-2 sm:gap-2 sm:px-6">
          <div className="flex min-w-0 items-center">
            <button
              type="button"
              onClick={navigateToHome}
              className="group inline-flex items-center gap-1.5 text-left sm:gap-2"
            >
              <TeardropPin number="M" className="h-6 w-5 shrink-0 transition-transform group-hover:-rotate-6" />
              <span className="truncate text-sm font-extrabold tracking-tight text-[#4A3B8F] sm:text-lg">
                Once Upon a Miles
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {activeView === 'editor' && (
              <>
                {/* Compact Malaysia / Worldwide scope toggle inside Editor */}
                <div
                  role="group"
                  aria-label="Map mode"
                  className="inline-flex items-center rounded-full border-2 border-[#4A3B8F] bg-white p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectMapScope('malaysia')}
                    aria-pressed={mapScope === 'malaysia'}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold transition sm:px-2.5 sm:text-[11px] ${
                      mapScope === 'malaysia'
                        ? 'bg-[#4A3B8F] text-white'
                        : 'text-[#4A3B8F] hover:bg-[#FCE6F4]'
                    }`}
                  >
                    <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Malaysia</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectMapScope('world')}
                    aria-pressed={mapScope === 'world'}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold transition sm:px-2.5 sm:text-[11px] ${
                      mapScope === 'world'
                        ? 'bg-[#4A3B8F] text-white'
                        : 'text-[#4A3B8F] hover:bg-[#E6F5FC]'
                    }`}
                  >
                    <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>World</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setReducedMotion((prev) => !prev)}
                  aria-pressed={reducedMotion}
                  className={`min-h-[34px] rounded-full border-2 border-[#4A3B8F] px-2.5 py-0.5 text-[11px] font-bold transition sm:px-3 sm:text-xs ${
                    reducedMotion
                      ? 'bg-[#4A3B8F] text-white'
                      : 'bg-white text-[#4A3B8F] hover:bg-[#E6F5FC]'
                  }`}
                >
                  <span className="hidden sm:inline">Reduced Motion</span>
                  <span className="sm:hidden">Motion</span>
                  {reducedMotion ? ': ON' : ''}
                </button>

                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(true)}
                  disabled={items.length === 0 && !hasUserContent}
                  aria-label="Reset journey"
                  className="map-btn-secondary inline-flex min-h-[34px] items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold sm:px-3 sm:text-xs disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden min-[400px]:inline">Reset</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setInstructionsOpen(true)}
              className="map-btn-secondary inline-flex min-h-[34px] items-center gap-1 px-2.5 py-0.5 text-xs font-bold sm:gap-1.5 sm:px-3.5 sm:text-sm"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Manual</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main View: Full-Screen Illustrated Map Homepage OR Split Editor (Left Fixed, Right Scrolls) */}
      {activeView === 'home' ? (
        <HomePage
          hasExistingSession={hasUserContent}
          activeScope={mapScope}
          onStartEditor={navigateToEditor}
        />
      ) : bootError ? (
        <main className="mx-auto max-w-md px-4 py-16 text-center">
          <div className="map-card p-6">
            <AlertCircle className="mx-auto h-7 w-7 text-[#4A3B8F]" aria-hidden="true" />
            <p className="mt-3 text-xs font-semibold text-[#2E2360]">{bootError}</p>
          </div>
        </main>
      ) : !mapModel ? (
        <main className="flex flex-1 items-center justify-center px-4 py-20 text-sm font-bold text-[#4A3B8F]">
          <div className="map-card inline-flex items-center px-5 py-3">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#4A3B8F]" aria-hidden="true" />
            <span>Unfolding {mapScope === 'world' ? 'World' : 'Malaysia'} Map…</span>
          </div>
        </main>
      ) : (
        <main className="flex flex-1 flex-col lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] lg:overflow-hidden">
          {/* LEFT SIDE STAYS FIXED: Illustrated Folded-Map Preview Stage + Playback Bar + Route Strip */}
          <section
            aria-label="Journey Preview"
            className="map-folded-paper relative flex flex-col items-center justify-center border-b-2 border-[#4A3B8F] px-3 py-3 sm:px-6 lg:h-full lg:overflow-hidden lg:border-b-0 lg:border-r-2 lg:py-3"
          >
            {/* Subtle decorative pink geometric corner & dashed doodle behind preview */}
            <svg
              viewBox="0 0 600 500"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
              aria-hidden="true"
            >
              <polygon points="0,350 165,445 0,500" fill="#F2A2D4" opacity="0.55" />
              <polygon points="480,0 600,0 600,115" fill="#E6F5FC" opacity="0.9" />
              <path
                d="M18,52 C85,22 140,72 195,38"
                fill="none"
                stroke="#4A3B8F"
                strokeWidth="2"
                strokeDasharray="6 6"
                opacity="0.35"
              />
            </svg>

            <div className="relative z-10 mx-auto flex w-full max-w-[660px] flex-col items-center">
              <div
                className={
                  settings.aspectRatio === '9:16'
                    ? 'w-full max-w-[480px]'
                    : 'map-editor-stage-landscape'
                }
              >
                <JourneyPreview
                  mapModel={mapModel}
                  settings={settings}
                  groups={derived.groups}
                  mediaById={mediaById}
                  playable={derived.playable}
                  blockingReason={derived.blockingReason}
                  status={status}
                  reducedMotion={reducedMotion}
                  isMuted={isMuted}
                  loopEnabled={loopEnabled}
                  seekCommand={seekCommand}
                  onTimelineSync={setTimelineSync}
                  onFinished={() => setStatus('finished')}
                  onAutoPauseHiddenTab={() => setStatus('paused')}
                />

                <PlaybackControls
                  status={status}
                  playable={derived.playable}
                  elapsed={timelineSync.elapsed}
                  totalDuration={timelineSync.totalDuration}
                  isMuted={isMuted}
                  loopEnabled={loopEnabled}
                  hasAudioTrack={settings.audioSelection.kind !== 'none'}
                  onPlayPause={handlePlayPause}
                  onSeek={handleSeek}
                  onToggleMute={handleToggleMuteWithConfirm}
                  onToggleLoop={() => setLoopEnabled((prev) => !prev)}
                />
              </div>

              {/* Ordered textual route summary */}
              {derived.groups.length > 0 && (
                <section
                  aria-label="Route summary"
                  className="map-card mt-2.5 w-full max-w-[640px] px-3.5 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="map-ribbon px-3 py-0.5 text-[10px] font-extrabold tracking-wider uppercase">
                        ROUTE · {derived.groups.length}{' '}
                        {derived.groups.length === 1 ? 'STOP' : 'STOPS'}
                      </span>
                    </div>
                    <span className="rounded-full border border-[#6EC3E8] bg-[#E6F5FC] px-2 py-0.5 text-[10px] font-bold text-[#4A3B8F]">
                      {settings.aspectRatio}
                    </span>
                  </div>
                  <ol className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-[#2E2360]">
                    {derived.groups.map((grp, idx) => {
                      const isCurrent =
                        (status === 'playing' || status === 'paused') &&
                        timelineSync.phase !== 'opening' &&
                        timelineSync.phase !== 'outro' &&
                        timelineSync.currentGroupIndex === idx;
                      return (
                        <li key={grp.id} className="inline-flex items-center gap-1">
                          <span
                            className={`inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold ${
                              isCurrent
                                ? 'bg-[#F2A2D4] text-[#2E2360] ring-2 ring-[#4A3B8F]'
                                : 'bg-[#6EC3E8] text-white'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className={isCurrent ? 'font-extrabold text-[#4A3B8F] underline' : ''}>
                            {grp.label}
                          </span>
                          <span className="text-[#6C638F]">({grp.orderedMediaIds.length})</span>
                          {idx < derived.groups.length - 1 && (
                            <span className="font-bold text-[#4A3B8F]/60" aria-hidden="true">
                              →
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </section>
              )}
            </div>
          </section>

          {/* RIGHT SIDE ONLY SCROLLS: Illustrated Map Sketchbook Editor Controls */}
          <section
            aria-label="Media and Settings Editor"
            className="map-scroll bg-[#F1EFEA] px-3 py-3.5 sm:px-5 sm:py-4 lg:h-full lg:overflow-y-auto"
          >
            <div className="map-card mx-auto max-w-2xl space-y-4 p-3.5 sm:p-5">
              {/* Media Section Header + Counters + Undo */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-[#4A3B8F]/25 pb-3">
                <div>
                  <h2 className="text-xl font-extrabold leading-none text-[#4A3B8F]">
                    Photos &amp; Videos
                  </h2>
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold tabular-nums">
                    <span className="rounded-full bg-[#F2A2D4] px-2.5 py-0.5 text-[#2E2360]">
                      {derived.groups.length} {derived.groups.length === 1 ? 'stop' : 'stops'}
                    </span>
                    <span className="rounded-full bg-[#E6F5FC] px-2.5 py-0.5 text-[#4A3B8F]">
                      {items.length} / {MAX_PHOTOS} max
                    </span>
                  </p>
                </div>

                {undoSnapshot && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleUndo}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full border-2 border-[#4A3B8F] bg-[#E7F6EA] px-3 py-1 text-xs font-bold text-[#2E2360] hover:bg-[#6AB87A] hover:text-white"
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Undo</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Editor Warning / 6th Group Cap Banner */}
              {editorNotice && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 rounded-lg border-2 border-[#4A3B8F] bg-[#FCE6F4] px-3 py-2 text-xs font-semibold text-[#2E2360]"
                >
                  <span>{editorNotice}</span>
                  <button
                    type="button"
                    onClick={() => setEditorNotice(null)}
                    aria-label="Dismiss notice"
                    className="shrink-0 rounded p-0.5 text-[#4A3B8F] hover:bg-[#4A3B8F] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Individual Batch Upload Validation Errors */}
              {uploadErrors.length > 0 && (
                <div
                  role="alert"
                  className="rounded-lg border-2 border-[#4A3B8F] bg-[#FCE6F4] px-3 py-2 text-xs text-[#2E2360]"
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span>Some files were skipped:</span>
                    <button
                      type="button"
                      onClick={() => setUploadErrors([])}
                      aria-label="Dismiss upload errors"
                      className="rounded p-0.5 text-[#4A3B8F] hover:bg-[#4A3B8F] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-[#574E7D]">
                    {uploadErrors.map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Photo / Video Grid */}
              <PhotoGrid
                items={items}
                assignmentsByMediaId={derived.assignmentsByMediaId}
                catalog={catalog}
                mapScope={mapScope}
                isUploading={isUploading}
                onAddFiles={(files) => void handleAddFiles(files)}
                onCommitLocationText={handleCommitLocationText}
                onSelectLocation={handleSelectLocation}
                onUpdateNote={handleUpdateNote}
                onReplaceMedia={(id, file) => void handleReplaceMedia(id, file)}
                onDeleteMedia={handleDeleteMedia}
                onReorderMedia={handleReorderMedia}
              />

              {/* All Visual, Motion, Audio, Watermark & Export Settings */}
              <SettingsPanel
                settings={settings}
                playable={derived.playable}
                totalDuration={timelineSync.totalDuration}
                exportCaps={exportCaps}
                exportProgress={exportProgress}
                exportError={exportError}
                isExporting={isExporting}
                onUpdateSettings={handleUpdateSettings}
                onRequestNoMusic={handleRequestNoMusic}
                onUploadSelfie={(f) => void handleUploadSelfie(f)}
                onUploadOpeningPhoto={(f) => void handleUploadOpeningPhoto(f)}
                onRemoveOpeningPhoto={handleRemoveOpeningPhoto}
                onStartMp4Export={handleStartMp4Export}
                onStartWebmExport={handleStartWebmExport}
                onCancelExport={handleCancelExport}
              />

              <p className="border-t-2 border-dashed border-[#4A3B8F]/20 pt-3 text-[11px] font-medium text-[#6C638F]">
                Everything stays in browser memory — no uploads, login, or tracking. Refreshing
                clears unsaved edits.
              </p>
            </div>
          </section>
        </main>
      )}

      {/* Polite screen-reader announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {groupAnnouncement}
      </div>

      {/* Instructions Manual Modal */}
      <InstructionsModal
        open={instructionsOpen}
        onClose={() => setInstructionsOpen(false)}
      />

      {/* Confirmation for muting preview / selecting No Music / exporting muted video */}
      <ConfirmDialog
        open={muteConfirm !== null}
        title={
          muteConfirm === 'preview'
            ? 'Mute video sound?'
            : muteConfirm === 'no-music'
              ? 'Remove music from your video?'
              : 'Export video without sound?'
        }
        description={
          muteConfirm === 'preview'
            ? 'Warning: Your video audio will be muted during playback and export until you unmute it. Are you sure you want to mute?'
            : muteConfirm === 'no-music'
              ? 'Warning: Choosing "No Music" will mute your video so the exported file has no background audio. Continue?'
              : 'Warning: Your video is currently muted, so the exported video will have no sound. Are you sure you want to export without audio?'
        }
        confirmLabel={
          muteConfirm === 'preview'
            ? 'Yes, mute'
            : muteConfirm === 'no-music'
              ? 'Yes, mute video'
              : 'Export without sound'
        }
        cancelLabel="Keep sound"
        tone="danger"
        onConfirm={() => {
          const action = muteConfirm;
          setMuteConfirm(null);
          if (action === 'preview') {
            setIsMuted(true);
            setGroupAnnouncement('Video sound muted.');
          } else if (action === 'no-music') {
            handleUpdateSettings({ audioSelection: { kind: 'none' } });
            setGroupAnnouncement('Music removed. Video will export without audio.');
          } else if (action === 'export-mp4') {
            void executeMp4Export(true);
          } else if (action === 'export-webm') {
            void executeWebmExport(true);
          }
        }}
        onCancel={() => setMuteConfirm(null)}
      />

      {/* Confirmation for resetting */}
      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset your journey?"
        description="This clears all media, custom images, audio, and locations from memory."
        confirmLabel="Reset"
        tone="danger"
        onConfirm={executeReset}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </div>
  );
}

export default App;
