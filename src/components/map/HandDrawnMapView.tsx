import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { GeoPoint, HandDrawnMapConfig, JournalEntry, Place } from '../../types/index.ts';
import type { DayRoute } from '../../utils/index.ts';
import {
  computeContainBox,
  parseMediaIdFromSrc,
  projectPointOnBoundsPercent,
  separateSecondaryPoints,
  spreadOverlappingPoints,
  unprojectPercentToPoint
} from '../../utils/index.ts';
import { IconImage } from '../common/Icons.tsx';
import { MapNotePinButton, MapPinButton } from './MapPinMarker.tsx';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface HandDrawnMapViewProps {
  config: HandDrawnMapConfig;
  scopeLabel: string;
  storage: TripStorage;
  places: readonly Place[];
  routes: readonly DayRoute[];
  orderByPlaceId: ReadonlyMap<string, number>;
  noteCountByPlaceId?: ReadonlyMap<string, number>;
  freeformNoteEntries?: readonly JournalEntry[];
  selectedPlaceId: string | null;
  selectedNoteEntryId?: string | null;
  addPinMode: boolean;
  onSelectPlace: (placeId: string) => void;
  onSelectNoteEntry?: (entryId: string) => void;
  onMapClick: (coords: GeoPoint) => void;
}

export function HandDrawnMapView({
  config,
  scopeLabel,
  storage,
  places,
  routes,
  orderByPlaceId,
  noteCountByPlaceId,
  freeformNoteEntries = [],
  selectedPlaceId,
  selectedNoteEntryId = null,
  addPinMode,
  onSelectPlace,
  onSelectNoteEntry,
  onMapClick
}: HandDrawnMapViewProps) {
  const outerStageRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const mediaId = parseMediaIdFromSrc(config.imageSrc);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    mediaId ? null : config.imageSrc
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(4 / 3);
  const [outerContentSize, setOuterContentSize] = useState<{ width: number; height: number } | null>(
    null
  );

  useIsomorphicLayoutEffect(() => {
    const el = outerStageRef.current;
    if (!el) return;
    const update = () => {
      const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
      const padX = style
        ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
        : 0;
      const padY = style
        ? (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
        : 0;
      const width = Math.max(0, el.clientWidth - padX);
      const height = Math.max(0, el.clientHeight - padY);
      if (width > 60 && height > 60) {
        setOuterContentSize({ width, height });
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fittedBox = useMemo(() => {
    if (!outerContentSize) return null;
    return computeContainBox(outerContentSize.width, outerContentSize.height, aspectRatio);
  }, [outerContentSize, aspectRatio]);

  const effectiveBox = useMemo(
    () => fittedBox ?? { width: 640, height: Math.round(640 / aspectRatio) },
    [fittedBox, aspectRatio]
  );

  useEffect(() => {
    setLoadFailed(false);
    if (!mediaId) {
      setResolvedUrl(config.imageSrc);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setResolvedUrl(null);

    async function load() {
      try {
        const record = await storage.getMedia(mediaId!);
        if (cancelled) return;
        if (!record || typeof URL.createObjectURL !== 'function') {
          setLoadFailed(true);
          return;
        }
        objectUrl = URL.createObjectURL(record.blob);
        setResolvedUrl(objectUrl);
      } catch {
        if (!cancelled) setLoadFailed(true);
      }
    }

    void load();

    return () => {
      cancelled = true;
      if (objectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [mediaId, config.imageSrc, storage]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setAspectRatio(img.naturalWidth / img.naturalHeight);
    }
  }, [resolvedUrl]);

  const projectedPlaces = useMemo(() => {
    const visible = places
      .map((place) => ({
        place,
        anchorPct: projectPointOnBoundsPercent(place.coordinates, config.bounds)
      }))
      .filter(
        ({ anchorPct }) =>
          anchorPct.leftPct >= -5 &&
          anchorPct.leftPct <= 105 &&
          anchorPct.topPct >= -5 &&
          anchorPct.topPct <= 105
      );

    const spread = spreadOverlappingPoints(
      visible.map(({ place, anchorPct }) => ({
        id: place.id,
        x: (anchorPct.leftPct / 100) * effectiveBox.width,
        y: (anchorPct.topPct / 100) * effectiveBox.height
      })),
      {
        minSpacingPx: 50,
        boundsWidth: effectiveBox.width,
        boundsHeight: effectiveBox.height,
        edgePadding: 24
      }
    );
    const spreadById = new Map(spread.map((s) => [s.id, s]));

    return visible.map(({ place, anchorPct }) => {
      const s = spreadById.get(place.id)!;
      return {
        place,
        anchorPct,
        pos: {
          leftPct: (s.x / Math.max(1, effectiveBox.width)) * 100,
          topPct: (s.y / Math.max(1, effectiveBox.height)) * 100
        },
        offsetDistance: s.offsetDistance
      };
    });
  }, [places, config.bounds, effectiveBox.width, effectiveBox.height]);

  const projectedNoteEntries = useMemo(() => {
    const visible = freeformNoteEntries
      .filter((e): e is JournalEntry & { coordinates: GeoPoint } => Boolean(e.coordinates))
      .map((entry) => ({
        entry,
        anchorPct: projectPointOnBoundsPercent(entry.coordinates, config.bounds)
      }))
      .filter(
        ({ anchorPct }) =>
          anchorPct.leftPct >= -5 &&
          anchorPct.leftPct <= 105 &&
          anchorPct.topPct >= -5 &&
          anchorPct.topPct <= 105
      );

    const obstacles = projectedPlaces.map(({ pos }) => ({
      x: (pos.leftPct / 100) * effectiveBox.width,
      y: (pos.topPct / 100) * effectiveBox.height - 17
    }));

    const separated = separateSecondaryPoints(
      visible.map(({ entry, anchorPct }) => ({
        id: entry.id,
        x: (anchorPct.leftPct / 100) * effectiveBox.width,
        y: (anchorPct.topPct / 100) * effectiveBox.height
      })),
      obstacles,
      {
        minObstacleDistancePx: 46,
        minPeerDistancePx: 32,
        boundsWidth: effectiveBox.width,
        boundsHeight: effectiveBox.height,
        edgePadding: 20
      }
    );
    const sepById = new Map(separated.map((s) => [s.id, s]));

    return visible.map(({ entry, anchorPct }) => {
      const s = sepById.get(entry.id)!;
      return {
        entry,
        anchorPct,
        pos: {
          leftPct: (s.x / Math.max(1, effectiveBox.width)) * 100,
          topPct: (s.y / Math.max(1, effectiveBox.height)) * 100
        },
        offsetDistance: s.offsetDistance
      };
    });
  }, [freeformNoteEntries, projectedPlaces, config.bounds, effectiveBox.width, effectiveBox.height]);

  const projectedRoutePaths = useMemo(
    () =>
      routes.map((route) => {
        const pts = route.stops.map((s) =>
          projectPointOnBoundsPercent(s.place.coordinates, config.bounds)
        );
        return { dayNumber: route.dayNumber, pts };
      }),
    [routes, config.bounds]
  );

  function handleStageClick(ev: MouseEvent<HTMLDivElement>) {
    if (!addPinMode || !innerRef.current) return;
    const rect = innerRef.current.getBoundingClientRect();
    const xPct = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const yPct = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    onMapClick(unprojectPercentToPoint(xPct, yPct, config.bounds));
  }

  return (
    <div className="tg-handdrawn-map" data-testid="handdrawn-map">
      <div className="tg-handdrawn-stage" ref={outerStageRef}>
        <div
          ref={innerRef}
          className="tg-handdrawn-inner"
          style={
            fittedBox
              ? { width: `${fittedBox.width}px`, height: `${fittedBox.height}px` }
              : { width: '100%', aspectRatio: String(aspectRatio) }
          }
          onClick={handleStageClick}
        >
          {loadFailed || !resolvedUrl ? (
            <div className="tg-media-fallback" role="img" aria-label={config.title ?? '手绘底图'}>
              <IconImage size={26} />
              <span>{loadFailed ? '手绘底图加载失败，请重新上传或切回坐标图' : '手绘底图载入中…'}</span>
            </div>
          ) : (
            <img
              ref={imgRef}
              src={resolvedUrl}
              alt={config.title ?? '手绘城市导览底图'}
              className="tg-handdrawn-img"
              style={{ opacity: config.opacity ?? 0.92 }}
              data-media-id={mediaId ?? undefined}
              onLoad={(ev) => {
                const img = ev.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setAspectRatio(img.naturalWidth / img.naturalHeight);
                }
              }}
              onError={() => setLoadFailed(true)}
            />
          )}

          {/* Projected day route lines */}
          <svg
            className="tg-handdrawn-overlay"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {projectedRoutePaths.map((route) => {
              if (route.pts.length < 2) return null;
              const d = route.pts
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.leftPct.toFixed(2)} ${p.topPct.toFixed(2)}`)
                .join(' ');
              return (
                <g key={`hd-route-${route.dayNumber}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--tg-bg-elevated)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    opacity="0.72"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--tg-map-route)"
                    strokeWidth="2.6"
                    strokeDasharray="7 6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    opacity="0.92"
                  />
                </g>
              );
            })}
            {projectedPlaces
              .filter((item) => item.offsetDistance > 4)
              .map(({ place, anchorPct, pos }) => (
                <line
                  key={`hd-leader-${place.id}`}
                  x1={anchorPct.leftPct}
                  y1={anchorPct.topPct}
                  x2={pos.leftPct}
                  y2={pos.topPct}
                  stroke="var(--tg-text-secondary)"
                  strokeWidth="1.3"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                  opacity="0.72"
                />
              ))}
            {projectedNoteEntries
              .filter((item) => item.offsetDistance > 4)
              .map(({ entry, anchorPct, pos }) => (
                <line
                  key={`hd-note-leader-${entry.id}`}
                  x1={anchorPct.leftPct}
                  y1={anchorPct.topPct}
                  x2={pos.leftPct}
                  y2={pos.topPct}
                  stroke="var(--tg-accent-primary)"
                  strokeWidth="1.1"
                  strokeDasharray="2 2.5"
                  vectorEffect="non-scaling-stroke"
                  opacity="0.52"
                />
              ))}
          </svg>

          {/* Interactive pins (with HTML/CSS anchor dots so circles never distort on non-square maps) */}
          <div className="tg-handdrawn-overlay">
            {projectedPlaces
              .filter((item) => item.offsetDistance > 4)
              .map(({ place, anchorPct }) => (
                <span
                  key={`hd-anchor-${place.id}`}
                  className="tg-handdrawn-anchor-dot"
                  data-testid={`handdrawn-anchor-dot-${place.id}`}
                  style={{
                    left: `${anchorPct.leftPct}%`,
                    top: `${anchorPct.topPct}%`
                  }}
                  aria-hidden="true"
                />
              ))}
            {projectedPlaces.map(({ place, pos }) => (
              <MapPinButton
                key={place.id}
                placeId={place.id}
                name={place.name}
                category={place.category}
                leftPct={pos.leftPct}
                topPct={pos.topPct}
                order={orderByPlaceId.get(place.id)}
                noteCount={noteCountByPlaceId?.get(place.id) ?? 0}
                isActive={place.id === selectedPlaceId}
                showLabel={place.id === selectedPlaceId}
                labelPlacement={pos.topPct > 84 ? 'top' : 'bottom'}
                onSelect={onSelectPlace}
              />
            ))}
            {projectedNoteEntries.map(({ entry, pos }) => (
              <MapNotePinButton
                key={entry.id}
                entryId={entry.id}
                label={entry.adHocPlaceName || entry.title || '自由随笔'}
                leftPct={pos.leftPct}
                topPct={pos.topPct}
                isActive={entry.id === selectedNoteEntryId}
                onSelect={(id) => onSelectNoteEntry?.(id)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="tg-handdrawn-meta">
        <span>
          <span className="tg-handdrawn-title">{config.title ?? '手绘导览底图'}</span> · {scopeLabel}
        </span>
        {config.attribution && <span>{config.attribution}</span>}
      </div>
    </div>
  );
}
