import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  AspectRatioFormat,
  DestinationGroup,
  JourneySettings,
  MediaItem,
} from '../types/trip';
import { renderFittedAudioTrack, resolveSelectionAudioBuffer } from './audioLibrary';
import type { MalaysiaMapModel } from './mapProjection';
import { renderFrame } from './renderFrame';
import { buildRouteLegs } from './routeGeometry';
import { buildTimeline, evaluateTimeline } from './timeline';

export interface VideoExportProgress {
  percent: number;
  stage: string;
}

export interface VideoExportResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
  durationSeconds: number;
  includedAudio: boolean;
}

export interface ExportCapabilities {
  supportsMp4WebCodecs: boolean;
  supportsAacAudio: boolean;
  webmMimeType: string | null;
}

export function getExportDimensions(format: AspectRatioFormat): { width: number; height: number } {
  return format === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1440, height: 1080 };
}

export function sanitizeVideoFilename(leftTitle: string, rightTitle: string, ext: 'mp4' | 'webm'): string {
  const combined = `${leftTitle} ${rightTitle}`.trim() || 'once-upon-a-miles';
  const slug = combined
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'once-upon-a-miles'}.${ext}`;
}

export async function detectExportCapabilities(
  format: AspectRatioFormat,
): Promise<ExportCapabilities> {
  const { width, height } = getExportDimensions(format);

  let supportsMp4WebCodecs = false;
  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width,
          height,
          bitrate: 6_000_000,
          framerate: 30,
        });
        if (res.supported) {
          supportsMp4WebCodecs = true;
          break;
        }
      } catch {
        // try next H.264 profile
      }
    }
  }

  let supportsAacAudio = false;
  if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
    try {
      const res = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        numberOfChannels: 2,
        sampleRate: 44100,
        bitrate: 128_000,
      });
      supportsAacAudio = Boolean(res.supported);
    } catch {
      supportsAacAudio = false;
    }
  }

  let webmMimeType: string | null = null;
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const candidate of [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm',
    ]) {
      if (MediaRecorder.isTypeSupported(candidate)) {
        webmMimeType = candidate;
        break;
      }
    }
  }

  return { supportsMp4WebCodecs, supportsAacAudio, webmMimeType };
}

async function seekVideoDeterministic(video: HTMLVideoElement, targetTime: number): Promise<void> {
  const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 1) - 0.04), targetTime));
  if (Math.abs(video.currentTime - clamped) < 0.025 && video.readyState >= 2) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      finish();
    }
    window.setTimeout(finish, 300);
  });
}

async function pickSupportedAvcCodec(width: number, height: number): Promise<string> {
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: 6_500_000,
        framerate: 30,
      });
      if (res.supported) return codec;
    } catch {
      // continue
    }
  }
  throw new Error('H.264 MP4 encoding is not supported by this browser.');
}

/**
 * Generates a deterministic MP4 video using WebCodecs H.264 (+ AAC audio when selected & supported) + mp4-muxer.
 * Exact dimensions: 1440x1080 (4:3) or 1080x1920 (9:16), 30 fps.
 */
export async function exportJourneyMp4(options: {
  mapModel: MalaysiaMapModel;
  settings: JourneySettings;
  groups: DestinationGroup[];
  mediaById: Record<string, MediaItem>;
  reducedMotion: boolean;
  signal: AbortSignal;
  onProgress: (p: VideoExportProgress) => void;
}): Promise<VideoExportResult> {
  const { mapModel, settings, groups, mediaById, reducedMotion, signal, onProgress } = options;

  if (groups.length < 2) {
    throw new Error('Add at least 2 valid Malaysian stops before exporting.');
  }

  const { width, height } = getExportDimensions(settings.aspectRatio);
  const fps = 30;

  onProgress({ percent: 2, stage: 'Checking MP4 encoder support…' });
  const avcCodec = await pickSupportedAvcCodec(width, height);

  const groupPoints = groups.map((g) => mapModel.project([g.longitude, g.latitude]));
  const legs = buildRouteLegs(groupPoints);
  const timeline = buildTimeline(groups, legs, mediaById, {
    pace: settings.pace,
    hasOpeningPhoto: Boolean(settings.openingPhoto),
  });
  const durationSeconds = Math.max(1, timeline.totalDuration);
  const totalFrames = Math.max(1, Math.ceil(durationSeconds * fps));

  // Prepare audio track if selected and AAC AudioEncoder is available
  let fittedAudio: AudioBuffer | null = null;
  let encodeAudio = false;
  if (settings.audioSelection.kind !== 'none') {
    onProgress({ percent: 6, stage: 'Preparing soundtrack…' });
    const rawAudio = await resolveSelectionAudioBuffer(settings.audioSelection);
    if (rawAudio && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      try {
        const support = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          numberOfChannels: 2,
          sampleRate: 44100,
          bitrate: 128_000,
        });
        if (support.supported) {
          fittedAudio = await renderFittedAudioTrack(rawAudio, durationSeconds, 44100);
          encodeAudio = true;
        }
      } catch {
        encodeAudio = false;
      }
    }
  }

  if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(encodeAudio
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate: 44100,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: avcCodec,
    width,
    height,
    bitrate: width * height >= 1920 * 1080 ? 8_000_000 : 6_500_000,
    framerate: fps,
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    videoEncoder.close();
    throw new Error('Canvas 2D context is unavailable.');
  }

  try {
    for (let f = 0; f < totalFrames; f += 1) {
      if (signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encoderError) throw encoderError;

      const t = Math.min(durationSeconds, f / fps);
      const sample = evaluateTimeline(timeline, t, settings.motion);

      // Deterministic video seeking for any active video media item
      if (sample.activeMediaId) {
        const activeItem = mediaById[sample.activeMediaId];
        if (activeItem?.kind === 'video' && activeItem.videoElement) {
          await seekVideoDeterministic(activeItem.videoElement, sample.mediaLocalTime);
        }
      }

      renderFrame({
        ctx,
        viewport: { width, height },
        mapModel,
        settings,
        groups,
        mediaById,
        groupPoints,
        legs,
        timelineSample: sample,
        reducedMotion,
      });

      const timestampUs = Math.round((f * 1_000_000) / fps);
      const durationUs = Math.round(1_000_000 / fps);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
      videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();

      // Backpressure relief so encoder memory stays bounded
      while (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 8));
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      }

      if (f % 6 === 0 || f === totalFrames - 1) {
        const pct = 10 + Math.round(((f + 1) / totalFrames) * (encodeAudio ? 75 : 86));
        onProgress({
          percent: pct,
          stage: `Rendering frame ${f + 1} of ${totalFrames}…`,
        });
        // Yield briefly to keep UI cancel button responsive
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    // Encode fitted stereo AAC audio track
    if (encodeAudio && fittedAudio) {
      onProgress({ percent: 88, stage: 'Encoding soundtrack audio…' });
      let audioErr: Error | null = null;
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          audioErr = err instanceof Error ? err : new Error(String(err));
        },
      });

      audioEncoder.configure({
        codec: 'mp4a.40.2',
        numberOfChannels: 2,
        sampleRate: 44100,
        bitrate: 128_000,
      });

      const left = fittedAudio.getChannelData(0);
      const right = fittedAudio.numberOfChannels > 1 ? fittedAudio.getChannelData(1) : left;
      const totalSamples = fittedAudio.length;
      const chunkSize = 4096;

      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        if (signal.aborted) {
          audioEncoder.close();
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (audioErr) throw audioErr;

        const frames = Math.min(chunkSize, totalSamples - offset);
        const planar = new Float32Array(frames * 2);
        planar.set(left.subarray(offset, offset + frames), 0);
        planar.set(right.subarray(offset, offset + frames), frames);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: 44100,
          numberOfFrames: frames,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 44100) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
      }

      await audioEncoder.flush();
      audioEncoder.close();
    }

    onProgress({ percent: 97, stage: 'Finalizing MP4 file…' });
    muxer.finalize();
    const { buffer } = muxer.target;
    const blob = new Blob([buffer], { type: 'video/mp4' });

    onProgress({ percent: 100, stage: 'Done!' });
    return {
      blob,
      mimeType: 'video/mp4',
      extension: 'mp4',
      width,
      height,
      durationSeconds,
      includedAudio: encodeAudio,
    };
  } catch (err) {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
    throw err;
  }
}

/**
 * Explicit WebM fallback (never mislabeled as MP4!) for browsers without WebCodecs H.264 support.
 */
export async function exportJourneyWebmFallback(options: {
  mapModel: MalaysiaMapModel;
  settings: JourneySettings;
  groups: DestinationGroup[];
  mediaById: Record<string, MediaItem>;
  reducedMotion: boolean;
  mimeType: string;
  signal: AbortSignal;
  onProgress: (p: VideoExportProgress) => void;
}): Promise<VideoExportResult> {
  const { mapModel, settings, groups, mediaById, reducedMotion, mimeType, signal, onProgress } =
    options;

  const { width, height } = getExportDimensions(settings.aspectRatio);
  const fps = 30;
  const groupPoints = groups.map((g) => mapModel.project([g.longitude, g.latitude]));
  const legs = buildRouteLegs(groupPoints);
  const timeline = buildTimeline(groups, legs, mediaById, {
    pace: settings.pace,
    hasOpeningPhoto: Boolean(settings.openingPhoto),
  });
  const durationSeconds = Math.max(1, timeline.totalDuration);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') {
    throw new Error('Canvas stream recording is not supported in this browser.');
  }

  const stream = canvas.captureStream(fps);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error('WebM recording failed.'));
  });

  recorder.start(250);
  const startWall = performance.now();

  try {
    while (true) {
      if (signal.aborted) {
        recorder.stop();
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const elapsed = (performance.now() - startWall) / 1000;
      const clamped = Math.min(durationSeconds, elapsed);
      const sample = evaluateTimeline(timeline, clamped, settings.motion);

      renderFrame({
        ctx,
        viewport: { width, height },
        mapModel,
        settings,
        groups,
        mediaById,
        groupPoints,
        legs,
        timelineSample: sample,
        reducedMotion,
      });

      onProgress({
        percent: Math.min(98, Math.round((clamped / durationSeconds) * 98)),
        stage: `Recording WebM (${clamped.toFixed(1)}s / ${durationSeconds.toFixed(1)}s)…`,
      });

      if (elapsed >= durationSeconds) break;
      await new Promise((r) => setTimeout(r, 1000 / fps));
    }

    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, { type: mimeType });
    onProgress({ percent: 100, stage: 'Done!' });

    return {
      blob,
      mimeType,
      extension: 'webm',
      width,
      height,
      durationSeconds,
      includedAudio: false,
    };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  }
}
