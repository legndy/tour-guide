import { useEffect } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { MediaAttachment } from '../../types/index.ts';
import {
  formatByteSize,
  formatJournalTimestamp,
  toMediaSrc,
  useOverlayHistoryBack
} from '../../utils/index.ts';
import { IconChevronLeft, IconChevronRight, IconClose } from '../common/Icons.tsx';
import { MediaImage } from '../common/MediaImage.tsx';

export interface PhotoLightboxProps {
  photos: readonly MediaAttachment[];
  activeIndex: number;
  storage: TripStorage;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

/**
 * Full-screen accessible lightbox viewer for locally stored journal photos.
 * Supports Escape / ArrowLeft / ArrowRight keyboard navigation and touch-friendly controls.
 */
export function PhotoLightbox({
  photos,
  activeIndex,
  storage,
  onChangeIndex,
  onClose
}: PhotoLightboxProps) {
  useOverlayHistoryBack(onClose);

  const count = photos.length;
  const safeIndex = count > 0 ? Math.min(Math.max(activeIndex, 0), count - 1) : 0;
  const current = photos[safeIndex];

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && count > 1) {
        e.preventDefault();
        onChangeIndex((safeIndex - 1 + count) % count);
      } else if (e.key === 'ArrowRight' && count > 1) {
        e.preventDefault();
        onChangeIndex((safeIndex + 1) % count);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [count, safeIndex, onChangeIndex, onClose]);

  if (!current) return null;

  const sizeLabel = formatByteSize(current.byteSize);
  const dimLabel =
    current.width && current.height ? `${current.width}×${current.height}` : '';

  return (
    <div
      className="tg-lightbox-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="照片大图预览"
      data-testid="photo-lightbox"
    >
      <div className="tg-lightbox-backdrop" onClick={onClose} aria-hidden="true" />

      <div className="tg-lightbox-topbar">
        <span className="tg-lightbox-counter" data-testid="photo-lightbox-counter">
          {safeIndex + 1} / {count}
        </span>
        <button
          type="button"
          className="tg-lightbox-close-btn"
          onClick={onClose}
          aria-label="关闭大图预览"
          data-testid="photo-lightbox-close"
        >
          <IconClose size={20} />
        </button>
      </div>

      <div className="tg-lightbox-stage">
        {count > 1 && (
          <button
            type="button"
            className="tg-lightbox-nav-btn tg-lightbox-prev"
            onClick={() => onChangeIndex((safeIndex - 1 + count) % count)}
            aria-label="上一张照片"
            data-testid="photo-lightbox-prev"
          >
            <IconChevronLeft size={24} />
          </button>
        )}

        <div className="tg-lightbox-img-wrap">
          <MediaImage
            image={{
              src: toMediaSrc(current.id),
              mediaId: current.id,
              alt: current.caption || `现场照片 ${safeIndex + 1}`
            }}
            storage={storage}
            className="tg-lightbox-img"
            loading="eager"
          />
        </div>

        {count > 1 && (
          <button
            type="button"
            className="tg-lightbox-nav-btn tg-lightbox-next"
            onClick={() => onChangeIndex((safeIndex + 1) % count)}
            aria-label="下一张照片"
            data-testid="photo-lightbox-next"
          >
            <IconChevronRight size={24} />
          </button>
        )}
      </div>

      <div className="tg-lightbox-caption-bar">
        <div className="tg-lightbox-caption-text">
          {current.caption || current.fileName}
        </div>
        <div className="tg-lightbox-caption-meta">
          <span>{formatJournalTimestamp(current.capturedAt, true)}</span>
          {dimLabel && <span> · {dimLabel}</span>}
          {sizeLabel && <span> · {sizeLabel}</span>}
        </div>
      </div>
    </div>
  );
}
