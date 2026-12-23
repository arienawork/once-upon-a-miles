import { extractExifMetadata } from './exifParser';
import { MAX_PHOTO_BYTES } from './resolveLocation';
import type { CustomImageAsset, MediaItem, MediaKind, MediaMetadata } from '../types/trip';

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const ALLOWED_VIDEO_MIME = new Set(['video/mp4', 'video/webm']);
const ALLOWED_VIDEO_EXT = /\.(mp4|webm)$/i;

export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB local safety cap
export const MAX_VIDEO_DURATION_SECONDS = 30;
const MAX_LONGEST_EDGE = 1600;
const THUMBNAIL_MAX_EDGE = 400;

export interface DecodedMediaAsset {
  kind: MediaKind;
  image: ImageBitmap | HTMLImageElement;
  videoElement?: HTMLVideoElement | null;
  objectUrl?: string | null;
  width: number;
  height: number;
  previewUrl: string;
  fileName: string;
  duration: number;
  isSample?: boolean;
  metadata?: MediaMetadata;
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageValidationError';
  }
}

export function detectMediaKind(file: File): MediaKind | null {
  const type = file.type.toLowerCase();
  if (ALLOWED_IMAGE_MIME.has(type) || (!type && ALLOWED_IMAGE_EXT.test(file.name))) {
    return 'image';
  }
  if (ALLOWED_VIDEO_MIME.has(type) || (!type && ALLOWED_VIDEO_EXT.test(file.name))) {
    return 'video';
  }
  if (ALLOWED_IMAGE_EXT.test(file.name)) return 'image';
  if (ALLOWED_VIDEO_EXT.test(file.name)) return 'video';
  return null;
}

export function validateImageFile(file: File): string | null {
  const mimeOk = file.type ? ALLOWED_IMAGE_MIME.has(file.type.toLowerCase()) : false;
  const extOk = ALLOWED_IMAGE_EXT.test(file.name);

  if (!mimeOk && !extOk) {
    return `${file.name}: Unsupported image format. Use JPG, PNG, or WebP.`;
  }
  if (file.type && !mimeOk) {
    return `${file.name}: Unsupported image format. Use JPG, PNG, or WebP.`;
  }
  if (file.size <= 0) {
    return `${file.name}: File appears to be empty.`;
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return `${file.name}: Image exceeds 10 MB limit.`;
  }
  return null;
}

export function validateMediaFile(file: File): string | null {
  const kind = detectMediaKind(file);
  if (!kind) {
    return `${file.name}: Unsupported format. Use JPG, PNG, WebP, MP4, or WebM.`;
  }
  if (file.size <= 0) {
    return `${file.name}: File appears to be empty.`;
  }
  if (kind === 'image') {
    return validateImageFile(file);
  }
  if (file.size > MAX_VIDEO_BYTES) {
    return `${file.name}: Video exceeds 50 MB limit.`;
  }
  return null;
}

function loadHtmlImage(src: string, fileName = 'image'): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new ImageValidationError(`${fileName}: Unable to decode image.`));
      }
    };
    img.onerror = () =>
      reject(new ImageValidationError(`${fileName}: File could not be decoded as an image.`));
    img.src = src;
  });
}

