export const CURRENT_SCHEMA_VERSION = '1.0.0' as const;
export const SUPPORTED_SCHEMA_MAJOR = 1 as const;

export type SchemaVersion = `${number}.${number}.${number}`;

/** Calendar date in YYYY-MM-DD format. */
export type DateString = string;

/** ISO 8601 timestamp string (e.g. "2026-05-12T09:15:00+02:00" or UTC "Z"). */
export type IsoDateTimeString = string;

/** WGS-84 geographic coordinates. */
export interface GeoPoint {
  lat: number;
  lng: number;
}

/**
 * Reference to a static or packaged image asset, or to a locally stored media blob.
 * - `src`: relative asset path (e.g. "sample/bernini-baldacchino.svg" or "assets/baldacchino.jpg")
 *   or "media:<mediaId>" when referencing a local IndexedDB media object.
 */
export interface ImageRef {
  src: string;
  alt: string;
  caption?: string;
  credit?: string;
  mediaId?: string;
}
