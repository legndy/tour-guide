import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { GeoPoint, JournalEntry, Place } from '../../types/index.ts';
import type { DayRoute, LayoutRect } from '../../utils/index.ts';
import {
  buildScaleBar,
  computeBounds,
  computeLabelPlacements,
  formatLatitude,
  formatLongitude,
  projectPointToViewport,
  separateSecondaryPoints,
  spreadOverlappingPoints,
  unprojectViewportToPoint
} from '../../utils/index.ts';
import { IconWifiOff } from '../common/Icons.tsx';
import { MapNotePinButton, MapPinButton } from './MapPinMarker.tsx';

export interface SchematicMapProps {
  places: readonly Place[];
  routes: readonly DayRoute[];
  orderByPlaceId: ReadonlyMap<string, number>;
  noteCountByPlaceId?: ReadonlyMap<string, number>;
  freeformNoteEntries?: readonly JournalEntry[];
  selectedPlaceId: string | null;
  selectedNoteEntryId?: string | null;
  addPinMode: boolean;
  fallbackNotice?: string | null;
  onSelectPlace: (placeId: string) => void;
  onSelectNoteEntry?: (entryId: string) => void;
  onMapClick: (coords: GeoPoint) => void;
}

const DEFAULT_WIDTH = 760;
const DEFAULT_HEIGHT = 460;
const PADDING = 54;

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function SchematicMap({
  places,
  routes,
  orderByPlaceId,
  noteCountByPlaceId,
  freeformNoteEntries = [],
  selectedPlaceId,
  selectedNoteEntryId = null,
  addPinMode,
  fallbackNotice,
  onSelectPlace,
  onSelectNoteEntry,
  onMapClick
}: SchematicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT });

  useIsomorphicLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 60 && rect.height > 60) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bounds = useMemo(
    () => computeBounds(places.map((p) => p.coordinates), 0.28, 0.01),
    [places]
  );

  const scaleBar = useMemo(
    () => buildScaleBar(bounds, size.width, size.height, PADDING),
    [bounds, size.width, size.height]
  );

  const projectedPlaces = useMemo(() => {
    const raw = places.map((place) => {
      const anchor = projectPointToViewport(place.coordinates, bounds, size.width, size.height, PADDING);
      return { place, anchor };
    });
    const spread = spreadOverlappingPoints(
      raw.map((item) => ({ id: item.place.id, x: item.anchor.x, y: item.anchor.y })),
      {
        minSpacingPx: 44,
        boundsWidth: size.width,
        boundsHeight: size.height,
        edgePadding: 26
      }
    );
    const spreadById = new Map(spread.map((s) => [s.id, s]));
    return raw.map((item) => {
      const s = spreadById.get(item.place.id)!;
      return {
        place: item.place,
        anchor: item.anchor,
        pos: { x: s.x, y: s.y },
        offsetDistance: s.offsetDistance
      };
    });
  }, [places, bounds, size.width, size.height]);

  const projectedNoteEntries = useMemo(() => {
    const raw = freeformNoteEntries
      .filter((e): e is JournalEntry & { coordinates: GeoPoint } => Boolean(e.coordinates))
      .map((entry) => ({
        entry,
        anchor: projectPointToViewport(entry.coordinates, bounds, size.width, size.height, PADDING)
      }));
    const separated = separateSecondaryPoints(
      raw.map((item) => ({ id: item.entry.id, x: item.anchor.x, y: item.anchor.y })),
      projectedPlaces.map((item) => ({ x: item.pos.x, y: item.pos.y - 17 })),
      {
        minObstacleDistancePx: 46,
        minPeerDistancePx: 32,
        boundsWidth: size.width,
        boundsHeight: size.height,
        edgePadding: 24
      }
    );
    const sepById = new Map(separated.map((s) => [s.id, s]));
    return raw.map((item) => {
      const s = sepById.get(item.entry.id)!;
      return {
        entry: item.entry,
        anchor: item.anchor,
        pos: { x: s.x, y: s.y },
        offsetDistance: s.offsetDistance
      };
    });
  }, [freeformNoteEntries, projectedPlaces, bounds, size.width, size.height]);

  const labelPlacements = useMemo(() => {
    const exclusionRects: LayoutRect[] = [
      // Compass rose (top-right)
      { left: size.width - 74, top: 44, right: size.width - 8, bottom: 112 },
      // Scale bar (bottom-left)
      { left: 8, top: size.height - 52, right: 162, bottom: size.height - 8 }
    ];
    if (fallbackNotice) {
      exclusionRects.push({ left: Math.max(8, size.width - 240), top: 6, right: size.width - 6, bottom: 44 });
    }
    for (const note of projectedNoteEntries) {
      exclusionRects.push({
        left: note.pos.x - 16,
        top: note.pos.y - 16,
        right: note.pos.x + 16,
        bottom: note.pos.y + 16
      });
    }
    return computeLabelPlacements(
      projectedPlaces.map(({ place, pos }) => {
        const order = orderByPlaceId.get(place.id);
        const isSelected = place.id === selectedPlaceId;
        return {
          id: place.id,
          name: place.name,
          x: pos.x,
          y: pos.y,
          alwaysShow: isSelected,
          priority: isSelected ? 1000 : order !== undefined ? 500 - order : 100
        };
      }),
      {
        viewportWidth: size.width,
        viewportHeight: size.height,
        narrowBreakpointPx: 520,
        maxAllLabelsCount: 10,
        exclusionRects
      }
    );
  }, [projectedPlaces, projectedNoteEntries, orderByPlaceId, selectedPlaceId, size.width, size.height, fallbackNotice]);

  const projectedRoutes = useMemo(
    () =>
      routes.map((route) => {
        const pts = route.stops.map((stop) =>
          projectPointToViewport(stop.place.coordinates, bounds, size.width, size.height, PADDING)
        );
        return { dayNumber: route.dayNumber, pts };
      }),
    [routes, bounds, size.width, size.height]
  );

  // Subtle lat/lng graticule grid lines.
  const gridLines = useMemo(() => {
    const horizontal: number[] = [];
    const vertical: number[] = [];
    const steps = 4;
    for (let i = 1; i < steps; i += 1) {
      horizontal.push(Math.round((size.height / steps) * i));
      vertical.push(Math.round((size.width / steps) * i));
    }
    return { horizontal, vertical };
  }, [size.width, size.height]);

  function handleCanvasClick(ev: MouseEvent<HTMLDivElement>) {
    if (!addPinMode || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const coords = unprojectViewportToPoint(x, y, bounds, rect.width, rect.height, PADDING);
    onMapClick(coords);
  }

  return (
    <div
      ref={containerRef}
      className="tg-schematic-map"
      data-testid="schematic-map"
      onClick={handleCanvasClick}
      role="region"
      aria-label="手绘风格离线坐标简图"
    >
      <svg
        className="tg-schematic-svg"
        viewBox={`0 0 ${size.width} ${size.height}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <defs>
          <pattern id="tg-paper-dots" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="11" cy="11" r="0.85" fill="var(--tg-map-road)" opacity="0.55" />
          </pattern>
        </defs>

        {/* Subtle warm-paper dot texture */}
        <rect width={size.width} height={size.height} fill="url(#tg-paper-dots)" />

        {/* Graticule grid */}
        <g stroke="var(--tg-map-road)" strokeWidth="1" opacity="0.7">
          {gridLines.horizontal.map((y) => (
            <line key={`h-${y}`} x1={0} y1={y} x2={size.width} y2={y} />
          ))}
          {gridLines.vertical.map((x) => (
            <line key={`v-${x}`} x1={x} y1={0} x2={x} y2={size.height} />
          ))}
        </g>

        {/* Fine inner editorial frame */}
        <rect
          x="10"
          y="10"
          width={Math.max(10, size.width - 20)}
          height={Math.max(10, size.height - 20)}
          rx="10"
          fill="none"
          stroke="var(--tg-border-strong)"
          strokeWidth="1.2"
          opacity="0.55"
        />

        {/* Soft schematic contour arcs evocative of hand-drawn travel maps */}
        <g fill="none" stroke="var(--tg-map-water)" opacity="0.24" strokeLinecap="round">
          <path
            d={`M ${size.width * 0.08} ${size.height * 0.88} Q ${size.width * 0.34} ${size.height * 0.62}, ${size.width * 0.56} ${size.height * 0.72} T ${size.width * 0.96} ${size.height * 0.42}`}
            strokeWidth="18"
          />
          <path
            d={`M ${size.width * 0.04} ${size.height * 0.28} Q ${size.width * 0.28} ${size.height * 0.14}, ${size.width * 0.48} ${size.height * 0.22}`}
            strokeWidth="1.5"
            strokeDasharray="4 6"
          />
        </g>

        {/* Corner geographic labels (hidden on very narrow viewports so badges never overlap) */}
        {size.width >= 460 && (
          <g
            fill="var(--tg-text-muted)"
            fontFamily="var(--tg-font-mono)"
            fontSize="10"
            opacity="0.78"
          >
            <text x="18" y="26">
              {formatLatitude(bounds.north)}, {formatLongitude(bounds.west)}
            </text>
            <text x={size.width - 18} y={size.height - 18} textAnchor="end">
              {formatLatitude(bounds.south)}, {formatLongitude(bounds.east)}
            </text>
          </g>
        )}

        {/* Day route polylines with paper casing */}
        {projectedRoutes.map((route) => {
          if (route.pts.length < 2) return null;
          const pathData = route.pts
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
            .join(' ');
          return (
            <g key={`route-${route.dayNumber}`}>
              <path
                d={pathData}
                fill="none"
                stroke="var(--tg-bg-elevated)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.82"
              />
              <path
                d={pathData}
                fill="none"
                stroke="var(--tg-map-route)"
                strokeWidth="3"
                strokeDasharray="8 7"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.92"
              />
            </g>
          );
        })}

        {/* Subtle leader lines for close pins nudged apart for readability */}
        <g aria-hidden="true">
          {projectedPlaces
            .filter((item) => item.offsetDistance > 4)
            .map(({ place, anchor, pos }) => (
              <g key={`leader-${place.id}`}>
                <line
                  x1={anchor.x}
                  y1={anchor.y}
                  x2={pos.x}
                  y2={pos.y}
                  stroke="var(--tg-text-secondary)"
                  strokeWidth="1.2"
                  strokeDasharray="2.5 2.5"
                  opacity="0.72"
                />
                <circle
                  cx={anchor.x}
                  cy={anchor.y}
                  r="3"
                  fill="var(--tg-bg-elevated)"
                  stroke="var(--tg-text-secondary)"
                  strokeWidth="1.4"
                />
              </g>
            ))}
          {projectedNoteEntries
            .filter((item) => item.offsetDistance > 4)
            .map(({ entry, anchor, pos }) => (
              <g key={`note-leader-${entry.id}`} opacity="0.52">
                <line
                  x1={anchor.x}
                  y1={anchor.y}
                  x2={pos.x}
                  y2={pos.y}
                  stroke="var(--tg-accent-primary)"
                  strokeWidth="1"
                  strokeDasharray="2 2.5"
                />
                <circle
                  cx={anchor.x}
                  cy={anchor.y}
                  r="2.2"
                  fill="var(--tg-bg-elevated)"
                  stroke="var(--tg-accent-primary)"
                  strokeWidth="1.1"
                />
              </g>
            ))}
        </g>

        {/* Classic compass rose */}
        <g transform={`translate(${size.width - 42}, 78)`}>
          <circle
            cx="0"
            cy="0"
            r="20"
            fill="var(--tg-bg-surface)"
            fillOpacity="0.82"
            stroke="var(--tg-border-strong)"
            strokeWidth="1.2"
          />
          <polygon points="0,-14 4,0 0,-3.5 -4,0" fill="var(--tg-accent-primary)" />
          <polygon points="0,14 4,0 0,3.5 -4,0" fill="var(--tg-text-muted)" opacity="0.7" />
          <text
            x="0"
            y="-23"
            textAnchor="middle"
            fontFamily="var(--tg-font-display)"
            fontSize="10"
            fontWeight="700"
            fill="var(--tg-text-primary)"
          >
            N
          </text>
        </g>
      </svg>

      {/* Interactive crisp pins layer */}
      <div className="tg-schematic-pins">
        {projectedPlaces.map(({ place, pos }) => {
          const placementInfo = labelPlacements.get(place.id) ?? {
            showLabel: place.id === selectedPlaceId,
            placement: 'bottom' as const
          };
          return (
            <MapPinButton
              key={place.id}
              placeId={place.id}
              name={place.name}
              category={place.category}
              leftPx={pos.x}
              topPx={pos.y}
              order={orderByPlaceId.get(place.id)}
              noteCount={noteCountByPlaceId?.get(place.id) ?? 0}
              isActive={place.id === selectedPlaceId}
              showLabel={placementInfo.showLabel}
              labelPlacement={placementInfo.placement}
              onSelect={onSelectPlace}
            />
          );
        })}
        {projectedNoteEntries.map(({ entry, pos }) => (
          <MapNotePinButton
            key={entry.id}
            entryId={entry.id}
            label={entry.adHocPlaceName || entry.title || '自由随笔'}
            leftPx={pos.x}
            topPx={pos.y}
            isActive={entry.id === selectedNoteEntryId}
            onSelect={(id) => onSelectNoteEntry?.(id)}
          />
        ))}
      </div>

      {/* Fallback status pill */}
      {fallbackNotice && (
        <div className="tg-schematic-badge" data-testid="schematic-fallback-badge">
          <IconWifiOff size={13} />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {/* Scale bar */}
      <div className="tg-schematic-scale" aria-label={`比例尺 ${scaleBar.label}`}>
        <span>{scaleBar.label}</span>
        <div className="tg-schematic-scale-bar" style={{ width: `${scaleBar.widthPx}px` }} />
      </div>
    </div>
  );
}
