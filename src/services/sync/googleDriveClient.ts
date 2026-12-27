import type { SyncAccountInfo, SyncRemoteManifestEntry, SyncTransferProgress } from '../../storage/index.ts';
import type { SchemaVersion, TripArchive } from '../../types/index.ts';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const BACKUP_FOLDER_NAME = 'Tour Guide Backups';
export const DRIVE_ROLE_BACKUP_ROOT = 'backup-root';
export const DRIVE_ROLE_TRIP_ZIP = 'trip-zip';
export const DRIVE_FILE_FIELDS = 'id,name,size,modifiedTime,md5Checksum,appProperties,description';
export const DRIVE_APP_PROP_MAX_BYTES = 124;

export interface DriveFileResource {
  id: string;
  name: string;
  mimeType?: string;
  size?: string | number;
  modifiedTime?: string;
  md5Checksum?: string;
  appProperties?: Record<string, string>;
  description?: string;
}

export interface ResumableUploadPutRequest {
  url: string;
  blob: Blob;
  contentType: string;
  signal?: AbortSignal;
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
}

export interface ResumableUploadPutResponse {
  status: number;
  bodyText: string;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type UploadPutLike = (req: ResumableUploadPutRequest) => Promise<ResumableUploadPutResponse>;

export interface GoogleDriveClientOptions {
  fetchImpl?: FetchLike;
  uploadPutImpl?: UploadPutLike;
}

export class GoogleDriveApiError extends Error {
  readonly status: number;
  readonly code: 'auth' | 'forbidden' | 'not-found' | 'network' | 'aborted' | 'server' | 'invalid-response';

