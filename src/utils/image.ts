import type { TripStorage } from '../storage/index.ts';
import type { ImageRef, TripArchive } from '../types/index.ts';

export interface OptimizedImageResult {
  blob: Blob;
  mimeType: string;
  fileName: string;
  width?: number;
  height?: number;
}

export interface OptimizeImageOptions {
  maxDimension?: number;
  quality?: number;
}

/** Generate a lightweight unique ID with an explicit prefix. */
export function createEntityId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/** Format an ISO timestamp with UTC Z offset so it always passes strict validation. */
export function nowIsoString(): string {
  return new Date().toISOString();
}

/** Build a local media:<id> src pointer compatible with src/types/common.ts. */
export function toMediaSrc(mediaId: string): string {
  return `media:${mediaId}`;
}

/** Extract mediaId from a "media:<id>" ImageRef.src string if present. */
export function parseMediaIdFromSrc(src: string): string | null {
  if (src.startsWith('media:')) {
    const id = src.slice('media:'.length).trim();
    return id.length > 0 ? id : null;
  }
  return null;
}

/** Extract the referenced local mediaId from an ImageRef, if any. */
export function extractMediaIdFromImage(image?: ImageRef | null): string | null {
  if (!image) return null;
  return image.mediaId ?? parseMediaIdFromSrc(image.src);
}

/** Collect every mediaId referenced anywhere in a TripArchive across meta, guide, journal, and memory. */
export function collectReferencedMediaIds(trip: TripArchive): Set<string> {
  const ids = new Set<string>();
  const addImage = (img?: ImageRef) => {
    const id = extractMediaIdFromImage(img);
    if (id) ids.add(id);
  };
  const addSrc = (src?: string) => {
    if (!src) return;
    const id = parseMediaIdFromSrc(src);
    if (id) ids.add(id);
  };

  addImage(trip.meta.coverImage);
  addSrc(trip.meta.handDrawnMap?.imageSrc);

  for (const city of trip.guide.cities ?? []) {
    addImage(city.coverImage);
    addSrc(city.handDrawnMap?.imageSrc);
  }
  for (const place of trip.guide.places) {
    for (const img of place.images ?? []) {
      addImage(img);
    }
    for (const hl of place.highlights ?? []) {
      for (const img of hl.images ?? []) {
        addImage(img);
      }
    }
  }
  for (const media of trip.journal.media) {
    ids.add(media.id);
  }
  for (const entry of trip.journal.entries) {
    for (const mediaId of entry.mediaIds) {
      ids.add(mediaId);
    }
  }
  for (const section of trip.memory?.sections ?? []) {
    for (const mediaId of section.featuredMediaIds ?? []) {
      ids.add(mediaId);
    }
    for (const img of section.featuredImages ?? []) {
      addImage(img);
    }
  }
  return ids;
}

/**
 * Delete candidate media Blobs from local storage only when they are no longer
 * referenced anywhere in the provided TripArchive.
 */
export async function deleteUnreferencedMedia(
  storage: TripStorage,
  trip: TripArchive,
  candidateIds: Iterable<string>
): Promise<string[]> {
  const referenced = collectReferencedMediaIds(trip);
  const deleted: string[] = [];
  const seen = new Set<string>();
  for (const id of candidateIds) {
    if (!id || seen.has(id) || referenced.has(id)) continue;
    seen.add(id);
    try {
      const removed = await storage.deleteMedia(id);
      if (removed) deleted.push(id);
    } catch {
      // Ignore cleanup failures so primary trip persistence stays intact
    }
  }
  return deleted;
}

function replaceFileExtension(fileName: string, nextExt: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx <= 0) return `${fileName}.${nextExt}`;
  return `${fileName.slice(0, dotIdx)}.${nextExt}`;
}

function mimeToExtension(mimeType: string): string {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  switch (normalized) {
    case 'image/webp':
      return 'webp';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/svg+xml':
      return 'svg';
    case 'image/jpeg':
    case 'image/jpg':
    default:
      return 'jpg';
  }
}

/**
 * Downscale and re-encode large raster image files for efficient offline IndexedDB storage.
 * Leaves SVG, GIF, very small images, or headless/canvas-less environments untouched safely.
 */
export async function optimizeImageFile(
  file: File,
  options: OptimizeImageOptions = {}
): Promise<OptimizedImageResult> {
  const maxDimension = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.84;
  const originalMime = file.type || 'image/jpeg';

  // Keep vector SVGs, animated GIFs, or small files untouched.
  if (
    originalMime === 'image/svg+xml' ||
    originalMime === 'image/gif' ||
    file.size <= 180 * 1024 ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return {
      blob: file,
      mimeType: originalMime,
      fileName: file.name || 'photo.jpg'
    };
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('图片解码失败'));
      element.src = objectUrl!;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      return { blob: file, mimeType: originalMime, fileName: file.name || 'photo.jpg' };
    }

    const scale = Math.min(1, maxDimension / Math.max(natW, natH));
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: file,
        mimeType: originalMime,
        fileName: file.name || 'photo.jpg',
        width: natW,
        height: natH
      };
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    const targetMime = originalMime === 'image/png' ? 'image/webp' : 'image/jpeg';

    const encodedBlob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), targetMime, quality);
      } catch {
        resolve(null);
      }
    });

    if (!encodedBlob || (scale === 1 && encodedBlob.size >= file.size)) {
      return {
        blob: file,
        mimeType: originalMime,
        fileName: file.name || 'photo.jpg',
        width: natW,
        height: natH
      };
    }

    const actualMime = encodedBlob.type || targetMime;
    return {
      blob: encodedBlob,
      mimeType: actualMime,
      fileName: replaceFileExtension(file.name || 'photo', mimeToExtension(actualMime)),
      width: targetW,
      height: targetH
    };
  } catch {
    return {
      blob: file,
      mimeType: originalMime,
      fileName: file.name || 'photo.jpg'
    };
  } finally {
    if (objectUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