async function downscaleAndMakeThumb(
  source: ImageBitmap | HTMLImageElement | HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
): Promise<{
  image: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  previewUrl: string;
}> {
  const longest = Math.max(srcWidth, srcHeight);
  const scale = longest > MAX_LONGEST_EDGE ? MAX_LONGEST_EDGE / longest : 1;
  const targetW = Math.max(1, Math.round(srcWidth * scale));
  const targetH = Math.max(1, Math.round(srcHeight * scale));

  const thumbScale = longest > THUMBNAIL_MAX_EDGE ? THUMBNAIL_MAX_EDGE / longest : 1;
  const thumbW = Math.max(1, Math.round(srcWidth * thumbScale));
  const thumbH = Math.max(1, Math.round(srcHeight * thumbScale));

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = thumbW;
  thumbCanvas.height = thumbH;
  const thumbCtx = thumbCanvas.getContext('2d');
  if (thumbCtx) {
    thumbCtx.drawImage(source, 0, 0, thumbW, thumbH);
  }

  const previewUrl = await new Promise<string>((resolve) => {
    thumbCanvas.toBlob(
      (blob) => {
        if (blob) resolve(URL.createObjectURL(blob));
        else resolve(thumbCanvas.toDataURL('image/jpeg', 0.82));
      },
      'image/jpeg',
      0.84,
    );
  });

  if (scale < 1 || source instanceof HTMLCanvasElement) {
    const workCanvas = document.createElement('canvas');
    workCanvas.width = targetW;
    workCanvas.height = targetH;
    const workCtx = workCanvas.getContext('2d');
    if (workCtx) {
      workCtx.drawImage(source, 0, 0, targetW, targetH);
      if (typeof createImageBitmap === 'function') {
        const resizedBitmap = await createImageBitmap(workCanvas);
        if ('close' in source && typeof source.close === 'function') {
          source.close();
        }
        return { image: resizedBitmap, width: targetW, height: targetH, previewUrl };
      }
      const dataUrl = workCanvas.toDataURL('image/jpeg', 0.9);
      const resizedImg = await loadHtmlImage(dataUrl);
      return { image: resizedImg, width: targetW, height: targetH, previewUrl };
    }
  }

  return {
    image: source as ImageBitmap | HTMLImageElement,
    width: srcWidth,
    height: srcHeight,
    previewUrl,
  };
}

export async function decodeImageAsset(file: File): Promise<CustomImageAsset> {
  const err = validateImageFile(file);
  if (err) throw new ImageValidationError(err);

  let decoded: ImageBitmap | HTMLImageElement;
  let width: number;
  let height: number;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      decoded = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } catch {
      const tempUrl = URL.createObjectURL(file);
      try {
        const img = await loadHtmlImage(tempUrl, file.name);
        decoded = img;
        width = img.naturalWidth;
        height = img.naturalHeight;
      } finally {
        URL.revokeObjectURL(tempUrl);
      }
    }
  } else {
    const tempUrl = URL.createObjectURL(file);
    try {
      const img = await loadHtmlImage(tempUrl, file.name);
      decoded = img;
      width = img.naturalWidth;
      height = img.naturalHeight;
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  if (width <= 0 || height <= 0) {
    if ('close' in decoded && typeof decoded.close === 'function') {
      decoded.close();
    }
    throw new ImageValidationError(`${file.name}: Could not decode image.`);
  }

  const processed = await downscaleAndMakeThumb(decoded, width, height);
  return {
    image: processed.image,
    width: processed.width,
    height: processed.height,
    previewUrl: processed.previewUrl,
    fileName: file.name,
    isSample: false,
  };
}

async function decodeUploadedVideo(file: File): Promise<DecodedMediaAsset> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new ImageValidationError(`${file.name}: Timed out decoding video.`));
      }, 12000);

      video.onloadeddata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(
          new ImageValidationError(
            `${file.name}: This video codec is not decodable by your browser. Try H.264 MP4 or WebM.`,
          ),
        );
      };
    });

    const width = video.videoWidth;
    const height = video.videoHeight;
    const rawDuration = Number.isFinite(video.duration) ? video.duration : 2;
    if (width <= 0 || height <= 0) {
      throw new ImageValidationError(`${file.name}: Video has no readable visual track.`);
    }

    // Seek gently to 0.1s (or 0) to capture a clean poster frame
    const seekTarget = Math.min(0.15, Math.max(0, rawDuration / 4));
    await new Promise<void>((resolve) => {
      const done = () => {
        video.removeEventListener('seeked', done);
        resolve();
      };
      video.addEventListener('seeked', done, { once: true });
      try {
        video.currentTime = seekTarget;
      } catch {
        resolve();
      }
      window.setTimeout(resolve, 600);
    });

    const posterCanvas = document.createElement('canvas');
    posterCanvas.width = width;
    posterCanvas.height = height;
    const pCtx = posterCanvas.getContext('2d');
    if (pCtx) {
      pCtx.drawImage(video, 0, 0, width, height);
    }

    const poster = await downscaleAndMakeThumb(posterCanvas, width, height);
    const cappedDuration = Math.min(rawDuration, MAX_VIDEO_DURATION_SECONDS);

    return {
      kind: 'video',
      image: poster.image,
      videoElement: video,
      objectUrl,
      width: poster.width,
      height: poster.height,
      previewUrl: poster.previewUrl,
      fileName: file.name,
      duration: cappedDuration,
      isSample: false,
      metadata: { takenAt: file.lastModified || undefined },
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    video.src = '';
    throw err;
  }
}

