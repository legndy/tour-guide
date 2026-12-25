import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import type { GeoPoint, JournalEntry, Place, ThemeColorOverrides, ThemeId } from '../../types/index.ts';
import type { DayRoute } from '../../utils/index.ts';
import { separateSecondaryPoints, spreadOverlappingPoints } from '../../utils/index.ts';
import { buildLeafletNotePinHtml, buildLeafletPinHtml } from './MapPinMarker.tsx';

export type TileFallbackReason = 'offline' | 'tile-error';

export interface LeafletMapProps {
  places: readonly Place[];
  routes: readonly DayRoute[];
  orderByPlaceId: ReadonlyMap<string, number>;
  noteCountByPlaceId?: ReadonlyMap<string, number>;
  freeformNoteEntries?: readonly JournalEntry[];
  selectedPlaceId: string | null;
  selectedNoteEntryId?: string | null;
  focusPlaceId: string | null;
  focusTrigger: number;
  fitTrigger: number;
  themeId: ThemeId;
  themeOverride?: ThemeColorOverrides;
  activeCityId: string | null;
  addPinMode: boolean;
  onSelectPlace: (placeId: string) => void;
  onSelectNoteEntry?: (entryId: string) => void;
  onMapClick: (coords: GeoPoint) => void;
  onTileFallback: (reason: TileFallbackReason) => void;
}

const TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';
const TILE_ATTRIBUTION =
  'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a> &mdash; OpenStreetMap contributors';

function readCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export function LeafletMap({
  places,
  routes,
  orderByPlaceId,
  noteCountByPlaceId,
  freeformNoteEntries = [],
  selectedPlaceId,
  selectedNoteEntryId = null,
  focusPlaceId,
  focusTrigger,
  fitTrigger,
  themeId,
  themeOverride,
  activeCityId,
  addPinMode,
  onSelectPlace,
  onSelectNoteEntry,
  onMapClick,
  onTileFallback
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectPlace);
  const onSelectNoteRef = useRef(onSelectNoteEntry);
  const onMapClickRef = useRef(onMapClick);
  const onTileFallbackRef = useRef(onTileFallback);
  const addPinModeRef = useRef(addPinMode);
  const fallbackFiredRef = useRef(false);
  const tileWindowResetRef = useRef<(() => void) | null>(null);
  const pendingFocusRef = useRef<{ placeId: string; trigger: number } | null>(null);
  const lastAppliedFocusTriggerRef = useRef(0);
  const lastFitTriggerRef = useRef(fitTrigger);
  const [zoomVersion, setZoomVersion] = useState(0);
  const themeOverrideKey = themeOverride ? JSON.stringify(themeOverride) : '';

  useEffect(() => {
    onSelectRef.current = onSelectPlace;
  }, [onSelectPlace]);

  useEffect(() => {
    onSelectNoteRef.current = onSelectNoteEntry;
  }, [onSelectNoteEntry]);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  useEffect(() => {
    onTileFallbackRef.current = onTileFallback;
  }, [onTileFallback]);

  useEffect(() => {
    addPinModeRef.current = addPinMode;
  }, [addPinMode]);

  // Initialize Leaflet map once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    fallbackFiredRef.current = false;
    const initialCenter: L.LatLngExpression =
      places.length > 0 ? [places[0].coordinates.lat, places[0].coordinates.lng] : [41.898, 12.476];

    const map = L.map(el, {
      center: initialCenter,
      zoom: 14,
      zoomControl: false,
      attributionControl: true
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    let windowLoaded = 0;
    let windowErrors = 0;
    let consecutiveErrors = 0;
    let fallbackTimer: number | null = null;

    const triggerFallback = (reason: TileFallbackReason) => {
      if (fallbackFiredRef.current) return;
      fallbackFiredRef.current = true;
      onTileFallbackRef.current(reason);
    };

    const scheduleFallbackCheck = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      fallbackTimer = window.setTimeout(() => {
        if (windowLoaded === 0 && windowErrors > 0) {
          triggerFallback(
            typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'tile-error'
          );
        }
      }, 5500);
    };

    tileWindowResetRef.current = () => {
      windowLoaded = 0;
      windowErrors = 0;
      scheduleFallbackCheck();
    };

    const tileLayer = L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: TILE_ATTRIBUTION
    });

    tileLayer.on('tileload', () => {
      windowLoaded += 1;
      consecutiveErrors = 0;
    });

    tileLayer.on('tileerror', () => {
      windowErrors += 1;
      consecutiveErrors += 1;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        triggerFallback('offline');
        return;
      }
      if ((windowLoaded === 0 && windowErrors >= 3) || consecutiveErrors >= 4) {
        triggerFallback('tile-error');
      }
    });

    tileLayer.addTo(map);

    const routeLayer = L.layerGroup().addTo(map);
    const markerLayer = L.layerGroup().addTo(map);

    map.on('movestart', () => {
      windowLoaded = 0;
      windowErrors = 0;
    });

    map.on('moveend', () => {
      scheduleFallbackCheck();
    });

    map.on('zoomend', () => {
      setZoomVersion((v) => v + 1);
    });

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (!addPinModeRef.current) return;
      onMapClickRef.current({
        lat: Number(ev.latlng.lat.toFixed(6)),
        lng: Number(ev.latlng.lng.toFixed(6))
      });
    });

    mapRef.current = map;
    routeLayerRef.current = routeLayer;
    markerLayerRef.current = markerLayer;

    // Fit initial bounds promptly without animation flicker.
    if (places.length > 1) {
      const bounds = L.latLngBounds(places.map((p) => [p.coordinates.lat, p.coordinates.lng]));
      map.fitBounds(bounds, { padding: [46, 46], maxZoom: 16, animate: false });
    } else if (places.length === 1) {
      map.setView([places[0].coordinates.lat, places[0].coordinates.lng], 15, { animate: false });
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({ animate: false });
          })
        : null;
    resizeObserver?.observe(el);

    scheduleFallbackCheck();

    return () => {
      tileWindowResetRef.current = null;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      resizeObserver?.disconnect();
      // Guard against Leaflet 1.9's uncancelled _onZoomTransitionEnd timer firing after unmount.
      (map as unknown as { _animatingZoom?: boolean })._animatingZoom = false;
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      markerLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-draw day routes & stylized pins whenever data, selection, or theme changes.
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    const markerLayer = markerLayerRef.current;
    if (!map || !routeLayer || !markerLayer) return;

    routeLayer.clearLayers();
    markerLayer.clearLayers();

    const routeColor = readCssToken('--tg-map-route', '#B84A32');
    const casingColor = readCssToken('--tg-bg-elevated', '#FFFFFF');

    for (const route of routes) {
      if (route.stops.length < 2) continue;
      const latlngs: L.LatLngExpression[] = route.stops.map((s) => [
        s.place.coordinates.lat,
        s.place.coordinates.lng
      ]);

      // Paper-ring casing underneath for crisp contrast over tiles.
      L.polyline(latlngs, {
        color: casingColor,
        weight: 7,
        opacity: 0.78,
        lineJoin: 'round',
        lineCap: 'round',
        interactive: false
      }).addTo(routeLayer);

      L.polyline(latlngs, {
        color: routeColor,
        weight: 3.5,
        opacity: 0.92,
        dashArray: '8 7',
        lineJoin: 'round',
        lineCap: 'round',
        interactive: false
      }).addTo(routeLayer);
    }

    const anchorColor = readCssToken('--tg-text-secondary', '#5C4B3B');
    const projected = places.map((place) => {
      const pt = map.latLngToContainerPoint([place.coordinates.lat, place.coordinates.lng]);
      return { id: place.id, x: pt.x, y: pt.y };
    });
    const spread = spreadOverlappingPoints(projected, { minSpacingPx: 42 });
    const spreadById = new Map(spread.map((s) => [s.id, s]));

    for (const place of places) {
      const isActive = place.id === selectedPlaceId;
      const order = orderByPlaceId.get(place.id);
      const s = spreadById.get(place.id);
      const trueLatLng: L.LatLngExpression = [place.coordinates.lat, place.coordinates.lng];
      const displayLatLng: L.LatLngExpression =
        s && s.offsetDistance > 4 ? map.containerPointToLatLng([s.x, s.y]) : trueLatLng;

      if (s && s.offsetDistance > 4) {
        L.polyline([trueLatLng, displayLatLng], {
          color: anchorColor,
          weight: 1.4,
          dashArray: '3 3',
          opacity: 0.72,
          interactive: false
        }).addTo(markerLayer);
        L.circleMarker(trueLatLng, {
          radius: 3.2,
          color: anchorColor,
          weight: 1.4,
          fillColor: casingColor,
          fillOpacity: 1,
          interactive: false
        }).addTo(markerLayer);
      }

      const icon = L.divIcon({
        className: 'tg-leaflet-pin-wrapper',
        html: buildLeafletPinHtml({
          category: place.category,
          name: place.name,
          order,
          noteCount: noteCountByPlaceId?.get(place.id) ?? 0,
          isActive
        }),
        iconSize: [34, 34],
        iconAnchor: [17, 34]
      });

      const marker = L.marker(displayLatLng, {
        icon,
        zIndexOffset: isActive ? 600 : order ? 200 - order : 0,
        title: place.name,
        alt: place.name
      });

      marker.on('click', () => {
        onSelectRef.current(place.id);
      });
      marker.addTo(markerLayer);
    }

    // Subtle pins for geolocated freeform journal entries (nudged away from place pins & 44x44 touch area)
    const noteEntriesWithCoords = freeformNoteEntries.filter(
      (e): e is JournalEntry & { coordinates: GeoPoint } => Boolean(e.coordinates)
    );
    const noteProjected = noteEntriesWithCoords.map((entry) => {
      const pt = map.latLngToContainerPoint([entry.coordinates.lat, entry.coordinates.lng]);
      return { id: entry.id, x: pt.x, y: pt.y };
    });
    const placeObstacles = spread.map((s) => ({ x: s.x, y: s.y - 17 }));
    const noteSeparated = separateSecondaryPoints(noteProjected, placeObstacles, {
      minObstacleDistancePx: 46,
      minPeerDistancePx: 32
    });
    const noteSepById = new Map(noteSeparated.map((s) => [s.id, s]));
    const noteColor = readCssToken('--tg-accent-primary', '#B84A32');

    for (const entry of noteEntriesWithCoords) {
      const s = noteSepById.get(entry.id);
      const trueLatLng: L.LatLngExpression = [entry.coordinates.lat, entry.coordinates.lng];
      const displayLatLng: L.LatLngExpression =
        s && s.offsetDistance > 4 ? map.containerPointToLatLng([s.x, s.y]) : trueLatLng;

      if (s && s.offsetDistance > 4) {
        L.polyline([trueLatLng, displayLatLng], {
          color: noteColor,
          weight: 1.1,
          dashArray: '2 2.5',
          opacity: 0.52,
          interactive: false
        }).addTo(markerLayer);
        L.circleMarker(trueLatLng, {
          radius: 2.2,
          color: noteColor,
          weight: 1.1,
          fillColor: casingColor,
          fillOpacity: 1,
          opacity: 0.55,
          interactive: false
        }).addTo(markerLayer);
      }

      const isNoteActive = entry.id === selectedNoteEntryId;
      const label = entry.adHocPlaceName || entry.title || '自由随笔';
      const noteIcon = L.divIcon({
        className: 'tg-leaflet-pin-wrapper tg-leaflet-note-wrapper',
        html: buildLeafletNotePinHtml({ label, isActive: isNoteActive }),
        iconSize: [44, 44],
        iconAnchor: [22, 22]
      });
      const marker = L.marker(displayLatLng, {
        icon: noteIcon,
        zIndexOffset: isNoteActive ? 550 : -50,
        title: `自由随笔：${label}`,
        alt: `自由随笔：${label}`
      });
      marker.on('click', () => {
        onSelectNoteRef.current?.(entry.id);
      });
      marker.addTo(markerLayer);
    }
  }, [
    places,
    routes,
    orderByPlaceId,
    noteCountByPlaceId,
    freeformNoteEntries,
    selectedPlaceId,
    selectedNoteEntryId,
    themeId,
    themeOverrideKey,
    activeCityId,
    zoomVersion
  ]);

  // Reset tile-error tracking window when switching city so uncached cities degrade cleanly.
  useEffect(() => {
    tileWindowResetRef.current?.();
  }, [activeCityId]);

  // Fit bounds when city changes, day filter changes, or explicit fit-bounds button pressed.
  useEffect(() => {
    const isManualFit = fitTrigger !== lastFitTriggerRef.current;
    lastFitTriggerRef.current = fitTrigger;
    if (isManualFit) {
      pendingFocusRef.current = null;
    }

    const hasPendingTarget =
      !isManualFit &&
      Boolean(focusPlaceId) &&
      focusTrigger > 0 &&
      focusTrigger !== lastAppliedFocusTriggerRef.current &&
      places.some((p) => p.id === focusPlaceId);
    if (hasPendingTarget) return;

    const map = mapRef.current;
    if (!map || places.length === 0) return;
    if (places.length === 1) {
      map.setView([places[0].coordinates.lat, places[0].coordinates.lng], 15, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(places.map((p) => [p.coordinates.lat, p.coordinates.lng]));
    map.fitBounds(bounds, { padding: [46, 46], maxZoom: 16, animate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCityId, fitTrigger]);

  // Focus a specific place pin (e.g. from StopDetailPage "在地图上定位").
  // Retain the pending request across intermediate renders until `places` includes the target.
  useEffect(() => {
    if (!focusPlaceId) {
      pendingFocusRef.current = null;
      return;
    }
    if (focusTrigger !== lastAppliedFocusTriggerRef.current) {
      pendingFocusRef.current = { placeId: focusPlaceId, trigger: focusTrigger };
    }
    const pending = pendingFocusRef.current;
    if (!pending || !mapRef.current) return;
    const target = places.find((p) => p.id === pending.placeId);
    if (!target) return;
    pendingFocusRef.current = null;
    lastAppliedFocusTriggerRef.current = pending.trigger;
    mapRef.current.setView([target.coordinates.lat, target.coordinates.lng], Math.max(mapRef.current.getZoom(), 15), {
      animate: true
    });
  }, [focusPlaceId, focusTrigger, places, activeCityId]);

  return (
    <div
      className="tg-leaflet-host"
      ref={containerRef}
      data-testid="leaflet-map"
      aria-label="交互式旅行底图"
    />
  );
}
