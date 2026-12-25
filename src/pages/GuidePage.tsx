import { useMemo, useState } from 'react';
import { AddPlaceModal } from '../components/guide/AddPlaceModal.tsx';
import { CityFilterBar } from '../components/guide/CityFilterBar.tsx';
import {
  IconArrowRight,
  IconChevronDown,
  IconMapPin,
  IconNavigation,
  IconPalette,
  IconPlus
} from '../components/common/Icons.tsx';
import { MediaImage } from '../components/common/MediaImage.tsx';
import type { TripStorage } from '../storage/index.ts';
import { THEME_PRESETS } from '../theme/index.ts';
import type {
  DayScheduleItem,
  GuideDay,
  Place,
  ThemeId,
  TripArchive
} from '../types/index.ts';
import {
  PLACE_CATEGORY_LABELS,
  buildGoogleMapsUrl,
  formatShortDate
} from '../utils/index.ts';

export interface GuidePageProps {
  trip: TripArchive;
  storage: TripStorage;
  effectiveThemeId: ThemeId;
  activeCityId: string | null;
  selectedDayNumber: number;
  onSelectCity: (cityId: string | null) => void;
  onSelectDay: (dayNumber: number) => void;
  onOpenPlace: (placeId: string) => void;
  onOpenThemeSwitcher: () => void;
  onOpenTrips: () => void;
  onOpenLogistics: () => void;
  onAddPlaceToDay: (dayNumber: number, place: Place, item: DayScheduleItem) => Promise<void>;
  onAddDay: () => Promise<void>;
}

