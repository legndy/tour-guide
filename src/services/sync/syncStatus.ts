import { SAMPLE_ROME_TRIP_ID } from '../../data/index.ts';
import type { SyncRemoteManifestEntry } from '../../storage/index.ts';
import type { TripArchive } from '../../types/index.ts';
import type { SyncLedgerEntry, SyncLedgerMap } from './syncLedger.ts';

export type TripSyncState =
  | 'local-only'
  | 'cloud-only'
  | 'synced'
  | 'local-newer'
  | 'cloud-newer'
  | 'conflict';

export interface TripSyncRow {
  tripId: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  state: TripSyncState;
  isSampleTrip: boolean;
  localTrip: TripArchive | null;
  remoteEntry: SyncRemoteManifestEntry | null;
  ledgerEntry: SyncLedgerEntry | null;
  localEntryCount?: number;
  localMediaCount?: number;
}

export function getSyncStateLabel(state: TripSyncState): string {
  switch (state) {
    case 'local-only':
      return '仅本机';
    case 'cloud-only':
      return '仅云端';
    case 'synced':
      return '已同步';
    case 'local-newer':
      return '本机有更新';
    case 'cloud-newer':
      return '云端有更新';
    case 'conflict':
      return '双端有差异';
  }
}

/**
 * Deterministic 3-way comparison between local trip, remote Drive manifest entry, and last-synced ledger snapshot.
 * Never guesses when history is missing or both sides diverged — marks `conflict` so user chooses explicitly.
 */
export function computeTripSyncState(
  localTrip: TripArchive | null,
  remoteEntry: SyncRemoteManifestEntry | null,
  ledgerEntry: SyncLedgerEntry | null
): TripSyncState {
  if (localTrip && !remoteEntry) return 'local-only';
  if (!localTrip && remoteEntry) return 'cloud-only';
  if (!localTrip && !remoteEntry) return 'local-only';

  const local = localTrip!;
  const remote = remoteEntry!;

  if (ledgerEntry) {
    const localChanged = local.meta.updatedAt !== ledgerEntry.syncedLocalUpdatedAt;
    const remoteChanged = remote.revision !== ledgerEntry.syncedRemoteRevision;

    if (!localChanged && !remoteChanged) return 'synced';
    if (localChanged && !remoteChanged) return 'local-newer';
    if (!localChanged && remoteChanged) return 'cloud-newer';
    return 'conflict';
  }

  // No ledger history (e.g. fresh browser that manually imported the same ZIP).
  const sameTimestamp = local.meta.updatedAt === remote.updatedAt;
  const sameMediaCount = local.journal.media.length === remote.mediaCount;
  const sameEntryCount =
    remote.entryCount === undefined || local.journal.entries.length === remote.entryCount;

  if (sameTimestamp && sameMediaCount && sameEntryCount) {
    return 'synced';
  }
  return 'conflict';
}

/**
 * Merge local trips and remote manifest entries into a sorted sync overview.
 * - Regular trips are sorted by startDate descending (most recent first).
 * - Built-in sample trip (`SAMPLE_ROME_TRIP_ID`) is placed at the bottom and flagged
 *   so batch uploads always skip it by default.
 */
export function buildTripSyncRows(
  localTrips: readonly TripArchive[],
  remoteEntries: readonly SyncRemoteManifestEntry[],
  ledger: SyncLedgerMap
): TripSyncRow[] {
  const localById = new Map<string, TripArchive>();
  for (const t of localTrips) localById.set(t.meta.id, t);

  const remoteById = new Map<string, SyncRemoteManifestEntry>();
  for (const r of remoteEntries) remoteById.set(r.tripId, r);

  const allIds = new Set<string>([...localById.keys(), ...remoteById.keys()]);
  const rows: TripSyncRow[] = [];

  for (const tripId of allIds) {
    const localTrip = localById.get(tripId) ?? null;
    const remoteEntry = remoteById.get(tripId) ?? null;
    const ledgerEntry = ledger[tripId] ?? null;
    const state = computeTripSyncState(localTrip, remoteEntry, ledgerEntry);

    rows.push({
      tripId,
      title: localTrip?.meta.title ?? remoteEntry?.title ?? tripId,
      destination: localTrip?.meta.destination ?? remoteEntry?.destination ?? '',
      startDate: localTrip?.meta.startDate ?? remoteEntry?.startDate ?? '',
      endDate: localTrip?.meta.endDate ?? remoteEntry?.endDate ?? '',
      state,
      isSampleTrip: tripId === SAMPLE_ROME_TRIP_ID,
      localTrip,
      remoteEntry,
      ledgerEntry,
      localEntryCount: localTrip?.journal.entries.length,
      localMediaCount: localTrip?.journal.media.length
    });
  }

  return rows.sort((a, b) => {
    if (a.isSampleTrip !== b.isSampleTrip) {
      return a.isSampleTrip ? 1 : -1;
    }
    const startCmp = b.startDate.localeCompare(a.startDate);
    if (startCmp !== 0) return startCmp;
    return a.tripId.localeCompare(b.tripId);
  });
}

/**
 * Filter rows eligible for batch "一键上传全部本机更新".
 * - Excludes built-in sample trip (`SAMPLE_ROME_TRIP_ID`).
 * - Excludes `conflict` (must be resolved manually).
 */
export function getBatchUploadCandidates(rows: readonly TripSyncRow[]): TripSyncRow[] {
  return rows.filter(
    (row) => !row.isSampleTrip && (row.state === 'local-only' || row.state === 'local-newer')
  );
}

/** Filter rows eligible for batch "一键拉取全部云端新行程". */
export function getBatchPullCandidates(rows: readonly TripSyncRow[]): TripSyncRow[] {
  return rows.filter((row) => row.state === 'cloud-only');
}
