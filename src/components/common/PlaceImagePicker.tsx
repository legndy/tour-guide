import { useId, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { ImageRef } from '../../types/index.ts';
import {
  createEntityId,
  nowIsoString,
  optimizeImageFile,
  toMediaSrc
} from '../../utils/index.ts';
import { IconImage } from './Icons.tsx';

export interface PlaceImagePickerProps {
  tripId: string;
  storage: TripStorage;
  label: string;
  defaultAlt: string;
  className?: string;
  onImageSaved: (imageRef: ImageRef) => void;
  onError?: (message: string) => void;
  testId?: string;
}

/**
 * Local file picker that downscales raster images, persists the Blob to IndexedDB `media`,
 * and returns a validated `ImageRef` pointing to `media:<id>`.
 */
export function PlaceImagePicker({
  tripId,
  storage,
  label,
  defaultAlt,
  className = 'tg-btn tg-btn-sm',
  onImageSaved,
  onError,
  testId
}: PlaceImagePickerProps) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    try {
      const optimized = await optimizeImageFile(file);
      const mediaId = createEntityId('media-img');
      await storage.saveMedia({
        id: mediaId,
        tripId,
        kind: 'photo',
        mimeType: optimized.mimeType,
        fileName: optimized.fileName,
        blob: optimized.blob,
        capturedAt: nowIsoString()
      });
      onImageSaved({
        src: toMediaSrc(mediaId),
        mediaId,
        alt: defaultAlt || file.name,
        caption: file.name
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '保存本地图片失败';
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <label htmlFor={inputId} className={`tg-upload-label ${className}`}>
      <IconImage size={15} />
      <span>{busy ? '处理中…' : label}</span>
      <input
        id={inputId}
        type="file"
        accept="image/*"
        className="tg-file-input-hidden"
        disabled={busy}
        data-testid={testId}
        onChange={handleFileChange}
      />
    </label>
  );
}
