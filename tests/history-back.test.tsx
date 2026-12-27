import { IDBFactory } from 'fake-indexeddb';
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { Modal } from '../src/components/common/Modal.tsx';
import { IndexedDbTripStorage } from '../src/storage/index.ts';
import { __resetHistoryBackForTests } from '../src/utils/index.ts';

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

async function simulateHardwareBack(): Promise<void> {
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
  await flushAsync(4);
}

describe('Android gesture back & browser History integration', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storage: IndexedDbTripStorage;
  let storageKey: string;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    __resetHistoryBackForTests();
    window.history.replaceState(null, '', window.location.pathname);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    storageKey = `tg-history-test-${Math.random().toString(36).slice(2)}`;
    storage = new IndexedDbTripStorage({
      dbName: `tour-guide-history-${Math.random().toString(36).slice(2)}`,
      idbFactory: new IDBFactory()
    });
    window.scrollTo = vi.fn();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    await flushAsync(3);
    container.remove();
    storage.close();
    __resetHistoryBackForTests();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.cssText = '';
    vi.restoreAllMocks();
  });

  async function mountApp() {
    await act(async () => {
      root.render(<App storage={storage} activeTripStorageKey={storageKey} />);
    });
    await waitForSelector(container, '[data-testid="day-tab-1"]');
    await flushAsync(3);
  }

  async function openDay2Basilica() {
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
  }

  it('closes StopDetailPage on browser/gesture back and stays on guide list', async () => {
    await mountApp();

    expect(window.history.state?.tgNav).toEqual({ tab: 'guide', placeId: null });
    expect(window.history.state?.tgDepth).toBe(0);

    await openDay2Basilica();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();
    expect(window.history.state?.tgNav).toEqual({
      tab: 'guide',
      placeId: 'place-st-peters-basilica'
    });
    expect(window.history.state?.tgDepth).toBe(1);

    await simulateHardwareBack();

    expect(container.querySelector('[data-testid="stop-detail-page"]')).toBeNull();
    expect(container.querySelector('[data-testid="day-tab-2"]')).not.toBeNull();
    expect(window.history.state?.tgNav).toEqual({ tab: 'guide', placeId: null });
    expect(window.history.state?.tgDepth).toBe(0);
  });

  it('keeps history synced when using in-app back button followed immediately by opening another place', async () => {
    await mountApp();

    await openDay2Basilica();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();

    // Rapid back -> open next place within same turn (mirrors real fast taps)
    await act(async () => {
      (container.querySelector('[data-testid="detail-back-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="stop-detail-page"]')).toBeNull();

    await act(async () => {
      (
        container.querySelector('[data-testid="open-place-place-da-enzo"]') as HTMLButtonElement
      ).click();
    });
    await flushAsync(4);

    expect(container.textContent).toContain('黑胡椒羊奶酪粗意面');
    expect(window.history.state?.tgNav).toEqual({
      tab: 'guide',
      placeId: 'place-da-enzo'
    });
    expect(window.history.state?.tgDepth).toBe(1);

    await simulateHardwareBack();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).toBeNull();
    expect(window.history.state?.tgNav).toEqual({ tab: 'guide', placeId: null });
    expect(window.history.state?.tgDepth).toBe(0);
  });

  it('returns to the originating tab (map / journal) when backing out of place detail or trips shelf', async () => {
    await mountApp();

    // Switch to notes tab (replaces bottom entry rather than bloating stack)
    await act(async () => {
      (container.querySelector('[data-testid="mobile-nav-journal"]') as HTMLButtonElement).click();
    });
    expect(window.history.state?.tgNav).toEqual({ tab: 'journal', placeId: null });
    expect(window.history.state?.tgDepth).toBe(0);

    // Open trips bookshelf (pushed) and swipe back to journal
    await act(async () => {
      (container.querySelector('[data-testid="mobile-trips-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="trips-page"]')).not.toBeNull();
    expect(window.history.state?.tgNav).toEqual({ tab: 'trips', placeId: null });
    expect(window.history.state?.tgDepth).toBe(1);

    await simulateHardwareBack();
    expect(container.querySelector('[data-testid="trips-page"]')).toBeNull();
    expect(window.history.state?.tgNav).toEqual({ tab: 'journal', placeId: null });
    expect(window.history.state?.tgDepth).toBe(0);

    // Switch to guide, open St. Peter's, jump to map from detail, then back twice
    await act(async () => {
      (container.querySelector('[data-testid="mobile-nav-guide"]') as HTMLButtonElement).click();
    });
    await openDay2Basilica();
    await act(async () => {
      (
        container.querySelector('[data-testid="detail-locate-map-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(window.history.state?.tgNav).toEqual({ tab: 'map', placeId: null });
    expect(window.history.state?.tgDepth).toBe(2);

    await simulateHardwareBack();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();
    expect(window.history.state?.tgNav).toEqual({
      tab: 'guide',
      placeId: 'place-st-peters-basilica'
    });

    await simulateHardwareBack();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).toBeNull();
    expect(window.history.state?.tgNav).toEqual({ tab: 'guide', placeId: null });
  });

  it('closes only the open Modal on gesture back without leaving StopDetailPage', async () => {
    await mountApp();

    await openDay2Basilica();
    await act(async () => {
      (container.querySelector('[data-testid="global-quick-note-fab"]') as HTMLButtonElement).click();
    });
    await waitForSelector(container, '[data-testid="quick-note-modal"]');

    // Back #1 closes modal only; StopDetailPage remains visible
    await simulateHardwareBack();
    expect(container.querySelector('[data-testid="quick-note-modal"]')).toBeNull();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).not.toBeNull();

    // Back #2 closes StopDetailPage and returns to guide
    await simulateHardwareBack();
    expect(container.querySelector('[data-testid="stop-detail-page"]')).toBeNull();
    expect(window.history.state?.tgNav).toEqual({ tab: 'guide', placeId: null });
  });

  it('cleans up history entry when Modal closes via close button and stays safe under StrictMode', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <StrictMode>
          <Modal title="测试弹窗" onClose={onClose} testId="test-modal">
            <p>hello</p>
          </Modal>
        </StrictMode>
      );
    });
    await flushAsync(4);

    // Must not self-close during StrictMode double-mount
    expect(onClose).not.toHaveBeenCalled();
    expect(typeof window.history.state?.tgOverlayId).toBe('number');

    // Unmount as if user clicked X button; delayed pop clears tgOverlayId
    await act(async () => {
      root.render(<StrictMode>{null}</StrictMode>);
    });
    await flushAsync(4);
    expect(window.history.state?.tgOverlayId).toBeUndefined();
  });
});
