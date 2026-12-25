import type { PlaceCategory, TransportMode } from '../types/index.ts';

export const PLACE_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  attraction: '景点',
  museum: '博物馆',
  restaurant: '餐厅',
  cafe: '咖啡馆',
  hotel: '住宿',
  transit: '交通枢纽',
  neighborhood: '街区',
  shop: '小店',
  other: '地点'
};

export const TRANSPORT_MODE_LABELS: Record<TransportMode, string> = {
  train: '火车 / 高铁',
  flight: '航班',
  metro: '地铁',
  bus: '巴士',
  ferry: '渡轮',
  taxi: '打车',
  walk: '步行',
  car: '自驾',
  other: '交通'
};

/** Format "YYYY-MM-DD" to compact "MM/DD" for horizontal day pills. */
export function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[1]}/${parts[2]}`;
}

/** Format an ISO datetime string to readable "MM/DD HH:mm" preserving local wall-clock time. */
export function formatWallClockDateTime(iso: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[1]}/${match[2]} ${match[3]}:${match[4]}`;
}

/** Format an ISO datetime string to readable "HH:mm". */
export function formatWallClockTime(iso: string): string {
  const match = /T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[1]}:${match[2]}`;
}

/** Format duration minutes nicely in Chinese. */
export function formatDuration(minutes?: number): string | null {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `约 ${h} 小时` : `约 ${h} 小时 ${m} 分钟`;
}

/** Build a local YYYY-MM-DDTHH:mm value for `<input type="datetime-local">` from an ISO string. */
export function isoToLocalInputValue(iso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(iso);
  return match ? match[1] : '';
}

/** Convert `<input type="datetime-local">` value back into a valid ISO timestamp string. */
export function localInputValueToIso(value: string, fallbackOffset = 'Z'): string {
  const trimmed = value.trim();
  if (!trimmed) return new Date().toISOString();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00${fallbackOffset}`;
  }
  return new Date(trimmed).toISOString();
}