  constructor(
    status: number,
    code: GoogleDriveApiError['code'],
    message: string
  ) {
    super(message);
    this.name = 'GoogleDriveApiError';
    this.status = status;
    this.code = code;
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: string };
  return e.name === 'AbortError' || e.code === 'aborted';
}

export function mapSyncErrorToMessage(err: unknown): string {
  if (err instanceof GoogleDriveApiError) {
    return err.message;
  }
  if (isAbortError(err)) {
    return '已取消本次同步操作';
  }
  if (err instanceof TypeError) {
    return '网络连接失败，无法访问 Google Drive（请检查网络或代理设置）';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return '同步过程中发生未知错误，请稍后重试';
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

const utf8Encoder = new TextEncoder();

function byteLengthUtf8(text: string): number {
  return utf8Encoder.encode(text).byteLength;
}

/** Truncate a string safely so `key + value` fits within Google Drive's 124-byte UTF-8 appProperties limit. */
export function fitDriveAppPropertyValue(key: string, value: string, maxTotalBytes = DRIVE_APP_PROP_MAX_BYTES): string {
  const budget = Math.max(0, maxTotalBytes - byteLengthUtf8(key));
  if (byteLengthUtf8(value) <= budget) {
    return value;
  }
  let result = '';
  let used = 0;
  for (const ch of value) {
    const chBytes = byteLengthUtf8(ch);
    if (used + chBytes > budget) break;
    result += ch;
    used += chBytes;
  }
  return result;
}

/** Build a deterministic, compact revision fingerprint for a trip backup. */
export function buildTripRevision(
  updatedAt: string,
  entryCount: number,
  mediaCount: number,
  byteSize: number
): string {
  return `${updatedAt}#${entryCount}#${mediaCount}#${byteSize}`;
}

/** Build human-readable Drive backup filename: `<startDate>_<safeTitle>.zip` (supports Chinese). */
export function buildDriveBackupFileName(trip: TripArchive): string {
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(trip.meta.startDate)
    ? trip.meta.startDate.slice(0, 10)
    : 'undated';
  const safeTitle = (trip.meta.title || trip.meta.destination || trip.meta.id)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return `${datePart}_${safeTitle || trip.meta.id}.zip`;
}

/** Build Drive `appProperties` metadata for a trip ZIP (each key+value strictly ≤ 124 UTF-8 bytes). */
export function buildDriveAppProperties(
  trip: TripArchive,
  byteSize: number
): Record<string, string> {
  const entryCount = trip.journal.entries.length;
  const mediaCount = trip.journal.media.length;
  const revision = buildTripRevision(trip.meta.updatedAt, entryCount, mediaCount, byteSize);

  const raw: Record<string, string> = {
    tgRole: DRIVE_ROLE_TRIP_ZIP,
    tgTripId: trip.meta.id,
    tgUpdatedAt: trip.meta.updatedAt,
    tgSchemaVersion: trip.schemaVersion,
    tgRevision: revision,
    tgStartDate: trip.meta.startDate,
    tgEndDate: trip.meta.endDate,
    tgMediaCount: String(mediaCount),
    tgEntryCount: String(entryCount)
  };

  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    safe[key] = fitDriveAppPropertyValue(key, value);
  }
  return safe;
}

/** Build full human-readable description stored on the Drive file (no 124-byte limit). */
export function buildDriveDescription(trip: TripArchive, byteSize: number): string {
  const entryCount = trip.journal.entries.length;
  const photoCount = trip.journal.media.filter((m) => m.kind === 'photo').length;
  const audioCount = trip.journal.media.filter((m) => m.kind === 'audio').length;
  const mbText = `${(byteSize / (1024 * 1024)).toFixed(2)} MB`;
  return [
    `标题：${trip.meta.title}`,
    `目的地：${trip.meta.destination}`,
    `日期：${trip.meta.startDate} ~ ${trip.meta.endDate}`,
    `内容：${trip.guide.days.length} 天日程 · ${entryCount} 条随笔 · ${photoCount} 张照片 · ${audioCount} 段语音`,
    `大小：${mbText} · 更新时间：${trip.meta.updatedAt}`
  ].join('\n');
}

function parseTitleFromDescription(description?: string): string | undefined {
  if (!description) return undefined;
  const firstLine = description.split(/\r?\n/)[0]?.trim() ?? '';
  if (firstLine.startsWith('标题：')) {
    const title = firstLine.slice('标题：'.length).trim();
    return title || undefined;
  }
  return undefined;
}

function parseDestinationFromDescription(description?: string): string | undefined {
  if (!description) return undefined;
  for (const line of description.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('目的地：')) {
      const dest = trimmed.slice('目的地：'.length).trim();
      return dest || undefined;
    }
  }
  return undefined;
}

function parseTitleFromFileName(name: string): string {
  return name.replace(/\.zip$/i, '').replace(/^\d{4}-\d{2}-\d{2}_/, '');
}

/** Convert a Drive file resource into a normalized `SyncRemoteManifestEntry`. */
export function parseDriveFileToManifestEntry(file: DriveFileResource): SyncRemoteManifestEntry | null {
  const props = file.appProperties ?? {};
  const tripId = props.tgTripId?.trim();
  if (!tripId) return null;

  const sizeNum = file.size !== undefined ? Number(file.size) : undefined;
  const byteSize = typeof sizeNum === 'number' && Number.isFinite(sizeNum) ? sizeNum : undefined;
  const mediaCountRaw = Number(props.tgMediaCount ?? 0);
  const entryCountRaw = props.tgEntryCount !== undefined ? Number(props.tgEntryCount) : undefined;
  const updatedAt = props.tgUpdatedAt || file.modifiedTime || new Date(0).toISOString();
  const mediaCount = Number.isFinite(mediaCountRaw) ? mediaCountRaw : 0;
  const entryCount =
    entryCountRaw !== undefined && Number.isFinite(entryCountRaw) ? entryCountRaw : undefined;
  const revision =
    props.tgRevision ||
    buildTripRevision(updatedAt, entryCount ?? 0, mediaCount, byteSize ?? 0);

  const rawSchema = props.tgSchemaVersion?.trim() ?? '';
  const schemaVersion: SchemaVersion = /^\d+\.\d+\.\d+$/.test(rawSchema)
    ? (rawSchema as SchemaVersion)
    : '1.0.0';

  return {
    tripId,
    title: parseTitleFromDescription(file.description) ?? parseTitleFromFileName(file.name),
    destination: parseDestinationFromDescription(file.description),
    startDate: props.tgStartDate || undefined,
    endDate: props.tgEndDate || undefined,
    updatedAt,
    schemaVersion,
    revision,
    mediaCount,
    entryCount,
    byteSize,
    remoteFileId: file.id,
    remoteFileName: file.name,
    modifiedTime: file.modifiedTime
  };
}

function defaultUploadPutWithXhr(req: ResumableUploadPutRequest): Promise<ResumableUploadPutResponse> {
  if (typeof XMLHttpRequest === 'undefined') {
    return fetch(req.url, {
      method: 'PUT',
      headers: { 'Content-Type': req.contentType },
      body: req.blob,
      signal: req.signal
    }).then(async (res) => {
      req.onProgress?.(req.blob.size, req.blob.size);
      return { status: res.status, bodyText: await res.text() };
    });
  }

  return new Promise<ResumableUploadPutResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', req.url, true);
    xhr.setRequestHeader('Content-Type', req.contentType);

    const onAbort = () => {
      xhr.abort();
      reject(new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作'));
    };

    if (req.signal) {
      if (req.signal.aborted) {
        onAbort();
        return;
      }
      req.signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      req.signal?.removeEventListener('abort', onAbort);
    };

    if (xhr.upload && req.onProgress) {
      xhr.upload.onprogress = (ev) => {
        const total = ev.lengthComputable && ev.total > 0 ? ev.total : req.blob.size;
        req.onProgress?.(ev.loaded, total);
      };
    }

    xhr.onload = () => {
      cleanup();
      resolve({ status: xhr.status, bodyText: xhr.responseText ?? '' });
    };

    xhr.onerror = () => {
      cleanup();
      reject(
        new GoogleDriveApiError(
          0,
          'network',
          '上传过程中网络断开，原有云端备份未被覆盖，请稍后重试'
        )
      );
    };

    xhr.onabort = () => {
      cleanup();
      reject(new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作'));
    };

    xhr.send(req.blob);
  });
}

function parseApiErrorFromStatus(status: number, bodyText: string, contextLabel: string): GoogleDriveApiError {
  const lower = bodyText.toLowerCase();
  if (status === 401) {
    return new GoogleDriveApiError(
      401,
      'auth',
      'Google 登录已过期，请点击「连接 Google Drive」重新授权后再试'
    );
  }
  if (status === 403) {
    if (lower.includes('storagequotaexceeded') || lower.includes('quota')) {
      return new GoogleDriveApiError(403, 'forbidden', 'Google Drive 空间不足或触发配额限制，请清理空间后重试');
    }
    return new GoogleDriveApiError(
      403,
      'forbidden',
      `${contextLabel}失败：权限不足（请确认已允许 Tour Guide 访问 drive.file 权限）`
    );
  }
  if (status === 404) {
    return new GoogleDriveApiError(
      404,
      'not-found',
      `${contextLabel}失败：未找到对应云端文件或备份目录（可能已被移入回收站）`
    );
  }
  return new GoogleDriveApiError(
    status,
    'server',
    `${contextLabel}失败（HTTP ${status}），请稍后重试`
  );
}

/**
 * Google Drive REST API v3 client using minimal `drive.file` scope.
 * Uses resumable uploads (POST create / PATCH in-place update -> single PUT to Location URI)
 * so large ZIP archives (10–100+ MB) upload reliably with progress and automatic 30-day revision history.
 */
export class GoogleDriveClient {
  private readonly fetchImpl: FetchLike;
  private readonly uploadPutImpl: UploadPutLike;

