import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { ImageRef, PlaceHighlight } from '../../types/index.ts';
import { createEntityId, extractMediaIdFromImage } from '../../utils/index.ts';
import { MediaImage } from '../common/MediaImage.tsx';
import { Modal } from '../common/Modal.tsx';
import { PlaceImagePicker } from '../common/PlaceImagePicker.tsx';

export interface HighlightEditorModalProps {
  tripId: string;
  storage: TripStorage;
  initial?: PlaceHighlight;
  onSave: (highlight: PlaceHighlight) => Promise<void>;
  onClose: () => void;
}

export function HighlightEditorModal({
  tripId,
  storage,
  initial,
  onSave,
  onClose
}: HighlightEditorModalProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [localName, setLocalName] = useState(initial?.localName ?? '');
  const [locationHint, setLocationHint] = useState(initial?.locationHint ?? '');
  const [summary, setSummary] = useState(initial?.summary ?? '');
  const [story, setStory] = useState(initial?.story ?? '');
  const [viewingTips, setViewingTips] = useState(initial?.viewingTips ?? '');
  const [images, setImages] = useState<ImageRef[]>(initial?.images ?? []);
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
    if (!title.trim()) {
      setError('请填写看点标题');
      return;
    }
    if (!summary.trim()) {
      setError('请填写看点简介');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const next: PlaceHighlight = {
        id: initial?.id ?? createEntityId('hl'),
        title: title.trim(),
        localName: localName.trim() || undefined,
        locationHint: locationHint.trim() || undefined,
        summary: summary.trim(),
        story: story.trim() || undefined,
        viewingTips: viewingTips.trim() || undefined,
        images: images.length > 0 ? images : undefined
      };
      committedRef.current = true;
      await onSave(next);
      stagedMediaIdsRef.current.clear();
    } catch (err) {
      committedRef.current = false;
      setError(err instanceof Error ? err.message : '保存看点失败');
      setSaving(false);
    }
  }

  return (
    <Modal
      title={initial ? '编辑看点' : '新增馆内看点'}
      onClose={onClose}
      testId="highlight-editor-modal"
    >
      <form className="tg-form-stack" onSubmit={handleSubmit}>
        <div className="tg-field">
          <label className="tg-field-label" htmlFor="hl-title">
            看点名称 *
          </label>
          <input
            id="hl-title"
            className="tg-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="hl-local">
              外文原名
            </label>
            <input
              id="hl-local"
              className="tg-input"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
            />
          </div>
          <div className="tg-field">
            <label className="tg-field-label" htmlFor="hl-location">
              馆内方位提示
            </label>
            <input
              id="hl-location"
              className="tg-input"
              value={locationHint}
              onChange={(e) => setLocationHint(e.target.value)}
              placeholder="例如：主祭坛正上方"
            />
          </div>
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="hl-summary">
            一句话概要 *
          </label>
          <textarea
            id="hl-summary"
            className="tg-textarea"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="hl-story">
            背景讲解
          </label>
          <textarea
            id="hl-story"
            className="tg-textarea"
            value={story}
            onChange={(e) => setStory(e.target.value)}
          />
        </div>

        <div className="tg-field">
          <label className="tg-field-label" htmlFor="hl-tips">
            观看贴士
          </label>
          <textarea
            id="hl-tips"
            className="tg-textarea"
            value={viewingTips}
            onChange={(e) => setViewingTips(e.target.value)}
          />
        </div>

        <div className="tg-field">
          <span className="tg-field-label">看点离线配图</span>
          <div className="tg-hero-actions" style={{ marginTop: 0 }}>
            <PlaceImagePicker
              tripId={tripId}
              storage={storage}
              label={images.length > 0 ? '替换主图' : '上传本地配图'}
              defaultAlt={title || '看点配图'}
              onImageSaved={(img) => {
                setImages((prev) => {
                  const replaced = prev[0];
                  const rest = prev.slice(1);
                  const oldId = extractMediaIdFromImage(replaced);
                  if (oldId && stagedMediaIdsRef.current.has(oldId)) {
                    stagedMediaIdsRef.current.delete(oldId);
                    void storage.deleteMedia(oldId).catch(() => undefined);
                  }
                  const newId = extractMediaIdFromImage(img);
                  if (newId) {
                    stagedMediaIdsRef.current.add(newId);
                  }
                  return [img, ...rest];
                });
              }}
              onError={(msg) => setError(msg)}
              testId="highlight-editor-image-input"
            />
            {images.length > 0 && (
              <button
                type="button"
                className="tg-btn tg-btn-sm tg-btn-ghost"
                onClick={() => {
                  setImages((prev) => {
                    for (const item of prev) {
                      const id = extractMediaIdFromImage(item);
                      if (id && stagedMediaIdsRef.current.has(id)) {
                        stagedMediaIdsRef.current.delete(id);
                        void storage.deleteMedia(id).catch(() => undefined);
                      }
                    }
                    return [];
                  });
                }}
              >
                移除配图
              </button>
            )}
          </div>
          {images.length > 0 && (
            <div className="tg-gallery-strip">
              {images.map((img) => (
                <div key={img.src} className="tg-gallery-item">
                  <MediaImage image={img} storage={storage} />
                </div>
              ))}
            </div>
          )}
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
            data-testid="submit-highlight-edit-btn"
          >
            {saving ? '保存中…' : '保存看点'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
