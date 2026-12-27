export interface PersistentStorageResult {
  supported: boolean;
  persisted: boolean;
}

export interface StorageQuotaEstimate {
  usageBytes: number;
  quotaBytes: number;
}

/**
 * Best-effort request for persistent browser storage so IndexedDB is less likely
 * to be evicted automatically when the device runs low on disk space.
 * Never throws and never blocks offline startup.
 */
export async function requestPersistentStorage(): Promise<PersistentStorageResult> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false, persisted: false };
  }

  try {
    const alreadyPersisted =
      typeof navigator.storage.persisted === 'function'
        ? await navigator.storage.persisted()
        : false;
    if (alreadyPersisted) {
      return { supported: true, persisted: true };
    }
    if (typeof navigator.storage.persist !== 'function') {
      return { supported: false, persisted: false };
    }
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: Boolean(granted) };
  } catch {
    return { supported: false, persisted: false };
  }
}

/** Check current persistent storage status without triggering a permission prompt. */
export async function checkPersistentStorageStatus(): Promise<PersistentStorageResult> {
  if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.persisted !== 'function') {
    return { supported: false, persisted: false };
  }
  try {
    const persisted = await navigator.storage.persisted();
    return { supported: true, persisted: Boolean(persisted) };
  } catch {
    return { supported: false, persisted: false };
  }
}

/** Query approximate IndexedDB / Cache storage footprint via StorageManager API. */
export async function getStorageQuotaEstimate(): Promise<StorageQuotaEstimate | null> {
  if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.estimate !== 'function') {
    return null;
  }
  try {
    const estimate = await navigator.storage.estimate();
    const usageBytes = typeof estimate.usage === 'number' && Number.isFinite(estimate.usage) ? estimate.usage : 0;
    const quotaBytes = typeof estimate.quota === 'number' && Number.isFinite(estimate.quota) ? estimate.quota : 0;
    return { usageBytes, quotaBytes };
  } catch {
    return null;
  }
}
