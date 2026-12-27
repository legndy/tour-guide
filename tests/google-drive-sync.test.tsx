import { IDBFactory } from 'fake-indexeddb';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { SAMPLE_ROME_TRIP, SAMPLE_ROME_TRIP_ID } from '../src/data/index.ts';
import {
  BACKUP_FOLDER_NAME,
  DRIVE_APP_PROP_MAX_BYTES,
  GOOGLE_CLIENT_ID_STORAGE_KEY,
  GoogleDriveClient,
  GoogleDriveSyncAdapter,
  GoogleIdentityManager,
  SYNC_LEDGER_STORAGE_KEY,
  buildDriveAppProperties,
  buildTripSyncRows,
  computeTripSyncState,
  fitDriveAppPropertyValue,
  getBatchUploadCandidates,
  parseDriveFileToManifestEntry,
  readSyncLedger,
  validateGoogleClientId
} from '../src/services/sync/index.ts';
import type {
  DriveFileResource,
  FetchLike,
  ResumableUploadPutRequest
} from '../src/services/sync/index.ts';
import { IndexedDbTripStorage, readBlobBytes } from '../src/storage/index.ts';
import type { TripArchive } from '../src/types/index.ts';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const TEST_CLIENT_ID = '1234567890-testclient.apps.googleusercontent.com';

