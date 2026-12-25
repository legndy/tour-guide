import type { ReactNode } from 'react';
import { THEME_PRESETS } from '../../theme/index.ts';
import type { ThemeId, TripArchive } from '../../types/index.ts';
import {
  IconArrowLeft,
  IconCompass,
  IconFeather,
  IconLayers,
  IconMap,
  IconPackage,
  IconPalette,
  IconSparkles,
  IconTrain
} from '../common/Icons.tsx';
import type { AppTab } from './types.ts';

export interface AppShellProps {
  trip: TripArchive;
  effectiveThemeId: ThemeId;
  activeCityLabel?: string | null;
  activeTab: AppTab;
  showBackButton?: boolean;
  onBack?: () => void;
  onSelectTab: (tab: AppTab) => void;
  onOpenThemeSwitcher: () => void;
  onOpenImportExportHint: () => void;
  onOpenQuickNote?: () => void;
  children: ReactNode;
}

interface NavItemConfig {
  id: AppTab;
  label: string;
  shortLabel: string;
  reserved?: boolean;
  icon: (props: { size?: number }) => ReactNode;
}

const PRIMARY_NAV_ITEMS: readonly NavItemConfig[] = [
  { id: 'guide', label: '每日导览', shortLabel: '导览', icon: (p) => <IconCompass {...p} /> },
  { id: 'logistics', label: '交通与酒店', shortLabel: '交通住宿', icon: (p) => <IconTrain {...p} /> },
  { id: 'map', label: '地图', shortLabel: '地图', icon: (p) => <IconMap {...p} /> },
  {
    id: 'journal',
    label: '随手记',
    shortLabel: '随手记',
    icon: (p) => <IconFeather {...p} />
  },
  {
    id: 'memory',
    label: '回忆',
    shortLabel: '回忆',
    reserved: true,
    icon: (p) => <IconSparkles {...p} />
  }
];

export function AppShell({
  trip,
  effectiveThemeId,
  activeCityLabel,
  activeTab,
  showBackButton,
  onBack,
  onSelectTab,
  onOpenThemeSwitcher,
  onOpenImportExportHint,
  onOpenQuickNote,
  children
}: AppShellProps) {
  const themePreset = THEME_PRESETS[effectiveThemeId];
  const journalCount = trip.journal.entries.length;
  const showQuickNoteFab =
    Boolean(onOpenQuickNote) &&
    activeTab !== 'map' &&
    activeTab !== 'journal' &&
    activeTab !== 'memory';

  return (
    <div className="tg-app" data-testid="tour-guide-shell">
      {/* Desktop editorial sidebar rail */}
      <aside className="tg-sidebar" aria-label="主导航侧栏">
        <div className="tg-sidebar-brand">
          <span className="tg-sidebar-tagline">Tour Guide · Journal</span>
          <span className="tg-sidebar-logo">旅行手账导览</span>
        </div>

        <button
          type="button"
          className="tg-sidebar-trip-card"
          onClick={() => onSelectTab('trips')}
          aria-current={activeTab === 'trips' ? 'page' : undefined}
          data-testid="sidebar-trip-switcher"
        >
          <span className="tg-sidebar-trip-label">当前行程 · 点击切换或新建</span>
          <span className="tg-sidebar-trip-name">{trip.meta.title}</span>
          <span className="tg-sidebar-trip-dates">
            {activeCityLabel ? `${activeCityLabel} · ` : ''}
            {trip.meta.startDate} — {trip.meta.endDate}
          </span>
        </button>

        <nav className="tg-sidebar-nav" aria-label="桌面主导航">
          {PRIMARY_NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="tg-sidebar-nav-btn"
              aria-current={activeTab === item.id ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              data-testid={`nav-${item.id}`}
            >
              {item.icon({ size: 19 })}
              <span>{item.label}</span>
              {item.id === 'journal' && journalCount > 0 && (
                <span className="tg-sidebar-slot-tag">{journalCount}</span>
              )}
              {item.reserved && <span className="tg-sidebar-slot-tag">预留</span>}
            </button>
          ))}
          <button
            type="button"
            className="tg-sidebar-nav-btn"
            aria-current={activeTab === 'trips' ? 'page' : undefined}
            onClick={() => onSelectTab('trips')}
            data-testid="nav-trips"
          >
            <IconLayers size={19} />
            <span>全部行程</span>
          </button>
        </nav>

        <div className="tg-sidebar-footer">
          <button
            type="button"
            className="tg-btn tg-btn-sm"
            onClick={onOpenThemeSwitcher}
            data-testid="sidebar-theme-btn"
          >
            <IconPalette size={16} />
            <span>{themePreset.name}</span>
          </button>
          <button
            type="button"
            className="tg-btn tg-btn-ghost tg-btn-sm"
            onClick={onOpenImportExportHint}
            data-testid="sidebar-import-export-btn"
          >
            <IconPackage size={16} />
            <span>导入 / 导出（预留）</span>
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="tg-main-frame">
        {/* Mobile sticky top bar */}
        <header className="tg-topbar">
          <div className="tg-topbar-left">
            {showBackButton && onBack && (
              <button
                type="button"
                className="tg-icon-btn"
                onClick={onBack}
                aria-label="返回上一页"
                data-testid="mobile-back-btn"
              >
                <IconArrowLeft size={19} />
              </button>
            )}
            <button
              type="button"
              className="tg-topbar-title-btn"
              onClick={() => onSelectTab('trips')}
              aria-label="打开行程列表与切换"
              data-testid="mobile-trip-switcher"
            >
              <span className="tg-topbar-brand">
                Tour Guide · {activeCityLabel ?? themePreset.name}
              </span>
              <span className="tg-topbar-trip">{trip.meta.title}</span>
            </button>
          </div>
          <div className="tg-topbar-actions">
            <button
              type="button"
              className="tg-icon-btn"
              onClick={onOpenThemeSwitcher}
              aria-label="切换视觉主题"
              data-testid="mobile-theme-btn"
            >
              <IconPalette size={18} />
            </button>
            <button
              type="button"
              className="tg-icon-btn"
              onClick={() => onSelectTab('trips')}
              aria-label="行程书架"
              data-testid="mobile-trips-btn"
            >
              <IconLayers size={18} />
            </button>
          </div>
        </header>

        <main className={`tg-main-content${activeTab === 'map' ? ' tg-main-content-map' : ''}`}>{children}</main>

        {showQuickNoteFab && (
          <button
            type="button"
            className="tg-quick-note-fab"
            onClick={onOpenQuickNote}
            aria-label="快速随手记"
            data-testid="global-quick-note-fab"
          >
            <IconFeather size={18} />
            <span>随手记</span>
          </button>
        )}

        {/* Mobile bottom navigation bar */}
        <nav className="tg-bottom-nav" aria-label="底部主导航">
          {PRIMARY_NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="tg-bottom-nav-btn"
              aria-current={activeTab === item.id ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              data-testid={`mobile-nav-${item.id}`}
            >
              {item.icon({ size: 20 })}
              <span>{item.shortLabel}</span>
              {item.reserved && <span className="tg-nav-reserved-dot" aria-hidden="true" />}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
