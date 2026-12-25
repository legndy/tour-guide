import type { TripStorage } from '../storage/index.ts';
import type { ImageRef, MediaAttachment, TripArchive } from '../types/index.ts';
import {
  createEntityId,
  extractMediaIdFromImage,
  optimizeImageFile,
  parseMediaIdFromSrc
} from './image.ts';
import type { OptimizeImageOptions } from './image.ts';

export const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg'
] as const;

export type RecorderState = 'idle' | 'requesting' | 'recording' | 'stopping' | 'error';

export type RecorderCapabilityReason = 'insecure-context' | 'unsupported' | 'no-device';

export interface RecorderCapability {
  supported: boolean;
  reason?: RecorderCapabilityReason;
  message?: string;
}

export interface AudioRecordingResult {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  capturedAt: string;
}

export interface SavedMediaResult {
  attachment: MediaAttachment;
  byteSize: number;
}

export interface ManagedObjectUrlRegistry {
  create(blob: Blob): string | null;
  revoke(url: string): void;
  revokeAll(): void;
  size(): number;
}

/**
 * Format a Date as a timezone-aware ISO 8601 string preserving local wall-clock time
 * (e.g. "2026-05-12T08:42:15+02:00"), strictly compatible with docs/package-spec.md.
 */
export function nowLocalIsoString(date: Date = new Date()): string {
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const min = pad(date.getMinutes());
  const sec = pad(date.getSeconds());
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMin);
  const offsetHour = pad(Math.floor(absOffset / 60));
  const offsetRemainder = pad(absOffset % 60);
  return `${year}-${month}-${day}T${hour}:${min}:${sec}${sign}${offsetHour}:${offsetRemainder}`;
}

/** Lightweight registry to track and revoke Object URLs safely without memory leaks. */
export function createManagedObjectUrlRegistry(): ManagedObjectUrlRegistry {
  const active = new Set<string>();
  return {
    create(blob: Blob): string | null {
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        return null;
      }
      const url = URL.createObjectURL(blob);
      active.add(url);
      return url;
    },
    revoke(url: string): void {
      if (!active.delete(url)) return;
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    },
    revokeAll(): void {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        for (const url of active) {
          URL.revokeObjectURL(url);
        }
      }
      active.clear();
    },
    size(): number {
      return active.size;
    }
  };
}

/** Map MIME type to an ASCII lowercase file extension for package export safety. */
export function mediaMimeToExtension(mimeType: string, fallback = 'bin'): string {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  switch (normalized) {
    case 'image/webp':
      return 'webp';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/svg+xml':
      return 'svg';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/heic':
      return 'heic';
    case 'audio/webm':
      return 'webm';
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'audio/aac':
      return 'm4a';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'audio/mpeg':
      return 'mp3';
    default:
      return fallback;
  }
}

/**
 * Produce an ASCII-safe lowercase filename following docs/package-spec.md section 4
 * (e.g. "photo-m4ab12-1a2b3c4d.jpg" or "voice-m4ab12-9f8e7d6c.webm").
 */
export function buildJournalMediaFileName(
  prefix: 'photo' | 'voice',
  mimeType: string,
  mediaId: string
): string {
  const ext = mediaMimeToExtension(mimeType, prefix === 'photo' ? 'jpg' : 'webm');
  const slug = mediaId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^media-/, '');
  return `${slug || prefix}.${ext}`;
}

