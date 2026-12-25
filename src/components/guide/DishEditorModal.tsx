import { useState } from 'react';
import type { FormEvent } from 'react';
import type { RecommendedDish } from '../../types/index.ts';
import { Modal } from '../common/Modal.tsx';

export interface DishEditorModalProps {
  initial?: RecommendedDish;
  onSave: (dish: RecommendedDish) => Promise<void>;
  onClose: () => void;
}

export function DishEditorModal({ initial, onSave, onClose }: DishEditorModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [localName, setLocalName] = useState(initial?.localName ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [priceHint, setPriceHint] = useState(initial?.priceHint ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('请填写菜品名称');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        localName: localName.trim() || undefined,
        description: description.trim() || undefined,
        priceHint: priceHint.trim() || undefined
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存菜品失败');
      setSaving(false);
    }
  }

  return (
    <Modal title={initial ? '编辑推荐菜品' : '新增推荐菜品'} onClose={onClose}>
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-field">
          <label className="tg-field-label" htmlFor="dish-name">
            菜品名称 *
          </label>
          <input
            id="dish-name"
            className="tg-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="dish-local">
              外文菜名
            </label>
            <input
              id="dish-local"
              className="tg-input"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="dish-price">
              参考价格
            </label>
            <input
              id="dish-price"
              className="tg-input"
              value={priceHint}
              onChange={(e) => setPriceHint(e.target.value)}
              placeholder="例如：€15"
            />
          </div>
        </div>
        <div className="tg-field">
          <label className="tg-field-label" htmlFor="dish-desc">
            口感与点单说明
          </label>
          <textarea
            id="dish-desc"
            className="tg-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {error && <p className="tg-form-error">{error}</p>}

        <div className="tg-form-actions">
          <button type="button" className="tg-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="tg-btn tg-btn-primary" disabled={saving}>
            {saving ? '保存中…' : '保存菜品'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
