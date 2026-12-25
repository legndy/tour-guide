import { useState } from 'react';
import type { FormEvent } from 'react';
import { PLACE_CATEGORIES } from '../../types/index.ts';
import type {
  DayScheduleItem,
  GeoPoint,
  GuideDay,
  Place,
  PlaceCategory,
  TripCity
} from '../../types/index.ts';
import { PLACE_CATEGORY_LABELS, createEntityId } from '../../utils/index.ts';
import { Modal } from '../common/Modal.tsx';

export interface AddPinModalProps {
  coordinates: GeoPoint;
  days: readonly GuideDay[];
  cities: readonly TripCity[];
  defaultDayNumber: number | null;
  defaultCityId: string | null;
  onSave: (place: Place, dayNumber: number | null, scheduleItem?: DayScheduleItem) => Promise<void>;
  onClose: () => void;
}

export function AddPinModal({
  coordinates,
  days,
  cities,
  defaultDayNumber,
  defaultCityId,
  onSave,
  onClose
}: AddPinModalProps) {
  const [name, setName] = useState('');
  const [localName, setLocalName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('attraction');
  const [summary, setSummary] = useState('');
  const [dayValue, setDayValue] = useState<string>(
    defaultDayNumber !== null ? String(defaultDayNumber) : ''
  );
  const [cityId, setCityId] = useState<string>(defaultCityId ?? '');
  const [latText, setLatText] = useState(coordinates.lat.toFixed(6));
  const [lngText, setLngText] = useState(coordinates.lng.toFixed(6));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请填写地点名称。');
      return;
    }
    const lat = Number(latText);
    const lng = Number(lngText);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('坐标超出有效范围（纬度 -90~90，经度 -180~180）。');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const placeId = createEntityId('place-pin');
      const finalSummary = summary.trim() || `在地图上标记的${PLACE_CATEGORY_LABELS[category]}。`;
      const place: Place = {
        id: placeId,
        name: trimmedName,
        category,
        summary: finalSummary,
        coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
        ...(localName.trim() ? { localName: localName.trim() } : {}),
        ...(cityId ? { cityId } : {}),
        tags: ['地图标记']
      };

      const targetDay = dayValue ? Number(dayValue) : null;
      const scheduleItem: DayScheduleItem | undefined =
        targetDay !== null
          ? {
              id: createEntityId('item'),
              title: trimmedName,
              placeId,
              note: '通过地图点选快速加入'
            }
          : undefined;

      await onSave(place, targetDay, scheduleItem);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存新地点失败，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title="在地图上贴新地点" onClose={onClose} testId="map-add-pin-modal">
      <form className="tg-form-stack" onSubmit={(e) => void handleSubmit(e)}>
        <div className="tg-form-row tg-form-row-2">
          <label className="tg-field" htmlFor="map-pin-lat">
            <span className="tg-field-label">纬度（lat）</span>
            <input
              id="map-pin-lat"
              type="text"
              inputMode="decimal"
              className="tg-input"
              value={latText}
              onChange={(e) => setLatText(e.target.value)}
            />
          </label>
          <label className="tg-field" htmlFor="map-pin-lng">
            <span className="tg-field-label">经度（lng）</span>
            <input
              id="map-pin-lng"
              type="text"
              inputMode="decimal"
              className="tg-input"
              value={lngText}
              onChange={(e) => setLngText(e.target.value)}
            />
          </label>
        </div>

        <label className="tg-field" htmlFor="map-pin-name">
          <span className="tg-field-label">地点名称 *</span>
          <input
            id="map-pin-name"
            type="text"
            className="tg-input"
            placeholder="例如：鲜花广场早市咖啡车"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>

        <div className="tg-form-row tg-form-row-2">
          <label className="tg-field" htmlFor="map-pin-category">
            <span className="tg-field-label">地点分类</span>
            <select
              id="map-pin-category"
              className="tg-select"
              value={category}
              onChange={(e) => setCategory(e.target.value as PlaceCategory)}
            >
              {PLACE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {PLACE_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </label>

          <label className="tg-field" htmlFor="map-pin-day">
            <span className="tg-field-label">加入哪一天行程</span>
            <select
              id="map-pin-day"
              className="tg-select"
              value={dayValue}
              onChange={(e) => setDayValue(e.target.value)}
            >
              <option value="">仅标记在地图上</option>
              {days.map((d) => (
                <option key={d.dayNumber} value={String(d.dayNumber)}>
                  第 {d.dayNumber} 天 · {d.date}
                </option>
              ))}
            </select>
          </label>
        </div>

        {cities.length > 1 && (
          <label className="tg-field" htmlFor="map-pin-city">
            <span className="tg-field-label">所属城市</span>
            <select
              id="map-pin-city"
              className="tg-select"
              value={cityId}
              onChange={(e) => setCityId(e.target.value)}
            >
              <option value="">不指定城市</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="tg-field" htmlFor="map-pin-local">
          <span className="tg-field-label">外文/当地名（可选）</span>
          <input
            id="map-pin-local"
            type="text"
            className="tg-input"
            placeholder="方便现场问路或核对门牌"
            value={localName}
            onChange={(e) => setLocalName(e.target.value)}
          />
        </label>

        <label className="tg-field" htmlFor="map-pin-summary">
          <span className="tg-field-label">一句话看点（可选）</span>
          <textarea
            id="map-pin-summary"
            className="tg-textarea"
            placeholder="随手记下为什么想来这里，或路过时的第一印象"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </label>

        {error && <p className="tg-form-error">{error}</p>}

        <div className="tg-form-actions">
          <button type="button" className="tg-btn tg-btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="tg-btn tg-btn-primary"
            disabled={submitting}
            data-testid="map-add-pin-submit"
          >
            {submitting ? '保存中…' : '保存并标记'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