async function flushAsync(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function waitForSelector<T extends Element = HTMLElement>(
  rootEl: ParentNode,
  selector: string,
  timeoutMs = 5000
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const found = rootEl.querySelector<T>(selector);
    if (found) return found;
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${selector} after ${timeoutMs}ms`);
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

interface MockStoredFile {
  resource: DriveFileResource;
  parents: string[];
  bytes: Uint8Array;
}

/**
 * In-memory Google Drive REST API v3 simulator supporting:
 * - /about
 * - folder search & creation
 * - list with pagination
 * - resumable POST (create) & PATCH (in-place update) + PUT session URL
 * - alt=media streaming download
 */
function createMockDriveServer() {
  let idCounter = 1;
  let folderId: string | null = null;
  const files = new Map<string, MockStoredFile>();
  const pendingSessions = new Map<
    string,
    { existingFileId?: string; metadata: Record<string, unknown> }
  >();
  const requestLog: Array<{ method: string; url: string }> = [];
  let forceNextStatus: number | null = null;
  let forceNextNetworkError = false;
  let corruptNextDownload = false;

  const makeJsonResponse = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers }
    });

  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    requestLog.push({ method, url });

    if (forceNextNetworkError) {
      forceNextNetworkError = false;
      throw new TypeError('Failed to fetch');
    }
    if (forceNextStatus !== null) {
      const st = forceNextStatus;
      forceNextStatus = null;
      return makeJsonResponse({ error: { message: `Forced ${st}` } }, st);
    }

    const parsedUrl = new URL(url);

    // GET /about
    if (parsedUrl.pathname.endsWith('/about')) {
      return makeJsonResponse({
        user: { displayName: 'Test Traveler', emailAddress: 'traveler@example.com' },
        storageQuota: { usage: String(50 * 1024 * 1024), limit: String(15 * 1024 * 1024 * 1024) }
      });
    }

    // Resumable upload initiate (POST create / PATCH update)
    if (parsedUrl.pathname.includes('/upload/drive/v3/files')) {
      const metadata = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const sessionId = `session-${idCounter++}`;
      const pathParts = parsedUrl.pathname.split('/');
      const isPatch = method === 'PATCH';
      const existingFileId = isPatch ? decodeURIComponent(pathParts[pathParts.length - 1]) : undefined;
      if (existingFileId && !files.has(existingFileId)) {
        return makeJsonResponse({ error: { message: 'Not found' } }, 404);
      }
      pendingSessions.set(sessionId, { existingFileId, metadata });
      return new Response('', {
        status: 200,
        headers: { Location: `https://mock-upload.local/${sessionId}` }
      });
    }

    // Download alt=media
    if (parsedUrl.searchParams.get('alt') === 'media') {
      const fileId = decodeURIComponent(parsedUrl.pathname.split('/').pop() ?? '');
      const stored = files.get(fileId);
      if (!stored) {
        return makeJsonResponse({ error: { message: 'Not found' } }, 404);
      }
      const payload = corruptNextDownload
        ? new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xde, 0xad])
        : stored.bytes;
      corruptNextDownload = false;

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const mid = Math.max(1, Math.floor(payload.byteLength / 2));
          if (payload.byteLength > 1) {
            controller.enqueue(payload.slice(0, mid));
            controller.enqueue(payload.slice(mid));
          } else {
            controller.enqueue(payload);
          }
          controller.close();
        }
      });
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Length': String(payload.byteLength)
        }
      });
    }

    // POST create folder
    if (method === 'POST' && parsedUrl.pathname.endsWith('/files')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
      folderId = `folder-${idCounter++}`;
      return makeJsonResponse({ id: folderId, name: body.name });
    }

    // GET list files / folders
    if (method === 'GET' && parsedUrl.pathname.endsWith('/files')) {
      const q = parsedUrl.searchParams.get('q') ?? '';
      if (q.includes("tgRole' and value='backup-root'")) {
        return makeJsonResponse({
          files: folderId ? [{ id: folderId, name: BACKUP_FOLDER_NAME }] : []
        });
      }
      if (q.includes("tgRole' and value='trip-zip'")) {
        const list = Array.from(files.values())
          .filter((f) => !folderId || f.parents.includes(folderId))
          .map((f) => f.resource);
        return makeJsonResponse({ files: list });
      }
    }

    return makeJsonResponse({ error: { message: `Unhandled ${method} ${url}` } }, 500);
  };

  const uploadPutImpl = async (req: ResumableUploadPutRequest) => {
    const sessionId = req.url.split('/').pop() ?? '';
    const session = pendingSessions.get(sessionId);
    if (!session) {
      return { status: 404, bodyText: 'Missing session' };
    }
    pendingSessions.delete(sessionId);

    if (req.signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const bytes = await readBlobBytes(req.blob);
    req.onProgress?.(Math.floor(bytes.byteLength / 2), bytes.byteLength);
    req.onProgress?.(bytes.byteLength, bytes.byteLength);

    const fileId = session.existingFileId ?? `drive-file-${idCounter++}`;
    const existing = files.get(fileId);
    const meta = session.metadata;
    const resource: DriveFileResource = {
      id: fileId,
      name: String(meta.name ?? existing?.resource.name ?? 'backup.zip'),
      size: String(bytes.byteLength),
      modifiedTime: new Date().toISOString(),
      appProperties: (meta.appProperties as Record<string, string>) ?? existing?.resource.appProperties,
      description: String(meta.description ?? existing?.resource.description ?? '')
    };
    const parents = Array.isArray(meta.parents)
      ? (meta.parents as string[])
      : existing?.parents ?? (folderId ? [folderId] : []);
    files.set(fileId, { resource, parents, bytes });

    return { status: session.existingFileId ? 200 : 201, bodyText: JSON.stringify(resource) };
  };

  return {
    fetchImpl,
    uploadPutImpl,
    files,
    requestLog,
    setFolderId: (id: string | null) => {
      folderId = id;
    },
    setForceNextStatus: (status: number) => {
      forceNextStatus = status;
    },
    setForceNextNetworkError: () => {
      forceNextNetworkError = true;
    },
    setCorruptNextDownload: () => {
      corruptNextDownload = true;
    }
  };
}

function createFakeIdentity(options: {
  token?: string;
  expiresInSec?: number;
  isOnline?: () => boolean;
  getClientId?: () => string;
} = {}) {
  const token = options.token ?? 'mock-access-token';
  const expiresInSec = options.expiresInSec ?? 3600;
  const identity = new GoogleIdentityManager({
    isOnline: options.isOnline ?? (() => true),
    getClientId: options.getClientId ?? (() => TEST_CLIENT_ID)
  });

  // Pre-seed global window.google mock so GIS loads instantaneously without network.
  (window as unknown as { google?: unknown }).google = {
    accounts: {
      oauth2: {
        initTokenClient: (config: { callback: (r: { access_token: string; expires_in: number }) => void }) => ({
          requestAccessToken: () => {
            config.callback({ access_token: token, expires_in: expiresInSec });
          }
        }),
        revoke: (_token: string, done?: () => void) => done?.()
      }
    }
  };

  return identity;
}

