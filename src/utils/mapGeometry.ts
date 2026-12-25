import type {
  GeoPoint,
  GuideDay,
  HandDrawnMapConfig,
  MapBounds,
  Place,
  PlaceCategory,
  TripArchive
} from '../types/index.ts';

export const DEFAULT_FALLBACK_BOUNDS: MapBounds = {
  north: 41.912,
  south: 41.882,
  east: 12.508,
  west: 12.445
};

export interface ProjectedPoint {
  x: number;
  y: number;
}

export interface RouteStop {
  place: Place;
  order: number;
  itemId: string;
  itemTitle: string;
  timeSlot?: string;
}

export interface DayRoute {
  dayNumber: number;
  date: string;
  title: string;
  stops: RouteStop[];
}

export interface ResolvedHandDrawnMap {
  config: HandDrawnMapConfig;
  scope: 'city' | 'trip';
  cityId?: string;
  cityName?: string;
}

export interface ScaleBarInfo {
  label: string;
  widthPx: number;
}

export interface BoxSize {
  width: number;
  height: number;
}

/**
 * Compute the exact fitted `{ width, height }` pixel box that preserves `aspectRatio`
 * while fitting completely inside `(containerWidth, containerHeight)` (object-fit: contain).
 */
export function computeContainBox(
  containerWidth: number,
  containerHeight: number,
  aspectRatio: number
): BoxSize {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }
  const safeRatio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 4 / 3;
  if (containerWidth / containerHeight > safeRatio) {
    return {
      width: containerHeight * safeRatio,
      height: containerHeight
    };
  }
  return {
    width: containerWidth,
    height: containerWidth / safeRatio
  };
}

/** Format a WGS-84 latitude with N/S hemisphere suffix (avoiding negative values or -0.000°S). */
export function formatLatitude(lat: number, decimals = 3): string {
  const rounded = Number(lat.toFixed(decimals));
  const hemisphere = rounded < 0 ? 'S' : 'N';
  return `${Math.abs(rounded).toFixed(decimals)}°${hemisphere}`;
}

