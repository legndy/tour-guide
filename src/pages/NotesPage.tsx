import { useEffect, useMemo, useState } from 'react';
import {
  IconFeather,
  IconImage,
  IconMic,
  IconPlus
} from '../components/common/Icons.tsx';
import { Modal } from '../components/common/Modal.tsx';
import {
  JournalEntryCard,
  JournalEntryEditor,
  PhotoLightbox
} from '../components/notes/index.ts';
import type { TripStorage } from '../storage/index.ts';
import type { JournalEntry, MediaAttachment, TripArchive } from '../types/index.ts';

export type NotesFilterKind = 'all' | 'freeform' | 'photo' | 'audio';

export interface NotesPageProps {
  trip: TripArchive;
  storage: TripStorage;
  focusEntryId?: string | null;
  onClearFocusEntry?: () => void;
  onSaveEntry: (entry: JournalEntry, mediaAttachments: MediaAttachment[]) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
  onOpenPlaceDetail: (placeId: string) => void;
  onToast: (message: string) => void;
}

interface TimelineGroup {
  key: string;
  label: string;
  entries: JournalEntry[];
}

/**
 * Full trip field journal timeline page (`随手记`).
 * Preserves `data-slot="journal-mount"` from the upstream shell contract.
 */
export function NotesPage({
  trip,
  storage,
  focusEntryId = null,
  onClearFocusEntry,
  onSaveEntry,
  onDeleteEntry,
  onOpenPlaceDetail,
  onToast
}: NotesPageProps) {
  const [filterKind, setFilterKind] = useState<NotesFilterKind>('all');
  const [filterDay, setFilterDay] = useState<string>('all'); // 'all' | 'none' | '<dayNumber>'
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerAutoVoice, setComposerAutoVoice] = useState(false);
  const [editingEntry, setEditingEntry] = useState<JournalEntry | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    photos: MediaAttachment[];
    index: number;
  } | null>(null);

  const placesById = useMemo(
    () => new Map(trip.guide.places.map((p) => [p.id, p])),
    [trip.guide.places]
  );

  const daysByNumber = useMemo(
    () => new Map(trip.guide.days.map((d) => [d.dayNumber, d])),
    [trip.guide.days]
  );

  const mediaById = useMemo(
    () => new Map(trip.journal.media.map((m) => [m.id, m])),
    [trip.journal.media]
  );

  // Aggregate counts for header badges
  const stats = useMemo(() => {
    let photoCount = 0;
    let audioCount = 0;
    let freeformCount = 0;
    for (const entry of trip.journal.entries) {
      if (!entry.placeId) freeformCount += 1;
      for (const id of entry.mediaIds) {
        const m = mediaById.get(id);
        if (m?.kind === 'photo') photoCount += 1;
        else if (m?.kind === 'audio') audioCount += 1;
      }
    }
    return {
      total: trip.journal.entries.length,
      freeformCount,
      photoCount,
      audioCount
    };
  }, [trip.journal.entries, mediaById]);

  const sortedDays = useMemo(
    () => [...trip.guide.days].sort((a, b) => a.dayNumber - b.dayNumber),
    [trip.guide.days]
  );

  const filteredEntries = useMemo(() => {
    return trip.journal.entries
      .filter((entry) => {
        if (filterKind === 'freeform' && entry.placeId) return false;
        if (filterKind === 'photo') {
          const hasPhoto = entry.mediaIds.some((id) => mediaById.get(id)?.kind === 'photo');
          if (!hasPhoto) return false;
        }
        if (filterKind === 'audio') {
          const hasAudio = entry.mediaIds.some((id) => mediaById.get(id)?.kind === 'audio');
          if (!hasAudio) return false;
        }
        if (filterDay === 'none' && entry.dayNumber !== undefined) return false;
        if (filterDay !== 'all' && filterDay !== 'none') {
          if (String(entry.dayNumber ?? '') !== filterDay) return false;
        }
        return true;
      })
      .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
  }, [trip.journal.entries, filterKind, filterDay, mediaById]);

  // Group filtered entries by calendar date (preserving recordedAt wall-clock date)
  const timelineGroups = useMemo<TimelineGroup[]>(() => {
    const groups = new Map<string, TimelineGroup>();
    for (const entry of filteredEntries) {
      const dateMatch = /^(\d{4}-\d{2}-\d{2})/.exec(entry.recordedAt);
      const dateKey = dateMatch ? dateMatch[1] : 'unknown';
      let label = dateKey === 'unknown' ? '其他时间' : dateKey;
      if (entry.dayNumber !== undefined) {
        const day = daysByNumber.get(entry.dayNumber);
        if (day) {
          label = `${dateKey === 'unknown' ? '' : `${dateKey} · `}第 ${day.dayNumber} 天 · ${day.title}`;
        }
      }
      const groupKey = `${dateKey}#${entry.dayNumber ?? 'x'}`;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.entries.push(entry);
      } else {
        groups.set(groupKey, { key: groupKey, label, entries: [entry] });
      }
    }
    return Array.from(groups.values());
  }, [filteredEntries, daysByNumber]);

  // Focus & scroll to a specific entry when jumped from MapPage freeform pin
  useEffect(() => {
    if (!focusEntryId) return;
    setFilterKind('all');
    setFilterDay('all');
    setHighlightedId(focusEntryId);
    onClearFocusEntry?.();
    if (typeof window !== 'undefined') {
      const timer = window.setTimeout(() => {
        const el = document.getElementById(`journal-entry-${focusEntryId}`);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [focusEntryId, onClearFocusEntry]);

  // Auto-clear highlight after a few seconds
  useEffect(() => {
    if (!highlightedId || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => setHighlightedId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);

  function openQuickComposer(autoVoice: boolean) {
    setComposerAutoVoice(autoVoice);
    setComposerOpen(true);
  }

  return (
    <div className="tg-notes-page" data-slot="journal-mount" data-testid="notes-page">
      {/* Header */}
      <section className="tg-card" style={{ marginBottom: 0 }}>
        <div className="tg-notes-hero">
          <div style={{ minWidth: 0 }}>
            <p className="tg-eyebrow">Field Journal · Offline First</p>
            <h1 className="tg-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <IconFeather size={24} />
              <span>旅途随手记</span>
            </h1>
            <p className="tg-subtitle">
              随时记录当下的想法、压缩照片与原声语音，全部离线保存在本机并保留真实时间戳。
            </p>
            <div className="tg-notes-stats" aria-label="随手记统计">
              <span className="tg-badge tg-badge-accent">{stats.total} 条记录</span>
              <span className="tg-badge">{stats.freeformCount} 条自由随笔</span>
              <span className="tg-badge">
                <IconImage size={12} />
                {stats.photoCount} 张照片
              </span>
              <span className="tg-badge">
                <IconMic size={12} />
                {stats.audioCount} 段语音
              </span>
            </div>
          </div>

          <div className="tg-notes-quick-bar">
            <button
              type="button"
              className="tg-btn tg-btn-primary"
              onClick={() => openQuickComposer(false)}
              data-testid="notes-quick-add-btn"
            >
              <IconPlus size={16} />
              <span>写自由随笔</span>
            </button>
            <button
              type="button"
              className="tg-btn tg-btn-soft"
              onClick={() => openQuickComposer(true)}
              data-testid="notes-quick-voice-btn"
            >
              <IconMic size={16} />
              <span>快捷录音</span>
            </button>
          </div>
        </div>
      </section>

      {/* Inline quick composer */}
      {composerOpen && (
        <section className="tg-note-editor-card" aria-label="新建随手记">
          <h2 className="tg-section-title" style={{ marginBottom: 'var(--tg-space-3)', fontSize: 'var(--tg-text-lg)' }}>
            新建一条随手记
          </h2>
          <JournalEntryEditor
            tripId={trip.meta.id}
            storage={storage}
            places={trip.guide.places}
            days={sortedDays}
            defaultDayNumber={
              filterDay !== 'all' && filterDay !== 'none' ? Number(filterDay) : undefined
            }
            autoFocusText={!composerAutoVoice}
            autoStartVoice={composerAutoVoice}
            submitLabel="保存随手记"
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
            testId="notes-inline-editor"
          />
        </section>
      )}

      {/* Filter bar */}
      <section className="tg-notes-filters" aria-label="筛选随手记">
        <div className="tg-notes-filter-row" role="group" aria-label="按内容类型筛选">
          {(
            [
              { id: 'all', label: '全部' },
              { id: 'freeform', label: '仅自由随笔' },
              { id: 'photo', label: '仅含照片' },
              { id: 'audio', label: '仅含语音' }
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className="tg-notes-chip"
              aria-pressed={filterKind === item.id}
              onClick={() => setFilterKind(item.id)}
              data-testid={`notes-filter-${item.id}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="tg-notes-filter-row" role="group" aria-label="按天数筛选">
          <button
            type="button"
            className="tg-notes-chip"
            aria-pressed={filterDay === 'all'}
            onClick={() => setFilterDay('all')}
            data-testid="notes-day-all"
          >
            全部天数
          </button>
          {sortedDays.map((day) => (
            <button
              key={day.dayNumber}
              type="button"
              className="tg-notes-chip"
              aria-pressed={filterDay === String(day.dayNumber)}
              onClick={() => setFilterDay(String(day.dayNumber))}
              data-testid={`notes-day-${day.dayNumber}`}
            >
              第 {day.dayNumber} 天
            </button>
          ))}
          <button
            type="button"
            className="tg-notes-chip"
            aria-pressed={filterDay === 'none'}
            onClick={() => setFilterDay('none')}
            data-testid="notes-day-none"
          >
            未指定天数
          </button>
        </div>
      </section>

      {/* Timeline list */}
      {timelineGroups.length > 0 ? (
        <section className="tg-notes-timeline" aria-label="随手记时间线" data-testid="notes-timeline">
          {timelineGroups.map((group) => (
            <div key={group.key} className="tg-notes-day-group">
              <div className="tg-notes-day-heading">{group.label}</div>
              <div className="tg-notes-entry-list">
                {group.entries.map((entry) => (
                  <JournalEntryCard
                    key={entry.id}
                    entry={entry}
                    mediaById={mediaById}
                    placesById={placesById}
                    storage={storage}
                    isFocused={entry.id === highlightedId}
                    onOpenPlace={onOpenPlaceDetail}
                    onEdit={(target) => setEditingEntry(target)}
                    onDelete={onDeleteEntry}
                    onPreviewPhoto={(photos, index) => setLightboxState({ photos, index })}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>
      ) : (
        <div className="tg-empty-state" data-testid="notes-empty-state">
          <p className="tg-subtitle">
            {trip.journal.entries.length === 0
              ? '还没有任何随手记。点击上方「写自由随笔」或「快捷录音」，把当下的灵感留下来。'
              : '当前筛选条件下没有匹配的随手记，试试切换「全部」或「全部天数」。'}
          </p>
        </div>
      )}

      {/* Edit / attach modal */}
      {editingEntry && (
        <Modal
          title="编辑随手记 / 归属地点"
          onClose={() => setEditingEntry(null)}
          testId="edit-journal-modal"
        >
          <JournalEntryEditor
            tripId={trip.meta.id}
            storage={storage}
            places={trip.guide.places}
            days={sortedDays}
            initialEntry={editingEntry}
            initialMedia={trip.journal.media}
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

      {/* Photo lightbox */}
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
    </div>
  );
}
