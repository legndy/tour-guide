import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  MEDIA_KINDS,
  MEMORY_ORGANIZATIONS,
  PACKAGE_KINDS,
  PLACE_CATEGORIES,
  THEME_IDS,
  TRANSPORT_MODES,
  validateGuidePackage
} from '../src/types/index.ts';

const SPEC_PATH = path.resolve(process.cwd(), 'docs/package-spec.md');

describe('Open Package Specification Consistency (docs/package-spec.md vs src/types/)', () => {
  const specText = fs.readFileSync(SPEC_PATH, 'utf8');

  it('documents the current schemaVersion, all packageKinds, themeIds, and enum values verbatim', () => {
    expect(specText).toContain(CURRENT_SCHEMA_VERSION);
    for (const kind of PACKAGE_KINDS) {
      expect(specText, `Missing packageKind "${kind}" in docs/package-spec.md`).toContain(kind);
    }
    for (const themeId of THEME_IDS) {
      expect(specText, `Missing themeId "${themeId}" in docs/package-spec.md`).toContain(themeId);
    }
    for (const category of PLACE_CATEGORIES) {
      expect(specText, `Missing place category "${category}"`).toContain(category);
    }
    for (const mode of TRANSPORT_MODES) {
      expect(specText, `Missing transport mode "${mode}"`).toContain(mode);
    }
    for (const kind of MEDIA_KINDS) {
      expect(specText, `Missing media kind "${kind}"`).toContain(kind);
    }
    for (const org of MEMORY_ORGANIZATIONS) {
      expect(specText, `Missing memory organization "${org}"`).toContain(org);
    }
  });

  it('keeps all key three-layer field names strictly aligned with src/types/', () => {
    const requiredFieldNames = [
      // Root & Envelopes
      'schemaVersion',
      'packageKind',
      'exportedAt',
      'tripId',
      // TripMeta
      'startDate',
      'endDate',
      'coverImage',
      'themeId',
      'themeOverride',
      'handDrawnMap',
      'imageSrc',
      'bounds',
      'createdAt',
      'updatedAt',
      // GuideLayer
      'overview',
      'practicalTips',
      'cities',
      'cityId',
      'accommodations',
      'transports',
      'places',
      'days',
      'checkInDate',
      'checkOutDate',
      'departurePlace',
      'arrivalPlace',
      'departureTime',
      'arrivalTime',
      'bookingReference',
      'coordinates',
      'navigationNote',
      'openingHours',
      'bookingInfo',
      'highlights',
      'locationHint',
      'viewingTips',
      'recommendedDishes',
      'priceHint',
      'dayNumber',
      'timeSlot',
      'placeId',
      'transportId',
      'accommodationId',
      'highlightIds',
      // JournalLayer
      'entries',
      'media',
      'highlightId',
      'adHocPlaceName',
      'mediaIds',
      'recordedAt',
      'mimeType',
      'fileName',
      'byteSize',
      'durationSec',
      'capturedAt',
      'packagePath',
      // MemoryLayer
      'organization',
      'sections',
      'paragraphs',
      'pullQuote',
      'placeIds',
      'journalEntryIds',
      'featuredMediaIds',
      'featuredImages',
      'importMeta',
      'importedAt',
      'curatedBy',
      'sourcePackageVersion'
    ];

    for (const field of requiredFieldNames) {
      expect(
        specText,
        `Expected field name "${field}" from src/types/ to appear in docs/package-spec.md`
      ).toContain(field);
    }
  });

  it('embeds a live JSON guide-package example that passes validateGuidePackage()', () => {
    const jsonBlockMatch = /```json\s*([\s\S]*?)```/.exec(specText);
    expect(jsonBlockMatch, 'docs/package-spec.md must contain a JSON example block').not.toBeNull();

    const parsed: unknown = JSON.parse(jsonBlockMatch![1]);
    const validation = validateGuidePackage(parsed);
    expect(validation.issues).toEqual([]);
    expect(validation.ok).toBe(true);
  });

  it('includes copyable external Agent prompt templates and non-destructive merge rules', () => {
    expect(specText).toContain('模板 A');
    expect(specText).toContain('模板 B');
    expect(specText).toContain('mergeMemoryLayer');
    expect(specText).toContain('assets/');
    expect(specText).toContain('media/');
  });
});
