import type { ThemeColorOverrides, ThemeId } from '../types/index.ts';

export const REQUIRED_THEME_TOKENS = [
  '--tg-font-display',
  '--tg-font-body',
  '--tg-font-mono',
  '--tg-bg-canvas',
  '--tg-bg-surface',
  '--tg-bg-elevated',
  '--tg-bg-subtle',
  '--tg-text-primary',
  '--tg-text-secondary',
  '--tg-text-muted',
  '--tg-text-on-accent',
  '--tg-accent-primary',
  '--tg-accent-secondary',
  '--tg-accent-soft',
  '--tg-border-subtle',
  '--tg-border-strong',
  '--tg-shadow-card',
  '--tg-shadow-floating',
  '--tg-map-water',
  '--tg-map-land',
  '--tg-map-road',
  '--tg-map-route',
  '--tg-map-pin',
  '--tg-map-pin-active',
  '--tg-status-info',
  '--tg-status-success',
  '--tg-status-warning'
] as const;

export type ThemeTokenName = (typeof REQUIRED_THEME_TOKENS)[number];

export interface ThemePreset {
  id: ThemeId;
  name: string;
  englishName: string;
  description: string;
  browserThemeColor: string;
  tokens: Record<ThemeTokenName, string>;
}

/** Mapping from ThemeColorOverrides keys to semantic CSS custom property names. */
export const OVERRIDE_TOKEN_MAP: Record<keyof ThemeColorOverrides, ThemeTokenName> = {
  bgCanvas: '--tg-bg-canvas',
  bgSurface: '--tg-bg-surface',
  bgElevated: '--tg-bg-elevated',
  bgSubtle: '--tg-bg-subtle',
  textPrimary: '--tg-text-primary',
  textSecondary: '--tg-text-secondary',
  textMuted: '--tg-text-muted',
  textOnAccent: '--tg-text-on-accent',
  accentPrimary: '--tg-accent-primary',
  accentSecondary: '--tg-accent-secondary',
  accentSoft: '--tg-accent-soft',
  borderSubtle: '--tg-border-subtle',
  borderStrong: '--tg-border-strong',
  mapWater: '--tg-map-water',
  mapLand: '--tg-map-land',
  mapRoad: '--tg-map-road',
  mapRoute: '--tg-map-route',
  mapPin: '--tg-map-pin',
  mapPinActive: '--tg-map-pin-active'
};