/** Build the package-relative path under `media/` for exported ZIP archives. */
export function buildMediaPackagePath(fileName: string): string {
  const clean = fileName.replace(/^\/+/, '').replace(/^media\//, '');
  return `media/${clean}`;
}

/** Format recording / audio duration seconds as "m:ss" (e.g. "0:08", "2:15"). */
export function formatMediaDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const rounded = Math.round(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/** Format byte size compactly for attachment metadata display. */
export function formatByteSize(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Format a JournalEntry ISO timestamp preserving wall-clock time as "YYYY-MM-DD HH:mm" or "MM/DD HH:mm". */
export function formatJournalTimestamp(iso: string, includeYear = false): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  return includeYear
    ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}`
    : `${match[2]}/${match[3]} ${match[4]}:${match[5]}`;
}

/**
 * Compress a picked/captured photo on the client and persist its binary Blob to IndexedDB.
 * Returns a schema-valid MediaAttachment ready to store inside `trip.journal.media`.
 */
export async function saveCompressedPhotoToStorage(
  file: File,
  tripId: string,
  storage: TripStorage,
  options: OptimizeImageOptions = {}
): Promise<SavedMediaResult> {
  const optimized = await optimizeImageFile(file, {
    maxDimension: options.maxDimension ?? 1600,
    quality: options.quality ?? 0.84
  });
  const mediaId = createEntityId('media-photo');
  const capturedAt = nowLocalIsoString();
  const fileName = buildJournalMediaFileName('photo', optimized.mimeType, mediaId);
  const stored = await storage.saveMedia({
    id: mediaId,
    tripId,
    kind: 'photo',
    mimeType: optimized.mimeType,
    fileName,
    blob: optimized.blob,
    capturedAt
  });

  const attachment: MediaAttachment = {
    id: mediaId,
    kind: 'photo',
    mimeType: stored.mimeType,
    fileName,
    byteSize: stored.byteSize,
    ...(optimized.width ? { width: optimized.width } : {}),
    ...(optimized.height ? { height: optimized.height } : {}),
    capturedAt: stored.capturedAt,
    packagePath: buildMediaPackagePath(fileName)
  };
  return { attachment, byteSize: stored.byteSize };
}

/**
 * Persist a recorded audio Blob to IndexedDB and return a schema-valid MediaAttachment.
 */
export async function saveAudioRecordingToStorage(
  recording: AudioRecordingResult,
  tripId: string,
  storage: TripStorage
): Promise<SavedMediaResult> {
  const mediaId = createEntityId('media-voice');
  const mimeType = recording.mimeType || recording.blob.type || 'audio/webm';
  const fileName = buildJournalMediaFileName('voice', mimeType, mediaId);
  const stored = await storage.saveMedia({
    id: mediaId,
    tripId,
    kind: 'audio',
    mimeType,
    fileName,
    blob: recording.blob,
    capturedAt: recording.capturedAt
  });

  const attachment: MediaAttachment = {
    id: mediaId,
    kind: 'audio',
    mimeType: stored.mimeType,
    fileName,
    byteSize: stored.byteSize,
    durationSec: Math.max(0.1, Number(recording.durationSec.toFixed(1))),
    capturedAt: stored.capturedAt,
    packagePath: buildMediaPackagePath(fileName)
  };
  return { attachment, byteSize: stored.byteSize };
}

/**
 * Remove journal.media metadata entries that are no longer referenced by any JournalEntry,
 * guide/meta ImageRef, or curated memory section.
 * Preserves every media item still referenced by other entries, guide layers, or memory layers.
 */
export function pruneUnreferencedJournalMedia(trip: TripArchive): TripArchive {
  const stillReferenced = new Set<string>();
  const addImage = (img?: ImageRef) => {
    const id = extractMediaIdFromImage(img);
    if (id) stillReferenced.add(id);
  };
  const addSrc = (src?: string) => {
    if (!src) return;
    const id = parseMediaIdFromSrc(src);
    if (id) stillReferenced.add(id);
  };

  addImage(trip.meta.coverImage);
  addSrc(trip.meta.handDrawnMap?.imageSrc);

  for (const city of trip.guide.cities ?? []) {
    addImage(city.coverImage);
    addSrc(city.handDrawnMap?.imageSrc);
  }
  for (const place of trip.guide.places) {
    for (const img of place.images ?? []) addImage(img);
    for (const hl of place.highlights ?? []) {
      for (const img of hl.images ?? []) addImage(img);
    }
  }
  for (const entry of trip.journal.entries) {
    for (const mediaId of entry.mediaIds) {
      stillReferenced.add(mediaId);
    }
  }
  for (const section of trip.memory?.sections ?? []) {
    for (const mediaId of section.featuredMediaIds ?? []) {
      stillReferenced.add(mediaId);
    }
    for (const img of section.featuredImages ?? []) addImage(img);
  }

  return {
    ...trip,
    journal: {
      ...trip.journal,
      media: trip.journal.media.filter((item) => stillReferenced.has(item.id))
    }
  };
}

/** Probe the best supported MediaRecorder audio MIME type for the current browser. */
export function pickSupportedAudioMimeType(
  recorderCtor: typeof MediaRecorder | undefined =
    typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined
): string | undefined {
  if (!recorderCtor || typeof recorderCtor.isTypeSupported !== 'function') {
    return undefined;
  }
  for (const candidate of AUDIO_MIME_CANDIDATES) {
    try {
      if (recorderCtor.isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore probe error and try next format
    }
  }
  return undefined;
}

/** Inspect whether the current runtime supports offline microphone recording. */
export function describeRecorderCapability(): RecorderCapability {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      supported: false,
      reason: 'insecure-context',
      message:
        '当前页面不在安全连接（HTTPS / localhost）下，浏览器已禁用麦克风录音。请改用 HTTPS 打开，或先用文字与拍照记录。'
    };
  }
  const hasMediaDevices =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';
  const hasMediaRecorder = typeof MediaRecorder !== 'undefined';

  if (!hasMediaDevices || !hasMediaRecorder) {
    return {
      supported: false,
      reason: 'unsupported',
      message:
        '当前浏览器不支持原生离线录音，建议使用新版 Chrome / Safari / Firefox，或先使用文字与拍照记录。'
    };
  }
  return { supported: true };
}

/** Convert MediaRecorder / getUserMedia errors into warm, actionable Chinese guidance. */
export function mapRecorderError(error: unknown): string {
  const errName =
    error && typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name)
      : '';
  const errMsg = error instanceof Error ? error.message : '';

  switch (errName) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return '未获得麦克风权限。请在浏览器地址栏或系统设置中允许本站使用麦克风，然后点击重试；也可以先用文字或拍照记录。';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '没有检测到可用的麦克风设备，请确认耳机或系统麦克风已连接后重试。';
    case 'NotReadableError':
    case 'TrackStartError':
      return '麦克风正被其他应用占用或无法读取，请关闭占用麦克风的程序后重试。';
    case 'SecurityError':
      return '受浏览器安全策略限制无法录音，请确认使用 HTTPS 或 localhost 访问。';
    case 'OverconstrainedError':
      return '当前麦克风不支持请求的音频参数，请重试或改用其他设备。';
    case 'NotSupportedError':
      return '当前浏览器不支持该音频录制格式，建议升级浏览器或改用文字/拍照记录。';
    default:
      if (errMsg && /[\u4e00-\u9fa5]/.test(errMsg)) {
        return errMsg;
      }
      return errMsg ? `录音未成功（${errMsg}），请重试或先使用文字/拍照记录。` : '录音未成功，请重试。';
  }
}

export interface OfflineAudioRecorderCallbacks {
  onStateChange?: (state: RecorderState) => void;
  onTick?: (elapsedSec: number) => void;
  onError?: (message: string) => void;
}

function stopStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  try {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  } catch {
    // Ignore track shutdown failures
  }
}

/**
 * Self-contained native MediaRecorder wrapper for offline voice notes.
 * Guarantees microphone tracks and timers are always released on stop, cancel, error, or dispose.
 * Performs NO speech-to-text transcription by design.
 */
export class OfflineAudioRecorder {
  private state: RecorderState = 'idle';
  private mediaStream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private tickTimer: number | null = null;
  private startedAtMs = 0;
  private startedAtIso = '';
  private selectedMimeType: string | undefined;
  private canceled = false;
  private attemptId = 0;
  private stopResolver: ((result: AudioRecordingResult | null) => void) | null = null;
  private stopRejecter: ((err: Error) => void) | null = null;
  private callbacks: OfflineAudioRecorderCallbacks;

  constructor(callbacks: OfflineAudioRecorderCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getState(): RecorderState {
    return this.state;
  }

  private setState(next: RecorderState): void {
    this.state = next;
    this.callbacks.onStateChange?.(next);
  }

  private clearTimer(): void {
    if (this.tickTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.tickTimer);
    }
    this.tickTimer = null;
  }

  private cleanupResources(): void {
    this.clearTimer();
    stopStreamTracks(this.mediaStream);
    this.mediaStream = null;
    this.mediaRecorder = null;
  }

  async start(): Promise<void> {
    if (this.state === 'recording' || this.state === 'requesting' || this.state === 'stopping') {
      return;
    }

    const cap = describeRecorderCapability();
    if (!cap.supported) {
      const msg = cap.message ?? '当前环境不支持离线录音。';
      this.setState('error');
      this.callbacks.onError?.(msg);
      throw new Error(msg);
    }

    const currentAttempt = ++this.attemptId;
    this.canceled = false;
    this.chunks = [];
    this.setState('requesting');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (this.attemptId !== currentAttempt || this.canceled) {
        return;
      }
      const msg = mapRecorderError(err);
      this.setState('error');
      this.callbacks.onError?.(msg);
      throw new Error(msg);
    }

    if (this.attemptId !== currentAttempt || this.canceled) {
      stopStreamTracks(stream);
      if (this.attemptId === currentAttempt) {
        this.setState('idle');
      }
      return;
    }

    this.mediaStream = stream;
    const preferredMime = pickSupportedAudioMimeType();
    this.selectedMimeType = preferredMime;

    let recorder: MediaRecorder;
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
    } catch (err) {
      this.cleanupResources();
      const msg = mapRecorderError(err);
      this.setState('error');
      this.callbacks.onError?.(msg);
      throw new Error(msg);
    }

    this.mediaRecorder = recorder;
    this.startedAtMs = Date.now();
    this.startedAtIso = nowLocalIsoString(new Date(this.startedAtMs));

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (this.attemptId !== currentAttempt) return;
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      if (this.attemptId !== currentAttempt) return;
      const msg = '录音过程中出现异常，请重试或改用文字/拍照记录。';
      const reject = this.stopRejecter;
      this.stopResolver = null;
      this.stopRejecter = null;
      this.chunks = [];
      this.cleanupResources();
      this.setState('error');
      this.callbacks.onError?.(msg);
      reject?.(new Error(msg));
    };

    recorder.onstop = () => {
      if (this.attemptId !== currentAttempt) {
        stopStreamTracks(stream);
        return;
      }
      const resolve = this.stopResolver;
      const reject = this.stopRejecter;
      this.stopResolver = null;
      this.stopRejecter = null;

      const wasCanceled = this.canceled;
      const recordedChunks = this.chunks;
      this.chunks = [];
      const elapsedSec = Math.max(0.1, (Date.now() - this.startedAtMs) / 1000);
      const effectiveMime =
        recorder.mimeType || this.selectedMimeType || recordedChunks[0]?.type || 'audio/webm';
      const capturedAt = this.startedAtIso || nowLocalIsoString();

      this.cleanupResources();

      if (wasCanceled) {
        this.setState('idle');
        resolve?.(null);
        return;
      }

      const blob = new Blob(recordedChunks, { type: effectiveMime });
      if (blob.size === 0) {
        const msg = '没有录到有效声音，请稍长按住说话或检查麦克风后重试。';
        this.setState('error');
        this.callbacks.onError?.(msg);
        reject?.(new Error(msg));
        return;
      }

      this.setState('idle');
      resolve?.({
        blob,
        mimeType: effectiveMime,
        durationSec: Number(elapsedSec.toFixed(1)),
        capturedAt
      });
    };

    try {
      recorder.start();
    } catch (err) {
      this.cleanupResources();
      const msg = mapRecorderError(err);
      this.setState('error');
      this.callbacks.onError?.(msg);
      throw new Error(msg);
    }

    this.setState('recording');
    this.callbacks.onTick?.(0);
    if (typeof window !== 'undefined') {
      this.tickTimer = window.setInterval(() => {
        const elapsed = Math.max(0, (Date.now() - this.startedAtMs) / 1000);
        this.callbacks.onTick?.(elapsed);
      }, 250);
    }
  }

  stop(): Promise<AudioRecordingResult | null> {
    if (this.state === 'idle' || this.state === 'error') {
      return Promise.resolve(null);
    }
    if (this.state === 'requesting') {
      this.cancel();
      return Promise.resolve(null);
    }
    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === 'inactive') {
      this.cleanupResources();
      this.setState('idle');
      return Promise.resolve(null);
    }
    this.setState('stopping');
    this.clearTimer();
    return new Promise<AudioRecordingResult | null>((resolve, reject) => {
      this.stopResolver = resolve;
      this.stopRejecter = reject;
      try {
        recorder.stop();
      } catch (err) {
        this.stopResolver = null;
        this.stopRejecter = null;
        this.cleanupResources();
        const msg = mapRecorderError(err);
        this.setState('error');
        this.callbacks.onError?.(msg);
        reject(new Error(msg));
      }
    });
  }

  cancel(): void {
    this.attemptId += 1;
    this.canceled = true;
    this.clearTimer();
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Fallback cleanup below
      }
    }
    const resolve = this.stopResolver;
    this.stopResolver = null;
    this.stopRejecter = null;
    this.chunks = [];
    this.cleanupResources();
    this.setState('idle');
    resolve?.(null);
  }

  dispose(): void {
    this.callbacks = {};
    this.cancel();
  }
}
