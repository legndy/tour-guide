import { IDBFactory } from 'fake-indexeddb';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import { validateTripArchive } from '../src/types/index.ts';
import { THEME_PRESETS } from '../src/theme/index.ts';
import type { ThemeId, TripArchive } from '../src/types/index.ts';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flushAsync(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function waitForSelector<T extends Element = HTMLElement>(
  rootEl: ParentNode,
  selector: string,
  timeoutMs = 5000
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const found = rootEl.querySelector<T>(selector);
    if (found) return found;
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${selector} after ${timeoutMs}ms`);
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe('MapPage Interactive Flows, Offline Fallback, Hand-Drawn Overlay & KML UI', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storage: IndexedDbTripStorage;
  let storageKey: string;
  let originalOnLine: PropertyDescriptor | undefined;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    storageKey = `tg-map-test-${Math.random().toString(36).slice(2)}`;
    storage = new IndexedDbTripStorage({
      dbName: `tour-guide-map-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      configurable: true
    });
    URL.createObjectURL = vi.fn(() => `blob:mock-url-${Math.random().toString(36).slice(2)}`);
    URL.revokeObjectURL = vi.fn();
    window.scrollTo = vi.fn();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    storage.close();
    if (originalOnLine) {
      Object.defineProperty(navigator, 'onLine', originalOnLine);
    } else {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.cssText = '';
    vi.restoreAllMocks();
  });

  async function mountAndOpenMap() {
    await act(async () => {
      root.render(<App storage={storage} activeTripStorageKey={storageKey} />);
    });
    const navMapBtn = await waitForSelector<HTMLButtonElement>(container, '[data-testid="nav-map"]');
    await act(async () => {
      navMapBtn.click();
    });
    await waitForSelector(container, '[data-testid="map-page"]');
    await flushAsync(4);
  }

  it('auto-falls back to stylized schematic map offline, filters by day, and supports bidirectional map <-> detail navigation', async () => {
    await mountAndOpenMap();

    // Upstream mount slot contract preserved + offline fallback active
    const mount = container.querySelector('[data-slot="map-mount"]');
    expect(mount).not.toBeNull();
    expect(mount?.getAttribute('data-map-mode')).toBe('schematic');
    expect(container.querySelector('[data-testid="schematic-map"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="map-offline-banner"]')).not.toBeNull();
    // m4: avoid duplicating offline fallback notice inside schematic badge when banner is shown
    expect(container.querySelector('[data-testid="schematic-fallback-badge"]')).toBeNull();

    // Switching explicitly to schematic tab shows single badge and hides auto-fallback banner
    await act(async () => {
      (container.querySelector('[data-testid="map-mode-schematic"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="map-offline-banner"]')).toBeNull();
    expect(container.querySelector('[data-testid="schematic-fallback-badge"]')).not.toBeNull();

    // All Rome sample places rendered as pins
    expect(container.querySelectorAll('[data-testid^="map-pin-place-"]').length).toBe(
      SAMPLE_ROME_TRIP.guide.places.length
    );

    // Filter to Day 2 -> sequential order badges appear
    await act(async () => {
      (container.querySelector('[data-testid="map-day-filter-2"]') as HTMLButtonElement).click();
    });
    expect(container.querySelectorAll('[data-testid^="map-pin-place-"]').length).toBe(5);
    const basilicaPin = container.querySelector(
      '[data-testid="map-pin-place-st-peters-basilica"]'
    ) as HTMLButtonElement;
    expect(basilicaPin.textContent).toContain('2');

    // Click pin -> summary card opens with Google nav + detail link
    await act(async () => {
      basilicaPin.click();
    });
    const summaryCard = container.querySelector('[data-testid="map-pin-summary-card"]');
    expect(summaryCard).not.toBeNull();
    expect(summaryCard?.textContent).toContain('圣伯多禄大教堂');
    const navLink = container.querySelector('[data-testid="map-pin-google-nav"]') as HTMLAnchorElement;
    expect(navLink.href).toContain('https://www.google.com/maps/search/?api=1&query=');

    // Open StopDetailPage from summary card
    await act(async () => {
      (container.querySelector('[data-testid="map-pin-open-detail"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();
    expect(container.textContent).toContain('贝尔尼尼青铜华盖');

    // Bidirectional jump back to MapPage via "在地图上定位"
    await act(async () => {
      (container.querySelector('[data-testid="detail-locate-map-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(4);
    expect(container.querySelector('[data-testid="map-page"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="map-pin-summary-card"]')?.textContent).toContain(
      '圣伯多禄大教堂'
    );
  });

  it('adds a new pin by clicking on the schematic map and persists it across remount', async () => {
    await mountAndOpenMap();

    await act(async () => {
      (container.querySelector('[data-testid="map-add-pin-toggle"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="map-add-pin-banner"]')).not.toBeNull();

    const schematic = container.querySelector('[data-testid="schematic-map"]') as HTMLDivElement;
    await act(async () => {
      schematic.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 200 }));
    });

    expect(container.querySelector('[data-testid="map-add-pin-modal"]')).not.toBeNull();
    await act(async () => {
      setInputValue(container.querySelector('#map-pin-name') as HTMLInputElement, '纳沃纳广场街头画摊');
      setInputValue(
        container.querySelector('#map-pin-summary') as HTMLTextAreaElement,
        '巴洛克喷泉旁的明信片水彩摊位。'
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="map-add-pin-submit"]') as HTMLButtonElement).click();
    });
    await flushAsync(10);

    const saved = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(saved).not.toBeNull();
    expect(validateTripArchive(saved!).ok).toBe(true);
    expect(saved!.guide.places.some((p) => p.name === '纳沃纳广场街头画摊')).toBe(true);

    // Remount and confirm persistence
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await mountAndOpenMap();
    expect(container.textContent).toContain('纳沃纳广场街头画摊');
  });

  it('uploads and removes a custom hand-drawn map image with orphan media cleanup', async () => {
    await mountAndOpenMap();

    // Open built-in Rome hand-drawn map first
    await act(async () => {
      (container.querySelector('[data-testid="map-mode-handdrawn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="handdrawn-map"]')).not.toBeNull();

    // Replace with uploaded local SVG map
    await act(async () => {
      (
        container.querySelector('[data-testid="map-handdrawn-config-btn"]') as HTMLButtonElement
      ).click();
    });
    // Upload A, then replace with B before saving -> A must be cleaned up, B must remain
    const firstSvg = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150"><rect width="200" height="150" fill="#efe5d3"/></svg>'],
      'first-discarded-sketch.svg',
      { type: 'image/svg+xml' }
    );
    const customSvg = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 150"><rect width="200" height="150" fill="#d9e4ef"/></svg>'],
      'custom-rome-sketch.svg',
      { type: 'image/svg+xml' }
    );
    const input = container.querySelector(
      '[data-testid="handdrawn-map-file-input"]'
    ) as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [firstSvg], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(8);

    const mediaAfterFirst = await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id);
    const discarded = mediaAfterFirst.find((m) => m.fileName === 'first-discarded-sketch.svg');
    expect(discarded).toBeDefined();

    Object.defineProperty(input, 'files', { value: [customSvg], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(8);

    const mediaBeforeSave = await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id);
    const uploaded = mediaBeforeSave.find((m) => m.fileName === 'custom-rome-sketch.svg');
    expect(uploaded).toBeDefined();

    await act(async () => {
      (container.querySelector('[data-testid="handdrawn-map-save-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(10);

    const tripWithCustom = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(tripWithCustom!.meta.handDrawnMap?.imageSrc).toBe(`media:${uploaded!.id}`);
    expect(validateTripArchive(tripWithCustom!).ok).toBe(true);
    const mediaAfterSave = await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(mediaAfterSave.some((m) => m.id === discarded!.id)).toBe(false);
    expect(mediaAfterSave.some((m) => m.id === uploaded!.id)).toBe(true);

    // Remove hand-drawn map -> orphan Blob must be cleaned from IndexedDB
    await act(async () => {
      (
        container.querySelector('[data-testid="map-handdrawn-config-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="handdrawn-map-remove-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(10);

    const tripAfterRemove = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(tripAfterRemove!.meta.handDrawnMap).toBeUndefined();
    const mediaAfterRemove = await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(mediaAfterRemove.some((m) => m.id === uploaded!.id)).toBe(false);
  });

  it('switches cities in multi-city trip, applies city theme override, and imports KML via modal', async () => {
    const multiTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiTrip.meta.id = 'multi-city-map-test';
    multiTrip.meta.title = '意大利双城手账';
    multiTrip.meta.themeId = 'italy-terracotta';
    multiTrip.guide.cities = [
      { id: 'rome', name: '罗马', summary: '古罗马与梵蒂冈' },
      { id: 'kyoto', name: '京都', summary: '町家与古刹', themeId: 'japan-washi' }
    ];
    multiTrip.guide.places.forEach((p) => {
      p.cityId = 'rome';
    });
    multiTrip.guide.places.push({
      id: 'place-kyoto-kiyomizu',
      name: '清水寺',
      category: 'attraction',
      cityId: 'kyoto',
      summary: '木造清水舞台俯瞰京都红叶。',
      coordinates: { lat: 34.9949, lng: 135.785 }
    });
    multiTrip.guide.days.forEach((d) => {
      d.cityId = 'rome';
    });
    await storage.saveTrip(multiTrip);
    localStorage.setItem(storageKey, multiTrip.meta.id);

    await mountAndOpenMap();
    expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');

    // Switch to Kyoto -> theme becomes japan-washi & only Kyoto place shown
    await act(async () => {
      (container.querySelector('[data-testid="city-tab-kyoto"]') as HTMLButtonElement).click();
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('japan-washi');
    expect(container.querySelectorAll('[data-testid^="map-pin-place-"]').length).toBe(1);
    expect(container.textContent).toContain('清水寺');

    // Open KML modal -> test invalid file error then valid import
    await act(async () => {
      (container.querySelector('[data-testid="map-kml-btn"]') as HTMLButtonElement).click();
    });
    const kmlInput = container.querySelector('[data-testid="kml-import-input"]') as HTMLInputElement;

    const badFile = new File(['not valid xml'], 'bad.kml', { type: 'text/xml' });
    Object.defineProperty(badFile, 'text', { value: async () => 'not valid xml' });
    Object.defineProperty(kmlInput, 'files', { value: [badFile], configurable: true });
    await act(async () => {
      kmlInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(6);
    expect(container.querySelector('[data-testid="kml-import-error"]')).not.toBeNull();

    const validKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>京都追加</name>
    <Placemark>
      <name>伏见稻荷大社</name>
      <description>千本鸟居清晨漫步</description>
      <Point><coordinates>135.7727,34.9671,0</coordinates></Point>
    </Placemark>
  </Document>
</kml>`;
    const goodFile = new File([validKml], 'kyoto.kml', { type: 'application/vnd.google-earth.kml+xml' });
    Object.defineProperty(goodFile, 'text', { value: async () => validKml });
    Object.defineProperty(kmlInput, 'files', { value: [goodFile], configurable: true });
    await act(async () => {
      kmlInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(6);
    expect(container.querySelector('[data-testid="kml-import-preview"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="kml-confirm-import-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(8);

    const saved = await storage.getTrip(multiTrip.meta.id);
    expect(saved!.guide.places.some((p) => p.name === '伏见稻荷大社' && p.cityId === 'kyoto')).toBe(
      true
    );
    expect(validateTripArchive(saved!).ok).toBe(true);

    // m3: When user switches city dropdown back to "不指定城市" after selecting a file, cityId must be cleared
    await act(async () => {
      (container.querySelector('[data-testid="map-kml-btn"]') as HTMLButtonElement).click();
    });
    const kmlInput2 = container.querySelector('[data-testid="kml-import-input"]') as HTMLInputElement;
    const unassignedKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark>
      <name>跨城通用中转站</name>
      <Point><coordinates>135.7588,34.9858,0</coordinates></Point>
    </Placemark>
    <Placemark>
      <name>伏见稻荷大社</name>
      <Point><coordinates>135.7727,34.9671,0</coordinates></Point>
    </Placemark>
  </Document>
</kml>`;
    const file2 = new File([unassignedKml], 'mixed.kml', {
      type: 'application/vnd.google-earth.kml+xml'
    });
    Object.defineProperty(file2, 'text', { value: async () => unassignedKml });
    Object.defineProperty(kmlInput2, 'files', { value: [file2], configurable: true });
    await act(async () => {
      kmlInput2.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(6);

    // Duplicate detected and auto-skipped by default
    expect(container.querySelector('[data-testid="kml-duplicate-toggle-label"]')).not.toBeNull();
    const citySelect = container.querySelector('#kml-target-city') as HTMLSelectElement;
    await act(async () => {
      citySelect.value = '';
      citySelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => {
      (container.querySelector('[data-testid="kml-confirm-import-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(8);

    const savedAfter = await storage.getTrip(multiTrip.meta.id);
    const station = savedAfter!.guide.places.find((p) => p.name === '跨城通用中转站');
    expect(station).toBeDefined();
    expect(station?.cityId).toBeUndefined();
    expect(savedAfter!.guide.places.filter((p) => p.name === '伏见稻荷大社').length).toBe(1);
  });

  it('triggers LeafletMap tile-error fallback on consecutive errors even after a prior tile load, and skips forced zoom on direct pin click', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const L = (await import('leaflet')).default;
    const setViewSpy = vi.spyOn(L.Map.prototype, 'setView');
    const tileLayerInstances: L.TileLayer[] = [];
    const origTileLayer = L.tileLayer;
    vi.spyOn(L, 'tileLayer').mockImplementation((...args) => {
      const layer = origTileLayer(...args);
      tileLayerInstances.push(layer);
      return layer;
    });

    await mountAndOpenMap();
    expect(container.querySelector('[data-testid="leaflet-map"]')).not.toBeNull();
    expect(tileLayerInstances.length).toBeGreaterThan(0);

    // Clicking a Leaflet marker directly must NOT trigger setView forced zoom jump (m4)
    setViewSpy.mockClear();
    const fitBoundsSpy = vi.spyOn(L.Map.prototype, 'fitBounds');
    const firstPin = container.querySelector('.tg-leaflet-pin-wrapper') as HTMLElement;
    expect(firstPin).not.toBeNull();
    await act(async () => {
      firstPin.click();
    });
    expect(container.querySelector('[data-testid="map-pin-summary-card"]')).not.toBeNull();
    expect(setViewSpy).not.toHaveBeenCalled();

    // Switching day filter fits bounds to the active day's stops (review-2 m4)
    fitBoundsSpy.mockClear();
    await act(async () => {
      (container.querySelector('[data-testid="map-day-filter-2"]') as HTMLButtonElement).click();
    });
    expect(fitBoundsSpy).toHaveBeenCalledTimes(1);
    const day2Bounds = fitBoundsSpy.mock.calls[0][0] as L.LatLngBounds;
    const day2PlaceIds = new Set(
      SAMPLE_ROME_TRIP.guide.days
        .find((d) => d.dayNumber === 2)!
        .items.map((i) => i.placeId)
        .filter(Boolean)
    );
    const day2Places = SAMPLE_ROME_TRIP.guide.places.filter((p) => day2PlaceIds.has(p.id));
    for (const p of day2Places) {
      expect(day2Bounds.contains([p.coordinates.lat, p.coordinates.lng])).toBe(true);
    }

    // Returning to all days re-fits bounds to all places
    fitBoundsSpy.mockClear();
    await act(async () => {
      (container.querySelector('[data-testid="map-day-filter-all"]') as HTMLButtonElement).click();
    });
    expect(fitBoundsSpy).toHaveBeenCalledTimes(1);
    const allBounds = fitBoundsSpy.mock.calls[0][0] as L.LatLngBounds;
    for (const p of SAMPLE_ROME_TRIP.guide.places) {
      expect(allBounds.contains([p.coordinates.lat, p.coordinates.lng])).toBe(true);
    }

    // After 1 successful tileload, 4 consecutive tileerrors must still trigger tile-error fallback (m1)
    const layer = tileLayerInstances[0];
    await act(async () => {
      layer.fire('tileload');
      layer.fire('tileerror');
      layer.fire('tileerror');
      layer.fire('tileerror');
      layer.fire('tileerror');
    });
    await flushAsync(4);
    expect(container.querySelector('[data-testid="schematic-map"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="map-offline-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="schematic-fallback-badge"]')).toBeNull();
  });

  it('redraws Leaflet route strokes immediately when theme or themeOverride changes (C1)', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = origGetComputedStyle(el, pseudo);
      if (el !== document.documentElement) return style;
      return new Proxy(style, {
        get(target, prop) {
          if (prop === 'getPropertyValue') {
            return (name: string) => {
              const inlineVal = document.documentElement.style.getPropertyValue(name).trim();
              if (inlineVal) return inlineVal;
              const themeId = document.documentElement.getAttribute('data-theme') as ThemeId | null;
              const preset = themeId ? THEME_PRESETS[themeId] : undefined;
              const presetVal = preset?.tokens[name as keyof typeof preset.tokens];
              return presetVal ?? target.getPropertyValue(name);
            };
          }
          const value = Reflect.get(target, prop, target);
          return typeof value === 'function' ? value.bind(target) : value;
        }
      });
    });

    const multiTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiTrip.meta.id = 'theme-override-sync-test';
    multiTrip.meta.themeId = 'italy-terracotta';
    multiTrip.guide.cities = [
      { id: 'rome', name: '罗马', summary: '古罗马' },
      {
        id: 'roma-alt',
        name: '罗马夜景版',
        summary: '同 themeId 仅覆盖 mapRoute',
        themeOverride: { mapRoute: '#118877' }
      }
    ];
    multiTrip.guide.places.forEach((p) => {
      p.cityId = 'rome';
    });
    const extraPlaceA = structuredClone(SAMPLE_ROME_TRIP.guide.places[0]);
    extraPlaceA.id = 'place-alt-a';
    extraPlaceA.cityId = 'roma-alt';
    const extraPlaceB = structuredClone(SAMPLE_ROME_TRIP.guide.places[1]);
    extraPlaceB.id = 'place-alt-b';
    extraPlaceB.cityId = 'roma-alt';
    multiTrip.guide.places.push(extraPlaceA, extraPlaceB);
    multiTrip.guide.days.push({
      dayNumber: 4,
      date: '2026-05-15',
      title: '夜景漫步',
      cityId: 'roma-alt',
      items: [
        { id: 'd4-a', title: '起点', placeId: extraPlaceA.id },
        { id: 'd4-b', title: '终点', placeId: extraPlaceB.id }
      ]
    });
    await storage.saveTrip(multiTrip);
    localStorage.setItem(storageKey, multiTrip.meta.id);

    const readDashedRouteStrokes = () =>
      Array.from(container.querySelectorAll('.leaflet-overlay-pane path'))
        .filter((p) => p.getAttribute('stroke-dasharray') === '8 7')
        .map((p) => p.getAttribute('stroke'));

    await mountAndOpenMap();
    expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');
    expect(readDashedRouteStrokes()).toContain('#B84A32');

    // Switch trip theme to japan-washi -> route stroke must match #2C4A6E immediately (not lag behind).
    await act(async () => {
      (container.querySelector('[data-testid="sidebar-theme-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="theme-option-japan-washi"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(8);
    expect(document.documentElement.getAttribute('data-theme')).toBe('japan-washi');
    const afterJapan = readDashedRouteStrokes();
    expect(afterJapan.length).toBeGreaterThan(0);
    expect(afterJapan.every((c) => c === '#2C4A6E')).toBe(true);

    // Close modal & switch to city sharing same themeId but carrying themeOverride.mapRoute.
    await act(async () => {
      const doneBtn = Array.from(
        container.querySelectorAll('[data-testid="theme-switcher-modal"] button')
      ).find((b) => b.textContent?.trim() === '完成') as HTMLButtonElement;
      doneBtn?.click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="city-tab-roma-alt"]') as HTMLButtonElement).click();
    });
    await flushAsync(6);
    const afterOverride = readDashedRouteStrokes();
    expect(afterOverride.length).toBeGreaterThan(0);
    expect(afterOverride.every((c) => c === '#118877')).toBe(true);
  });

  it('retains cross-city focus requests until target city places render in LeafletMap (m1)', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    const L = (await import('leaflet')).default;
    const setViewSpy = vi.spyOn(L.Map.prototype, 'setView');

    const multiTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiTrip.meta.id = 'cross-city-focus-test';
    multiTrip.meta.themeId = 'italy-terracotta';
    multiTrip.guide.cities = [
      { id: 'rome', name: '罗马', summary: '古罗马' },
      { id: 'kyoto', name: '京都', summary: '古都', themeId: 'japan-washi' }
    ];
    multiTrip.guide.places.forEach((p) => {
      p.cityId = 'rome';
    });
    const kyotoTarget = {
      id: 'place-kyoto-kiyomizu',
      name: '清水寺',
      category: 'attraction' as const,
      cityId: 'kyoto',
      summary: '东山木造舞台。',
      coordinates: { lat: 34.9949, lng: 135.785 }
    };
    const kyotoSecond = {
      id: 'place-kyoto-fushimi',
      name: '伏见稻荷大社',
      category: 'attraction' as const,
      cityId: 'kyoto',
      summary: '千本鸟居。',
      coordinates: { lat: 34.9671, lng: 135.7727 }
    };
    multiTrip.guide.places.push(kyotoTarget, kyotoSecond);
    multiTrip.guide.days.forEach((d) => {
      d.cityId = 'rome';
    });
    multiTrip.guide.days.push({
      dayNumber: 4,
      date: '2026-05-15',
      title: '京都东山',
      cityId: 'kyoto',
      items: [
        { id: 'd4-1', title: '清水寺', placeId: kyotoTarget.id },
        { id: 'd4-2', title: '伏见稻荷大社', placeId: kyotoSecond.id }
      ]
    });
    await storage.saveTrip(multiTrip);
    localStorage.setItem(storageKey, multiTrip.meta.id);

    const { MapPage } = await import('../src/pages/MapPage.tsx');
    const TestHost = ({ initialFocus }: { initialFocus: string | null }) => {
      const [cityId, setCityId] = useState<string | null>('rome');
      const [focusId, setFocusId] = useState<string | null>(initialFocus);
      return (
        <MapPage
          trip={multiTrip}
          storage={storage}
          effectiveThemeId={cityId === 'kyoto' ? 'japan-washi' : 'italy-terracotta'}
          activeCityId={cityId}
          focusPlaceId={focusId}
          onClearFocusPlace={() => setFocusId(null)}
          onSelectCity={setCityId}
          onOpenPlaceDetail={() => {}}
          onAddPlace={async () => {}}
          onImportKmlPlaces={async () => {}}
          onSaveHandDrawnMap={async () => {}}
          onToast={() => {}}
        />
      );
    };

    setViewSpy.mockClear();
    await act(async () => {
      root.render(<TestHost initialFocus={kyotoTarget.id} />);
    });
    await flushAsync(8);

    // Must have switched to Kyoto and called setView targeting Kiyomizu-dera's coordinates.
    expect(container.querySelector('[data-testid="map-pin-summary-card"]')?.textContent).toContain(
      '清水寺'
    );
    const targetedCall = setViewSpy.mock.calls.find(([latlng]) => {
      const pair = latlng as [number, number];
      return (
        Array.isArray(pair) &&
        Math.abs(pair[0] - kyotoTarget.coordinates.lat) < 0.0001 &&
        Math.abs(pair[1] - kyotoTarget.coordinates.lng) < 0.0001
      );
    });
    expect(targetedCall).toBeDefined();
  });
});
