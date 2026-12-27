import { useMemo, useState } from 'react';
import {
  IconCheck,
  IconCloud,
  IconPackage,
  IconPlus,
  IconTrash
} from '../components/common/Icons.tsx';
import { MediaImage } from '../components/common/MediaImage.tsx';
import { CreateTripModal } from '../components/trips/CreateTripModal.tsx';
import type { TripStorage } from '../storage/index.ts';
import { THEME_LIST, THEME_PRESETS } from '../theme/index.ts';
import type { ThemeId, TripArchive } from '../types/index.ts';
import {
  TRIP_SORT_OPTIONS,
  readStoredTripSortMode,
  sortTrips,
  writeStoredTripSortMode,
  type TripSortMode
} from '../utils/index.ts';

export interface TripListPageProps {
  trips: readonly TripArchive[];
  activeTrip: TripArchive;
  storage: TripStorage;
  activeCityName?: string | null;
  onSelectTrip: (tripId: string) => void;
  onCreateTrip: (trip: TripArchive) => Promise<void>;
  onDeleteTrip: (tripId: string) => Promise<void>;
  onChangeTripTheme: (themeId: ThemeId) => Promise<void>;
  onOpenImportExportHint: () => void;
  onOpenCloudSync?: () => void;
}

export function TripListPage({
  trips,
  activeTrip,
  storage,
  activeCityName,
  onSelectTrip,
  onCreateTrip,
  onDeleteTrip,
  onChangeTripTheme,
  onOpenImportExportHint,
  onOpenCloudSync
}: TripListPageProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [sortMode, setSortMode] = useState<TripSortMode>(() => readStoredTripSortMode());

  const sortedTrips = useMemo(() => sortTrips(trips, sortMode), [trips, sortMode]);

  const handleSelectSortMode = (nextMode: TripSortMode) => {
    setSortMode(nextMode);
    writeStoredTripSortMode(nextMode);
  };

  return (
    <div data-testid="trips-page">
      <div className="tg-card">
        <div className="tg-inline-header">
          <div>
            <p className="tg-eyebrow">Trip Bookshelf</p>
            <h1 className="tg-title">全部行程</h1>
          </div>
          <button
            type="button"
            className="tg-btn tg-btn-primary"
            onClick={() => setShowCreate(true)}
            data-testid="open-create-trip-btn"
          >
            <IconPlus size={16} />
            新建行程
          </button>
        </div>
        <p className="tg-subtitle">
          每一趟旅行都是一册独立的本地手账，各自拥有专属的视觉主题、导览与媒体存储。
        </p>

        <div className="tg-trip-sort-bar" data-testid="trip-sort-bar">
          <span className="tg-trip-sort-label">共 {trips.length} 趟行程 · 排序</span>
          <div className="tg-trip-sort-pills" role="group" aria-label="行程排序方式">
            {TRIP_SORT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="tg-trip-sort-pill"
                aria-pressed={sortMode === option.id}
                data-testid={`trip-sort-${option.id}`}
                onClick={() => handleSelectSortMode(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Trip Bookshelf */}
      <section style={{ marginBottom: 'var(--tg-space-5)' }} aria-label="已保存行程列表">
        <div className="tg-trip-grid">
          {sortedTrips.map((trip) => {
            const isActive = trip.meta.id === activeTrip.meta.id;
            const preset = THEME_PRESETS[trip.meta.themeId];
            const highlightCount = trip.guide.places.reduce(
              (sum, p) => sum + (p.highlights?.length ?? 0),
              0
            );
            return (
              <article
                key={trip.meta.id}
                className={`tg-card tg-trip-item ${isActive ? 'tg-trip-item-active' : ''}`}
                style={{ marginBottom: 0 }}
                data-testid={`trip-card-${trip.meta.id}`}
              >
                <div className="tg-trip-item-top">
                  {trip.meta.coverImage && (
                    <div className="tg-trip-cover-thumb">
                      <MediaImage image={trip.meta.coverImage} storage={storage} />
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="tg-hero-meta-row">
                      <span className="tg-badge tg-badge-mono">{preset.name}</span>
                      {isActive && (
                        <span className="tg-badge tg-badge-accent">
                          <IconCheck size={12} />
                          当前阅读
                        </span>
                      )}
                    </div>
                    <h2 className="tg-stop-title">{trip.meta.title}</h2>
                    <p className="tg-meta-note">
                      {trip.meta.destination} · {trip.meta.startDate} — {trip.meta.endDate}
                    </p>
                  </div>
                </div>

                <div className="tg-stop-tags">
                  <span className="tg-badge">{trip.guide.days.length} 天</span>
                  <span className="tg-badge">{trip.guide.places.length} 个地点</span>
                  {highlightCount > 0 && <span className="tg-badge">{highlightCount} 处看点</span>}
                  {trip.guide.cities && trip.guide.cities.length > 1 && (
                    <span className="tg-badge tg-badge-secondary">
                      {trip.guide.cities.length} 座城市
                    </span>
                  )}
                </div>

                <div className="tg-card-actions">
                  {!isActive && (
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-primary"
                      onClick={() => onSelectTrip(trip.meta.id)}
                      data-testid={`select-trip-${trip.meta.id}`}
                    >
                      切换到此行程
                    </button>
                  )}
                  {trips.length > 1 && (
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-danger"
                      onClick={() => void onDeleteTrip(trip.meta.id)}
                      data-testid={`delete-trip-${trip.meta.id}`}
                    >
                      <IconTrash size={14} />
                      删除
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Active Trip Theme Studio */}
      <section className="tg-card" aria-label="当前行程视觉主题">
        <p className="tg-eyebrow">Destination Theme Studio</p>
        <h2 className="tg-section-title" style={{ marginBottom: 6 }}>
          为「{activeTrip.meta.title}」选择主题
        </h2>
        <p className="tg-subtitle" style={{ marginBottom: 'var(--tg-space-4)' }}>
          {activeCityName
            ? `当前正在浏览城市「${activeCityName}」；选择新主题将更新整趟行程的默认主题并立即持久化。`
            : '切换后立即应用于整个界面并自动持久化到本地存储。'}
        </p>

        <div className="tg-theme-grid" role="group" aria-label="选择当前行程主题">
          {THEME_LIST.map((preset) => {
            const active = preset.id === activeTrip.meta.themeId;
            return (
              <button
                key={preset.id}
                type="button"
                className="tg-theme-card"
                aria-pressed={active}
                data-testid={`studio-theme-${preset.id}`}
                onClick={() => void onChangeTripTheme(preset.id)}
              >
                <div className="tg-inline-header">
                  <div className="tg-theme-swatches" aria-hidden="true">
                    <span
                      className="tg-swatch-dot"
                      style={{ backgroundColor: preset.tokens['--tg-bg-canvas'] }}
                    />
                    <span
                      className="tg-swatch-dot"
                      style={{ backgroundColor: preset.tokens['--tg-accent-primary'] }}
                    />
                    <span
                      className="tg-swatch-dot"
                      style={{ backgroundColor: preset.tokens['--tg-accent-secondary'] }}
                    />
                  </div>
                  {active && (
                    <span className="tg-badge tg-badge-accent">
                      <IconCheck size={12} />
                      已启用
                    </span>
                  )}
                </div>
                <span className="tg-theme-name">{preset.name}</span>
                <span className="tg-theme-desc">{preset.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Package Import / Export Entry */}
      <section className="tg-card" aria-label="旅行包导入导出入口">
        <div className="tg-inline-header">
          <div>
            <p className="tg-eyebrow">Open Package · Import & Export</p>
            <h2 className="tg-section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <IconPackage size={19} />
              旅行包导入与导出
            </h2>
          </div>
          <div className="tg-sync-panel-actions">
            {onOpenCloudSync && (
              <button
                type="button"
                className="tg-btn tg-btn-sm tg-btn-soft"
                onClick={onOpenCloudSync}
                data-testid="trips-open-cloud-sync-btn"
              >
                <IconCloud size={15} />
                Google Drive 云同步
              </button>
            )}
            <button
              type="button"
              className="tg-btn tg-btn-sm tg-btn-primary"
              onClick={onOpenImportExportHint}
              data-testid="trips-open-transfer-btn"
            >
              打开导入导出
            </button>
          </div>
        </div>
        <p className="tg-subtitle" style={{ marginTop: 8 }}>
          导入行前导览包（ZIP/JSON）、一键导出双友好旅行包（含 AGENT_DIGEST.md 与归类媒体）、非破坏性导回 Agent 整理回忆，并支持一键复制规范提示词（详见 docs/package-spec.md）。
        </p>
      </section>

      {showCreate && (
        <CreateTripModal
          onCreate={async (trip) => {
            await onCreateTrip(trip);
            setShowCreate(false);
          }}
          onClose={() => setShowCreate(false)}
        />
      )}
    </div>
  );
}
