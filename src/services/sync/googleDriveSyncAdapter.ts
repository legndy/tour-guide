import type {
  SyncAccountInfo,
  SyncAdapter,
  SyncAuthResult,
  SyncAuthState,
  SyncConflict,
  SyncProviderKind,
  SyncPullResult,
  SyncPushResult,
  SyncRemoteManifestEntry,
  SyncTransferProgress,
  TripStorage
} from '../../storage/index.ts';
import {
  exportTripToZip,
  importGuideOrBackupPackage,
  parseUploadedPackage
} from '../packager/index.ts';
import type { ImportTripResult } from '../packager/index.ts';
import {
  BACKUP_FOLDER_NAME,
  GoogleDriveApiError,
  GoogleDriveClient,
  isAbortError,
  mapSyncErrorToMessage
} from './googleDriveClient.ts';
import {
  GoogleIdentityManager,
  clearCustomGoogleClientId,
  getConfiguredGoogleClientIdInfo,
  isNavigatorOnline,
  saveCustomGoogleClientId
} from './googleIdentity.ts';
import type { ClientIdSource } from './googleIdentity.ts';
import {
  SYNC_LEDGER_STORAGE_KEY,
  getSyncLedgerEntry,
  readSyncLedger,
  upsertSyncLedgerEntry
} from './syncLedger.ts';
import {
  buildTripSyncRows,
  getBatchPullCandidates,
  getBatchUploadCandidates
} from './syncStatus.ts';
import type { TripSyncRow } from './syncStatus.ts';

export interface UploadTripOptions {
  forceOverwrite?: boolean;
  onProgress?: (progress: SyncTransferProgress) => void;
  signal?: AbortSignal;
}

export interface DownloadTripOptions {
  mode: 'overwrite' | 'new';
  onProgress?: (progress: SyncTransferProgress) => void;
  signal?: AbortSignal;
}

export interface GoogleDriveSyncAdapterOptions {
  storage: TripStorage;
  identity?: GoogleIdentityManager;
  client?: GoogleDriveClient;
  ledgerStorageKey?: string;
  isOnline?: () => boolean;
}

/**
 * Manual, offline-first Google Drive ZIP synchronization adapter.
 * - Uses minimal `drive.file` scope and visible `Tour Guide Backups/` folder.
 * - Stores one standard dual-friendly ZIP per trip (in-place PATCH keeps Drive 30-day revision history).
 * - Local trip deletion NEVER deletes remote cloud backups.
 * - Never loads Google scripts until the user explicitly opens Cloud Sync while online.
 */
export class GoogleDriveSyncAdapter implements SyncAdapter {
  readonly provider: SyncProviderKind = 'google-drive';
  readonly displayName = 'Google Drive 手动同步';
  readonly folderName = BACKUP_FOLDER_NAME;

  private readonly storage: TripStorage;
  private readonly identity: GoogleIdentityManager;
  private readonly client: GoogleDriveClient;
  private readonly ledgerStorageKey: string;
  private readonly isOnlineFn: () => boolean;

  private accountInfo: SyncAccountInfo | null = null;
  private backupFolderId: string | null = null;
  private remoteManifest: SyncRemoteManifestEntry[] = [];
  private lastRefreshedAt: string | null = null;

  constructor(options: GoogleDriveSyncAdapterOptions) {
    this.storage = options.storage;
    this.identity = options.identity ?? new GoogleIdentityManager();
    this.client = options.client ?? new GoogleDriveClient();
    this.ledgerStorageKey = options.ledgerStorageKey ?? SYNC_LEDGER_STORAGE_KEY;
    this.isOnlineFn = options.isOnline ?? isNavigatorOnline;
  }

  getClientIdInfo(): { clientId: string; source: ClientIdSource } {
    return getConfiguredGoogleClientIdInfo();
  }

  saveClientId(rawClientId: string): string {
    const saved = saveCustomGoogleClientId(rawClientId);
    this.identity.resetClient();
    this.accountInfo = null;
    this.backupFolderId = null;
    this.remoteManifest = [];
    this.lastRefreshedAt = null;
    return saved;
  }

  clearClientId(): void {
    clearCustomGoogleClientId();
    this.identity.resetClient();
    this.accountInfo = null;
    this.backupFolderId = null;
    this.remoteManifest = [];
    this.lastRefreshedAt = null;
  }

  isOnline(): boolean {
    return this.isOnlineFn();
  }

  getAccountInfo(): SyncAccountInfo | null {
    return this.accountInfo;
  }

  getBackupFolderId(): string | null {
    return this.backupFolderId;
  }

  getCachedRemoteTrips(): SyncRemoteManifestEntry[] {
    return [...this.remoteManifest];
  }

