import { strFromU8, unzipSync } from 'fflate';
import { readBlobBytes } from '../../storage/index.ts';
import type { TripStorage } from '../../storage/index.ts';
import {
  CURRENT_SCHEMA_VERSION,
  mergeMemoryLayer,
  validateGuidePackage,
  validateMemoryImport,
  validateTripExport
} from '../../types/index.ts';
import type {
  GuidePackageDocument,
  ImageRef,
  MemoryImportDocument,
  TripArchive,
  TripExportDocument
} from '../../types/index.ts';
import {
  collectReferencedMediaIds,
  createEntityId,
  deleteUnreferencedMedia,
  extractMediaIdFromImage,
  nowLocalIsoString,
  parseMediaIdFromSrc,
  toMediaSrc
} from '../../utils/index.ts';
import {
  formatValidationIssues,
  guessMimeTypeFromPath,
  isExternalOrDataSrc,
  isZipBytes,
  normalizeZipPath,
  PackageError
} from './paths.ts';

export type ImportConflictMode = 'new' | 'overwrite';

export type ParsedPackage =
  | {
      kind: 'guide-package';
      document: GuidePackageDocument;
      sourceFormat: 'zip' | 'json';
      fileName: string;
      archiveFiles: Map<string, Uint8Array>;
      rootPrefix: string;
    }
  | {
      kind: 'trip-export';
      document: TripExportDocument;
      sourceFormat: 'zip' | 'json';
      fileName: string;
      archiveFiles: Map<string, Uint8Array>;
      rootPrefix: string;
    }
  | {
      kind: 'memory-import';
      document: MemoryImportDocument;
      sourceFormat: 'zip' | 'json';
      fileName: string;
      archiveFiles: Map<string, Uint8Array>;
      rootPrefix: string;
    };

export interface ImportTripResult {
  trip: TripArchive;
  importedAsNewCopy: boolean;
  replacedExisting: boolean;
  restoredPhotoCount: number;
  restoredAudioCount: number;
  restoredAssetCount: number;
  missingMediaIds: string[];
}

export interface ImportMemoryResult {
  trip: TripArchive;
  restoredAssetCount: number;
  updatedExistingMemory: boolean;
}

export interface TripStorageStats {
  entryCount: number;
  photoCount: number;
  audioCount: number;
  storedBlobCount: number;
  totalBytes: number;
}

function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function findRootJsonEntry(
  archiveFiles: Map<string, Uint8Array>
): { path: string; rootPrefix: string } | null {
  const candidates = ['guide.json', 'trip.json', 'memory.json'];
  // Prefer root-level exact match first.
  for (const name of candidates) {
    if (archiveFiles.has(name)) {
      return { path: name, rootPrefix: '' };
    }
  }
  // Allow one wrapping folder (common when zipping a directory in Finder/Explorer).
  for (const path of archiveFiles.keys()) {
    const slash = path.indexOf('/');
    if (slash > 0 && path.indexOf('/', slash + 1) === -1) {
      const base = path.slice(slash + 1);
      if (candidates.includes(base)) {
        return { path, rootPrefix: path.slice(0, slash + 1) };
      }
    }
  }
  // Fallback: any single JSON file at root or 1-level deep.
  for (const path of archiveFiles.keys()) {
    if (path.toLowerCase().endsWith('.json') && path.split('/').length <= 2) {
      const slash = path.lastIndexOf('/');
      return { path, rootPrefix: slash >= 0 ? path.slice(0, slash + 1) : '' };
    }
  }
  return null;
}

