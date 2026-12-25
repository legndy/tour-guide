import type { Place } from '../../types/index.ts';
import { PLACE_CATEGORY_LABELS, buildGoogleMapsUrl } from '../../utils/index.ts';
import {
  IconArrowRight,
  IconClose,
  IconFeather,
  IconMapPin,
  IconNavigation
} from '../common/Icons.tsx';

export interface PinSummaryCardProps {
  place: Place;
  order?: number;
  dayTitle?: string;
  cityName?: string;
  noteCount?: number;
  onOpenDetail: (placeId: string) => void;
  onOpenPlaceJournal?: (placeId: string) => void;
  onClose: () => void;
}

export function PinSummaryCard({
  place,
  order,
  dayTitle,
  cityName,
  noteCount = 0,
  onOpenDetail,
  onOpenPlaceJournal,
  onClose
}: PinSummaryCardProps) {
  const navUrl = buildGoogleMapsUrl({
    coordinates: place.coordinates,
    address: place.address,
    name: place.localName ?? place.name
  });
  const highlightsCount = place.highlights?.length ?? 0;
  const dishesCount = place.recommendedDishes?.length ?? 0;
  const isFood = place.category === 'restaurant' || place.category === 'cafe';

  return (
    <article
      className="tg-pin-summary"
      data-testid="map-pin-summary-card"
      aria-label={`${place.name} 地点摘要`}
    >
      <div className="tg-pin-summary-header">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="tg-stop-meta" style={{ marginBottom: 4 }}>
            <span className={`tg-badge ${isFood ? 'tg-badge-secondary' : 'tg-badge-accent'}`}>
              {PLACE_CATEGORY_LABELS[place.category]}
            </span>
            {order !== undefined && (
              <span className="tg-badge tg-badge-mono">第 {order} 站</span>
            )}
            {cityName && <span className="tg-badge">{cityName}</span>}
            {highlightsCount > 0 && (
              <span className="tg-badge">{highlightsCount} 个看点</span>
            )}
            {dishesCount > 0 && (
              <span className="tg-badge">{dishesCount} 道推荐菜</span>
            )}
            {noteCount > 0 && (
              <span className="tg-badge tg-badge-secondary" data-testid="map-pin-summary-notes-badge">
                <IconFeather size={11} />
                {noteCount} 条随手记
              </span>
            )}
          </div>
          <h2 className="tg-pin-summary-title">{place.name}</h2>
          {place.localName && (
            <p className="tg-stop-local" style={{ fontStyle: 'italic' }}>
              {place.localName}
            </p>
          )}
        </div>
        <button
          type="button"
          className="tg-icon-btn"
          onClick={onClose}
          aria-label="收起地点卡片"
          data-testid="map-pin-summary-close"
        >
          <IconClose size={17} />
        </button>
      </div>

      <p className="tg-stop-summary">{place.summary}</p>

      <div className="tg-stop-meta" style={{ marginBottom: 0 }}>
        {dayTitle && <span className="tg-meta-note">{dayTitle}</span>}
        <span className="tg-badge tg-badge-mono" style={{ fontSize: '0.68rem' }}>
          <IconMapPin size={11} />
          {place.coordinates.lat.toFixed(4)}, {place.coordinates.lng.toFixed(4)}
        </span>
      </div>

      <div className="tg-pin-summary-actions">
        <button
          type="button"
          className="tg-btn tg-btn-primary tg-btn-sm"
          onClick={() => onOpenDetail(place.id)}
          data-testid="map-pin-open-detail"
        >
          查看导览详情
          <IconArrowRight size={15} />
        </button>
        {onOpenPlaceJournal && (
          <button
            type="button"
            className="tg-btn tg-btn-soft tg-btn-sm"
            onClick={() => onOpenPlaceJournal(place.id)}
            data-testid="map-pin-open-journal"
          >
            <IconFeather size={14} />
            {noteCount > 0 ? `随手记 (${noteCount})` : '记一笔'}
          </button>
        )}
        {navUrl && (
          <a
            href={navUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="tg-btn tg-btn-sm"
            data-testid="map-pin-google-nav"
          >
            <IconNavigation size={14} />
            Google 导航
          </a>
        )}
      </div>
    </article>
  );
}
