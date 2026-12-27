import type { IsoDateTimeString, SchemaVersion } from '../types/index.ts';

export const SYNC_PROVIDER_KINDS = ['local-only', 'google-drive', 'webdav'] as const;

export type SyncProviderKind = (typeof SYNC_PROVIDER_KINDS)[number];

export type SyncAuthState = 'not-applicable' | 'unauthenticated' | 'authenticated' | 'expired';

export interface SyncAuthResult {
  ok: boolean;
  state: SyncAuthState;
  accountLabel?: string;
  message?: string;
}

export interface SyncRemoteManifestEntry {
  tripId: string;
  title?: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  updatedAt: IsoDateTimeString;
  schemaVersion: SchemaVersion;
  revision: string;
  mediaCount: number;
  entryCount?: number;
  byteSize?: number;
  remoteFileId?: string;
  remoteFileName?: string;
  modifiedTime?: IsoDateTimeString;
}

export type SyncTransferPhase = 'packing' | 'uploading' | 'downloading' | 'importing';

export interface SyncTransferProgress {
  tripId: string;
  phase: SyncTransferPhase;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface SyncAccountInfo {
  email?: string;
  displayName?: string;
  quotaUsedBytes?: number;
  quotaLimitBytes?: number;
}

export type SyncConflictReason = 'diverged' | 'deleted-remotely' | 'schema-mismatch';

export interface SyncConflict {
  tripId: string;
  reason: SyncConflictReason;
  localUpdatedAt: IsoDateTimeString;
  remoteUpdatedAt: IsoDateTimeString;
  localSummary?: string;
  remoteSummary?: string;
}

export type SyncTransferStatus = 'ok' | 'noop' | 'conflict' | 'offline';

export interface SyncPullResult {
  status: SyncTransferStatus;
  pulledTripIds: string[];
  conflicts: SyncConflict[];
  syncedAt: IsoDateTimeString;
  message?: string;
}

export interface SyncPushResult {
  status: SyncTransferStatus;
  pushedTripIds: string[];
  conflicts: SyncConflict[];
  syncedAt: IsoDateTimeString;
  message?: string;
}

/**
 * Decoupled remote synchronization adapter boundary.
 * Future Google Drive or NAS (WebDAV) implementations plug into this contract
 * without modifying local IndexedDB storage or upper-level UI layers.
 */
export interface SyncAdapter {
  readonly provider: SyncProviderKind;
  readonly displayName: string;

  getAuthState(): Promise<SyncAuthState>;
  authenticate(options?: Record<string, unknown>): Promise<SyncAuthResult>;
  signOut(): Promise<void>;

  listRemoteTrips(): Promise<SyncRemoteManifestEntry[]>;
  pull(tripId?: string): Promise<SyncPullResult>;
  push(tripId?: string): Promise<SyncPushResult>;
}

/**
 * Default v1 local-only no-op SyncAdapter.
 * Keeps all travel archives strictly on device with zero network calls.
 */
export class LocalOnlySyncAdapter implements SyncAdapter {
  readonly provider: SyncProviderKind = 'local-only';
  readonly displayName = '仅本机离线存储';

  async getAuthState(): Promise<SyncAuthState> {
    return 'not-applicable';
  }

  async authenticate(): Promise<SyncAuthResult> {
    return {
      ok: true,
      state: 'not-applicable',
      message: '当前为纯本地离线模式，无需远端认证'
    };
  }

  async signOut(): Promise<void> {
    // No-op in local-only mode.
  }

  async listRemoteTrips(): Promise<SyncRemoteManifestEntry[]> {
    return [];
  }

  async pull(): Promise<SyncPullResult> {
    return {
      status: 'noop',
      pulledTripIds: [],
      conflicts: [],
      syncedAt: new Date().toISOString(),
      message: '本地离线模式未启用远端拉取'
    };
  }

  async push(): Promise<SyncPushResult> {
    return {
      status: 'noop',
      pushedTripIds: [],
      conflicts: [],
      syncedAt: new Date().toISOString(),
      message: '本地离线模式未启用远端推送'
    };
  }
}

export function createDefaultSyncAdapter(): SyncAdapter {
  return new LocalOnlySyncAdapter();
}
