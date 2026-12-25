import { useMemo, useState } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import { THEME_LIST, buildThemeOverrideStyle } from '../../theme/index.ts';
import type {
  JournalEntry,
  MediaAttachment,
  MemorySection,
  Place,
  ThemeId
} from '../../types/index.ts';
import type { EffectiveMemorySectionTheme } from '../../utils/index.ts';
import { formatByteSize, formatJournalTimestamp, toMediaSrc } from '../../utils/index.ts';
import {
  IconChevronDown,
  IconFeather,
  IconMapPin,
  IconVolume
} from '../common/Icons.tsx';
import { MediaImage } from '../common/MediaImage.tsx';
import { AudioPlayer } from '../notes/AudioPlayer.tsx';
import type { LightboxSlide } from './ImageRefLightbox.tsx';

export interface MemorySectionCardProps {
  section: MemorySection;
  index: number;
  storage: TripStorage;
  sectionTheme?: EffectiveMemorySectionTheme;
  onChangeSectionTheme?: (themeId: ThemeId | null) => void;
  placesById: ReadonlyMap<string, Place>;
  entriesById: ReadonlyMap<string, JournalEntry>;
  mediaById: ReadonlyMap<string, MediaAttachment>;
  onOpenLightbox: (slides: LightboxSlide[], startIndex: number) => void;
  onLocatePlaceOnMap: (placeId: string) => void;
  onOpenPlaceDetail?: (placeId: string) => void;
}

/**
 * Editorial chapter card for the Memory reading mode.
 * Pairs curated essay prose & pull quotes with inline photo gallery, embedded audio playback,
 * map footprint navigation chips, and an expandable drawer of the original raw field notes.
 */
