import { getBuiltInSampleMediaForTrip } from '../data/sampleTrip.ts';
import { validateTripArchive } from '../types/index.ts';
import type { MediaKind, TripArchive } from '../types/index.ts';
import type {
  DeleteTripResult,
  SaveMediaInput,
  SeedSampleResult,
  StoredMediaRecord,
  TripStorage
} from './types.ts';

export const DEFAULT_DB_NAME = 'tour-guide-archive-db';
export const DEFAULT_DB_VERSION = 1;

const TRIPS_STORE = 'trips';
const MEDIA_STORE = 'media';
const MEDIA_BY_TRIP_INDEX = 'byTripId';

interface PersistedMediaRecord {
  id: string;
  tripId: string;
  kind: MediaKind;
  mimeType: string;
  fileName: string;
  byteSize: number;
  data: ArrayBuffer;
  capturedAt: string;
  createdAt: string;
}

export interface IndexedDbStorageOptions {
  dbName?: string;
  dbVersion?: number;
  idbFactory?: IDBFactory;
}

/** Read raw bytes from a Blob with FileReader fallback for older runtimes / jsdom. */
export async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer();
    return new Uint8Array(buffer);
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('无法将 Blob 解析为 ArrayBuffer'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取 Blob 失败'));
    reader.readAsArrayBuffer(blob);
  });
  return new Uint8Array(buffer);
}

function hydrateMediaRecord(raw: PersistedMediaRecord): StoredMediaRecord {
  const bytes = raw.data instanceof ArrayBuffer ? raw.data : new Uint8Array(raw.data).buffer;
  return {
    id: raw.id,
    tripId: raw.tripId,
    kind: raw.kind,
    mimeType: raw.mimeType,
    fileName: raw.fileName,
    byteSize: raw.byteSize,
    blob: new Blob([bytes], { type: raw.mimeType }),
    capturedAt: raw.capturedAt,
    createdAt: raw.createdAt
  };
}

