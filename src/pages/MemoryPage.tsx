import { useMemo, useState } from 'react';
import {
  IconCopy,
  IconDownload,
  IconFeather,
  IconMap,
  IconSparkles,
  IconUpload
} from '../components/common/Icons.tsx';
import { MediaImage } from '../components/common/MediaImage.tsx';
import { ImageRefLightbox, MemorySectionCard } from '../components/memory/index.ts';
import type { LightboxSlide } from '../components/memory/index.ts';
import type { TripStorage } from '../storage/index.ts';
import { THEME_LIST } from '../theme/index.ts';
import type {
  MemoryOrganization,
  ThemeColorOverrides,
  ThemeId,
  TripArchive
} from '../types/index.ts';
import {
  formatJournalTimestamp,
  resolveMemorySectionTheme,
  resolveMemoryTheme
} from '../utils/index.ts';

const ORGANIZATION_LABELS: Record<MemoryOrganization, string> = {
  'by-day': '按天回顾',
  'by-theme': '按主题编排',
  mixed: '综合编排'
};

export interface MemoryPageProps {
  trip: TripArchive;
  storage: TripStorage;
  baseMemoryTheme?: {
    themeId: ThemeId;
    themeOverride?: ThemeColorOverrides;
  };
  onChangeMemoryTheme?: (themeId: ThemeId | null) => void;
  onChangeMemorySectionTheme?: (sectionId: string, themeId: ThemeId | null) => void;
  onLocatePlaceOnMap: (placeId: string) => void;
  onOpenPlaceDetail?: (placeId: string) => void;
  onOpenNotesPage: () => void;
  onOpenTransferModal: (initialView?: 'main' | 'spec-guide' | 'spec-memory') => void;
}

/**
 * Curated Memoir Reading Mode (`回忆`).
 * Preserves `data-slot="memory-mount"` from the upstream shell contract.
 */