  constructor(options: GoogleDriveClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.uploadPutImpl = options.uploadPutImpl ?? defaultUploadPutWithXhr;
  }

  private async request(url: string, init: RequestInit, contextLabel: string): Promise<Response> {
    try {
      const res = await this.fetchImpl(url, init);
      if (!res.ok) {
        let text = '';
        try {
          text = await res.text();
        } catch {
          text = '';
        }
        throw parseApiErrorFromStatus(res.status, text, contextLabel);
      }
      return res;
    } catch (err) {
      if (err instanceof GoogleDriveApiError) throw err;
      if (isAbortError(err)) {
        throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
      }
      throw new GoogleDriveApiError(
        0,
        'network',
        `${contextLabel}时无法连接 Google Drive，请检查网络或代理设置`
      );
    }
  }

  async getAboutInfo(token: string, signal?: AbortSignal): Promise<SyncAccountInfo> {
    const url = `${DRIVE_API_BASE}/about?fields=${encodeURIComponent(
      'user(displayName,emailAddress),storageQuota(limit,usage)'
    )}`;
    const res = await this.request(
      url,
      { headers: { Authorization: `Bearer ${token}` }, signal },
      '读取账号信息'
    );
    const data = (await res.json()) as {
      user?: { displayName?: string; emailAddress?: string };
      storageQuota?: { limit?: string; usage?: string };
    };
    const used = data.storageQuota?.usage !== undefined ? Number(data.storageQuota.usage) : undefined;
    const limit = data.storageQuota?.limit !== undefined ? Number(data.storageQuota.limit) : undefined;
    return {
      displayName: data.user?.displayName,
      email: data.user?.emailAddress,
      quotaUsedBytes: typeof used === 'number' && Number.isFinite(used) ? used : undefined,
      quotaLimitBytes: typeof limit === 'number' && Number.isFinite(limit) ? limit : undefined
    };
  }

