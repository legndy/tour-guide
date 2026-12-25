import { useState } from 'react';
import type { FormEvent } from 'react';
import { TRANSPORT_MODES } from '../../types/index.ts';
import type { TransportItem, TransportMode } from '../../types/index.ts';
import {
  TRANSPORT_MODE_LABELS,
  createEntityId,
  isoToLocalInputValue,
  localInputValueToIso
} from '../../utils/index.ts';
import { Modal } from '../common/Modal.tsx';

export interface TransportFormModalProps {
  initial?: TransportItem;
  defaultDate: string;
  onSave: (item: TransportItem) => Promise<void>;
  onClose: () => void;
}

export function TransportFormModal({
  initial,
  defaultDate,
  onSave,
  onClose
}: TransportFormModalProps) {
  const [mode, setMode] = useState<TransportMode>(initial?.mode ?? 'train');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [carrier, setCarrier] = useState(initial?.carrier ?? '');
  const [serviceNumber, setServiceNumber] = useState(initial?.serviceNumber ?? '');
  const [departurePlace, setDeparturePlace] = useState(initial?.departurePlace ?? '');
  const [arrivalPlace, setArrivalPlace] = useState(initial?.arrivalPlace ?? '');
  const [departureLocal, setDepartureLocal] = useState(
    initial ? isoToLocalInputValue(initial.departureTime) : `${defaultDate}T09:00`
  );
  const [arrivalLocal, setArrivalLocal] = useState(
    initial ? isoToLocalInputValue(initial.arrivalTime) : `${defaultDate}T11:00`
  );
  const [bookingReference, setBookingReference] = useState(initial?.bookingReference ?? '');
  const [seatInfo, setSeatInfo] = useState(initial?.seatInfo ?? '');
  const [terminalOrPlatform, setTerminalOrPlatform] = useState(
    initial?.terminalOrPlatform ?? ''
  );
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('请填写交通标题');
      return;
    }
    if (!departurePlace.trim() || !arrivalPlace.trim()) {
      setError('请填写出发地与目的地');
      return;
    }
    const existingOffset =
      initial?.departureTime.match(/(Z|[+-]\d{2}:\d{2})$/)?.[1] ?? 'Z';
    const departureTime = localInputValueToIso(departureLocal, existingOffset);
    const arrivalTime = localInputValueToIso(arrivalLocal, existingOffset);
    if (Date.parse(arrivalTime) < Date.parse(departureTime)) {
      setError('到达时间不能早于出发时间');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSave({
        id: initial?.id ?? createEntityId('tr'),
        mode,
        title: title.trim(),
        carrier: carrier.trim() || undefined,
        serviceNumber: serviceNumber.trim() || undefined,
        departurePlace: departurePlace.trim(),
        arrivalPlace: arrivalPlace.trim(),
        departurePlaceId: initial?.departurePlaceId,
        arrivalPlaceId: initial?.arrivalPlaceId,
        departureTime,
        arrivalTime,
        bookingReference: bookingReference.trim() || undefined,
        seatInfo: seatInfo.trim() || undefined,
        terminalOrPlatform: terminalOrPlatform.trim() || undefined,
        notes: notes.trim() || undefined
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存交通失败');
      setSaving(false);
    }
  }

  return (
    <Modal
      title={initial ? '编辑交通班次' : '新增交通班次'}
      onClose={onClose}
      testId="transport-form-modal"
    >
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-mode">
              交通方式
            </label>
            <select
              id="tr-mode"
              className="tg-select"
              value={mode}
              onChange={(e) => setMode(e.target.value as TransportMode)}
            >
              {TRANSPORT_MODES.map((m) => (
                <option key={m} value={m}>
                  {TRANSPORT_MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-number">
              车次 / 航班号
            </label>
            <input
              id="tr-number"
              className="tg-input"
              value={serviceNumber}
              onChange={(e) => setServiceNumber(e.target.value)}
              placeholder="例如：FR 9614"
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="tr-title">
            行程标题 *
          </label>
          <input
            id="tr-title"
            className="tg-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：红箭高铁（罗马 → 佛罗伦萨）"
            required
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-dep-place">
              出发地 *
            </label>
            <input
              id="tr-dep-place"
              className="tg-input"
              value={departurePlace}
              onChange={(e) => setDeparturePlace(e.target.value)}
              required
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-arr-place">
              目的地 *
            </label>
            <input
              id="tr-arr-place"
              className="tg-input"
              value={arrivalPlace}
              onChange={(e) => setArrivalPlace(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-dep-time">
              出发时间
            </label>
            <input
              id="tr-dep-time"
              type="datetime-local"
              className="tg-input"
              value={departureLocal}
              onChange={(e) => setDepartureLocal(e.target.value)}
              required
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-arr-time">
              到达时间
            </label>
            <input
              id="tr-arr-time"
              type="datetime-local"
              className="tg-input"
              value={arrivalLocal}
              onChange={(e) => setArrivalLocal(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-carrier">
              承运方
            </label>
            <input
              id="tr-carrier"
              className="tg-input"
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              placeholder="Trenitalia"
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-ref">
              确认号 / PNR
            </label>
            <input
              id="tr-ref"
              className="tg-input"
              value={bookingReference}
              onChange={(e) => setBookingReference(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-seat">
              座位信息
            </label>
            <input
              id="tr-seat"
              className="tg-input"
              value={seatInfo}
              onChange={(e) => setSeatInfo(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="tr-platform">
              站台 / 航站楼
            </label>
            <input
              id="tr-platform"
              className="tg-input"
              value={terminalOrPlatform}
              onChange={(e) => setTerminalOrPlatform(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="tr-notes">
            备注
          </label>
          <textarea
            id="tr-notes"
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
            data-testid="submit-transport-btn"
          >
            {saving ? '保存中…' : '保存交通'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
