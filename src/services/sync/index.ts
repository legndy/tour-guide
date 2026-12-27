export {
  BACKUP_FOLDER_NAME,
  DRIVE_API_BASE,
  DRIVE_APP_PROP_MAX_BYTES,
  DRIVE_FILE_FIELDS,
  DRIVE_ROLE_BACKUP_ROOT,
  DRIVE_ROLE_TRIP_ZIP,
  DRIVE_UPLOAD_BASE,
  GoogleDriveApiError,
  GoogleDriveClient,
  buildDriveAppProperties,
  buildDriveBackupFileName,
  buildDriveDescription,
  buildTripRevision,
  fitDriveAppPropertyValue,
  isAbortError,
  mapSyncErrorToMessage,
  parseDriveFileToManifestEntry
} from './googleDriveClient.ts';
export type {
  DriveFileResource,
  FetchLike,
  GoogleDriveClientOptions,
  ResumableUploadPutRequest,
  ResumableUploadPutResponse,
  UploadPutLike
} from './googleDriveClient.ts';

export {
  GIS_LOAD_TIMEOUT_MS,
  GIS_SCRIPT_URL,
  GOOGLE_CLIENT_ID_STORAGE_KEY,
  GOOGLE_DRIVE_SCOPE,
  GoogleIdentityManager,
  TOKEN_EXPIRY_BUFFER_MS,
  clearCustomGoogleClientId,
  getConfiguredGoogleClientId,
  getConfiguredGoogleClientIdInfo,
  isNavigatorOnline,
  saveCustomGoogleClientId,
  validateGoogleClientId
} from './googleIdentity.ts';
export type {
  ClientIdSource,
  GoogleIdentityManagerOptions,
  GoogleTokenClient,
  GoogleTokenResponse,
  GoogleTokenState
} from './googleIdentity.ts';

export {
  SYNC_LEDGER_STORAGE_KEY,
  clearSyncLedger,
  getSyncLedgerEntry,
  readSyncLedger,
  removeSyncLedgerEntry,
  upsertSyncLedgerEntry,
  writeSyncLedger
} from './syncLedger.ts';
export type { SyncLedgerEntry, SyncLedgerMap } from './syncLedger.ts';

export {
  buildTripSyncRows,
  computeTripSyncState,
  getBatchPullCandidates,
  getBatchUploadCandidates,
  getSyncStateLabel
} from './syncStatus.ts';
export type { TripSyncRow, TripSyncState } from './syncStatus.ts';

export {
  GoogleDriveSyncAdapter,
  createGoogleDriveSyncAdapter
} from './googleDriveSyncAdapter.ts';
export type {
  DownloadTripOptions,
  GoogleDriveSyncAdapterOptions,
  UploadTripOptions
} from './googleDriveSyncAdapter.ts';