function resolveArchiveBytes(
  archiveFiles: Map<string, Uint8Array>,
  rootPrefix: string,
  relPath: string
): { path: string; bytes: Uint8Array } | null {
  let normalized: string;
  try {
    normalized = normalizeZipPath(relPath);
  } catch {
    return null;
  }
  const withPrefix = rootPrefix ? `${rootPrefix}${normalized}` : normalized;
  const direct = archiveFiles.get(withPrefix) ?? archiveFiles.get(normalized);
  if (direct) {
    return { path: archiveFiles.has(withPrefix) ? withPrefix : normalized, bytes: direct };
  }
  // Case-insensitive match fallback
  const lowerTarget = withPrefix.toLowerCase();
  const lowerNorm = normalized.toLowerCase();
  for (const [key, bytes] of archiveFiles.entries()) {
    const lk = key.toLowerCase();
    if (lk === lowerTarget || lk === lowerNorm) {
      return { path: key, bytes };
    }
  }
  return null;
}

function findMediaFileInArchive(
  archiveFiles: Map<string, Uint8Array>,
  rootPrefix: string,
  packagePath: string | undefined,
  fileName: string,
  kind: 'photo' | 'audio',
  mediaId: string
): { path: string; bytes: Uint8Array } | null {
  if (packagePath) {
    const found = resolveArchiveBytes(archiveFiles, rootPrefix, packagePath);
    if (found) return found;
  }
  const preferredFolders = kind === 'photo' ? ['photos', 'media', 'assets'] : ['audio', 'media'];
  for (const folder of preferredFolders) {
    const found = resolveArchiveBytes(archiveFiles, rootPrefix, `${folder}/${fileName}`);
    if (found) return found;
  }
  // Suffix match against fileName or mediaId inside photos/audio/media folders
  const lowerName = fileName.toLowerCase();
  const lowerId = mediaId.toLowerCase();
  for (const [key, bytes] of archiveFiles.entries()) {
    const lowerKey = key.toLowerCase();
    const base = lowerKey.split('/').pop() ?? lowerKey;
    if (base === lowerName || base.endsWith(`-${lowerName}`) || (lowerId.length > 4 && base.includes(lowerId))) {
      return { path: key, bytes };
    }
  }
  return null;
}

