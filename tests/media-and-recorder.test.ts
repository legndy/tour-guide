import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import { isValidIsoDateTime, validateTripArchive } from '../src/types/index.ts';
import {
  OfflineAudioRecorder,
  buildJournalMediaFileName,
  buildMediaPackagePath,
  createManagedObjectUrlRegistry,
  describeRecorderCapability,
  formatMediaDuration,
  mapRecorderError,
  nowLocalIsoString,
  pickSupportedAudioMimeType,
  pruneUnreferencedJournalMedia,
  saveAudioRecordingToStorage,
  saveCompressedPhotoToStorage
} from '../src/utils/index.ts';

class MockTrack {
  stopped = false;
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

class MockMediaStream {
  readonly tracks: MockTrack[];
  constructor(tracks: MockTrack[] = [new MockTrack()]) {
    this.tracks = tracks;
  }
  getTracks() {
    return this.tracks;
  }
}

class MockMediaRecorder {
  static supportedTypes = new Set<string>(['audio/webm;codecs=opus', 'audio/webm']);
  static isTypeSupported(mimeType: string) {
    return MockMediaRecorder.supportedTypes.has(mimeType);
  }
  static lastInstance: MockMediaRecorder | null = null;

  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  emitDataOnStop = true;
  chunkSizeBytes = 256;

