import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { HandDrawnMapConfig, MapBounds, Place, TripCity } from '../../types/index.ts';
import {
  computeBounds,
  createEntityId,
  isValidBounds,
  optimizeImageFile,
  parseMediaIdFromSrc,
  toMediaSrc
} from '../../utils/index.ts';
import { IconTrash, IconUpload } from '../common/Icons.tsx';
import { Modal } from '../common/Modal.tsx';

export interface HandDrawnMapModalProps {
  tripId: string;
  storage: TripStorage;
  targetScope: 'trip' | string;
  targetLabel: string;
  cities: readonly TripCity[];
  places: readonly Place[];
  currentConfig: HandDrawnMapConfig | null;
  onSave: (target: 'trip' | string, config: HandDrawnMapConfig | null) => Promise<void>;
  onClose: () => void;
}

export function HandDrawnMapModal({
  tripId,
  storage,
  targetScope,
  targetLabel,
  cities,
  places,
  currentConfig,
  onSave,
  onClose
}: HandDrawnMapModalProps) {
  const defaultBounds = currentConfig?.bounds ?? computeBounds(places.map((p) => p.coordinates), 0.22);

  const [imageSrc, setImageSrc] = useState(currentConfig?.imageSrc ?? '');
  const [previewUrl, setPreviewUrl] = useState<string | null>(() => {
    if (!currentConfig?.imageSrc) return null;
    return parseMediaIdFromSrc(currentConfig.imageSrc) ? null : currentConfig.imageSrc;
  });
  const [title, setTitle] = useState(currentConfig?.title ?? `${targetLabel}手绘底图`);
  const [opacity, setOpacity] = useState(currentConfig?.opacity ?? 0.92);
  const [bounds, setBounds] = useState<MapBounds>(defaultBounds);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stagedMediaIdsRef = useRef<string[]>([]);
  const committedMediaIdRef = useRef<string | null>(null);
  const createdObjectUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const mediaId = currentConfig?.imageSrc ? parseMediaIdFromSrc(currentConfig.imageSrc) : null;
    if (!mediaId) return;
    let cancelled = false;
    void storage.getMedia(mediaId).then((rec) => {
      if (cancelled || !rec || typeof URL.createObjectURL !== 'function') return;
      const url = URL.createObjectURL(rec.blob);
      createdObjectUrlsRef.current.push(url);
      setPreviewUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [currentConfig?.imageSrc, storage]);

  useEffect(() => {
    return () => {
      for (const url of createdObjectUrlsRef.current) {
        if (typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
      }
      // Clean up every staged upload that was not adopted by the saved config
      // (handles cancel, remove, AND multiple replacement uploads within one modal session).
      for (const id of stagedMediaIdsRef.current) {
        if (id !== committedMediaIdRef.current) {
          void storage.deleteMedia(id).catch(() => undefined);
        }
      }
    };
  }, [storage]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|svg)$/i.test(file.name)) {
      setError('请选择图片文件（PNG / JPG / WebP / SVG）。');
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const optimized = await optimizeImageFile(file, { maxDimension: 1920, quality: 0.86 });
      const mediaId = createEntityId('media-map');
      await storage.saveMedia({
        id: mediaId,
        tripId,
        kind: 'photo',
        mimeType: optimized.mimeType,
        fileName: optimized.fileName,
        blob: optimized.blob
      });
      stagedMediaIdsRef.current.push(mediaId);
      setImageSrc(toMediaSrc(mediaId));
      if (typeof URL.createObjectURL === 'function') {
        const nextUrl = URL.createObjectURL(optimized.blob);
        createdObjectUrlsRef.current.push(nextUrl);
        setPreviewUrl(nextUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存底图失败，请重试。');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!imageSrc.trim()) {
      setError('请先上传一张手绘/导览图片。');
      return;
    }
    if (!isValidBounds(bounds)) {
      setError('地理边界无效：须满足 -90 ≤ south < north ≤ 90 且 -180 ≤ west < east ≤ 180。');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const nextConfig: HandDrawnMapConfig = {
        imageSrc: imageSrc.trim(),
        title: title.trim() || `${targetLabel}手绘底图`,
        bounds,
        opacity,
        attribution: currentConfig?.attribution ?? '用户本地离线手绘底图'
      };
      await onSave(targetScope, nextConfig);
      committedMediaIdRef.current = parseMediaIdFromSrc(nextConfig.imageSrc);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存配置失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setSaving(true);
    setError(null);
    try {
      await onSave(targetScope, null);
      committedMediaIdRef.current = null;
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除底图失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  const scopeHint =
    targetScope === 'trip'
      ? cities.length > 1
        ? '当前为整趟行程的默认手绘底图（切换城市后可单独挂接城市专属底图）。'
        : '上传的手绘地图将保存在本机离线存储中，无网也能随时打开。'
      : `当前将为城市「${targetLabel}」挂接专属手绘底图。`;

  return (
    <Modal title={`手绘底图 · ${targetLabel}`} onClose={onClose} testId="handdrawn-map-modal">
      <form className="tg-form-stack" onSubmit={(e) => void handleSubmit(e)}>
        <p className="tg-meta-note">{scopeHint}</p>

        {previewUrl && (
          <img src={previewUrl} alt={title} className="tg-handdrawn-preview" />
        )}

        <div className="tg-hero-actions" style={{ marginTop: 4 }}>
          <label className="tg-btn tg-btn-soft tg-btn-sm tg-upload-label">
            <IconUpload size={15} />
            <span>{uploading ? '处理并保存中…' : previewUrl ? '更换底图图片' : '选择本地图片'}</span>
            <input
              type="file"
              accept="image/*"
              className="tg-file-input-hidden"
              onChange={(e) => void handleFileChange(e)}
              data-testid="handdrawn-map-file-input"
            />
          </label>
          {currentConfig && (
            <button
              type="button"
              className="tg-btn tg-btn-danger tg-btn-sm"
              onClick={() => void handleRemove()}
              disabled={saving}
              data-testid="handdrawn-map-remove-btn"
            >
              <IconTrash size={14} />
              移除手绘底图
            </button>
          )}
        </div>

        <label className="tg-field" htmlFor="hd-map-title">
          <span className="tg-field-label">底图标题</span>
          <input
            id="hd-map-title"
            type="text"
            className="tg-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：京都岚山步行手绘地图"
          />
        </label>

        <label className="tg-field" htmlFor="hd-map-opacity">
          <span className="tg-field-label">
            底图不透明度（{Math.round(opacity * 100)}%）
          </span>
          <input
            id="hd-map-opacity"
            type="range"
            min="0.4"
            max="1"
            step="0.02"
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
          />
        </label>

        <details className="tg-map-bounds-details">
          <summary>高级设置：手动校准经纬度边界（默认已按现有地点自动推算）</summary>
          <div className="tg-form-row tg-form-row-2" style={{ marginTop: 8 }}>
            <label className="tg-field" htmlFor="hd-bound-north">
              <span className="tg-field-label">北界（north）</span>
              <input
                id="hd-bound-north"
                type="number"
                step="0.0001"
                className="tg-input"
                value={bounds.north}
                onChange={(e) => setBounds((b) => ({ ...b, north: Number(e.target.value) }))}
              />
            </label>
            <label className="tg-field" htmlFor="hd-bound-south">
              <span className="tg-field-label">南界（south）</span>
              <input
                id="hd-bound-south"
                type="number"
                step="0.0001"
                className="tg-input"
                value={bounds.south}
                onChange={(e) => setBounds((b) => ({ ...b, south: Number(e.target.value) }))}
              />
            </label>
            <label className="tg-field" htmlFor="hd-bound-west">
              <span className="tg-field-label">西界（west）</span>
              <input
                id="hd-bound-west"
                type="number"
                step="0.0001"
                className="tg-input"
                value={bounds.west}
                onChange={(e) => setBounds((b) => ({ ...b, west: Number(e.target.value) }))}
              />
            </label>
            <label className="tg-field" htmlFor="hd-bound-east">
              <span className="tg-field-label">东界（east）</span>
              <input
                id="hd-bound-east"
                type="number"
                step="0.0001"
                className="tg-input"
                value={bounds.east}
                onChange={(e) => setBounds((b) => ({ ...b, east: Number(e.target.value) }))}
              />
            </label>
          </div>
        </details>

        {error && <p className="tg-form-error">{error}</p>}

        <div className="tg-form-actions">
          <button type="button" className="tg-btn tg-btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="tg-btn tg-btn-primary"
            disabled={saving || uploading || !imageSrc}
            data-testid="handdrawn-map-save-btn"
          >
            {saving ? '保存中…' : '应用手绘底图'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