/** Format a WGS-84 longitude with E/W hemisphere suffix (avoiding negative values or -0.000°W). */
export function formatLongitude(lng: number, decimals = 3): string {
  const rounded = Number(lng.toFixed(decimals));
  const hemisphere = rounded < 0 ? 'W' : 'E';
  return `${Math.abs(rounded).toFixed(decimals)}°${hemisphere}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isValidBounds(bounds?: MapBounds | null): bounds is MapBounds {
  if (!bounds) return false;
  const { north, south, east, west } = bounds;
  return (
    Number.isFinite(north) &&
    Number.isFinite(south) &&
    Number.isFinite(east) &&
    Number.isFinite(west) &&
    north > south &&
    east > west &&
    north <= 90 &&
    south >= -90 &&
    east <= 180 &&
    west >= -180
  );
}

/**
 * Compute padded geographic bounds around a collection of WGS-84 points.
 * Always returns strictly valid bounds satisfying src/types/validation.ts.
 */
export function computeBounds(
  points: readonly GeoPoint[],
  padRatio = 0.22,
  minSpanDeg = 0.012
): MapBounds {
  const valid = points.filter(
    (p) =>
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng) &&
      p.lat >= -90 &&
      p.lat <= 90 &&
      p.lng >= -180 &&
      p.lng <= 180
  );
  if (valid.length === 0) {
    return { ...DEFAULT_FALLBACK_BOUNDS };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const p of valid) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const rawLatSpan = maxLat - minLat;
  const rawLngSpan = maxLng - minLng;
  const latSpan = Math.max(rawLatSpan, minSpanDeg);
  const lngSpan = Math.max(rawLngSpan, minSpanDeg);
  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;

  const halfLat = (latSpan / 2) * (1 + Math.max(0, padRatio));
  const halfLng = (lngSpan / 2) * (1 + Math.max(0, padRatio));

  let south = clamp(midLat - halfLat, -89.9, 89.8);
  let north = clamp(midLat + halfLat, -89.8, 89.9);
  if (north <= south) {
    south = clamp(midLat - 0.01, -89.9, 89.8);
    north = clamp(south + 0.02, -89.8, 89.9);
  }

  let west = clamp(midLng - halfLng, -179.9, 179.8);
  let east = clamp(midLng + halfLng, -179.8, 179.9);
  if (east <= west) {
    west = clamp(midLng - 0.01, -179.9, 179.8);
    east = clamp(west + 0.02, -179.8, 179.9);
  }

  return {
    north: Number(north.toFixed(6)),
    south: Number(south.toFixed(6)),
    east: Number(east.toFixed(6)),
    west: Number(west.toFixed(6))
  };
}

interface FitTransform {
  minX: number;
  maxY: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  cosLat: number;
}

function getFitTransform(
  bounds: MapBounds,
  width: number,
  height: number,
  padding: number
): FitTransform {
  const safeBounds = isValidBounds(bounds) ? bounds : DEFAULT_FALLBACK_BOUNDS;
  const midLatRad = (((safeBounds.north + safeBounds.south) / 2) * Math.PI) / 180;
  const cosLat = Math.max(0.2, Math.cos(midLatRad));

  const worldW = Math.max(1e-6, (safeBounds.east - safeBounds.west) * cosLat);
  const worldH = Math.max(1e-6, safeBounds.north - safeBounds.south);
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);
  const scale = Math.min(usableW / worldW, usableH / worldH);

  const drawnW = worldW * scale;
  const drawnH = worldH * scale;
  const offsetX = (width - drawnW) / 2;
  const offsetY = (height - drawnH) / 2;

  return {
    minX: safeBounds.west * cosLat,
    maxY: safeBounds.north,
    scale,
    offsetX,
    offsetY,
    cosLat
  };
}

/** Project a WGS-84 point onto a 2D schematic viewport with latitude aspect correction. */
export function projectPointToViewport(
  point: GeoPoint,
  bounds: MapBounds,
  width: number,
  height: number,
  padding = 48
): ProjectedPoint {
  const t = getFitTransform(bounds, width, height, padding);
  return {
    x: t.offsetX + (point.lng * t.cosLat - t.minX) * t.scale,
    y: t.offsetY + (t.maxY - point.lat) * t.scale
  };
}

/** Inverse projection from schematic viewport pixel coordinates back to WGS-84. */
export function unprojectViewportToPoint(
  x: number,
  y: number,
  bounds: MapBounds,
  width: number,
  height: number,
  padding = 48
): GeoPoint {
  const t = getFitTransform(bounds, width, height, padding);
  const lng = ((x - t.offsetX) / t.scale + t.minX) / t.cosLat;
  const lat = t.maxY - (y - t.offsetY) / t.scale;
  return {
    lat: Number(clamp(lat, -90, 90).toFixed(6)),
    lng: Number(clamp(lng, -180, 180).toFixed(6))
  };
}

/** Project a WGS-84 point into normalized [0, 100] percentages inside an image bounds box. */
export function projectPointOnBoundsPercent(
  point: GeoPoint,
  bounds: MapBounds
): { leftPct: number; topPct: number } {
  const safe = isValidBounds(bounds) ? bounds : DEFAULT_FALLBACK_BOUNDS;
  const leftPct = ((point.lng - safe.west) / (safe.east - safe.west)) * 100;
  const topPct = ((safe.north - point.lat) / (safe.north - safe.south)) * 100;
  return { leftPct, topPct };
}

/** Inverse project a [0, 100] percentage click inside a hand-drawn map overlay to WGS-84. */
export function unprojectPercentToPoint(
  xPct: number,
  yPct: number,
  bounds: MapBounds
): GeoPoint {
  const safe = isValidBounds(bounds) ? bounds : DEFAULT_FALLBACK_BOUNDS;
  const lng = safe.west + (clamp(xPct, 0, 100) / 100) * (safe.east - safe.west);
  const lat = safe.north - (clamp(yPct, 0, 100) / 100) * (safe.north - safe.south);
  return {
    lat: Number(clamp(lat, -90, 90).toFixed(6)),
    lng: Number(clamp(lng, -180, 180).toFixed(6))
  };
}

/** Great-circle distance between two WGS-84 points in meters (Haversine formula). */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const NICE_DISTANCES_M = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];

/** Compute a readable schematic map scale bar from the current bounds and viewport size. */
export function buildScaleBar(
  bounds: MapBounds,
  width: number,
  height: number,
  padding = 48
): ScaleBarInfo {
  const safe = isValidBounds(bounds) ? bounds : DEFAULT_FALLBACK_BOUNDS;
  const midLat = (safe.north + safe.south) / 2;
  const pLeft = unprojectViewportToPoint(padding, height / 2, safe, width, height, padding);
  const pRight = unprojectViewportToPoint(width - padding, height / 2, safe, width, height, padding);
  const spanMeters = haversineMeters(
    { lat: midLat, lng: pLeft.lng },
    { lat: midLat, lng: pRight.lng }
  );
  const drawableW = Math.max(40, width - padding * 2);
  const metersPerPx = spanMeters / drawableW;
  const targetMeters = metersPerPx * 92;

  let chosen = NICE_DISTANCES_M[0];
  for (const d of NICE_DISTANCES_M) {
    if (d <= targetMeters * 1.4) {
      chosen = d;
    } else {
      break;
    }
  }
  const widthPx = Math.round(clamp(chosen / Math.max(1e-6, metersPerPx), 44, 130));
  const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
  return { label, widthPx };
}

/**
 * Build ordered day route polylines respecting optional day filter and allowed city places.
 */
export function buildDayRoutes(
  days: readonly GuideDay[],
  placesById: ReadonlyMap<string, Place>,
  filterDayNumber: number | null,
  allowedPlaceIds?: ReadonlySet<string>
): DayRoute[] {
  const targetDays =
    filterDayNumber === null
      ? [...days].sort((a, b) => a.dayNumber - b.dayNumber)
      : days.filter((d) => d.dayNumber === filterDayNumber);

  const routes: DayRoute[] = [];
  for (const day of targetDays) {
    const stops: RouteStop[] = [];
    let order = 1;
    for (const item of day.items) {
      if (!item.placeId) continue;
      if (allowedPlaceIds && !allowedPlaceIds.has(item.placeId)) continue;
      const place = placesById.get(item.placeId);
      if (!place) continue;
      // Avoid zero-length self loops if consecutive items share the exact same place.
      const prev = stops[stops.length - 1];
      if (prev && prev.place.id === place.id) continue;
      stops.push({
        place,
        order,
        itemId: item.id,
        itemTitle: item.title,
        timeSlot: item.timeSlot
      });
      order += 1;
    }
    if (stops.length > 0) {
      routes.push({
        dayNumber: day.dayNumber,
        date: day.date,
        title: day.title,
        stops
      });
    }
  }
  return routes;
}

/**
 * Resolve which hand-drawn map applies for the current selection.
 * Prefers the active city's hand-drawn map; falls back to trip-level map only when viewing all cities
 * or when no city-specific map is attached (and marks scope clearly).
 */
export function resolveActiveHandDrawnMap(
  trip: TripArchive,
  activeCityId: string | null
): ResolvedHandDrawnMap | null {
  if (activeCityId && trip.guide.cities?.length) {
    const city = trip.guide.cities.find((c) => c.id === activeCityId);
    if (city?.handDrawnMap) {
      return {
        config: city.handDrawnMap,
        scope: 'city',
        cityId: city.id,
        cityName: city.name
      };
    }
    return null;
  }

  if (trip.meta.handDrawnMap) {
    return {
      config: trip.meta.handDrawnMap,
      scope: 'trip'
    };
  }
  return null;
}

/** Map PlaceCategory to semantic theme CSS variables for consistent multi-theme styling. */
export function getCategoryColorVar(category: PlaceCategory): string {
  switch (category) {
    case 'hotel':
      return 'var(--tg-status-info)';
    case 'transit':
      return 'var(--tg-accent-primary)';
    case 'restaurant':
    case 'cafe':
      return 'var(--tg-accent-secondary)';
    case 'museum':
    case 'attraction':
      return 'var(--tg-map-pin)';
    case 'shop':
      return 'var(--tg-status-warning)';
    case 'neighborhood':
      return 'var(--tg-status-success)';
    case 'other':
    default:
      return 'var(--tg-text-secondary)';
  }
}

/** Minimal single-stroke SVG inner paths for category-differentiated map pins. */
export function getCategoryIconPaths(category: PlaceCategory): string {
  switch (category) {
    case 'hotel':
      return '<path d="M4 17V8m0 5h16v4m0-4a3 3 0 0 0-3-3h-6v3"/><circle cx="7.5" cy="10.5" r="1.4" fill="currentColor" stroke="none"/>';
    case 'transit':
      return '<rect x="6" y="4" width="12" height="12" rx="2.5"/><path d="M6 11h12M9 19l1.5-3M15 19l-1.5-3"/><circle cx="9.2" cy="13.5" r="1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="13.5" r="1" fill="currentColor" stroke="none"/>';
    case 'restaurant':
      return '<path d="M7 4v7a2 2 0 0 0 4 0V4M9 4v16M16 4v16M16 4c2.2 0 3 2.5 3 5s-.8 3.5-3 3.5"/>';
    case 'cafe':
      return '<path d="M5 9h11v5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14V9zm11 1h2a2.2 2.2 0 0 1 0 4.4h-2"/><path d="M8.5 5.5c0 1 .7 1.2.7 2M12.5 5.5c0 1 .7 1.2.7 2"/>';
    case 'museum':
      return '<path d="M3 10h18L12 4 3 10zm2 0v7m4.5-7v7m5-7v7m4.5-7v7M3 19h18"/>';
    case 'attraction':
      return '<path d="M12 3.5l2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z"/>';
    case 'shop':
      return '<path d="M5 9h14l-1.1 10.5H6.1L5 9z"/><path d="M9 9V7a3 3 0 0 1 6 0v2"/>';
    case 'neighborhood':
      return '<circle cx="12" cy="12" r="8"/><polygon points="15 9 13 13 9 15 11 11 15 9"/>';
    case 'other':
    default:
      return '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>';
  }
}

/** Category legend entries ordered for spatial readability. */
export const MAP_LEGEND_CATEGORIES: readonly PlaceCategory[] = [
  'attraction',
  'museum',
  'restaurant',
  'cafe',
  'hotel',
  'transit',
  'neighborhood',
  'shop',
  'other'
];

export type PinLabelPlacement = 'bottom' | 'top' | 'right' | 'left';

export interface SpreadPointInput {
  id: string;
  x: number;
  y: number;
}

export interface SpreadPointResult {
  id: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  offsetDistance: number;
}

export interface LayoutRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LabelPlacementInput {
  id: string;
  name: string;
  x: number;
  y: number;
  priority: number;
  alwaysShow?: boolean;
}

export interface LabelPlacementResult {
  showLabel: boolean;
  placement: PinLabelPlacement;
}

/**
 * Deterministically separate overlapping projected pins so every venue remains visible and clickable.
 * Preserves true anchor coordinates so callers can draw subtle leader lines when offsetDistance > 4.
 */
export function spreadOverlappingPoints(
  points: readonly SpreadPointInput[],
  options: {
    minSpacingPx?: number;
    boundsWidth?: number;
    boundsHeight?: number;
    edgePadding?: number;
    iterations?: number;
  } = {}
): SpreadPointResult[] {
  const minSpacing = options.minSpacingPx ?? 42;
  const edgePad = options.edgePadding ?? 24;
  const maxIter = options.iterations ?? 16;
  const hasWidth = typeof options.boundsWidth === 'number' && options.boundsWidth > edgePad * 2;
  const hasHeight = typeof options.boundsHeight === 'number' && options.boundsHeight > edgePad * 2;

  const nodes = points.map((p, index) => ({
    id: p.id,
    anchorX: p.x,
    anchorY: p.y,
    x: p.x,
    y: p.y,
    index
  }));

  if (nodes.length > 1) {
    for (let iter = 0; iter < maxIter; iter += 1) {
      let moved = false;
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i];
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          if (dist >= minSpacing) continue;

          if (dist < 0.01) {
            // Deterministic fan angle for coincident coordinates.
            const angle = ((a.index + b.index) * 2.39996) % (Math.PI * 2);
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            dist = 1;
          } else {
            dx /= dist;
            dy /= dist;
          }

          const push = (minSpacing - dist) / 2 + 0.5;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
          moved = true;
        }
      }

      if (hasWidth || hasHeight) {
        for (const n of nodes) {
          if (hasWidth) {
            n.x = clamp(n.x, edgePad, options.boundsWidth! - edgePad);
          }
          if (hasHeight) {
            n.y = clamp(n.y, edgePad + 14, options.boundsHeight! - edgePad);
          }
        }
      }

      if (!moved) break;
    }
  }

  return nodes.map((n) => ({
    id: n.id,
    x: Number(n.x.toFixed(2)),
    y: Number(n.y.toFixed(2)),
    anchorX: Number(n.anchorX.toFixed(2)),
    anchorY: Number(n.anchorY.toFixed(2)),
    offsetDistance: Number(Math.hypot(n.x - n.anchorX, n.y - n.anchorY).toFixed(2))
  }));
}

export interface ObstaclePointInput {
  x: number;
  y: number;
}

/**
 * Deterministically nudge secondary markers (e.g. geolocated freeform journal pins)
 * away from fixed primary place pin centers and from each other so primary pins and
 * badges are never occluded.
 */
export function separateSecondaryPoints(
  points: readonly SpreadPointInput[],
  obstacles: readonly ObstaclePointInput[],
  options: {
    minObstacleDistancePx?: number;
    minPeerDistancePx?: number;
    boundsWidth?: number;
    boundsHeight?: number;
    edgePadding?: number;
    iterations?: number;
  } = {}
): SpreadPointResult[] {
  const minObstacleDist = options.minObstacleDistancePx ?? 44;
  const minPeerDist = options.minPeerDistancePx ?? 32;
  const edgePad = options.edgePadding ?? 24;
  const maxIter = options.iterations ?? 24;
  const hasWidth = typeof options.boundsWidth === 'number' && options.boundsWidth > edgePad * 2;
  const hasHeight = typeof options.boundsHeight === 'number' && options.boundsHeight > edgePad * 2;

  const nodes = points.map((p, index) => ({
    id: p.id,
    anchorX: p.x,
    anchorY: p.y,
    x: p.x,
    y: p.y,
    index
  }));

  if (nodes.length > 0 && (obstacles.length > 0 || nodes.length > 1)) {
    for (let iter = 0; iter < maxIter; iter += 1) {
      let moved = false;

      // Push secondary points strictly away from fixed primary obstacles.
      for (const n of nodes) {
        for (const obs of obstacles) {
          let dx = n.x - obs.x;
          let dy = n.y - obs.y;
          let dist = Math.hypot(dx, dy);
          if (dist >= minObstacleDist) continue;

          if (dist < 0.01) {
            const angle = ((n.index + 1) * 2.39996) % (Math.PI * 2);
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            dist = 1;
          } else {
            dx /= dist;
            dy /= dist;
          }

          const push = minObstacleDist - dist + 0.5;
          n.x += dx * push;
          n.y += dy * push;
          moved = true;
        }
      }

      // Separate secondary points from one another.
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i];
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          if (dist >= minPeerDist) continue;

          if (dist < 0.01) {
            const angle = ((a.index + b.index + 1) * 2.39996) % (Math.PI * 2);
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            dist = 1;
          } else {
            dx /= dist;
            dy /= dist;
          }

          const push = (minPeerDist - dist) / 2 + 0.5;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
          moved = true;
        }
      }

      if (hasWidth || hasHeight) {
        for (const n of nodes) {
          if (hasWidth) {
            n.x = clamp(n.x, edgePad, options.boundsWidth! - edgePad);
          }
          if (hasHeight) {
            n.y = clamp(n.y, edgePad, options.boundsHeight! - edgePad);
          }
        }
      }

      if (!moved) break;
    }
  }

  return nodes.map((n) => ({
    id: n.id,
    x: Number(n.x.toFixed(2)),
    y: Number(n.y.toFixed(2)),
    anchorX: Number(n.anchorX.toFixed(2)),
    anchorY: Number(n.anchorY.toFixed(2)),
    offsetDistance: Number(Math.hypot(n.x - n.anchorX, n.y - n.anchorY).toFixed(2))
  }));
}

function rectsOverlap(a: LayoutRect, b: LayoutRect, margin = 3): boolean {
  return (
    a.left - margin < b.right &&
    a.right + margin > b.left &&
    a.top - margin < b.bottom &&
    a.bottom + margin > b.top
  );
}

function estimateLabelWidth(text: string): number {
  let width = 18; // horizontal pill padding + border
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x2e7f ? 11.2 : 6.4;
  }
  return Math.min(144, Math.max(46, Math.round(width)));
}

function buildLabelRect(
  x: number,
  y: number,
  w: number,
  h: number,
  placement: PinLabelPlacement
): LayoutRect {
  switch (placement) {
    case 'bottom':
      return { left: x - w / 2, top: y + 8, right: x + w / 2, bottom: y + 8 + h };
    case 'top':
      return { left: x - w / 2, top: y - 42 - h, right: x + w / 2, bottom: y - 42 };
    case 'right':
      return { left: x + 22, top: y - 17 - h / 2, right: x + 22 + w, bottom: y - 17 + h / 2 };
    case 'left':
      return { left: x - 22 - w, top: y - 17 - h / 2, right: x - 22, bottom: y - 17 + h / 2 };
  }
}

/**
 * Compute collision-free pin label placements.
 * On narrow viewports (< narrowBreakpointPx), only the active/selected pin shows its label
 * so adjacent icons, order badges, and labels never collide.
 */
export function computeLabelPlacements(
  items: readonly LabelPlacementInput[],
  options: {
    viewportWidth: number;
    viewportHeight: number;
    narrowBreakpointPx?: number;
    maxAllLabelsCount?: number;
    exclusionRects?: readonly LayoutRect[];
  }
): Map<string, LabelPlacementResult> {
  const {
    viewportWidth,
    viewportHeight,
    narrowBreakpointPx = 520,
    maxAllLabelsCount = 10,
    exclusionRects = []
  } = options;

  const result = new Map<string, LabelPlacementResult>();
  const isNarrow = viewportWidth < narrowBreakpointPx;
  const allowSecondaryLabels = !isNarrow && items.length <= maxAllLabelsCount;
  const labelHeight = 22;

  const pinBoxes: Array<{ id: string; rect: LayoutRect }> = items.map((item) => ({
    id: item.id,
    rect: {
      left: item.x - 19,
      top: item.y - 40,
      right: item.x + 19,
      bottom: item.y + 4
    }
  }));

  const occupied: LayoutRect[] = [...exclusionRects];
  const sorted = [...items].sort((a, b) => b.priority - a.priority);
  const candidateOrder: PinLabelPlacement[] = ['bottom', 'top', 'right', 'left'];

  for (const item of sorted) {
    if (!item.alwaysShow && !allowSecondaryLabels) {
      result.set(item.id, { showLabel: false, placement: 'bottom' });
      continue;
    }

    const w = estimateLabelWidth(item.name);
    let chosen: PinLabelPlacement | null = null;
    let bestRect: LayoutRect | null = null;
    let bestScore = Infinity;

    for (const placement of candidateOrder) {
      const rect = buildLabelRect(item.x, item.y, w, labelHeight, placement);
      const outOfBounds =
        rect.left < 8 ||
        rect.right > viewportWidth - 8 ||
        rect.top < 8 ||
        rect.bottom > viewportHeight - 8;

      let collisions = 0;
      for (const pin of pinBoxes) {
        if (pin.id === item.id) continue;
        if (rectsOverlap(rect, pin.rect, 2)) collisions += 2;
      }
      for (const occ of occupied) {
        if (rectsOverlap(rect, occ, 3)) collisions += 2;
      }

      if (!outOfBounds && collisions === 0) {
        chosen = placement;
        bestRect = rect;
        break;
      }

      const score = collisions + (outOfBounds ? 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestRect = rect;
        if (item.alwaysShow) {
          chosen = placement;
        }
      }
    }

    if (chosen && bestRect) {
      result.set(item.id, { showLabel: true, placement: chosen });
      occupied.push(bestRect);
    } else if (item.alwaysShow) {
      const fallback: PinLabelPlacement = item.y > viewportHeight - 58 ? 'top' : 'bottom';
      result.set(item.id, { showLabel: true, placement: fallback });
      occupied.push(buildLabelRect(item.x, item.y, w, labelHeight, fallback));
    } else {
      result.set(item.id, { showLabel: false, placement: 'bottom' });
    }
  }

  return result;
}
