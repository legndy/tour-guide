import { strToU8, zipSync } from 'fflate';
import type { Zippable } from 'fflate';
import { readBlobBytes } from '../../storage/index.ts';
import type { TripStorage } from '../../storage/index.ts';
import { CURRENT_SCHEMA_VERSION, validateTripExport } from '../../types/index.ts';
import type { ImageRef, JournalEntry, TripArchive, TripExportDocument } from '../../types/index.ts';
import { extractMediaIdFromImage, nowLocalIsoString, parseMediaIdFromSrc } from '../../utils/index.ts';
import { buildAgentDigestMarkdown } from './digest.ts';
import {
  buildReadableAssetPath,
  buildReadableJournalMediaPath,
  buildZipDownloadFileName,
  formatValidationIssues,
  guessMimeTypeFromPath,
  isAlreadyCompressedPath,
  isExternalOrDataSrc,
  PackageError
} from './paths.ts';
import { buildMemoryCurateReadmeMarkdown } from './prompts.ts';

export interface ExportTripOptions {
  /** Optional ISO timestamp override (useful for deterministic tests). */
  exportedAt?: string;
  /** Whether to best-effort fetch static relative images (e.g. `./sample/...`) into `assets/`. Defaults to true in browsers. */
  bundleStaticAssets?: boolean;
}

export interface ExportTripStats {
  photoCount: number;
  audioCount: number;
  assetCount: number;
  missingMediaIds: string[];
  totalBytes: number;
}

export interface ExportTripResult {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
  document: TripExportDocument;
  digestMarkdown: string;
  readmeMarkdown: string;
  stats: ExportTripStats;
}

function makeZipEntry(data: Uint8Array, filePath: string): [Uint8Array, { level: 0 | 6 }] {
  return [data, { level: isAlreadyCompressedPath(filePath) ? 0 : 6 }];
}

function extractFileNameFromSrc(src: string): string {
  const clean = src.split('?')[0].split('#')[0];
  const segments = clean.split('/').filter(Boolean);
  return segments[segments.length - 1] || 'asset';
}

async function tryFetchStaticAsset(src: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  if (typeof fetch !== 'function' || typeof window === 'undefined' || isExternalOrDataSrc(src)) {
    return null;
  }
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength === 0) return null;
    const headerType = res.headers.get('content-type')?.split(';')[0].trim();
    return {
      bytes: new Uint8Array(buffer),
      mimeType: headerType || guessMimeTypeFromPath(src)
    };
  } catch {
    return null;
  }
}

/**
 * Export a complete TripArchive as a self-contained, dual-friendly ZIP archive:
 * - `trip.json`: lossless re-importable TripExportDocument (Schema v1.0.0)
 * - `AGENT_DIGEST.md`: human & external Agent readable overview + chronological timeline
 * - `HOW_TO_CURATE_MEMORY.md`: concise instructions + prompt template for returning `memory.json`
 * - `photos/`: readable, date/day/place-grouped journal photos
 * - `audio/`: readable, date/day/place-grouped journal voice recordings
 * - `assets/`: guide illustrations, cover images, hand-drawn maps, and supplemental memory images
 */
