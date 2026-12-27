import { IDBFactory } from 'fake-indexeddb';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import { isValidIsoDateTime, validateTripArchive } from '../src/types/index.ts';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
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

class MockTrack {
  stop = vi.fn();
}

class MockMediaRecorder {
  static isTypeSupported(mimeType: string) {
    return mimeType === 'audio/webm;codecs=opus' || mimeType === 'audio/webm';
  }
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;

  constructor(_stream: MediaStream, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? 'audio/webm';
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    setTimeout(() => {
      this.ondataavailable?.({
        data: new Blob([new Uint8Array(512)], { type: this.mimeType })
      });
      this.onstop?.();
    }, 5);
  }
}

describe('Field Journal Flows: StopDetail, NotesPage Timeline, Lightbox, Audio & Map Sync', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storage: IndexedDbTripStorage;
  let storageKey: string;
  let createdUrls: string[];
  let revokedUrls: string[];
  let originalOnLine: PropertyDescriptor | undefined;
  let origMediaRecorder: unknown;
  let origMediaDevices: PropertyDescriptor | undefined;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    storageKey = `tg-notes-test-${Math.random().toString(36).slice(2)}`;
    storage = new IndexedDbTripStorage({
      dbName: `tour-guide-notes-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    createdUrls = [];
    revokedUrls = [];
    URL.createObjectURL = vi.fn(() => {
      const next = `blob:notes-media-${createdUrls.length + 1}`;
      createdUrls.push(next);
      return next;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });
    window.scrollTo = vi.fn();
    originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    origMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    origMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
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
    if (origMediaRecorder === undefined) {
      delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    } else {
      (globalThis as { MediaRecorder?: unknown }).MediaRecorder = origMediaRecorder;
    }
    if (origMediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', origMediaDevices);
    } else {
      delete (navigator as { mediaDevices?: unknown }).mediaDevices;
    }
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

  it('appends text + photo + voice on StopDetailPage, restores across remount, previews lightbox, and deletes orphan media cleanly', async () => {
    const track = new MockTrack();
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = MockMediaRecorder;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) },
      configurable: true
    });

    await mountApp();

    // Open Day 2 -> St. Peter's Basilica
    await act(async () => {
      (container.querySelector('[data-testid="day-tab-2"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="open-place-place-st-peters-basilica"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(6);

    // Embedded journal section already shows the seeded Rome entry
    expect(container.querySelector('[data-testid="place-journal-section"]')).not.toBeNull();
    expect(container.textContent).toContain('穹顶光柱打在青铜华盖上的那一刻');

    // Open inline composer
    await act(async () => {
      (container.querySelector('[data-testid="place-journal-add-btn"]') as HTMLButtonElement).click();
    });

    // Type note text
    await act(async () => {
      setInputValue(
        container.querySelector('[data-testid="place-journal-editor-text"]') as HTMLTextAreaElement,
        '在圣伯多禄穹顶内圈吹着微风，俯瞰整个中殿真是安静又震撼。'
      );
    });

    // Attach 2 SVG photos via multi-select gallery input
    const galleryInput = container.querySelector(
      '[data-testid="place-journal-editor-gallery-input"]'
    ) as HTMLInputElement;
    const p1 = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"></svg>'],
      'dome-1.svg',
      { type: 'image/svg+xml' }
    );
    const p2 = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"></svg>'],
      'dome-2.svg',
      { type: 'image/svg+xml' }
    );
    Object.defineProperty(galleryInput, 'files', { value: [p1, p2], configurable: true });
    await act(async () => {
      galleryInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(8);

    // Record an offline voice note
    await act(async () => {
      (container.querySelector('[data-testid="recorder-start-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(4);
    expect(container.querySelector('[data-testid="recorder-stop-btn"]')).not.toBeNull();
    await act(async () => {
      (container.querySelector('[data-testid="recorder-stop-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(10);
    expect(track.stop).toHaveBeenCalledTimes(1);

    // Save entry
    await act(async () => {
      (container.querySelector('[data-testid="place-journal-editor-submit-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(10);

    expect(container.textContent).toContain('在圣伯多禄穹顶内圈吹着微风');
    const savedTrip = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(savedTrip).not.toBeNull();
    expect(validateTripArchive(savedTrip!).ok).toBe(true);

    const createdEntry = savedTrip!.journal.entries.find((e) =>
      e.text.includes('圣伯多禄穹顶内圈')
    );
    expect(createdEntry).toBeDefined();
    expect(createdEntry!.placeId).toBe('place-st-peters-basilica');
    expect(createdEntry!.mediaIds.length).toBe(3); // 2 photos + 1 audio
    expect(isValidIsoDateTime(createdEntry!.recordedAt)).toBe(true);

    // Verify all 3 media records are persisted in IndexedDB with packagePath
    for (const id of createdEntry!.mediaIds) {
      const meta = savedTrip!.journal.media.find((m) => m.id === id);
      expect(meta?.packagePath).toMatch(/^media\//);
      expect(await storage.getMedia(id)).not.toBeNull();
    }

    // Remount to simulate offline restart/refresh
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await mountApp();
    await act(async () => {
      (container.querySelector('[data-testid="nav-journal"]') as HTMLButtonElement).click();
    });
    await flushAsync(8);

    expect(container.querySelector('[data-slot="journal-mount"]')).not.toBeNull();
    expect(container.textContent).toContain('在圣伯多禄穹顶内圈吹着微风');

    // Open photo lightbox and navigate via keyboard ArrowRight + Escape
    const firstPhotoId = savedTrip!.journal.media.find(
      (m) => m.kind === 'photo' && createdEntry!.mediaIds.includes(m.id)
    )!.id;
    await act(async () => {
      (container.querySelector(`[data-testid="journal-photo-thumb-${firstPhotoId}"]`) as HTMLButtonElement).click();
    });
    await flushAsync(4);
    expect(container.querySelector('[data-testid="photo-lightbox"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="photo-lightbox-counter"]')?.textContent).toBe(
      '1 / 2'
    );

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });
    expect(container.querySelector('[data-testid="photo-lightbox-counter"]')?.textContent).toBe(
      '2 / 2'
    );

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="photo-lightbox"]')).toBeNull();

    // Delete the newly created entry -> all 3 unreferenced Blobs must be cleaned from IndexedDB
    await act(async () => {
      (
        container.querySelector(`[data-testid="journal-delete-btn-${createdEntry!.id}"]`) as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector(`[data-testid="journal-confirm-delete-btn-${createdEntry!.id}"]`) as HTMLButtonElement
      ).click();
    });
    await flushAsync(10);

    const afterDelete = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(validateTripArchive(afterDelete!).ok).toBe(true);
    for (const id of createdEntry!.mediaIds) {
      expect(afterDelete!.journal.media.some((m) => m.id === id)).toBe(false);
      expect(await storage.getMedia(id)).toBeNull();
    }

    // Deleting the seeded entry referenced by trip.memory must be safely blocked with toast feedback
    // and preserve both the entry and its media Blob without throwing unhandled rejections.
    await act(async () => {
      (
        container.querySelector('[data-testid="journal-delete-btn-jr-st-peters-baldacchino"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="journal-confirm-delete-btn-jr-st-peters-baldacchino"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(10);
    expect(container.textContent).toContain('该随手记已被精编回忆章节引用');
    const afterSeedDeleteAttempt = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(validateTripArchive(afterSeedDeleteAttempt!).ok).toBe(true);
    expect(
      afterSeedDeleteAttempt!.journal.entries.some((e) => e.id === 'jr-st-peters-baldacchino')
    ).toBe(true);
    expect(await storage.getMedia('media-sample-baldacchino-sketch')).not.toBeNull();
  });

  it('creates freeform notes via NotesPage and global FAB, filters timeline, attaches a place later, and cleans canceled staged photos', async () => {
    await mountApp();

    // Global quick note FAB creates a freeform note from GuidePage
    await act(async () => {
      (container.querySelector('[data-testid="global-quick-note-fab"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="quick-note-modal"]')).not.toBeNull();

    // Attach a photo and cancel -> staged Blob must be deleted
    const galleryInput = container.querySelector(
      '[data-testid="quick-note-editor-gallery-input"]'
    ) as HTMLInputElement;
    const tempFile = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'],
      'temp-cancel.svg',
      { type: 'image/svg+xml' }
    );
    Object.defineProperty(galleryInput, 'files', { value: [tempFile], configurable: true });
    await act(async () => {
      galleryInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(8);
    const mediaCountBeforeCancel = (await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id)).length;
    expect(mediaCountBeforeCancel).toBe(3); // 2 seeded + 1 staged

    await act(async () => {
      (container.querySelector('[data-testid="quick-note-editor-cancel-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(8);
    expect((await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id)).length).toBe(2);

    // Open NotesPage and create a freeform note on Day 1
    await act(async () => {
      (container.querySelector('[data-testid="nav-journal"]') as HTMLButtonElement).click();
    });
    await flushAsync(6);

    await act(async () => {
      (container.querySelector('[data-testid="notes-quick-add-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      setInputValue(
        container.querySelector('[data-testid="notes-inline-editor-text"]') as HTMLTextAreaElement,
        '在火车上突然想到罗马的喷泉水喝起来好甜。'
      );
      setInputValue(
        container.querySelector('[data-testid="notes-inline-editor-day-select"]') as HTMLSelectElement,
        '1'
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="notes-inline-editor-submit-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(8);

    // Filter: freeform only
    await act(async () => {
      (container.querySelector('[data-testid="notes-filter-freeform"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('火车上突然想到罗马的喷泉水');
    expect(container.textContent).not.toContain('穹顶光柱打在青铜华盖上的那一刻');

    // Filter: audio only (shows seeded Tiber ambient entry)
    await act(async () => {
      (container.querySelector('[data-testid="notes-filter-audio"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('顺路偶遇的河畔夕阳与手风琴');
    expect(container.textContent).not.toContain('火车上突然想到罗马的喷泉水');

    // Filter: Day 1
    await act(async () => {
      (container.querySelector('[data-testid="notes-filter-all"]') as HTMLButtonElement).click();
      (container.querySelector('[data-testid="notes-day-1"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('火车上突然想到罗马的喷泉水');
    expect(container.textContent).not.toContain('顺路偶遇的河畔夕阳与手风琴');

    // Re-attach the freeform note to Pantheon via edit modal
    const trip = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    const note = trip!.journal.entries.find((e) => e.text.includes('喷泉水'))!;
    await act(async () => {
      (container.querySelector(`[data-testid="journal-attach-btn-${note.id}"]`) as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="modal-journal-editor-mode-place"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      setInputValue(
        container.querySelector('[data-testid="modal-journal-editor-place-select"]') as HTMLSelectElement,
        'place-pantheon'
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="modal-journal-editor-submit-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(8);

    const updated = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(updated!.journal.entries.find((e) => e.id === note.id)?.placeId).toBe('place-pantheon');
    expect(validateTripArchive(updated!).ok).toBe(true);
  });

  it('shows graceful Chinese guidance when recorder is unavailable without crashing', async () => {
    delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    await mountApp();
    await act(async () => {
      (container.querySelector('[data-testid="nav-journal"]') as HTMLButtonElement).click();
    });
    await flushAsync(4);
    await act(async () => {
      (container.querySelector('[data-testid="notes-quick-add-btn"]') as HTMLButtonElement).click();
    });

    const hint = container.querySelector('[data-testid="recorder-hint"]');
    expect(hint).not.toBeNull();
    expect(hint?.textContent).toContain('不支持原生离线录音');
  });

  it('syncs place note-count badges and geolocated freeform note markers on MapPage', async () => {
    await mountApp();

    // Open MapPage (offline -> schematic map)
    await act(async () => {
      (container.querySelector('[data-testid="nav-map"]') as HTMLButtonElement).click();
    });
    await flushAsync(6);

    // Seeded entry jr-st-peters-baldacchino attaches to place-st-peters-basilica -> badge "1"
    const badge = container.querySelector(
      '[data-testid="map-pin-note-badge-place-st-peters-basilica"]'
    );
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe('1');

    // Click St. Peter's pin -> summary card shows "1 条随手记"
    await act(async () => {
      (
        container.querySelector('[data-testid="map-pin-place-st-peters-basilica"]') as HTMLButtonElement
      ).click();
    });
    expect(
      container.querySelector('[data-testid="map-pin-summary-notes-badge"]')?.textContent
    ).toContain('1 条随手记');

    // Seeded geolocated freeform note appears as a gentle map-note-pin
    const freeformPin = container.querySelector(
      '[data-testid="map-note-pin-jr-tiber-bookstall-freeform"]'
    ) as HTMLButtonElement | null;
    expect(freeformPin).not.toBeNull();

    // Clicking the freeform note pin opens its summary card and jumps to NotesPage
    await act(async () => {
      freeformPin!.click();
    });
    expect(container.querySelector('[data-testid="map-note-summary-card"]')?.textContent).toContain(
      '台伯河畔不知名的旧书摊'
    );
    await act(async () => {
      (container.querySelector('[data-testid="map-note-open-journal-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(6);
    expect(container.querySelector('[data-testid="notes-page"]')).not.toBeNull();
    expect(container.textContent).toContain('顺路偶遇的河畔夕阳与手风琴');
  });

  it('pauses other active AudioPlayer instances for mutually exclusive playback and revokes Object URLs on unmount', async () => {
    const { AudioPlayer } = await import('../src/components/notes/AudioPlayer.tsx');
    const a1 = await storage.saveMedia({
      id: 'audio-mutex-1',
      tripId: SAMPLE_ROME_TRIP.meta.id,
      kind: 'audio',
      mimeType: 'audio/wav',
      fileName: 'a1.wav',
      blob: new Blob([new Uint8Array(64)], { type: 'audio/wav' })
    });
    const a2 = await storage.saveMedia({
      id: 'audio-mutex-2',
      tripId: SAMPLE_ROME_TRIP.meta.id,
      kind: 'audio',
      mimeType: 'audio/wav',
      fileName: 'a2.wav',
      blob: new Blob([new Uint8Array(64)], { type: 'audio/wav' })
    });

    const pausedEls: HTMLMediaElement[] = [];
    const origPauseDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'paused');
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      pausedEls.push(this);
      Object.defineProperty(this, 'paused', { value: true, configurable: true });
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { value: false, configurable: true });
    });

    try {
      await act(async () => {
        root.render(
          <div>
            <AudioPlayer
              attachment={{
                id: a1.id,
                kind: 'audio',
                mimeType: a1.mimeType,
                fileName: a1.fileName,
                durationSec: 5,
                capturedAt: '2026-05-12T10:00:00+02:00'
              }}
              storage={storage}
            />
            <AudioPlayer
              attachment={{
                id: a2.id,
                kind: 'audio',
                mimeType: a2.mimeType,
                fileName: a2.fileName,
                durationSec: 8,
                capturedAt: '2026-05-12T10:01:00+02:00'
              }}
              storage={storage}
            />
          </div>
        );
      });
      await flushAsync(6);

      const audios = container.querySelectorAll('audio');
      expect(audios.length).toBe(2);
      const createdCount = createdUrls.length;
      expect(createdCount).toBe(2);

      // Start first track
      await act(async () => {
        (container.querySelector('[data-testid="audio-toggle-audio-mutex-1"]') as HTMLButtonElement).click();
      });
      // Start second track -> must pause first track
      pausedEls.length = 0;
      await act(async () => {
        (container.querySelector('[data-testid="audio-toggle-audio-mutex-2"]') as HTMLButtonElement).click();
      });
      expect(pausedEls).toContain(audios[0]);

      // Unmount revokes both Object URLs
      const beforeUnmount = revokedUrls.length;
      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);
      expect(revokedUrls.length - beforeUnmount).toBeGreaterThanOrEqual(2);
    } finally {
      if (origPauseDesc) {
        Object.defineProperty(HTMLMediaElement.prototype, 'paused', origPauseDesc);
      }
    }
  });

  it('cleans up late-resolving photo and voice Blobs when JournalEntryEditor unmounts or cancels mid-save (m1)', async () => {
    const { JournalEntryEditor } = await import('../src/components/notes/JournalEntryEditor.tsx');

    const createDeferred = () => {
      let resolve!: () => void;
      const promise = new Promise<void>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    };

    const origSaveMedia = storage.saveMedia.bind(storage);
    const deleteSpy = vi.spyOn(storage, 'deleteMedia');

    // Case 1: Photo saveMedia finishes AFTER unmount -> must delete orphaned Blob immediately.
    const photoGate = createDeferred();
    const saveSpy = vi.spyOn(storage, 'saveMedia').mockImplementationOnce(async (input) => {
      const saved = await origSaveMedia(input);
      await photoGate.promise;
      return saved;
    });

    await act(async () => {
      root.render(
        <JournalEntryEditor
          tripId={SAMPLE_ROME_TRIP.meta.id}
          storage={storage}
          places={SAMPLE_ROME_TRIP.guide.places}
          days={SAMPLE_ROME_TRIP.guide.days}
          onSave={async () => undefined}
          onCancel={() => undefined}
          testId="race-photo-editor"
        />
      );
    });

    const galleryInput = container.querySelector(
      '[data-testid="race-photo-editor-gallery-input"]'
    ) as HTMLInputElement;
    const svgPhoto = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"></svg>'],
      'slow-photo.svg',
      { type: 'image/svg+xml' }
    );
    Object.defineProperty(galleryInput, 'files', { value: [svgPhoto], configurable: true });
    await act(async () => {
      galleryInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(4);
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Unmount while saveCompressedPhotoToStorage is still awaiting storage.saveMedia
    await act(async () => {
      root.unmount();
    });
    photoGate.resolve();
    await flushAsync(6);

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect((await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id)).length).toBe(0);

    // Case 2: Photo saveMedia finishes AFTER cancel (even while component stays mounted).
    root = createRoot(container);
    const cancelGate = createDeferred();
    saveSpy.mockImplementationOnce(async (input) => {
      const saved = await origSaveMedia(input);
      await cancelGate.promise;
      return saved;
    });
    deleteSpy.mockClear();

    await act(async () => {
      root.render(
        <JournalEntryEditor
          tripId={SAMPLE_ROME_TRIP.meta.id}
          storage={storage}
          places={SAMPLE_ROME_TRIP.guide.places}
          days={SAMPLE_ROME_TRIP.guide.days}
          onSave={async () => undefined}
          onCancel={() => undefined}
          testId="race-cancel-editor"
        />
      );
    });
    const cancelInput = container.querySelector(
      '[data-testid="race-cancel-editor-gallery-input"]'
    ) as HTMLInputElement;
    Object.defineProperty(cancelInput, 'files', { value: [svgPhoto], configurable: true });
    await act(async () => {
      cancelInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(4);

    await act(async () => {
      (container.querySelector('[data-testid="race-cancel-editor-cancel-btn"]') as HTMLButtonElement).click();
    });
    cancelGate.resolve();
    await flushAsync(6);

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect((await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id)).length).toBe(0);
    expect(container.querySelector('[data-testid="race-cancel-editor-photos"]')).toBeNull();

    // Case 3: Voice saveMedia finishes AFTER unmount -> must delete orphaned audio Blob immediately.
    const voiceGate = createDeferred();
    saveSpy.mockImplementationOnce(async (input) => {
      const saved = await origSaveMedia(input);
      await voiceGate.promise;
      return saved;
    });
    deleteSpy.mockClear();

    const track = new MockTrack();
    (globalThis as { MediaRecorder?: unknown }).MediaRecorder = MockMediaRecorder;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) },
      configurable: true
    });

    await act(async () => {
      root.render(
        <JournalEntryEditor
          tripId={SAMPLE_ROME_TRIP.meta.id}
          storage={storage}
          places={SAMPLE_ROME_TRIP.guide.places}
          days={SAMPLE_ROME_TRIP.guide.days}
          onSave={async () => undefined}
          onCancel={() => undefined}
          testId="race-voice-editor"
        />
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="recorder-start-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(4);
    await act(async () => {
      (container.querySelector('[data-testid="recorder-stop-btn"]') as HTMLButtonElement).click();
    });
    await flushAsync(6);

    // Unmount while saveAudioRecordingToStorage is still pending
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    voiceGate.resolve();
    await flushAsync(6);

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect((await storage.listMediaByTrip(SAMPLE_ROME_TRIP.meta.id)).length).toBe(0);
  });

  it('auto-captures GPS by default on new notes, supports clear/relocate, and never blocks saving when denied', async () => {
    const { JournalEntryEditor } = await import('../src/components/notes/index.ts');
    const origGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');

    try {
      // 1. Granted geolocation: auto-fills coordinates on mount for a new note
      const getCurrentPosition = vi.fn((success: PositionCallback) => {
        success({
          coords: {
            latitude: 43.068661,
            longitude: 141.350755,
            accuracy: 16,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({})
          },
          timestamp: Date.now(),
          toJSON: () => ({})
        } as GeolocationPosition);
      });
      Object.defineProperty(navigator, 'geolocation', {
        value: { getCurrentPosition },
        configurable: true
      });

      const savedEntries: Array<{ coordinates?: { lat: number; lng: number } }> = [];
      await act(async () => {
        root.render(
          <JournalEntryEditor
            tripId={SAMPLE_ROME_TRIP.meta.id}
            storage={storage}
            places={SAMPLE_ROME_TRIP.guide.places}
            days={SAMPLE_ROME_TRIP.guide.days}
            onSave={async (entry) => {
              savedEntries.push(entry);
            }}
            testId="gps-auto-editor"
          />
        );
      });
      await flushAsync(4);

      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[data-testid="gps-auto-editor-gps-status"]')?.textContent).toContain(
        '43.0687, 141.3508'
      );

      setInputValue(
        container.querySelector('[data-testid="gps-auto-editor-text"]') as HTMLTextAreaElement,
        '札幌站暴风雪停运，临时改去吃汤咖喱'
      );
      await act(async () => {
        (container.querySelector('[data-testid="gps-auto-editor-submit-btn"]') as HTMLButtonElement).click();
      });
      await flushAsync(4);

      expect(savedEntries).toHaveLength(1);
      expect(savedEntries[0].coordinates).toEqual({ lat: 43.068661, lng: 141.350755 });

      // Clear removes coordinates cleanly
      await act(async () => {
        (container.querySelector('[data-testid="gps-auto-editor-gps-clear-btn"]') as HTMLButtonElement).click();
      });
      expect(container.querySelector('[data-testid="gps-auto-editor-gps-status"]')?.textContent).toContain(
        '未记录现场 GPS 坐标'
      );

      // Manual relocate button triggers geolocation again
      await act(async () => {
        (container.querySelector('[data-testid="gps-auto-editor-gps-btn"]') as HTMLButtonElement).click();
      });
      expect(getCurrentPosition).toHaveBeenCalledTimes(2);
      expect(container.querySelector('[data-testid="gps-auto-editor-gps-status"]')?.textContent).toContain(
        '43.0687, 141.3508'
      );

      // 2. Denied geolocation: shows gentle hint and still saves without error
      const deniedGeo = vi.fn((_success: PositionCallback, error?: PositionErrorCallback | null) => {
        error?.({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3
        });
      });
      Object.defineProperty(navigator, 'geolocation', {
        value: { getCurrentPosition: deniedGeo },
        configurable: true
      });

      const savedWithoutGps: Array<{ coordinates?: { lat: number; lng: number } }> = [];
      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);
      await act(async () => {
        root.render(
          <JournalEntryEditor
            tripId={SAMPLE_ROME_TRIP.meta.id}
            storage={storage}
            places={SAMPLE_ROME_TRIP.guide.places}
            days={SAMPLE_ROME_TRIP.guide.days}
            onSave={async (entry) => {
              savedWithoutGps.push(entry);
            }}
            testId="gps-denied-editor"
          />
        );
      });
      await flushAsync(4);

      expect(container.querySelector('[data-testid="gps-denied-editor-gps-status"]')?.textContent).toContain(
        '未开启定位权限'
      );
      setInputValue(
        container.querySelector('[data-testid="gps-denied-editor-text"]') as HTMLTextAreaElement,
        '佛罗伦萨火车罢工，在车站咖啡馆写随笔'
      );
      await act(async () => {
        (container.querySelector('[data-testid="gps-denied-editor-submit-btn"]') as HTMLButtonElement).click();
      });
      await flushAsync(4);

      expect(savedWithoutGps).toHaveLength(1);
      expect(savedWithoutGps[0].coordinates).toBeUndefined();
    } finally {
      if (origGeolocation) {
        Object.defineProperty(navigator, 'geolocation', origGeolocation);
      } else {
        delete (navigator as { geolocation?: unknown }).geolocation;
      }
    }
  });
});
