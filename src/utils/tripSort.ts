import type { TripArchive } from '../types/index.ts';

export type TripSortMode = 'date-desc' | 'date-asc' | 'updated-desc';

export interface TripSortOption {
  id: TripSortMode;
  label: string;
}

export const DEFAULT_TRIP_SORT_MODE: TripSortMode = 'date-desc';

export const TRIP_SORT_STORAGE_KEY = 'tour-guide:trip-sort-mode';

export const TRIP_SORT_OPTIONS: readonly TripSortOption[] = [
  { id: 'date-desc', label: '出发日期 新→旧' },
  { id: 'date-asc', label: '出发日期 旧→新' },
  { id: 'updated-desc', label: '最近导入 / 更新' }
];

function isTripSortMode(value: string | null): value is TripSortMode {
  return value === 'date-desc' || value === 'date-asc' || value === 'updated-desc';
}

function compareIsoTimestampsDesc(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
    return tb - ta;
  }
  return b.localeCompare(a);
}

/**
 * Pure, stable trip bookshelf sorting helper.
 * Default mode is `date-desc` (most recent trip startDate first).
 */
export function sortTrips(
  trips: readonly TripArchive[],
  mode: TripSortMode = DEFAULT_TRIP_SORT_MODE
): TripArchive[] {
  return [...trips].sort((a, b) => {
    if (mode === 'updated-desc') {
      const updatedCmp = compareIsoTimestampsDesc(a.meta.updatedAt, b.meta.updatedAt);
      if (updatedCmp !== 0) return updatedCmp;
      const dateCmp = b.meta.startDate.localeCompare(a.meta.startDate);
      if (dateCmp !== 0) return dateCmp;
      return a.meta.id.localeCompare(b.meta.id);
    }

    const dir = mode === 'date-asc' ? 1 : -1;
    const startCmp = a.meta.startDate.localeCompare(b.meta.startDate) * dir;
    if (startCmp !== 0) return startCmp;

    const endCmp = a.meta.endDate.localeCompare(b.meta.endDate) * dir;
    if (endCmp !== 0) return endCmp;

    const updatedCmp = compareIsoTimestampsDesc(a.meta.updatedAt, b.meta.updatedAt);
    if (updatedCmp !== 0) return updatedCmp;

    return a.meta.id.localeCompare(b.meta.id);
  });
}

export function readStoredTripSortMode(storageKey = TRIP_SORT_STORAGE_KEY): TripSortMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_TRIP_SORT_MODE;
    }
    const raw = window.localStorage.getItem(storageKey);
    return isTripSortMode(raw) ? raw : DEFAULT_TRIP_SORT_MODE;
  } catch {
    return DEFAULT_TRIP_SORT_MODE;
  }
}

export function writeStoredTripSortMode(
  mode: TripSortMode,
  storageKey = TRIP_SORT_STORAGE_KEY
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(storageKey, mode);
    }
  } catch {
    // Ignore storage quota or private-mode restriction
  }
}
