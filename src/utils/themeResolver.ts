import type {
  MemorySection,
  ThemeColorOverrides,
  ThemeId,
  TripArchive,
  TripCity
} from '../types/index.ts';

export interface EffectiveTheme {
  themeId: ThemeId;
  themeOverride?: ThemeColorOverrides;
  source: 'trip' | 'city';
  cityId?: string;
  cityName?: string;
}

export interface EffectiveMemoryTheme {
  themeId: ThemeId;
  themeOverride?: ThemeColorOverrides;
  source: 'trip' | 'city' | 'memory';
  cityId?: string;
  cityName?: string;
}

export interface EffectiveMemorySectionTheme {
  themeId: ThemeId;
  themeOverride?: ThemeColorOverrides;
  customized: boolean;
}

function hasThemeOverrideEntries(override?: ThemeColorOverrides): boolean {
  if (!override) return false;
  return Object.values(override).some((v) => typeof v === 'string' && v.trim().length > 0);
}

/** Check whether a city defines its own visual theme or color overrides. */
export function cityHasThemeCustomization(city?: TripCity): boolean {
  if (!city) return false;
  if (city.themeId) return true;
  if (hasThemeOverrideEntries(city.themeOverride)) return true;
  return false;
}

/**
 * Resolve the effective theme for the active trip and optional selected city.
 * - When `activeCityId` is null or the city has no theme customization, returns the trip theme cleanly.
 * - When the city overrides `themeId` (different from trip's theme), does NOT carry stale trip color overrides.
 * - When the city only overrides specific colors (same themeId), layers them cleanly on top of trip overrides.
 */
export function resolveEffectiveTheme(
  trip: TripArchive,
  activeCityId: string | null
): EffectiveTheme {
  if (!activeCityId || !trip.guide.cities?.length) {
    return {
      themeId: trip.meta.themeId,
      themeOverride: trip.meta.themeOverride,
      source: 'trip'
    };
  }

  const city = trip.guide.cities.find((c) => c.id === activeCityId);
  if (!city || !cityHasThemeCustomization(city)) {
    return {
      themeId: trip.meta.themeId,
      themeOverride: trip.meta.themeOverride,
      source: 'trip'
    };
  }

  const nextThemeId = city.themeId ?? trip.meta.themeId;
  const switchesBaseTheme = city.themeId !== undefined && city.themeId !== trip.meta.themeId;
  const mergedOverride = switchesBaseTheme
    ? city.themeOverride
    : city.themeOverride
      ? { ...trip.meta.themeOverride, ...city.themeOverride }
      : trip.meta.themeOverride;

  return {
    themeId: nextThemeId,
    themeOverride: mergedOverride,
    source: 'city',
    cityId: city.id,
    cityName: city.name
  };
}

/**
 * Resolve the effective visual theme for the Memory reading mode.
 * Layers optional `trip.memory.themeId` / `trip.memory.themeOverride` on top of the active trip/city theme.
 */
export function resolveMemoryTheme(
  trip: TripArchive,
  activeCityId: string | null
): EffectiveMemoryTheme {
  const base = resolveEffectiveTheme(trip, activeCityId);
  const memory = trip.memory;
  if (!memory || (!memory.themeId && !hasThemeOverrideEntries(memory.themeOverride))) {
    return base;
  }

  const nextThemeId = memory.themeId ?? base.themeId;
  const switchesBaseTheme = memory.themeId !== undefined && memory.themeId !== base.themeId;
  const mergedOverride = switchesBaseTheme
    ? memory.themeOverride
    : memory.themeOverride
      ? { ...base.themeOverride, ...memory.themeOverride }
      : base.themeOverride;

  return {
    themeId: nextThemeId,
    themeOverride: mergedOverride,
    source: 'memory',
    cityId: base.cityId,
    cityName: base.cityName
  };
}

/**
 * Resolve the visual theme for an individual chapter/location section inside Memoir mode.
 */
export function resolveMemorySectionTheme(
  section: MemorySection,
  baseMemoryTheme: Pick<EffectiveMemoryTheme, 'themeId' | 'themeOverride'>
): EffectiveMemorySectionTheme {
  if (!section.themeId && !hasThemeOverrideEntries(section.themeOverride)) {
    return {
      themeId: baseMemoryTheme.themeId,
      themeOverride: baseMemoryTheme.themeOverride,
      customized: false
    };
  }

  const nextThemeId = section.themeId ?? baseMemoryTheme.themeId;
  const switchesBaseTheme =
    section.themeId !== undefined && section.themeId !== baseMemoryTheme.themeId;
  const mergedOverride = switchesBaseTheme
    ? section.themeOverride
    : section.themeOverride
      ? { ...baseMemoryTheme.themeOverride, ...section.themeOverride }
      : baseMemoryTheme.themeOverride;

  return {
    themeId: nextThemeId,
    themeOverride: mergedOverride,
    customized: true
  };
}
