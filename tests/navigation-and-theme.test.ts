import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import { applyTripTheme, THEME_PRESETS } from '../src/theme/index.ts';
import type { TripArchive } from '../src/types/index.ts';
import {
  buildCopyTextForAccommodation,
  buildCopyTextForPlace,
  buildCopyTextForTransport,
  buildGoogleMapsUrl,
  copyToClipboard,
  optimizeImageFile,
  resolveEffectiveTheme
} from '../src/utils/index.ts';

describe('Navigation, Clipboard & Multi-City Theme Resolution', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds Google Maps URLs prioritizing coordinates over address and name', () => {
    const coordUrl = buildGoogleMapsUrl({
      coordinates: { lat: 41.9022, lng: 12.4539 },
      address: 'Piazza San Pietro',
      name: '圣伯多禄大教堂'
    });
    expect(coordUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=41.902200%2C12.453900'
    );

    const addressUrl = buildGoogleMapsUrl({
      address: 'Via dei Chippari, 9, 00186 Roma RM, Italy',
      name: 'Hotel Smeraldo Roma'
    });
    expect(addressUrl).toContain(encodeURIComponent('Via dei Chippari, 9, 00186 Roma RM, Italy'));

    const nameUrl = buildGoogleMapsUrl({ name: 'Roma Termini' });
    expect(nameUrl).toBe('https://www.google.com/maps/search/?api=1&query=Roma%20Termini');

    expect(buildGoogleMapsUrl({})).toBeNull();
  });

  it('formats copyable text for places, hotels, and transports', () => {
    const basilica = SAMPLE_ROME_TRIP.guide.places[0];
    const placeText = buildCopyTextForPlace(basilica);
    expect(placeText).toContain('圣伯多禄大教堂');
    expect(placeText).toContain('Piazza San Pietro');

    const accText = buildCopyTextForAccommodation(SAMPLE_ROME_TRIP.guide.accommodations[0]);
    expect(accText).toContain('Hotel Smeraldo Roma');
    expect(accText).toContain('ROM-SME-260511');

    const trText = buildCopyTextForTransport(SAMPLE_ROME_TRIP.guide.transports[1]);
    expect(trText).toContain('FR 9614');
    expect(trText).toContain('PNR-X9K42M');
  });

  it('copies text using Clipboard API and falls back gracefully when unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    expect(await copyToClipboard('ROM-SME-260511')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('ROM-SME-260511');

    // Simulate Clipboard API failure -> fallback to document.execCommand
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    const execMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      value: execMock,
      configurable: true
    });
    expect(await copyToClipboard('PNR-X9K42M')).toBe(true);
    expect(execMock).toHaveBeenCalledWith('copy');
  });

  it('resolves city-level theme overrides cleanly and restores trip theme with no residual CSS vars', () => {
    const multiTrip: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multiTrip.meta.themeId = 'italy-terracotta';
    multiTrip.meta.themeOverride = { accentPrimary: '#AA3322' };
    multiTrip.guide.cities = [
      { id: 'rome', name: '罗马' },
      { id: 'venice', name: '威尼斯', themeId: 'egypt-lapis' },
      {
        id: 'tuscany',
        name: '托斯卡纳',
        themeOverride: { accentSecondary: '#4E6E3A' }
      }
    ];

    const root = document.createElement('div');

    // "All" -> trip theme + trip override
    const allTheme = resolveEffectiveTheme(multiTrip, null);
    expect(allTheme.source).toBe('trip');
    expect(allTheme.themeId).toBe('italy-terracotta');
    applyTripTheme(allTheme.themeId, allTheme.themeOverride, root);
    expect(root.getAttribute('data-theme')).toBe('italy-terracotta');
    expect(root.style.getPropertyValue('--tg-accent-primary')).toBe('#AA3322');

    // City with own themeId -> switches base theme & drops conflicting trip override
    const veniceTheme = resolveEffectiveTheme(multiTrip, 'venice');
    expect(veniceTheme.source).toBe('city');
    expect(veniceTheme.themeId).toBe('egypt-lapis');
    expect(veniceTheme.themeOverride).toBeUndefined();
    applyTripTheme(veniceTheme.themeId, veniceTheme.themeOverride, root);
    expect(root.getAttribute('data-theme')).toBe('egypt-lapis');
    expect(root.style.getPropertyValue('--tg-accent-primary')).toBe('');

    // City with only color override -> keeps trip themeId and layers override
    const tuscanyTheme = resolveEffectiveTheme(multiTrip, 'tuscany');
    expect(tuscanyTheme.source).toBe('city');
    expect(tuscanyTheme.themeId).toBe('italy-terracotta');
    expect(tuscanyTheme.themeOverride).toEqual({
      accentPrimary: '#AA3322',
      accentSecondary: '#4E6E3A'
    });
    applyTripTheme(tuscanyTheme.themeId, tuscanyTheme.themeOverride, root);
    expect(root.style.getPropertyValue('--tg-accent-secondary')).toBe('#4E6E3A');

    // City without customization inherits trip theme cleanly
    const romeTheme = resolveEffectiveTheme(multiTrip, 'rome');
    expect(romeTheme.source).toBe('trip');
    expect(romeTheme.themeId).toBe('italy-terracotta');
    applyTripTheme(romeTheme.themeId, romeTheme.themeOverride, root);
    expect(root.style.getPropertyValue('--tg-accent-secondary')).toBe('');
    expect(root.style.getPropertyValue('--tg-accent-primary')).toBe('#AA3322');

    // Explicit theme preset sanity check
    expect(THEME_PRESETS['egypt-lapis'].tokens['--tg-accent-primary']).not.toBe(
      THEME_PRESETS['italy-terracotta'].tokens['--tg-accent-primary']
    );
  });

  it('derives optimized fileName extension from actual encoded Blob MIME type when canvas falls back (m4)', async () => {
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const origImage = globalThis.Image;
    const origCreateElement = document.createElement.bind(document);

    URL.createObjectURL = vi.fn(() => 'blob:test-png');
    URL.revokeObjectURL = vi.fn();

    class MockImage {
      naturalWidth = 2000;
      naturalHeight = 1000;
      width = 2000;
      height = 1000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: vi.fn() }),
          toBlob: (cb: (blob: Blob | null) => void) => {
            // Simulate a browser that does not support WebP encoding and falls back to image/png
            cb(new Blob([new Uint8Array(1024)], { type: 'image/png' }));
          }
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    try {
      const largePng = new File([new Uint8Array(200 * 1024)], 'baldacchino.png', {
        type: 'image/png'
      });
      const result = await optimizeImageFile(largePng);
      expect(result.mimeType).toBe('image/png');
      expect(result.fileName).toBe('baldacchino.png');
      expect(result.width).toBe(1600);
      expect(result.height).toBe(800);
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
      globalThis.Image = origImage;
    }
  });
});
