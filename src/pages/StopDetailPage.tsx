import { useState } from 'react';
import {
  IconArrowLeft,
  IconCopy,
  IconEdit,
  IconFeather,
  IconMapPin,
  IconNavigation,
  IconPlus,
  IconTrash
} from '../components/common/Icons.tsx';
import { MediaImage } from '../components/common/MediaImage.tsx';
import { PlaceImagePicker } from '../components/common/PlaceImagePicker.tsx';
import { DishEditorModal } from '../components/guide/DishEditorModal.tsx';
import { HighlightEditorModal } from '../components/guide/HighlightEditorModal.tsx';
import { PlaceEditorModal } from '../components/guide/PlaceEditorModal.tsx';
import { PlaceJournalSection } from '../components/notes/PlaceJournalSection.tsx';
import type { TripStorage } from '../storage/index.ts';
import type {
  GuideDay,
  ImageRef,
  JournalEntry,
  MediaAttachment,
  Place,
  PlaceHighlight,
  RecommendedDish
} from '../types/index.ts';
import {
  PLACE_CATEGORY_LABELS,
  buildCopyTextForPlace,
  buildGoogleMapsUrl,
  copyToClipboard,
  extractMediaIdFromImage,
  formatDuration
} from '../utils/index.ts';

export interface StopDetailPageProps {
  tripId: string;
  place: Place;
  places?: readonly Place[];
  days?: readonly GuideDay[];
  journalEntries?: readonly JournalEntry[];
  journalMedia?: readonly MediaAttachment[];
  storage: TripStorage;
  onBack: () => void;
  onLocateOnMap?: () => void;
  onOpenNotesPage?: () => void;
  onUpdatePlace: (updated: Place) => Promise<void>;
  onMutatePlace?: (placeId: string, updater: (current: Place) => Place) => Promise<void>;
  onDeleteHighlight?: (placeId: string, highlightId: string) => Promise<void>;
  onSaveJournalEntry?: (entry: JournalEntry, mediaAttachments: MediaAttachment[]) => Promise<void>;
  onDeleteJournalEntry?: (entryId: string) => Promise<void>;
  onToast: (message: string) => void;
}

