import fs from 'node:fs';
import path from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_ROME_TRIP, createSampleRomeMedia } from '../src/data/index.ts';
import {
  GUIDE_AGENT_PROMPT,
  MEMORY_AGENT_PROMPT,
  PackageError,
  exportTripToZip,
  importGuideOrBackupPackage,
  importMemoryIntoTrip,
  parseUploadedPackage
} from '../src/services/packager/index.ts';
import { IndexedDbTripStorage, readBlobBytes } from '../src/storage/index.ts';
import {
  CURRENT_SCHEMA_VERSION,
  validateTripArchive,
  validateTripExport
} from '../src/types/index.ts';
import type {
  GuidePackageDocument,
  MemoryImportDocument,
  TripArchive
} from '../src/types/index.ts';

function createMemoryStorage(): IndexedDbTripStorage {
  return new IndexedDbTripStorage({
    dbName: `tg-packager-test-${Math.random().toString(36).slice(2)}`,
    idbFactory: new IDBFactory()
  });
}

describe('Packager Service: Dual-Friendly ZIP Export, Import & Non-Destructive Memory Merge', () => {
  let storageA: IndexedDbTripStorage;
  let storageB: IndexedDbTripStorage;

  beforeEach(() => {
    storageA = createMemoryStorage();
    storageB = createMemoryStorage();
  });

  afterEach(() => {
    storageA.close();
    storageB.close();
  });

  it('keeps GUIDE_AGENT_PROMPT and MEMORY_AGENT_PROMPT strictly aligned with docs/package-spec.md', () => {
    const specText = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/package-spec.md'),
      'utf8'
    );
    expect(specText.replace(/\r\n/g, '\n')).toContain(GUIDE_AGENT_PROMPT.trim());
    expect(specText.replace(/\r\n/g, '\n')).toContain(MEMORY_AGENT_PROMPT.trim());
  });

  it('exports a dual-friendly ZIP and restores structure, photos, audio, hand-drawn maps, and city theme overrides losslessly after clearing storage', async () => {
    const trip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    trip.meta.id = 'italy-roundtrip-2026';
    trip.meta.themeId = 'italy-terracotta';
    trip.meta.themeOverride = { accentPrimary: '#A53D2A' };

    const customMapBytes = strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>');
    const cityMapBytes = strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"></svg>');
    const placePhotoBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

    await storageA.saveMedia({
      id: 'media-trip-map',
      tripId: trip.meta.id,
      kind: 'photo',
      mimeType: 'image/svg+xml',
      fileName: 'italy-map.svg',
      blob: new Blob([customMapBytes], { type: 'image/svg+xml' }),
      capturedAt: '2026-05-10T10:00:00+02:00'
    });
    await storageA.saveMedia({
      id: 'media-venice-map',
      tripId: trip.meta.id,
      kind: 'photo',
      mimeType: 'image/svg+xml',
      fileName: 'venice-map.svg',
      blob: new Blob([cityMapBytes], { type: 'image/svg+xml' }),
      capturedAt: '2026-05-10T10:05:00+02:00'
    });
    await storageA.saveMedia({
      id: 'media-guide-photo',
      tripId: trip.meta.id,
      kind: 'photo',
      mimeType: 'image/png',
      fileName: 'basilica-facade.png',
      blob: new Blob([placePhotoBytes], { type: 'image/png' }),
      capturedAt: '2026-05-10T10:10:00+02:00'
    });

    trip.meta.handDrawnMap = {
      imageSrc: 'media:media-trip-map',
      title: '全行程手绘底图',
      bounds: { north: 45.5, south: 41.8, east: 12.6, west: 12.2 }
    };
    trip.guide.cities = [
      { id: 'rome', name: '罗马', summary: '古城漫步' },
      {
        id: 'venice',
        name: '威尼斯',
        themeId: 'egypt-lapis',
        themeOverride: { accentSecondary: '#C89B3C' },
        handDrawnMap: {
          imageSrc: 'media:media-venice-map',
          bounds: { north: 45.46, south: 45.41, east: 12.37, west: 12.30 }
        }
      }
    ];
    trip.guide.places[0].images = [
      { src: 'media:media-guide-photo', mediaId: 'media-guide-photo', alt: '教堂立面本地图' }
    ];

    const sampleSeeds = createSampleRomeMedia(trip.meta.id);
    for (const seed of sampleSeeds) {
      await storageA.saveMedia(seed);
    }
    await storageA.saveTrip(trip);

    // 1. Export dual-friendly ZIP
    const exported = await exportTripToZip(trip, storageA, {
      exportedAt: '2026-05-16T12:00:00+08:00',
      bundleStaticAssets: false
    });
    expect(exported.stats.photoCount).toBe(1);
    expect(exported.stats.audioCount).toBe(1);
    expect(exported.stats.assetCount).toBe(3);
    expect(exported.stats.missingMediaIds).toEqual([]);

    // Inspect ZIP entries directly
    const unzipped = unzipSync(exported.bytes);
    const entryNames = Object.keys(unzipped);
    expect(entryNames).toContain('trip.json');
    expect(entryNames).toContain('AGENT_DIGEST.md');
    expect(entryNames).toContain('HOW_TO_CURATE_MEMORY.md');

    const photoEntry = entryNames.find((n) => n.startsWith('photos/'));
    const audioEntry = entryNames.find((n) => n.startsWith('audio/'));
    expect(photoEntry).toBeDefined();
    expect(audioEntry).toBeDefined();
    expect(entryNames.filter((n) => n.startsWith('assets/')).length).toBe(3);

    const parsedExportJson = JSON.parse(strFromU8(unzipped['trip.json']));
    expect(validateTripExport(parsedExportJson).ok).toBe(true);

    const digestText = strFromU8(unzipped['AGENT_DIGEST.md']);
    expect(digestText).toContain(trip.meta.id);
    expect(digestText).toContain(photoEntry!);
    expect(digestText).toContain(audioEntry!);
    expect(digestText).toContain('2026-05-12T08:42:15+02:00');
    expect(digestText).toContain('2026-05-12T18:04:30+02:00');
    expect(digestText).toContain('jr-st-peters-baldacchino');
    expect(digestText).toContain('jr-tiber-bookstall-freeform');

    const readmeText = strFromU8(unzipped['HOW_TO_CURATE_MEMORY.md']);
    expect(readmeText).toContain(trip.meta.id);
    expect(readmeText).toContain('memory.json');

    // 2. Import into a COMPLETELY EMPTY IndexedDB storage (storageB)
    const parsed = await parseUploadedPackage(exported.bytes, exported.fileName, 'application/zip');
    expect(parsed.kind).toBe('trip-export');

    const imported = await importGuideOrBackupPackage(parsed, storageB, { mode: 'new' });
    expect(imported.importedAsNewCopy).toBe(false);
    expect(imported.restoredPhotoCount).toBe(1);
    expect(imported.restoredAudioCount).toBe(1);
    expect(imported.restoredAssetCount).toBe(3);
    expect(imported.missingMediaIds).toEqual([]);

    const restored = await storageB.getTrip(trip.meta.id);
    expect(restored).not.toBeNull();
    expect(validateTripArchive(restored!).ok).toBe(true);
    expect(restored!.meta.themeId).toBe('italy-terracotta');
    expect(restored!.meta.themeOverride).toEqual({ accentPrimary: '#A53D2A' });
    expect(restored!.guide.cities?.[1].themeId).toBe('egypt-lapis');
    expect(restored!.guide.cities?.[1].themeOverride).toEqual({ accentSecondary: '#C89B3C' });
    expect(restored!.memory?.title).toBe(trip.memory?.title);

    // Byte-for-byte check for restored photo & audio & hand-drawn maps
    const origPhoto = await storageA.getMedia('media-sample-baldacchino-sketch');
    const newPhoto = await storageB.getMedia('media-sample-baldacchino-sketch');
    expect(await readBlobBytes(newPhoto!.blob)).toEqual(await readBlobBytes(origPhoto!.blob));

    const origAudio = await storageA.getMedia('media-sample-tiber-ambient');
    const newAudio = await storageB.getMedia('media-sample-tiber-ambient');
    expect(await readBlobBytes(newAudio!.blob)).toEqual(await readBlobBytes(origAudio!.blob));

    const restoredGuideImg = restored!.guide.places[0].images![0];
    expect(restoredGuideImg.src.startsWith('media:')).toBe(true);
    const restoredGuideBlob = await storageB.getMedia(restoredGuideImg.mediaId!);
    expect(await readBlobBytes(restoredGuideBlob!.blob)).toEqual(placePhotoBytes);

    const restoredCityMapSrc = restored!.guide.cities![1].handDrawnMap!.imageSrc;
    expect(restoredCityMapSrc.startsWith('media:')).toBe(true);
    const restoredCityMapBlob = await storageB.getMedia(restoredCityMapSrc.slice('media:'.length));
    expect(Array.from(await readBlobBytes(restoredCityMapBlob!.blob))).toEqual(
      Array.from(cityMapBytes)
    );

    // 3. Re-importing the same ZIP as a NEW copy isolates tripId & mediaIds without clobbering original
    const copyImport = await importGuideOrBackupPackage(parsed, storageB, { mode: 'new' });
    expect(copyImport.importedAsNewCopy).toBe(true);
    expect(copyImport.trip.meta.id).not.toBe(trip.meta.id);
    const origStillOwned = await storageB.getMedia('media-sample-tiber-ambient');
    expect(origStillOwned?.tripId).toBe(trip.meta.id);
    const copyAudioId = copyImport.trip.journal.media.find((m) => m.kind === 'audio')!.id;
    expect(copyAudioId).not.toBe('media-sample-tiber-ambient');
    const copyAudioRecord = await storageB.getMedia(copyAudioId);
    expect(copyAudioRecord?.tripId).toBe(copyImport.trip.meta.id);
  });

  it('imports a pre-trip guide-package ZIP wrapped in a subfolder and restores offline assets', async () => {
    const guideDoc: GuidePackageDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'guide-package',
      exportedAt: '2026-04-20T09:00:00+08:00',
      meta: {
        id: 'kyoto-autumn-2026',
        title: '京都红叶慢游',
        destination: '京都',
        startDate: '2026-11-18',
        endDate: '2026-11-20',
        themeId: 'japan-washi',
        createdAt: '2026-04-20T09:00:00+08:00',
        updatedAt: '2026-04-20T09:00:00+08:00',
        coverImage: { src: 'assets/kyoto-cover.svg', alt: '京都红叶封面' }
      },
      guide: {
        overview: '三天京都庭院与町家咖啡步行。',
        accommodations: [],
        transports: [],
        places: [
          {
            id: 'place-kiyomizu',
            name: '清水寺',
            category: 'attraction',
            summary: '木造悬空舞台远眺京都盆地。',
            coordinates: { lat: 34.9949, lng: 135.785 },
            images: [{ src: 'assets/kyoto-cover.svg', alt: '复用封面图' }]
          }
        ],
        days: [
          {
            dayNumber: 1,
            date: '2026-11-18',
            title: '东山散步',
            items: [{ id: 'd1-i1', title: '清水寺清晨', placeId: 'place-kiyomizu' }]
          }
        ]
      }
    };
    const svgBytes = strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"></svg>');
    const wrappedZip = zipSync({
      'kyoto-guide/guide.json': strToU8(JSON.stringify(guideDoc)),
      'kyoto-guide/assets/kyoto-cover.svg': svgBytes
    });

    const parsed = await parseUploadedPackage(wrappedZip, 'kyoto.zip', 'application/zip');
    expect(parsed.kind).toBe('guide-package');
    const result = await importGuideOrBackupPackage(parsed, storageA, { mode: 'new' });
    expect(result.trip.meta.themeId).toBe('japan-washi');
    // Shared asset path should be deduplicated and stored once
    expect(result.restoredAssetCount).toBe(1);
    expect(result.trip.meta.coverImage?.mediaId).toBe(
      result.trip.guide.places[0].images?.[0].mediaId
    );
  });

  it('supports legacy media/ directory paths on trip-export import', async () => {
    const trip = structuredClone(SAMPLE_ROME_TRIP);
    trip.journal.media = trip.journal.media.map((m) =>
      m.id === 'media-sample-tiber-ambient'
        ? { ...m, packagePath: 'media/tiber-sunset-accordion.wav' }
        : { ...m, packagePath: 'media/baldacchino-morning-light.svg' }
    );
    const sampleSeeds = createSampleRomeMedia(trip.meta.id);
    const photoBytes = await readBlobBytes(sampleSeeds[0].blob);
    const audioBytes = await readBlobBytes(sampleSeeds[1].blob);
    const legacyZip = zipSync({
      'trip.json': strToU8(
        JSON.stringify({
          schemaVersion: CURRENT_SCHEMA_VERSION,
          packageKind: 'trip-export',
          exportedAt: '2026-05-16T08:00:00Z',
          trip
        })
      ),
      'media/baldacchino-morning-light.svg': photoBytes,
      'media/tiber-sunset-accordion.wav': audioBytes
    });

    const parsed = await parseUploadedPackage(legacyZip, 'legacy.zip');
    const imported = await importGuideOrBackupPackage(parsed, storageA, { mode: 'new' });
    expect(imported.restoredPhotoCount).toBe(1);
    expect(imported.restoredAudioCount).toBe(1);
    expect(imported.missingMediaIds).toEqual([]);
  });

  it('non-destructively merges memory-import packages repeatedly while preserving raw guide, notes, photos, and audio', async () => {
    const originalTrip = structuredClone(SAMPLE_ROME_TRIP);
    delete originalTrip.memory;
    const sampleSeeds = createSampleRomeMedia(originalTrip.meta.id);
    for (const seed of sampleSeeds) {
      await storageA.saveMedia(seed);
    }
    await storageA.saveTrip(originalTrip);

    const origPhotoBytes = await readBlobBytes(sampleSeeds[0].blob);
    const origAudioBytes = await readBlobBytes(sampleSeeds[1].blob);

    // First import: JSON memory-import
    const memoryV1: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-18T12:00:00+08:00',
      tripId: originalTrip.meta.id,
      memory: {
        title: '罗马初稿回忆 v1',
        summary: '第一版精编回忆摘要。',
        organization: 'by-day',
        sections: [
          {
            id: 'sec-v1',
            dayNumber: 2,
            title: '初稿章节',
            paragraphs: ['清晨阳光穿过穹顶。'],
            placeIds: ['place-st-peters-basilica'],
            journalEntryIds: ['jr-st-peters-baldacchino'],
            featuredMediaIds: ['media-sample-baldacchino-sketch', 'media-sample-tiber-ambient']
          }
        ]
      }
    };
    const parsedV1 = await parseUploadedPackage(strToU8(JSON.stringify(memoryV1)), 'memory-v1.json');
    const mergedV1 = await importMemoryIntoTrip(parsedV1, originalTrip, storageA);
    expect(mergedV1.updatedExistingMemory).toBe(false);
    expect(mergedV1.trip.memory?.title).toBe('罗马初稿回忆 v1');

    // Second import: ZIP memory-import with supplemental illustration asset
    const extraArtBytes = strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"></svg>');
    const memoryV2: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-19T12:00:00+08:00',
      tripId: originalTrip.meta.id,
      memory: {
        title: '罗马精修回忆 v2',
        summary: '第二版精修回忆摘要，补充手绘插图。',
        organization: 'mixed',
        sections: [
          {
            id: 'sec-v2',
            title: '精修章节',
            themeLabel: '光影与河风',
            paragraphs: ['我们再次翻开那些现场碎片。'],
            pullQuote: '石板路记得每一个黄昏。',
            placeIds: ['place-st-peters-basilica', 'place-da-enzo'],
            journalEntryIds: ['jr-st-peters-baldacchino', 'jr-tiber-bookstall-freeform'],
            featuredMediaIds: ['media-sample-baldacchino-sketch', 'media-sample-tiber-ambient'],
            featuredImages: [{ src: 'assets/extra-sketch.svg', alt: '补充手绘插图' }]
          }
        ],
        importMeta: {
          importedAt: '2026-05-19T12:00:00+08:00',
          curatedBy: 'External Agent v2'
        }
      }
    };
    const memoryV2Zip = zipSync({
      'memory.json': strToU8(JSON.stringify(memoryV2)),
      'assets/extra-sketch.svg': extraArtBytes
    });
    const parsedV2 = await parseUploadedPackage(memoryV2Zip, 'memory-v2.zip', 'application/zip');
    const mergedV2 = await importMemoryIntoTrip(parsedV2, mergedV1.trip, storageA);

    expect(mergedV2.updatedExistingMemory).toBe(true);
    expect(mergedV2.restoredAssetCount).toBe(1);
    expect(mergedV2.trip.memory?.title).toBe('罗马精修回忆 v2');
    expect(validateTripArchive(mergedV2.trip).ok).toBe(true);

    // Raw guide, journal entries, journal media metadata, and original Blobs must be 100% untouched!
    expect(mergedV2.trip.guide).toEqual(originalTrip.guide);
    expect(mergedV2.trip.journal.entries).toEqual(originalTrip.journal.entries);
    expect(mergedV2.trip.journal.media).toEqual(originalTrip.journal.media);

    const stillPhoto = await storageA.getMedia('media-sample-baldacchino-sketch');
    const stillAudio = await storageA.getMedia('media-sample-tiber-ambient');
    expect(await readBlobBytes(stillPhoto!.blob)).toEqual(origPhotoBytes);
    expect(await readBlobBytes(stillAudio!.blob)).toEqual(origAudioBytes);

    // Supplemental image is stored via src="media:<id>" without setting mediaId (keeps journal.media pure)
    const extraRef = mergedV2.trip.memory!.sections[0].featuredImages![0];
    expect(extraRef.src.startsWith('media:')).toBe(true);
    expect(extraRef.mediaId).toBeUndefined();
    const extraBlob = await storageA.getMedia(extraRef.src.slice('media:'.length));
    expect(Array.from(await readBlobBytes(extraBlob!.blob))).toEqual(Array.from(extraArtBytes));
  });

  it('roundtrips supplemental memory illustrations via ZIP export/import and deletes orphaned supplemental blobs on overwrite', async () => {
    const baseTrip = structuredClone(SAMPLE_ROME_TRIP);
    delete baseTrip.memory;
    const sampleSeeds = createSampleRomeMedia(baseTrip.meta.id);
    for (const seed of sampleSeeds) {
      await storageA.saveMedia(seed);
    }
    await storageA.saveTrip(baseTrip);

    const extraArtBytes = strToU8(
      '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60"/></svg>'
    );
    const memoryWithExtra: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-19T12:00:00+08:00',
      tripId: baseTrip.meta.id,
      memory: {
        title: '带补充插图的回忆',
        summary: '验证补充插图往返与覆盖清理。',
        organization: 'by-day',
        sections: [
          {
            id: 'sec-extra',
            dayNumber: 2,
            title: '补充插图章',
            paragraphs: ['保留手绘补充插图。'],
            featuredImages: [{ src: 'assets/extra-sketch.svg', alt: '补充插图' }]
          }
        ]
      }
    };
    const parsedMem = await parseUploadedPackage(
      zipSync({
        'memory.json': strToU8(JSON.stringify(memoryWithExtra)),
        'assets/extra-sketch.svg': extraArtBytes
      }),
      'memory-extra.zip',
      'application/zip'
    );
    const merged = await importMemoryIntoTrip(parsedMem, baseTrip, storageA);
    expect(merged.restoredAssetCount).toBe(1);

    // Export ZIP and re-import into empty storageB
    const exportedWithExtra = await exportTripToZip(merged.trip, storageA, {
      exportedAt: '2026-05-20T09:00:00+08:00',
      bundleStaticAssets: false
    });
    expect(exportedWithExtra.stats.assetCount).toBe(1);

    const parsedExportWithExtra = await parseUploadedPackage(
      exportedWithExtra.bytes,
      exportedWithExtra.fileName,
      'application/zip'
    );
    const restoredWithExtra = await importGuideOrBackupPackage(parsedExportWithExtra, storageB, {
      mode: 'new'
    });
    const restoredExtraRef = restoredWithExtra.trip.memory!.sections[0].featuredImages![0];
    expect(restoredExtraRef.src.startsWith('media:')).toBe(true);
    expect(restoredExtraRef.mediaId).toBeUndefined();
    const restoredExtraId = restoredExtraRef.src.slice('media:'.length);
    const restoredExtraBlob = await storageB.getMedia(restoredExtraId);
    expect(restoredExtraBlob).not.toBeNull();
    expect(Array.from(await readBlobBytes(restoredExtraBlob!.blob))).toEqual(
      Array.from(extraArtBytes)
    );

    // Export a newer snapshot without the supplemental illustration and overwrite storageB
    const updatedTrip = structuredClone(restoredWithExtra.trip);
    updatedTrip.memory!.sections[0].featuredImages = [];
    const exportedWithoutExtra = await exportTripToZip(updatedTrip, storageB, {
      exportedAt: '2026-05-21T09:00:00+08:00',
      bundleStaticAssets: false
    });
    const parsedWithoutExtra = await parseUploadedPackage(
      exportedWithoutExtra.bytes,
      exportedWithoutExtra.fileName,
      'application/zip'
    );
    const overwritten = await importGuideOrBackupPackage(parsedWithoutExtra, storageB, {
      mode: 'overwrite'
    });
    expect(overwritten.replacedExisting).toBe(true);

    // Orphan supplemental illustration Blob must be cleaned up, while journal media stays intact
    expect(await storageB.getMedia(restoredExtraId)).toBeNull();
    expect(await storageB.getMedia('media-sample-baldacchino-sketch')).not.toBeNull();
    expect(await storageB.getMedia('media-sample-tiber-ambient')).not.toBeNull();
  });

  it('skips creating duplicate media-mem blobs when a memory-import featuredImage already specifies mediaId', async () => {
    const trip = structuredClone(SAMPLE_ROME_TRIP);
    const sampleSeeds = createSampleRomeMedia(trip.meta.id);
    for (const seed of sampleSeeds) {
      await storageA.saveMedia(seed);
    }
    await storageA.saveTrip(trip);
    const beforeBlobs = await storageA.listMediaByTrip(trip.meta.id);

    const dupMemory: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-20T12:00:00+08:00',
      tripId: trip.meta.id,
      memory: {
        title: '带既有 mediaId 的回忆',
        summary: '不应重复写入 media-mem Blob。',
        organization: 'by-day',
        sections: [
          {
            id: 'sec-existing-media',
            dayNumber: 2,
            title: '引用原片',
            paragraphs: ['直接引用已有原片。'],
            featuredImages: [
              {
                mediaId: 'media-sample-baldacchino-sketch',
                src: 'assets/duplicate-attempt.svg',
                alt: '引用已有原片'
              }
            ]
          }
        ]
      }
    };
    const dupZip = zipSync({
      'memory.json': strToU8(JSON.stringify(dupMemory)),
      'assets/duplicate-attempt.svg': strToU8(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"></svg>'
      )
    });
    const parsedDup = await parseUploadedPackage(dupZip, 'memory-dup.zip', 'application/zip');
    const result = await importMemoryIntoTrip(parsedDup, trip, storageA);

    expect(result.restoredAssetCount).toBe(0);
    const savedRef = result.trip.memory!.sections[0].featuredImages![0];
    expect(savedRef.mediaId).toBe('media-sample-baldacchino-sketch');
    expect(savedRef.src).toBe('assets/duplicate-attempt.svg');
    const afterBlobs = await storageA.listMediaByTrip(trip.meta.id);
    expect(afterBlobs.length).toBe(beforeBlobs.length);
  });

  it('rejects corrupted ZIPs, invalid JSON, missing fields, path traversal, and mismatched tripIds with clear Chinese errors', async () => {
    // 1. Corrupted ZIP bytes
    await expect(
      parseUploadedPackage(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00]), 'broken.zip')
    ).rejects.toMatchObject({ name: 'PackageError', code: 'INVALID_ZIP' });

    // 2. ZIP missing root JSON
    const emptyZip = zipSync({ 'notes.txt': strToU8('hello') });
    await expect(parseUploadedPackage(emptyZip, 'no-root.zip')).rejects.toMatchObject({
      code: 'MISSING_ROOT_JSON'
    });

    // 3. Invalid JSON syntax
    await expect(
      parseUploadedPackage(strToU8('{ bad json'), 'broken.json')
    ).rejects.toMatchObject({ code: 'INVALID_JSON' });

    // 4. Schema validation failure (missing fields)
    await expect(
      parseUploadedPackage(
        strToU8(JSON.stringify({ schemaVersion: '1.0.0', packageKind: 'guide-package' })),
        'incomplete.json'
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // 5. Path traversal attempt in ZIP
    const evilZip = zipSync({ '../escape.json': strToU8('{}') });
    await expect(parseUploadedPackage(evilZip, 'evil.zip')).rejects.toMatchObject({
      code: 'UNSAFE_PATH'
    });

    // 6. Mismatched tripId on memory import
    const wrongTripMemory: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-19T00:00:00Z',
      tripId: 'some-other-trip',
      memory: {
        title: '错误目标',
        summary: '测试不匹配',
        organization: 'by-day',
        sections: [{ id: 's1', title: '章节', paragraphs: ['内容'] }]
      }
    };
    const parsedWrong = await parseUploadedPackage(
      strToU8(JSON.stringify(wrongTripMemory)),
      'wrong.json'
    );
    await expect(
      importMemoryIntoTrip(parsedWrong, SAMPLE_ROME_TRIP, storageA)
    ).rejects.toBeInstanceOf(PackageError);
    await expect(
      importMemoryIntoTrip(parsedWrong, SAMPLE_ROME_TRIP, storageA)
    ).rejects.toMatchObject({ code: 'TRIP_ID_MISMATCH' });
  });
});
