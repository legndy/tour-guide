import { IDBFactory } from 'fake-indexeddb';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { MediaImage } from '../src/components/common/MediaImage.tsx';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import { validateTripArchive } from '../src/types/index.ts';
import type { TripArchive } from '../src/types/index.ts';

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
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flushAsync(rounds = 6): Promise<void> {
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

describe('Core Tour Guide UI Flows & IndexedDB Persistence', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storage: IndexedDbTripStorage;
  let storageKey: string;
  let createdUrls: string[];
  let revokedUrls: string[];

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    storageKey = `tg-active-test-${Math.random().toString(36).slice(2)}`;
    storage = new IndexedDbTripStorage({
      dbName: `tour-guide-ui-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    createdUrls = [];
    revokedUrls = [];
    URL.createObjectURL = vi.fn(() => {
      const next = `blob:mock-media-${createdUrls.length + 1}`;
      createdUrls.push(next);
      return next;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });
    window.scrollTo = vi.fn();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    storage.close();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.cssText = '';
    vi.restoreAllMocks();
  });

  async function mountApp() {
    await act(async () => {
      root.render(<App storage={storage} activeTripStorageKey={storageKey} />);
    });
    await waitForSelector(container, '[data-testid="day-tab-1"]');
  }

  it('seeds Rome sample trip, browses St. Peter highlights & Da Enzo dishes, and keeps single-city UI uncluttered', async () => {
    await mountApp();

    // Cold-start Rome sample trip loaded
    expect(container.textContent).toContain('罗马与梵蒂冈');
    expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');

    // Single-city/unsplit trip must NOT show redundant city filter bar
    expect(container.querySelector('[data-testid="city-filter-bar"]')).toBeNull();

    // Switch to Day 2 timeline
    const day2Tab = container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement;
    expect(day2Tab).not.toBeNull();
    await act(async () => {
      day2Tab.click();
    });
    expect(container.textContent).toContain('圣伯多禄大教堂');

    // Open St. Peter's Basilica detail -> verify Baldacchino & Pietà highlights + Maps link
    const openBasilica = container.querySelector(
      '[data-testid="open-place-place-st-peters-basilica"]'
    ) as HTMLButtonElement;
    await act(async () => {
      openBasilica.click();
    });
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();
    expect(container.textContent).toContain('贝尔尼尼青铜华盖');
    expect(container.textContent).toContain('米开朗基罗《哀悼基督》');
    const mapsLink = container.querySelector(
      '[data-testid="detail-maps-link"]'
    ) as HTMLAnchorElement;
    expect(mapsLink.href).toContain('https://www.google.com/maps/search/?api=1&query=');
    expect(mapsLink.target).toBe('_blank');
    expect(mapsLink.rel).toContain('noopener');
    expect(container.querySelector('img[src="./sample/bernini-baldacchino.svg"]')).not.toBeNull();

    // Return and inspect Da Enzo restaurant recommended dishes
    await act(async () => {
      (container.querySelector('[data-testid="detail-back-btn"]') as HTMLButtonElement).click();
    });
    const openEnzo = container.querySelector(
      '[data-testid="open-place-place-da-enzo"]'
    ) as HTMLButtonElement;
    await act(async () => {
      openEnzo.click();
    });
    expect(container.textContent).toContain('黑胡椒羊奶酪粗意面');
    expect(container.textContent).toContain('Tonarelli Cacio e Pepe');
    expect(container.textContent).toContain('犹太风味炸朝鲜蓟');
  });

  it('persists theme switches across full app remount', async () => {
    await mountApp();
    expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');

    // Open theme switcher & select Japan Washi
    await act(async () => {
      (container.querySelector('[data-testid="guide-theme-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="theme-option-japan-washi"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(6);
    expect(document.documentElement.getAttribute('data-theme')).toBe('japan-washi');

    // Simulate page reload by unmounting and remounting with same IndexedDB storage
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await mountApp();

    expect(document.documentElement.getAttribute('data-theme')).toBe('japan-washi');
    const saved = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(saved?.meta.themeId).toBe('japan-washi');
  });

  it('supports multi-city filtering, applies city theme overrides, and restores trip theme cleanly', async () => {
    const multiCityTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiCityTrip.meta.id = 'italy-multi-city-2026';
    multiCityTrip.meta.title = '罗马与威尼斯双城手账';
    multiCityTrip.meta.themeId = 'italy-terracotta';
    multiCityTrip.meta.themeOverride = { accentPrimary: '#993322' };
    multiCityTrip.guide.cities = [
      { id: 'rome', name: '罗马', summary: '古城石板路' },
      {
        id: 'venice',
        name: '威尼斯',
        summary: '运河水色与面具',
        themeId: 'egypt-lapis'
      }
    ];
    multiCityTrip.guide.days[0].cityId = 'rome';
    multiCityTrip.guide.days[1].cityId = 'venice';
    multiCityTrip.guide.days[2].cityId = 'rome';
    await storage.saveTrip(multiCityTrip);
    localStorage.setItem(storageKey, multiCityTrip.meta.id);

    await mountApp();
    expect(container.querySelector('[data-testid="city-filter-bar"]')).not.toBeNull();
    expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');
    expect(document.documentElement.style.getPropertyValue('--tg-accent-primary')).toBe('#993322');

    // Switch to Venice -> applies egypt-lapis and clears stale trip inline override
    await act(async () => {
      (container.querySelector('[data-testid="city-tab-venice"]') as HTMLButtonElement).click();
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('egypt-lapis');
    expect(document.documentElement.style.getPropertyValue('--tg-accent-primary')).toBe('');

    // Switch back to All -> cleanly restores italy-terracotta & trip override
    await act(async () => {
      (container.querySelector('[data-testid="city-tab-all"]') as HTMLButtonElement).click();
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');
    expect(document.documentElement.style.getPropertyValue('--tg-accent-primary')).toBe('#993322');
  });

  it('persists adding a new place, editing a highlight, and uploading an offline image Blob across remount', async () => {
    await mountApp();

    // 1. Add a new ad-hoc place to Day 1
    await act(async () => {
      (container.querySelector('[data-testid="open-add-place-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      setInputValue(
        container.querySelector('#add-place-name') as HTMLInputElement,
        '特莱维喷泉许愿池'
      );
      setInputValue(
        container.querySelector('#add-place-summary') as HTMLTextAreaElement,
        '傍晚灯光亮起后最有罗马氛围感。'
      );
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="submit-add-place-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(8);
    expect(container.textContent).toContain('特莱维喷泉许愿池');

    // 2. Navigate to Day 2 -> St. Peter's Basilica -> edit Baldacchino highlight & upload SVG image
    await act(async () => {
      (container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="open-place-place-st-peters-basilica"]'
        ) as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="edit-highlight-hl-bernini-baldacchino"]'
        ) as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      setInputValue(
        container.querySelector('#hl-summary') as HTMLTextAreaElement,
        '已补充现场观察：清晨九点阳光正好照亮螺旋青铜柱上的巴贝里尼蜜蜂。'
      );
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="submit-highlight-edit-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(8);
    expect(container.textContent).toContain('已补充现场观察：清晨九点阳光正好照亮');

    // Upload a local offline image for the Baldacchino highlight
    const svgBlob = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'],
      'baldacchino-photo.svg',
      { type: 'image/svg+xml' }
    );
    const fileInput = container.querySelector(
      '[data-testid="highlight-image-input-hl-bernini-baldacchino"]'
    ) as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [svgBlob], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(10);

    // Ensure Blob was persisted to IndexedDB and ObjectURL created for rendering
    const storedMedia = await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id);
    const uploaded = storedMedia.find((m) => m.fileName === 'baldacchino-photo.svg');
    expect(uploaded).toBeDefined();
    expect(createdUrls.length).toBeGreaterThanOrEqual(1);

    // Remount app (simulated refresh) and verify all edits & media ref survived
    await act(async () => {
      root.unmount();
    });
    expect(revokedUrls.length).toBeGreaterThanOrEqual(1);

    root = createRoot(container);
    await mountApp();
    expect(container.textContent).toContain('特莱维喷泉许愿池');

    await act(async () => {
      (container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="open-place-place-st-peters-basilica"]'
        ) as HTMLButtonElement
      ).click();
    });
    await flushAsync(8);
    expect(container.textContent).toContain('已补充现场观察：清晨九点阳光正好照亮');
    const restoredImg = container.querySelector(
      `img[data-media-id="${uploaded!.id}"]`
    ) as HTMLImageElement | null;
    expect(restoredImg).not.toBeNull();
  });

  it('manages hotels and transports in LogisticsPage and renders reserved nav slots cleanly', async () => {
    await mountApp();

    // Open Logistics page
    await act(async () => {
      (container.querySelector('[data-testid="nav-logistics"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Hotel Smeraldo Roma');
    expect(container.textContent).toContain('FR 9614');

    // Add a new hotel and confirm persistence
    await act(async () => {
      (
        container.querySelector('[data-testid="add-accommodation-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      setInputValue(container.querySelector('#acc-name') as HTMLInputElement, 'Casa Monti Roma');
      setInputValue(
        container.querySelector('#acc-address') as HTMLInputElement,
        'Via Panisperna, 210, Roma'
      );
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="submit-accommodation-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(8);
    expect(container.textContent).toContain('Casa Monti Roma');
    const tripAfterAdd = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(tripAfterAdd?.guide.accommodations.some((a) => a.name === 'Casa Monti Roma')).toBe(true);

    // Delete original hotel and confirm removal
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="delete-accommodation-acc-hotel-smeraldo"]'
        ) as HTMLButtonElement
      ).click();
    });
    await flushAsync(6);
    expect(container.textContent).not.toContain('Hotel Smeraldo Roma');

    // Verify reserved slots: map, journal, memory & import/export modal
    await act(async () => {
      (container.querySelector('[data-testid="nav-map"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-slot="map-mount"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="nav-journal"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-slot="journal-mount"]')).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="nav-memory"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-slot="memory-mount"]')).not.toBeNull();

    await act(async () => {
      (
        container.querySelector('[data-testid="sidebar-import-export-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(container.querySelector('[data-testid="import-export-modal"]')).not.toBeNull();
  });

  it('deletes day-referenced highlight cleanly and blocks deletion when referenced by journal entries (C1)', async () => {
    await mountApp();

    // Open Day 2 -> St. Peter's Basilica
    await act(async () => {
      (container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="open-place-place-st-peters-basilica"]'
        ) as HTMLButtonElement
      ).click();
    });
    await flushAsync(4);

    // 1. Deleting hl-st-peters-dome (referenced in day.items[].highlightIds only) succeeds & cleans refs
    const deleteDomeBtn = container.querySelector(
      '[data-testid="delete-highlight-hl-st-peters-dome"]'
    ) as HTMLButtonElement;
    expect(deleteDomeBtn).not.toBeNull();
    await act(async () => {
      deleteDomeBtn.click();
    });
    await flushAsync(8);

    expect(container.querySelector('[data-testid="highlight-card-hl-st-peters-dome"]')).toBeNull();
    const afterDomeDelete = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(afterDomeDelete).not.toBeNull();
    expect(validateTripArchive(afterDomeDelete!).ok).toBe(true);
    const basilicaAfter = afterDomeDelete!.guide.places.find(
      (p) => p.id === 'place-st-peters-basilica'
    );
    expect(basilicaAfter?.highlights?.some((h) => h.id === 'hl-st-peters-dome')).toBe(false);
    const day2Item = afterDomeDelete!.guide.days[1].items.find(
      (it) => it.placeId === 'place-st-peters-basilica'
    );
    expect(day2Item?.highlightIds).not.toContain('hl-st-peters-dome');

    // 2. Deleting hl-bernini-baldacchino (referenced by journal.entries[0]) is safely refused with toast
    const deleteBaldacchinoBtn = container.querySelector(
      '[data-testid="delete-highlight-hl-bernini-baldacchino"]'
    ) as HTMLButtonElement;
    expect(deleteBaldacchinoBtn).not.toBeNull();
    await act(async () => {
      deleteBaldacchinoBtn.click();
    });
    await flushAsync(8);

    expect(
      container.querySelector('[data-testid="highlight-card-hl-bernini-baldacchino"]')
    ).not.toBeNull();
    expect(container.textContent).toContain('该看点已被现场随笔引用');
    const afterBlocked = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(
      afterBlocked!.guide.places
        .find((p) => p.id === 'place-st-peters-basilica')
        ?.highlights?.some((h) => h.id === 'hl-bernini-baldacchino')
    ).toBe(true);
    expect(afterBlocked!.journal.entries[0].highlightId).toBe('hl-bernini-baldacchino');
  });

  it('cleans up orphan media Blobs, keeps secondary highlight images, and handles concurrent updates (m4, m6)', async () => {
    // Seed a trip whose highlight has 2 images (main + extra)
    const seededTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    const basilica = seededTrip.guide.places.find((p) => p.id === 'place-st-peters-basilica')!;
    const pieta = basilica.highlights!.find((h) => h.id === 'hl-michelangelo-pieta')!;
    pieta.images = [
      { src: './sample/pieta-sculpture.svg', alt: '哀悼基督主图' },
      { src: './sample/st-peters-basilica.svg', alt: '教堂附加参考图' }
    ];
    await storage.saveTrip(seededTrip);
    localStorage.setItem(storageKey, seededTrip.meta.id);

    await mountApp();

    // 1. Cancel AddPlaceModal after picking an image -> uncommitted Blob must be deleted
    await act(async () => {
      (container.querySelector('[data-testid="open-add-place-btn"]') as HTMLButtonElement).click();
    });
    const canceledFile = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>'],
      'canceled-place.svg',
      { type: 'image/svg+xml' }
    );
    const addPlaceInput = container.querySelector(
      '[data-testid="add-place-image-input"]'
    ) as HTMLInputElement;
    Object.defineProperty(addPlaceInput, 'files', { value: [canceledFile], configurable: true });
    await act(async () => {
      addPlaceInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(6);
    expect(
      (await storage.listMediaByTrip(seededTrip.meta.id)).some(
        (m) => m.fileName === 'canceled-place.svg'
      )
    ).toBe(true);

    const cancelBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '取消'
    ) as HTMLButtonElement;
    await act(async () => {
      cancelBtn.click();
    });
    await flushAsync(8);
    expect(
      (await storage.listMediaByTrip(seededTrip.meta.id)).some(
        (m) => m.fileName === 'canceled-place.svg'
      )
    ).toBe(false);

    // 2. Open St. Peter's Basilica & trigger TWO rapid highlight image uploads concurrently (m6)
    await act(async () => {
      (container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="open-place-place-st-peters-basilica"]'
        ) as HTMLButtonElement
      ).click();
    });
    await flushAsync(6);

    const file1 = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"></svg>'],
      'pieta-v1.svg',
      { type: 'image/svg+xml' }
    );
    const file2 = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14"></svg>'],
      'dome-v1.svg',
      { type: 'image/svg+xml' }
    );
    const pietaInput = container.querySelector(
      '[data-testid="highlight-image-input-hl-michelangelo-pieta"]'
    ) as HTMLInputElement;
    const domeInput = container.querySelector(
      '[data-testid="highlight-image-input-hl-st-peters-dome"]'
    ) as HTMLInputElement;
    Object.defineProperty(pietaInput, 'files', { value: [file1], configurable: true });
    Object.defineProperty(domeInput, 'files', { value: [file2], configurable: true });
    await act(async () => {
      pietaInput.dispatchEvent(new Event('change', { bubbles: true }));
      domeInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(14);

    // Both concurrent updates must survive, AND pieta's secondary image must be preserved!
    const afterConcurrent = await storage.getTrip(seededTrip.meta.id);
    const savedBasilica = afterConcurrent!.guide.places.find(
      (p) => p.id === 'place-st-peters-basilica'
    )!;
    const savedPieta = savedBasilica.highlights!.find((h) => h.id === 'hl-michelangelo-pieta')!;
    const savedDome = savedBasilica.highlights!.find((h) => h.id === 'hl-st-peters-dome')!;
    const mediaList1 = await storage.listMediaByTrip(seededTrip.meta.id);
    const pietaV1 = mediaList1.find((m) => m.fileName === 'pieta-v1.svg');
    const domeV1 = mediaList1.find((m) => m.fileName === 'dome-v1.svg');
    expect(pietaV1).toBeDefined();
    expect(domeV1).toBeDefined();
    expect(savedPieta.images?.length).toBe(2);
    expect(savedPieta.images?.[0].mediaId).toBe(pietaV1!.id);
    expect(savedPieta.images?.[1].src).toBe('./sample/st-peters-basilica.svg');
    expect(savedDome.images?.[0].mediaId).toBe(domeV1!.id);

    // 3. Replace pieta-v1 with pieta-v2 -> pieta-v1 orphan Blob must be deleted from IndexedDB
    const file3 = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>'],
      'pieta-v2.svg',
      { type: 'image/svg+xml' }
    );
    Object.defineProperty(pietaInput, 'files', { value: [file3], configurable: true });
    await act(async () => {
      pietaInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(12);

    const mediaList2 = await storage.listMediaByTrip(seededTrip.meta.id);
    expect(mediaList2.some((m) => m.fileName === 'pieta-v1.svg')).toBe(false);
    expect(mediaList2.some((m) => m.fileName === 'pieta-v2.svg')).toBe(true);

    // Sample media referenced by journal.media must stay intact even after replacing highlight images
    const savedSampleMedia = await storage.saveMedia({
      id: 'media-sample-baldacchino-sketch',
      tripId: seededTrip.meta.id,
      kind: 'photo',
      mimeType: 'image/svg+xml',
      fileName: 'bernini-baldacchino.svg',
      blob: new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/svg+xml' }),
      capturedAt: new Date().toISOString()
    });
    const baldacchinoInput = container.querySelector(
      '[data-testid="highlight-image-input-hl-bernini-baldacchino"]'
    ) as HTMLInputElement;
    const baldacchinoReplacement = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"></svg>'],
      'baldacchino-v2.svg',
      { type: 'image/svg+xml' }
    );
    Object.defineProperty(baldacchinoInput, 'files', {
      value: [baldacchinoReplacement],
      configurable: true
    });
    await act(async () => {
      baldacchinoInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(10);

    const mediaList3 = await storage.listMediaByTrip(seededTrip.meta.id);
    expect(mediaList3.some((m) => m.id === savedSampleMedia.id)).toBe(true);
    expect(mediaList3.some((m) => m.fileName === 'baldacchino-v2.svg')).toBe(true);

    // 4. In HighlightEditorModal, replacing main image preserves secondary image and Cancel cleans up staged Blob
    await act(async () => {
      (
        container.querySelector('[data-testid="edit-highlight-hl-michelangelo-pieta"]') as HTMLButtonElement
      ).click();
    });
    const modalFileInput = container.querySelector(
      '[data-testid="highlight-editor-image-input"]'
    ) as HTMLInputElement;
    const modalStagedFile = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"></svg>'],
      'pieta-modal-canceled.svg',
      { type: 'image/svg+xml' }
    );
    Object.defineProperty(modalFileInput, 'files', {
      value: [modalStagedFile],
      configurable: true
    });
    await act(async () => {
      modalFileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(6);
    expect(
      container.querySelectorAll('[data-testid="highlight-editor-modal"] .tg-gallery-item').length
    ).toBe(2);
    expect(
      (await storage.listMediaByTrip(seededTrip.meta.id)).some(
        (m) => m.fileName === 'pieta-modal-canceled.svg'
      )
    ).toBe(true);

    const cancelHlBtn = Array.from(
      container.querySelectorAll('[data-testid="highlight-editor-modal"] button')
    ).find((b) => b.textContent?.trim() === '取消') as HTMLButtonElement;
    await act(async () => {
      cancelHlBtn.click();
    });
    await flushAsync(8);
    const mediaList4 = await storage.listMediaByTrip(seededTrip.meta.id);
    expect(mediaList4.some((m) => m.fileName === 'pieta-modal-canceled.svg')).toBe(false);
    // Previously committed pieta-v2 must remain untouched
    expect(mediaList4.some((m) => m.fileName === 'pieta-v2.svg')).toBe(true);
  });

  it('shows failure fallback copy instead of loading copy when media Blob is missing (m5)', async () => {
    await act(async () => {
      root.render(
        <MediaImage
          image={{ src: 'media:missing-blob-id', mediaId: 'missing-blob-id', alt: '缺失配图' }}
          storage={storage}
        />
      );
    });
    await flushAsync(6);

    const fallback = container.querySelector('.tg-media-fallback') as HTMLDivElement | null;
    expect(fallback).not.toBeNull();
    expect(fallback?.getAttribute('data-media-status')).toBe('error');
    expect(fallback?.textContent).toContain('离线图片不可用或加载失败');
    expect(fallback?.textContent).not.toContain('载入中');
  });

  it('serializes trip creation and deletion with in-flight trip updates (m1)', async () => {
    const baseTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    const secondTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    secondTrip.meta.id = 'trip-second-m1';
    secondTrip.meta.title = '佛罗伦萨短途';
    secondTrip.meta.updatedAt = '2026-05-01T10:00:00.000Z';
    await storage.saveTrip(baseTrip);
    await storage.saveTrip(secondTrip);
    localStorage.setItem(storageKey, baseTrip.meta.id);

    await mountApp();

    // Open Trips page
    await act(async () => {
      (container.querySelector('[data-testid="nav-trips"]') as HTMLButtonElement).click();
    });

    // Delay the first saveTrip call (triggered by theme switch)
    let resolveFirstSave!: () => void;
    const firstSaveGate = new Promise<void>((resolve) => {
      resolveFirstSave = resolve;
    });
    const origSaveTrip = storage.saveTrip.bind(storage);
    const origDeleteTrip = storage.deleteTrip.bind(storage);
    let saveCalls = 0;
    const deleteSpy = vi.spyOn(storage, 'deleteTrip').mockImplementation(async (id) => {
      return origDeleteTrip(id);
    });
    vi.spyOn(storage, 'saveTrip').mockImplementation(async (trip) => {
      saveCalls += 1;
      if (saveCalls === 1) {
        await firstSaveGate;
      }
      return origSaveTrip(trip);
    });

    // Trigger theme switch (in-flight saveTrip) then immediately delete the active trip
    await act(async () => {
      (container.querySelector('[data-testid="studio-theme-japan-washi"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector(
          `[data-testid="delete-trip-${SAMPLE_ROME_TRIP.meta.id}"]`
        ) as HTMLButtonElement
      ).click();
    });
    await flushAsync(4);

    // Delete must wait in queue until the in-flight save finishes
    expect(deleteSpy).not.toHaveBeenCalled();

    // Release the in-flight save and drain queue
    resolveFirstSave();
    await flushAsync(10);

    // Deleted trip must NOT be resurrected by the earlier saveTrip
    expect(deleteSpy).toHaveBeenCalledWith(SAMPLE_ROME_TRIP.meta.id);
    expect(await storage.getTrip(SAMPLE_ROME_TRIP.meta.id)).toBeNull();
    const remaining = await storage.listTrips();
    expect(remaining.map((t) => t.meta.id)).toEqual([secondTrip.meta.id]);

    // Now test serialization of theme update followed immediately by createTrip
    let resolveThemeSave!: () => void;
    const themeSaveGate = new Promise<void>((resolve) => {
      resolveThemeSave = resolve;
    });
    saveCalls = 0;
    vi.mocked(storage.saveTrip).mockImplementation(async (trip) => {
      saveCalls += 1;
      if (saveCalls === 1) {
        await themeSaveGate;
      }
      return origSaveTrip(trip);
    });

    await act(async () => {
      (container.querySelector('[data-testid="studio-theme-egypt-lapis"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="open-create-trip-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      setInputValue(container.querySelector('#new-trip-title') as HTMLInputElement, '京都秋旅');
      setInputValue(container.querySelector('#new-trip-destination') as HTMLInputElement, '京都');
    });
    await act(async () => {
      (container.querySelector('[data-testid="submit-create-trip-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(4);
    expect(saveCalls).toBe(1);

    resolveThemeSave();
    await flushAsync(12);

    const allTrips = await storage.listTrips();
    expect(allTrips.some((t) => t.meta.title === '京都秋旅')).toBe(true);
    expect(allTrips.find((t) => t.meta.id === secondTrip.meta.id)?.meta.themeId).toBe(
      'egypt-lapis'
    );
    expect(container.textContent).toContain('京都秋旅');
  });

  it('catches persistence errors with toast feedback in theme switch, add day, and delete trip (m2)', async () => {
    const baseTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    const secondTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    secondTrip.meta.id = 'trip-second-m2';
    secondTrip.meta.title = '那不勒斯备选';
    secondTrip.meta.updatedAt = '2026-05-01T10:00:00.000Z';
    await storage.saveTrip(baseTrip);
    await storage.saveTrip(secondTrip);
    localStorage.setItem(storageKey, baseTrip.meta.id);

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      await mountApp();
      const origSaveTrip = storage.saveTrip.bind(storage);
      vi.spyOn(storage, 'saveTrip').mockRejectedValue(new Error('QuotaExceededError'));
      vi.spyOn(storage, 'deleteTrip').mockRejectedValue(new Error('DeleteBlockedError'));

      // 1. Theme switch failure shows toast instead of unhandled rejection
      await act(async () => {
        (container.querySelector('[data-testid="guide-theme-btn"]') as HTMLButtonElement).click();
      });
      await act(async () => {
        (
          container.querySelector('[data-testid="theme-option-japan-washi"]') as HTMLButtonElement
        ).click();
      });
      await flushAsync(8);
      expect(container.textContent).toContain('切换主题失败：QuotaExceededError');
      expect(document.documentElement.getAttribute('data-theme')).toBe('italy-terracotta');

      // Close modal
      await act(async () => {
        const doneBtn = Array.from(
          container.querySelectorAll('[data-testid="theme-switcher-modal"] button')
        ).find((b) => b.textContent?.trim() === '完成') as HTMLButtonElement;
        doneBtn.click();
      });

      // 2. Add day failure shows toast and does NOT create a ghost day tab
      const addDayBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('新增一天')
      ) as HTMLButtonElement;
      await act(async () => {
        addDayBtn.click();
      });
      await flushAsync(8);
      expect(container.textContent).toContain('新增日程失败：QuotaExceededError');
      expect(container.querySelector('[data-testid="day-tab-4"]')).toBeNull();

      // 3. Delete trip failure shows toast and keeps both trips
      await act(async () => {
        (container.querySelector('[data-testid="nav-trips"]') as HTMLButtonElement).click();
      });
      await act(async () => {
        (
          container.querySelector(`[data-testid="delete-trip-${secondTrip.meta.id}"]`) as HTMLButtonElement
        ).click();
      });
      await flushAsync(8);
      expect(container.textContent).toContain('删除行程失败：DeleteBlockedError');
      expect(
        container.querySelector(`[data-testid="trip-card-${secondTrip.meta.id}"]`)
      ).not.toBeNull();

      expect(unhandled).toEqual([]);
      vi.mocked(storage.saveTrip).mockImplementation(origSaveTrip);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('opens place detail when clicking timeline card body without triggering on nav link click (m3)', async () => {
    await mountApp();

    await act(async () => {
      (container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement).click();
    });

    const cards = Array.from(container.querySelectorAll('.tg-stop-card-interactive'));
    const basilicaCard = cards.find((el) => el.textContent?.includes('圣伯多禄大教堂'));
    expect(basilicaCard).toBeDefined();

    // Clicking the external navigation link inside the card must NOT open the detail page
    const navLink = basilicaCard!.querySelector('a[target="_blank"]') as HTMLAnchorElement;
    expect(navLink).not.toBeNull();
    navLink.addEventListener('click', (e) => e.preventDefault());
    await act(async () => {
      navLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-testid="stop-detail-page"]')).toBeNull();

    // Clicking the card title/body opens the detail page
    const titleEl = basilicaCard!.querySelector('.tg-stop-title') as HTMLElement;
    await act(async () => {
      titleEl.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();
    expect(container.textContent).toContain('贝尔尼尼青铜华盖');
  });

  it('shows active city theme override notice in TripListPage theme studio (m5)', async () => {
    const multiCityTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiCityTrip.meta.id = 'italy-multi-studio-m5';
    multiCityTrip.meta.themeId = 'italy-terracotta';
    multiCityTrip.guide.cities = [
      { id: 'rome', name: '罗马' },
      { id: 'venice', name: '威尼斯', themeId: 'egypt-lapis' }
    ];
    multiCityTrip.guide.days[0].cityId = 'rome';
    multiCityTrip.guide.days[1].cityId = 'venice';
    await storage.saveTrip(multiCityTrip);
    localStorage.setItem(storageKey, multiCityTrip.meta.id);

    await mountApp();

    // Switch to Venice (has themeId override)
    await act(async () => {
      (container.querySelector('[data-testid="city-tab-venice"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="nav-trips"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('当前正在浏览城市「威尼斯」');
    expect(container.textContent).toContain('选择新主题将更新整趟行程的默认主题');

    // Return to All cities -> notice disappears in TripListPage
    await act(async () => {
      (container.querySelector('[data-testid="nav-guide"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="city-tab-all"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="nav-trips"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).not.toContain('当前正在浏览城市「威尼斯」');
  });
});