  async ensureBackupFolder(token: string, signal?: AbortSignal): Promise<string> {
    const q = `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='tgRole' and value='${DRIVE_ROLE_BACKUP_ROOT}' }`;
    const listUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(
      'files(id,name)'
    )}&pageSize=10&spaces=drive`;

    const listRes = await this.request(
      listUrl,
      { headers: { Authorization: `Bearer ${token}` }, signal },
      '查找备份目录'
    );
    const listData = (await listRes.json()) as { files?: Array<{ id?: string; name?: string }> };
    const existingId = listData.files?.[0]?.id;
    if (existingId) {
      return existingId;
    }

    const createRes = await this.request(
      `${DRIVE_API_BASE}/files?fields=${encodeURIComponent('id,name')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8'
        },
        body: JSON.stringify({
          name: BACKUP_FOLDER_NAME,
          mimeType: 'application/vnd.google-apps.folder',
          appProperties: {
            tgRole: DRIVE_ROLE_BACKUP_ROOT,
            tgSchemaVersion: '1.0.0'
          },
          description: 'Tour Guide 旅行手账自动创建的云端 ZIP 备份目录（每个行程一个标准双友好压缩包）'
        }),
        signal
      },
      '创建备份目录'
    );
    const created = (await createRes.json()) as { id?: string };
    if (!created.id) {
      throw new GoogleDriveApiError(500, 'invalid-response', '创建 Google Drive 备份目录失败：未返回目录 ID');
    }
    return created.id;
  }

  async listTripBackupFiles(
    token: string,
    folderId: string,
    signal?: AbortSignal
  ): Promise<SyncRemoteManifestEntry[]> {
    const escapedFolderId = escapeDriveQueryValue(folderId);
    const q = `'${escapedFolderId}' in parents and trashed=false and appProperties has { key='tgRole' and value='${DRIVE_ROLE_TRIP_ZIP}' }`;

    const entries: SyncRemoteManifestEntry[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        q,
        fields: `nextPageToken,files(${DRIVE_FILE_FIELDS})`,
        pageSize: '100',
        spaces: 'drive'
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const res = await this.request(
        `${DRIVE_API_BASE}/files?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` }, signal },
        '读取云端备份列表'
      );
      const data = (await res.json()) as {
        nextPageToken?: string;
        files?: DriveFileResource[];
      };
      for (const file of data.files ?? []) {
        const parsed = parseDriveFileToManifestEntry(file);
        if (parsed) entries.push(parsed);
      }
      pageToken = data.nextPageToken || undefined;
    } while (pageToken);

    // If duplicates ever exist for the same tripId, keep the most recently modified file.
    const latestByTripId = new Map<string, SyncRemoteManifestEntry>();
    for (const entry of entries) {
      const prev = latestByTripId.get(entry.tripId);
      if (!prev) {
        latestByTripId.set(entry.tripId, entry);
        continue;
      }
      const prevTs = Date.parse(prev.modifiedTime ?? prev.updatedAt);
      const curTs = Date.parse(entry.modifiedTime ?? entry.updatedAt);
      if (!Number.isNaN(curTs) && (Number.isNaN(prevTs) || curTs >= prevTs)) {
        latestByTripId.set(entry.tripId, entry);
      }
    }

    return Array.from(latestByTripId.values());
  }

  async uploadTripZipResumable(params: {
    token: string;
    folderId: string;
    trip: TripArchive;
    blob: Blob;
    existingFileId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: SyncTransferProgress) => void;
  }): Promise<SyncRemoteManifestEntry> {
    const { token, folderId, trip, blob, existingFileId, signal, onProgress } = params;
    const fileName = buildDriveBackupFileName(trip);
    const appProperties = buildDriveAppProperties(trip, blob.size);
    const description = buildDriveDescription(trip, blob.size);
    const contentType = 'application/zip';

    const initUrl = existingFileId
      ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existingFileId)}?uploadType=resumable&fields=${encodeURIComponent(
          DRIVE_FILE_FIELDS
        )}`
      : `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=${encodeURIComponent(
          DRIVE_FILE_FIELDS
        )}`;

    const metadata = existingFileId
      ? { name: fileName, appProperties, description }
      : { name: fileName, mimeType: contentType, parents: [folderId], appProperties, description };

    const initRes = await this.request(
      initUrl,
      {
        method: existingFileId ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': contentType,
          'X-Upload-Content-Length': String(blob.size)
        },
        body: JSON.stringify(metadata),
        signal
      },
      '初始化云端上传会话'
    );

    const sessionUrl = initRes.headers.get('Location') ?? initRes.headers.get('location');
    if (!sessionUrl) {
      throw new GoogleDriveApiError(
        500,
        'invalid-response',
        '初始化云端上传失败：Google Drive 未返回上传会话地址'
      );
    }

    onProgress?.({
      tripId: trip.meta.id,
      phase: 'uploading',
      loadedBytes: 0,
      totalBytes: blob.size,
      percent: 0
    });

    let putRes: ResumableUploadPutResponse;
    try {
      putRes = await this.uploadPutImpl({
        url: sessionUrl,
        blob,
        contentType,
        signal,
        onProgress: (loadedBytes, totalBytes) => {
          const total = totalBytes > 0 ? totalBytes : blob.size;
          const percent = total > 0 ? Math.min(100, Math.round((loadedBytes / total) * 100)) : 100;
          onProgress?.({
            tripId: trip.meta.id,
            phase: 'uploading',
            loadedBytes,
            totalBytes: total,
            percent
          });
        }
      });
    } catch (err) {
      if (err instanceof GoogleDriveApiError) throw err;
      if (isAbortError(err)) {
        throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
      }
      throw new GoogleDriveApiError(
        0,
        'network',
        '上传过程中网络断开，原有云端备份未被覆盖，请稍后重试'
      );
    }

    if (putRes.status < 200 || putRes.status >= 300) {
      throw parseApiErrorFromStatus(putRes.status, putRes.bodyText, '上传旅行包');
    }

    let uploadedFile: DriveFileResource;
    try {
      uploadedFile = JSON.parse(putRes.bodyText) as DriveFileResource;
    } catch {
      uploadedFile = {
        id: existingFileId ?? '',
        name: fileName,
        size: String(blob.size),
        modifiedTime: new Date().toISOString(),
        appProperties,
        description
      };
    }

    if (!uploadedFile.id) {
      throw new GoogleDriveApiError(500, 'invalid-response', '上传完成但未收到云端文件 ID');
    }

    const normalized = parseDriveFileToManifestEntry({
      ...uploadedFile,
      size: uploadedFile.size ?? String(blob.size),
      appProperties: uploadedFile.appProperties ?? appProperties,
      description: uploadedFile.description ?? description
    });
    if (!normalized) {
      throw new GoogleDriveApiError(500, 'invalid-response', '云端返回的文件元数据不完整');
    }
    return normalized;
  }

  async downloadTripZip(params: {
    token: string;
    tripId: string;
    fileId: string;
    expectedTotalBytes?: number;
    signal?: AbortSignal;
    onProgress?: (progress: SyncTransferProgress) => void;
  }): Promise<Uint8Array> {
    const { token, tripId, fileId, expectedTotalBytes = 0, signal, onProgress } = params;
    const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;

    const res = await this.request(
      url,
      { headers: { Authorization: `Bearer ${token}` }, signal },
      '下载云端备份'
    );

    const headerLen = Number(res.headers.get('Content-Length') ?? 0);
    const totalBytes =
      Number.isFinite(headerLen) && headerLen > 0 ? headerLen : expectedTotalBytes;

    onProgress?.({
      tripId,
      phase: 'downloading',
      loadedBytes: 0,
      totalBytes,
      percent: 0
    });

    try {
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let loaded = 0;

        while (true) {
          if (signal?.aborted) {
            await reader.cancel().catch(() => {});
            throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            loaded += value.byteLength;
            const percent =
              totalBytes > 0 ? Math.min(100, Math.round((loaded / totalBytes) * 100)) : 0;
            onProgress?.({
              tripId,
              phase: 'downloading',
              loadedBytes: loaded,
              totalBytes: Math.max(totalBytes, loaded),
              percent
            });
          }
        }

        const merged = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        onProgress?.({
          tripId,
          phase: 'downloading',
          loadedBytes: loaded,
          totalBytes: loaded,
          percent: 100
        });
        return merged;
      }

      const buffer = await res.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      onProgress?.({
        tripId,
        phase: 'downloading',
        loadedBytes: bytes.byteLength,
        totalBytes: bytes.byteLength,
        percent: 100
      });
      return bytes;
    } catch (err) {
      if (err instanceof GoogleDriveApiError) throw err;
      if (isAbortError(err)) {
        throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
      }
      throw new GoogleDriveApiError(
        0,
        'network',
        '下载云端备份时连接中断，本机数据未受任何影响'
      );
    }
  }
}
