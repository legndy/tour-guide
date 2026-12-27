import { useEffect } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { ImageRef } from '../../types/index.ts';
import { useOverlayHistoryBack } from '../../utils/index.ts';
import { IconChevronLeft, IconChevronRight, IconClose } from '../common/Icons.tsx';
import { MediaImage } from '../common/MediaImage.tsx';

export interface LightboxSlide {
  image: ImageRef;
  caption?: string;
  meta?: string;
}

export interface ImageRefLightboxProps {
  slides: readonly LightboxSlide[];
  activeIndex: number;
  storage: TripStorage;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

/**
 * Full-screen lightbox supporting both local IndexedDB Blobs (`media:<id>`)
 * and static packaged illustrations (`./sample/...`) inside the Memory reader.
 */
export function ImageRefLightbox({
  slides,
  activeIndex,
  storage,
  onChangeIndex,
  onClose
}: ImageRefLightboxProps) {
  useOverlayHistoryBack(onClose);

  const count = slides.length;
  const safeIndex = count > 0 ? Math.min(Math.max(activeIndex, 0), count - 1) : 0;
  const current = slides[safeIndex];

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

  return (
    <div
      className="tg-lightbox-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="回忆画册大图预览"
      data-testid="memory-lightbox"
    >
      <div className="tg-lightbox-backdrop" onClick={onClose} aria-hidden="true" />

      <div className="tg-lightbox-topbar">
        <span className="tg-lightbox-counter" data-testid="memory-lightbox-counter">
          {safeIndex + 1} / {count}
        </span>
        <button
          type="button"
          className="tg-lightbox-close-btn"
          onClick={onClose}
          aria-label="关闭大图预览"
          data-testid="memory-lightbox-close"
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
            data-testid="memory-lightbox-prev"
          >
            <IconChevronLeft size={24} />
          </button>
        )}

        <div className="tg-lightbox-img-wrap">
          <MediaImage
            image={current.image}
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
            data-testid="memory-lightbox-next"
          >
            <IconChevronRight size={24} />
          </button>
        )}
      </div>

      <div className="tg-lightbox-caption-bar">
        <div className="tg-memory-static-lightbox-meta">
          <div className="tg-lightbox-caption-text">
            {current.caption || current.image.caption || current.image.alt}
          </div>
          {current.meta && <div className="tg-lightbox-caption-meta">{current.meta}</div>}
        </div>
      </div>
    </div>
  );
}
