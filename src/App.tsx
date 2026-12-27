import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './components/common/Modal.tsx';
import { Toast } from './components/common/Toast.tsx';
import { AppShell } from './components/layout/AppShell.tsx';
import type { AppTab } from './components/layout/types.ts';
import { JournalEntryEditor } from './components/notes/JournalEntryEditor.tsx';
import { TransferModal } from './components/transfer/TransferModal.tsx';
import type { TransferModalInitialView } from './components/transfer/TransferModal.tsx';
import { ThemeSwitcherModal } from './components/trips/ThemeSwitcherModal.tsx';
import { SAMPLE_ROME_TRIP, createSampleRomeMedia } from './data/index.ts';
import { GuidePage } from './pages/GuidePage.tsx';
import { LogisticsPage } from './pages/LogisticsPage.tsx';
import { MapPage } from './pages/MapPage.tsx';
import { MemoryPage } from './pages/MemoryPage.tsx';
import { NotesPage } from './pages/NotesPage.tsx';
import { StopDetailPage } from './pages/StopDetailPage.tsx';
import { TripListPage } from './pages/TripListPage.tsx';
import { createGoogleDriveSyncAdapter } from './services/sync/index.ts';
import { createTripStorage, requestPersistentStorage } from './storage/index.ts';
import type { SyncAdapter, TripStorage } from './storage/index.ts';
import { THEME_PRESETS, applyTripTheme } from './theme/index.ts';
import type {
  AccommodationItem,
  DayScheduleItem,
  HandDrawnMapConfig,
  JournalEntry,
  MediaAttachment,
  Place,
  ThemeId,
  TransportItem,
  TripArchive
} from './types/index.ts';
import {
  collectReferencedMediaIds,
  createEntityId,
  deleteUnreferencedMedia,
  nowIsoString,
  pruneUnreferencedJournalMedia,
  pushHistoryNav,
  replaceHistoryNav,
  resolveEffectiveTheme,
  resolveMemoryTheme,
  stepHistoryBack,
  subscribeAppHistoryPop
} from './utils/index.ts';

const VALID_APP_TABS: ReadonlySet<AppTab> = new Set([
  'guide',
  'logistics',
  'map',
  'journal',
  'memory',
  'trips'
]);

function isValidAppTab(value: string): value is AppTab {
  return VALID_APP_TABS.has(value as AppTab);
}

interface AppNavEntry {
  tab: AppTab;
  placeId: string | null;
}

const DEFAULT_ACTIVE_TRIP_KEY = 'tg-active-trip-id';

function readStoredActiveTripId(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStoredActiveTripId(key: string, tripId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, tripId);
    }
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function addDaysToDate(dateStr: string, offsetDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return new Date().toISOString().slice(0, 10);
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
  return dt.toISOString().slice(0, 10);
}

export interface AppProps {
  storage?: TripStorage;
  syncAdapter?: SyncAdapter;
  activeTripStorageKey?: string;
}

