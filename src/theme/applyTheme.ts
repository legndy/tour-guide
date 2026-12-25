import type { ThemeColorOverrides, ThemeId } from '../types/index.ts';
import {
  OVERRIDE_TOKEN_MAP,
  REQUIRED_THEME_TOKENS,
  THEME_PRESETS
} from './presets.ts';
import type { ThemePreset, ThemeTokenName } from './presets.ts';

/**
 * Convert optional semantic color overrides into an inline CSS custom property map
 * suitable for scoping onto a React element (e.g., an individually themed memoir chapter).
 */
export function buildThemeOverrideStyle(
  override?: ThemeColorOverrides
): Record<string, string> | undefined {
  if (!override) return undefined;
  const style: Record<string, string> = {};
  let hasAny = false;

  for (const [key, value] of Object.entries(override) as Array<
    [keyof ThemeColorOverrides, string | undefined]
  >) {
    if (value && value.trim().length > 0 && key in OVERRIDE_TOKEN_MAP) {
      style[OVERRIDE_TOKEN_MAP[key]] = value.trim();
      hasAny = true;
    }
  }

  return hasAny ? style : undefined;
}

/** Resolve a ThemeId with optional trip-level overrides into a complete token dictionary. */
export function resolveThemeTokens(
  themeId: ThemeId,
  override?: ThemeColorOverrides
): Record<ThemeTokenName, string> {
  const preset: ThemePreset = THEME_PRESETS[themeId];
  const resolved: Record<ThemeTokenName, string> = { ...preset.tokens };

  if (override) {
    for (const [key, value] of Object.entries(override) as Array<
      [keyof ThemeColorOverrides, string | undefined]
    >) {
      if (value && value.trim().length > 0 && key in OVERRIDE_TOKEN_MAP) {
        resolved[OVERRIDE_TOKEN_MAP[key]] = value.trim();
      }
    }
  }

  return resolved;
}

/** Remove any previously applied inline override properties from the target element. */
export function clearThemeOverrides(target?: HTMLElement): void {
  const el = target ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  if (!el) return;
  for (const cssVar of Object.values(OVERRIDE_TOKEN_MAP)) {
    el.style.removeProperty(cssVar);
  }
}

/**
 * Mount a trip's destination theme preset and optional key color overrides onto the DOM.
 * Sets `data-theme="<themeId>"`, clears stale inline overrides, applies new overrides,
 * and updates `<meta name="theme-color">` when present.
 */
export function applyTripTheme(
  themeId: ThemeId,
  override?: ThemeColorOverrides,
  target?: HTMLElement
): Record<ThemeTokenName, string> {
  const resolved = resolveThemeTokens(themeId, override);
  const el = target ?? (typeof document !== 'undefined' ? document.documentElement : undefined);

  if (el) {
    el.setAttribute('data-theme', themeId);
    clearThemeOverrides(el);

    if (override) {
      for (const [key, value] of Object.entries(override) as Array<
        [keyof ThemeColorOverrides, string | undefined]
      >) {
        if (value && value.trim().length > 0 && key in OVERRIDE_TOKEN_MAP) {
          el.style.setProperty(OVERRIDE_TOKEN_MAP[key], value.trim());
        }
      }
    }

    if (typeof document !== 'undefined') {
      const metaThemeColor = document.querySelector('meta[name="theme-color"]');
      if (metaThemeColor) {
        const themeColor =
          override?.accentPrimary?.trim() || THEME_PRESETS[themeId].browserThemeColor;
        metaThemeColor.setAttribute('content', themeColor);
      }
    }
  }

  return resolved;
}

export interface ThemeValidationIssue {
  themeId: ThemeId;
  missingTokens: ThemeTokenName[];
}

/** Verify that every registered destination theme preset defines all required semantic tokens. */
export function validateThemePresets(): {
  ok: boolean;
  issues: ThemeValidationIssue[];
} {
  const issues: ThemeValidationIssue[] = [];

  for (const preset of Object.values(THEME_PRESETS)) {
    const missingTokens: ThemeTokenName[] = [];
    for (const token of REQUIRED_THEME_TOKENS) {
      const val = preset.tokens[token];
      if (typeof val !== 'string' || val.trim().length === 0) {
        missingTokens.push(token);
      }
    }
    if (missingTokens.length > 0) {
      issues.push({ themeId: preset.id, missingTokens });
    }
  }

  return { ok: issues.length === 0, issues };
}
