import type { CatalogDestination, MediaMetadata } from '../types/trip';

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i += 1) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset + 8 > view.byteLength) return NaN;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  if (den === 0) return NaN;
  return num / den;
}

function parseExifDate(raw: string): number | undefined {
  // EXIF format: "YYYY:MM:DD HH:MM:SS"
  const m = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!m) return undefined;
  const ts = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
  return Number.isFinite(ts) ? ts : undefined;
}

/**
 * Pure local JPEG EXIF parser (reads DateTimeOriginal and GPS coordinates without any network calls).
 */
export function parseExifFromBuffer(buffer: ArrayBuffer): MediaMetadata {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return {};

  // Check JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) {
    return {};
  }

  let offset = 2;
  let tiffStart = -1;

  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    // Start of scan or EOI
    if (marker === 0xffda || marker === 0xffd9) break;
    if ((marker & 0xff00) !== 0xff00) break;

    const segLength = view.getUint16(offset, false);
    if (segLength < 2 || offset + segLength > view.byteLength) break;

    // APP1 EXIF segment
    if (marker === 0xffe1 && segLength >= 10) {
      if (readAscii(view, offset + 2, 6) === 'Exif') {
        tiffStart = offset + 8;
        break;
      }
    }
    offset += segLength;
  }

  if (tiffStart < 0 || tiffStart + 8 > view.byteLength) return {};

  const byteOrder = readAscii(view, tiffStart, 2);
  const littleEndian = byteOrder === 'II';
  if (!littleEndian && byteOrder !== 'MM') return {};

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return {};
  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Pos = tiffStart + ifd0Offset;
  if (ifd0Pos + 2 > view.byteLength) return {};

  let exifIfdOffset = -1;
  let gpsIfdOffset = -1;
  let takenAt: number | undefined;

  const readIfdEntries = (
    ifdPos: number,
    handler: (tag: number, type: number, count: number, valueOffset: number) => void,
  ) => {
    if (ifdPos + 2 > view.byteLength) return;
    const count = view.getUint16(ifdPos, littleEndian);
    for (let i = 0; i < count; i += 1) {
      const entryPos = ifdPos + 2 + i * 12;
      if (entryPos + 12 > view.byteLength) break;
      const tag = view.getUint16(entryPos, littleEndian);
      const type = view.getUint16(entryPos + 2, littleEndian);
      const numValues = view.getUint32(entryPos + 4, littleEndian);
      handler(tag, type, numValues, entryPos + 8);
    }
  };

  // Scan IFD0
  readIfdEntries(ifd0Pos, (tag, type, count, valPos) => {
    if (tag === 0x8769) {
      exifIfdOffset = view.getUint32(valPos, littleEndian);
    } else if (tag === 0x8825) {
      gpsIfdOffset = view.getUint32(valPos, littleEndian);
    } else if (tag === 0x0132 && type === 2 && count > 4 && !takenAt) {
      const strOffset = tiffStart + view.getUint32(valPos, littleEndian);
      takenAt = parseExifDate(readAscii(view, strOffset, count));
    }
  });

  // Scan ExifIFD for DateTimeOriginal
  if (exifIfdOffset > 0) {
    readIfdEntries(tiffStart + exifIfdOffset, (tag, type, count, valPos) => {
      if ((tag === 0x9003 || tag === 0x9004) && type === 2 && count > 4) {
        const strOffset = tiffStart + view.getUint32(valPos, littleEndian);
        const parsed = parseExifDate(readAscii(view, strOffset, count));
        if (parsed !== undefined) takenAt = parsed;
      }
    });
  }

  // Scan GPS IFD
  let latRef = '';
  let lonRef = '';
  let latDms: [number, number, number] | null = null;
  let lonDms: [number, number, number] | null = null;

  if (gpsIfdOffset > 0) {
    readIfdEntries(tiffStart + gpsIfdOffset, (tag, _type, count, valPos) => {
      if (tag === 0x0001) {
        latRef = readAscii(view, valPos, Math.min(2, count)).toUpperCase();
      } else if (tag === 0x0003) {
        lonRef = readAscii(view, valPos, Math.min(2, count)).toUpperCase();
      } else if ((tag === 0x0002 || tag === 0x0004) && count >= 3) {
        const ptr = tiffStart + view.getUint32(valPos, littleEndian);
        const d = readRational(view, ptr, littleEndian);
        const m = readRational(view, ptr + 8, littleEndian);
        const s = readRational(view, ptr + 16, littleEndian);
        if (Number.isFinite(d) && Number.isFinite(m) && Number.isFinite(s)) {
          if (tag === 0x0002) latDms = [d, m, s];
          else lonDms = [d, m, s];
        }
      }
    });
  }

  let gps: { latitude: number; longitude: number } | undefined;
  if (latDms && lonDms) {
    const [ld, lm, ls] = latDms as [number, number, number];
    const [od, om, os] = lonDms as [number, number, number];
    let lat = ld + lm / 60 + ls / 3600;
    let lon = od + om / 60 + os / 3600;
    if (latRef === 'S') lat = -lat;
    if (lonRef === 'W') lon = -lon;
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      gps = { latitude: lat, longitude: lon };
    }
  }

  return { gps, takenAt };
}

export async function extractExifMetadata(file: File): Promise<MediaMetadata> {
  const isJpeg =
    file.type.toLowerCase() === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
  if (!isJpeg) {
    return { takenAt: file.lastModified || undefined };
  }
  try {
    // EXIF lives near the front of JPEG files; read first 256 KB max for speed
    const slice = file.slice(0, Math.min(file.size, 262144));
    const buf = await slice.arrayBuffer();
    const parsed = parseExifFromBuffer(buf);
    return {
      ...parsed,
      takenAt: parsed.takenAt ?? (file.lastModified || undefined),
    };
  } catch {
    return { takenAt: file.lastModified || undefined };
  }
}

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestCatalogCity(
  lat: number,
  lon: number,
  catalog: CatalogDestination[],
  maxDistanceKm = 38,
): CatalogDestination | null {
  let best: CatalogDestination | null = null;
  let bestDist = Infinity;
  for (const dest of catalog) {
    const d = haversineKm(lat, lon, dest.latitude, dest.longitude);
    if (d < bestDist && d <= maxDistanceKm) {
      bestDist = d;
      best = dest;
    }
  }
  return best;
}
