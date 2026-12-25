import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  IconArrowRight,
  IconClose,
  IconCrosshair,
  IconDownload,
  IconFeather,
  IconFitBounds,
  IconImage,
  IconMap,
  IconMapPin,
  IconWifiOff
} from '../components/common/Icons.tsx';
import { CityFilterBar } from '../components/guide/CityFilterBar.tsx';
import { AddPinModal } from '../components/map/AddPinModal.tsx';
import { HandDrawnMapModal } from '../components/map/HandDrawnMapModal.tsx';
import { HandDrawnMapView } from '../components/map/HandDrawnMapView.tsx';
import { KmlModal } from '../components/map/KmlModal.tsx';
import { LeafletMap } from '../components/map/LeafletMap.tsx';
import type { TileFallbackReason } from '../components/map/LeafletMap.tsx';
import { PinSummaryCard } from '../components/map/PinSummaryCard.tsx';
import { SchematicMap } from '../components/map/SchematicMap.tsx';
import type { TripStorage } from '../storage/index.ts';
import type {
  DayScheduleItem,
  GeoPoint,
  HandDrawnMapConfig,
  Place,
  ThemeColorOverrides,
  ThemeId,
  TripArchive
} from '../types/index.ts';
import {
  MAP_LEGEND_CATEGORIES,
  PLACE_CATEGORY_LABELS,
  buildDayRoutes,
  formatJournalTimestamp,
  getCategoryColorVar,
  getCategoryIconPaths,
  resolveActiveHandDrawnMap
} from '../utils/index.ts';

export type MapViewMode = 'tiles' | 'schematic' | 'handdrawn';

export interface MapPageProps {
  trip: TripArchive;
  storage: TripStorage;
  effectiveThemeId: ThemeId;
  effectiveThemeOverride?: ThemeColorOverrides;
  activeCityId: string | null;
  focusPlaceId: string | null;
  onClearFocusPlace: () => void;
  onSelectCity: (cityId: string | null) => void;
  onOpenPlaceDetail: (placeId: string) => void;
  onOpenPlaceJournal?: (placeId: string) => void;
  onOpenNoteEntry?: (entryId: string) => void;
  onAddPlace: (
    place: Place,
    dayNumber: number | null,
    scheduleItem?: DayScheduleItem
  ) => Promise<void>;
  onImportKmlPlaces: (
    places: Place[],
    options: { dayNumber: number | null; cityId: string | null }
  ) => Promise<void>;
  onSaveHandDrawnMap: (
    target: 'trip' | string,
    config: HandDrawnMapConfig | null
  ) => Promise<void>;
  onToast: (message: string) => void;
}