export function MemoryPage({
  trip,
  storage,
  baseMemoryTheme,
  onChangeMemoryTheme,
  onChangeMemorySectionTheme,
  onLocatePlaceOnMap,
  onOpenPlaceDetail,
  onOpenNotesPage,
  onOpenTransferModal
}: MemoryPageProps) {
  const [lightboxState, setLightboxState] = useState<{
    slides: LightboxSlide[];
    index: number;
  } | null>(null);

  const placesById = useMemo(
    () => new Map(trip.guide.places.map((p) => [p.id, p])),
    [trip.guide.places]
  );
  const entriesById = useMemo(
    () => new Map(trip.journal.entries.map((e) => [e.id, e])),
    [trip.journal.entries]
  );
  const mediaById = useMemo(
    () => new Map(trip.journal.media.map((m) => [m.id, m])),
    [trip.journal.media]
  );

  const sortedRawPreview = useMemo(() => {
    return [...trip.journal.entries]
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))
      .slice(0, 4);
  }, [trip.journal.entries]);

  const memory = trip.memory;

  function scrollToSection(sectionId: string) {
    const el = document.getElementById(`memory-section-${sectionId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // Empty state when no curated memory package has been imported yet.
  if (!memory) {
    const photoCount = trip.journal.media.filter((m) => m.kind === 'photo').length;
    const audioCount = trip.journal.media.filter((m) => m.kind === 'audio').length;

    return (
      <div className="tg-memory-page" data-testid="memory-page" data-slot="memory-mount">
        <section className="tg-memory-empty" data-testid="memory-empty-state">
          <div className="tg-memory-empty-header">
            <p className="tg-eyebrow">Curated Memoir · Private Archive</p>
            <h1 className="tg-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <IconSparkles size={24} />
              <span>尚未导回精编回忆</span>
            </h1>
            <p className="tg-subtitle">
              本工具坚持把整理权留给你和你喜欢的外部 AI Agent：导出双友好旅行包（含{' '}
              <code>AGENT_DIGEST.md</code>、归类照片与语音），让 Agent 梳理成温润游记后导回这里。
              导回采用非破坏性合并，绝不会覆盖你的原始导览、随笔、照片与原声录音。
            </p>
          </div>

          <div className="tg-hero-meta-row">
            <span className="tg-badge tg-badge-accent">{trip.journal.entries.length} 条现场随笔</span>
            <span className="tg-badge">{photoCount} 张现场照片</span>
            <span className="tg-badge">{audioCount} 段原声语音</span>
            <span className="tg-badge">{trip.guide.places.length} 个导览地点</span>
          </div>

          <div className="tg-memory-empty-actions">
            <button
              type="button"
              className="tg-btn tg-btn-primary"
              onClick={() => onOpenTransferModal('main')}
              data-testid="memory-empty-export-btn"
            >
              <IconDownload size={16} />
              <span>导出旅行包（供 Agent 整理）</span>
            </button>
            <button
              type="button"
              className="tg-btn tg-btn-soft"
              onClick={() => onOpenTransferModal('main')}
              data-testid="memory-empty-import-btn"
            >
              <IconUpload size={16} />
              <span>导回回忆包</span>
            </button>
            <button
              type="button"
              className="tg-btn"
              onClick={() => onOpenTransferModal('spec-memory')}
              data-testid="memory-empty-spec-btn"
            >
              <IconCopy size={16} />
              <span>复制回忆整理规范</span>
            </button>
          </div>

          {/* Preview of existing raw field notes */}
          <div className="tg-memory-preview-card">
            <div className="tg-inline-header">
              <h2 className="tg-memory-subhead">
                <IconFeather size={13} />
                <span>当前现场碎片预览</span>
              </h2>
              <button
                type="button"
                className="tg-btn tg-btn-ghost tg-btn-sm"
                onClick={onOpenNotesPage}
                data-testid="memory-empty-open-notes-btn"
              >
                前往随手记
              </button>
            </div>

            {sortedRawPreview.length === 0 ? (
              <p className="tg-meta-note">
                当前行程还没有现场随手记。你可以先在旅途中记录文字、拍照或录一段环境音，之后再导出交给 Agent 整理成回忆画册。
              </p>
            ) : (
              <div className="tg-memory-raw-list">
                {sortedRawPreview.map((entry) => {
                  const place = entry.placeId ? placesById.get(entry.placeId) : undefined;
                  return (
                    <div key={entry.id} className="tg-memory-raw-note">
                      <div className="tg-memory-raw-note-head">
                        <h3 className="tg-memory-raw-note-title">
                          {entry.title || place?.name || entry.adHocPlaceName || '现场记录'}
                        </h3>
                        <span className="tg-memory-raw-note-time">
                          {formatJournalTimestamp(entry.recordedAt, true)}
                        </span>
                      </div>
                      <p className="tg-memory-raw-note-text">
                        {entry.text || '（纯媒体现场记录）'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  // Count total unique photos & audios referenced inside the curated memory
  const totalFeaturedMediaCount = new Set(
    memory.sections.flatMap((s) => s.featuredMediaIds ?? [])
  ).size;
  const totalLinkedPlacesCount = new Set(
    memory.sections.flatMap((s) => s.placeIds ?? [])
  ).size;
  const resolvedMemoryTheme = baseMemoryTheme ?? resolveMemoryTheme(trip, null);
  const followsTripTheme = !memory.themeId && !memory.themeOverride;

  return (
    <div className="tg-memory-page" data-testid="memory-page" data-slot="memory-mount">
      {/* Magazine Cover Card */}
      <header className="tg-memory-cover" data-testid="memory-cover">
        {trip.meta.coverImage && (
          <>
            <div className="tg-memory-cover-media">
              <MediaImage
                image={trip.meta.coverImage}
                storage={storage}
                className="tg-memory-cover-img"
                loading="eager"
              />
            </div>
            {trip.meta.coverImage.caption && (
              <div className="tg-memory-cover-caption">{trip.meta.coverImage.caption}</div>
            )}
          </>
        )}

        <div className="tg-memory-cover-body">
          <div className="tg-memory-kicker">
            <p
              className="tg-eyebrow"
              style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <IconSparkles size={13} />
              <span>Travel Memoir · 回忆阅读模式</span>
            </p>
            <span className="tg-badge tg-badge-accent">
              {ORGANIZATION_LABELS[memory.organization]}
            </span>
          </div>

          <h1 className="tg-memory-cover-title" data-testid="memory-title">
            {memory.title}
          </h1>

          {memory.subtitle && <p className="tg-memory-cover-subtitle">{memory.subtitle}</p>}

          <p className="tg-memory-cover-summary">{memory.summary}</p>

          <div className="tg-memory-cover-meta">
            <span className="tg-badge tg-badge-mono">
              {trip.meta.startDate} — {trip.meta.endDate}
            </span>
            <span className="tg-badge">{trip.meta.destination}</span>
            <span className="tg-badge">{memory.sections.length} 个章节</span>
            {totalLinkedPlacesCount > 0 && (
              <span className="tg-badge">{totalLinkedPlacesCount} 处足迹</span>
            )}
            {totalFeaturedMediaCount > 0 && (
              <span className="tg-badge">{totalFeaturedMediaCount} 份精选原片/原声</span>
            )}
          </div>

          {memory.importMeta && (
            <p className="tg-memory-provenance">
              {memory.importMeta.curatedBy ? `整理来源：${memory.importMeta.curatedBy}` : '已导回精编回忆'}
              {' · '}
              导入时间：{formatJournalTimestamp(memory.importMeta.importedAt, true)}
              {memory.importMeta.notes ? ` · ${memory.importMeta.notes}` : ''}
            </p>
          )}

          {onChangeMemoryTheme && (
            <div
              className="tg-memory-theme-bar"
              role="group"
              aria-label="回忆独立风格"
              data-testid="memory-theme-bar"
            >
              <span className="tg-memory-theme-label">回忆独立风格</span>
              <div className="tg-memory-theme-pills">
                <button
                  type="button"
                  className={`tg-memory-theme-pill${followsTripTheme ? ' tg-memory-theme-pill-active' : ''}`}
                  aria-pressed={followsTripTheme}
                  onClick={() => onChangeMemoryTheme(null)}
                  data-testid="memory-theme-follow-trip"
                >
                  跟随行程
                </button>
                {THEME_LIST.map((preset) => {
                  const isActive = memory.themeId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`tg-memory-theme-pill${isActive ? ' tg-memory-theme-pill-active' : ''}`}
                      aria-pressed={isActive}
                      onClick={() => onChangeMemoryTheme(preset.id)}
                      data-testid={`memory-theme-opt-${preset.id}`}
                    >
                      <span
                        className="tg-memory-theme-swatch"
                        style={{ backgroundColor: preset.tokens['--tg-accent-primary'] }}
                        aria-hidden="true"
                      />
                      <span>{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="tg-memory-cover-actions">
            <button
              type="button"
              className="tg-btn tg-btn-sm"
              onClick={() => onOpenTransferModal('main')}
              data-testid="memory-open-transfer-btn"
            >
              <IconUpload size={14} />
              <span>导出 / 更新回忆包</span>
            </button>
            <button
              type="button"
              className="tg-btn tg-btn-ghost tg-btn-sm"
              onClick={() => onOpenTransferModal('spec-memory')}
              data-testid="memory-open-spec-btn"
            >
              <IconCopy size={14} />
              <span>整理规范提示词</span>
            </button>
            <button
              type="button"
              className="tg-btn tg-btn-ghost tg-btn-sm"
              onClick={onOpenNotesPage}
            >
              <IconFeather size={14} />
              <span>查看全部原始随手记</span>
            </button>
          </div>
        </div>
      </header>

      {/* Chapter Table of Contents (shown when 2+ sections exist) */}
      {memory.sections.length > 1 && (
        <nav className="tg-memory-toc" aria-label="章节快速跳转">
          {memory.sections.map((section, idx) => (
            <button
              key={section.id}
              type="button"
              className="tg-memory-toc-btn"
              onClick={() => scrollToSection(section.id)}
            >
              <span style={{ fontFamily: 'var(--tg-font-mono)', opacity: 0.7 }}>
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span>{section.title}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Curated Chapters */}
      {memory.sections.map((section, idx) => (
        <MemorySectionCard
          key={section.id}
          section={section}
          index={idx}
          storage={storage}
          sectionTheme={resolveMemorySectionTheme(section, resolvedMemoryTheme)}
          onChangeSectionTheme={
            onChangeMemorySectionTheme
              ? (themeId) => onChangeMemorySectionTheme(section.id, themeId)
              : undefined
          }
          placesById={placesById}
          entriesById={entriesById}
          mediaById={mediaById}
          onOpenLightbox={(slides, startIndex) => setLightboxState({ slides, index: startIndex })}
          onLocatePlaceOnMap={onLocatePlaceOnMap}
          onOpenPlaceDetail={onOpenPlaceDetail}
        />
      ))}

      {/* Colophon */}
      <footer className="tg-memory-colophon">
        <p className="tg-meta-note">
          本页精编游记与原始导览、现场随笔、照片及原声录音分层并存，随时可重复导回新版回忆或导出完整 ZIP 珍藏。
        </p>
        {totalLinkedPlacesCount > 0 && (
          <div className="tg-memory-cover-actions">
            <button
              type="button"
              className="tg-btn tg-btn-sm"
              onClick={() => {
                const firstPlaceId = memory.sections.find((s) => s.placeIds?.length)?.placeIds?.[0];
                if (firstPlaceId) onLocatePlaceOnMap(firstPlaceId);
              }}
              data-testid="memory-colophon-map-btn"
            >
              <IconMap size={14} />
              <span>重访地图足迹</span>
            </button>
          </div>
        )}
      </footer>

      {lightboxState && (
        <ImageRefLightbox
          slides={lightboxState.slides}
          activeIndex={lightboxState.index}
          storage={storage}
          onChangeIndex={(nextIndex) =>
            setLightboxState((prev) => (prev ? { ...prev, index: nextIndex } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
}
