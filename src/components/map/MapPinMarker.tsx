import type { CSSProperties } from 'react';
import type { PlaceCategory } from '../../types/index.ts';
import type { PinLabelPlacement } from '../../utils/index.ts';
import { getCategoryColorVar, getCategoryIconPaths } from '../../utils/index.ts';

function escapeAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build crisp HTML markup for a Leaflet L.divIcon pin.
 * Uses pure semantic CSS variables (no default PNG marker assets!).
 */
export function buildLeafletPinHtml(params: {
  category: PlaceCategory;
  name: string;
  order?: number;
  noteCount?: number;
  isActive?: boolean;
}): string {
  const { category, name, order, noteCount = 0, isActive } = params;
  const colorVar = getCategoryColorVar(category);
  const paths = getCategoryIconPaths(category);
  const activeClass = isActive ? ' tg-pin-active' : '';
  const orderHtml = order !== undefined ? `<span class="tg-pin-order">${order}</span>` : '';
  const noteHtml =
    noteCount > 0
      ? `<span class="tg-pin-note-count" title="${noteCount} 条随手记">${noteCount}</span>`
      : '';
  const safeName = escapeAttr(name);

  return `
    <div class="tg-pin${activeClass}" style="--tg-pin-color:${colorVar}" title="${safeName}" aria-label="${safeName}">
      <span class="tg-pin-inner">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>
      </span>
      ${orderHtml}
      ${noteHtml}
    </div>
  `.trim();
}

export function buildLeafletNotePinHtml(params: { label: string; isActive?: boolean }): string {
  const activeClass = params.isActive ? ' tg-map-note-pin-active' : '';
  const safeLabel = escapeAttr(params.label);
  return `
    <div class="tg-map-note-pin${activeClass}" title="${safeLabel}" aria-label="${safeLabel}">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20.2 4.2a5.5 5.5 0 0 0-7.8 0L5 11.6V19h7.4l7.8-7.4a5.5 5.5 0 0 0 0-7.4z" />
        <path d="M16 8L4 20" />
      </svg>
    </div>
  `.trim();
}

export interface MapPinButtonProps {
  placeId: string;
  name: string;
  category: PlaceCategory;
  leftPx?: number;
  topPx?: number;
  leftPct?: number;
  topPct?: number;
  order?: number;
  noteCount?: number;
  isActive?: boolean;
  showLabel?: boolean;
  labelPlacement?: PinLabelPlacement;
  onSelect: (placeId: string) => void;
}

/** Accessible React pin button shared by SchematicMap and HandDrawnMapView. */
export function MapPinButton({
  placeId,
  name,
  category,
  leftPx,
  topPx,
  leftPct,
  topPct,
  order,
  noteCount = 0,
  isActive,
  showLabel,
  labelPlacement = 'bottom',
  onSelect
}: MapPinButtonProps) {
  const colorVar = getCategoryColorVar(category);
  const paths = getCategoryIconPaths(category);
  const positionStyle: CSSProperties =
    leftPx !== undefined && topPx !== undefined
      ? { left: `${leftPx}px`, top: `${topPx}px` }
      : { left: `${leftPct ?? 50}%`, top: `${topPct ?? 50}%` };

  return (
    <button
      type="button"
      className={`tg-pin-btn${isActive ? ' tg-pin-btn-active' : ''}`}
      style={positionStyle}
      aria-label={`${order ? `第 ${order} 站：` : ''}${name}${noteCount > 0 ? `（${noteCount} 条随手记）` : ''}`}
      aria-pressed={Boolean(isActive)}
      data-testid={`map-pin-${placeId}`}
      data-pin-category={category}
      data-note-count={noteCount > 0 ? String(noteCount) : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(placeId);
      }}
    >
      <span
        className={`tg-pin${isActive ? ' tg-pin-active' : ''}`}
        style={{ '--tg-pin-color': colorVar } as CSSProperties}
      >
        <span className="tg-pin-inner" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            dangerouslySetInnerHTML={{ __html: paths }}
          />
        </span>
        {order !== undefined && <span className="tg-pin-order">{order}</span>}
        {noteCount > 0 && (
          <span
            className="tg-pin-note-count"
            data-testid={`map-pin-note-badge-${placeId}`}
            title={`${noteCount} 条随手记`}
          >
            {noteCount}
          </span>
        )}
      </span>
      {showLabel && (
        <span
          className={`tg-pin-label tg-pin-label-${labelPlacement}${isActive ? ' tg-pin-label-active' : ''}`}
          data-label-placement={labelPlacement}
        >
          {name}
        </span>
      )}
    </button>
  );
}

export interface MapNotePinButtonProps {
  entryId: string;
  label: string;
  leftPx?: number;
  topPx?: number;
  leftPct?: number;
  topPct?: number;
  isActive?: boolean;
  onSelect: (entryId: string) => void;
}

/** Subtle marker button for geolocated freeform journal entries. */
export function MapNotePinButton({
  entryId,
  label,
  leftPx,
  topPx,
  leftPct,
  topPct,
  isActive,
  onSelect
}: MapNotePinButtonProps) {
  const positionStyle: CSSProperties =
    leftPx !== undefined && topPx !== undefined
      ? { left: `${leftPx}px`, top: `${topPx}px` }
      : { left: `${leftPct ?? 50}%`, top: `${topPct ?? 50}%` };

  return (
    <button
      type="button"
      className={`tg-map-note-btn${isActive ? ' tg-map-note-btn-active' : ''}`}
      style={positionStyle}
      aria-label={`自由随笔：${label}`}
      aria-pressed={Boolean(isActive)}
      title={`自由随笔：${label}`}
      data-testid={`map-note-pin-${entryId}`}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(entryId);
      }}
    >
      <span className={`tg-map-note-pin${isActive ? ' tg-map-note-pin-active' : ''}`} aria-hidden="true">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20.2 4.2a5.5 5.5 0 0 0-7.8 0L5 11.6V19h7.4l7.8-7.4a5.5 5.5 0 0 0 0-7.4z" />
          <path d="M16 8L4 20" />
        </svg>
      </span>
    </button>
  );
}
