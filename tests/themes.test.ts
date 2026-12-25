import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  REQUIRED_THEME_TOKENS,
  THEME_LIST,
  THEME_PRESETS,
  applyTripTheme,
  clearThemeOverrides,
  resolveThemeTokens,
  validateThemePresets
} from '../src/theme/index.ts';
import { THEME_IDS } from '../src/types/index.ts';

const THEMES_CSS_PATH = path.resolve(process.cwd(), 'src/styles/themes.css');

function extractCssThemeBlock(css: string, themeId: string): string {
  const marker = `[data-theme='${themeId}']`;
  const idx = css.indexOf(marker);
  if (idx === -1) return '';
  const openBrace = css.indexOf('{', idx);
  const closeBrace = css.indexOf('}', openBrace);
  if (openBrace === -1 || closeBrace === -1) return '';
  return css.slice(openBrace + 1, closeBrace);
}

describe('Multi-Theme Design System Contract', () => {
  it('provides at least 4 distinct destination themes with every required semantic token', () => {
    expect(THEME_IDS.length).toBeGreaterThanOrEqual(4);
    expect(THEME_LIST.length).toBe(THEME_IDS.length);

    const validation = validateThemePresets();
    expect(validation.ok).toBe(true);
    expect(validation.issues).toEqual([]);

    // Confirm visual distinctiveness across presets (distinct primary accent & canvas colors)
    const accentColors = new Set(THEME_LIST.map((t) => t.tokens['--tg-accent-primary']));
    const canvasColors = new Set(THEME_LIST.map((t) => t.tokens['--tg-bg-canvas']));
    expect(accentColors.size).toBe(THEME_LIST.length);
    expect(canvasColors.size).toBe(THEME_LIST.length);
  });

  it('declares every required semantic CSS variable in src/styles/themes.css matching TS presets', () => {
    const cssText = fs.readFileSync(THEMES_CSS_PATH, 'utf8');

    for (const themeId of THEME_IDS) {
      const block = extractCssThemeBlock(cssText, themeId);
      expect(block.length, `Missing [data-theme='${themeId}'] block in themes.css`).toBeGreaterThan(0);

      for (const token of REQUIRED_THEME_TOKENS) {
        const expectedValue = THEME_PRESETS[themeId].tokens[token];
        const regex = new RegExp(`${token}\\s*:\\s*([^;]+);`);
        const match = regex.exec(block);
        expect(match, `Missing ${token} in themes.css for ${themeId}`).not.toBeNull();
        expect(match![1].trim()).toBe(expectedValue);
      }
    }
  });

  it('mounts themes onto DOM, applies guide-package overrides, and cleans stale overrides on switch', () => {
    const root = document.createElement('div');
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }

    // Apply Egypt theme with custom accent & map route overrides
    const resolvedEgypt = applyTripTheme(
      'egypt-lapis',
      { accentPrimary: '#8A2E2E', mapRoute: '#D4A017' },
      root
    );
    expect(root.getAttribute('data-theme')).toBe('egypt-lapis');
    expect(root.style.getPropertyValue('--tg-accent-primary')).toBe('#8A2E2E');
    expect(root.style.getPropertyValue('--tg-map-route')).toBe('#D4A017');
    expect(resolvedEgypt['--tg-accent-primary']).toBe('#8A2E2E');
    expect(resolvedEgypt['--tg-bg-canvas']).toBe(THEME_PRESETS['egypt-lapis'].tokens['--tg-bg-canvas']);
    expect(meta.getAttribute('content')).toBe('#8A2E2E');

    // Switch to Japan Washi without overrides: stale inline overrides must be cleared
    const resolvedJapan = applyTripTheme('japan-washi', undefined, root);
    expect(root.getAttribute('data-theme')).toBe('japan-washi');
    expect(root.style.getPropertyValue('--tg-accent-primary')).toBe('');
    expect(root.style.getPropertyValue('--tg-map-route')).toBe('');
    expect(resolvedJapan['--tg-accent-primary']).toBe(
      THEME_PRESETS['japan-washi'].tokens['--tg-accent-primary']
    );
    expect(meta.getAttribute('content')).toBe(THEME_PRESETS['japan-washi'].browserThemeColor);

    // Pure token resolution helper works without DOM mutation
    const modernResolved = resolveThemeTokens('modern-editorial', { bgCanvas: '#FFFFFF' });
    expect(modernResolved['--tg-bg-canvas']).toBe('#FFFFFF');

    clearThemeOverrides(root);
    expect(root.style.getPropertyValue('--tg-bg-canvas')).toBe('');
  });
});
