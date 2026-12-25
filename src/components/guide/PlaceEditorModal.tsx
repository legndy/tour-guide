import { useState } from 'react';
import type { FormEvent } from 'react';
import { PLACE_CATEGORIES } from '../../types/index.ts';
import type { Place, PlaceCategory } from '../../types/index.ts';
import { PLACE_CATEGORY_LABELS } from '../../utils/index.ts';
import { Modal } from '../common/Modal.tsx';

export interface PlaceEditorModalProps {
  place: Place;
  onSave: (updated: Place) => Promise<void>;
  onClose: () => void;
}

export function PlaceEditorModal({ place, onSave, onClose }: PlaceEditorModalProps) {
  const [name, setName] = useState(place.name);
  const [localName, setLocalName] = useState(place.localName ?? '');
  const [category, setCategory] = useState<PlaceCategory>(place.category);
  const [summary, setSummary] = useState(place.summary);
  const [description, setDescription] = useState(place.description ?? '');
  const [address, setAddress] = useState(place.address ?? '');
  const [neighborhood, setNeighborhood] = useState(place.neighborhood ?? '');
  const [navigationNote, setNavigationNote] = useState(place.navigationNote ?? '');
  const [openingHours, setOpeningHours] = useState(place.openingHours ?? '');
  const [bookingInfo, setBookingInfo] = useState(place.bookingInfo ?? '');
  const [priceRange, setPriceRange] = useState(place.priceRange ?? '');
  const [durationText, setDurationText] = useState(
    place.estimatedDurationMin !== undefined ? String(place.estimatedDurationMin) : ''
  );
  const [tipsText, setTipsText] = useState((place.tips ?? []).join('\n'));
  const [latText, setLatText] = useState(String(place.coordinates.lat));
  const [lngText, setLngText] = useState(String(place.coordinates.lng));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('地点名称不能为空');
      return;
    }
    if (!summary.trim()) {
      setError('简介不能为空');
      return;
    }
    const lat = Number(latText);
    const lng = Number(lngText);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setError('纬度必须是 [-90, 90] 范围内的数字');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('经度必须是 [-180, 180] 范围内的数字');
      return;
    }

    const parsedDuration = durationText.trim() ? Number(durationText) : undefined;
    if (parsedDuration !== undefined && (!Number.isFinite(parsedDuration) || parsedDuration < 0)) {
      setError('建议停留时长需为非负数字（分钟）');
      return;
    }

    const tips = tipsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    setError(null);
    setSaving(true);
    try {
      const updated: Place = {
        ...place,
        name: name.trim(),
        localName: localName.trim() || undefined,
        category,
        summary: summary.trim(),
        description: description.trim() || undefined,
        address: address.trim() || undefined,
        neighborhood: neighborhood.trim() || undefined,
        navigationNote: navigationNote.trim() || undefined,
        openingHours: openingHours.trim() || undefined,
        bookingInfo: bookingInfo.trim() || undefined,
        priceRange: priceRange.trim() || undefined,
        estimatedDurationMin: parsedDuration,
        tips: tips.length > 0 ? tips : undefined,
        coordinates: { lat, lng }
      };
      await onSave(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
      setSaving(false);
    }
  }

  return (
    <Modal title="编辑地点信息" onClose={onClose} testId="place-editor-modal">
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-name">
            地点名称 *
          </label>
          <input
            id="edit-place-name"
            className="tg-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-local">
              当地名称
            </label>
            <input
              id="edit-place-local"
              className="tg-input"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-category">
              类别
            </label>
            <select
              id="edit-place-category"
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

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-summary">
            一句话概要 *
          </label>
          <textarea
            id="edit-place-summary"
            className="tg-textarea"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-desc">
            深度导览正文
          </label>
          <textarea
            id="edit-place-desc"
            className="tg-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-neighborhood">
              街区 / 片区
            </label>
            <input
              id="edit-place-neighborhood"
              className="tg-input"
              value={neighborhood}
              onChange={(e) => setNeighborhood(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-price">
              价位 / 人均
            </label>
            <input
              id="edit-place-price"
              className="tg-input"
              value={priceRange}
              onChange={(e) => setPriceRange(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-address">
            地址
          </label>
          <input
            id="edit-place-address"
            className="tg-input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-hours">
              开放 / 营业时间
            </label>
            <input
              id="edit-place-hours"
              className="tg-input"
              value={openingHours}
              onChange={(e) => setOpeningHours(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-duration">
              建议时长（分钟）
            </label>
            <input
              id="edit-place-duration"
              type="number"
              min="0"
              className="tg-input"
              value={durationText}
              onChange={(e) => setDurationText(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-booking">
            预约 / 门票说明
          </label>
          <input
            id="edit-place-booking"
            className="tg-input"
            value={bookingInfo}
            onChange={(e) => setBookingInfo(e.target.value)}
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-nav">
            到达 / 交通提示
          </label>
          <input
            id="edit-place-nav"
            className="tg-input"
            value={navigationNote}
            onChange={(e) => setNavigationNote(e.target.value)}
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="edit-place-tips">
            实用贴士（每行一条）
          </label>
          <textarea
            id="edit-place-tips"
            className="tg-textarea"
            value={tipsText}
            onChange={(e) => setTipsText(e.target.value)}
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-lat">
              纬度 (lat)
            </label>
            <input
              id="edit-place-lat"
              type="number"
              step="any"
              className="tg-input"
              value={latText}
              onChange={(e) => setLatText(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="edit-place-lng">
              经度 (lng)
            </label>
            <input
              id="edit-place-lng"
              type="number"
              step="any"
              className="tg-input"
              value={lngText}
              onChange={(e) => setLngText(e.target.value)}
            />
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
            data-testid="submit-place-edit-btn"
          >
            {saving ? '保存中…' : '保存修改'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