export function StopDetailPage({
  tripId,
  place,
  places,
  days = [],
  journalEntries = [],
  journalMedia = [],
  storage,
  onBack,
  onLocateOnMap,
  onOpenNotesPage,
  onUpdatePlace,
  onMutatePlace,
  onDeleteHighlight,
  onSaveJournalEntry,
  onDeleteJournalEntry,
  onToast
}: StopDetailPageProps) {
  const [editingPlace, setEditingPlace] = useState(false);
  const [editingHighlight, setEditingHighlight] = useState<PlaceHighlight | 'new' | null>(null);
  const [editingDish, setEditingDish] = useState<{ index: number | 'new'; dish?: RecommendedDish } | null>(
    null
  );

  const navUrl = buildGoogleMapsUrl({
    coordinates: place.coordinates,
    address: place.address,
    name: place.localName ?? place.name
  });
  const isFood = place.category === 'restaurant' || place.category === 'cafe';
  const durationLabel = formatDuration(place.estimatedDurationMin);
  const coverImage = place.images?.[0];
  const extraImages = place.images?.slice(1) ?? [];

  async function handleCopyInfo() {
    const ok = await copyToClipboard(buildCopyTextForPlace(place));
    onToast(ok ? '已复制地点信息' : '复制失败，请手动长按选取');
  }

  async function commitUploadedImage(
    img: ImageRef,
    updater: () => Promise<void>,
    successMsg: string
  ) {
    try {
      await updater();
      onToast(successMsg);
    } catch (err) {
      const id = extractMediaIdFromImage(img);
      if (id) {
        await storage.deleteMedia(id).catch(() => undefined);
      }
      onToast(err instanceof Error ? err.message : '保存配图失败');
    }
  }

  async function mutatePlace(updater: (current: Place) => Place) {
    if (onMutatePlace) {
      await onMutatePlace(place.id, updater);
    } else {
      await onUpdatePlace(updater(place));
    }
  }

  async function handleReplaceCover(img: ImageRef) {
    await commitUploadedImage(
      img,
      () =>
        mutatePlace((current) => {
          const rest = current.images?.slice(1) ?? [];
          return { ...current, images: [img, ...rest] };
        }),
      '已更新并离线保存配图'
    );
  }

  async function handleAppendGalleryImage(img: ImageRef) {
    await commitUploadedImage(
      img,
      () =>
        mutatePlace((current) => ({
          ...current,
          images: [...(current.images ?? []), img]
        })),
      '已添加离线配图'
    );
  }

  async function handleSaveHighlight(next: PlaceHighlight) {
    let isUpdate = false;
    await mutatePlace((current) => {
      const list = current.highlights ?? [];
      const idx = list.findIndex((h) => h.id === next.id);
      isUpdate = idx >= 0;
      const updatedList = isUpdate
        ? list.map((h, i) => (i === idx ? next : h))
        : [...list, next];
      return { ...current, highlights: updatedList };
    });
    setEditingHighlight(null);
    onToast(isUpdate ? '已保存看点修改' : '已新增馆内看点');
  }

  async function handleReplaceHighlightImage(highlightId: string, img: ImageRef) {
    await commitUploadedImage(
      img,
      () =>
        mutatePlace((current) => {
          const updatedList = (current.highlights ?? []).map((hl) => {
            if (hl.id !== highlightId) return hl;
            const rest = hl.images?.slice(1) ?? [];
            return { ...hl, images: [img, ...rest] };
          });
          return { ...current, highlights: updatedList };
        }),
      '已替换看点离线配图'
    );
  }

  async function handleDeleteHighlight(highlightId: string) {
    try {
      if (onDeleteHighlight) {
        await onDeleteHighlight(place.id, highlightId);
      } else {
        await mutatePlace((current) => {
          const updatedList = (current.highlights ?? []).filter((hl) => hl.id !== highlightId);
          return {
            ...current,
            highlights: updatedList.length > 0 ? updatedList : undefined
          };
        });
        onToast('已删除该看点');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除看点失败');
    }
  }

  async function handleSaveDish(dish: RecommendedDish) {
    const isNew = editingDish?.index === 'new';
    const targetIdx = editingDish?.index;
    await mutatePlace((current) => {
      const list = current.recommendedDishes ?? [];
      const updatedList = isNew
        ? [...list, dish]
        : list.map((item, idx) => (idx === targetIdx ? dish : item));
      return { ...current, recommendedDishes: updatedList };
    });
    setEditingDish(null);
    onToast(isNew ? '已新增推荐菜品' : '已保存菜品修改');
  }

  async function handleDeleteDish(targetIndex: number) {
    try {
      await mutatePlace((current) => {
        const updatedList = (current.recommendedDishes ?? []).filter(
          (_, idx) => idx !== targetIndex
        );
        return {
          ...current,
          recommendedDishes: updatedList.length > 0 ? updatedList : undefined
        };
      });
      onToast('已删除该菜品');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除菜品失败');
    }
  }

  return (
    <div data-testid="stop-detail-page">
      <div className="tg-detail-backbar">
        <button
          type="button"
          className="tg-btn tg-btn-sm tg-btn-ghost"
          onClick={onBack}
          data-testid="detail-back-btn"
        >
          <IconArrowLeft size={16} />
          返回每日导览
        </button>
        <button
          type="button"
          className="tg-btn tg-btn-sm"
          onClick={() => setEditingPlace(true)}
          data-testid="edit-place-btn"
        >
          <IconEdit size={15} />
          编辑文案
        </button>
      </div>

      {/* Main Place Overview Card */}
      <article className="tg-card">
        <div className="tg-detail-media-wrap">
          {coverImage ? (
            <MediaImage
              image={coverImage}
              storage={storage}
              className="tg-detail-hero-img"
              loading="eager"
            />
          ) : null}
          <div className="tg-detail-media-overlay">
            <PlaceImagePicker
              tripId={tripId}
              storage={storage}
              label={coverImage ? '更换封面图' : '补充离线封面图'}
              defaultAlt={place.name}
              onImageSaved={(img) => void handleReplaceCover(img)}
              onError={(msg) => onToast(msg)}
              testId="place-cover-image-input"
            />
            {coverImage && (
              <PlaceImagePicker
                tripId={tripId}
                storage={storage}
                label="+ 追加配图"
                defaultAlt={`${place.name} 配图`}
                onImageSaved={(img) => void handleAppendGalleryImage(img)}
                onError={(msg) => onToast(msg)}
                className="tg-btn tg-btn-sm tg-btn-ghost"
              />
            )}
          </div>
          {extraImages.length > 0 && (
            <div className="tg-gallery-strip">
              {extraImages.map((img) => (
                <div key={img.src} className="tg-gallery-item">
                  <MediaImage image={img} storage={storage} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="tg-hero-meta-row">
          <span className={`tg-badge ${isFood ? 'tg-badge-secondary' : 'tg-badge-accent'}`}>
            {PLACE_CATEGORY_LABELS[place.category]}
          </span>
          {place.neighborhood && (
            <span className="tg-badge">
              <IconMapPin size={12} />
              {place.neighborhood}
            </span>
          )}
          {durationLabel && <span className="tg-badge">{durationLabel}</span>}
        </div>

        <h1 className="tg-title">{place.name}</h1>
        {place.localName && <p className="tg-detail-local-name">{place.localName}</p>}

        <p className="tg-subtitle" style={{ color: 'var(--tg-text-primary)' }}>
          {place.summary}
        </p>

        {place.description && <p className="tg-overview-text">{place.description}</p>}

        {/* Quick Actions: External Google Maps + Locate on Map + Copy */}
        <div className="tg-hero-actions">
          {navUrl && (
            <a
              href={navUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tg-btn tg-btn-primary"
              data-testid="detail-maps-link"
            >
              <IconNavigation size={16} />
              Google Maps 导航
            </a>
          )}
          {onLocateOnMap && (
            <button
              type="button"
              className="tg-btn tg-btn-soft"
              onClick={onLocateOnMap}
              data-testid="detail-locate-map-btn"
            >
              <IconMapPin size={16} />
              在地图上定位
            </button>
          )}
          <button
            type="button"
            className="tg-btn"
            onClick={() => void handleCopyInfo()}
            data-testid="detail-copy-btn"
          >
            <IconCopy size={16} />
            复制地址与信息
          </button>
          {onSaveJournalEntry && (
            <button
              type="button"
              className="tg-btn tg-btn-soft"
              onClick={() => {
                const section = document.getElementById('place-journal-section');
                if (section && typeof section.scrollIntoView === 'function') {
                  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }}
              data-testid="detail-jump-journal-btn"
            >
              <IconFeather size={16} />
              此地随手记
            </button>
          )}
        </div>

        {/* Practical Meta Grid */}
        {(place.openingHours ||
          place.bookingInfo ||
          place.priceRange ||
          place.address ||
          place.navigationNote) && (
          <div className="tg-detail-info-grid">
            {place.openingHours && (
              <div className="tg-info-cell">
                <span className="tg-info-label">开放 / 营业时间</span>
                <span className="tg-info-value">{place.openingHours}</span>
              </div>
            )}
            {place.priceRange && (
              <div className="tg-info-cell">
                <span className="tg-info-label">参考价位</span>
                <span className="tg-info-value">{place.priceRange}</span>
              </div>
            )}
            {place.bookingInfo && (
              <div className="tg-info-cell" style={{ gridColumn: '1 / -1' }}>
                <span className="tg-info-label">预约与门票</span>
                <span className="tg-info-value">{place.bookingInfo}</span>
              </div>
            )}
            {place.address && (
              <div className="tg-info-cell" style={{ gridColumn: '1 / -1' }}>
                <span className="tg-info-label">地址</span>
                <span className="tg-info-value">{place.address}</span>
              </div>
            )}
            {place.navigationNote && (
              <div className="tg-info-cell" style={{ gridColumn: '1 / -1' }}>
                <span className="tg-info-label">到达方式</span>
                <span className="tg-info-value">{place.navigationNote}</span>
              </div>
            )}
          </div>
        )}

        {place.tips && place.tips.length > 0 && (
          <div>
            <span className="tg-info-label">现场实用贴士</span>
            <ul className="tg-tips-inline">
              {place.tips.map((tip, i) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
          </div>
        )}

        {place.tags && place.tags.length > 0 && (
          <>
            <hr className="tg-divider" />
            <div className="tg-tag-row">
              {place.tags.map((tag) => (
                <span key={tag} className="tg-badge">
                  #{tag}
                </span>
              ))}
            </div>
          </>
        )}
      </article>

      {/* Recommended Dishes Section (for restaurants/cafes or places with dishes) */}
      {(isFood || (place.recommendedDishes && place.recommendedDishes.length > 0)) && (
        <section style={{ marginBottom: 'var(--tg-space-5)' }} aria-label="推荐菜品">
          <div className="tg-section-header">
            <h2 className="tg-section-title">必点推荐菜</h2>
            <button
              type="button"
              className="tg-btn tg-btn-sm tg-btn-soft"
              onClick={() => setEditingDish({ index: 'new' })}
              data-testid="add-dish-btn"
            >
              <IconPlus size={15} />
              新增菜品
            </button>
          </div>

          {place.recommendedDishes && place.recommendedDishes.length > 0 ? (
            <div className="tg-dish-grid">
              {place.recommendedDishes.map((dish, idx) => (
                <article key={`${dish.name}-${idx}`} className="tg-dish-card">
                  <div className="tg-dish-top">
                    <h3 className="tg-dish-name">{dish.name}</h3>
                    {dish.priceHint && <span className="tg-dish-price">{dish.priceHint}</span>}
                  </div>
                  {dish.localName && <span className="tg-dish-local">{dish.localName}</span>}
                  {dish.description && <p className="tg-dish-desc">{dish.description}</p>}
                  <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-ghost"
                      onClick={() => setEditingDish({ index: idx, dish })}
                    >
                      <IconEdit size={13} />
                      编辑
                    </button>
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-ghost"
                      onClick={() => void handleDeleteDish(idx)}
                      aria-label={`删除菜品 ${dish.name}`}
                    >
                      <IconTrash size={13} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="tg-empty-state">
              <p className="tg-subtitle">还没有录入推荐菜品，点右上角可随时补充。</p>
            </div>
          )}
        </section>
      )}

      {/* Fine-grained Highlights Section */}
      {(!isFood || (place.highlights && place.highlights.length > 0)) && (
        <section aria-label="馆内细粒度看点">
          <div className="tg-section-header">
            <h2 className="tg-section-title">
              细粒度看点（{place.highlights?.length ?? 0}）
            </h2>
            <button
              type="button"
              className="tg-btn tg-btn-sm tg-btn-soft"
              onClick={() => setEditingHighlight('new')}
              data-testid="add-highlight-btn"
            >
              <IconPlus size={15} />
              新增看点
            </button>
          </div>

          {place.highlights && place.highlights.length > 0 ? (
            <div className="tg-highlight-list">
              {place.highlights.map((hl, idx) => {
                const hlImg = hl.images?.[0];
                return (
                  <article
                    key={hl.id}
                    className="tg-highlight-card"
                    data-testid={`highlight-card-${hl.id}`}
                  >
                    {hlImg && (
                      <div className="tg-highlight-media">
                        <MediaImage image={hlImg} storage={storage} loading="lazy" />
                        {hlImg.caption && (
                          <div className="tg-highlight-caption">{hlImg.caption}</div>
                        )}
                      </div>
                    )}
                    <div className="tg-highlight-body">
                      <div className="tg-highlight-header">
                        <div>
                          <span className="tg-highlight-index">
                            看点 {String(idx + 1).padStart(2, '0')}
                          </span>
                          <h3 className="tg-highlight-title">{hl.title}</h3>
                          {hl.localName && (
                            <p className="tg-stop-local" style={{ fontStyle: 'italic' }}>
                              {hl.localName}
                            </p>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="tg-icon-btn"
                            onClick={() => setEditingHighlight(hl)}
                            aria-label={`编辑看点 ${hl.title}`}
                            data-testid={`edit-highlight-${hl.id}`}
                          >
                            <IconEdit size={15} />
                          </button>
                          <button
                            type="button"
                            className="tg-icon-btn"
                            onClick={() => void handleDeleteHighlight(hl.id)}
                            aria-label={`删除看点 ${hl.title}`}
                            data-testid={`delete-highlight-${hl.id}`}
                          >
                            <IconTrash size={15} />
                          </button>
                        </div>
                      </div>

                      {hl.locationHint && (
                        <div>
                          <span className="tg-badge tg-badge-accent">
                            <IconMapPin size={12} />
                            {hl.locationHint}
                          </span>
                        </div>
                      )}

                      <p className="tg-stop-summary" style={{ color: 'var(--tg-text-primary)' }}>
                        {hl.summary}
                      </p>

                      {hl.story && <p className="tg-highlight-story">{hl.story}</p>}

                      {hl.viewingTips && (
                        <div className="tg-highlight-tip">
                          <strong>观看贴士：</strong>
                          {hl.viewingTips}
                        </div>
                      )}

                      <div className="tg-card-actions">
                        <PlaceImagePicker
                          tripId={tripId}
                          storage={storage}
                          label={hlImg ? '替换配图' : '补充离线配图'}
                          defaultAlt={hl.title}
                          onImageSaved={(img) => void handleReplaceHighlightImage(hl.id, img)}
                          onError={(msg) => onToast(msg)}
                          testId={`highlight-image-input-${hl.id}`}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="tg-empty-state">
              <p className="tg-subtitle">还没有细分看点，可将馆内必看展品或建筑细节逐条记录在此。</p>
            </div>
          )}
        </section>
      )}

      {onSaveJournalEntry && onDeleteJournalEntry && (
        <PlaceJournalSection
          tripId={tripId}
          place={place}
          places={places ?? [place]}
          days={days}
          journalEntries={journalEntries}
          journalMedia={journalMedia}
          storage={storage}
          onSaveEntry={onSaveJournalEntry}
          onDeleteEntry={onDeleteJournalEntry}
          onOpenNotesPage={onOpenNotesPage}
          onToast={onToast}
        />
      )}

      {editingPlace && (
        <PlaceEditorModal
          place={place}
          onSave={async (updated) => {
            await onUpdatePlace(updated);
            setEditingPlace(false);
            onToast('已保存地点修改');
          }}
          onClose={() => setEditingPlace(false)}
        />
      )}

      {editingHighlight && (
        <HighlightEditorModal
          tripId={tripId}
          storage={storage}
          initial={editingHighlight === 'new' ? undefined : editingHighlight}
          onSave={handleSaveHighlight}
          onClose={() => setEditingHighlight(null)}
        />
      )}

      {editingDish && (
        <DishEditorModal
          initial={editingDish.dish}
          onSave={handleSaveDish}
          onClose={() => setEditingDish(null)}
        />
      )}
    </div>
  );
}
