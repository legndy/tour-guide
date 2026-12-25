export const THEME_IDS = [
  'italy-terracotta',
  'japan-washi',
  'egypt-lapis',
  'modern-editorial'
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

/**
 * Optional key color overrides that a guide package or trip may specify
 * on top of its selected ThemeId preset.
 */
export interface ThemeColorOverrides {
  bgCanvas?: string;
  bgSurface?: string;
  bgElevated?: string;
  bgSubtle?: string;
  textPrimary?: string;
  textSecondary?: string;
  textMuted?: string;
  textOnAccent?: string;
  accentPrimary?: string;
  accentSecondary?: string;
  accentSoft?: string;
  borderSubtle?: string;
  borderStrong?: string;
  mapWater?: string;
  mapLand?: string;
  mapRoad?: string;
  mapRoute?: string;
  mapPin?: string;
  mapPinActive?: string;
}

/** Geographic bounding box for an optional illustrated city map overlay. */
export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** Optional hand-drawn / illustrated offline base map configuration for a trip. */
export interface HandDrawnMapConfig {
  imageSrc: string;
  title?: string;
  bounds: MapBounds;
  opacity?: number;
  attribution?: string;
}
