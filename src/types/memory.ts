import type { ImageRef, IsoDateTimeString } from './common.ts';
import type { ThemeColorOverrides, ThemeId } from './theme.ts';

export const MEMORY_ORGANIZATIONS = ['by-day', 'by-theme', 'mixed'] as const;

export type MemoryOrganization = (typeof MEMORY_ORGANIZATIONS)[number];

/** A curated chapter or section inside the post-trip Memory Layer. */
export interface MemorySection {
  id: string;
  title: string;
  dayNumber?: number;
  themeLabel?: string;
  /** Optional chapter- or location-specific visual theme override inside Memoir mode. */
  themeId?: ThemeId;
  /** Optional chapter-level semantic color overrides. */
  themeOverride?: ThemeColorOverrides;
  paragraphs: string[];
  pullQuote?: string;
  placeIds?: string[];
  journalEntryIds?: string[];
  featuredMediaIds?: string[];
  featuredImages?: ImageRef[];
}

/** Provenance metadata recorded when a curated memory package is imported back. */
export interface MemoryImportMeta {
  importedAt: IsoDateTimeString;
  curatedBy?: string;
  sourcePackageVersion?: string;
  notes?: string;
}

/**
 * Layer 3: Post-trip curated memoir / travelogue layer.
 * Merged alongside GuideLayer and JournalLayer without overwriting raw data.
 */
export interface MemoryLayer {
  title: string;
  subtitle?: string;
  summary: string;
  organization: MemoryOrganization;
  /** Optional independent visual theme for the entire Memoir reading mode. */
  themeId?: ThemeId;
  /** Optional memoir-level semantic color overrides. */
  themeOverride?: ThemeColorOverrides;
  sections: MemorySection[];
  importMeta?: MemoryImportMeta;
}
