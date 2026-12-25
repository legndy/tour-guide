import type { JournalEntry, MediaAttachment, TripArchive, ValidationIssue } from '../../types/index.ts';
import { mediaMimeToExtension } from '../../utils/index.ts';

export type PackageErrorCode =
  | 'INVALID_ZIP'
  | 'MISSING_ROOT_JSON'
  | 'INVALID_JSON'
  | 'UNKNOWN_PACKAGE_KIND'
  | 'VALIDATION_FAILED'
  | 'TRIP_ID_MISMATCH'
  | 'UNSAFE_PATH'
  | 'WRONG_KIND_FOR_ACTION';

export class PackageError extends Error {
  readonly code: PackageErrorCode;
  readonly issues: ValidationIssue[];

  constructor(code: PackageErrorCode, message: string, issues: ValidationIssue[] = []) {
    super(message);
    this.name = 'PackageError';
    this.code = code;
    this.issues = issues;
  }
}

export function formatValidationIssues(issues: readonly ValidationIssue[], maxCount = 6): string {
  if (issues.length === 0) return '';
  const shown = issues.slice(0, maxCount).map((i) => `${i.path}: ${i.message}`);
  if (issues.length > maxCount) {
    shown.push(`……另有 ${issues.length - maxCount} 处校验问题`);
  }
  return shown.join('；');
}

/**
 * Normalize a ZIP entry path and reject path traversal / absolute paths.
 */
export function normalizeZipPath(rawPath: string): string {
  const unified = rawPath.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  const parts = unified.split('/').filter((segment) => segment.length > 0);
  if (parts.length === 0) {
    throw new PackageError('UNSAFE_PATH', `压缩包内存在空路径："${rawPath}"`);
  }
  for (const part of parts) {
    if (part === '..' || part === '.') {
      throw new PackageError('UNSAFE_PATH', `检测到不安全的压缩包路径："${rawPath}"`);
    }
  }
  return parts.join('/');
}

/** Convert an arbitrary string into a short, readable, ASCII-safe lowercase slug. */
export function toAsciiSlug(input: string, fallback = 'item', maxLength = 36): string {
  const slug = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug || fallback;
}

/** Check whether binary bytes begin with a ZIP signature (PK\x03\x04 / PK\x05\x06 / PK\x07\x08). */
export function isZipBytes(bytes: Uint8Array, fileName = '', mimeType = ''): boolean {
  if (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const b2 = bytes[2];
    const b3 = bytes[3];
    if (
      (b2 === 0x03 && b3 === 0x04) ||
      (b2 === 0x05 && b3 === 0x06) ||
      (b2 === 0x07 && b3 === 0x08)
    ) {
      return true;
    }
  }
  const lowerName = fileName.toLowerCase();
  const lowerMime = mimeType.toLowerCase();
  return (
    lowerName.endsWith('.zip') ||
    lowerMime === 'application/zip' ||
    lowerMime === 'application/x-zip-compressed'
  );
}

/** Best-effort MIME type inference from a package-relative filename. */
export function guessMimeTypeFromPath(filePath: string): string {
  const clean = filePath.toLowerCase().split('?')[0].split('#')[0];
  const dot = clean.lastIndexOf('.');
  const ext = dot >= 0 ? clean.slice(dot + 1) : '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'svg':
      return 'image/svg+xml';
    case 'heic':
      return 'image/heic';
    case 'wav':
      return 'audio/wav';
    case 'webm':
      return 'audio/webm';
    case 'm4a':
    case 'mp4':
      return 'audio/mp4';
    case 'mp3':
      return 'audio/mpeg';
    case 'ogg':
      return 'audio/ogg';
    case 'json':
      return 'application/json';
    case 'md':
      return 'text/markdown';
    default:
      return 'application/octet-stream';
  }
}

/** Check if a file extension is already compressed so ZIP can store it at level 0. */
export function isAlreadyCompressedPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return /\.(jpe?g|png|webp|gif|heic|mp3|m4a|mp4|ogg|opus|webm|aac|flac|zip)$/.test(lower);
}

