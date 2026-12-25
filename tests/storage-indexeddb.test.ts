import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_ROME_TRIP, createSampleRomeMedia } from '../src/data/index.ts';
import {
  IndexedDbTripStorage,
  LocalOnlySyncAdapter,
  createDefaultSyncAdapter,
  readBlobBytes
} from '../src/storage/index.ts';
import type { SyncAdapter, TripStorage } from '../src/storage/index.ts';
import type { TripArchive } from '../src/types/index.ts';

function createSecondTrip(id: string, updatedAt: string): TripArchive {
  const trip = structuredClone(SAMPLE_ROME_TRIP);
  trip.meta.id = id;
  trip.meta.title = `京都和纸漫步 (${id})`;
  trip.meta.destination = '京都';
  trip.meta.themeId = 'japan-washi';
  trip.meta.updatedAt = updatedAt;
  return trip;
}

describe('IndexedDB Local Storage & Decoupled Sync Contract', () => {
  let storage: TripStorage;

  beforeEach(() => {
    const idbFactory = new IDBFactory();
    storage = new IndexedDbTripStorage({
      dbName: `tour-guide-test-${Math.random().toString(36).slice(2)}`,
      idbFactory
    });
  });

  afterEach(() => {
    storage.close();
  });

  it('supports full trip CRUD and sorts trips by updatedAt descending', async () => {
    expect(await storage.listTrips()).toEqual([]);
    expect(await storage.getTrip(SAMPLE_ROME_TRIP.meta.id)).toBeNull();

    await storage.saveTrip(SAMPLE_ROME_TRIP);
    const kyotoTrip = createSecondTrip('kyoto-2026', '2026-06-10T09:00:00+09:00');
    await storage.saveTrip(kyotoTrip);

    const listed = await storage.listTrips();
    expect(listed.map((t) => t.meta.id)).toEqual(['kyoto-2026', SAMPLE_ROME_TRIP.meta.id]);

    // Update existing trip
    const edited = structuredClone(kyotoTrip);
    edited.meta.title = '京都梅雨季手账（已修订）';
    await storage.saveTrip(edited);
    const fetched = await storage.getTrip('kyoto-2026');
    expect(fetched?.meta.title).toBe('京都梅雨季手账（已修订）');

    // Reject invalid trip archive before writing
    const invalid = structuredClone(kyotoTrip);
    invalid.meta.startDate = 'not-a-date';
    await expect(storage.saveTrip(invalid)).rejects.toThrow(/校验失败/);
  });

  it('idempotently seeds the sample trip on cold start without clobbering user edits', async () => {
    const firstBoot = await storage.ensureSampleTrip(SAMPLE_ROME_TRIP);
    expect(firstBoot.seeded).toBe(true);
    expect(firstBoot.trip.meta.id).toBe(SAMPLE_ROME_TRIP.meta.id);

    // User edits the seeded trip locally
    const edited = structuredClone(firstBoot.trip);
    edited.meta.title = '我的罗马定制手账';
    await storage.saveTrip(edited);

    // Second cold start must NOT overwrite or duplicate
    const secondBoot = await storage.ensureSampleTrip(SAMPLE_ROME_TRIP);
    expect(secondBoot.seeded).toBe(false);
    expect(secondBoot.trip.meta.title).toBe('我的罗马定制手账');
    expect((await storage.listTrips()).length).toBe(1);
  });

  it('sorts listTrips and listMediaByTrip chronologically across mixed ISO timezone offsets', async () => {
    const tEarliest = createSecondTrip('tz-plus8', '2026-05-15T20:30:00+08:00'); // 12:30Z
    const tMiddle = createSecondTrip('tz-utc', '2026-05-15T13:00:00Z'); // 13:00Z
    const tLatest = createSecondTrip('tz-minus7', '2026-05-15T06:15:00-07:00'); // 13:15Z

    await storage.saveTrip(tEarliest);
    await storage.saveTrip(tMiddle);
    await storage.saveTrip(tLatest);

    const listedTrips = await storage.listTrips();
    expect(listedTrips.map((t) => t.meta.id)).toEqual(['tz-minus7', 'tz-utc', 'tz-plus8']);

    await storage.saveMedia({
      id: 'm-utc-0830',
      tripId: 'tz-utc',
      kind: 'photo',
      mimeType: 'image/png',
      fileName: 'c.png',
      blob: new Blob([new Uint8Array([3])], { type: 'image/png' }),
      capturedAt: '2026-05-12T08:30:00Z' // 08:30Z
    });
    await storage.saveMedia({
      id: 'm-plus2-0800',
      tripId: 'tz-utc',
      kind: 'photo',
      mimeType: 'image/png',
      fileName: 'a.png',
      blob: new Blob([new Uint8Array([1])], { type: 'image/png' }),
      capturedAt: '2026-05-12T10:00:00+02:00' // 08:00Z
    });
    await storage.saveMedia({
      id: 'm-plus9-0815',
      tripId: 'tz-utc',
      kind: 'audio',
      mimeType: 'audio/wav',
      fileName: 'b.wav',
      blob: new Blob([new Uint8Array([2])], { type: 'audio/wav' }),
      capturedAt: '2026-05-12T17:15:00+09:00' // 08:15Z
    });

    const listedMedia = await storage.listMediaByTrip('tz-utc');
    expect(listedMedia.map((m) => m.id)).toEqual([
      'm-plus2-0800',
      'm-plus9-0815',
      'm-utc-0830'
    ]);
  });

  it('seeds valid offline photo SVG and PCM WAV audio Blobs for SAMPLE_ROME_TRIP on cold start', async () => {
    const seedRes = await storage.ensureSampleTrip(SAMPLE_ROME_TRIP);
    expect(seedRes.seeded).toBe(true);

    const declaredMedia = SAMPLE_ROME_TRIP.journal.media;
    expect(declaredMedia.length).toBe(2);
    expect(createSampleRomeMedia().length).toBe(declaredMedia.length);

    const storedList = await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(storedList.map((m) => m.id)).toEqual(declaredMedia.map((m) => m.id));

    for (const declared of declaredMedia) {
      const record = await storage.getMedia(declared.id);
      expect(record, `Missing seeded Blob for ${declared.id}`).not.toBeNull();
      expect(record?.kind).toBe(declared.kind);
      expect(record?.mimeType).toBe(declared.mimeType);
      expect(record?.fileName).toBe(declared.fileName);
      expect(record?.byteSize).toBe(declared.byteSize);
      expect(record?.blob).toBeInstanceOf(Blob);

      const bytes = await readBlobBytes(record!.blob);
      expect(bytes.byteLength).toBe(declared.byteSize);

      if (declared.kind === 'photo') {
        const svgText = new TextDecoder().decode(bytes);
        expect(svgText).toContain('<svg');
        expect(svgText).toContain('</svg>');
      } else {
        expect(declared.mimeType).toBe('audio/wav');
        expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
        expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
        expect(String.fromCharCode(...bytes.slice(12, 16))).toBe('fmt ');
        expect(String.fromCharCode(...bytes.slice(36, 40))).toBe('data');
        expect(bytes.byteLength).toBeGreaterThan(44);
      }
    }
  });

  it('persists, reads, deletes binary photo/audio Blobs and cascade-cleans media on deleteTrip', async () => {
    const rome = await storage.saveTrip(SAMPLE_ROME_TRIP);
    const kyoto = await storage.saveTrip(createSecondTrip('kyoto-2026', '2026-06-10T09:00:00+09:00'));

    const photoBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const audioBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86]);
    const photoBlob = new Blob([photoBytes], { type: 'image/png' });
    const audioBlob = new Blob([audioBytes], { type: 'audio/webm' });

    const savedPhoto = await storage.saveMedia({
      id: 'm-rome-photo-1',
      tripId: rome.meta.id,
      kind: 'photo',
      mimeType: 'image/png',
      fileName: 'st-peters.png',
      blob: photoBlob,
      capturedAt: '2026-05-12T08:42:00+02:00'
    });
    const savedAudio = await storage.saveMedia({
      id: 'm-rome-audio-1',
      tripId: rome.meta.id,
      kind: 'audio',
      mimeType: 'audio/webm',
      fileName: 'tiber-memo.webm',
      blob: audioBlob,
      capturedAt: '2026-05-12T18:05:00+02:00'
    });
    await storage.saveMedia({
      id: 'm-kyoto-photo-1',
      tripId: kyoto.meta.id,
      kind: 'photo',
      mimeType: 'image/png',
      fileName: 'kamo-river.png',
      blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' })
    });

    expect(savedPhoto.byteSize).toBe(photoBytes.byteLength);
    expect(savedAudio.byteSize).toBe(audioBytes.byteLength);

    // Retrieve & verify binary integrity for both photo and audio Blobs
    const loadedPhoto = await storage.getMedia('m-rome-photo-1');
    expect(loadedPhoto).not.toBeNull();
    expect(loadedPhoto?.mimeType).toBe('image/png');
    expect(loadedPhoto?.blob).toBeInstanceOf(Blob);
    const roundTrippedPhoto = await readBlobBytes(loadedPhoto!.blob);
    expect(Array.from(roundTrippedPhoto)).toEqual(Array.from(photoBytes));

    const loadedAudio = await storage.getMedia('m-rome-audio-1');
    expect(loadedAudio).not.toBeNull();
    expect(loadedAudio?.kind).toBe('audio');
    const roundTrippedAudio = await readBlobBytes(loadedAudio!.blob);
    expect(Array.from(roundTrippedAudio)).toEqual(Array.from(audioBytes));

    // Delete single media item
    expect(await storage.deleteMedia('m-rome-audio-1')).toBe(true);
    expect(await storage.deleteMedia('m-rome-audio-1')).toBe(false);
    expect(await storage.getMedia('m-rome-audio-1')).toBeNull();

    // Cascade delete Rome trip: remaining Rome media is deleted, Kyoto trip & media remain untouched
    const deleteResult = await storage.deleteTrip(rome.meta.id);
    expect(deleteResult.deletedTrip).toBe(true);
    expect(deleteResult.deletedMediaIds).toEqual(['m-rome-photo-1']);

    expect(await storage.getTrip(rome.meta.id)).toBeNull();
    expect(await storage.getMedia('m-rome-photo-1')).toBeNull();
    expect(await storage.listMediaByTrip(rome.meta.id)).toEqual([]);

    expect(await storage.getTrip(kyoto.meta.id)).not.toBeNull();
    expect((await storage.listMediaByTrip(kyoto.meta.id)).map((m) => m.id)).toEqual([
      'm-kyoto-photo-1'
    ]);
  });

  it('fulfills the decoupled SyncAdapter contract with LocalOnlySyncAdapter and supports future remote providers', async () => {
    const adapter = createDefaultSyncAdapter();
    expect(adapter).toBeInstanceOf(LocalOnlySyncAdapter);
    expect(adapter.provider).toBe('local-only');
    expect(await adapter.getAuthState()).toBe('not-applicable');

    const auth = await adapter.authenticate();
    expect(auth.ok).toBe(true);
    expect(auth.state).toBe('not-applicable');

    expect(await adapter.listRemoteTrips()).toEqual([]);

    const pullRes = await adapter.pull();
    expect(pullRes.status).toBe('noop');
    expect(pullRes.pulledTripIds).toEqual([]);
    expect(pullRes.conflicts).toEqual([]);

    const pushRes = await adapter.push();
    expect(pushRes.status).toBe('noop');
    expect(pushRes.pushedTripIds).toEqual([]);
    expect(pushRes.conflicts).toEqual([]);
    await adapter.signOut();

    // Verify a stub future WebDAV NAS adapter cleanly implements SyncAdapter with conflict reporting
    const mockNasAdapter: SyncAdapter = {
      provider: 'webdav',
      displayName: 'Home NAS WebDAV',
      async getAuthState() {
        return 'authenticated';
      },
      async authenticate() {
        return { ok: true, state: 'authenticated', accountLabel: 'nas://home.local/tour-guide' };
      },
      async signOut() {},
      async listRemoteTrips() {
        return [
          {
            tripId: SAMPLE_ROME_TRIP.meta.id,
            updatedAt: '2026-05-16T10:00:00Z',
            schemaVersion: '1.0.0',
            revision: 'rev-2',
            mediaCount: 2
          }
        ];
      },
      async pull(tripId) {
        return {
          status: 'conflict',
          pulledTripIds: [],
          conflicts: [
            {
              tripId: tripId ?? SAMPLE_ROME_TRIP.meta.id,
              reason: 'diverged',
              localUpdatedAt: SAMPLE_ROME_TRIP.meta.updatedAt,
              remoteUpdatedAt: '2026-05-16T10:00:00Z'
            }
          ],
          syncedAt: '2026-05-16T10:05:00Z'
        };
      },
      async push(tripId) {
        return {
          status: 'ok',
          pushedTripIds: [tripId ?? SAMPLE_ROME_TRIP.meta.id],
          conflicts: [],
          syncedAt: '2026-05-16T10:06:00Z'
        };
      }
    };

    const conflictPull = await mockNasAdapter.pull(SAMPLE_ROME_TRIP.meta.id);
    expect(conflictPull.status).toBe('conflict');
    expect(conflictPull.conflicts[0].reason).toBe('diverged');
  });
});
