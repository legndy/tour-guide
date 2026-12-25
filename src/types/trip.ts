import type { DateString, ImageRef, IsoDateTimeString, SchemaVersion } from './common.ts';
import type { GuideLayer } from './guide.ts';
import type { JournalLayer } from './journal.ts';
import type { MemoryLayer } from './memory.ts';
import type { HandDrawnMapConfig, ThemeColorOverrides, ThemeId } from './theme.ts';

/** Trip-level metadata including destination theme & optional hand-drawn map overlay. */
export interface TripMeta {
  id: string;
  title: string;
  subtitle?: string;
  destination: string;
  country?: string;
  startDate: DateString;
  endDate: DateString;
  timezone?: string;
  currency?: string;
  language?: string;
  coverImage?: ImageRef;
  themeId: ThemeId;
  themeOverride?: ThemeColorOverrides;
  handDrawnMap?: HandDrawnMapConfig;
  tags?: string[];
  createdAt: IsoDateTimeString;
  updatedAt: IsoDateTimeString;
}

/**
 * Unified, versioned three-layer travel archive stored per trip.
 * - `guide`: Layer 1 (pre-trip curated guide & logistics)
 * - `journal`: Layer 2 (on-site field records, photos & voice notes)
 * - `memory`: Layer 3 (post-trip curated memoir, optional until imported)
 */
export interface TripArchive {
  schemaVersion: SchemaVersion;
  meta: TripMeta;
  guide: GuideLayer;
  journal: JournalLayer;
  memory?: MemoryLayer;
}