export function MapPage({
  trip,
  storage,
  effectiveThemeId,
  effectiveThemeOverride,
  activeCityId,
  focusPlaceId,
  onClearFocusPlace,
  onSelectCity,
  onOpenPlaceDetail,
  onOpenPlaceJournal,
  onOpenNoteEntry,
  onAddPlace,
  onImportKmlPlaces,
  onSaveHandDrawnMap,
  onToast
}: MapPageProps) {
  const cities = trip.guide.cities ?? [];
  const hasMultiCity = cities.length > 1;

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [tileFallback, setTileFallback] = useState<TileFallbackReason | null>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : null
  );
  const [userViewMode, setUserViewMode] = useState<MapViewMode>('tiles');
  const [filterDayNumber, setFilterDayNumber] = useState<number | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [selectedNoteEntryId, setSelectedNoteEntryId] = useState<string | null>(null);
  const [leafletFocusPlaceId, setLeafletFocusPlaceId] = useState<string | null>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [addPinMode, setAddPinMode] = useState(false);
  const [pendingPinCoords, setPendingPinCoords] = useState<GeoPoint | null>(null);
  const [showKmlModal, setShowKmlModal] = useState(false);
  const [showHandDrawnModal, setShowHandDrawnModal] = useState(false);

  // Track browser online / offline events.
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      setTileFallback((prev) => (prev === 'offline' ? null : prev));
    }
    function handleOffline() {
      setIsOnline(false);
      setTileFallback('offline');
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const placesById = useMemo(
    () => new Map(trip.guide.places.map((p) => [p.id, p])),
    [trip.guide.places]
  );

  const cityById = useMemo(
    () => new Map(cities.map((c) => [c.id, c])),
    [cities]
  );

  // Resolve available hand-drawn map for the active scope (city override or trip default).
  const activeHandDrawn = useMemo(
    () => resolveActiveHandDrawnMap(trip, activeCityId),
    [trip, activeCityId]
  );

  // Compute effective display mode with graceful offline fallback.
  const effectiveViewMode: MapViewMode = useMemo(() => {
    if (userViewMode === 'handdrawn' && activeHandDrawn) return 'handdrawn';
    if (userViewMode === 'schematic') return 'schematic';
    if (!isOnline || tileFallback !== null) return 'schematic';
    return 'tiles';
  }, [userViewMode, activeHandDrawn, isOnline, tileFallback]);

  // Days visible under current city selection.
  const visibleDays = useMemo(() => {
    const sorted = [...trip.guide.days].sort((a, b) => a.dayNumber - b.dayNumber);
    if (!hasMultiCity || !activeCityId) return sorted;
    return sorted.filter((day) => {
      if (day.cityId === activeCityId) return true;
      return day.items.some((item) => {
        const place = item.placeId ? placesById.get(item.placeId) : undefined;
        return place?.cityId === activeCityId;
      });
    });
  }, [trip.guide.days, hasMultiCity, activeCityId, placesById]);

  // Keep day filter valid when city changes.
  useEffect(() => {
    if (
      filterDayNumber !== null &&
      !visibleDays.some((d) => d.dayNumber === filterDayNumber)
    ) {
      setFilterDayNumber(null);
    }
  }, [visibleDays, filterDayNumber]);

  // Places belonging to active city (before day filter).
  const cityPlaces = useMemo(() => {
    if (!hasMultiCity || !activeCityId) return trip.guide.places;
    const directMatches = trip.guide.places.filter((p) => p.cityId === activeCityId);
    if (directMatches.length > 0) return directMatches;
    // Fallback: include places referenced by days belonging to this city.
    const referencedIds = new Set<string>();
    for (const day of visibleDays) {
      for (const item of day.items) {
        if (item.placeId) referencedIds.add(item.placeId);
      }
    }
    return trip.guide.places.filter((p) => referencedIds.has(p.id));
  }, [trip.guide.places, hasMultiCity, activeCityId, visibleDays]);

  const cityPlaceIdSet = useMemo(() => new Set(cityPlaces.map((p) => p.id)), [cityPlaces]);

  // Build ordered routes for active day (or all days).
  const routes = useMemo(
    () => buildDayRoutes(visibleDays, placesById, filterDayNumber, cityPlaceIdSet),
    [visibleDays, placesById, filterDayNumber, cityPlaceIdSet]
  );

  // Places visible on map right now.
  const visiblePlaces = useMemo(() => {
    if (filterDayNumber === null) return cityPlaces;
    const ids = new Set<string>();
    for (const route of routes) {
      for (const stop of route.stops) {
        ids.add(stop.place.id);
      }
    }
    return cityPlaces.filter((p) => ids.has(p.id));
  }, [cityPlaces, filterDayNumber, routes]);

  // Route order number badge shown only when a single day is selected.
  const orderByPlaceId = useMemo(() => {
    const map = new Map<string, number>();
    if (filterDayNumber === null || routes.length !== 1) return map;
    for (const stop of routes[0].stops) {
      if (!map.has(stop.place.id)) {
        map.set(stop.place.id, stop.order);
      }
    }
    return map;
  }, [filterDayNumber, routes]);

  // Handle incoming focus request from StopDetailPage "在地图上定位".
  useEffect(() => {
    if (!focusPlaceId) return;
    const target = placesById.get(focusPlaceId);
    if (!target) {
      onClearFocusPlace();
      return;
    }

    if (hasMultiCity && activeCityId && target.cityId !== activeCityId) {
      onSelectCity(target.cityId ?? null);
      // Retain focusPlaceId until activeCityId switches so LeafletMap receives target city's places.
      return;
    }
    setFilterDayNumber(null);
    setSelectedPlaceId(focusPlaceId);
    setLeafletFocusPlaceId(focusPlaceId);
    setFocusTrigger((n) => n + 1);
    onClearFocusPlace();
  }, [focusPlaceId, placesById, hasMultiCity, activeCityId, onSelectCity, onClearFocusPlace]);

  // Aggregate journal note counts per place and geolocated freeform entries.
  const noteCountByPlaceId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of trip.journal.entries) {
      if (!entry.placeId) continue;
      counts.set(entry.placeId, (counts.get(entry.placeId) ?? 0) + 1);
    }
    return counts;
  }, [trip.journal.entries]);

  const freeformNoteEntries = useMemo(() => {
    return trip.journal.entries.filter((entry) => {
      if (entry.placeId || !entry.coordinates) return false;
      if (filterDayNumber !== null && entry.dayNumber !== filterDayNumber) return false;
      return true;
    });
  }, [trip.journal.entries, filterDayNumber]);

  const selectedNoteEntry = useMemo(() => {
    if (!selectedNoteEntryId) return null;
    return freeformNoteEntries.find((e) => e.id === selectedNoteEntryId) ?? null;
  }, [selectedNoteEntryId, freeformNoteEntries]);

  // Clear selected pin if it's filtered out.
  const selectedPlace = useMemo(() => {
    if (!selectedPlaceId) return null;
    return visiblePlaces.find((p) => p.id === selectedPlaceId) ?? null;
  }, [selectedPlaceId, visiblePlaces]);

  const selectedDayTitle = useMemo(() => {
    if (!selectedPlace) return undefined;
    if (filterDayNumber !== null) {
      const d = visibleDays.find((day) => day.dayNumber === filterDayNumber);
      return d ? `第 ${d.dayNumber} 天 · ${d.title}` : undefined;
    }
    const matchingDays = trip.guide.days
      .filter((d) => d.items.some((item) => item.placeId === selectedPlace.id))
      .map((d) => `D${d.dayNumber}`);
    return matchingDays.length > 0 ? `出现于 ${matchingDays.join(' / ')}` : '未排期地点';
  }, [selectedPlace, filterDayNumber, visibleDays, trip.guide.days]);

  const presentCategories = useMemo(() => {
    const present = new Set(visiblePlaces.map((p) => p.category));
    const list = MAP_LEGEND_CATEGORIES.filter((c) => present.has(c));
    return list.length > 0 ? list : (['attraction', 'restaurant', 'hotel', 'transit'] as const);
  }, [visiblePlaces]);

  const showAutoFallbackBanner =
    !addPinMode && effectiveViewMode === 'schematic' && userViewMode === 'tiles';

  const fallbackNoticeText = useMemo(() => {
    if (effectiveViewMode !== 'schematic') return null;
    // Avoid duplicating the notice when the banner above the map is already displayed.
    if (showAutoFallbackBanner) return null;
    if (userViewMode === 'schematic') return '手绘坐标简图视图';
    if (!isOnline || tileFallback === 'offline') {
      return '当前处于离线状态 · 已自动切换手绘坐标简图';
    }
    if (tileFallback === 'tile-error') {
      return '在线底图暂不可用 · 已自动切换手绘坐标简图';
    }
    return null;
  }, [effectiveViewMode, showAutoFallbackBanner, userViewMode, isOnline, tileFallback]);

  const handleTileFallback = useCallback((reason: TileFallbackReason) => {
    setTileFallback(reason);
  }, []);

  const handleSelectMode = useCallback((mode: MapViewMode) => {
    setUserViewMode(mode);
    if (mode === 'tiles' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      setTileFallback(null);
    }
  }, []);

  const handleMapClick = useCallback(
    (coords: GeoPoint) => {
      if (!addPinMode) return;
      setPendingPinCoords(coords);
    },
    [addPinMode]
  );

  const handleSaveNewPin = useCallback(
    async (place: Place, dayNumber: number | null, scheduleItem?: DayScheduleItem) => {
      await onAddPlace(place, dayNumber, scheduleItem);
      setSelectedPlaceId(place.id);
      setLeafletFocusPlaceId(place.id);
      setAddPinMode(false);
      setPendingPinCoords(null);
      setFocusTrigger((n) => n + 1);
    },
    [onAddPlace]
  );

  const activeCity = activeCityId ? cityById.get(activeCityId) : undefined;
  const handDrawnTargetScope: 'trip' | string = activeCity ? activeCity.id : 'trip';
  const handDrawnTargetLabel = activeCity ? activeCity.name : trip.meta.destination;

  return (
    <div className="tg-map-page" data-testid="map-page">
      {/* Compact editorial header */}
      <section className="tg-map-header">
        <div>
          <p className="tg-eyebrow">Illustrated Map &amp; Routes</p>
          <h1 className="tg-title" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <IconMap size={24} />
            风格化导览地图
          </h1>
          <p className="tg-meta-note">
            当前显示 {visiblePlaces.length} 个地点
            {filterDayNumber !== null ? ` · 第 ${filterDayNumber} 天路线` : ` · 共 ${trip.guide.days.length} 天行程`}
            {activeCity ? ` · ${activeCity.name}` : ''}
          </p>
        </div>

        <div className="tg-map-header-actions">
          <button
            type="button"
            className={`tg-btn tg-btn-sm${addPinMode ? ' tg-map-btn-active' : ' tg-btn-soft'}`}
            aria-pressed={addPinMode}
            onClick={() => {
              setAddPinMode((prev) => !prev);
              setPendingPinCoords(null);
            }}
            data-testid="map-add-pin-toggle"
          >
            <IconCrosshair size={15} />
            {addPinMode ? '退出贴点模式' : '点选贴新点'}
          </button>

          <button
            type="button"
            className="tg-btn tg-btn-sm"
            onClick={() => setShowHandDrawnModal(true)}
            data-testid="map-handdrawn-config-btn"
          >
            <IconImage size={15} />
            手绘底图
          </button>

          <button
            type="button"
            className="tg-btn tg-btn-sm"
            onClick={() => setShowKmlModal(true)}
            data-testid="map-kml-btn"
          >
            <IconDownload size={15} />
            KML 导入/导出
          </button>
        </div>
      </section>

      {/* Multi-city switcher (only shown when trip has 2+ cities) */}
      {hasMultiCity && (
        <CityFilterBar
          cities={cities}
          activeCityId={activeCityId}
          onSelectCity={(cityId) => {
            onSelectCity(cityId);
            setSelectedPlaceId(null);
            setLeafletFocusPlaceId(null);
            setFitTrigger((n) => n + 1);
          }}
        />
      )}

      {/* Day filter pills & view mode switcher */}
      <section className="tg-map-toolbar" aria-label="地图筛选与图层切换">
        <div className="tg-map-day-pills" role="group" aria-label="按天筛选路线">
          <button
            type="button"
            className="tg-map-pill"
            aria-pressed={filterDayNumber === null}
            onClick={() => {
              setFilterDayNumber(null);
              setLeafletFocusPlaceId(null);
              setFitTrigger((n) => n + 1);
            }}
            data-testid="map-day-filter-all"
          >
            全部天数
          </button>
          {visibleDays.map((day) => (
            <button
              key={day.dayNumber}
              type="button"
              className="tg-map-pill"
              aria-pressed={filterDayNumber === day.dayNumber}
              onClick={() => {
                setFilterDayNumber(day.dayNumber);
                setLeafletFocusPlaceId(null);
                setFitTrigger((n) => n + 1);
              }}
              data-testid={`map-day-filter-${day.dayNumber}`}
            >
              第 {day.dayNumber} 天
            </button>
          ))}
        </div>

        <div className="tg-map-segmented" role="group" aria-label="切换底图样式">
          <button
            type="button"
            className="tg-map-seg-btn"
            aria-pressed={effectiveViewMode === 'tiles'}
            onClick={() => handleSelectMode('tiles')}
            data-testid="map-mode-tiles"
          >
            底图
          </button>
          <button
            type="button"
            className="tg-map-seg-btn"
            aria-pressed={effectiveViewMode === 'schematic'}
            onClick={() => handleSelectMode('schematic')}
            data-testid="map-mode-schematic"
          >
            简图
          </button>
          {activeHandDrawn && (
            <button
              type="button"
              className="tg-map-seg-btn"
              aria-pressed={effectiveViewMode === 'handdrawn'}
              onClick={() => handleSelectMode('handdrawn')}
              data-testid="map-mode-handdrawn"
            >
              手绘底图
            </button>
          )}
        </div>
      </section>

      {/* Contextual notice banner */}
      {addPinMode && (
        <div className="tg-map-notice" role="status" data-testid="map-add-pin-banner">
          <span className="tg-map-notice-text">
            <IconCrosshair size={15} />
            <strong>点选贴新点已开启：</strong>点击下方地图任意位置即可放置新地点并填写信息。
          </span>
          <button
            type="button"
            className="tg-btn tg-btn-sm tg-btn-ghost"
            onClick={() => setAddPinMode(false)}
          >
            取消
          </button>
        </div>
      )}

      {showAutoFallbackBanner && (
        <div className="tg-map-notice tg-map-notice-subtle" role="status" data-testid="map-offline-banner">
          <span className="tg-map-notice-text">
            <IconWifiOff size={14} />
            <span>
              {tileFallback === 'offline' || !isOnline
                ? '当前离线或未缓存底图瓦片，已平滑切换为手绘风格坐标简图。'
                : '在线底图加载受阻，已自动切换为手绘风格坐标简图（不显示破损瓦片）。'}
            </span>
          </span>
          {isOnline && (
            <button
              type="button"
              className="tg-btn tg-btn-sm"
              onClick={() => handleSelectMode('tiles')}
              data-testid="map-retry-tiles-btn"
            >
              重试底图
            </button>
          )}
        </div>
      )}

      {/* Main framed map canvas (preserves upstream data-slot="map-mount" contract) */}
      <div
        className={`tg-map-frame${addPinMode ? ' tg-map-frame-addpin' : ''}`}
        data-slot="map-mount"
        data-map-mode={effectiveViewMode}
      >
        {effectiveViewMode === 'tiles' && (
          <>
            <LeafletMap
              places={visiblePlaces}
              routes={routes}
              orderByPlaceId={orderByPlaceId}
              noteCountByPlaceId={noteCountByPlaceId}
              freeformNoteEntries={freeformNoteEntries}
              selectedPlaceId={selectedPlaceId}
              selectedNoteEntryId={selectedNoteEntryId}
              focusPlaceId={leafletFocusPlaceId}
              focusTrigger={focusTrigger}
              fitTrigger={fitTrigger}
              themeId={effectiveThemeId}
              themeOverride={effectiveThemeOverride}
              activeCityId={activeCityId}
              addPinMode={addPinMode}
              onSelectPlace={(id) => {
                setSelectedNoteEntryId(null);
                setSelectedPlaceId(id);
              }}
              onSelectNoteEntry={(entryId) => {
                setSelectedPlaceId(null);
                setSelectedNoteEntryId(entryId);
              }}
              onMapClick={handleMapClick}
              onTileFallback={handleTileFallback}
            />
            <div className="tg-map-tint-overlay" aria-hidden="true" />
            <div className="tg-map-corner-controls">
              <button
                type="button"
                className="tg-map-float-btn"
                title="居中显示全部标点"
                aria-label="居中显示全部标点"
                onClick={() => {
                  setLeafletFocusPlaceId(null);
                  setFitTrigger((n) => n + 1);
                }}
                data-testid="map-fit-bounds-btn"
              >
                <IconFitBounds size={17} />
              </button>
            </div>
          </>
        )}

        {effectiveViewMode === 'schematic' && (
          <SchematicMap
            places={visiblePlaces}
            routes={routes}
            orderByPlaceId={orderByPlaceId}
            noteCountByPlaceId={noteCountByPlaceId}
            freeformNoteEntries={freeformNoteEntries}
            selectedPlaceId={selectedPlaceId}
            selectedNoteEntryId={selectedNoteEntryId}
            addPinMode={addPinMode}
            fallbackNotice={fallbackNoticeText}
            onSelectPlace={(id) => {
              setSelectedNoteEntryId(null);
              setSelectedPlaceId(id);
            }}
            onSelectNoteEntry={(entryId) => {
              setSelectedPlaceId(null);
              setSelectedNoteEntryId(entryId);
            }}
            onMapClick={handleMapClick}
          />
        )}

        {effectiveViewMode === 'handdrawn' && activeHandDrawn && (
          <HandDrawnMapView
            config={activeHandDrawn.config}
            scopeLabel={
              activeHandDrawn.scope === 'city'
                ? `${activeHandDrawn.cityName ?? ''}城市专属`
                : '整趟行程默认'
            }
            storage={storage}
            places={visiblePlaces}
            routes={routes}
            orderByPlaceId={orderByPlaceId}
            noteCountByPlaceId={noteCountByPlaceId}
            freeformNoteEntries={freeformNoteEntries}
            selectedPlaceId={selectedPlaceId}
            selectedNoteEntryId={selectedNoteEntryId}
            addPinMode={addPinMode}
            onSelectPlace={(id) => {
              setSelectedNoteEntryId(null);
              setSelectedPlaceId(id);
            }}
            onSelectNoteEntry={(entryId) => {
              setSelectedPlaceId(null);
              setSelectedNoteEntryId(entryId);
            }}
            onMapClick={handleMapClick}
          />
        )}
      </div>

      {/* Selected pin summary card */}
      {selectedPlace && (
        <PinSummaryCard
          place={selectedPlace}
          order={orderByPlaceId.get(selectedPlace.id)}
          dayTitle={selectedDayTitle}
          cityName={selectedPlace.cityId ? cityById.get(selectedPlace.cityId)?.name : undefined}
          noteCount={noteCountByPlaceId.get(selectedPlace.id) ?? 0}
          onOpenDetail={onOpenPlaceDetail}
          onOpenPlaceJournal={onOpenPlaceJournal}
          onClose={() => setSelectedPlaceId(null)}
        />
      )}

      {/* Selected geolocated freeform journal entry summary card */}
      {selectedNoteEntry && !selectedPlace && (
        <article
          className="tg-pin-summary"
          data-testid="map-note-summary-card"
          aria-label="自由随笔摘要"
        >
          <div className="tg-pin-summary-header">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="tg-stop-meta" style={{ marginBottom: 4 }}>
                <span className="tg-badge tg-badge-secondary">
                  <IconFeather size={11} />
                  {selectedNoteEntry.adHocPlaceName || '自由随笔'}
                </span>
                {selectedNoteEntry.dayNumber !== undefined && (
                  <span className="tg-badge tg-badge-mono">D{selectedNoteEntry.dayNumber}</span>
                )}
                <span className="tg-meta-note">
                  {formatJournalTimestamp(selectedNoteEntry.recordedAt)}
                </span>
              </div>
              <h2 className="tg-pin-summary-title">
                {selectedNoteEntry.title || selectedNoteEntry.adHocPlaceName || '旅途自由随笔'}
              </h2>
            </div>
            <button
              type="button"
              className="tg-icon-btn"
              onClick={() => setSelectedNoteEntryId(null)}
              aria-label="收起随笔摘要"
            >
              <IconClose size={17} />
            </button>
          </div>

          {selectedNoteEntry.text && (
            <p className="tg-stop-summary">{selectedNoteEntry.text}</p>
          )}

          {selectedNoteEntry.coordinates && (
            <div className="tg-stop-meta" style={{ marginBottom: 0 }}>
              <span className="tg-badge tg-badge-mono" style={{ fontSize: '0.68rem' }}>
                <IconMapPin size={11} />
                {selectedNoteEntry.coordinates.lat.toFixed(4)}, {selectedNoteEntry.coordinates.lng.toFixed(4)}
              </span>
            </div>
          )}

          {onOpenNoteEntry && (
            <div className="tg-pin-summary-actions">
              <button
                type="button"
                className="tg-btn tg-btn-primary tg-btn-sm"
                onClick={() => onOpenNoteEntry(selectedNoteEntry.id)}
                data-testid="map-note-open-journal-btn"
              >
                打开随手记查看
                <IconArrowRight size={15} />
              </button>
            </div>
          )}
        </article>
      )}

      {/* Category legend */}
      <div className="tg-map-legend" aria-label="图例说明">
        {presentCategories.map((cat) => (
          <span key={cat} className="tg-map-legend-item">
            <span
              className="tg-map-legend-dot"
              style={{ backgroundColor: getCategoryColorVar(cat) }}
              aria-hidden="true"
            />
            {PLACE_CATEGORY_LABELS[cat]}
          </span>
        ))}
        <span className="tg-map-legend-item" style={{ marginLeft: 'auto' }}>
          <span
            style={{
              display: 'inline-block',
              width: 18,
              borderTop: '2.5px dashed var(--tg-map-route)'
            }}
            aria-hidden="true"
          />
          日程路线连线
        </span>
      </div>

      {/* Compact place directory for rapid mobile/keyboard tapping */}
      <section aria-label="当前地图地点列表">
        <div className="tg-section-header" style={{ marginBottom: 8 }}>
          <h2 className="tg-section-title" style={{ fontSize: 'var(--tg-text-lg)' }}>
            标点清单（{visiblePlaces.length}）
          </h2>
        </div>
        {visiblePlaces.length === 0 ? (
          <div className="tg-empty-state">
            <p className="tg-subtitle">当前筛选条件下暂无带坐标的地点，可点击「点选贴新点」或切换「全部天数」。</p>
          </div>
        ) : (
          <div className="tg-map-place-list">
            {visiblePlaces.map((place) => {
              const isSelected = place.id === selectedPlaceId;
              const order = orderByPlaceId.get(place.id);
              const colorVar = getCategoryColorVar(place.category);
              const iconPaths = getCategoryIconPaths(place.category);
              return (
                <button
                  key={place.id}
                  type="button"
                  className={`tg-map-place-row${isSelected ? ' tg-map-place-row-active' : ''}`}
                  onClick={() => {
                    setSelectedPlaceId(place.id);
                    setLeafletFocusPlaceId(place.id);
                    setFocusTrigger((n) => n + 1);
                  }}
                  data-testid={`map-list-item-${place.id}`}
                >
                  <span
                    className="tg-map-place-row-icon"
                    style={{ backgroundColor: colorVar }}
                    aria-hidden="true"
                  >
                    <svg
                      width={16}
                      height={16}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      dangerouslySetInnerHTML={{ __html: iconPaths }}
                    />
                  </span>
                  <span className="tg-map-place-row-body">
                    <span className="tg-map-place-row-name">
                      {order !== undefined ? `${order}. ` : ''}
                      {place.name}
                    </span>
                    <span className="tg-map-place-row-meta">
                      {PLACE_CATEGORY_LABELS[place.category]}
                      {place.neighborhood ? ` · ${place.neighborhood}` : ''}
                      {(noteCountByPlaceId.get(place.id) ?? 0) > 0
                        ? ` · ${noteCountByPlaceId.get(place.id)} 条随手记`
                        : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Modals */}
      {pendingPinCoords && (
        <AddPinModal
          coordinates={pendingPinCoords}
          days={visibleDays.length > 0 ? visibleDays : trip.guide.days}
          cities={cities}
          defaultDayNumber={filterDayNumber}
          defaultCityId={activeCityId}
          onSave={handleSaveNewPin}
          onClose={() => setPendingPinCoords(null)}
        />
      )}

      {showKmlModal && (
        <KmlModal
          trip={trip}
          activeCityId={activeCityId}
          onImportPlaces={onImportKmlPlaces}
          onToast={onToast}
          onClose={() => setShowKmlModal(false)}
        />
      )}

      {showHandDrawnModal && (
        <HandDrawnMapModal
          tripId={trip.meta.id}
          storage={storage}
          targetScope={handDrawnTargetScope}
          targetLabel={handDrawnTargetLabel}
          cities={cities}
          places={activeCity ? cityPlaces : trip.guide.places}
          currentConfig={activeHandDrawn?.config ?? null}
          onSave={async (target, config) => {
            await onSaveHandDrawnMap(target, config);
            if (config) {
              setUserViewMode('handdrawn');
            } else if (userViewMode === 'handdrawn') {
              setUserViewMode('tiles');
            }
          }}
          onClose={() => setShowHandDrawnModal(false)}
        />
      )}
    </div>
  );
}
