import { IDBFactory } from 'fake-indexeddb';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { TripListPage } from '../src/pages/TripListPage.tsx';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import type { TripArchive } from '../src/types/index.ts';
import {
  TRIP_SORT_STORAGE_KEY,
  readStoredTripSortMode,
  sortTrips,
  writeStoredTripSortMode
} from '../src/utils/index.ts';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function makeTrip(
  id: string,
  title: string,
  startDate: string,
  endDate: string,
  updatedAt: string
): TripArchive {
  const trip = structuredClone(SAMPLE_ROME_TRIP);
  trip.meta.id = id;
  trip.meta.title = title;
  trip.meta.startDate = startDate;
  trip.meta.endDate = endDate;
  trip.meta.updatedAt = updatedAt;
  return trip;
}

describe('Trip bookshelf sorting', () => {
  const trip2018 = makeTrip(
    'trip-2018',
    '2018 旧行程',
    '2018-01-29',
    '2018-02-07',
    '2026-12-27T19:20:00Z' // imported last
  );
  const trip2024 = makeTrip(
    'trip-2024',
    '2024 东京行程',
    '2024-10-19',
    '2024-10-22',
    '2026-12-27T18:10:00Z' // imported first
  );
  const trip2025 = makeTrip(
    'trip-2025',
    '2025 意大利行程',
    '2025-10-19',
    '2025-10-28',
    '2026-12-27T18:50:00Z' // imported second
  );

  it('sorts trips by startDate descending (default), startDate ascending, and updatedAt descending', () => {
    const input = [trip2018, trip2024, trip2025];

    expect(sortTrips(input).map((t) => t.meta.id)).toEqual([
      'trip-2025',
      'trip-2024',
      'trip-2018'
    ]);

    expect(sortTrips(input, 'date-asc').map((t) => t.meta.id)).toEqual([
      'trip-2018',
      'trip-2024',
      'trip-2025'
    ]);

    expect(sortTrips(input, 'updated-desc').map((t) => t.meta.id)).toEqual([
      'trip-2018',
      'trip-2025',
      'trip-2024'
    ]);
  });

  it('breaks ties by endDate and then updatedAt', () => {
    const shorter = makeTrip('trip-short', '短途', '2025-05-01', '2025-05-03', '2026-01-02T00:00:00Z');
    const longer = makeTrip('trip-long', '长途', '2025-05-01', '2025-05-08', '2026-01-01T00:00:00Z');

    expect(sortTrips([shorter, longer], 'date-desc').map((t) => t.meta.id)).toEqual([
      'trip-long',
      'trip-short'
    ]);
    expect(sortTrips([shorter, longer], 'date-asc').map((t) => t.meta.id)).toEqual([
      'trip-short',
      'trip-long'
    ]);
  });

  describe('TripListPage sort bar UI & persistence', () => {
    let container: HTMLDivElement;
    let root: Root;
    let storage: IndexedDbTripStorage;

    beforeEach(() => {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      window.localStorage.removeItem(TRIP_SORT_STORAGE_KEY);
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      storage = new IndexedDbTripStorage({
        dbName: `tour-guide-sort-test-${Math.random().toString(36).slice(2)}`,
        idbFactory: new IDBFactory()
      });
    });

    afterEach(() => {
      act(() => {
        root.unmount();
      });
      storage.close();
      container.remove();
      window.localStorage.removeItem(TRIP_SORT_STORAGE_KEY);
    });

    function getRenderedTripCardIds(): string[] {
      return Array.from(container.querySelectorAll<HTMLElement>('[data-testid^="trip-card-"]')).map(
        (el) => el.getAttribute('data-testid')?.replace('trip-card-', '') ?? ''
      );
    }

    it('defaults to date-desc, switches sort modes interactively, and persists preference', () => {
      const props = {
        trips: [trip2018, trip2025, trip2024],
        activeTrip: trip2025,
        storage,
        onSelectTrip: () => undefined,
        onCreateTrip: async () => undefined,
        onDeleteTrip: async () => undefined,
        onChangeTripTheme: async () => undefined,
        onOpenImportExportHint: () => undefined
      };

      act(() => {
        root.render(<TripListPage {...props} />);
      });

      // Default: startDate descending (newest trip first, regardless of updatedAt)
      expect(getRenderedTripCardIds()).toEqual(['trip-2025', 'trip-2024', 'trip-2018']);
      expect(
        container.querySelector('[data-testid="trip-sort-date-desc"]')?.getAttribute('aria-pressed')
      ).toBe('true');

      // Switch to date ascending
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="trip-sort-date-asc"]')?.click();
      });
      expect(getRenderedTripCardIds()).toEqual(['trip-2018', 'trip-2024', 'trip-2025']);
      expect(readStoredTripSortMode()).toBe('date-asc');

      // Switch to recently updated/imported
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="trip-sort-updated-desc"]')
          ?.click();
      });
      expect(getRenderedTripCardIds()).toEqual(['trip-2018', 'trip-2025', 'trip-2024']);
      expect(readStoredTripSortMode()).toBe('updated-desc');

      // Remount should respect persisted sort mode
      writeStoredTripSortMode('date-asc');
      act(() => {
        root.unmount();
        root = createRoot(container);
        root.render(<TripListPage {...props} />);
      });
      expect(getRenderedTripCardIds()).toEqual(['trip-2018', 'trip-2024', 'trip-2025']);
    });
  });
});
