import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import {
  CURRENT_SCHEMA_VERSION,
  mergeMemoryLayer,
  validateGuidePackage,
  validateMemoryImport,
  validateTripArchive,
  validateTripExport
} from '../src/types/index.ts';
import type {
  GuidePackageDocument,
  MemoryImportDocument,
  TripArchive,
  TripExportDocument
} from '../src/types/index.ts';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

describe('Three-Layer TripArchive Data Model & Validation', () => {
  it('validates the built-in Rome & Vatican sample trip with complete three-layer fidelity', () => {
    const result = validateTripArchive(SAMPLE_ROME_TRIP);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);

    // Logistics: hotel & trains
    expect(SAMPLE_ROME_TRIP.guide.accommodations.length).toBeGreaterThanOrEqual(1);
    expect(
      SAMPLE_ROME_TRIP.guide.transports.filter((t) => t.mode === 'train').length
    ).toBeGreaterThanOrEqual(1);
    expect(SAMPLE_ROME_TRIP.guide.days.length).toBeGreaterThanOrEqual(3);

    // St. Peter's Basilica with fine-grained highlights (Baldacchino & Pietà) and offline assets
    const basilica = SAMPLE_ROME_TRIP.guide.places.find(
      (p) => p.id === 'place-st-peters-basilica'
    );
    expect(basilica).toBeDefined();
    const highlightIds = (basilica?.highlights ?? []).map((h) => h.id);
    expect(highlightIds).toContain('hl-bernini-baldacchino');
    expect(highlightIds).toContain('hl-michelangelo-pieta');

    // Verify all referenced offline sample assets physically exist under public/
    const assetPaths: string[] = [];
    if (SAMPLE_ROME_TRIP.meta.coverImage) assetPaths.push(SAMPLE_ROME_TRIP.meta.coverImage.src);
    if (SAMPLE_ROME_TRIP.meta.handDrawnMap) assetPaths.push(SAMPLE_ROME_TRIP.meta.handDrawnMap.imageSrc);
    for (const place of SAMPLE_ROME_TRIP.guide.places) {
      for (const img of place.images ?? []) assetPaths.push(img.src);
      for (const hl of place.highlights ?? []) {
        for (const img of hl.images ?? []) assetPaths.push(img.src);
      }
    }
    expect(assetPaths.length).toBeGreaterThanOrEqual(5);
    for (const rel of assetPaths) {
      const normalized = rel.replace(/^\.\//, '');
      expect(fs.existsSync(path.join(PUBLIC_DIR, normalized))).toBe(true);
    }

    // Authentic restaurant with recommended dishes
    const restaurant = SAMPLE_ROME_TRIP.guide.places.find((p) => p.category === 'restaurant');
    expect(restaurant).toBeDefined();
    expect((restaurant?.recommendedDishes ?? []).length).toBeGreaterThanOrEqual(3);

    // Layer 2: both place-bound and unbound/ad-hoc entries with real timestamps
    expect(SAMPLE_ROME_TRIP.journal.entries.some((e) => Boolean(e.placeId))).toBe(true);
    expect(
      SAMPLE_ROME_TRIP.journal.entries.some((e) => !e.placeId && Boolean(e.adHocPlaceName))
    ).toBe(true);

    // Layer 3: sample memory layer present
    expect(SAMPLE_ROME_TRIP.memory).toBeDefined();
    expect(SAMPLE_ROME_TRIP.memory?.sections.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects unsupported schemaVersion, invalid dates, invalid themeId, and bad map bounds', () => {
    const broken = structuredClone(SAMPLE_ROME_TRIP) as unknown as Record<string, unknown>;
    broken.schemaVersion = '2.0.0';
    const meta = broken.meta as Record<string, unknown>;
    meta.startDate = '2026-05-15';
    meta.endDate = '2026-05-11';
    meta.themeId = 'non-existent-theme';
    meta.themeOverride = { unknownColorKey: '#fff' };
    meta.handDrawnMap = {
      imageSrc: './sample/rome-illustrated-map.svg',
      bounds: { north: 41.0, south: 42.0, east: 12.5, west: 12.4 },
      opacity: 1.5
    };

    const result = validateTripArchive(broken);
    expect(result.ok).toBe(false);
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain('schemaVersion');
    expect(paths).toContain('meta.endDate');
    expect(paths).toContain('meta.themeId');
    expect(paths).toContain('meta.themeOverride.unknownColorKey');
    expect(paths).toContain('meta.handDrawnMap.bounds');
    expect(paths).toContain('meta.handDrawnMap.opacity');
  });

  it('rejects out-of-range coordinates, broken cross-references, and dangling journal mediaIds', () => {
    const broken: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    broken.guide.places[0].coordinates = { lat: 95.2, lng: -201.4 };
    broken.guide.transports[0].arrivalTime = '2026-05-11T09:00:00+02:00'; // earlier than departure
    broken.guide.days[0].items[0].placeId = 'place-does-not-exist';
    broken.journal.entries[0].mediaIds.push('media-missing-id');
    broken.memory!.sections[0].paragraphs = [];

    const result = validateTripArchive(broken);
    expect(result.ok).toBe(false);
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain('guide.places[0].coordinates.lat');
    expect(paths).toContain('guide.places[0].coordinates.lng');
    expect(paths).toContain('guide.transports[0].arrivalTime');
    expect(paths).toContain('guide.days[0].items[0].placeId');
    expect(paths).toContain('journal.entries[0].mediaIds[1]');
    expect(paths).toContain('memory.sections[0].paragraphs');
  });

  it('validates guide-package, trip-export, and memory-import envelopes', () => {
    const guidePkg: GuidePackageDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'guide-package',
      exportedAt: '2026-04-20T12:00:00Z',
      meta: SAMPLE_ROME_TRIP.meta,
      guide: SAMPLE_ROME_TRIP.guide
    };
    expect(validateGuidePackage(guidePkg).ok).toBe(true);

    const exportPkg: TripExportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'trip-export',
      exportedAt: '2026-05-14T12:00:00Z',
      trip: SAMPLE_ROME_TRIP
    };
    expect(validateTripExport(exportPkg).ok).toBe(true);

    const memPkg: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-16T08:00:00Z',
      tripId: SAMPLE_ROME_TRIP.meta.id,
      memory: SAMPLE_ROME_TRIP.memory!
    };
    expect(validateMemoryImport(memPkg).ok).toBe(true);
  });

  it('merges a curated MemoryImportDocument non-destructively while preserving guide & journal', () => {
    const baseTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    delete baseTrip.memory;

    const memoryDoc: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-20T10:00:00Z',
      tripId: baseTrip.meta.id,
      memory: {
        title: '全新精编回忆录',
        summary: '保留所有原始记录的新版回忆摘要。',
        organization: 'by-theme',
        sections: [
          {
            id: 'mem-theme-light',
            themeLabel: '光影',
            title: '石墙与光柱',
            paragraphs: ['在圣伯多禄大教堂清晨的静默中，穹顶光柱穿过青铜华盖。'],
            placeIds: ['place-st-peters-basilica'],
            journalEntryIds: ['jr-st-peters-baldacchino'],
            featuredMediaIds: ['media-sample-baldacchino-sketch']
          }
        ]
      }
    };

    const merged = mergeMemoryLayer(baseTrip, memoryDoc, '2026-05-20T10:05:00Z');
    expect(validateTripArchive(merged).ok).toBe(true);
    expect(merged.memory?.title).toBe('全新精编回忆录');
    expect(merged.memory?.importMeta?.importedAt).toBe('2026-05-20T10:05:00Z');
    // Original guide & journal must remain completely intact
    expect(merged.guide).toEqual(baseTrip.guide);
    expect(merged.journal).toEqual(baseTrip.journal);

    // Mismatched tripId must throw
    expect(() =>
      mergeMemoryLayer(baseTrip, { ...memoryDoc, tripId: 'other-trip-id' })
    ).toThrow(/不匹配/);

    // Dangling references in memoryDoc must throw during merge
    const danglingMemoryDoc: MemoryImportDocument = structuredClone(memoryDoc);
    danglingMemoryDoc.memory.sections[0].featuredMediaIds = ['media-does-not-exist'];
    expect(() => mergeMemoryLayer(baseTrip, danglingMemoryDoc)).toThrow(/引用校验失败/);
  });

  it('rejects dangling journal.entries[].placeId even when guide.places is empty', () => {
    const emptyPlacesTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    emptyPlacesTrip.guide.places = [];
    emptyPlacesTrip.guide.accommodations = [];
    emptyPlacesTrip.guide.transports = [];
    emptyPlacesTrip.guide.days = [];
    delete emptyPlacesTrip.memory;
    emptyPlacesTrip.journal.entries = [
      {
        ...SAMPLE_ROME_TRIP.journal.entries[0],
        placeId: 'place-ghost',
        highlightId: undefined
      }
    ];

    const result = validateTripArchive(emptyPlacesTrip);
    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.path)).toContain('journal.entries[0].placeId');
  });

  it('rejects dangling highlightIds, transport placeIds, journal highlightId, and memory references', () => {
    const broken: TripArchive = structuredClone(SAMPLE_ROME_TRIP);

    // DayScheduleItem.highlightIds: non-existent & cross-place highlightId
    broken.guide.days[0].items[2].highlightIds = ['hl-non-existent', 'hl-bernini-baldacchino'];
    // TransportItem departurePlaceId & arrivalPlaceId
    broken.guide.transports[0].arrivalPlaceId = 'place-missing-arrival';
    broken.guide.transports[1].departurePlaceId = 'place-missing-departure';
    // JournalEntry.highlightId: belongs to a different place (Pantheon highlight under Basilica)
    broken.journal.entries[0].highlightId = 'hl-pantheon-oculus';
    // JournalEntry.highlightId without placeId pointing to non-existent highlight
    broken.journal.entries[1].highlightId = 'hl-orphan-missing';
    // MemorySection placeIds, journalEntryIds, featuredMediaIds, featuredImages[].mediaId
    broken.memory!.sections[0].placeIds = ['place-missing-memory'];
    broken.memory!.sections[0].journalEntryIds = ['jr-missing-memory'];
    broken.memory!.sections[0].featuredMediaIds = ['media-missing-memory'];
    broken.memory!.sections[0].featuredImages = [
      {
        src: './sample/bernini-baldacchino.svg',
        alt: 'test',
        mediaId: 'media-missing-image-ref'
      }
    ];

    const result = validateTripArchive(broken);
    expect(result.ok).toBe(false);
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain('guide.days[0].items[2].highlightIds[0]');
    expect(paths).toContain('guide.days[0].items[2].highlightIds[1]');
    expect(paths).toContain('guide.transports[0].arrivalPlaceId');
    expect(paths).toContain('guide.transports[1].departurePlaceId');
    expect(paths).toContain('journal.entries[0].highlightId');
    expect(paths).toContain('journal.entries[1].highlightId');
    expect(paths).toContain('memory.sections[0].placeIds[0]');
    expect(paths).toContain('memory.sections[0].journalEntryIds[0]');
    expect(paths).toContain('memory.sections[0].featuredMediaIds[0]');
    expect(paths).toContain('memory.sections[0].featuredImages[0].mediaId');
  });

  it('supports backward-compatible multi-city hierarchy with city-level theme overrides and validates cityId refs', () => {
    // Existing sample trip without cities remains valid
    expect(SAMPLE_ROME_TRIP.guide.cities).toBeUndefined();
    expect(validateTripArchive(SAMPLE_ROME_TRIP).ok).toBe(true);

    // Valid multi-city trip with per-city themeId, themeOverride, and handDrawnMap
    const multiCity: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiCity.guide.cities = [
      {
        id: 'city-rome',
        name: '罗马',
        localName: 'Roma',
        summary: '古城遗迹与梵蒂冈'
      },
      {
        id: 'city-kyoto-style',
        name: '佛罗伦萨',
        localName: 'Firenze',
        themeId: 'japan-washi',
        themeOverride: { accentPrimary: '#2C4A6E' }
      }
    ];
    multiCity.guide.days[0].cityId = 'city-rome';
    multiCity.guide.places[0].cityId = 'city-rome';
    multiCity.guide.accommodations[0].cityId = 'city-rome';
    expect(validateTripArchive(multiCity).ok).toBe(true);

    // Broken city references, invalid themeId, and duplicate city IDs must fail
    const brokenCity = structuredClone(multiCity);
    brokenCity.guide.cities!.push({
      id: 'city-rome',
      name: '重复城市',
      themeId: 'unknown-theme' as TripArchive['meta']['themeId']
    });
    brokenCity.guide.places[1].cityId = 'city-missing';
    brokenCity.guide.days[1].cityId = 'city-missing';
    brokenCity.guide.accommodations[0].cityId = 'city-missing';

    const result = validateTripArchive(brokenCity);
    expect(result.ok).toBe(false);
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain('guide.cities[2].id');
    expect(paths).toContain('guide.cities[2].themeId');
    expect(paths).toContain('guide.places[1].cityId');
    expect(paths).toContain('guide.days[1].cityId');
    expect(paths).toContain('guide.accommodations[0].cityId');
  });

  it('validates optional independent memory themeId/themeOverride and per-section themeId/themeOverride', () => {
    const validTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    validTrip.memory!.themeId = 'japan-washi';
    validTrip.memory!.themeOverride = { accentPrimary: '#2C4A6E' };
    validTrip.memory!.sections[0].themeId = 'egypt-lapis';
    validTrip.memory!.sections[0].themeOverride = { bgSurface: '#FBF5E6' };

    expect(validateTripArchive(validTrip).ok).toBe(true);

    const brokenTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    brokenTrip.memory!.themeId = 'invalid-memoir-theme' as TripArchive['meta']['themeId'];
    brokenTrip.memory!.themeOverride = { unknownMemoryKey: '#123456' } as Record<string, string>;
    brokenTrip.memory!.sections[0].themeId = 'invalid-section-theme' as TripArchive['meta']['themeId'];
    brokenTrip.memory!.sections[0].themeOverride = { accentPrimary: '   ' };

    const result = validateTripArchive(brokenTrip);
    expect(result.ok).toBe(false);
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain('memory.themeId');
    expect(paths).toContain('memory.themeOverride.unknownMemoryKey');
    expect(paths).toContain('memory.sections[0].themeId');
    expect(paths).toContain('memory.sections[0].themeOverride.accentPrimary');
  });
});