export function App({
  storage: externalStorage,
  syncAdapter: externalSyncAdapter,
  activeTripStorageKey = DEFAULT_ACTIVE_TRIP_KEY
}: AppProps = {}) {
  const storage = useMemo(
    () => externalStorage ?? createTripStorage(),
    [externalStorage]
  );
  const ownsStorage = externalStorage === undefined;
  const syncAdapter = useMemo(
    () => externalSyncAdapter ?? createGoogleDriveSyncAdapter(storage),
    [externalSyncAdapter, storage]
  );

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trips, setTrips] = useState<TripArchive[]>([]);
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('guide');
  const [activeCityId, setActiveCityId] = useState<string | null>(null);
  const [selectedDayNumber, setSelectedDayNumber] = useState<number>(1);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [mapFocusPlaceId, setMapFocusPlaceId] = useState<string | null>(null);
  const [focusNoteEntryId, setFocusNoteEntryId] = useState<string | null>(null);
  const [showQuickNoteModal, setShowQuickNoteModal] = useState(false);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showImportExportModal, setShowImportExportModal] = useState(false);
  const [transferInitialView, setTransferInitialView] =
    useState<TransferModalInitialView>('main');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const tripsRef = useRef<TripArchive[]>([]);
  const activeTripIdRef = useRef<string | null>(null);
  const activeTabRef = useRef<AppTab>('guide');
  const selectedPlaceIdRef = useRef<string | null>(null);
  const navStackRef = useRef<AppNavEntry[]>([{ tab: 'guide', placeId: null }]);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    tripsRef.current = trips;
  }, [trips]);

  useEffect(() => {
    activeTripIdRef.current = activeTripId;
  }, [activeTripId]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    selectedPlaceIdRef.current = selectedPlaceId;
  }, [selectedPlaceId]);

  const navigatePush = useCallback((tab: AppTab, placeId: string | null) => {
    const prev = navStackRef.current;
    const top = prev[prev.length - 1];
    if (top && top.tab === tab && top.placeId === placeId) {
      return;
    }
    const nextEntry: AppNavEntry = { tab, placeId };
    navStackRef.current = [...prev, nextEntry];
    activeTabRef.current = tab;
    selectedPlaceIdRef.current = placeId;
    setActiveTab(tab);
    setSelectedPlaceId(placeId);
    pushHistoryNav(nextEntry, navStackRef.current.length - 1);
  }, []);

  const navigateReplace = useCallback(
    (tab: AppTab, placeId: string | null, options?: { resetStack?: boolean }) => {
      const nextEntry: AppNavEntry = { tab, placeId };
      if (options?.resetStack || navStackRef.current.length === 0) {
        navStackRef.current = [nextEntry];
      } else {
        const nextStack = navStackRef.current.slice();
        nextStack[nextStack.length - 1] = nextEntry;
        navStackRef.current = nextStack;
      }
      activeTabRef.current = tab;
      selectedPlaceIdRef.current = placeId;
      setActiveTab(tab);
      setSelectedPlaceId(placeId);
      replaceHistoryNav(nextEntry, navStackRef.current.length - 1);
    },
    []
  );

  const navigateBack = useCallback(() => {
    const stack = navStackRef.current;
    if (stack.length > 1) {
      const nextStack = stack.slice(0, -1);
      const target = nextStack[nextStack.length - 1];
      navStackRef.current = nextStack;
      activeTabRef.current = target.tab;
      selectedPlaceIdRef.current = target.placeId;
      setActiveTab(target.tab);
      setSelectedPlaceId(target.placeId);
      stepHistoryBack(1);
      return;
    }
    if (selectedPlaceIdRef.current !== null) {
      navigateReplace(activeTabRef.current, null, { resetStack: true });
    }
  }, [navigateReplace]);

  useEffect(() => {
    return subscribeAppHistoryPop((nav, depth) => {
      const nextTab: AppTab = isValidAppTab(nav.tab) ? nav.tab : 'guide';
      const currentTrip =
        tripsRef.current.find((t) => t.meta.id === activeTripIdRef.current) ??
        tripsRef.current[0] ??
        null;
      const validPlaceId =
        nav.placeId && currentTrip?.guide.places.some((p) => p.id === nav.placeId)
          ? nav.placeId
          : null;
      const nextEntry: AppNavEntry = { tab: nextTab, placeId: validPlaceId };

      if (depth < navStackRef.current.length - 1) {
        const truncated = navStackRef.current.slice(0, depth + 1);
        truncated[truncated.length - 1] = nextEntry;
        navStackRef.current = truncated;
      } else {
        const padded = navStackRef.current.slice();
        while (padded.length < depth) {
          padded.push({ tab: 'guide', placeId: null });
        }
        padded[depth] = nextEntry;
        navStackRef.current = padded;
      }

      if (
        activeTabRef.current !== nextEntry.tab ||
        selectedPlaceIdRef.current !== nextEntry.placeId
      ) {
        activeTabRef.current = nextEntry.tab;
        selectedPlaceIdRef.current = nextEntry.placeId;
        setActiveTab(nextEntry.tab);
        setSelectedPlaceId(nextEntry.placeId);
      }
    });
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        await storage.ensureSampleTrip(SAMPLE_ROME_TRIP, createSampleRomeMedia());
        const loadedTrips = await storage.listTrips();
        if (cancelled) return;

        const savedId = readStoredActiveTripId(activeTripStorageKey);
        const preferred =
          (savedId ? loadedTrips.find((t) => t.meta.id === savedId) : undefined) ??
          loadedTrips[0] ??
          null;

        tripsRef.current = loadedTrips;
        activeTripIdRef.current = preferred?.meta.id ?? null;
        setTrips(loadedTrips);
        setActiveTripId(preferred?.meta.id ?? null);
        setSelectedDayNumber(preferred?.guide.days[0]?.dayNumber ?? 1);

        // Seed initial history entry so Android gesture back stays inside the app.
        const initialEntry: AppNavEntry = { tab: 'guide', placeId: null };
        navStackRef.current = [initialEntry];
        activeTabRef.current = 'guide';
        selectedPlaceIdRef.current = null;
        replaceHistoryNav(initialEntry, 0);

        setStatus('ready');
        // Best-effort request for persistent storage so browsers avoid evicting IndexedDB.
        void requestPersistentStorage();
      } catch (err) {
        if (cancelled) return;
        setErrorMessage(err instanceof Error ? err.message : String(err));
        setStatus('error');
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
      if (ownsStorage) {
        storage.close();
      }
    };
  }, [storage, ownsStorage, activeTripStorageKey]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.meta.id === activeTripId) ?? trips[0] ?? null,
    [trips, activeTripId]
  );

  const effectiveTheme = useMemo(
    () =>
      activeTrip
        ? activeTab === 'memory'
          ? resolveMemoryTheme(activeTrip, activeCityId)
          : resolveEffectiveTheme(activeTrip, activeCityId)
        : null,
    [activeTrip, activeCityId, activeTab]
  );

  // Sync effective theme (trip theme or city-level override) cleanly onto document root
  // before child passive effects (e.g. Leaflet overlay redraw) read CSS variables.
  useLayoutEffect(() => {
    if (!effectiveTheme) return;
    applyTripTheme(effectiveTheme.themeId, effectiveTheme.themeOverride);
  }, [effectiveTheme]);

  // Persist last active trip id.
  useEffect(() => {
    if (activeTrip) {
      writeStoredActiveTripId(activeTripStorageKey, activeTrip.meta.id);
    }
  }, [activeTrip, activeTripStorageKey]);

  const enqueuePersist = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const task = persistQueueRef.current.then(run, run);
    persistQueueRef.current = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }, []);

  const persistTripUpdate = useCallback(
    (updater: (current: TripArchive) => TripArchive): Promise<void> => {
      return enqueuePersist(async () => {
        const currentTrips = tripsRef.current;
        const currentId = activeTripIdRef.current;
        const currentTrip =
          currentTrips.find((t) => t.meta.id === currentId) ?? currentTrips[0] ?? null;
        if (!currentTrip) return;

        const prevMediaIds = collectReferencedMediaIds(currentTrip);
        const nextRaw = updater(structuredClone(currentTrip));
        const next: TripArchive = {
          ...nextRaw,
          meta: {
            ...nextRaw.meta,
            updatedAt: nowIsoString()
          }
        };
        const saved = await storage.saveTrip(next);
        const updatedList = currentTrips
          .map((t) => (t.meta.id === saved.meta.id ? saved : t))
          .sort((a, b) => Date.parse(b.meta.updatedAt) - Date.parse(a.meta.updatedAt));
        tripsRef.current = updatedList;
        setTrips(updatedList);

        const nextMediaIds = collectReferencedMediaIds(saved);
        const removedMediaIds: string[] = [];
        for (const id of prevMediaIds) {
          if (!nextMediaIds.has(id)) {
            removedMediaIds.push(id);
          }
        }
        if (removedMediaIds.length > 0) {
          await deleteUnreferencedMedia(storage, saved, removedMediaIds);
        }
      });
    },
    [enqueuePersist, storage]
  );

  const handleSelectTrip = useCallback(
    (tripId: string) => {
      const target = tripsRef.current.find((t) => t.meta.id === tripId);
      activeTripIdRef.current = tripId;
      setActiveTripId(tripId);
      setActiveCityId(null);
      setSelectedDayNumber(target?.guide.days[0]?.dayNumber ?? 1);
      navigateReplace('guide', null, { resetStack: true });
      if (target) {
        showToast(`已切换至「${target.meta.title}」`);
      }
    },
    [navigateReplace, showToast]
  );

  const handleCreateTrip = useCallback(
    async (newTrip: TripArchive) => {
      await enqueuePersist(async () => {
        const saved = await storage.saveTrip(newTrip);
        const updatedList = await storage.listTrips();
        tripsRef.current = updatedList;
        activeTripIdRef.current = saved.meta.id;
        setTrips(updatedList);
        setActiveTripId(saved.meta.id);
        setActiveCityId(null);
        setSelectedDayNumber(saved.guide.days[0]?.dayNumber ?? 1);
        navigateReplace('guide', null, { resetStack: true });
        showToast(`已创建新行程「${saved.meta.title}」`);
      });
    },
    [enqueuePersist, storage, navigateReplace, showToast]
  );

  const handleDeleteTrip = useCallback(
    async (tripId: string) => {
      try {
        await enqueuePersist(async () => {
          if (tripsRef.current.length <= 1) {
            showToast('至少保留一份行程');
            return;
          }
          await storage.deleteTrip(tripId);
          const remaining = await storage.listTrips();
          tripsRef.current = remaining;
          setTrips(remaining);
          if (activeTripIdRef.current === tripId) {
            const nextActive = remaining[0] ?? null;
            activeTripIdRef.current = nextActive?.meta.id ?? null;
            setActiveTripId(nextActive?.meta.id ?? null);
            setActiveCityId(null);
            setSelectedDayNumber(nextActive?.guide.days[0]?.dayNumber ?? 1);
            navigateReplace(activeTabRef.current, null, { resetStack: true });
          }
          showToast('已删除行程及关联媒体');
        });
      } catch (err) {
        showToast(`删除行程失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      }
    },
    [enqueuePersist, storage, navigateReplace, showToast]
  );

  const handleChangeTripTheme = useCallback(
    async (themeId: ThemeId) => {
      try {
        await persistTripUpdate((draft) => {
          draft.meta.themeId = themeId;
          // Clear trip-level custom color overrides when explicitly switching preset themes
          // so the newly chosen destination palette renders faithfully.
          delete draft.meta.themeOverride;
          return draft;
        });
        showToast(`已切换并保存主题：${THEME_PRESETS[themeId].name}`);
      } catch (err) {
        showToast(`切换主题失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      }
    },
    [persistTripUpdate, showToast]
  );

  const handleChangeMemoryTheme = useCallback(
    async (themeId: ThemeId | null) => {
      try {
        await persistTripUpdate((draft) => {
          if (!draft.memory) return draft;
          if (themeId === null) {
            delete draft.memory.themeId;
            delete draft.memory.themeOverride;
          } else {
            draft.memory.themeId = themeId;
            delete draft.memory.themeOverride;
          }
          return draft;
        });
        showToast(
          themeId === null
            ? '回忆已恢复跟随行程主题'
            : `已切换回忆独立风格：${THEME_PRESETS[themeId].name}`
        );
      } catch (err) {
        showToast(`切换回忆风格失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      }
    },
    [persistTripUpdate, showToast]
  );

  const handleChangeMemorySectionTheme = useCallback(
    async (sectionId: string, themeId: ThemeId | null) => {
      try {
        await persistTripUpdate((draft) => {
          const section = draft.memory?.sections.find((s) => s.id === sectionId);
          if (!section) return draft;
          if (themeId === null) {
            delete section.themeId;
            delete section.themeOverride;
          } else {
            section.themeId = themeId;
            delete section.themeOverride;
          }
          return draft;
        });
        showToast(
          themeId === null
            ? '本章已恢复跟随回忆风格'
            : `已切换本章风格：${THEME_PRESETS[themeId].name}`
        );
      } catch (err) {
        showToast(`切换章节风格失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      }
    },
    [persistTripUpdate, showToast]
  );

  const handleAddPlaceToDay = useCallback(
    async (dayNumber: number, place: Place, scheduleItem: DayScheduleItem) => {
      await persistTripUpdate((draft) => {
        draft.guide.places.push(place);
        const day = draft.guide.days.find((d) => d.dayNumber === dayNumber);
        if (day) {
          day.items.push(scheduleItem);
        }
        return draft;
      });
      showToast(`已添加「${place.name}」到第 ${dayNumber} 天`);
    },
    [persistTripUpdate, showToast]
  );

  const handleAddDay = useCallback(async () => {
    if (!activeTrip) return;
    try {
      let createdDayNumber: number | null = null;
      await persistTripUpdate((draft) => {
        const maxNum = draft.guide.days.reduce((m, d) => Math.max(m, d.dayNumber), 0);
        createdDayNumber = maxNum + 1;
        const lastDate =
          draft.guide.days.length > 0
            ? draft.guide.days[draft.guide.days.length - 1].date
            : draft.meta.startDate;
        const nextDate = addDaysToDate(lastDate, draft.guide.days.length > 0 ? 1 : 0);
        draft.guide.days.push({
          dayNumber: createdDayNumber,
          date: nextDate,
          title: `第 ${createdDayNumber} 天自由漫游`,
          cityId: activeCityId ?? undefined,
          items: []
        });
        if (nextDate > draft.meta.endDate) {
          draft.meta.endDate = nextDate;
        }
        return draft;
      });
      if (createdDayNumber !== null) {
        setSelectedDayNumber(createdDayNumber);
        showToast(`已新增第 ${createdDayNumber} 天`);
      }
    } catch (err) {
      showToast(`新增日程失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    }
  }, [activeTrip, activeCityId, persistTripUpdate, showToast]);

  const handleUpdatePlace = useCallback(
    async (updatedPlace: Place) => {
      await persistTripUpdate((draft) => {
        draft.guide.places = draft.guide.places.map((p) =>
          p.id === updatedPlace.id ? updatedPlace : p
        );
        return draft;
      });
    },
    [persistTripUpdate]
  );

  const handleMutatePlace = useCallback(
    async (placeId: string, updater: (place: Place) => Place) => {
      await persistTripUpdate((draft) => {
        draft.guide.places = draft.guide.places.map((p) =>
          p.id === placeId ? updater(p) : p
        );
        return draft;
      });
    },
    [persistTripUpdate]
  );

  const handleDeleteHighlight = useCallback(
    async (placeId: string, highlightId: string) => {
      await persistTripUpdate((draft) => {
        const journalRefs = draft.journal.entries.filter(
          (entry) =>
            entry.highlightId === highlightId &&
            (!entry.placeId || entry.placeId === placeId)
        );
        if (journalRefs.length > 0) {
          throw new Error('该看点已被现场随笔引用，为保护现场记录无法直接删除');
        }
        draft.guide.places = draft.guide.places.map((p) => {
          if (p.id !== placeId) return p;
          const nextHighlights = (p.highlights ?? []).filter((hl) => hl.id !== highlightId);
          return {
            ...p,
            highlights: nextHighlights.length > 0 ? nextHighlights : undefined
          };
        });
        for (const day of draft.guide.days) {
          for (const item of day.items) {
            if (item.highlightIds && (!item.placeId || item.placeId === placeId)) {
              const nextIds = item.highlightIds.filter((id) => id !== highlightId);
              if (nextIds.length > 0) {
                item.highlightIds = nextIds;
              } else {
                delete item.highlightIds;
              }
            }
          }
        }
        return draft;
      });
      showToast('已删除该看点');
    },
    [persistTripUpdate, showToast]
  );

  const handleSaveAccommodation = useCallback(
    async (item: AccommodationItem) => {
      await persistTripUpdate((draft) => {
        const exists = draft.guide.accommodations.some((a) => a.id === item.id);
        draft.guide.accommodations = exists
          ? draft.guide.accommodations.map((a) => (a.id === item.id ? item : a))
          : [...draft.guide.accommodations, item];
        return draft;
      });
    },
    [persistTripUpdate]
  );

  const handleDeleteAccommodation = useCallback(
    async (id: string) => {
      await persistTripUpdate((draft) => {
        draft.guide.accommodations = draft.guide.accommodations.filter((a) => a.id !== id);
        for (const day of draft.guide.days) {
          for (const item of day.items) {
            if (item.accommodationId === id) {
              delete item.accommodationId;
            }
          }
        }
        return draft;
      });
      showToast('已删除住宿条目');
    },
    [persistTripUpdate, showToast]
  );

  const handleSaveTransport = useCallback(
    async (item: TransportItem) => {
      await persistTripUpdate((draft) => {
        const exists = draft.guide.transports.some((t) => t.id === item.id);
        draft.guide.transports = exists
          ? draft.guide.transports.map((t) => (t.id === item.id ? item : t))
          : [...draft.guide.transports, item];
        return draft;
      });
    },
    [persistTripUpdate]
  );

  const handleDeleteTransport = useCallback(
    async (id: string) => {
      await persistTripUpdate((draft) => {
        draft.guide.transports = draft.guide.transports.filter((t) => t.id !== id);
        for (const day of draft.guide.days) {
          for (const item of day.items) {
            if (item.transportId === id) {
              delete item.transportId;
            }
          }
        }
        return draft;
      });
      showToast('已删除交通班次');
    },
    [persistTripUpdate, showToast]
  );

  const handleAddMapPlace = useCallback(
    async (place: Place, dayNumber: number | null, scheduleItem?: DayScheduleItem) => {
      await persistTripUpdate((draft) => {
        draft.guide.places.push(place);
        if (dayNumber !== null && scheduleItem) {
          const day = draft.guide.days.find((d) => d.dayNumber === dayNumber);
          if (day) {
            day.items.push(scheduleItem);
          }
        }
        return draft;
      });
      showToast(
        dayNumber !== null
          ? `已标记「${place.name}」并加入第 ${dayNumber} 天`
          : `已在地图上标记「${place.name}」`
      );
    },
    [persistTripUpdate, showToast]
  );

  const handleImportKmlPlaces = useCallback(
    async (places: Place[], options: { dayNumber: number | null; cityId: string | null }) => {
      if (places.length === 0) return;
      await persistTripUpdate((draft) => {
        const existingIds = new Set(draft.guide.places.map((p) => p.id));
        const targetDay =
          options.dayNumber !== null
            ? draft.guide.days.find((d) => d.dayNumber === options.dayNumber)
            : undefined;
        const validCity =
          options.cityId && draft.guide.cities?.some((c) => c.id === options.cityId)
            ? options.cityId
            : undefined;

        for (const raw of places) {
          let nextId = raw.id;
          while (existingIds.has(nextId)) {
            nextId = createEntityId('place-kml');
          }
          existingIds.add(nextId);
          const { cityId: _ignoredCityId, ...rawWithoutCity } = raw;
          const nextPlace: Place = {
            ...rawWithoutCity,
            id: nextId,
            ...(validCity ? { cityId: validCity } : {})
          };
          draft.guide.places.push(nextPlace);
          if (targetDay) {
            targetDay.items.push({
              id: createEntityId('item-kml'),
              title: nextPlace.name,
              placeId: nextId,
              note: '通过 KML 批量导入'
            });
          }
        }
        return draft;
      });
      showToast(
        options.dayNumber !== null
          ? `已导入 ${places.length} 个地点并加入第 ${options.dayNumber} 天`
          : `已成功导入 ${places.length} 个 KML 地点`
      );
    },
    [persistTripUpdate, showToast]
  );

  const handleSaveHandDrawnMap = useCallback(
    async (target: 'trip' | string, config: HandDrawnMapConfig | null) => {
      await persistTripUpdate((draft) => {
        if (target === 'trip') {
          if (config) {
            draft.meta.handDrawnMap = config;
          } else {
            delete draft.meta.handDrawnMap;
          }
        } else if (draft.guide.cities) {
          const city = draft.guide.cities.find((c) => c.id === target);
          if (city) {
            if (config) {
              city.handDrawnMap = config;
            } else {
              delete city.handDrawnMap;
            }
          }
        }
        return draft;
      });
      showToast(config ? '已保存并应用手绘底图' : '已移除手绘底图');
    },
    [persistTripUpdate, showToast]
  );

  const handleLocatePlaceOnMap = useCallback(
    (placeId: string) => {
      setMapFocusPlaceId(placeId);
      navigatePush('map', null);
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [navigatePush]
  );

  const handleSaveJournalEntry = useCallback(
    async (entry: JournalEntry, mediaAttachments: MediaAttachment[]) => {
      await persistTripUpdate((draft) => {
        const mediaById = new Map(draft.journal.media.map((m) => [m.id, m]));
        for (const item of mediaAttachments) {
          mediaById.set(item.id, item);
        }
        draft.journal.media = Array.from(mediaById.values());

        const existingIdx = draft.journal.entries.findIndex((e) => e.id === entry.id);
        if (existingIdx >= 0) {
          draft.journal.entries[existingIdx] = entry;
        } else {
          draft.journal.entries.push(entry);
        }
        return pruneUnreferencedJournalMedia(draft);
      });
      showToast('已离线保存随手记');
    },
    [persistTripUpdate, showToast]
  );

  const handleDeleteJournalEntry = useCallback(
    async (entryId: string) => {
      try {
        await persistTripUpdate((draft) => {
          const referencedByMemory = (draft.memory?.sections ?? []).some((section) =>
            (section.journalEntryIds ?? []).includes(entryId)
          );
          if (referencedByMemory) {
            throw new Error('该随手记已被精编回忆章节引用，为保护回忆完整性无法直接删除');
          }
          draft.journal.entries = draft.journal.entries.filter((e) => e.id !== entryId);
          return pruneUnreferencedJournalMedia(draft);
        });
        showToast('已删除随手记并清理无引用媒体');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '删除随手记失败，请稍后重试');
      }
    },
    [persistTripUpdate, showToast]
  );

  const handleOpenPlaceFromMap = useCallback(
    (placeId: string) => {
      navigatePush('guide', placeId);
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [navigatePush]
  );

  const handleOpenPlaceJournalFromMap = useCallback(
    (placeId: string) => {
      navigatePush('guide', placeId);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          const el = document.getElementById('place-journal-section');
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 80);
      }
    },
    [navigatePush]
  );

  const handleOpenNoteFromMap = useCallback(
    (entryId: string) => {
      setFocusNoteEntryId(entryId);
      navigatePush('journal', null);
    },
    [navigatePush]
  );

  const handleOpenTransferModal = useCallback(
    (initialView: TransferModalInitialView = 'main') => {
      setTransferInitialView(initialView);
      setShowImportExportModal(true);
    },
    []
  );

  const handleRefreshTripsFromStorage = useCallback(async () => {
    await enqueuePersist(async () => {
      const refreshed = await storage.listTrips();
      tripsRef.current = refreshed;
      setTrips(refreshed);
      const currentId = activeTripIdRef.current;
      if (!currentId || !refreshed.some((t) => t.meta.id === currentId)) {
        const nextActive = refreshed[0] ?? null;
        activeTripIdRef.current = nextActive?.meta.id ?? null;
        setActiveTripId(nextActive?.meta.id ?? null);
        setSelectedDayNumber(nextActive?.guide.days[0]?.dayNumber ?? 1);
      }
    });
  }, [enqueuePersist, storage]);

  const handleTripImported = useCallback(
    async (importedTrip: TripArchive, message: string) => {
      await enqueuePersist(async () => {
        const refreshed = await storage.listTrips();
        tripsRef.current = refreshed;
        activeTripIdRef.current = importedTrip.meta.id;
        setTrips(refreshed);
        setActiveTripId(importedTrip.meta.id);
        setActiveCityId(null);
        setSelectedDayNumber(importedTrip.guide.days[0]?.dayNumber ?? 1);
        setShowImportExportModal(false);
        navigateReplace('guide', null, { resetStack: true });
        showToast(message);
      });
    },
    [enqueuePersist, storage, navigateReplace, showToast]
  );

  const handleMemoryMerged = useCallback(
    async (updatedTrip: TripArchive, message: string) => {
      await enqueuePersist(async () => {
        const refreshed = await storage.listTrips();
        tripsRef.current = refreshed;
        activeTripIdRef.current = updatedTrip.meta.id;
        setTrips(refreshed);
        setActiveTripId(updatedTrip.meta.id);
        setShowImportExportModal(false);
        navigateReplace('memory', null, { resetStack: true });
        showToast(message);
      });
    },
    [enqueuePersist, storage, navigateReplace, showToast]
  );

  const handleSelectTab = useCallback(
    (tab: AppTab) => {
      if (tab === 'trips') {
        if (activeTabRef.current !== 'trips') {
          navigatePush('trips', null);
        }
        return;
      }
      if (
        tab === activeTabRef.current &&
        tab === 'guide' &&
        selectedPlaceIdRef.current !== null
      ) {
        const stack = navStackRef.current;
        const prev = stack.length > 1 ? stack[stack.length - 2] : null;
        if (prev && prev.tab === 'guide' && prev.placeId === null) {
          navigateBack();
        } else {
          navigateReplace('guide', null);
        }
        return;
      }
      if (tab === activeTabRef.current && selectedPlaceIdRef.current === null) {
        return;
      }
      navigateReplace(tab, null);
    },
    [navigatePush, navigateReplace, navigateBack]
  );

  if (status === 'loading') {
    return (
      <main className="tg-state-screen" data-testid="app-loading">
        <p className="tg-eyebrow">Tour Guide · Offline Archive</p>
        <h1 className="tg-title">正在打开旅行手账……</h1>
        <p className="tg-subtitle">首次启动正在准备罗马与梵蒂冈示范行程与离线媒体。</p>
      </main>
    );
  }

  if (status === 'error' || !activeTrip || !effectiveTheme) {
    return (
      <main className="tg-state-screen" data-testid="app-error">
        <p className="tg-eyebrow">Tour Guide</p>
        <h1 className="tg-title">本地存储初始化失败</h1>
        <p className="tg-subtitle">{errorMessage ?? '未找到可用行程档案'}</p>
      </main>
    );
  }

  const selectedPlace =
    activeTab === 'guide' && selectedPlaceId
      ? activeTrip.guide.places.find((p) => p.id === selectedPlaceId) ?? null
      : null;

  return (
    <>
      <AppShell
        trip={activeTrip}
        effectiveThemeId={effectiveTheme.themeId}
        activeCityLabel={effectiveTheme.cityName}
        activeTab={activeTab}
        showBackButton={Boolean(selectedPlace)}
        onBack={navigateBack}
        onSelectTab={handleSelectTab}
        onOpenThemeSwitcher={() => setShowThemeModal(true)}
        onOpenImportExportHint={() => handleOpenTransferModal('main')}
        onOpenQuickNote={() => setShowQuickNoteModal(true)}
      >
        {activeTab === 'guide' && selectedPlace && (
          <StopDetailPage
            tripId={activeTrip.meta.id}
            place={selectedPlace}
            places={activeTrip.guide.places}
            days={activeTrip.guide.days}
            journalEntries={activeTrip.journal.entries}
            journalMedia={activeTrip.journal.media}
            storage={storage}
            onBack={navigateBack}
            onLocateOnMap={() => handleLocatePlaceOnMap(selectedPlace.id)}
            onOpenNotesPage={() => handleSelectTab('journal')}
            onUpdatePlace={handleUpdatePlace}
            onMutatePlace={handleMutatePlace}
            onDeleteHighlight={handleDeleteHighlight}
            onSaveJournalEntry={handleSaveJournalEntry}
            onDeleteJournalEntry={handleDeleteJournalEntry}
            onToast={showToast}
          />
        )}

        {activeTab === 'guide' && !selectedPlace && (
          <GuidePage
            trip={activeTrip}
            storage={storage}
            effectiveThemeId={effectiveTheme.themeId}
            activeCityId={activeCityId}
            selectedDayNumber={selectedDayNumber}
            onSelectCity={setActiveCityId}
            onSelectDay={setSelectedDayNumber}
            onOpenPlace={(placeId) => {
              navigatePush('guide', placeId);
              if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
                window.scrollTo({ top: 0, behavior: 'auto' });
              }
            }}
            onOpenThemeSwitcher={() => setShowThemeModal(true)}
            onOpenTrips={() => handleSelectTab('trips')}
            onOpenLogistics={() => handleSelectTab('logistics')}
            onAddPlaceToDay={handleAddPlaceToDay}
            onAddDay={handleAddDay}
          />
        )}

        {activeTab === 'logistics' && (
          <LogisticsPage
            trip={activeTrip}
            activeCityId={activeCityId}
            onSelectCity={setActiveCityId}
            onSaveAccommodation={handleSaveAccommodation}
            onDeleteAccommodation={handleDeleteAccommodation}
            onSaveTransport={handleSaveTransport}
            onDeleteTransport={handleDeleteTransport}
            onToast={showToast}
          />
        )}

        {activeTab === 'trips' && (
          <TripListPage
            trips={trips}
            activeTrip={activeTrip}
            storage={storage}
            activeCityName={effectiveTheme.cityName}
            onSelectTrip={handleSelectTrip}
            onCreateTrip={handleCreateTrip}
            onDeleteTrip={handleDeleteTrip}
            onChangeTripTheme={handleChangeTripTheme}
            onOpenImportExportHint={() => handleOpenTransferModal('main')}
            onOpenCloudSync={() => handleOpenTransferModal('sync')}
          />
        )}

        {activeTab === 'map' && (
          <MapPage
            trip={activeTrip}
            storage={storage}
            effectiveThemeId={effectiveTheme.themeId}
            effectiveThemeOverride={effectiveTheme.themeOverride}
            activeCityId={activeCityId}
            focusPlaceId={mapFocusPlaceId}
            onClearFocusPlace={() => setMapFocusPlaceId(null)}
            onSelectCity={setActiveCityId}
            onOpenPlaceDetail={handleOpenPlaceFromMap}
            onOpenPlaceJournal={handleOpenPlaceJournalFromMap}
            onOpenNoteEntry={handleOpenNoteFromMap}
            onAddPlace={handleAddMapPlace}
            onImportKmlPlaces={handleImportKmlPlaces}
            onSaveHandDrawnMap={handleSaveHandDrawnMap}
            onToast={showToast}
          />
        )}

        {activeTab === 'journal' && (
          <NotesPage
            trip={activeTrip}
            storage={storage}
            focusEntryId={focusNoteEntryId}
            onClearFocusEntry={() => setFocusNoteEntryId(null)}
            onSaveEntry={handleSaveJournalEntry}
            onDeleteEntry={handleDeleteJournalEntry}
            onOpenPlaceDetail={handleOpenPlaceFromMap}
            onToast={showToast}
          />
        )}

        {activeTab === 'memory' && (
          <MemoryPage
            trip={activeTrip}
            storage={storage}
            baseMemoryTheme={{
              themeId: effectiveTheme.themeId,
              themeOverride: effectiveTheme.themeOverride
            }}
            onChangeMemoryTheme={handleChangeMemoryTheme}
            onChangeMemorySectionTheme={handleChangeMemorySectionTheme}
            onLocatePlaceOnMap={handleLocatePlaceOnMap}
            onOpenPlaceDetail={handleOpenPlaceFromMap}
            onOpenNotesPage={() => handleSelectTab('journal')}
            onOpenTransferModal={handleOpenTransferModal}
          />
        )}
      </AppShell>

      {showQuickNoteModal && (
        <Modal
          title={selectedPlace ? `随手记 · ${selectedPlace.name}` : '快速随手记'}
          onClose={() => setShowQuickNoteModal(false)}
          testId="quick-note-modal"
        >
          <JournalEntryEditor
            tripId={activeTrip.meta.id}
            storage={storage}
            places={activeTrip.guide.places}
            days={activeTrip.guide.days}
            defaultPlaceId={selectedPlace?.id}
            defaultDayNumber={selectedDayNumber}
            autoFocusText
            submitLabel="保存随手记"
            onSave={async (entry, media) => {
              await handleSaveJournalEntry(entry, media);
              setShowQuickNoteModal(false);
            }}
            onCancel={() => setShowQuickNoteModal(false)}
            onToast={showToast}
            testId="quick-note-editor"
          />
        </Modal>
      )}

      {showThemeModal && (
        <ThemeSwitcherModal
          currentThemeId={activeTrip.meta.themeId}
          activeCityName={effectiveTheme.cityName}
          onSelectTheme={(themeId) => {
            void handleChangeTripTheme(themeId);
          }}
          onClose={() => setShowThemeModal(false)}
        />
      )}

      {showImportExportModal && (
        <TransferModal
          activeTrip={activeTrip}
          trips={trips}
          storage={storage}
          syncAdapter={syncAdapter}
          initialView={transferInitialView}
          onTripImported={handleTripImported}
          onMemoryMerged={handleMemoryMerged}
          onTripsSynced={handleRefreshTripsFromStorage}
          onOpenMemoryTab={() => handleSelectTab('memory')}
          onToast={showToast}
          onClose={() => setShowImportExportModal(false)}
        />
      )}

      <Toast message={toastMessage} />
    </>
  );
}

export default App;
