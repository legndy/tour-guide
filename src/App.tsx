import { useEffect, useMemo, useState } from 'react';
import { SAMPLE_ROME_TRIP, createSampleRomeMedia } from './data/index.ts';
import { createDefaultSyncAdapter, createTripStorage } from './storage/index.ts';
import { THEME_LIST, applyTripTheme } from './theme/index.ts';
import type { ThemeId, TripArchive } from './types/index.ts';

export interface AppMountState {
  status: 'loading' | 'ready' | 'error';
  activeTrip: TripArchive | null;
  seededOnBoot: boolean;
  syncProviderLabel: string;
  errorMessage?: string;
}

export function App() {
  const storage = useMemo(() => createTripStorage(), []);
  const syncAdapter = useMemo(() => createDefaultSyncAdapter(), []);

  const [state, setState] = useState<AppMountState>({
    status: 'loading',
    activeTrip: null,
    seededOnBoot: false,
    syncProviderLabel: syncAdapter.displayName
  });
  const [previewThemeId, setPreviewThemeId] = useState<ThemeId>('italy-terracotta');

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const result = await storage.ensureSampleTrip(
          SAMPLE_ROME_TRIP,
          createSampleRomeMedia()
        );
        if (cancelled) return;
        setPreviewThemeId(result.trip.meta.themeId);
        applyTripTheme(result.trip.meta.themeId, result.trip.meta.themeOverride);
        setState({
          status: 'ready',
          activeTrip: result.trip,
          seededOnBoot: result.seeded,
          syncProviderLabel: syncAdapter.displayName
        });
      } catch (err) {
        if (cancelled) return;
        setState({
          status: 'error',
          activeTrip: null,
          seededOnBoot: false,
          syncProviderLabel: syncAdapter.displayName,
          errorMessage: err instanceof Error ? err.message : String(err)
        });
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
      storage.close();
    };
  }, [storage, syncAdapter]);

  function handleThemePreview(nextTheme: ThemeId) {
    setPreviewThemeId(nextTheme);
    applyTripTheme(nextTheme, state.activeTrip?.meta.themeOverride);
  }

  const trip = state.activeTrip;
  const highlightCount =
    trip?.guide.places.reduce((sum, p) => sum + (p.highlights?.length ?? 0), 0) ?? 0;

  return (
    <main className="tg-shell" data-testid="tour-guide-shell">
      <section className="tg-card">
        <p className="tg-eyebrow">Tour Guide · PWA Offline Foundation</p>
        {state.status === 'loading' && (
          <p className="tg-subtitle">正在初始化本地旅行档案库（IndexedDB）与视觉主题契约……</p>
        )}

        {state.status === 'error' && (
          <>
            <h1 className="tg-title">初始化失败</h1>
            <p className="tg-subtitle">{state.errorMessage}</p>
          </>
        )}

        {state.status === 'ready' && trip && (
          <>
            <h1 className="tg-title">{trip.meta.title}</h1>
            <p className="tg-subtitle">
              {trip.meta.destination} · {trip.meta.startDate} 至 {trip.meta.endDate}
            </p>

            {trip.meta.coverImage && (
              <div className="tg-cover-frame">
                <img
                  src={trip.meta.coverImage.src}
                  alt={trip.meta.coverImage.alt}
                  loading="eager"
                />
              </div>
            )}

            <div className="tg-stats-grid" aria-label="三层旅行档案挂载概览">
              <div className="tg-stat-box">
                <span className="tg-stat-value">{trip.guide.days.length} 天</span>
                <span className="tg-stat-label">导览层 · 日程</span>
              </div>
              <div className="tg-stat-box">
                <span className="tg-stat-value">
                  {trip.guide.places.length} / {highlightCount}
                </span>
                <span className="tg-stat-label">地点 / 细粒度看点</span>
              </div>
              <div className="tg-stat-box">
                <span className="tg-stat-value">{trip.journal.entries.length}</span>
                <span className="tg-stat-label">现场记录层 · 随笔</span>
              </div>
              <div className="tg-stat-box">
                <span className="tg-stat-value">{trip.memory?.sections.length ?? 0}</span>
                <span className="tg-stat-label">回忆层 · 章节</span>
              </div>
            </div>

            <p className="tg-meta-note">
              存储状态：已挂载 IndexedDB（{state.seededOnBoot ? '首次冷启动已写入罗马示范行程' : '已读取本地既有档案'}） · 同步模式：{state.syncProviderLabel} · Schema v{trip.schemaVersion}
            </p>
          </>
        )}
      </section>

      <section className="tg-card" aria-label="目的地主题变量契约预览">
        <p className="tg-eyebrow">Destination Theme Contract</p>
        <p className="tg-subtitle">
          当前已挂载主题：<strong>{previewThemeId}</strong>（色彩、字体气质与地图色调全部通过语义化 CSS 变量驱动）
        </p>
        <div className="tg-theme-row" role="group" aria-label="切换主题契约">
          {THEME_LIST.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="tg-theme-chip"
              aria-pressed={previewThemeId === preset.id}
              onClick={() => handleThemePreview(preset.id)}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

export default App;