export async function exportTripToZip(
  trip: TripArchive,
  storage: TripStorage,
  options: ExportTripOptions = {}
): Promise<ExportTripResult> {
  const exportedAt = options.exportedAt ?? nowLocalIsoString();
  const shouldBundleStatic = options.bundleStaticAssets ?? typeof window !== 'undefined';

  const clonedTrip: TripArchive = structuredClone(trip);
  const zipFiles: Zippable = {};
  const usedPaths = new Set<string>();
  const mediaPathById = new Map<string, string>();
  const assetPathByKey = new Map<string, string>();
  const missingMediaIds: string[] = [];

  // Map each mediaId to its earliest associated JournalEntry for readable naming.
  const firstEntryByMediaId = new Map<string, JournalEntry>();
  const sortedEntries = [...clonedTrip.journal.entries].sort((a, b) => {
    const ta = Date.parse(a.recordedAt);
    const tb = Date.parse(b.recordedAt);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    return a.recordedAt.localeCompare(b.recordedAt);
  });
  for (const entry of sortedEntries) {
    for (const mId of entry.mediaIds) {
      if (!firstEntryByMediaId.has(mId)) {
        firstEntryByMediaId.set(mId, entry);
      }
    }
  }

  // 1. Export all journal media (photos -> photos/, audio -> audio/) with zero duplication.
  const bucketCounters = new Map<string, number>();
  let photoCount = 0;
  let audioCount = 0;

  for (const media of clonedTrip.journal.media) {
    const entry = firstEntryByMediaId.get(media.id);
    const dayKey = `${media.kind}:${entry?.dayNumber ?? 'x'}:${entry?.placeId ?? entry?.adHocPlaceName ?? 'free'}`;
    const nextIdx = (bucketCounters.get(dayKey) ?? 0) + 1;
    bucketCounters.set(dayKey, nextIdx);

    const record = await storage.getMedia(media.id);
    if (!record) {
      missingMediaIds.push(media.id);
      continue;
    }

    const relPath = buildReadableJournalMediaPath(media, entry, clonedTrip, nextIdx, usedPaths);
    const bytes = await readBlobBytes(record.blob);
    zipFiles[relPath] = makeZipEntry(bytes, relPath);
    mediaPathById.set(media.id, relPath);
    media.packagePath = relPath;
    media.byteSize = bytes.byteLength;
    if (media.kind === 'photo') {
      photoCount += 1;
    } else {
      audioCount += 1;
    }
  }

  // 2. Helper to export guide / cover / map / memory-featured images into `assets/`.
  let assetCount = 0;

  async function resolveAndBundleImageSrc(
    rawSrc: string,
    explicitMediaId?: string
  ): Promise<string> {
    const mediaId = explicitMediaId ?? parseMediaIdFromSrc(rawSrc);
    if (mediaId) {
      const existingJournalPath = mediaPathById.get(mediaId);
      if (existingJournalPath) {
        return existingJournalPath;
      }
      const existingAssetPath = assetPathByKey.get(`media:${mediaId}`);
      if (existingAssetPath) {
        return existingAssetPath;
      }
      const record = await storage.getMedia(mediaId);
      if (!record) {
        if (!missingMediaIds.includes(mediaId)) {
          missingMediaIds.push(mediaId);
        }
        return rawSrc;
      }
      const bytes = await readBlobBytes(record.blob);
      const relPath = buildReadableAssetPath(
        record.fileName || mediaId,
        record.mimeType || guessMimeTypeFromPath(record.fileName),
        usedPaths
      );
      zipFiles[relPath] = makeZipEntry(bytes, relPath);
      assetPathByKey.set(`media:${mediaId}`, relPath);
      assetCount += 1;
      return relPath;
    }

    if (shouldBundleStatic && !isExternalOrDataSrc(rawSrc)) {
      const cached = assetPathByKey.get(`src:${rawSrc}`);
      if (cached) return cached;
      const fetched = await tryFetchStaticAsset(rawSrc);
      if (fetched) {
        const relPath = buildReadableAssetPath(
          extractFileNameFromSrc(rawSrc),
          fetched.mimeType,
          usedPaths
        );
        zipFiles[relPath] = makeZipEntry(fetched.bytes, relPath);
        assetPathByKey.set(`src:${rawSrc}`, relPath);
        assetCount += 1;
        return relPath;
      }
    }

    return rawSrc;
  }

  async function bundleImageRef(img?: ImageRef): Promise<void> {
    if (!img) return;
    const mediaId = extractMediaIdFromImage(img) ?? undefined;
    img.src = await resolveAndBundleImageSrc(img.src, mediaId);
  }

  await bundleImageRef(clonedTrip.meta.coverImage);
  if (clonedTrip.meta.handDrawnMap) {
    clonedTrip.meta.handDrawnMap.imageSrc = await resolveAndBundleImageSrc(
      clonedTrip.meta.handDrawnMap.imageSrc
    );
  }
  for (const city of clonedTrip.guide.cities ?? []) {
    await bundleImageRef(city.coverImage);
    if (city.handDrawnMap) {
      city.handDrawnMap.imageSrc = await resolveAndBundleImageSrc(city.handDrawnMap.imageSrc);
    }
  }
  for (const place of clonedTrip.guide.places) {
    for (const img of place.images ?? []) {
      await bundleImageRef(img);
    }
    for (const hl of place.highlights ?? []) {
      for (const img of hl.images ?? []) {
        await bundleImageRef(img);
      }
    }
  }
  for (const section of clonedTrip.memory?.sections ?? []) {
    for (const img of section.featuredImages ?? []) {
      await bundleImageRef(img);
    }
  }

  // 3. Build and validate `trip.json`
  const document: TripExportDocument = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    packageKind: 'trip-export',
    exportedAt,
    trip: clonedTrip
  };
  const validation = validateTripExport(document);
  if (!validation.ok) {
    throw new PackageError(
      'VALIDATION_FAILED',
      `导出旅行包校验失败：${formatValidationIssues(validation.issues)}`,
      validation.issues
    );
  }

  // 4. Build readable Agent digest & curate instructions
  const digestMarkdown = buildAgentDigestMarkdown(clonedTrip, {
    exportedAt,
    mediaPathById,
    missingMediaIds
  });
  const readmeMarkdown = buildMemoryCurateReadmeMarkdown(clonedTrip, exportedAt);

  zipFiles['trip.json'] = [strToU8(JSON.stringify(document, null, 2)), { level: 6 }];
  zipFiles['AGENT_DIGEST.md'] = [strToU8(digestMarkdown), { level: 6 }];
  zipFiles['HOW_TO_CURATE_MEMORY.md'] = [strToU8(readmeMarkdown), { level: 6 }];

  const bytes = zipSync(zipFiles);
  const bufferCopy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(bufferCopy).set(bytes);
  const blob = new Blob([bufferCopy], { type: 'application/zip' });
  const fileName = buildZipDownloadFileName(clonedTrip, 'export');

  return {
    blob,
    bytes,
    fileName,
    document,
    digestMarkdown,
    readmeMarkdown,
    stats: {
      photoCount,
      audioCount,
      assetCount,
      missingMediaIds,
      totalBytes: bytes.byteLength
    }
  };
}