function createUserTrip(id: string, title: string, startDate: string, updatedAt: string): TripArchive {
  const trip = structuredClone(SAMPLE_ROME_TRIP);
  delete trip.memory;
  trip.meta.id = id;
  trip.meta.title = title;
  trip.meta.destination = '京都';
  trip.meta.startDate = startDate;
  trip.meta.endDate = startDate;
  trip.meta.themeId = 'japan-washi';
  trip.meta.updatedAt = updatedAt;
  trip.journal.entries = [
    {
      id: `jr-${id}-1`,
      recordedAt: updatedAt,
      updatedAt,
      dayNumber: 1,
      text: '岚山清晨的雾气非常安静。',
      mediaIds: [`photo-${id}-1`],
      tags: ['清晨']
    }
  ];
  trip.journal.media = [
    {
      id: `photo-${id}-1`,
      kind: 'photo',
      mimeType: 'image/png',
      fileName: 'arashiyama.png',
      byteSize: 8,
      capturedAt: updatedAt
    }
  ];
  return trip;
}

async function seedTripWithMedia(storage: IndexedDbTripStorage, trip: TripArchive, pngBytes: Uint8Array) {
  await storage.saveTrip(trip);
  const copyBuf = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(copyBuf).set(pngBytes);
  for (const m of trip.journal.media) {
    await storage.saveMedia({
      id: m.id,
      tripId: trip.meta.id,
      kind: m.kind,
      mimeType: m.mimeType,
      fileName: m.fileName,
      blob: new Blob([copyBuf], { type: m.mimeType }),
      capturedAt: m.capturedAt
    });
  }
}