export function MemorySectionCard({
  section,
  index,
  storage,
  sectionTheme,
  onChangeSectionTheme,
  placesById,
  entriesById,
  mediaById,
  onOpenLightbox,
  onLocatePlaceOnMap
}: MemorySectionCardProps) {
  const [rawOpen, setRawOpen] = useState(false);

  const chapterNo = String(index + 1).padStart(2, '0');

  // Combine featured photos (from journal.media) and static/supplemental featuredImages without duplicates.
  const slides = useMemo<LightboxSlide[]>(() => {
    const result: LightboxSlide[] = [];
    const seenKeys = new Set<string>();

    for (const mId of section.featuredMediaIds ?? []) {
      const media = mediaById.get(mId);
      if (!media || media.kind !== 'photo') continue;
      const key = `media:${media.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const metaParts = [
        '现场原片',
        formatJournalTimestamp(media.capturedAt, true),
        media.width && media.height ? `${media.width}×${media.height}` : '',
        formatByteSize(media.byteSize)
      ].filter(Boolean);
      result.push({
        image: {
          src: toMediaSrc(media.id),
          mediaId: media.id,
          alt: media.caption || media.fileName
        },
        caption: media.caption || media.fileName,
        meta: metaParts.join(' · ')
      });
    }

    for (const img of section.featuredImages ?? []) {
      const key = img.mediaId ? `media:${img.mediaId}` : `src:${img.src}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      result.push({
        image: img,
        caption: img.caption || img.alt,
        meta: img.credit ? `来源：${img.credit}` : '精编配图'
      });
    }

    return result;
  }, [section.featuredMediaIds, section.featuredImages, mediaById]);

  const featuredAudios = useMemo<MediaAttachment[]>(() => {
    const list: MediaAttachment[] = [];
    const seen = new Set<string>();
    for (const mId of section.featuredMediaIds ?? []) {
      if (seen.has(mId)) continue;
      const media = mediaById.get(mId);
      if (media && media.kind === 'audio') {
        seen.add(mId);
        list.push(media);
      }
    }
    return list;
  }, [section.featuredMediaIds, mediaById]);

  const linkedPlaces = useMemo<Place[]>(() => {
    const list: Place[] = [];
    const seen = new Set<string>();
    for (const pId of section.placeIds ?? []) {
      if (seen.has(pId)) continue;
      const place = placesById.get(pId);
      if (place) {
        seen.add(pId);
        list.push(place);
      }
    }
    return list;
  }, [section.placeIds, placesById]);

  const rawEntries = useMemo<JournalEntry[]>(() => {
    const list: JournalEntry[] = [];
    const seen = new Set<string>();
    for (const eId of section.journalEntryIds ?? []) {
      if (seen.has(eId)) continue;
      const entry = entriesById.get(eId);
      if (entry) {
        seen.add(eId);
        list.push(entry);
      }
    }
    return list;
  }, [section.journalEntryIds, entriesById]);

  const isThemed = Boolean(sectionTheme?.customized);
  const scopedOverrideStyle = isThemed
    ? buildThemeOverrideStyle(sectionTheme?.themeOverride)
    : undefined;

  return (
    <article
      id={`memory-section-${section.id}`}
      className="tg-memory-chapter"
      data-testid={`memory-section-${section.id}`}
      data-theme={isThemed ? sectionTheme?.themeId : undefined}
      data-section-themed={isThemed ? 'true' : undefined}
      style={scopedOverrideStyle}
    >
      <header className="tg-memory-chapter-header">
        <div className="tg-memory-chapter-meta">
          <span className="tg-memory-chapter-num">CHAPTER {chapterNo}</span>
          {section.dayNumber !== undefined && (
            <span className="tg-badge tg-badge-accent">第 {section.dayNumber} 天</span>
          )}
          {section.themeLabel && (
            <span className="tg-badge tg-badge-secondary">{section.themeLabel}</span>
          )}
          {onChangeSectionTheme && (
            <select
              className="tg-memory-section-theme-select"
              aria-label="本章风格"
              value={section.themeId ?? ''}
              onChange={(e) => {
                const next = e.target.value;
                onChangeSectionTheme(next === '' ? null : (next as ThemeId));
              }}
              data-testid={`memory-section-theme-select-${section.id}`}
            >
              <option value="">跟随回忆风格</option>
              {THEME_LIST.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  本章风格：{preset.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <h2 className="tg-memory-chapter-title">{section.title}</h2>
      </header>

      {/* Curated Essay Prose */}
      <div className="tg-memory-prose">
        {section.paragraphs.map((text, pIdx) => (
          <p key={`${section.id}-p-${pIdx}`} className="tg-memory-paragraph">
            {text}
          </p>
        ))}
      </div>

      {/* Editorial Pull Quote */}
      {section.pullQuote && (
        <blockquote className="tg-memory-quote" data-testid={`memory-quote-${section.id}`}>
          “{section.pullQuote}”
        </blockquote>
      )}

      {/* Photo Gallery (click any photo to open lightbox) */}
      {slides.length > 0 && (
        <div
          className={`tg-memory-gallery${slides.length > 1 ? ' tg-memory-gallery-multi' : ''}`}
          aria-label="章节精选图集"
          data-testid={`memory-gallery-${section.id}`}
        >
          {slides.map((slide, sIdx) => (
            <figure key={`${slide.image.mediaId ?? slide.image.src}-${sIdx}`} className="tg-memory-figure">
              <button
                type="button"
                className="tg-memory-figure-btn"
                onClick={() => onOpenLightbox(slides, sIdx)}
                aria-label={`查看大图：${slide.caption || slide.image.alt}`}
                data-testid={`memory-photo-btn-${section.id}-${sIdx}`}
              >
                <MediaImage
                  image={slide.image}
                  storage={storage}
                  className="tg-memory-figure-img"
                />
              </button>
              <figcaption className="tg-memory-figcaption">
                <span>{slide.caption || slide.image.alt}</span>
                {slide.meta && <span className="tg-memory-figcaption-tag">{slide.meta}</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {/* Embedded Voice Recordings */}
      {featuredAudios.length > 0 && (
        <section
          className="tg-memory-audio-block"
          aria-label="章节原声语音回放"
          data-testid={`memory-audio-block-${section.id}`}
        >
          <h3 className="tg-memory-subhead">
            <IconVolume size={13} />
            <span>原声语音记忆 · {featuredAudios.length} 段</span>
          </h3>
          {featuredAudios.map((audio) => (
            <AudioPlayer
              key={audio.id}
              attachment={audio}
              storage={storage}
              compact
              testId={`memory-audio-player-${audio.id}`}
            />
          ))}
        </section>
      )}

      {/* Map Footprint Linkage Chips */}
      {linkedPlaces.length > 0 && (
        <section className="tg-memory-places" aria-label="本章足迹地点">
          <h3 className="tg-memory-subhead">
            <IconMapPin size={13} />
            <span>点击定位到地图足迹</span>
          </h3>
          <div className="tg-memory-place-chips">
            {linkedPlaces.map((place) => (
              <button
                key={place.id}
                type="button"
                className="tg-memory-place-chip"
                onClick={() => onLocatePlaceOnMap(place.id)}
                data-testid={`memory-locate-place-${place.id}`}
              >
                <IconMapPin size={13} />
                <span className="tg-memory-place-chip-text">{place.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Collapsible Raw Field Notes Comparison */}
      {rawEntries.length > 0 && (
        <div className="tg-memory-raw-wrap">
          <button
            type="button"
            className="tg-memory-raw-toggle"
            aria-expanded={rawOpen}
            onClick={() => setRawOpen((prev) => !prev)}
            data-testid={`memory-raw-toggle-${section.id}`}
          >
            <span className="tg-memory-raw-toggle-label">
              <IconFeather size={14} />
              <span>对照当时现场原始笔记（{rawEntries.length} 条）</span>
            </span>
            <IconChevronDown
              size={16}
              className={`tg-memory-raw-chevron${rawOpen ? ' tg-memory-raw-chevron-open' : ''}`}
            />
          </button>

          {rawOpen && (
            <div className="tg-memory-raw-list" data-testid={`memory-raw-list-${section.id}`}>
              {rawEntries.map((entry) => {
                const place = entry.placeId ? placesById.get(entry.placeId) : undefined;
                const entryAudios = entry.mediaIds
                  .map((id) => mediaById.get(id))
                  .filter((m): m is MediaAttachment => Boolean(m && m.kind === 'audio'));
                return (
                  <div
                    key={entry.id}
                    className="tg-memory-raw-note"
                    data-testid={`memory-raw-note-${entry.id}`}
                  >
                    <div className="tg-memory-raw-note-head">
                      <h4 className="tg-memory-raw-note-title">
                        {entry.title || place?.name || entry.adHocPlaceName || '现场碎片'}
                      </h4>
                      <span className="tg-memory-raw-note-time">
                        {formatJournalTimestamp(entry.recordedAt, true)}
                      </span>
                    </div>
                    <p className="tg-memory-raw-note-text">{entry.text || '（纯媒体现场记录）'}</p>
                    <div className="tg-hero-meta-row">
                      {entry.mood && <span className="tg-badge">心情：{entry.mood}</span>}
                      {place && (
                        <button
                          type="button"
                          className="tg-badge tg-badge-accent"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onLocatePlaceOnMap(place.id)}
                        >
                          <IconMapPin size={11} />
                          <span>{place.name}</span>
                        </button>
                      )}
                      {!place && entry.adHocPlaceName && (
                        <span className="tg-badge">{entry.adHocPlaceName}</span>
                      )}
                      {entry.tags?.map((tag) => (
                        <span key={tag} className="tg-badge">
                          #{tag}
                        </span>
                      ))}
                    </div>
                    {entryAudios.length > 0 && (
                      <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {entryAudios.map((audio) => (
                          <AudioPlayer
                            key={`raw-${entry.id}-${audio.id}`}
                            attachment={audio}
                            storage={storage}
                            compact
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