function extractDatePart(iso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  return match ? match[1] : 'undated';
}

function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

function extractExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return null;
  const ext = fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
  return ext || null;
}

function ensureUniquePath(candidate: string, usedPaths: Set<string>): string {
  if (!usedPaths.has(candidate)) {
    usedPaths.add(candidate);
    return candidate;
  }
  const dot = candidate.lastIndexOf('.');
  const base = dot > 0 ? candidate.slice(0, dot) : candidate;
  const ext = dot > 0 ? candidate.slice(dot) : '';
  let counter = 2;
  while (usedPaths.has(`${base}-${counter}${ext}`)) {
    counter += 1;
  }
  const unique = `${base}-${counter}${ext}`;
  usedPaths.add(unique);
  return unique;
}

/**
 * Produce a human- and Agent-readable path under `photos/` or `audio/` for a journal media item.
 * Example: `photos/2026-05-12_day02_st-peters-basilica_01-baldacchino-morning-light.svg`
 */
export function buildReadableJournalMediaPath(
  media: MediaAttachment,
  entry: JournalEntry | undefined,
  trip: TripArchive,
  bucketIndex: number,
  usedPaths: Set<string>
): string {
  const folder = media.kind === 'photo' ? 'photos' : 'audio';
  const datePart = extractDatePart(media.capturedAt || entry?.recordedAt || trip.meta.startDate);
  const dayPart =
    entry?.dayNumber !== undefined
      ? `day${String(entry.dayNumber).padStart(2, '0')}`
      : 'unscheduled';

  let placeHint = 'note';
  if (entry?.placeId) {
    const place = trip.guide.places.find((p) => p.id === entry.placeId);
    const placeRaw = place?.id?.replace(/^place-/, '') || place?.localName || place?.name || entry.placeId;
    placeHint = toAsciiSlug(placeRaw, 'place', 28);
  } else if (entry?.adHocPlaceName) {
    placeHint = toAsciiSlug(entry.adHocPlaceName, 'freeform', 24);
  } else {
    placeHint = 'freeform';
  }

  const baseFileSlug = toAsciiSlug(stripExtension(media.fileName), media.kind, 32);
  const ext =
    extractExtension(media.fileName) ??
    mediaMimeToExtension(media.mimeType, media.kind === 'photo' ? 'jpg' : 'webm');
  const seq = String(bucketIndex).padStart(2, '0');
  const candidate = `${folder}/${datePart}_${dayPart}_${placeHint}_${seq}-${baseFileSlug}.${ext}`;
  return ensureUniquePath(candidate, usedPaths);
}

/** Produce a clean, unique ASCII-safe path under `assets/` for guide/map/cover/supplemental assets. */
export function buildReadableAssetPath(
  preferredName: string,
  mimeType: string,
  usedPaths: Set<string>
): string {
  const baseSlug = toAsciiSlug(stripExtension(preferredName), 'asset', 44);
  const ext = extractExtension(preferredName) ?? mediaMimeToExtension(mimeType, 'bin');
  return ensureUniquePath(`assets/${baseSlug}.${ext}`, usedPaths);
}

/** Build a clean export ZIP download filename from a TripArchive. */
export function buildZipDownloadFileName(trip: TripArchive, suffix = 'export'): string {
  const idSlug = toAsciiSlug(trip.meta.id || trip.meta.destination || trip.meta.title, 'trip', 42);
  const datePart = extractDatePart(trip.meta.startDate);
  const base = idSlug.includes(datePart.slice(0, 4)) ? idSlug : `${idSlug}-${datePart}`;
  return `${base}-${suffix}.zip`;
}

/** Trigger a browser download for a generated Blob without popping extra windows. */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    document.body.removeChild(anchor);
    window.setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    }, 1000);
  }
}

/** Check whether a URL points to a remote origin or embedded data URI (not a local static asset path). */
export function isExternalOrDataSrc(src: string): boolean {
  return (
    src.startsWith('http://') ||
    src.startsWith('https://') ||
    src.startsWith('data:') ||
    src.startsWith('blob:')
  );
}
