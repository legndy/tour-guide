import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import { PLACE_CATEGORIES } from '../../types/index.ts';
import type { DayScheduleItem, ImageRef, Place, PlaceCategory, TripCity } from '../../types/index.ts';
import { PLACE_CATEGORY_LABELS, createEntityId, extractMediaIdFromImage } from '../../utils/index.ts';
import { MediaImage } from '../common/MediaImage.tsx';
import { Modal } from '../common/Modal.tsx';
import { PlaceImagePicker } from '../common/PlaceImagePicker.tsx';

export interface AddPlaceModalProps {
  tripId: string;
  dayNumber: number;
  storage: TripStorage;
  defaultCoordinates?: { lat: number; lng: number };
  cities?: readonly TripCity[];
  defaultCityId?: string | null;
  onAdd: (place: Place, scheduleItem: DayScheduleItem) => Promise<void>;
  onClose: () => void;
}

export function AddPlaceModal({
  tripId,
  dayNumber,
  storage,
  defaultCoordinates,
  cities,
  defaultCityId,
  onAdd,
  onClose
}: AddPlaceModalProps) {
  const [name, setName] = useState('');
  const [localName, setLocalName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('attraction');
  const [cityId, setCityId] = useState<string>(defaultCityId ?? cities?.[0]?.id ?? '');
  const [timeSlot, setTimeSlot] = useState('');
  const [summary, setSummary] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [latText, setLatText] = useState(
    defaultCoordinates ? String(Number(defaultCoordinates.lat.toFixed(5))) : '41.9022'
  );
  const [lngText, setLngText] = useState(
    defaultCoordinates ? String(Number(defaultCoordinates.lng.toFixed(5))) : '12.4539'
  );
  const [coverImage, setCoverImage] = useState<ImageRef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const stagedMediaIdsRef = useRef<Set<string>>(new Set());
  const committedRef = useRef(false);

  useEffect(() => {
    const stagedIds = stagedMediaIdsRef.current;
    return () => {
      if (committedRef.current || stagedIds.size === 0) return;
      for (const id of stagedIds) {
        void storage.deleteMedia(id).catch(() => undefined);
      }
      stagedIds.clear();
    };
  }, [storage]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('请填写地点名称');
      return;
    }
    if (!summary.trim()) {
      setError('请填写一句话简介');
      return;
    }
    const lat = Number(latText);
    const lng = Number(lngText);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setError('纬度必须是 -90 到 90 之间的数字');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('经度必须是 -180 到 180 之间的数字');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const placeId = createEntityId('place');
      const place: Place = {
        id: placeId,
        name: name.trim(),
        localName: localName.trim() || undefined,
        category,
        cityId: cities && cities.length > 0 && cityId ? cityId : undefined,
        summary: summary.trim(),
        address: address.trim() || undefined,
        coordinates: { lat, lng },
        images: coverImage ? [coverImage] : undefined
      };
      const scheduleItem: DayScheduleItem = {
        id: createEntityId('item'),
        timeSlot: timeSlot.trim() || undefined,
        title: name.trim(),
        placeId,
        note: note.trim() || undefined
      };
      committedRef.current = true;
      await onAdd(place, scheduleItem);
      stagedMediaIdsRef.current.clear();
    } catch (err) {
      committedRef.current = false;
      setError(err instanceof Error ? err.message : '添加地点失败');
      setSaving(false);
    }
  }

  return (
    <Modal title={`添加到第 ${dayNumber} 天`} onClose={onClose} testId="add-place-modal">
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-field">
          <label className="tg-field-label" htmlFor="add-place-name">
            地点名称 *
          </label>
          <input
            id="add-place-name"
            className="tg-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：特莱维喷泉 / Gelateria del Teatro"
            required
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="add-place-local">
              当地名称（可选）
            </label>
            <input
              id="add-place-local"
              className="tg-input"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
              placeholder="Fontana di Trevi"
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="add-place-category">
              类别
            </label>
            <select
              id="add-place-category"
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
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="add-place-time">
              时间段（可选）
            </label>
            <input
              id="add-place-time"
              className="tg-input"
              value={timeSlot}
              onChange={(e) => setTimeSlot(e.target.value)}
              placeholder="例如：16:00 - 17:00"
            />
          </div>
          {cities && cities.length > 1 && (
            <div className="tg-field">
              <label className="tg-field-label" htmlFor="add-place-city">
                所属城市
              </label>
              <select
                id="add-place-city"
                className="tg-select"
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
              >
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="add-place-summary">
            一句话简介 *
          </label>
          <textarea
            id="add-place-summary"
            className="tg-textarea"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="为什么想去这里、推荐看什么或吃什么……"
            required
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="add-place-address">
            地址（可选）
          </label>
          <input
            id="add-place-address"
            className="tg-input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="用于复制与导航降级"
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="add-place-lat">
              纬度 (lat)
            </label>
            <input
              id="add-place-lat"
              type="number"
              step="any"
              className="tg-input"
              value={latText}
              onChange={(e) => setLatText(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="add-place-lng">
              经度 (lng)
            </label>
            <input
              id="add-place-lng"
              type="number"
              step="any"
              className="tg-input"
              value={lngText}
              onChange={(e) => setLngText(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="add-place-note">
            日程备注（可选）
          </label>
          <input
            id="add-place-note"
            className="tg-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例如：顺路买杯咖啡"
          />
        </div>

        <div className="tg-field">
          <span className="tg-field-label">配图（可选，离线存入本机）</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--tg-space-3)' }}>
            <PlaceImagePicker
              tripId={tripId}
              storage={storage}
              label={coverImage ? '更换图片' : '选择本地图片'}
              defaultAlt={name || '新地点配图'}
              onImageSaved={(img) => {
                setCoverImage((prev) => {
                  const prevId = extractMediaIdFromImage(prev);
                  if (prevId && stagedMediaIdsRef.current.has(prevId)) {
                    stagedMediaIdsRef.current.delete(prevId);
                    void storage.deleteMedia(prevId).catch(() => undefined);
                  }
                  const nextId = extractMediaIdFromImage(img);
                  if (nextId) {
                    stagedMediaIdsRef.current.add(nextId);
                  }
                  return img;
                });
              }}
              onError={(msg) => setError(msg)}
              testId="add-place-image-input"
            />
            {coverImage && (
              <div className="tg-gallery-item" style={{ width: 64, height: 48 }}>
                <MediaImage image={coverImage} storage={storage} />
              </div>
            )}
          </div>
        </div>

        {error && <p className="tg-form-error">{error}</p>}

        <div className="tg-form-actions">
          <button type="button" className="tg-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="tg-btn tg-btn-primary"
            disabled={saving}
            data-testid="submit-add-place-btn"
          >
            {saving ? '保存中…' : '保存地点'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
