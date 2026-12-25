import { useState } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { JournalEntry, MediaAttachment, Place } from '../../types/index.ts';
import { formatJournalTimestamp, toMediaSrc } from '../../utils/index.ts';
import {
  IconClock,
  IconEdit,
  IconFeather,
  IconLink,
  IconMapPin,
  IconTrash
} from '../common/Icons.tsx';
import { MediaImage } from '../common/MediaImage.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';

export interface JournalEntryCardProps {
  entry: JournalEntry;
  mediaById: ReadonlyMap<string, MediaAttachment>;
  placesById: ReadonlyMap<string, Place>;
  storage: TripStorage;
  isFocused?: boolean;
  hidePlaceLink?: boolean;
  onOpenPlace?: (placeId: string) => void;
  onEdit?: (entry: JournalEntry) => void;
  onDelete?: (entryId: string) => Promise<void> | void;
  onPreviewPhoto?: (photos: MediaAttachment[], index: number) => void;
}

/**
 * Displays a single field journal entry with its timestamp, attribution badge,
 * photo grid (click for lightbox), inline offline audio players, and edit/delete actions.
 */
export function JournalEntryCard({
  entry,
  mediaById,
  placesById,
  storage,
  isFocused = false,
  hidePlaceLink = false,
  onOpenPlace,
  onEdit,
  onDelete,
  onPreviewPhoto
}: JournalEntryCardProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const attachedMedia = entry.mediaIds
    .map((id) => mediaById.get(id))
    .filter((m): m is MediaAttachment => Boolean(m));
  const photos = attachedMedia.filter((m) => m.kind === 'photo');
  const audios = attachedMedia.filter((m) => m.kind === 'audio');

  const place = entry.placeId ? placesById.get(entry.placeId) : undefined;
  const highlight =
    entry.highlightId && place
      ? (place.highlights ?? []).find((h) => h.id === entry.highlightId)
      : undefined;
  const isFreeform = !entry.placeId;
  const wasEdited =
    Date.parse(entry.updatedAt) - Date.parse(entry.recordedAt) > 60_000;

  const photoGridClass =
    photos.length === 1
      ? 'tg-note-photo-grid tg-note-photo-grid-1'
      : photos.length === 2
        ? 'tg-note-photo-grid tg-note-photo-grid-2'
        : 'tg-note-photo-grid tg-note-photo-grid-3';

  async function handleConfirmDelete() {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(entry.id);
    } catch {
      // Error feedback is handled by the caller's toast handler.
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  return (
    <article
      className={`tg-note-card${isFocused ? ' tg-note-card-focused' : ''}`}
      data-testid={`journal-entry-${entry.id}`}
      id={`journal-entry-${entry.id}`}
    >
      <div className="tg-note-card-top">
        <div className="tg-note-badges">
          {entry.dayNumber !== undefined && (
            <span className="tg-badge tg-badge-mono">D{entry.dayNumber}</span>
          )}

          {!hidePlaceLink && place && (
            <button
              type="button"
              className="tg-note-place-link"
              onClick={() => onOpenPlace?.(place.id)}
              data-testid={`journal-entry-place-link-${entry.id}`}
            >
              <IconMapPin size={12} />
              <span>{place.name}</span>
            </button>
          )}

          {highlight && (
            <span className="tg-badge tg-badge-accent">{highlight.title}</span>
          )}

          {isFreeform && (
            <span className="tg-badge tg-badge-secondary">
              <IconFeather size={12} />
              <span>{entry.adHocPlaceName || '自由随笔'}</span>
            </span>
          )}

          {entry.coordinates && isFreeform && (
            <span className="tg-badge tg-badge-mono" style={{ fontSize: '0.68rem' }}>
              <IconMapPin size={11} />
              {entry.coordinates.lat.toFixed(4)}, {entry.coordinates.lng.toFixed(4)}
            </span>
          )}
        </div>

        <time
          className="tg-note-timestamp"
          dateTime={entry.recordedAt}
          title={entry.recordedAt}
        >
          <IconClock size={12} />
          <span>{formatJournalTimestamp(entry.recordedAt)}</span>
          {wasEdited && <span>· 已编辑</span>}
        </time>
      </div>

      {entry.title && <h3 className="tg-note-title">{entry.title}</h3>}
      {entry.text && <p className="tg-note-text">{entry.text}</p>}

      {photos.length > 0 && (
        <div className={photoGridClass} data-testid={`journal-entry-photos-${entry.id}`}>
          {photos.map((photo, idx) => (
            <button
              key={photo.id}
              type="button"
              className="tg-note-photo-btn"
              onClick={() => onPreviewPhoto?.(photos, idx)}
              aria-label={`放大查看照片 ${idx + 1}${photo.caption ? `：${photo.caption}` : ''}`}
              data-testid={`journal-photo-thumb-${photo.id}`}
            >
              <MediaImage
                image={{
                  src: toMediaSrc(photo.id),
                  mediaId: photo.id,
                  alt: photo.caption || `现场照片 ${idx + 1}`
                }}
                storage={storage}
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}

      {audios.length > 0 && (
        <div className="tg-note-audio-list" data-testid={`journal-entry-audios-${entry.id}`}>
          {audios.map((audio) => (
            <AudioPlayer key={audio.id} attachment={audio} storage={storage} />
          ))}
        </div>
      )}

      {(entry.mood || (entry.tags && entry.tags.length > 0)) && (
        <div className="tg-note-meta-tags">
          {entry.mood && <span className="tg-badge">心情：{entry.mood}</span>}
          {entry.tags?.map((tag) => (
            <span key={tag} className="tg-badge">
              #{tag}
            </span>
          ))}
        </div>
      )}

      {(onEdit || onDelete) && (
        <div className="tg-note-actions">
          <div className="tg-note-actions-group">
            {isFreeform && onEdit && (
              <button
                type="button"
                className="tg-btn tg-btn-sm tg-btn-ghost"
                onClick={() => onEdit(entry)}
                data-testid={`journal-attach-btn-${entry.id}`}
              >
                <IconLink size={14} />
                <span>补挂地点</span>
              </button>
            )}
          </div>

          <div className="tg-note-actions-group">
            {onEdit && !confirmingDelete && (
              <button
                type="button"
                className="tg-btn tg-btn-sm tg-btn-ghost"
                onClick={() => onEdit(entry)}
                data-testid={`journal-edit-btn-${entry.id}`}
              >
                <IconEdit size={14} />
                <span>编辑</span>
              </button>
            )}

            {onDelete && !confirmingDelete && (
              <button
                type="button"
                className="tg-btn tg-btn-sm tg-btn-ghost"
                onClick={() => setConfirmingDelete(true)}
                aria-label="删除随手记"
                data-testid={`journal-delete-btn-${entry.id}`}
              >
                <IconTrash size={14} />
                <span>删除</span>
              </button>
            )}

            {onDelete && confirmingDelete && (
              <>
                <span className="tg-meta-note">确定删除？孤立照片/录音将一并清理</span>
                <button
                  type="button"
                  className="tg-btn tg-btn-sm"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="tg-btn tg-btn-sm tg-btn-danger"
                  onClick={() => void handleConfirmDelete()}
                  disabled={deleting}
                  data-testid={`journal-confirm-delete-btn-${entry.id}`}
                >
                  {deleting ? '删除中…' : '确认删除'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