export const THEME_PRESETS: Record<ThemeId, ThemePreset> = {
  'italy-terracotta': {
    id: 'italy-terracotta',
    name: '意式陶土暖纸',
    englishName: 'Italy Terracotta',
    description: '温暖羊皮纸、罗马陶土红与托斯卡纳橄榄绿，契合欧洲古典建筑与人文旅行手账。',
    browserThemeColor: '#B84A32',
    tokens: {
      '--tg-font-display': "'Georgia', 'Songti SC', 'Noto Serif SC', 'Times New Roman', serif",
      '--tg-font-body': "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', system-ui, sans-serif",
      '--tg-font-mono': "'JetBrains Mono', 'SFMono-Regular', Consolas, monospace",
      '--tg-bg-canvas': '#F7F1E5',
      '--tg-bg-surface': '#FFFBF2',
      '--tg-bg-elevated': '#FFFFFF',
      '--tg-bg-subtle': '#EFE6D5',
      '--tg-text-primary': '#2B2118',
      '--tg-text-secondary': '#5C4B3B',
      '--tg-text-muted': '#847260',
      '--tg-text-on-accent': '#FFFBF2',
      '--tg-accent-primary': '#B84A32',
      '--tg-accent-secondary': '#5B6E47',
      '--tg-accent-soft': '#F2DDD3',
      '--tg-border-subtle': '#E2D5C0',
      '--tg-border-strong': '#C6B195',
      '--tg-shadow-card': '0 2px 10px rgba(43, 33, 24, 0.06)',
      '--tg-shadow-floating': '0 10px 28px rgba(43, 33, 24, 0.14)',
      '--tg-map-water': '#9DB4C0',
      '--tg-map-land': '#EFE5D3',
      '--tg-map-road': '#D6C5AA',
      '--tg-map-route': '#B84A32',
      '--tg-map-pin': '#8F3420',
      '--tg-map-pin-active': '#5B6E47',
      '--tg-status-info': '#4D6B82',
      '--tg-status-success': '#4F6F46',
      '--tg-status-warning': '#B57622'
    }
  },
  'japan-washi': {
    id: 'japan-washi',
    name: '日本和纸靛蓝',
    englishName: 'Japan Washi Indigo',
    description: '素雅米白和纸、蓝染靛青与朱红点缀，留白克制，适合京都町家与东亚漫步。',
    browserThemeColor: '#2C4A6E',
    tokens: {
      '--tg-font-display': "'Hiragino Mincho ProN', 'Yu Mincho', 'Songti SC', 'Noto Serif SC', serif",
      '--tg-font-body': "'Hiragino Sans', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
      '--tg-font-mono': "'JetBrains Mono', 'SFMono-Regular', Consolas, monospace",
      '--tg-bg-canvas': '#F5F4EE',
      '--tg-bg-surface': '#FCFBF8',
      '--tg-bg-elevated': '#FFFFFF',
      '--tg-bg-subtle': '#EAE8DF',
      '--tg-text-primary': '#1E242B',
      '--tg-text-secondary': '#485360',
      '--tg-text-muted': '#75808C',
      '--tg-text-on-accent': '#FCFBF8',
      '--tg-accent-primary': '#2C4A6E',
      '--tg-accent-secondary': '#B83B2E',
      '--tg-accent-soft': '#DCE4EE',
      '--tg-border-subtle': '#DBD8CC',
      '--tg-border-strong': '#B4B0A0',
      '--tg-shadow-card': '0 2px 10px rgba(30, 36, 43, 0.05)',
      '--tg-shadow-floating': '0 10px 28px rgba(30, 36, 43, 0.13)',
      '--tg-map-water': '#A7BCC7',
      '--tg-map-land': '#ECEAE0',
      '--tg-map-road': '#CFCCC0',
      '--tg-map-route': '#2C4A6E',
      '--tg-map-pin': '#B83B2E',
      '--tg-map-pin-active': '#1F3652',
      '--tg-status-info': '#2C4A6E',
      '--tg-status-success': '#3E6B53',
      '--tg-status-warning': '#A66E24'
    }
  },
  'egypt-lapis': {
    id: 'egypt-lapis',
    name: '埃及沙金青金石',
    englishName: 'Egypt Sand & Lapis',
    description: '尼罗河莎草纸沙色、青金石深蓝与神庙赭金，呈现古老文明考古笔记质感。',
    browserThemeColor: '#1D4B7A',
    tokens: {
      '--tg-font-display': "'Palatino Linotype', 'Book Antiqua', 'Songti SC', 'Noto Serif SC', serif",
      '--tg-font-body': "'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
      '--tg-font-mono': "'JetBrains Mono', 'SFMono-Regular', Consolas, monospace",
      '--tg-bg-canvas': '#F4EBDA',
      '--tg-bg-surface': '#FBF6EA',
      '--tg-bg-elevated': '#FFFDF7',
      '--tg-bg-subtle': '#E9DBC1',
      '--tg-text-primary': '#231E18',
      '--tg-text-secondary': '#534738',
      '--tg-text-muted': '#7C6E5A',
      '--tg-text-on-accent': '#FBF6EA',
      '--tg-accent-primary': '#1D4B7A',
      '--tg-accent-secondary': '#B6842A',
      '--tg-accent-soft': '#D9E4EF',
      '--tg-border-subtle': '#DCCBA9',
      '--tg-border-strong': '#BFA575',
      '--tg-shadow-card': '0 2px 12px rgba(35, 30, 24, 0.07)',
      '--tg-shadow-floating': '0 12px 30px rgba(35, 30, 24, 0.16)',
      '--tg-map-water': '#6E9AA8',
      '--tg-map-land': '#EADAC0',
      '--tg-map-road': '#D0B992',
      '--tg-map-route': '#1D4B7A',
      '--tg-map-pin': '#B6842A',
      '--tg-map-pin-active': '#14365A',
      '--tg-status-info': '#1D4B7A',
      '--tg-status-success': '#466B54',
      '--tg-status-warning': '#B6842A'
    }
  },
  'modern-editorial': {
    id: 'modern-editorial',
    name: '极简现代画册',
    englishName: 'Modern Editorial',
    description: '美术馆画册白纸、高对比石墨黑与钴灰蓝，适合现代建筑、北欧与都市设计之旅。',
    browserThemeColor: '#233D54',
    tokens: {
      '--tg-font-display': "'Inter', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
      '--tg-font-body': "'Inter', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
      '--tg-font-mono': "'JetBrains Mono', 'SFMono-Regular', Consolas, monospace",
      '--tg-bg-canvas': '#F6F6F4',
      '--tg-bg-surface': '#FFFFFF',
      '--tg-bg-elevated': '#FFFFFF',
      '--tg-bg-subtle': '#ECECE8',
      '--tg-text-primary': '#141413',
      '--tg-text-secondary': '#4A4A46',
      '--tg-text-muted': '#787872',
      '--tg-text-on-accent': '#FFFFFF',
      '--tg-accent-primary': '#233D54',
      '--tg-accent-secondary': '#C26D2D',
      '--tg-accent-soft': '#DFE6EC',
      '--tg-border-subtle': '#E2E2DC',
      '--tg-border-strong': '#BDBDB5',
      '--tg-shadow-card': '0 1px 4px rgba(20, 20, 19, 0.06)',
      '--tg-shadow-floating': '0 10px 26px rgba(20, 20, 19, 0.12)',
      '--tg-map-water': '#C7D3DC',
      '--tg-map-land': '#ECECE8',
      '--tg-map-road': '#D6D6D0',
      '--tg-map-route': '#233D54',
      '--tg-map-pin': '#141413',
      '--tg-map-pin-active': '#C26D2D',
      '--tg-status-info': '#233D54',
      '--tg-status-success': '#2F6B4F',
      '--tg-status-warning': '#C26D2D'
    }
  }
};

export const THEME_LIST: readonly ThemePreset[] = Object.values(THEME_PRESETS);