export function GuidePage({
  trip,
  storage,
  effectiveThemeId,
  activeCityId,
  selectedDayNumber,
  onSelectCity,
  onSelectDay,
  onOpenPlace,
  onOpenThemeSwitcher,
  onOpenTrips,
  onOpenLogistics,
  onAddPlaceToDay,
  onAddDay
}: GuidePageProps) {
  const [showAddPlace, setShowAddPlace] = useState(false);

  const cities = trip.guide.cities ?? [];
  const hasMultiCity = cities.length > 1;

  const placesById = useMemo(
    () => new Map(trip.guide.places.map((p) => [p.id, p])),
    [trip.guide.places]
  );
  const transportsById = useMemo(
    () => new Map(trip.guide.transports.map((t) => [t.id, t])),
    [trip.guide.transports]
  );
  const accommodationsById = useMemo(
    () => new Map(trip.guide.accommodations.map((a) => [a.id, a])),
    [trip.guide.accommodations]
  );

  // Filter days by active city when multi-city mode is active and a city is selected.
  const visibleDays: GuideDay[] = useMemo(() => {
    if (!hasMultiCity || !activeCityId) {
      return trip.guide.days;
    }
    const filtered = trip.guide.days.filter((day) => {
      if (day.cityId === activeCityId) return true;
      return day.items.some((item) => {
        const place = item.placeId ? placesById.get(item.placeId) : undefined;
        return place?.cityId === activeCityId;
      });
    });
    return filtered;
  }, [hasMultiCity, activeCityId, trip.guide.days, placesById]);

  const activeDay =
    visibleDays.find((d) => d.dayNumber === selectedDayNumber) ?? visibleDays[0] ?? null;

  const visibleItems = useMemo(() => {
    if (!activeDay) return [];
    if (!hasMultiCity || !activeCityId || activeDay.cityId === activeCityId) {
      return activeDay.items;
    }
    return activeDay.items.filter((item) => {
      if (!item.placeId) return false;
      return placesById.get(item.placeId)?.cityId === activeCityId;
    });
  }, [activeDay, hasMultiCity, activeCityId, placesById]);

  const totalHighlights = useMemo(
    () => trip.guide.places.reduce((sum, p) => sum + (p.highlights?.length ?? 0), 0),
    [trip.guide.places]
  );

  const activeCity = activeCityId ? cities.find((c) => c.id === activeCityId) : undefined;
  const heroImage = activeCity?.coverImage ?? trip.meta.coverImage;
  const themePreset = THEME_PRESETS[effectiveThemeId];

  const defaultCoords = useMemo(() => {
    if (!activeDay) return trip.guide.places[0]?.coordinates;
    for (const item of activeDay.items) {
      const place = item.placeId ? placesById.get(item.placeId) : undefined;
      if (place) return place.coordinates;
    }
    return trip.guide.places[0]?.coordinates;
  }, [activeDay, placesById, trip.guide.places]);

  return (
    <div data-testid="guide-page">
      {/* Editorial Hero Card */}
      <article className="tg-card tg-hero-card">
        {heroImage && (
          <div className="tg-hero-media">
            <MediaImage image={heroImage} storage={storage} loading="eager" />
          </div>
        )}
        <div className="tg-hero-body">
          <div className="tg-hero-meta-row">
            <span className="tg-badge tg-badge-accent">{trip.meta.destination}</span>
            <span className="tg-badge">
              {trip.meta.startDate} — {trip.meta.endDate}
            </span>
            <span className="tg-badge tg-badge-mono">{themePreset.name}</span>
          </div>
          <h1 className="tg-title">{trip.meta.title}</h1>
          {trip.meta.subtitle && <p className="tg-subtitle">{trip.meta.subtitle}</p>}
          {trip.guide.overview && <p className="tg-overview-text">{trip.guide.overview}</p>}

          <div className="tg-stats-row" aria-label="行程概览统计">
            <div className="tg-stat-pill">
              <strong>{trip.guide.days.length}</strong>
              <span>天行程</span>
            </div>
            <div className="tg-stat-pill">
              <strong>{trip.guide.places.length}</strong>
              <span>个地点</span>
            </div>
            <div className="tg-stat-pill">
              <strong>{totalHighlights}</strong>
              <span>处细粒度看点</span>
            </div>
          </div>

          <div className="tg-hero-actions">
            <button
              type="button"
              className="tg-btn tg-btn-sm tg-btn-soft"
              onClick={onOpenThemeSwitcher}
              data-testid="guide-theme-btn"
            >
              <IconPalette size={15} />
              切换主题
            </button>
            <button type="button" className="tg-btn tg-btn-sm" onClick={onOpenLogistics}>
              查看交通与酒店
            </button>
            <button type="button" className="tg-btn tg-btn-sm tg-btn-ghost" onClick={onOpenTrips}>
              管理全部行程
            </button>
          </div>
        </div>
      </article>

      {/* Practical Tips */}
      {trip.guide.practicalTips && trip.guide.practicalTips.length > 0 && (
        <details className="tg-tips-box">
          <summary className="tg-tips-summary">
            <span>行前与现场实用贴士（{trip.guide.practicalTips.length} 条）</span>
            <IconChevronDown size={16} />
          </summary>
          <ul className="tg-tips-list">
            {trip.guide.practicalTips.map((tip, idx) => (
              <li key={idx}>{tip}</li>
            ))}
          </ul>
        </details>
      )}

      {/* Multi-city Switcher (auto-hidden for single-city / unsplit trips) */}
      <CityFilterBar cities={cities} activeCityId={activeCityId} onSelectCity={onSelectCity} />

      {/* Day selector section */}
      <section aria-label="每日行程时间线">
        <div className="tg-section-header">
          <h2 className="tg-section-title">每日导览</h2>
          <div style={{ display: 'flex', gap: 'var(--tg-space-2)' }}>
            {activeDay && (
              <button
                type="button"
                className="tg-btn tg-btn-sm tg-btn-primary"
                onClick={() => setShowAddPlace(true)}
                data-testid="open-add-place-btn"
              >
                <IconPlus size={15} />
                添加地点
              </button>
            )}
            <button type="button" className="tg-btn tg-btn-sm" onClick={() => void onAddDay()}>
              + 新增一天
            </button>
          </div>
        </div>

        {visibleDays.length > 0 ? (
          <>
            <div className="tg-day-strip" role="tablist" aria-label="选择日程">
              {visibleDays.map((day) => {
                const selected = activeDay?.dayNumber === day.dayNumber;
                return (
                  <button
                    key={day.dayNumber}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className="tg-day-tab"
                    data-testid={`day-tab-${day.dayNumber}`}
                    onClick={() => onSelectDay(day.dayNumber)}
                  >
                    <span className="tg-day-tab-num">第 {day.dayNumber} 天</span>
                    <span className="tg-day-tab-date">{formatShortDate(day.date)}</span>
                  </button>
                );
              })}
            </div>

            {activeDay && (
              <>
                <div className="tg-card tg-day-heading-card">
                  <div className="tg-hero-meta-row">
                    <span className="tg-badge tg-badge-accent">
                      Day {activeDay.dayNumber} · {activeDay.date}
                    </span>
                    {activeDay.cityId && hasMultiCity && (
                      <span className="tg-badge">
                        {cities.find((c) => c.id === activeDay.cityId)?.name}
                      </span>
                    )}
                  </div>
                  <h3 className="tg-day-heading-title">{activeDay.title}</h3>
                  {activeDay.summary && <p className="tg-subtitle">{activeDay.summary}</p>}
                </div>

                {visibleItems.length === 0 ? (
                  <div className="tg-empty-state">
                    <p className="tg-subtitle">这一天还没有安排地点，随时可以临时添加一个。</p>
                    <button
                      type="button"
                      className="tg-btn tg-btn-primary"
                      onClick={() => setShowAddPlace(true)}
                    >
                      <IconPlus size={16} />
                      添加第一个地点
                    </button>
                  </div>
                ) : (
                  <div className="tg-timeline">
                    {visibleItems.map((item) => {
                      const place = item.placeId ? placesById.get(item.placeId) : undefined;
                      const transport = item.transportId
                        ? transportsById.get(item.transportId)
                        : undefined;
                      const acc = item.accommodationId
                        ? accommodationsById.get(item.accommodationId)
                        : undefined;
                      const isFood =
                        place?.category === 'restaurant' || place?.category === 'cafe';
                      const thumb = place?.images?.[0];
                      const navUrl = place
                        ? buildGoogleMapsUrl({
                            coordinates: place.coordinates,
                            address: place.address,
                            name: place.localName ?? place.name
                          })
                        : acc
                          ? buildGoogleMapsUrl({
                              coordinates: acc.coordinates,
                              address: acc.address,
                              name: acc.name
                            })
                          : null;

                      return (
                        <div key={item.id} className="tg-timeline-item">
                          <div className="tg-timeline-rail" aria-hidden="true">
                            <span
                              className={`tg-timeline-dot ${isFood ? 'tg-timeline-dot-restaurant' : ''}`}
                            />
                            <span className="tg-timeline-line" />
                          </div>

                          <article
                            className={`tg-stop-card ${place ? 'tg-stop-card-interactive' : ''}`}
                            data-testid={`schedule-item-${item.id}`}
                            onClick={
                              place
                                ? (event) => {
                                    const target = event.target;
                                    if (target instanceof Element && target.closest('a, button')) {
                                      return;
                                    }
                                    const selection = window.getSelection?.()?.toString();
                                    if (selection) return;
                                    onOpenPlace(place.id);
                                  }
                                : undefined
                            }
                          >
                            <div className="tg-stop-top">
                              <div className="tg-stop-main">
                                <div className="tg-stop-meta">
                                  {item.timeSlot && (
                                    <span className="tg-stop-time">{item.timeSlot}</span>
                                  )}
                                  {place && (
                                    <span
                                      className={`tg-badge ${isFood ? 'tg-badge-secondary' : 'tg-badge-accent'}`}
                                    >
                                      {PLACE_CATEGORY_LABELS[place.category]}
                                    </span>
                                  )}
                                  {transport && (
                                    <span className="tg-badge tg-badge-mono">
                                      {transport.serviceNumber ?? '交通'}
                                    </span>
                                  )}
                                  {acc && !place && (
                                    <span className="tg-badge tg-badge-accent">住宿</span>
                                  )}
                                </div>

                                <h4 className="tg-stop-title">{item.title}</h4>
                                {place?.localName && (
                                  <p className="tg-stop-local">{place.localName}</p>
                                )}
                              </div>

                              {thumb && (
                                <div className="tg-stop-thumb">
                                  <MediaImage image={thumb} storage={storage} />
                                </div>
                              )}
                            </div>

                            {place?.summary && <p className="tg-stop-summary">{place.summary}</p>}
                            {item.note && <p className="tg-stop-note">备注：{item.note}</p>}

                            <div className="tg-stop-footer">
                              <div className="tg-stop-tags">
                                {place?.neighborhood && (
                                  <span className="tg-badge">
                                    <IconMapPin size={12} />
                                    {place.neighborhood}
                                  </span>
                                )}
                                {place?.highlights && place.highlights.length > 0 && (
                                  <span className="tg-badge tg-badge-accent">
                                    {place.highlights.length} 处看点
                                  </span>
                                )}
                                {place?.recommendedDishes && place.recommendedDishes.length > 0 && (
                                  <span className="tg-badge tg-badge-secondary">
                                    {place.recommendedDishes.length} 道推荐菜
                                  </span>
                                )}
                              </div>

                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {navUrl && (
                                  <a
                                    href={navUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="tg-btn tg-btn-sm tg-btn-ghost"
                                    aria-label={`导航前往 ${place?.name ?? acc?.name ?? item.title}`}
                                    onClick={(event) => event.stopPropagation()}
                                  >
                                    <IconNavigation size={14} />
                                    导航
                                  </a>
                                )}
                                {place && (
                                  <button
                                    type="button"
                                    className="tg-btn tg-btn-sm tg-btn-soft"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      onOpenPlace(place.id);
                                    }}
                                    data-testid={`open-place-${place.id}`}
                                  >
                                    <span>查看详情</span>
                                    <IconArrowRight size={14} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <div className="tg-empty-state">
            <p className="tg-subtitle">当前筛选下暂无日程。</p>
            {activeCityId && (
              <button
                type="button"
                className="tg-btn"
                onClick={() => onSelectCity(null)}
              >
                返回全部城市
              </button>
            )}
          </div>
        )}
      </section>

      {showAddPlace && activeDay && (
        <AddPlaceModal
          tripId={trip.meta.id}
          dayNumber={activeDay.dayNumber}
          storage={storage}
          defaultCoordinates={defaultCoords}
          cities={cities}
          defaultCityId={activeCityId ?? activeDay.cityId}
          onAdd={async (place, item) => {
            await onAddPlaceToDay(activeDay.dayNumber, place, item);
            setShowAddPlace(false);
          }}
          onClose={() => setShowAddPlace(false)}
        />
      )}
    </div>
  );
}
