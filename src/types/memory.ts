import type { ImageRef, IsoDateTimeString } from './common.ts';

export const MEMORY_ORGANIZATIONS = ['by-day', 'by-theme', 'mixed'] as const;

export type MemoryOrganization = (typeof MEMORY_ORGANIZATIONS)[number];

/** A curated chapter or section inside the post-trip Memory Layer. */
export interface MemorySection {
  id: string;
  title: string;
  dayNumber?: number;
  themeLabel?: string;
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
  sections: MemorySection[];
  importMeta?: MemoryImportMeta;
}