function compareIsoTimestamps(a: string, b: string): number {
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  const validA = Number.isFinite(timeA);
  const validB = Number.isFinite(timeB);
  if (validA && validB) {
    if (timeA !== timeB) {
      return timeA - timeB;
    }
    return a.localeCompare(b);
  }
  if (validA !== validB) {
    return validA ? 1 : -1;
  }
  return a.localeCompare(b);
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * IndexedDB implementation of TripStorage for offline-first browser persistence.
 * Stores structured TripArchive JSON documents in `trips` and binary photo/audio Blobs in `media`.
 */
export class IndexedDbTripStorage implements TripStorage {
  private readonly dbName: string;
  private readonly dbVersion: number;
  private readonly idbFactory: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private openDb: IDBDatabase | null = null;

  constructor(options: IndexedDbStorageOptions = {}) {
    this.dbName = options.dbName ?? DEFAULT_DB_NAME;
    this.dbVersion = options.dbVersion ?? DEFAULT_DB_VERSION;
    const factory = options.idbFactory ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error('当前运行环境不支持 IndexedDB');
    }
    this.idbFactory = factory;
  }

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = this.idbFactory.open(this.dbName, this.dbVersion);

        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(TRIPS_STORE)) {
            db.createObjectStore(TRIPS_STORE, { keyPath: 'meta.id' });
          }
          if (!db.objectStoreNames.contains(MEDIA_STORE)) {
            const mediaStore = db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
            mediaStore.createIndex(MEDIA_BY_TRIP_INDEX, 'tripId', { unique: false });
          }
        };

        req.onsuccess = () => {
          this.openDb = req.result;
          this.openDb.onversionchange = () => {
            this.close();
          };
          resolve(req.result);
        };

        req.onerror = () => {
          this.dbPromise = null;
          reject(req.error ?? new Error(`无法打开 IndexedDB 数据库 "${this.dbName}"`));
        };
      });
    }
    return this.dbPromise;
  }

  async listTrips(): Promise<TripArchive[]> {
    const db = await this.getDb();
    const tx = db.transaction(TRIPS_STORE, 'readonly');
    const store = tx.objectStore(TRIPS_STORE);
    const records = (await requestToPromise(store.getAll())) as TripArchive[];
    await transactionDone(tx);
    return records.sort((a, b) => {
      const cmp = compareIsoTimestamps(b.meta.updatedAt, a.meta.updatedAt);
      return cmp !== 0 ? cmp : a.meta.id.localeCompare(b.meta.id);
    });
  }

  async getTrip(tripId: string): Promise<TripArchive | null> {
    const db = await this.getDb();
    const tx = db.transaction(TRIPS_STORE, 'readonly');
    const store = tx.objectStore(TRIPS_STORE);
    const result = (await requestToPromise(store.get(tripId))) as TripArchive | undefined;
    await transactionDone(tx);
    return result ?? null;
  }

  async saveTrip(trip: TripArchive): Promise<TripArchive> {
    const validation = validateTripArchive(trip);
    if (!validation.ok) {
      const detail = validation.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
      throw new Error(`行程档案校验失败，拒绝写入本地存储: ${detail}`);
    }

    const db = await this.getDb();
    const tx = db.transaction(TRIPS_STORE, 'readwrite');
    const store = tx.objectStore(TRIPS_STORE);
    const cloned = structuredClone(trip);
    await requestToPromise(store.put(cloned));
    await transactionDone(tx);
    return cloned;
  }

  async deleteTrip(tripId: string): Promise<DeleteTripResult> {
    const db = await this.getDb();
    const tx = db.transaction([TRIPS_STORE, MEDIA_STORE], 'readwrite');
    const tripStore = tx.objectStore(TRIPS_STORE);
    const mediaStore = tx.objectStore(MEDIA_STORE);
    const mediaByTrip = mediaStore.index(MEDIA_BY_TRIP_INDEX);

    const existing = (await requestToPromise(tripStore.get(tripId))) as TripArchive | undefined;
    const deletedTrip = existing !== undefined;
    if (deletedTrip) {
      await requestToPromise(tripStore.delete(tripId));
    }

    const mediaKeys = (await requestToPromise(mediaByTrip.getAllKeys(tripId))) as string[];
    for (const key of mediaKeys) {
      await requestToPromise(mediaStore.delete(key));
    }

    await transactionDone(tx);
    return { deletedTrip, deletedMediaIds: mediaKeys };
  }

  async saveMedia(input: SaveMediaInput): Promise<StoredMediaRecord> {
    if (!input.id.trim()) {
      throw new Error('媒体 id 不能为空');
    }
    if (!input.tripId.trim()) {
      throw new Error('媒体 tripId 不能为空');
    }

    const nowIso = new Date().toISOString();
    const mimeType = input.mimeType || input.blob.type || 'application/octet-stream';
    const bytes = await readBlobBytes(input.blob);
    const bufferCopy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(bufferCopy).set(bytes);
    const persisted: PersistedMediaRecord = {
      id: input.id,
      tripId: input.tripId,
      kind: input.kind,
      mimeType,
      fileName: input.fileName,
      byteSize: bytes.byteLength,
      data: bufferCopy,
      capturedAt: input.capturedAt ?? nowIso,
      createdAt: nowIso
    };

    const db = await this.getDb();
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE);
    await requestToPromise(store.put(persisted));
    await transactionDone(tx);
    return hydrateMediaRecord(persisted);
  }

  async getMedia(mediaId: string): Promise<StoredMediaRecord | null> {
    const db = await this.getDb();
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const store = tx.objectStore(MEDIA_STORE);
    const result = (await requestToPromise(store.get(mediaId))) as
      | PersistedMediaRecord
      | undefined;
    await transactionDone(tx);
    return result ? hydrateMediaRecord(result) : null;
  }

  async listMediaByTrip(tripId: string): Promise<StoredMediaRecord[]> {
    const db = await this.getDb();
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const store = tx.objectStore(MEDIA_STORE);
    const index = store.index(MEDIA_BY_TRIP_INDEX);
    const records = (await requestToPromise(index.getAll(tripId))) as PersistedMediaRecord[];
    await transactionDone(tx);
    return records
      .map(hydrateMediaRecord)
      .sort((a, b) => {
        const cmp = compareIsoTimestamps(a.capturedAt, b.capturedAt);
        return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
      });
  }

  async deleteMedia(mediaId: string): Promise<boolean> {
    const db = await this.getDb();
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE);
    const existing = await requestToPromise(store.getKey(mediaId));
    if (existing === undefined) {
      await transactionDone(tx);
      return false;
    }
    await requestToPromise(store.delete(mediaId));
    await transactionDone(tx);
    return true;
  }

  async deleteMediaByTrip(tripId: string): Promise<string[]> {
    const db = await this.getDb();
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE);
    const index = store.index(MEDIA_BY_TRIP_INDEX);
    const keys = (await requestToPromise(index.getAllKeys(tripId))) as string[];
    for (const key of keys) {
      await requestToPromise(store.delete(key));
    }
    await transactionDone(tx);
    return keys;
  }

  async ensureSampleTrip(
    sampleTrip: TripArchive,
    sampleMedia?: readonly SaveMediaInput[]
  ): Promise<SeedSampleResult> {
    const existingTrips = await this.listTrips();
    if (existingTrips.length === 0) {
      const saved = await this.saveTrip(sampleTrip);
      const mediaSeeds = sampleMedia ?? getBuiltInSampleMediaForTrip(saved);
      for (const mediaInput of mediaSeeds) {
        await this.saveMedia({
          ...mediaInput,
          tripId: saved.meta.id
        });
      }
      return { seeded: true, trip: saved };
    }
    const existingSample = existingTrips.find((t) => t.meta.id === sampleTrip.meta.id);
    return { seeded: false, trip: existingSample ?? existingTrips[0] };
  }

  close(): void {
    if (this.openDb) {
      this.openDb.close();
      this.openDb = null;
    }
    this.dbPromise = null;
  }
}

export function createTripStorage(options?: IndexedDbStorageOptions): TripStorage {
  return new IndexedDbTripStorage(options);
}