function parseJsonStrict(rawBytes: Uint8Array, label: string): unknown {
  let text: string;
  try {
    text = stripUtf8Bom(strFromU8(rawBytes));
  } catch {
    throw new PackageError('INVALID_JSON', `无法按 UTF-8 读取「${label}」，请确认文件编码正确。`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : '语法错误';
    throw new PackageError('INVALID_JSON', `「${label}」不是合法的 JSON 文件（${detail}）。`);
  }
}

/**
 * Parse and strictly validate an uploaded ZIP or JSON package file (`guide-package`, `trip-export`, or `memory-import`).
 * Produces clear, localized Chinese error messages on corrupted archives, missing fields, or invalid schemas.
 */
export async function parseUploadedPackage(
  input: File | Blob | Uint8Array,
  fileName = 'package',
  mimeType = ''
): Promise<ParsedPackage> {
  let bytes: Uint8Array;
  let effectiveName = fileName;
  let effectiveMime = mimeType;

  if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    bytes = await readBlobBytes(input);
    if (!effectiveMime) effectiveMime = input.type;
    if (typeof File !== 'undefined' && input instanceof File && input.name) {
      effectiveName = input.name;
    }
  }

  if (bytes.byteLength === 0) {
    throw new PackageError('INVALID_JSON', '所选文件为空，请重新选择有效的 ZIP 或 JSON 旅行包。');
  }

  let sourceFormat: 'zip' | 'json' = 'json';
  const archiveFiles = new Map<string, Uint8Array>();
  let rootPrefix = '';
  let rootJsonBytes: Uint8Array;
  let rootJsonLabel = effectiveName;

  if (isZipBytes(bytes, effectiveName, effectiveMime)) {
    sourceFormat = 'zip';
    let unzipped: Record<string, Uint8Array>;
    try {
      unzipped = unzipSync(bytes);
    } catch {
      throw new PackageError(
        'INVALID_ZIP',
        `压缩包「${effectiveName}」已损坏或不是有效的 ZIP 文件，请重新导出后再试。`
      );
    }

    for (const [entryName, data] of Object.entries(unzipped)) {
      if (entryName.endsWith('/') || entryName.startsWith('__MACOSX/')) continue;
      const safePath = normalizeZipPath(entryName);
      archiveFiles.set(safePath, data);
    }

    const rootEntry = findRootJsonEntry(archiveFiles);
    if (!rootEntry) {
      throw new PackageError(
        'MISSING_ROOT_JSON',
        '压缩包内未找到根数据文件（需要包含 guide.json、trip.json 或 memory.json）。'
      );
    }
    rootPrefix = rootEntry.rootPrefix;
    rootJsonLabel = rootEntry.path;
    rootJsonBytes = archiveFiles.get(rootEntry.path)!;
  } else {
    rootJsonBytes = bytes;
  }

  const rawJson = parseJsonStrict(rootJsonBytes, rootJsonLabel);
  if (typeof rawJson !== 'object' || rawJson === null || Array.isArray(rawJson)) {
    throw new PackageError(
      'UNKNOWN_PACKAGE_KIND',
      `「${rootJsonLabel}」顶层必须是 JSON 对象，且包含 packageKind 字段。`
    );
  }

  const kind = (rawJson as Record<string, unknown>).packageKind;
  if (kind === 'guide-package') {
    const result = validateGuidePackage(rawJson);
    if (!result.ok) {
      throw new PackageError(
        'VALIDATION_FAILED',
        `导览包校验未通过：${formatValidationIssues(result.issues)}`,
        result.issues
      );
    }
    return {
      kind: 'guide-package',
      document: result.data,
      sourceFormat,
      fileName: effectiveName,
      archiveFiles,
      rootPrefix
    };
  }

  if (kind === 'trip-export') {
    const result = validateTripExport(rawJson);
    if (!result.ok) {
      throw new PackageError(
        'VALIDATION_FAILED',
        `备份旅行包校验未通过：${formatValidationIssues(result.issues)}`,
        result.issues
      );
    }
    return {
      kind: 'trip-export',
      document: result.data,
      sourceFormat,
      fileName: effectiveName,
      archiveFiles,
      rootPrefix
    };
  }

  if (kind === 'memory-import') {
    const result = validateMemoryImport(rawJson);
    if (!result.ok) {
      throw new PackageError(
        'VALIDATION_FAILED',
        `回忆导回包校验未通过：${formatValidationIssues(result.issues)}`,
        result.issues
      );
    }
    return {
      kind: 'memory-import',
      document: result.data,
      sourceFormat,
      fileName: effectiveName,
      archiveFiles,
      rootPrefix
    };
  }

  throw new PackageError(
    'UNKNOWN_PACKAGE_KIND',
    `无法识别的包类型 packageKind="${String(kind ?? '')}"，目前支持 "guide-package"、"trip-export" 与 "memory-import"。`
  );
}

function bytesToBlob(bytes: Uint8Array, mimeType: string): Blob {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new Blob([copy], { type: mimeType });
}

function extractBaseName(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || 'asset';
}

