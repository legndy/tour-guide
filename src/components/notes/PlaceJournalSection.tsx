import { useMemo, useState } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { GuideDay, JournalEntry, MediaAttachment, Place } from '../../types/index.ts';
import { IconFeather, IconMic, IconPlus } from '../common/Icons.tsx';
import { Modal } from '../common/Modal.tsx';
import { JournalEntryCard } from './JournalEntryCard.tsx';
import { JournalEntryEditor } from './JournalEntryEditor.tsx';
import { PhotoLightbox } from './PhotoLightbox.tsx';

export interface PlaceJournalSectionProps {
  tripId: string;
  place: Place;
  places: readonly Place[];
  days: readonly GuideDay[];
  journalEntries: readonly JournalEntry[];
  journalMedia: readonly MediaAttachment[];
  storage: TripStorage;
  onSaveEntry: (entry: JournalEntry, mediaAttachments: MediaAttachment[]) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
  onOpenNotesPage?: () => void;
  onToast: (message: string) => void;
}

/**
 * Embedded field journal section inside StopDetailPage.
 * Lets travelers append text, compressed photos, or offline voice notes directly
 * to the currently viewed attraction or restaurant and immediately review them here.
 */
export function PlaceJournalSection({
  tripId,
  place,
  places,
  days,
  journalEntries,
  journalMedia,
  storage,
  onSaveEntry,
  onDeleteEntry,
  onOpenNotesPage,
  onToast
}: PlaceJournalSectionProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerAutoVoice, setComposerAutoVoice] = useState(false);
  const [editingEntry, setEditingEntry] = useState<JournalEntry | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    photos: MediaAttachment[];
    index: number;
  } | null>(null);

  const defaultDayNumber = useMemo(() => {
    const day = days.find((d) => d.items.some((item) => item.placeId === place.id));
    return day?.dayNumber;
  }, [days, place.id]);

  const placeEntries = useMemo(() => {
    return journalEntries
      .filter((e) => e.placeId === place.id)
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
  }, [journalEntries, place.id]);

  const mediaById = useMemo(
    () => new Map(journalMedia.map((m) => [m.id, m])),
    [journalMedia]
  );

  const placesById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places]
  );

  function openNewComposer(autoVoice: boolean) {
    setComposerAutoVoice(autoVoice);
    setComposerOpen(true);
  }

  return (
    <section
      id="place-journal-section"
      className="tg-place-journal-section"
      aria-label={`${place.name} 的现场随手记`}
      data-testid="place-journal-section"
    >
      <div className="tg-section-header">
        <h2 className="tg-section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <IconFeather size={20} />
          <span>此地随手记（{placeEntries.length}）</span>
        </h2>

        {onOpenNotesPage && (
          <button
            type="button"
            className="tg-btn tg-btn-sm tg-btn-ghost"
            onClick={onOpenNotesPage}
          >
            全部时间线
          </button>
        )}
      </div>

      {!composerOpen ? (
        <div className="tg-place-journal-quick">
          <button
            type="button"
            className="tg-btn tg-btn-primary"
            onClick={() => openNewComposer(false)}
            data-testid="place-journal-add-btn"
          >
            <IconPlus size={16} />
            <span>记一条想法 / 照片</span>
          </button>
          <button
            type="button"
            className="tg-btn tg-btn-soft"
            onClick={() => openNewComposer(true)}
            data-testid="place-journal-voice-btn"
          >
            <IconMic size={16} />
            <span>录一段语音</span>
          </button>
        </div>
      ) : (
        <div className="tg-note-editor-card">
          <JournalEntryEditor
            tripId={tripId}
            storage={storage}
            places={places}
            days={days}
            defaultPlaceId={place.id}
            defaultDayNumber={defaultDayNumber}
            autoFocusText={!composerAutoVoice}
            autoStartVoice={composerAutoVoice}
            submitLabel="保存到此地点"
            onSave={async (entry, media) => {
              await onSaveEntry(entry, media);
              setComposerOpen(false);
              setComposerAutoVoice(false);
            }}
            onCancel={() => {
              setComposerOpen(false);
              setComposerAutoVoice(false);
            }}
            onToast={onToast}
            testId="place-journal-editor"
          />
        </div>
      )}

      {placeEntries.length > 0 ? (
        <div className="tg-notes-entry-list">
          {placeEntries.map((entry) => (
            <JournalEntryCard
              key={entry.id}
              entry={entry}
              mediaById={mediaById}
              placesById={placesById}
              storage={storage}
              hidePlaceLink
              onEdit={(target) => setEditingEntry(target)}
              onDelete={onDeleteEntry}
              onPreviewPhoto={(photos, index) => setLightboxState({ photos, index })}
            />
          ))}
        </div>
      ) : (
        !composerOpen && (
          <div className="tg-empty-state">
            <p className="tg-subtitle">
              在这里留下一句话、一张现场照片或一段语音吧，所有内容离线保存在本机。
            </p>
          </div>
        )
      )}

      {editingEntry && (
        <Modal
          title="编辑现场随手记"
          onClose={() => setEditingEntry(null)}
          testId="edit-journal-modal"
        >
          <JournalEntryEditor
            tripId={tripId}
            storage={storage}
            places={places}
            days={days}
            initialEntry={editingEntry}
            initialMedia={journalMedia}
            onSave={async (entry, media) => {
              await onSaveEntry(entry, media);
              setEditingEntry(null);
            }}
            onCancel={() => setEditingEntry(null)}
            onToast={onToast}
            testId="modal-journal-editor"
          />
        </Modal>
      )}

      {lightboxState && (
        <PhotoLightbox
          photos={lightboxState.photos}
          activeIndex={lightboxState.index}
          storage={storage}
          onChangeIndex={(next) =>
            setLightboxState((prev) => (prev ? { ...prev, index: next } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}
    </section>
  );
}
