import { useEffect, useState } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { ImageRef } from '../../types/index.ts';
import { parseMediaIdFromSrc } from '../../utils/index.ts';
import { IconImage } from './Icons.tsx';

export interface MediaImageProps {
  image: ImageRef;
  storage: TripStorage;
  className?: string;
  loading?: 'eager' | 'lazy';
  fallbackLabel?: string;
}

/**
 * Renders either a static asset (`./sample/...`, `data:...`, `https:...`)
 * or a locally persisted IndexedDB media Blob (`media:<mediaId>` / `image.mediaId`).
 * Always revokes generated Object URLs on change or unmount to avoid memory leaks.
 */
export function MediaImage({
  image,
  storage,
  className,
  loading = 'lazy',
  fallbackLabel
}: MediaImageProps) {
  const mediaId = image.mediaId ?? parseMediaIdFromSrc(image.src);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    mediaId ? null : image.src
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);

    if (!mediaId) {
      setResolvedUrl(image.src);
      return;
    }

    let cancelled = false;
    let activeObjectUrl: string | null = null;
    setResolvedUrl(null);

    async function loadBlob() {
      try {
        const record = await storage.getMedia(mediaId!);
        if (cancelled) return;
        if (!record) {
          setFailed(true);
          return;
        }
        if (typeof URL.createObjectURL === 'function') {
          activeObjectUrl = URL.createObjectURL(record.blob);
          setResolvedUrl(activeObjectUrl);
        } else {
          setFailed(true);
        }
      } catch {
        if (!cancelled) {
          setFailed(true);
        }
      }
    }

    void loadBlob();

    return () => {
      cancelled = true;
      if (activeObjectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [mediaId, image.src, storage]);

  if (failed || !resolvedUrl) {
    const defaultText = failed
      ? mediaId
        ? '离线图片不可用或加载失败'
        : '图片加载失败'
      : mediaId
        ? '离线图片载入中…'
        : '暂无可用图片';
    return (
      <div
        className="tg-media-fallback"
        role="img"
        aria-label={image.alt || (failed ? '图片加载失败' : '离线图片占位')}
        data-media-status={failed ? 'error' : 'loading'}
      >
        <IconImage size={20} />
        <span>{fallbackLabel ?? defaultText}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={image.alt}
      className={className}
      loading={loading}
      data-media-id={mediaId ?? undefined}
      onError={() => setFailed(true)}
    />
  );
}
