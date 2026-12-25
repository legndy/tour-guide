import { IDBFactory } from 'fake-indexeddb';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { GUIDE_AGENT_PROMPT, MEMORY_AGENT_PROMPT } from '../src/services/packager/index.ts';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import { CURRENT_SCHEMA_VERSION } from '../src/types/index.ts';
import type { MemoryImportDocument, TripArchive } from '../src/types/index.ts';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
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

describe('Memory Reading Mode & Transfer Hub UI Flows', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storage: IndexedDbTripStorage;
  let storageKey: string;
  let clipboardWriteSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    storageKey = `tg-mem-ui-${Math.random().toString(36).slice(2)}`;
    storage = new IndexedDbTripStorage({
      dbName: `tour-guide-mem-ui-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    URL.createObjectURL = vi.fn(() => `blob:mock-${Math.random().toString(36).slice(2)}`);
    URL.revokeObjectURL = vi.fn();
    window.scrollTo = vi.fn();
    clipboardWriteSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipboardWriteSpy },
      configurable: true
    });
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

  it('renders the Rome sample memoir with photo lightbox, embedded audio player, raw notes drawer, and map linkage', async () => {
    await mountApp();

    await act(async () => {
      (container.querySelector('[data-testid="nav-memory"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="memory-cover"]');

    // Magazine cover & essay prose
    expect(container.querySelector('[data-slot="memory-mount"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="memory-title"]')?.textContent).toContain(
      SAMPLE_ROME_TRIP.memory!.title
    );
    expect(container.textContent).toContain(
      '厚重的石墙隔开了网络信号，却让晨光与青铜华盖的尺度真正留在了记忆里。'
    );

    // Embedded audio player loads blob from IndexedDB
    await flushAsync(8);
    const audioPlayer = container.querySelector(
      '[data-testid="memory-audio-player-media-sample-tiber-ambient"]'
    );
    expect(audioPlayer).not.toBeNull();
    expect(audioPlayer?.getAttribute('data-audio-state')).toBe('ready');

    // Photo gallery lightbox open, navigate & close
    const photoBtn = container.querySelector(
      '[data-testid="memory-photo-btn-mem-sec-day2-vatican-tiber-0"]'
    ) as HTMLButtonElement;
    expect(photoBtn).not.toBeNull();
    await act(async () => {
      photoBtn.click();
    });
    expect(container.querySelector('[data-testid="memory-lightbox"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="memory-lightbox-counter"]')?.textContent).toBe(
      '1 / 2'
    );
    await act(async () => {
      (container.querySelector('[data-testid="memory-lightbox-next"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="memory-lightbox-counter"]')?.textContent).toBe(
      '2 / 2'
    );
    await act(async () => {
      (container.querySelector('[data-testid="memory-lightbox-close"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="memory-lightbox"]')).toBeNull();

    // Expandable raw field notes comparison drawer
    const rawToggle = container.querySelector(
      '[data-testid="memory-raw-toggle-mem-sec-day2-vatican-tiber"]'
    ) as HTMLButtonElement;
    expect(container.querySelector('[data-testid="memory-raw-list-mem-sec-day2-vatican-tiber"]')).toBeNull();
    await act(async () => {
      rawToggle.click();
    });
    const rawList = container.querySelector('[data-testid="memory-raw-list-mem-sec-day2-vatican-tiber"]');
    expect(rawList).not.toBeNull();
    expect(rawList?.textContent).toContain('穹顶光柱打在青铜华盖上的那一刻');
    expect(rawList?.textContent).toContain('顺路偶遇的河畔夕阳与手风琴');

    // Map footprint linkage switches straight to MapPage
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="memory-locate-place-place-st-peters-basilica"]'
        ) as HTMLButtonElement
      ).click();
    });
    await waitForSelector(container, '[data-slot="map-mount"]');
  });

  it('shows a graceful empty state when a trip has no curated memory yet and adapts with destination theme', async () => {
    const rawTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    rawTrip.meta.id = 'trip-no-memory';
    rawTrip.meta.title = '京都无回忆行程';
    rawTrip.meta.themeId = 'japan-washi';
    delete rawTrip.memory;
    await storage.saveTrip(rawTrip);
    localStorage.setItem(storageKey, rawTrip.meta.id);

    await mountApp();
    expect(document.documentElement.getAttribute('data-theme')).toBe('japan-washi');

    await act(async () => {
      (container.querySelector('[data-testid="nav-memory"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="memory-empty-state"]');
    expect(container.textContent).toContain('尚未导回精编回忆');
    expect(container.textContent).toContain('当前现场碎片预览');
    expect(container.querySelector('[data-testid="memory-empty-export-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="memory-empty-import-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="memory-empty-spec-btn"]')).not.toBeNull();
  });

  it('copies single-source-of-truth Agent prompts, shows reserved cloud sync status, and merges memory.json non-destructively via UI', async () => {
    await mountApp();

    // Open TransferModal from sidebar
    await act(async () => {
      (
        container.querySelector('[data-testid="sidebar-import-export-btn"]') as HTMLButtonElement
      ).click();
    });
    await waitForSelector(container, '[data-testid="import-export-modal"]');

    // Reserved cloud sync adapter status slot present without fake login
    const syncSlot = container.querySelector('[data-testid="cloud-sync-slot"]');
    expect(syncSlot?.textContent).toContain('local-only');
    expect(syncSlot?.textContent).toContain('SyncAdapter');

    // Open spec guide tab & copy prompt
    await act(async () => {
      (container.querySelector('[data-testid="open-spec-guide-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="copy-agent-spec-btn"]') as HTMLButtonElement).click();
    });
    expect(clipboardWriteSpy).toHaveBeenCalledWith(GUIDE_AGENT_PROMPT);

    // Switch to memory spec tab & copy prompt
    await act(async () => {
      (container.querySelector('[data-testid="spec-tab-memory"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="copy-agent-spec-btn"]') as HTMLButtonElement).click();
    });
    expect(clipboardWriteSpy).toHaveBeenCalledWith(MEMORY_AGENT_PROMPT);

    // Return to main transfer view
    await act(async () => {
      (container.querySelector('[data-testid="spec-back-btn"]') as HTMLButtonElement).click();
    });

    // Upload corrupted ZIP -> friendly Chinese error shown
    const brokenZip = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff])], 'broken.zip', {
      type: 'application/zip'
    });
    const importInput = container.querySelector(
      '[data-testid="import-package-input"]'
    ) as HTMLInputElement;
    Object.defineProperty(importInput, 'files', { value: [brokenZip], configurable: true });
    await act(async () => {
      importInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushAsync(8);
    expect(container.querySelector('[data-testid="transfer-feedback"]')?.textContent).toContain(
      '已损坏'
    );

    // Upload updated memory.json -> merges non-destructively and navigates to Memory tab
    const nextMemory: MemoryImportDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      packageKind: 'memory-import',
      exportedAt: '2026-05-20T09:00:00+08:00',
      tripId: SAMPLE_ROME_TRIP.meta.id,
      memory: {
        title: '罗马重温：新版精编手账',
        summary: '通过界面导回的非破坏性更新版本。',
        organization: 'by-day',
        sections: [
          {
            id: 'mem-updated-1',
            dayNumber: 2,
            title: '重温圣伯多禄清晨',
            paragraphs: ['即使重新导回回忆，原始笔记与语音依然完好如初。'],
            placeIds: ['place-st-peters-basilica'],
            journalEntryIds: ['jr-st-peters-baldacchino'],
            featuredMediaIds: ['media-sample-tiber-ambient']
          }
        ]
      }
    };
    const memoryFile = new File([JSON.stringify(nextMemory)], 'memory.json', {
      type: 'application/json'
    });
    const memoryInput = container.querySelector(
      '[data-testid="import-memory-input"]'
    ) as HTMLInputElement;
    Object.defineProperty(memoryInput, 'files', { value: [memoryFile], configurable: true });
    await act(async () => {
      memoryInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitForSelector(container, '[data-testid="memory-title"]');
    expect(container.querySelector('[data-testid="memory-title"]')?.textContent).toBe(
      '罗马重温：新版精编手账'
    );

    // Original guide & journal entries preserved in IndexedDB
    const persisted = await storage.getTrip(SAMPLE_ROME_TRIP.meta.id);
    expect(persisted?.guide.places.length).toBe(SAMPLE_ROME_TRIP.guide.places.length);
    expect(persisted?.journal.entries).toEqual(SAMPLE_ROME_TRIP.journal.entries);
    expect(persisted?.journal.media).toEqual(SAMPLE_ROME_TRIP.journal.media);
  });
});