function rewriteMediaIdReferences(trip: TripArchive, idMap: ReadonlyMap<string, string>): void {
  if (idMap.size === 0) return;

  const mapSrc = (src: string): string => {
    const id = parseMediaIdFromSrc(src);
    if (id && idMap.has(id)) {
      return toMediaSrc(idMap.get(id)!);
    }
    return src;
  };
  const mapImage = (img?: ImageRef) => {
    if (!img) return;
    if (img.mediaId && idMap.has(img.mediaId)) {
      img.mediaId = idMap.get(img.mediaId)!;
    }
    img.src = mapSrc(img.src);
  };

  mapImage(trip.meta.coverImage);
  if (trip.meta.handDrawnMap) {
    trip.meta.handDrawnMap.imageSrc = mapSrc(trip.meta.handDrawnMap.imageSrc);
  }
  for (const city of trip.guide.cities ?? []) {
    mapImage(city.coverImage);
    if (city.handDrawnMap) {
      city.handDrawnMap.imageSrc = mapSrc(city.handDrawnMap.imageSrc);
    }
  }
  for (const place of trip.guide.places) {
    for (const img of place.images ?? []) mapImage(img);
    for (const hl of place.highlights ?? []) {
      for (const img of hl.images ?? []) mapImage(img);
    }
  }
  for (const media of trip.journal.media) {
    if (idMap.has(media.id)) {
      media.id = idMap.get(media.id)!;
    }
  }
  for (const entry of trip.journal.entries) {
    entry.mediaIds = entry.mediaIds.map((id) => idMap.get(id) ?? id);
  }
  for (const section of trip.memory?.sections ?? []) {
    if (section.featuredMediaIds) {
      section.featuredMediaIds = section.featuredMediaIds.map((id) => idMap.get(id) ?? id);
    }
    for (const img of section.featuredImages ?? []) {
      mapImage(img);
    }
  }
}

export interface ImportGuideOrBackupOptions {
  mode: ImportConflictMode;
  /** Optional target trip ID to overwrite when mode === 'overwrite' (defaults to package's own `meta.id`). */
  targetTripId?: string;
  /** When true and importing a `trip-export`, preserve the package's original `meta.updatedAt` (used by cloud sync pull). */
  preserveUpdatedAt?: boolean;
}

/**
 * Import a parsed `guide-package` or `trip-export` into IndexedDB storage.
 * - Restores all bundled offline images (including city/trip hand-drawn maps) and audio Blobs.
 * - In `'new'` mode, generates non-colliding trip/media IDs if needed so existing trips are untouched.
 * - In `'overwrite'` mode, replaces the matching trip and cleans up stale orphan Blobs belonging to that trip.
 */
