import { useState } from 'react';
import type { FormEvent } from 'react';
import { THEME_LIST } from '../../theme/index.ts';
import { CURRENT_SCHEMA_VERSION } from '../../types/index.ts';
import type { ThemeId, TripArchive } from '../../types/index.ts';
import { createEntityId, nowIsoString } from '../../utils/index.ts';
import { Modal } from '../common/Modal.tsx';

export interface CreateTripModalProps {
  onCreate: (trip: TripArchive) => Promise<void>;
  onClose: () => void;
}

export function CreateTripModal({ onCreate, onClose }: CreateTripModalProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [themeId, setThemeId] = useState<ThemeId>('japan-washi');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('请填写行程标题');
      return;
    }
    if (!destination.trim()) {
      setError('请填写目的地');
      return;
    }
    if (startDate > endDate) {
      setError('结束日期不能早于出发日期');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const now = nowIsoString();
      const newTrip: TripArchive = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        meta: {
          id: createEntityId('trip'),
          title: title.trim(),
          destination: destination.trim(),
          startDate,
          endDate,
          themeId,
          createdAt: now,
          updatedAt: now
        },
        guide: {
          overview: '',
          practicalTips: [],
          accommodations: [],
          transports: [],
          places: [],
          days: [
            {
              dayNumber: 1,
              date: startDate,
              title: '出发与第一天漫步',
              items: []
            }
          ]
        },
        journal: {
          entries: [],
          media: []
        }
      };
      await onCreate(newTrip);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建行程失败');
      setSaving(false);
    }
  }

  return (
    <Modal title="新建空白行程" onClose={onClose} testId="create-trip-modal">
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-field">
          <label className="tg-field-label" htmlFor="new-trip-title">
            行程标题 *
          </label>
          <input
            id="new-trip-title"
            className="tg-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：京都与奈良秋日红叶手账"
            required
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="new-trip-destination">
            目的地 *
          </label>
          <input
            id="new-trip-destination"
            className="tg-input"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="例如：京都 · 奈良"
            required
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="new-trip-start">
              出发日期
            </label>
            <input
              id="new-trip-start"
              type="date"
              className="tg-input"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) {
                  setEndDate(e.target.value);
                }
              }}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="new-trip-end">
              返程日期
            </label>
            <input
              id="new-trip-end"
              type="date"
              className="tg-input"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>

        <div className="tg-field">
          <span className="tg-field-label">视觉手账主题</span>
          <div className="tg-theme-grid">
            {THEME_LIST.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="tg-theme-card"
                aria-pressed={themeId === preset.id}
                onClick={() => setThemeId(preset.id)}
              >
                <div className="tg-theme-swatches" aria-hidden="true">
                  <span
                    className="tg-swatch-dot"
                    style={{ backgroundColor: preset.tokens['--tg-bg-canvas'] }}
                  />
                  <span
                    className="tg-swatch-dot"
                    style={{ backgroundColor: preset.tokens['--tg-accent-primary'] }}
                  />
                </div>
                <span className="tg-theme-name">{preset.name}</span>
              </button>
            ))}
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
            data-testid="submit-create-trip-btn"
          >
            {saving ? '创建中…' : '创建并打开'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
