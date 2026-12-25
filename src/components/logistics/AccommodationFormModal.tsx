import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AccommodationItem, TripCity } from '../../types/index.ts';
import { createEntityId } from '../../utils/index.ts';
import { Modal } from '../common/Modal.tsx';

export interface AccommodationFormModalProps {
  initial?: AccommodationItem;
  defaultCheckInDate: string;
  cities?: readonly TripCity[];
  defaultCityId?: string | null;
  onSave: (item: AccommodationItem) => Promise<void>;
  onClose: () => void;
}

export function AccommodationFormModal({
  initial,
  defaultCheckInDate,
  cities,
  defaultCityId,
  onSave,
  onClose
}: AccommodationFormModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [localName, setLocalName] = useState(initial?.localName ?? '');
  const [cityId, setCityId] = useState(initial?.cityId ?? defaultCityId ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [checkInDate, setCheckInDate] = useState(initial?.checkInDate ?? defaultCheckInDate);
  const [checkOutDate, setCheckOutDate] = useState(initial?.checkOutDate ?? defaultCheckInDate);
  const [checkInTime, setCheckInTime] = useState(initial?.checkInTime ?? '');
  const [checkOutTime, setCheckOutTime] = useState(initial?.checkOutTime ?? '');
  const [bookingReference, setBookingReference] = useState(initial?.bookingReference ?? '');
  const [contactPhone, setContactPhone] = useState(initial?.contactPhone ?? '');
  const [latText, setLatText] = useState(
    initial?.coordinates ? String(initial.coordinates.lat) : ''
  );
  const [lngText, setLngText] = useState(
    initial?.coordinates ? String(initial.coordinates.lng) : ''
  );
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('请填写酒店名称');
      return;
    }
    if (!address.trim()) {
      setError('请填写酒店地址');
      return;
    }
    if (checkInDate > checkOutDate) {
      setError('退房日期不能早于入住日期');
      return;
    }

    let coordinates = initial?.coordinates;
    if (latText.trim() || lngText.trim()) {
      const lat = Number(latText);
      const lng = Number(lngText);
      if (
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        !Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180
      ) {
        setError('经纬度若填写须为有效 WGS-84 数值');
        return;
      }
      coordinates = { lat, lng };
    } else {
      coordinates = undefined;
    }

    setError(null);
    setSaving(true);
    try {
      await onSave({
        id: initial?.id ?? createEntityId('acc'),
        name: name.trim(),
        localName: localName.trim() || undefined,
        cityId: cities && cities.length > 0 && cityId ? cityId : undefined,
        placeId: initial?.placeId,
        address: address.trim(),
        coordinates,
        checkInDate,
        checkOutDate,
        checkInTime: checkInTime.trim() || undefined,
        checkOutTime: checkOutTime.trim() || undefined,
        bookingReference: bookingReference.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        notes: notes.trim() || undefined
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存住宿失败');
      setSaving(false);
    }
  }

  return (
    <Modal
      title={initial ? '编辑住宿酒店' : '新增住宿酒店'}
      onClose={onClose}
      testId="accommodation-form-modal"
    >
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-name">
              酒店名称 *
            </label>
            <input
              id="acc-name"
              className="tg-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-local">
              外文名（可选）
            </label>
            <input
              id="acc-local"
              className="tg-input"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
            />
          </div>
        </div>

        {cities && cities.length > 1 && (
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-city">
              所属城市
            </label>
            <select
              id="acc-city"
              className="tg-select"
              value={cityId}
              onChange={(e) => setCityId(e.target.value)}
            >
              <option value="">不限定城市</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="acc-address">
            地址 *
          </label>
          <input
            id="acc-address"
            className="tg-input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-in-date">
              入住日期
            </label>
            <input
              id="acc-in-date"
              type="date"
              className="tg-input"
              value={checkInDate}
              onChange={(e) => {
                setCheckInDate(e.target.value);
                if (e.target.value > checkOutDate) setCheckOutDate(e.target.value);
              }}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-out-date">
              退房日期
            </label>
            <input
              id="acc-out-date"
              type="date"
              className="tg-input"
              value={checkOutDate}
              min={checkInDate}
              onChange={(e) => setCheckOutDate(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-in-time">
              入住时间（可选）
            </label>
            <input
              id="acc-in-time"
              className="tg-input"
              value={checkInTime}
              onChange={(e) => setCheckInTime(e.target.value)}
              placeholder="14:00"
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-out-time">
              退房时间（可选）
            </label>
            <input
              id="acc-out-time"
              className="tg-input"
              value={checkOutTime}
              onChange={(e) => setCheckOutTime(e.target.value)}
              placeholder="11:00"
            />
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-ref">
              预订确认号
            </label>
            <input
              id="acc-ref"
              className="tg-input"
              value={bookingReference}
              onChange={(e) => setBookingReference(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-phone">
              联系电话
            </label>
            <input
              id="acc-phone"
              className="tg-input"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-lat">
              纬度（可选）
            </label>
            <input
              id="acc-lat"
              type="number"
              step="any"
              className="tg-input"
              value={latText}
              onChange={(e) => setLatText(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="acc-lng">
              经度（可选）
            </label>
            <input
              id="acc-lng"
              type="number"
              step="any"
              className="tg-input"
              value={lngText}
              onChange={(e) => setLngText(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="acc-notes">
            备注
          </label>
          <textarea
            id="acc-notes"
            className="tg-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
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
            data-testid="submit-accommodation-btn"
          >
            {saving ? '保存中…' : '保存住宿'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
