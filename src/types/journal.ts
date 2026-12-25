import type { GeoPoint, IsoDateTimeString } from './common.ts';

export const MEDIA_KINDS = ['photo', 'audio'] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];

/**
 * Metadata index entry for a locally captured photo or voice recording.
 * Binary payload lives in IndexedDB under the same `id` (or at `packagePath` when exported).
 */
export interface MediaAttachment {
  id: string;
  kind: MediaKind;
  mimeType: string;
  fileName: string;
  byteSize?: number;
  durationSec?: number;
  width?: number;
  height?: number;
  capturedAt: IsoDateTimeString;
  caption?: string;
  packagePath?: string;
}

/**
 * On-site field note captured during the trip.
 * Can attach to an existing GuideLayer `placeId` (and optional `highlightId`),
 * or stand independently as a freeform note / ad-hoc newly discovered place.
 */
export interface JournalEntry {
  id: string;
  dayNumber?: number;
  placeId?: string;
  highlightId?: string;
  adHocPlaceName?: string;
  coordinates?: GeoPoint;
  title?: string;
  text: string;
  mood?: string;
  tags?: string[];
  mediaIds: string[];
  recordedAt: IsoDateTimeString;
  updatedAt: IsoDateTimeString;
}

/** Layer 2: Raw on-site field notes, photos, and audio recordings. */
export interface JournalLayer {
  entries: JournalEntry[];
  media: MediaAttachment[];
}