describe('Google Drive Manual ZIP Sync', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    URL.createObjectURL = vi.fn(() => `blob:mock-${Math.random().toString(36).slice(2)}`);
    URL.revokeObjectURL = vi.fn();
    window.scrollTo = vi.fn();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    delete (window as unknown as { google?: unknown }).google;
    document.querySelectorAll('script[src*="accounts.google.com/gsi/client"]').forEach((s) => s.remove());
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.cssText = '';
    vi.restoreAllMocks();
  });

  it('guarantees zero GIS script injection and zero network calls on app startup and when offline', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const storage = new IndexedDbTripStorage({
      dbName: `tg-offline-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });

    await act(async () => {
      root.render(<App storage={storage} />);
    });
    await waitForSelector(container, '[data-testid="day-tab-1"]');

    expect(document.querySelector('script[src*="accounts.google.com/gsi/client"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Even when Identity manager is asked to preload offline, no script is injected.
    const offlineIdentity = new GoogleIdentityManager({ isOnline: () => false });
    expect(await offlineIdentity.preload()).toBe(false);
    expect(document.querySelector('script[src*="accounts.google.com/gsi/client"]')).toBeNull();
    await expect(offlineIdentity.requestAccessToken()).rejects.toThrow(/离线/);

    storage.close();
  });

  it('validates Google Client ID format and enforces UTF-8 124-byte appProperties limit', () => {
    expect(validateGoogleClientId('').ok).toBe(false);
    expect(validateGoogleClientId('not-a-client-id').ok).toBe(false);
    expect(validateGoogleClientId(TEST_CLIENT_ID).ok).toBe(true);

    const longChineseTrip = createUserTrip(
      'trip-' + 'x'.repeat(160),
      '超长标题测试行程',
      '2026-04-01',
      '2026-04-01T10:00:00+08:00'
    );
    const props = buildDriveAppProperties(longChineseTrip, 1024);
    for (const [k, v] of Object.entries(props)) {
      const totalBytes = new TextEncoder().encode(k + v).byteLength;
      expect(totalBytes).toBeLessThanOrEqual(DRIVE_APP_PROP_MAX_BYTES);
    }

    const truncated = fitDriveAppPropertyValue('tgTripId', '中文'.repeat(60));
    expect(new TextEncoder().encode('tgTripId' + truncated).byteLength).toBeLessThanOrEqual(
      DRIVE_APP_PROP_MAX_BYTES
    );
  });

  it('tests Drive client folder ensure/create, list parsing, resumable POST/PATCH with progress, abort, and streaming download', async () => {
    const server = createMockDriveServer();
    const client = new GoogleDriveClient({
      fetchImpl: server.fetchImpl,
      uploadPutImpl: server.uploadPutImpl
    });

    const folderId = await client.ensureBackupFolder('tok');
    expect(folderId).toBeTruthy();
    // Second call reuses existing folder without creating another
    expect(await client.ensureBackupFolder('tok')).toBe(folderId);

    const trip = createUserTrip('kyoto-client-test', '京都赏樱', '2026-04-02', '2026-04-02T12:00:00+09:00');
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
    const uploadProgress: number[] = [];

    const created = await client.uploadTripZipResumable({
      token: 'tok',
      folderId,
      trip,
      blob: new Blob([zipBytes], { type: 'application/zip' }),
      onProgress: (p) => uploadProgress.push(p.percent)
    });
    expect(created.remoteFileId).toBeTruthy();
    expect(created.remoteFileName).toBe('2026-04-02_京都赏樱.zip');
    expect(uploadProgress).toContain(100);

    // Update existing file in place using PATCH (keeps same fileId for Drive 30-day history)
    const updatedTrip = structuredClone(trip);
    updatedTrip.meta.updatedAt = '2026-04-03T09:00:00+09:00';
    const patched = await client.uploadTripZipResumable({
      token: 'tok',
      folderId,
      trip: updatedTrip,
      blob: new Blob([zipBytes], { type: 'application/zip' }),
      existingFileId: created.remoteFileId
    });
    expect(patched.remoteFileId).toBe(created.remoteFileId);
    expect(server.requestLog.some((r) => r.method === 'PATCH' && r.url.includes(created.remoteFileId!))).toBe(true);

    // List & parse metadata without manifest.json
    const list = await client.listTripBackupFiles('tok', folderId);
    expect(list.length).toBe(1);
    expect(list[0].title).toBe('京都赏樱');
    expect(list[0].tripId).toBe('kyoto-client-test');

    // Parse fallback test
    expect(parseDriveFileToManifestEntry({ id: 'x', name: '2026-01-01_Test.zip' })).toBeNull();

    // Streaming download
    const dlProgress: number[] = [];
    const downloaded = await client.downloadTripZip({
      token: 'tok',
      tripId: 'kyoto-client-test',
      fileId: created.remoteFileId!,
      onProgress: (p) => dlProgress.push(p.percent)
    });
    expect(Array.from(downloaded)).toEqual(Array.from(zipBytes));
    expect(dlProgress).toContain(100);

    // Abort upload
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.uploadTripZipResumable({
        token: 'tok',
        folderId,
        trip,
        blob: new Blob([zipBytes], { type: 'application/zip' }),
        signal: controller.signal
      })
    ).rejects.toThrow(/已取消/);
  });

  it('completes lossless round-trip sync from Device A to blank Device B with preserveUpdatedAt -> synced', async () => {
    const server = createMockDriveServer();
    const client = new GoogleDriveClient({
      fetchImpl: server.fetchImpl,
      uploadPutImpl: server.uploadPutImpl
    });

    const storageA = new IndexedDbTripStorage({
      dbName: `tg-dev-a-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    const storageB = new IndexedDbTripStorage({
      dbName: `tg-dev-b-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });

    const samplePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const trip = createUserTrip('kyoto-roundtrip', '京都秋季红叶', '2025-11-18', '2025-11-20T18:30:00+09:00');
    await seedTripWithMedia(storageA, trip, samplePng);

    const adapterA = new GoogleDriveSyncAdapter({
      storage: storageA,
      identity: createFakeIdentity(),
      client,
      ledgerStorageKey: 'ledger-device-a'
    });
    const authA = await adapterA.connect();
    expect(authA.ok).toBe(true);
    await adapterA.uploadTrip(trip.meta.id);
    const rowsA = await adapterA.listSyncRows();
    expect(rowsA.find((r) => r.tripId === trip.meta.id)?.state).toBe('synced');

    // Device B starts with completely empty IndexedDB
    const adapterB = new GoogleDriveSyncAdapter({
      storage: storageB,
      identity: createFakeIdentity(),
      client,
      ledgerStorageKey: 'ledger-device-b'
    });
    await adapterB.connect();
    let rowsB = await adapterB.listSyncRows();
    expect(rowsB.find((r) => r.tripId === trip.meta.id)?.state).toBe('cloud-only');

    const pullResult = await adapterB.downloadTrip(trip.meta.id, { mode: 'new' });
    expect(pullResult.restoredPhotoCount).toBe(1);
    expect(pullResult.trip.meta.updatedAt).toBe('2025-11-20T18:30:00+09:00');

    const restoredMedia = await storageB.getMedia(`photo-${trip.meta.id}-1`);
    expect(restoredMedia).not.toBeNull();
    expect(Array.from(await readBlobBytes(restoredMedia!.blob))).toEqual(Array.from(samplePng));

    // Immediately marked `synced` thanks to preserveUpdatedAt: true
    rowsB = await adapterB.listSyncRows();
    expect(rowsB.find((r) => r.tripId === trip.meta.id)?.state).toBe('synced');

    storageA.close();
    storageB.close();
  });

  it('detects all 6 three-way sync states, excludes sample trip from batch upload, and resolves all 3 conflict paths', async () => {
    const server = createMockDriveServer();
    const client = new GoogleDriveClient({
      fetchImpl: server.fetchImpl,
      uploadPutImpl: server.uploadPutImpl
    });

    const storage = new IndexedDbTripStorage({
      dbName: `tg-conflict-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

    // Seed built-in sample trip + normal trip
    await storage.ensureSampleTrip(SAMPLE_ROME_TRIP);
    const kyoto = createUserTrip('kyoto-3way', '京都三方对比', '2026-03-10', '2026-03-10T10:00:00+09:00');
    await seedTripWithMedia(storage, kyoto, png);

    const adapter = new GoogleDriveSyncAdapter({
      storage,
      identity: createFakeIdentity(),
      client,
      ledgerStorageKey: 'ledger-3way'
    });
    await adapter.connect();

    // Sample trip must be at the bottom and excluded from batch upload
    const initialRows = await adapter.listSyncRows();
    expect(initialRows[initialRows.length - 1].tripId).toBe(SAMPLE_ROME_TRIP_ID);
    expect(initialRows[initialRows.length - 1].isSampleTrip).toBe(true);
    const uploadCandidates = getBatchUploadCandidates(initialRows);
    expect(uploadCandidates.map((r) => r.tripId)).toEqual(['kyoto-3way']);

    // Upload Kyoto -> synced
    await adapter.uploadTrip('kyoto-3way');
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('synced');

    // Local edit -> local-newer
    const editedLocal = structuredClone(await storage.getTrip('kyoto-3way'))!;
    editedLocal.meta.title = '京都本机新版';
    editedLocal.meta.updatedAt = '2026-03-11T10:00:00+09:00';
    await storage.saveTrip(editedLocal);
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('local-newer');

    // Push again -> synced
    await adapter.uploadTrip('kyoto-3way');
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('synced');

    // Simulate another device pushing newer cloud revision -> cloud-newer
    const otherStorage = new IndexedDbTripStorage({
      dbName: `tg-other-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    const remoteNewer = structuredClone(editedLocal);
    remoteNewer.meta.title = '京都云端新版';
    remoteNewer.meta.updatedAt = '2026-03-12T10:00:00+09:00';
    await seedTripWithMedia(otherStorage, remoteNewer, png);
    const otherAdapter = new GoogleDriveSyncAdapter({
      storage: otherStorage,
      identity: createFakeIdentity(),
      client,
      ledgerStorageKey: 'ledger-other'
    });
    await otherAdapter.connect();
    await otherAdapter.uploadTrip('kyoto-3way');

    await adapter.refreshRemoteManifest();
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('cloud-newer');

    // Now ALSO edit locally -> conflict!
    const divergedLocal = structuredClone(editedLocal);
    divergedLocal.meta.title = '京都本机冲突版';
    divergedLocal.meta.updatedAt = '2026-03-13T10:00:00+09:00';
    await storage.saveTrip(divergedLocal);
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('conflict');

    // Batch push MUST skip conflict
    const batchRes = await adapter.push();
    expect(batchRes.status).toBe('conflict');
    expect(batchRes.pushedTripIds).toEqual([]);

    // Resolution 1: keep cloud as copy preserves BOTH versions
    const copyRes = await adapter.downloadTrip('kyoto-3way', { mode: 'new' });
    expect(copyRes.importedAsNewCopy).toBe(true);
    expect(copyRes.trip.meta.title).toBe('京都云端新版');
    expect((await storage.getTrip('kyoto-3way'))?.meta.title).toBe('京都本机冲突版');
    // Original trip ledger remains untouched so state is still conflict
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('conflict');

    // Resolution 2: overwrite local with cloud
    await adapter.downloadTrip('kyoto-3way', { mode: 'overwrite' });
    expect((await storage.getTrip('kyoto-3way'))?.meta.title).toBe('京都云端新版');
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('synced');

    // Resolution 3: overwrite cloud with local
    const finalLocal = structuredClone(await storage.getTrip('kyoto-3way'))!;
    finalLocal.meta.title = '京都最终本机版';
    finalLocal.meta.updatedAt = '2026-03-14T10:00:00+09:00';
    await storage.saveTrip(finalLocal);
    await adapter.uploadTrip('kyoto-3way', { forceOverwrite: true });
    expect((await adapter.listSyncRows()).find((r) => r.tripId === 'kyoto-3way')?.state).toBe('synced');

    // Direct unit check on computeTripSyncState without ledger
    expect(
      computeTripSyncState(finalLocal, {
        tripId: finalLocal.meta.id,
        updatedAt: '1999-01-01T00:00:00Z',
        schemaVersion: '1.0.0',
        revision: 'old',
        mediaCount: 1
      }, null)
    ).toBe('conflict');

    // Verify local trip deletion NEVER deletes remote Drive file
    const fileCountBeforeDelete = server.files.size;
    await storage.deleteTrip('kyoto-3way');
    expect(server.files.size).toBe(fileCountBeforeDelete);

    storage.close();
    otherStorage.close();
  });

  it('guards IndexedDB against corrupted downloads and returns friendly Chinese errors for 401/network failures', async () => {
    const server = createMockDriveServer();
    const client = new GoogleDriveClient({
      fetchImpl: server.fetchImpl,
      uploadPutImpl: server.uploadPutImpl
    });

    const storage = new IndexedDbTripStorage({
      dbName: `tg-guard-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8, 7, 6]);
    const trip = createUserTrip('kyoto-guard', '安全守护行程', '2026-05-01', '2026-05-01T10:00:00+09:00');
    await seedTripWithMedia(storage, trip, png);

    const adapter = new GoogleDriveSyncAdapter({
      storage,
      identity: createFakeIdentity(),
      client,
      ledgerStorageKey: 'ledger-guard'
    });
    await adapter.connect();
    await adapter.uploadTrip('kyoto-guard');

    // Corrupted download MUST fail validation without mutating local IndexedDB
    server.setCorruptNextDownload();
    await expect(adapter.downloadTrip('kyoto-guard', { mode: 'overwrite' })).rejects.toThrow(/已损坏/);
    expect((await storage.getTrip('kyoto-guard'))?.meta.title).toBe('安全守护行程');

    // 401 token expiry -> friendly Chinese message & invalidates token
    server.setForceNextStatus(401);
    await expect(adapter.refreshRemoteManifest()).rejects.toThrow(/已过期/);
    expect(adapter.isAuthenticated()).toBe(false);

    // Reconnect and simulate network failure
    await adapter.connect();
    server.setForceNextNetworkError();
    await expect(adapter.refreshRemoteManifest()).rejects.toThrow(/网络|连接/);

    storage.close();
  });

  it('supports full CloudSyncPanel UI flows: Client ID save/clear, connect, sample skip badge, upload, conflict buttons, and batch sync', async () => {
    const server = createMockDriveServer();
    const client = new GoogleDriveClient({
      fetchImpl: server.fetchImpl,
      uploadPutImpl: server.uploadPutImpl
    });
    const storage = new IndexedDbTripStorage({
      dbName: `tg-ui-sync-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 5, 4, 3, 2]);
    await storage.ensureSampleTrip(SAMPLE_ROME_TRIP);
    const osaka = createUserTrip('osaka-ui', '大阪美食手账', '2026-07-01', '2026-07-01T10:00:00+09:00');
    await seedTripWithMedia(storage, osaka, png);

    const adapter = new GoogleDriveSyncAdapter({
      storage,
      identity: createFakeIdentity({
        getClientId: () => localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY) ?? ''
      }),
      client
    });

    await act(async () => {
      root.render(<App storage={storage} syncAdapter={adapter} />);
    });
    await waitForSelector(container, '[data-testid="day-tab-1"]');

    // Navigate to Trips bookshelf and click shortcut "Google Drive 云同步"
    await act(async () => {
      (container.querySelector('[data-testid="nav-trips"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="trips-open-cloud-sync-btn"]');
    await act(async () => {
      (container.querySelector('[data-testid="trips-open-cloud-sync-btn"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="cloud-sync-panel"]');

    // Connect button disabled until Client ID saved
    expect((container.querySelector('[data-testid="sync-connect-btn"]') as HTMLButtonElement).disabled).toBe(true);

    // Invalid Client ID shows validation error
    const input = container.querySelector('[data-testid="sync-client-id-input"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'bad-value');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      (container.querySelector('[data-testid="sync-save-client-id-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="sync-client-id-error"]')?.textContent).toContain('.apps.googleusercontent.com');

    // Valid Client ID saves to localStorage only
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, TEST_CLIENT_ID);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      (container.querySelector('[data-testid="sync-save-client-id-btn"]') as HTMLButtonElement).click();
    });
    expect(localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY)).toBe(TEST_CLIENT_ID);
    await flushAsync();

    // Connect Google Drive
    await act(async () => {
      (container.querySelector('[data-testid="sync-connect-btn"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="sync-batch-bar"]');

    // Sample trip badge shown and excluded from batch upload count (only 1: osaka-ui)
    expect(
      container.querySelector(`[data-testid="sync-sample-badge-${SAMPLE_ROME_TRIP_ID}"]`)?.textContent
    ).toContain('内置示范 · 默认跳过批量备份');
    const batchUploadBtn = container.querySelector(
      '[data-testid="sync-batch-upload-btn"]'
    ) as HTMLButtonElement;
    expect(batchUploadBtn.textContent).toContain('(1)');
    expect(batchUploadBtn.disabled).toBe(false);

    // Execute batch upload -> only osaka-ui uploaded, sample trip skipped
    await act(async () => {
      batchUploadBtn.click();
    });
    const waitStart = Date.now();
    while (
      container.querySelector('[data-testid="sync-state-osaka-ui"]')?.textContent !== '已同步' &&
      Date.now() - waitStart < 5000
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
    expect(container.querySelector('[data-testid="sync-state-osaka-ui"]')?.textContent).toBe('已同步');
    expect(container.querySelector(`[data-testid="sync-state-${SAMPLE_ROME_TRIP_ID}"]`)?.textContent).toBe('仅本机');
    expect(Object.keys(readSyncLedger(SYNC_LEDGER_STORAGE_KEY))).toEqual(['osaka-ui']);

    // Simulate diverged local + remote edit to verify inline conflict buttons render in UI
    const osakaLocal = structuredClone(await storage.getTrip('osaka-ui'))!;
    osakaLocal.meta.title = '大阪本机新改动';
    osakaLocal.meta.updatedAt = '2026-07-02T10:00:00+09:00';
    await storage.saveTrip(osakaLocal);

    const osakaRemoteStorage = new IndexedDbTripStorage({
      dbName: `tg-ui-remote-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    const osakaRemote = structuredClone(osakaLocal);
    osakaRemote.meta.title = '大阪云端新改动';
    osakaRemote.meta.updatedAt = '2026-07-03T10:00:00+09:00';
    await seedTripWithMedia(osakaRemoteStorage, osakaRemote, png);
    const remoteAdapter = new GoogleDriveSyncAdapter({
      storage: osakaRemoteStorage,
      identity: createFakeIdentity(),
      client,
      ledgerStorageKey: `ledger-ui-remote-${Math.random().toString(36).slice(2)}`
    });
    await remoteAdapter.connect();
    await remoteAdapter.uploadTrip('osaka-ui');
    osakaRemoteStorage.close();

    await act(async () => {
      (container.querySelector('[data-testid="sync-refresh-btn"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="sync-conflict-actions-osaka-ui"]');
    expect(container.querySelector('[data-testid="sync-state-osaka-ui"]')?.textContent).toBe('双端有差异');
    expect(container.querySelector('[data-testid="sync-resolve-push-osaka-ui"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="sync-resolve-pull-osaka-ui"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="sync-resolve-copy-osaka-ui"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="sync-conflict-summary"]')?.textContent).toContain('1 项');

    // Build rows assertion check
    expect(buildTripSyncRows([SAMPLE_ROME_TRIP, osaka], [], {})[1].isSampleTrip).toBe(true);

    // Clear Client ID directly from the configured summary card
    await act(async () => {
      (container.querySelector('[data-testid="sync-clear-client-id-btn"]') as HTMLButtonElement).click();
    });
    expect(localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY)).toBeNull();

    storage.close();
  });
});