  getLastRefreshedAt(): string | null {
    return this.lastRefreshedAt;
  }

  isAuthenticated(): boolean {
    return this.identity.getValidAccessToken() !== null;
  }

  /** Preload GIS when the Cloud Sync view opens online so click-to-connect stays synchronous. */
  async preloadScript(): Promise<boolean> {
    if (!this.isOnlineFn()) return false;
    return this.identity.preload();
  }

  async getAuthState(): Promise<SyncAuthState> {
    if (this.identity.getValidAccessToken()) return 'authenticated';
    if (this.identity.hasExpiredToken()) return 'expired';
    return 'unauthenticated';
  }

  async authenticate(options?: Record<string, unknown>): Promise<SyncAuthResult> {
    if (!this.isOnlineFn()) {
      return {
        ok: false,
        state: 'unauthenticated',
        message: '当前处于离线状态，无法连接 Google Drive'
      };
    }

    try {
      const forceConsent = Boolean(options?.forceConsent);
      const token = await this.identity.requestAccessToken({ forceConsent });
      const info = await this.client.getAboutInfo(token);
      this.accountInfo = info;
      this.backupFolderId = await this.client.ensureBackupFolder(token);
      this.remoteManifest = await this.client.listTripBackupFiles(token, this.backupFolderId);
      this.lastRefreshedAt = new Date().toISOString();

      return {
        ok: true,
        state: 'authenticated',
        accountLabel: info.email || info.displayName || 'Google Drive',
        message: info.email ? `已连接 ${info.email}` : '已连接 Google Drive'
      };
    } catch (err) {
      if (err instanceof GoogleDriveApiError && err.code === 'auth') {
        this.identity.invalidateToken();
      }
      const state = await this.getAuthState();
      return {
        ok: false,
        state,
        message: mapSyncErrorToMessage(err)
      };
    }
  }

  async connect(forceConsent = false): Promise<SyncAuthResult> {
    return this.authenticate({ forceConsent });
  }

  async signOut(): Promise<void> {
    await this.identity.signOut();
    this.accountInfo = null;
    this.backupFolderId = null;
    this.remoteManifest = [];
    this.lastRefreshedAt = null;
  }

  async disconnect(): Promise<void> {
    return this.signOut();
  }

  private requireValidToken(): string {
    if (!this.isOnlineFn()) {
      throw new GoogleDriveApiError(0, 'network', '当前处于离线状态，请联网后再试');
    }
    const token = this.identity.getValidAccessToken();
    if (!token) {
      throw new GoogleDriveApiError(
        401,
        'auth',
        'Google 登录已过期或尚未连接，请点击「连接 Google Drive」重新授权'
      );
    }
    return token;
  }

  private async ensureFolder(token: string, signal?: AbortSignal): Promise<string> {
    if (this.backupFolderId) return this.backupFolderId;
    const folderId = await this.client.ensureBackupFolder(token, signal);
    this.backupFolderId = folderId;
    return folderId;
  }

  private handleAuthFailure(err: unknown): never {
    if (err instanceof GoogleDriveApiError && err.code === 'auth') {
      this.identity.invalidateToken();
    }
    throw err;
  }

  async refreshRemoteManifest(signal?: AbortSignal): Promise<SyncRemoteManifestEntry[]> {
    const token = this.requireValidToken();
    try {
      const folderId = await this.ensureFolder(token, signal);
      try {
        this.remoteManifest = await this.client.listTripBackupFiles(token, folderId, signal);
      } catch (err) {
        if (err instanceof GoogleDriveApiError && err.code === 'not-found') {
          // Folder may have been deleted remotely; re-ensure once.
          this.backupFolderId = await this.client.ensureBackupFolder(token, signal);
          this.remoteManifest = await this.client.listTripBackupFiles(
            token,
            this.backupFolderId,
            signal
          );
        } else {
          throw err;
        }
      }
      this.lastRefreshedAt = new Date().toISOString();
      return [...this.remoteManifest];
    } catch (err) {
      this.handleAuthFailure(err);
    }
  }

  async listRemoteTrips(): Promise<SyncRemoteManifestEntry[]> {
    if (!this.identity.getValidAccessToken()) {
      return [];
    }
    return this.refreshRemoteManifest();
  }

  async listSyncRows(): Promise<TripSyncRow[]> {
    const localTrips = await this.storage.listTrips();
    const ledger = readSyncLedger(this.ledgerStorageKey);
    return buildTripSyncRows(localTrips, this.remoteManifest, ledger);
  }

