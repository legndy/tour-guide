import type { IsoDateTimeString, MediaKind, TripArchive } from '../types/index.ts';

/** Binary media record persisted locally in IndexedDB. */
export interface StoredMediaRecord {
  id: string;
  tripId: string;
  kind: MediaKind;
  mimeType: string;
  fileName: string;
  byteSize: number;
  blob: Blob;
  capturedAt: IsoDateTimeString;
  createdAt: IsoDateTimeString;
}

/** Input payload for persisting a photo or voice recording Blob. */
export interface SaveMediaInput {
  id: string;
  tripId: string;
  kind: MediaKind;
  mimeType: string;
  fileName: string;
  blob: Blob;
  capturedAt?: IsoDateTimeString;
}

export interface DeleteTripResult {
  deletedTrip: boolean;
  deletedMediaIds: string[];
}

export interface SeedSampleResult {
  seeded: boolean;
  trip: TripArchive;
}

/**
 * Local persistence contract consumed by all UI and feature layers.
 * Completely decoupled from any remote sync backend.
 */
export interface TripStorage {
  listTrips(): Promise<TripArchive[]>;
  getTrip(tripId: string): Promise<TripArchive | null>;
  saveTrip(trip: TripArchive): Promise<TripArchive>;
  deleteTrip(tripId: string): Promise<DeleteTripResult>;

  saveMedia(input: SaveMediaInput): Promise<StoredMediaRecord>;
  getMedia(mediaId: string): Promise<StoredMediaRecord | null>;
  listMediaByTrip(tripId: string): Promise<StoredMediaRecord[]>;
  deleteMedia(mediaId: string): Promise<boolean>;
  deleteMediaByTrip(tripId: string): Promise<string[]>;

  ensureSampleTrip(
    sampleTrip: TripArchive,
    sampleMedia?: readonly SaveMediaInput[]
  ): Promise<SeedSampleResult>;
  close(): void;
}