export async function decodeUploadedMedia(file: File): Promise<DecodedMediaAsset> {
  const err = validateMediaFile(file);
  if (err) throw new ImageValidationError(err);

  const kind = detectMediaKind(file);
  if (kind === 'video') {
    return decodeUploadedVideo(file);
  }

  const [asset, metadata] = await Promise.all([
    decodeImageAsset(file),
    extractExifMetadata(file),
  ]);

  return {
    kind: 'image',
    image: asset.image,
    videoElement: null,
    objectUrl: null,
    width: asset.width,
    height: asset.height,
    previewUrl: asset.previewUrl,
    fileName: asset.fileName,
    duration: 0,
    isSample: false,
    metadata,
  };
}

export async function loadBundledImageAsset(
  url: string,
  fileName: string,
): Promise<CustomImageAsset> {
  const img = await loadHtmlImage(url, fileName);
  return {
    image: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    previewUrl: url,
    fileName,
    isSample: true,
  };
}

export function disposeCustomImage(asset: CustomImageAsset | null | undefined): void {
  if (!asset) return;
  if ('close' in asset.image && typeof asset.image.close === 'function') {
    try {
      asset.image.close();
    } catch {
      // ignore
    }
  }
  if (asset.previewUrl && asset.previewUrl.startsWith('blob:')) {
    URL.revokeObjectURL(asset.previewUrl);
  }
}

export function disposeMediaAsset(
  asset: Pick<MediaItem, 'image' | 'previewUrl' | 'objectUrl' | 'videoElement'> | null | undefined,
): void {
  if (!asset) return;
  if ('close' in asset.image && typeof asset.image.close === 'function') {
    try {
      asset.image.close();
    } catch {
      // ignore
    }
  }
  if (asset.previewUrl && asset.previewUrl.startsWith('blob:')) {
    URL.revokeObjectURL(asset.previewUrl);
  }
  if (asset.videoElement) {
    try {
      asset.videoElement.pause();
      asset.videoElement.removeAttribute('src');
      asset.videoElement.load();
    } catch {
      // ignore
    }
  }
  if (asset.objectUrl && asset.objectUrl.startsWith('blob:')) {
    URL.revokeObjectURL(asset.objectUrl);
  }
}

/**
 * Disposes only resources from `candidates` that are no longer referenced anywhere in `retained`.
 */
export function disposeUnreferencedMedia(candidates: MediaItem[], retained: MediaItem[]): void {
  const retainedImages = new Set(retained.map((p) => p.image));
  const retainedUrls = new Set(retained.map((p) => p.previewUrl));
  const retainedVideoUrls = new Set(retained.map((p) => p.objectUrl).filter(Boolean));

  for (const item of candidates) {
    if (!retainedImages.has(item.image)) {
      if ('close' in item.image && typeof item.image.close === 'function') {
        try {
          item.image.close();
        } catch {
          // ignore
        }
      }
    }
    if (item.previewUrl.startsWith('blob:') && !retainedUrls.has(item.previewUrl)) {
      URL.revokeObjectURL(item.previewUrl);
    }
    if (item.objectUrl && item.objectUrl.startsWith('blob:') && !retainedVideoUrls.has(item.objectUrl)) {
      if (item.videoElement) {
        try {
          item.videoElement.pause();
          item.videoElement.removeAttribute('src');
          item.videoElement.load();
        } catch {
          // ignore
        }
      }
      URL.revokeObjectURL(item.objectUrl);
    }
  }
}