  /**
   * Package a single trip into a standard dual-friendly ZIP and upload to Drive.
   * Uses in-place PATCH when updating an existing remote backup so Drive preserves 30-day revision history.
   */
  async uploadTrip(
    tripId: string,
    options: UploadTripOptions = {}
  ): Promise<SyncRemoteManifestEntry> {
    const { onProgress, signal } = options;
    const token = this.requireValidToken();

    const localTrip = await this.storage.getTrip(tripId);
    if (!localTrip) {
      throw new Error('本机未找到该行程，请刷新列表后重试');
    }

    if (signal?.aborted) {
      throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
    }

    onProgress?.({
      tripId,
      phase: 'packing',
      loadedBytes: 0,
      totalBytes: 0,
      percent: 0
    });

    const exported = await exportTripToZip(localTrip, this.storage);

    if (signal?.aborted) {
      throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
    }

    try {
      const folderId = await this.ensureFolder(token, signal);
      const existingRemote = this.remoteManifest.find((r) => r.tripId === tripId);
      const ledgerEntry = getSyncLedgerEntry(tripId, this.ledgerStorageKey);
      const existingFileId = existingRemote?.remoteFileId ?? ledgerEntry?.remoteFileId;

      let uploaded: SyncRemoteManifestEntry;
      try {
        uploaded = await this.client.uploadTripZipResumable({
          token,
          folderId,
          trip: localTrip,
          blob: exported.blob,
          existingFileId,
          signal,
          onProgress
        });
      } catch (err) {
        if (existingFileId && err instanceof GoogleDriveApiError && err.code === 'not-found') {
          // Remote file was deleted manually from Drive; re-create cleanly inside backup folder.
          const freshFolderId = await this.client.ensureBackupFolder(token, signal);
          this.backupFolderId = freshFolderId;
          uploaded = await this.client.uploadTripZipResumable({
            token,
            folderId: freshFolderId,
            trip: localTrip,
            blob: exported.blob,
            existingFileId: undefined,
            signal,
            onProgress
          });
        } else {
          throw err;
        }
      }

      // Update cached manifest and ledger only after upload succeeded completely.
      this.remoteManifest = [
        ...this.remoteManifest.filter((r) => r.tripId !== tripId),
        uploaded
      ];

      if (uploaded.remoteFileId) {
        upsertSyncLedgerEntry(
          {
            tripId,
            remoteFileId: uploaded.remoteFileId,
            syncedLocalUpdatedAt: localTrip.meta.updatedAt,
            syncedRemoteRevision: uploaded.revision,
            syncedRemoteUpdatedAt: uploaded.updatedAt,
            syncedAt: new Date().toISOString()
          },
          this.ledgerStorageKey
        );
      }

      return uploaded;
    } catch (err) {
      this.handleAuthFailure(err);
    }
  }

  /**
   * Download a remote trip ZIP, strictly validate via `parseUploadedPackage` BEFORE mutating IndexedDB,
   * and restore with `preserveUpdatedAt: true` so pulled trips match cloud timestamp immediately.
   */
  async downloadTrip(
    tripId: string,
    options: DownloadTripOptions
  ): Promise<ImportTripResult> {
    const { mode, onProgress, signal } = options;
    const token = this.requireValidToken();
    const remote = this.remoteManifest.find((r) => r.tripId === tripId);
    if (!remote?.remoteFileId) {
      throw new Error('未在云端备份列表中找到该行程，请先刷新云端列表');
    }

    try {
      const zipBytes = await this.client.downloadTripZip({
        token,
        tripId,
        fileId: remote.remoteFileId,
        expectedTotalBytes: remote.byteSize,
        signal,
        onProgress
      });

      if (signal?.aborted) {
        throw new GoogleDriveApiError(0, 'aborted', '已取消本次同步操作');
      }

      onProgress?.({
        tripId,
        phase: 'importing',
        loadedBytes: zipBytes.byteLength,
        totalBytes: zipBytes.byteLength,
        percent: 100
      });

      // Strictly parse & validate BEFORE touching IndexedDB.
      const parsed = await parseUploadedPackage(
        zipBytes,
        remote.remoteFileName ?? `${tripId}.zip`,
        'application/zip'
      );

      if (parsed.kind !== 'trip-export') {
        throw new Error('云端文件不是有效的完整行程备份包（trip-export），已阻止导入以保护本机数据');
      }

      const result = await importGuideOrBackupPackage(parsed, this.storage, {
        mode,
        targetTripId: mode === 'overwrite' ? tripId : undefined,
        preserveUpdatedAt: true
      });

      // Only bind the ledger to the remote file when restoring into the matching trip ID.
      // When resolving a conflict via "云端另存为副本", the original trip keeps its own ledger state.
      if (!result.importedAsNewCopy && result.trip.meta.id === tripId) {
        upsertSyncLedgerEntry(
          {
            tripId,
            remoteFileId: remote.remoteFileId,
            syncedLocalUpdatedAt: result.trip.meta.updatedAt,
            syncedRemoteRevision: remote.revision,
            syncedRemoteUpdatedAt: remote.updatedAt,
            syncedAt: new Date().toISOString()
          },
          this.ledgerStorageKey
        );
      }

      return result;
    } catch (err) {
      this.handleAuthFailure(err);
    }
  }

