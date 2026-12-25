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
  isActive?: boolean;
}): string {
  const { category, name, order, isActive } = params;
  const colorVar = getCategoryColorVar(category);
  const paths = getCategoryIconPaths(category);
  const activeClass = isActive ? ' tg-pin-active' : '';
  const orderHtml = order !== undefined ? `<span class="tg-pin-order">${order}</span>` : '';
  const safeName = escapeAttr(name);

  return `
    <div class="tg-pin${activeClass}" style="--tg-pin-color:${colorVar}" title="${safeName}" aria-label="${safeName}">
      <span class="tg-pin-inner">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>
      </span>
      ${orderHtml}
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
      aria-label={`${order ? `第 ${order} 站：` : ''}${name}`}
      aria-pressed={Boolean(isActive)}
      data-testid={`map-pin-${placeId}`}
      data-pin-category={category}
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