export async function importGuideOrBackupPackage(
  parsed: ParsedPackage,
  storage: TripStorage,
  options: ImportGuideOrBackupOptions
): Promise<ImportTripResult> {
  if (parsed.kind === 'memory-import') {
    throw new PackageError(
      'WRONG_KIND_FOR_ACTION',
      '这是一个事后整理回忆包（memory-import），请使用「导回 Agent 整理回忆」入口进行非破坏性合并。'
    );
  }

  const nowIso = nowLocalIsoString();
  const baseTrip: TripArchive =
    parsed.kind === 'trip-export'
      ? structuredClone(parsed.document.trip)
      : {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          meta: structuredClone(parsed.document.meta),
          guide: structuredClone(parsed.document.guide),
          journal: { entries: [], media: [] }
        };

  const existingTrips = await storage.listTrips();
  const existingTripIds = new Set(existingTrips.map((t) => t.meta.id));

  let importedAsNewCopy = false;
  let replacedExisting = false;
  let previousTrip: TripArchive | null = null;

  if (options.mode === 'overwrite') {
    const overwriteId = options.targetTripId ?? baseTrip.meta.id;
    previousTrip = await storage.getTrip(overwriteId);
    replacedExisting = Boolean(previousTrip);
    baseTrip.meta.id = overwriteId;
  } else if (existingTripIds.has(baseTrip.meta.id)) {
    importedAsNewCopy = true;
    const baseId = baseTrip.meta.id;
    let nextId = `${baseId}-copy-${Date.now().toString(36).slice(-4)}`;
    let counter = 2;
    while (existingTripIds.has(nextId)) {
      nextId = `${baseId}-copy-${counter}`;
      counter += 1;
    }
    baseTrip.meta.id = nextId;
  }

  const originalUpdatedAt =
    parsed.kind === 'trip-export' ? parsed.document.trip.meta.updatedAt : undefined;
  baseTrip.meta.updatedAt =
    options.preserveUpdatedAt && originalUpdatedAt ? originalUpdatedAt : nowIso;

  // Remap any media IDs that collide with a DIFFERENT trip in IndexedDB.
  const mediaIdRemap = new Map<string, string>();
  const ensureNonCollidingMediaId = async (candidateId: string): Promise<string> => {
    if (mediaIdRemap.has(candidateId)) {
      return mediaIdRemap.get(candidateId)!;
    }
    const existingRecord = await storage.getMedia(candidateId);
    if (existingRecord && existingRecord.tripId !== baseTrip.meta.id) {
      const freshId = createEntityId(existingRecord.kind === 'audio' ? 'media-voice' : 'media-photo');
      mediaIdRemap.set(candidateId, freshId);
      return freshId;
    }
    return candidateId;
  };

  for (const media of baseTrip.journal.media) {
    await ensureNonCollidingMediaId(media.id);
  }
  const collectImageMediaIds = (img?: ImageRef) => {
    const id = extractMediaIdFromImage(img);
    return id ? [id] : [];
  };
  const extraIds: string[] = [
    ...collectImageMediaIds(baseTrip.meta.coverImage),
    ...(baseTrip.meta.handDrawnMap ? [parseMediaIdFromSrc(baseTrip.meta.handDrawnMap.imageSrc) ?? ''] : [])
  ];
  for (const city of baseTrip.guide.cities ?? []) {
    extraIds.push(...collectImageMediaIds(city.coverImage));
    if (city.handDrawnMap) {
      const id = parseMediaIdFromSrc(city.handDrawnMap.imageSrc);
      if (id) extraIds.push(id);
    }
  }
  for (const place of baseTrip.guide.places) {
    for (const img of place.images ?? []) extraIds.push(...collectImageMediaIds(img));
    for (const hl of place.highlights ?? []) {
      for (const img of hl.images ?? []) extraIds.push(...collectImageMediaIds(img));
    }
  }
  for (const section of baseTrip.memory?.sections ?? []) {
    for (const img of section.featuredImages ?? []) extraIds.push(...collectImageMediaIds(img));
  }
  for (const id of extraIds) {
    if (id) await ensureNonCollidingMediaId(id);
  }

  rewriteMediaIdReferences(baseTrip, mediaIdRemap);

  // Restore journal media blobs (photos/, audio/, or legacy media/)
  let restoredPhotoCount = 0;
  let restoredAudioCount = 0;
  let restoredAssetCount = 0;
  const missingMediaIds: string[] = [];
  const savedPathToMediaId = new Map<string, string>();

  for (const media of baseTrip.journal.media) {
    const match = findMediaFileInArchive(
      parsed.archiveFiles,
      parsed.rootPrefix,
      media.packagePath,
      media.fileName,
      media.kind,
      media.id
    );
    if (!match) {
      // In overwrite mode, preserve existing blob if already stored locally
      const existing = await storage.getMedia(media.id);
      if (!existing || existing.tripId !== baseTrip.meta.id) {
        missingMediaIds.push(media.id);
      }
      continue;
    }

    const mimeType = media.mimeType || guessMimeTypeFromPath(match.path);
    const saved = await storage.saveMedia({
      id: media.id,
      tripId: baseTrip.meta.id,
      kind: media.kind,
      mimeType,
      fileName: media.fileName || extractBaseName(match.path),
      blob: bytesToBlob(match.bytes, mimeType),
      capturedAt: media.capturedAt
    });
    media.byteSize = saved.byteSize;
    savedPathToMediaId.set(match.path, media.id);
    if (media.kind === 'photo') {
      restoredPhotoCount += 1;
    } else {
      restoredAudioCount += 1;
    }
  }

  // Restore guide/cover/handDrawnMap/memory assets from ZIP into IndexedDB
  async function restoreAssetRef(
    src: string,
    explicitMediaId?: string,
    isHandDrawnMap = false
  ): Promise<{ src: string; mediaId?: string }> {
    if (!src || isExternalOrDataSrc(src)) {
      return { src, mediaId: explicitMediaId };
    }
    const existingLocalId = explicitMediaId ?? parseMediaIdFromSrc(src);
    if (existingLocalId) {
      const existingRecord = await storage.getMedia(existingLocalId);
      if (existingRecord && existingRecord.tripId === baseTrip.meta.id) {
        return { src: toMediaSrc(existingLocalId), mediaId: existingLocalId };
      }
    }

    if (parsed.archiveFiles.size === 0) {
      return { src, mediaId: explicitMediaId };
    }

    const resolved = resolveArchiveBytes(parsed.archiveFiles, parsed.rootPrefix, src);
    if (!resolved) {
      return { src, mediaId: explicitMediaId };
    }

    const alreadySavedId = savedPathToMediaId.get(resolved.path);
    if (alreadySavedId) {
      return { src: toMediaSrc(alreadySavedId), mediaId: alreadySavedId };
    }

    const mimeType = guessMimeTypeFromPath(resolved.path);
    let targetMediaId = existingLocalId ?? createEntityId(isHandDrawnMap ? 'media-map' : 'media-asset');
    const colliding = await storage.getMedia(targetMediaId);
    if (colliding && colliding.tripId !== baseTrip.meta.id) {
      targetMediaId = createEntityId(isHandDrawnMap ? 'media-map' : 'media-asset');
    }

    await storage.saveMedia({
      id: targetMediaId,
      tripId: baseTrip.meta.id,
      kind: 'photo',
      mimeType,
      fileName: extractBaseName(resolved.path),
      blob: bytesToBlob(resolved.bytes, mimeType),
      capturedAt: nowIso
    });
    savedPathToMediaId.set(resolved.path, targetMediaId);
    restoredAssetCount += 1;
    return { src: toMediaSrc(targetMediaId), mediaId: targetMediaId };
  }

  async function restoreImageRef(img?: ImageRef, allowSettingMediaId = true): Promise<void> {
    if (!img) return;
    const restored = await restoreAssetRef(img.src, img.mediaId);
    img.src = restored.src;
    if (allowSettingMediaId && restored.mediaId) {
      img.mediaId = restored.mediaId;
    }
  }

  await restoreImageRef(baseTrip.meta.coverImage);
  if (baseTrip.meta.handDrawnMap) {
    const restored = await restoreAssetRef(baseTrip.meta.handDrawnMap.imageSrc, undefined, true);
    baseTrip.meta.handDrawnMap.imageSrc = restored.src;
  }
  for (const city of baseTrip.guide.cities ?? []) {
    await restoreImageRef(city.coverImage);
    if (city.handDrawnMap) {
      const restored = await restoreAssetRef(city.handDrawnMap.imageSrc, undefined, true);
      city.handDrawnMap.imageSrc = restored.src;
    }
  }
  for (const place of baseTrip.guide.places) {
    for (const img of place.images ?? []) await restoreImageRef(img);
    for (const hl of place.highlights ?? []) {
      for (const img of hl.images ?? []) await restoreImageRef(img);
    }
  }
  const journalMediaIds = new Set(baseTrip.journal.media.map((m) => m.id));
  for (const section of baseTrip.memory?.sections ?? []) {
    for (const img of section.featuredImages ?? []) {
      const shouldSetMediaId = Boolean(img.mediaId && journalMediaIds.has(img.mediaId));
      await restoreImageRef(img, shouldSetMediaId);
    }
  }

  const savedTrip = await storage.saveTrip(baseTrip);

  // If overwriting an existing trip, safely remove any old orphan media Blobs that are no longer referenced.
  if (previousTrip) {
    await deleteUnreferencedMedia(storage, savedTrip, collectReferencedMediaIds(previousTrip));
  }

  return {
    trip: savedTrip,
    importedAsNewCopy,
    replacedExisting,
    restoredPhotoCount,
    restoredAudioCount,
    restoredAssetCount,
    missingMediaIds
  };
}

