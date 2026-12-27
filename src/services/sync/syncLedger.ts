import type { IsoDateTimeString } from '../../types/index.ts';

export const SYNC_LEDGER_STORAGE_KEY = 'tour-guide:gdrive-sync-ledger';

export interface SyncLedgerEntry {
  tripId: string;
  remoteFileId: string;
  syncedLocalUpdatedAt: IsoDateTimeString;
  syncedRemoteRevision: string;
  syncedRemoteUpdatedAt: IsoDateTimeString;
  syncedAt: IsoDateTimeString;
}

export type SyncLedgerMap = Record<string, SyncLedgerEntry>;

function isValidLedgerEntry(value: unknown): value is SyncLedgerEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.tripId === 'string' &&
    typeof e.remoteFileId === 'string' &&
    typeof e.syncedLocalUpdatedAt === 'string' &&
    typeof e.syncedRemoteRevision === 'string' &&
    typeof e.syncedRemoteUpdatedAt === 'string' &&
    typeof e.syncedAt === 'string'
  );
}

export function readSyncLedger(storageKey = SYNC_LEDGER_STORAGE_KEY): SyncLedgerMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: SyncLedgerMap = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (isValidLedgerEntry(val)) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeSyncLedger(ledger: SyncLedgerMap, storageKey = SYNC_LEDGER_STORAGE_KEY): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(ledger));
    }
  } catch {
    // Ignore storage quota/privacy-mode restrictions
  }
}

export function getSyncLedgerEntry(
  tripId: string,
  storageKey = SYNC_LEDGER_STORAGE_KEY
): SyncLedgerEntry | null {
  const ledger = readSyncLedger(storageKey);
  return ledger[tripId] ?? null;
}

export function upsertSyncLedgerEntry(
  entry: SyncLedgerEntry,
  storageKey = SYNC_LEDGER_STORAGE_KEY
): SyncLedgerMap {
  const ledger = readSyncLedger(storageKey);
  ledger[entry.tripId] = entry;
  writeSyncLedger(ledger, storageKey);
  return ledger;
}

export function removeSyncLedgerEntry(
  tripId: string,
  storageKey = SYNC_LEDGER_STORAGE_KEY
): SyncLedgerMap {
  const ledger = readSyncLedger(storageKey);
  delete ledger[tripId];
  writeSyncLedger(ledger, storageKey);
  return ledger;
}

export function clearSyncLedger(storageKey = SYNC_LEDGER_STORAGE_KEY): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore
  }
}