  async pull(tripId?: string): Promise<SyncPullResult> {
    const syncedAt = new Date().toISOString();
    if (!this.isOnlineFn()) {
      return {
        status: 'offline',
        pulledTripIds: [],
        conflicts: [],
        syncedAt,
        message: '当前处于离线状态，无法拉取云端备份'
      };
    }

    await this.refreshRemoteManifest();
    const rows = await this.listSyncRows();

    const targets = tripId
      ? rows.filter((r) => r.tripId === tripId && r.remoteEntry)
      : getBatchPullCandidates(rows);

    const conflicts: SyncConflict[] = rows
      .filter((r) => (!tripId || r.tripId === tripId) && r.state === 'conflict' && r.localTrip && r.remoteEntry)
      .map((r) => ({
        tripId: r.tripId,
        reason: 'diverged',
        localUpdatedAt: r.localTrip!.meta.updatedAt,
        remoteUpdatedAt: r.remoteEntry!.updatedAt
      }));

    if (targets.length === 0 && conflicts.length > 0) {
      return {
        status: 'conflict',
        pulledTripIds: [],
        conflicts,
        syncedAt,
        message: `检测到 ${conflicts.length} 项行程双端有差异，请手动选择保留版本`
      };
    }

    const pulledTripIds: string[] = [];
    for (const row of targets) {
      if (row.state === 'conflict') continue;
      try {
        await this.downloadTrip(row.tripId, { mode: row.localTrip ? 'overwrite' : 'new' });
        pulledTripIds.push(row.tripId);
      } catch (err) {
        if (isAbortError(err)) break;
        throw err;
      }
    }

    return {
      status: pulledTripIds.length > 0 ? 'ok' : 'noop',
      pulledTripIds,
      conflicts,
      syncedAt,
      message:
        pulledTripIds.length > 0
          ? `已从 Google Drive 拉取 ${pulledTripIds.length} 项行程`
          : '没有需要拉取的新行程'
    };
  }

  async push(tripId?: string): Promise<SyncPushResult> {
    const syncedAt = new Date().toISOString();
    if (!this.isOnlineFn()) {
      return {
        status: 'offline',
        pushedTripIds: [],
        conflicts: [],
        syncedAt,
        message: '当前处于离线状态，无法上传到 Google Drive'
      };
    }

    await this.refreshRemoteManifest();
    const rows = await this.listSyncRows();

    const targets = tripId
      ? rows.filter((r) => r.tripId === tripId && r.localTrip)
      : getBatchUploadCandidates(rows);

    const conflicts: SyncConflict[] = rows
      .filter((r) => (!tripId || r.tripId === tripId) && r.state === 'conflict' && r.localTrip && r.remoteEntry)
      .map((r) => ({
        tripId: r.tripId,
        reason: 'diverged',
        localUpdatedAt: r.localTrip!.meta.updatedAt,
        remoteUpdatedAt: r.remoteEntry!.updatedAt
      }));

    if (targets.length === 0 && conflicts.length > 0) {
      return {
        status: 'conflict',
        pushedTripIds: [],
        conflicts,
        syncedAt,
        message: `检测到 ${conflicts.length} 项行程双端有差异，请手动选择保留版本`
      };
    }

    const pushedTripIds: string[] = [];
    for (const row of targets) {
      if (row.state === 'conflict' && !tripId) continue;
      try {
        await this.uploadTrip(row.tripId, { forceOverwrite: Boolean(tripId) });
        pushedTripIds.push(row.tripId);
      } catch (err) {
        if (isAbortError(err)) break;
        throw err;
      }
    }

    return {
      status: pushedTripIds.length > 0 ? 'ok' : 'noop',
      pushedTripIds,
      conflicts,
      syncedAt,
      message:
        pushedTripIds.length > 0
          ? `已上传 ${pushedTripIds.length} 项行程至 Google Drive`
          : '没有需要上传的更新'
    };
  }
}

export function createGoogleDriveSyncAdapter(storage: TripStorage): GoogleDriveSyncAdapter {
  return new GoogleDriveSyncAdapter({ storage });
}