/**
 * Non-destructively merge a parsed `memory-import` package into an existing target trip.
 * Strictly preserves `guide`, `journal.entries`, `journal.media`, and all existing raw media Blobs.
 */
export async function importMemoryIntoTrip(
  parsed: ParsedPackage,
  targetTrip: TripArchive,
  storage: TripStorage
): Promise<ImportMemoryResult> {
  if (parsed.kind !== 'memory-import') {
    throw new PackageError(
      'WRONG_KIND_FOR_ACTION',
      `所选文件类型为「${parsed.kind}」，请先使用「导入导览包 / 备份」入口，或选择包含 packageKind="memory-import" 的 memory.json。`
    );
  }

  const doc: MemoryImportDocument = structuredClone(parsed.document);
  if (doc.tripId !== targetTrip.meta.id) {
    throw new PackageError(
      'TRIP_ID_MISMATCH',
      `回忆导回包的目标行程 ID（"${doc.tripId}"）与当前行程（"${targetTrip.meta.id}"）不一致。请先切换到对应行程，或检查 memory.json 中的 tripId 字段。`
    );
  }

  const nowIso = nowLocalIsoString();
  const updatedExistingMemory = Boolean(targetTrip.memory);

  // Pre-validate non-destructive merge BEFORE writing any supplemental asset Blobs to IndexedDB.
  try {
    mergeMemoryLayer(targetTrip, doc, nowIso);
  } catch (err) {
    throw new PackageError(
      'VALIDATION_FAILED',
      err instanceof Error ? err.message : '回忆包与当前行程引用不匹配，无法合并。'
    );
  }

  // Optional supplemental assets inside a memory-import ZIP (stored with `src: "media:<id>"` without setting `mediaId`,
  // keeping `journal.media` strictly untouched while still passing validation & rendering offline via MediaImage).
  let restoredAssetCount = 0;
  const savedAssetPathToId = new Map<string, string>();
  if (parsed.archiveFiles.size > 0) {
    for (const section of doc.memory.sections) {
      for (const img of section.featuredImages ?? []) {
        if (img.mediaId || !img.src || isExternalOrDataSrc(img.src) || parseMediaIdFromSrc(img.src)) continue;
        const resolved = resolveArchiveBytes(parsed.archiveFiles, parsed.rootPrefix, img.src);
        if (!resolved) continue;

        let assetId = savedAssetPathToId.get(resolved.path);
        if (!assetId) {
          assetId = createEntityId('media-mem');
          const mimeType = guessMimeTypeFromPath(resolved.path);
          await storage.saveMedia({
            id: assetId,
            tripId: targetTrip.meta.id,
            kind: 'photo',
            mimeType,
            fileName: extractBaseName(resolved.path),
            blob: bytesToBlob(resolved.bytes, mimeType),
            capturedAt: nowIso
          });
          savedAssetPathToId.set(resolved.path, assetId);
          restoredAssetCount += 1;
        }
        img.src = toMediaSrc(assetId);
        // Do not overwrite img.mediaId if absent (memory-only supplemental asset does not belong to journal.media).
      }
    }
  }

  const mergedTrip = mergeMemoryLayer(targetTrip, doc, nowIso);
  const savedTrip = await storage.saveTrip(mergedTrip);

  return {
    trip: savedTrip,
    restoredAssetCount,
    updatedExistingMemory
  };
}

/** Calculate local storage footprint for the current trip (for backup reminders & Transfer modal stats). */
export async function computeTripStorageStats(
  trip: TripArchive,
  storage: TripStorage
): Promise<TripStorageStats> {
  const records = await storage.listMediaByTrip(trip.meta.id);
  const totalBytes = records.reduce((sum, rec) => sum + (rec.byteSize || rec.blob.size || 0), 0);
  return {
    entryCount: trip.journal.entries.length,
    photoCount: trip.journal.media.filter((m) => m.kind === 'photo').length,
    audioCount: trip.journal.media.filter((m) => m.kind === 'audio').length,
    storedBlobCount: records.length,
    totalBytes
  };
}
