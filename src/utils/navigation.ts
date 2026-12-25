import type { AccommodationItem, GeoPoint, Place, TransportItem } from '../types/index.ts';

export interface MapLinkInput {
  coordinates?: GeoPoint;
  address?: string;
  name?: string;
}

function hasValidCoordinates(coords?: GeoPoint): coords is GeoPoint {
  if (!coords) return false;
  return (
    typeof coords.lat === 'number' &&
    typeof coords.lng === 'number' &&
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= -90 &&
    coords.lat <= 90 &&
    coords.lng >= -180 &&
    coords.lng <= 180
  );
}

/**
 * Build a Google Maps external navigation URL.
 * Prefers exact WGS-84 coordinates, falling back to address and finally place name.
 */
export function buildGoogleMapsUrl(input: MapLinkInput): string | null {
  if (hasValidCoordinates(input.coordinates)) {
    const query = `${input.coordinates.lat.toFixed(6)},${input.coordinates.lng.toFixed(6)}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  const fallbackText = input.address?.trim() || input.name?.trim();
  if (fallbackText) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackText)}`;
  }

  return null;
}

/** Build a concise human-readable copy string for a place card. */
export function buildCopyTextForPlace(place: Place): string {
  const lines = [place.localName ? `${place.name} (${place.localName})` : place.name];
  if (place.address?.trim()) lines.push(place.address.trim());
  if (place.openingHours?.trim()) lines.push(`开放时间：${place.openingHours.trim()}`);
  if (place.bookingInfo?.trim()) lines.push(`预约/门票：${place.bookingInfo.trim()}`);
  if (lines.length === 1 && hasValidCoordinates(place.coordinates)) {
    lines.push(`${place.coordinates.lat.toFixed(5)}, ${place.coordinates.lng.toFixed(5)}`);
  }
  return lines.join('\n');
}

/** Build a concise copy string for a hotel/accommodation card. */
export function buildCopyTextForAccommodation(acc: AccommodationItem): string {
  const lines = [acc.name];
  lines.push(`地址：${acc.address}`);
  lines.push(
    `入住/退房：${acc.checkInDate}${acc.checkInTime ? ` ${acc.checkInTime}` : ''} → ${acc.checkOutDate}${acc.checkOutTime ? ` ${acc.checkOutTime}` : ''}`
  );
  if (acc.bookingReference?.trim()) lines.push(`预订号：${acc.bookingReference.trim()}`);
  if (acc.contactPhone?.trim()) lines.push(`电话：${acc.contactPhone.trim()}`);
  return lines.join('\n');
}

/** Build a concise copy string for a transport card. */
export function buildCopyTextForTransport(tr: TransportItem): string {
  const service = [tr.carrier, tr.serviceNumber].filter(Boolean).join(' ');
  const lines = [service ? `${tr.title} (${service})` : tr.title];
  lines.push(`区间：${tr.departurePlace} → ${tr.arrivalPlace}`);
  lines.push(`出发：${tr.departureTime}`);
  lines.push(`到达：${tr.arrivalTime}`);
  if (tr.bookingReference?.trim()) lines.push(`预订/PNR：${tr.bookingReference.trim()}`);
  if (tr.seatInfo?.trim()) lines.push(`座位：${tr.seatInfo.trim()}`);
  if (tr.terminalOrPlatform?.trim()) lines.push(`站台/航站楼：${tr.terminalOrPlatform.trim()}`);
  return lines.join('\n');
}

/**
 * Copy text to the system clipboard with a textarea execCommand fallback
 * for WebViews, HTTP preview origins, or older browsers.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea fallback
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    if (typeof document.execCommand === 'function') {
      return document.execCommand('copy');
    }
    return false;
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}