  constructor(_stream: MediaStream, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? 'audio/webm';
    MockMediaRecorder.lastInstance = this;
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    setTimeout(() => {
      if (this.emitDataOnStop && this.chunkSizeBytes > 0) {
        this.ondataavailable?.({
          data: new Blob([new Uint8Array(this.chunkSizeBytes)], { type: this.mimeType })
        });
      }
      this.onstop?.();
    }, 5);
  }
}

describe('Media utilities, photo compression, orphan pruning, and OfflineAudioRecorder', () => {
  let storage: IndexedDbTripStorage;
  let origMediaRecorder: unknown;
  let origMediaDevices: PropertyDescriptor | undefined;
  let origIsSecureContext: PropertyDescriptor | undefined;
  let origCreateObjectURL: typeof URL.createObjectURL;
  let origRevokeObjectURL: typeof URL.revokeObjectURL;

  beforeEach(() => {
    storage = new IndexedDbTripStorage({
      dbName: `tg-media-test-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    origMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    origMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    origIsSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    origCreateObjectURL = URL.createObjectURL;
    origRevokeObjectURL = URL.revokeObjectURL;
  });

  afterEach(() => {
    storage.close();
    if (origMediaRecorder === undefined) {
      delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    } else {
      (globalThis as { MediaRecorder?: unknown }).MediaRecorder = origMediaRecorder;
    }
    if (origMediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', origMediaDevices);
    } else {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
    if (origIsSecureContext) {
      Object.defineProperty(window, 'isSecureContext', origIsSecureContext);
    } else {
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    }
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('produces valid timezone-aware ISO timestamps and ASCII package-spec media paths', () => {
    const iso = nowLocalIsoString(new Date('2026-05-12T08:42:15.000Z'));
    expect(isValidIsoDateTime(iso)).toBe(true);

    const photoName = buildJournalMediaFileName('photo', 'image/jpeg', 'media-photo-AbC123');
    expect(photoName).toMatch(/^[a-z0-9-]+\.jpg$/);
    expect(buildMediaPackagePath(photoName)).toBe(`media/${photoName}`);

    const voiceName = buildJournalMediaFileName('voice', 'audio/webm;codecs=opus', 'media-voice-99');
    expect(voiceName).toMatch(/^[a-z0-9-]+\.webm$/);
    expect(buildMediaPackagePath(voiceName)).toBe(`media/${voiceName}`);

    expect(formatMediaDuration(0)).toBe('0:00');
    expect(formatMediaDuration(8.4)).toBe('0:08');
    expect(formatMediaDuration(125)).toBe('2:05');
  });

  it('tracks and revokes created Object URLs cleanly via registry', () => {
    let seq = 0;
    const revoked: string[] = [];
    URL.createObjectURL = vi.fn(() => `blob:test-${++seq}`);
    URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });

    const reg = createManagedObjectUrlRegistry();
    const u1 = reg.create(new Blob(['a']));
    const u2 = reg.create(new Blob(['b']));
    expect(reg.size()).toBe(2);

    reg.revoke(u1!);
    reg.revoke(u1!); // idempotent
    expect(reg.size()).toBe(1);
    expect(revoked).toEqual([u1]);

    reg.revokeAll();
    expect(reg.size()).toBe(0);
    expect(revoked).toEqual([u1, u2]);
  });

  it('compresses large raster photos when canvas is available and persists binary Blob with schema-valid metadata', async () => {
    // Mock Image & Canvas to verify real downscale + toBlob compression pipeline
    const origImage = globalThis.Image;
    const origCreateElement = document.createElement.bind(document);
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    URL.createObjectURL = vi.fn(() => {
      const next = `blob:opt-${createdUrls.length + 1}`;
      createdUrls.push(next);
      return next;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    class MockImage {
      naturalWidth = 4000;
      naturalHeight = 3000;
      width = 4000;
      height = 3000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    (globalThis as { Image?: unknown }).Image = MockImage;

    const fakeDrawImage = vi.fn();
    let capturedCanvasSize = { w: 0, h: 0 };
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      if (tag === 'canvas') {
        const fakeCanvas = {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: fakeDrawImage }),
          toBlob: (cb: BlobCallback, type?: string) => {
            capturedCanvasSize = { w: fakeCanvas.width, h: fakeCanvas.height };
            cb(new Blob([new Uint8Array(24 * 1024)], { type: type || 'image/jpeg' }));
          }
        };
        return fakeCanvas as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tag, options);
    });

    try {
      const bigBytes = new Uint8Array(300 * 1024);
      const bigFile = new File([bigBytes], 'rome-sunset.jpg', { type: 'image/jpeg' });
      const saved = await saveCompressedPhotoToStorage(bigFile, 'trip-1', storage, {
        maxDimension: 1600,
        quality: 0.82
      });

      expect(capturedCanvasSize).toEqual({ w: 1600, h: 1200 });
      expect(fakeDrawImage).toHaveBeenCalledTimes(1);
      expect(saved.attachment.kind).toBe('photo');
      expect(saved.attachment.width).toBe(1600);
      expect(saved.attachment.height).toBe(1200);
      expect(saved.attachment.byteSize).toBe(24 * 1024);
      expect(saved.attachment.packagePath).toMatch(/^media\/[a-z0-9-]+\.jpg$/);
      expect(isValidIsoDateTime(saved.attachment.capturedAt)).toBe(true);
      expect(revokedUrls).toEqual(createdUrls);

      const stored = await storage.getMedia(saved.attachment.id);
      expect(stored).not.toBeNull();
      expect(stored!.byteSize).toBe(24 * 1024);
    } finally {
      (globalThis as { Image?: unknown }).Image = origImage;
    }
  });

  it('prunes unreferenced journal.media while protecting media referenced by other entries, guide, or memory', () => {
    const trip = structuredClone(SAMPLE_ROME_TRIP);
    trip.journal.media.push(
      {
        id: 'media-orphan',
        kind: 'photo',
        mimeType: 'image/jpeg',
        fileName: 'orphan.jpg',
        capturedAt: '2026-05-12T10:00:00+02:00',
        packagePath: 'media/orphan.jpg'
      },
      {
        id: 'media-shared',
        kind: 'photo',
        mimeType: 'image/jpeg',
        fileName: 'shared.jpg',
        capturedAt: '2026-05-12T10:01:00+02:00',
        packagePath: 'media/shared.jpg'
      }
    );
    // Keep only media-shared referenced by an entry, and remove entry 0 (which referenced sample baldacchino)
    trip.journal.entries = [
      {
        id: 'jr-shared-holder',
        text: '保留共享图',
        mediaIds: ['media-shared'],
        recordedAt: '2026-05-12T10:05:00+02:00',
        updatedAt: '2026-05-12T10:05:00+02:00'
      }
    ];
    // Update memory to keep referencing media-sample-baldacchino-sketch only
    trip.memory!.sections[0].journalEntryIds = [];
    trip.memory!.sections[0].featuredMediaIds = ['media-sample-baldacchino-sketch'];

    const pruned = pruneUnreferencedJournalMedia(trip);
    const ids = new Set(pruned.journal.media.map((m) => m.id));
    expect(ids.has('media-orphan')).toBe(false);
    expect(ids.has('media-sample-tiber-ambient')).toBe(false);
    expect(ids.has('media-shared')).toBe(true);
    expect(ids.has('media-sample-baldacchino-sketch')).toBe(true);
    expect(validateTripArchive(pruned).ok).toBe(true);
  });

  it('probes supported audio MIME types and classifies insecure/unsupported/permission errors', () => {
    MockMediaRecorder.supportedTypes = new Set(['audio/mp4']);
    expect(pickSupportedAudioMimeType(MockMediaRecorder as unknown as typeof MediaRecorder)).toBe(
      'audio/mp4'
    );

    MockMediaRecorder.supportedTypes = new Set();
    expect(
      pickSupportedAudioMimeType(MockMediaRecorder as unknown as typeof MediaRecorder)
    ).toBeUndefined();

    // Insecure context
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
    const insecureCap = describeRecorderCapability();
    expect(insecureCap.supported).toBe(false);
    expect(insecureCap.reason).toBe('insecure-context');
    expect(insecureCap.message).toContain('HTTPS');

    // Unsupported browser (no MediaRecorder)
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    const unsupportedCap = describeRecorderCapability();
    expect(unsupportedCap.supported).toBe(false);
    expect(unsupportedCap.reason).toBe('unsupported');

    // Error messages are friendly and recoverable in Chinese
    expect(mapRecorderError({ name: 'NotAllowedError' })).toContain('麦克风权限');
    expect(mapRecorderError({ name: 'NotFoundError' })).toContain('没有检测到可用');
    expect(mapRecorderError({ name: 'NotReadableError' })).toContain('占用');
    expect(mapRecorderError({ name: 'SecurityError' })).toContain('HTTPS');
  });

  it('records audio offline, persists it to IndexedDB, releases mic tracks on stop/cancel/dispose, and handles denied permissions', async () => {
    const track = new MockTrack();
    const getUserMediaMock = vi.fn(async () => new MockMediaStream([track]));

    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: getUserMediaMock },
      configurable: true
    });
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = MockMediaRecorder;
    MockMediaRecorder.supportedTypes = new Set(['audio/webm;codecs=opus']);

    const states: string[] = [];
    const errors: string[] = [];
    const recorder = new OfflineAudioRecorder({
      onStateChange: (s) => states.push(s),
      onError: (e) => errors.push(e)
    });

    await recorder.start();
    expect(recorder.getState()).toBe('recording');
    const result = await recorder.stop();
    expect(result).not.toBeNull();
    expect(result!.blob.size).toBe(256);
    expect(result!.mimeType).toBe('audio/webm;codecs=opus');
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(states).toContain('recording');
    expect(recorder.getState()).toBe('idle');

    // Persist recording to IndexedDB
    const savedAudio = await saveAudioRecordingToStorage(result!, 'trip-1', storage);
    expect(savedAudio.attachment.kind).toBe('audio');
    expect(savedAudio.attachment.packagePath).toMatch(/^media\/[a-z0-9-]+\.webm$/);
    expect(await storage.getMedia(savedAudio.attachment.id)).not.toBeNull();

    // Cancel releases mic track and resolves cleanly
    const track2 = new MockTrack();
    getUserMediaMock.mockResolvedValueOnce(new MockMediaStream([track2]));
    await recorder.start();
    recorder.cancel();
    expect(track2.stop).toHaveBeenCalledTimes(1);
    expect(recorder.getState()).toBe('idle');

    // Denied permission produces friendly Chinese error and enters error state
    const deniedErr = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    getUserMediaMock.mockRejectedValueOnce(deniedErr);
    await expect(recorder.start()).rejects.toThrow('麦克风权限');
    expect(recorder.getState()).toBe('error');
    expect(errors[errors.length - 1]).toContain('麦克风权限');

    // Dispose releases active track even mid-recording
    const track3 = new MockTrack();
    getUserMediaMock.mockResolvedValueOnce(new MockMediaStream([track3]));
    await recorder.start();
    recorder.dispose();
    expect(track3.stop).toHaveBeenCalledTimes(1);
  });

  it('guards against stale getUserMedia resolve/reject and stale onstop after rapid cancel + restart (m2)', async () => {
    interface Deferred<T> {
      promise: Promise<T>;
      resolve: (value: T) => void;
      reject: (err: unknown) => void;
    }
    const createDeferred = <T,>(): Deferred<T> => {
      let resolve!: (value: T) => void;
      let reject!: (err: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const g1 = createDeferred<MockMediaStream>();
    const g2 = createDeferred<MockMediaStream>();
    const g3 = createDeferred<MockMediaStream>();
    const g4 = createDeferred<MockMediaStream>();
    const getUserMediaMock = vi
      .fn()
      .mockReturnValueOnce(g1.promise)
      .mockReturnValueOnce(g2.promise)
      .mockReturnValueOnce(g3.promise)
      .mockReturnValueOnce(g4.promise);

    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: getUserMediaMock },
      configurable: true
    });
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = MockMediaRecorder;
    MockMediaRecorder.supportedTypes = new Set(['audio/webm;codecs=opus']);

    const errors: string[] = [];
    const recorder = new OfflineAudioRecorder({
      onError: (e) => errors.push(e)
    });

    // Scenario A: cancel attempt 1 while getUserMedia is pending, restart attempt 2,
    // then attempt 1 resolves late -> track1 MUST be stopped without disturbing attempt 2.
    const start1 = recorder.start();
    expect(recorder.getState()).toBe('requesting');
    recorder.cancel();
    expect(recorder.getState()).toBe('idle');

    const start2 = recorder.start();
    const track1 = new MockTrack();
    const track2 = new MockTrack();
    g2.resolve(new MockMediaStream([track2]));
    await start2;
    const rec2 = MockMediaRecorder.lastInstance!;
    expect(recorder.getState()).toBe('recording');

    g1.resolve(new MockMediaStream([track1]));
    await start1;

    expect(track1.stop).toHaveBeenCalledTimes(1);
    expect(track2.stop).not.toHaveBeenCalled();
    expect(recorder.getState()).toBe('recording');

    // Scenario B: cancel attempt 2 (its async onstop fires in ~5ms), immediately start attempt 3,
    // and ensure stale onstop from attempt 2 does NOT tear down attempt 3.
    const track3 = new MockTrack();
    recorder.cancel();
    const start3 = recorder.start();
    g3.resolve(new MockMediaStream([track3]));
    await start3;
    expect(recorder.getState()).toBe('recording');
    expect(rec2.state).toBe('inactive');

    // Wait past MockMediaRecorder.stop()'s 5ms async onstop timer
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(track3.stop).not.toHaveBeenCalled();
    expect(recorder.getState()).toBe('recording');

    const result3 = await recorder.stop();
    expect(result3).not.toBeNull();
    expect(track3.stop).toHaveBeenCalledTimes(1);
    expect(recorder.getState()).toBe('idle');

    // Scenario C: stale getUserMedia rejection from a canceled attempt must not flip active attempt to error.
    const start4 = recorder.start();
    recorder.cancel();
    const track5 = new MockTrack();
    getUserMediaMock.mockResolvedValueOnce(new MockMediaStream([track5]));
    await recorder.start();
    expect(recorder.getState()).toBe('recording');

    g4.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
    await start4;
    expect(recorder.getState()).toBe('recording');
    expect(errors).toHaveLength(0);
    expect(track5.stop).not.toHaveBeenCalled();

    recorder.dispose();
    expect(track5.stop).toHaveBeenCalledTimes(1);
  });
});
