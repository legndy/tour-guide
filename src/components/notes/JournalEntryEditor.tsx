import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type {
  GeoPoint,
  GuideDay,
  JournalEntry,
  MediaAttachment,
  Place
} from '../../types/index.ts';
import {
  createEntityId,
  nowLocalIsoString,
  saveAudioRecordingToStorage,
  saveCompressedPhotoToStorage,
  toMediaSrc
} from '../../utils/index.ts';
import type { AudioRecordingResult } from '../../utils/index.ts';
import {
  IconCamera,
  IconCheck,
  IconClose,
  IconImage,
  IconLink,
  IconMapPin
} from '../common/Icons.tsx';
import { MediaImage } from '../common/MediaImage.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';
import { VoiceRecorderControl } from './VoiceRecorderControl.tsx';

export type JournalAttachMode = 'freeform' | 'place' | 'adhoc';

export interface JournalEntryEditorProps {
  tripId: string;
  storage: TripStorage;
  places: readonly Place[];
  days: readonly GuideDay[];
  initialEntry?: JournalEntry;
  initialMedia?: readonly MediaAttachment[];
  defaultPlaceId?: string;
  defaultDayNumber?: number;
  lockPlace?: boolean;
  autoFocusText?: boolean;
  autoStartVoice?: boolean;
  submitLabel?: string;
  showCancel?: boolean;
  onSave: (entry: JournalEntry, mediaAttachments: MediaAttachment[]) => Promise<void>;
  onCancel?: () => void;
  onToast?: (message: string) => void;
  testId?: string;
}

const MOOD_PRESETS = ['松弛', '震撼', '惊喜', '疲惫但值得', '好吃', '治愈'] as const;

function parseCoord(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function resolveInitialAttachMode(
  entry?: JournalEntry,
  defaultPlaceId?: string
): JournalAttachMode {
  if (entry?.placeId) return 'place';
  if (entry?.adHocPlaceName) return 'adhoc';
  if (defaultPlaceId) return 'place';
  return 'freeform';
}

/**
 * Reusable composer for creating or editing a field journal entry.
 * Supports any combination of text, compressed photos (multi-select gallery or camera),
 * and offline native voice recordings. Automatically cleans up uncommitted staged Blobs
 * when canceled or removed before saving.
 */
export function JournalEntryEditor({
  tripId,
  storage,
  places,
  days,
  initialEntry,
  initialMedia = [],
  defaultPlaceId,
  defaultDayNumber,
  lockPlace = false,
  autoFocusText = false,
  autoStartVoice = false,
  submitLabel,
  showCancel = true,
  onSave,
  onCancel,
  onToast,
  testId = 'journal-entry-editor'
}: JournalEntryEditorProps) {
  const isEditing = Boolean(initialEntry);
  const galleryInputId = useId();
  const cameraInputId = useId();
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const stagedMediaIdsRef = useRef<Set<string>>(new Set());
  const committedRef = useRef(false);
  const disposedRef = useRef(false);
  const cancelGenRef = useRef(0);

  const [title, setTitle] = useState(initialEntry?.title ?? '');
  const [text, setText] = useState(initialEntry?.text ?? '');
  const [mood, setMood] = useState(initialEntry?.mood ?? '');
  const [attachMode, setAttachMode] = useState<JournalAttachMode>(() =>
    resolveInitialAttachMode(initialEntry, defaultPlaceId)
  );
  const [dayNumberStr, setDayNumberStr] = useState<string>(() => {
    const num = initialEntry?.dayNumber ?? defaultDayNumber;
    return num !== undefined ? String(num) : '';
  });
  const [placeId, setPlaceId] = useState<string>(
    initialEntry?.placeId ?? defaultPlaceId ?? ''
  );
  const [highlightId, setHighlightId] = useState<string>(initialEntry?.highlightId ?? '');
  const [adHocPlaceName, setAdHocPlaceName] = useState<string>(
    initialEntry?.adHocPlaceName ?? ''
  );
  const [latStr, setLatStr] = useState<string>(
    initialEntry?.coordinates ? String(initialEntry.coordinates.lat) : ''
  );
  const [lngStr, setLngStr] = useState<string>(
    initialEntry?.coordinates ? String(initialEntry.coordinates.lng) : ''
  );

  const [mediaList, setMediaList] = useState<MediaAttachment[]>(() => {
    if (!initialEntry) return [];
    const byId = new Map(initialMedia.map((m) => [m.id, m]));
    return initialEntry.mediaIds
      .map((id) => byId.get(id))
      .filter((m): m is MediaAttachment => Boolean(m));
  });

  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedPlace = useMemo(
    () => (placeId ? places.find((p) => p.id === placeId) ?? null : null),
    [places, placeId]
  );

  const placeHighlights = selectedPlace?.highlights ?? [];
  const photos = mediaList.filter((m) => m.kind === 'photo');
  const audios = mediaList.filter((m) => m.kind === 'audio');

  useEffect(() => {
    if (autoFocusText) {
      textAreaRef.current?.focus();
    }
  }, [autoFocusText]);

  // Ensure highlightId stays valid when placeId changes.
  useEffect(() => {
    if (!highlightId) return;
    if (attachMode !== 'place' || !selectedPlace) {
      setHighlightId('');
      return;
    }
    const stillExists = (selectedPlace.highlights ?? []).some((h) => h.id === highlightId);
    if (!stillExists) {
      setHighlightId('');
    }
  }, [attachMode, selectedPlace, highlightId]);

  // Clean up any uncommitted newly captured/uploaded Blobs if unmounted without saving.
  useEffect(() => {
    disposedRef.current = false;
    const stagedSet = stagedMediaIdsRef.current;
    return () => {
      disposedRef.current = true;
      if (committedRef.current) return;
      for (const id of stagedSet) {
        void storage.deleteMedia(id).catch(() => undefined);
      }
      stagedSet.clear();
    };
  }, [storage]);

  async function handlePhotoFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const myCancelGen = cancelGenRef.current;
    const isAborted = () => disposedRef.current || cancelGenRef.current !== myCancelGen;

    setPhotoBusy(true);
    setErrorMsg(null);
    const added: MediaAttachment[] = [];
    let failedCount = 0;

    try {
      for (const file of files) {
        if (isAborted()) break;
        try {
          const result = await saveCompressedPhotoToStorage(file, tripId, storage);
          if (isAborted()) {
            void storage.deleteMedia(result.attachment.id).catch(() => undefined);
            continue;
          }
          stagedMediaIdsRef.current.add(result.attachment.id);
          added.push(result.attachment);
        } catch {
          if (!isAborted()) {
            failedCount += 1;
          }
        }
      }
      if (!isAborted()) {
        if (added.length > 0) {
          setMediaList((prev) => [...prev, ...added]);
          onToast?.(
            added.length === 1 ? '照片已压缩并离线保存' : `已压缩并保存 ${added.length} 张照片`
          );
        }
        if (failedCount > 0) {
          setErrorMsg(`有 ${failedCount} 张照片处理失败，请重试或换一张图片。`);
        }
      }
    } finally {
      if (!isAborted()) {
        setPhotoBusy(false);
      }
    }
  }

  async function handleVoiceRecorded(recording: AudioRecordingResult) {
    const myCancelGen = cancelGenRef.current;
    const isAborted = () => disposedRef.current || cancelGenRef.current !== myCancelGen;

    setErrorMsg(null);
    try {
      const saved = await saveAudioRecordingToStorage(recording, tripId, storage);
      if (isAborted()) {
        void storage.deleteMedia(saved.attachment.id).catch(() => undefined);
        return;
      }
      stagedMediaIdsRef.current.add(saved.attachment.id);
      setMediaList((prev) => [...prev, saved.attachment]);
      onToast?.('语音已离线保存，可立即试听');
    } catch (err) {
      if (isAborted()) return;
      const msg = err instanceof Error ? err.message : '保存录音失败';
      setErrorMsg(msg);
      throw err;
    }
  }

  function handleRemoveMedia(mediaId: string) {
    setMediaList((prev) => prev.filter((m) => m.id !== mediaId));
    // Only delete immediately if it was freshly staged in this editor session;
    // previously committed media is pruned safely after save completes.
    if (stagedMediaIdsRef.current.delete(mediaId)) {
      void storage.deleteMedia(mediaId).catch(() => undefined);
    }
  }

  function handleFillPlaceCoordinates() {
    if (!selectedPlace) return;
    setLatStr(String(selectedPlace.coordinates.lat));
    setLngStr(String(selectedPlace.coordinates.lng));
  }

  function handleCancelClick() {
    cancelGenRef.current += 1;
    setPhotoBusy(false);
    for (const id of stagedMediaIdsRef.current) {
      void storage.deleteMedia(id).catch(() => undefined);
    }
    stagedMediaIdsRef.current.clear();
    onCancel?.();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedText = text.trim();
    if (!trimmedText && mediaList.length === 0) {
      setErrorMsg('请至少写一句话、添加一张照片或录一段语音。');
      return;
    }

    if (attachMode === 'place' && !placeId) {
      setErrorMsg('请选择要关联的景点或餐厅，或切换为「自由随笔」。');
      return;
    }

    let coordinates: GeoPoint | undefined;
    const rawLat = latStr.trim();
    const rawLng = lngStr.trim();
    if (rawLat || rawLng) {
      const lat = parseCoord(rawLat);
      const lng = parseCoord(rawLng);
      if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        setErrorMsg('请输入合法的 WGS-84 坐标（纬度 -90~90，经度 -180~180），或两栏同时留空。');
        return;
      }
      coordinates = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }

    const parsedDay = dayNumberStr ? Number(dayNumberStr) : undefined;
    const validDayNumber =
      parsedDay !== undefined && Number.isInteger(parsedDay) && parsedDay >= 1
        ? parsedDay
        : undefined;

    const now = nowLocalIsoString();
    const entryId = initialEntry?.id ?? createEntityId('jr');
    const trimmedTitle = title.trim();
    const trimmedMood = mood.trim();
    const trimmedAdHoc = adHocPlaceName.trim();

    const nextEntry: JournalEntry = {
      id: entryId,
      text: trimmedText,
      mediaIds: mediaList.map((m) => m.id),
      recordedAt: initialEntry?.recordedAt ?? now,
      updatedAt: now,
      ...(validDayNumber !== undefined ? { dayNumber: validDayNumber } : {}),
      ...(attachMode === 'place' && placeId ? { placeId } : {}),
      ...(attachMode === 'place' && placeId && highlightId ? { highlightId } : {}),
      ...(attachMode === 'adhoc' && trimmedAdHoc ? { adHocPlaceName: trimmedAdHoc } : {}),
      ...(coordinates ? { coordinates } : {}),
      ...(trimmedTitle ? { title: trimmedTitle } : {}),
      ...(trimmedMood ? { mood: trimmedMood } : {}),
      ...(initialEntry?.tags && initialEntry.tags.length > 0 ? { tags: initialEntry.tags } : {})
    };

    setSaving(true);
    committedRef.current = true;
    try {
      await onSave(nextEntry, mediaList);
      stagedMediaIdsRef.current.clear();
    } catch (err) {
      committedRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : '保存随手记失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="tg-note-editor"
      onSubmit={(e) => void handleSubmit(e)}
      data-testid={testId}
      noValidate
    >
      {/* Optional short title */}
      <div className="tg-field">
        <label className="tg-field-label" htmlFor={`${testId}-title`}>
          标题（可选）
        </label>
        <input
          id={`${testId}-title`}
          type="text"
          className="tg-input"
          placeholder="例如：晨光打在青铜华盖上的瞬间"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          data-testid={`${testId}-title`}
        />
      </div>

      {/* Main text area */}
      <div className="tg-field">
        <label className="tg-field-label" htmlFor={`${testId}-text`}>
          现场想法 / 碎碎念
        </label>
        <textarea
          ref={textAreaRef}
          id={`${testId}-text`}
          className="tg-textarea"
          rows={3}
          placeholder="写下当下的感受、味道、光影或一个小发现……（也可只拍照片或只录语音）"
          value={text}
          onChange={(e) => setText(e.target.value)}
          data-testid={`${testId}-text`}
        />
      </div>

      {/* Android-friendly dual photo pickers (multi-select gallery + camera capture) */}
      <div className="tg-field">
        <span className="tg-field-label">照片附件（自动压缩并离线存入本机）</span>
        <div className="tg-note-media-toolbar">
          <label
            htmlFor={galleryInputId}
            className="tg-upload-label tg-btn tg-btn-soft"
          >
            <IconImage size={16} />
            <span>{photoBusy ? '压缩保存中…' : '相册多选'}</span>
            <input
              id={galleryInputId}
              type="file"
              accept="image/*"
              multiple
              className="tg-file-input-hidden"
              disabled={photoBusy || saving}
              data-testid={`${testId}-gallery-input`}
              onChange={(e) => void handlePhotoFiles(e)}
            />
          </label>

          <label
            htmlFor={cameraInputId}
            className="tg-upload-label tg-btn"
          >
            <IconCamera size={16} />
            <span>拍照</span>
            <input
              id={cameraInputId}
              type="file"
              accept="image/*"
              capture="environment"
              className="tg-file-input-hidden"
              disabled={photoBusy || saving}
              data-testid={`${testId}-camera-input`}
              onChange={(e) => void handlePhotoFiles(e)}
            />
          </label>
        </div>

        {photos.length > 0 && (
          <div className="tg-note-staged-photos" data-testid={`${testId}-photos`}>
            {photos.map((photo, idx) => (
              <div key={photo.id} className="tg-note-staged-photo">
                <MediaImage
                  image={{
                    src: toMediaSrc(photo.id),
                    mediaId: photo.id,
                    alt: photo.caption || `已添加照片 ${idx + 1}`
                  }}
                  storage={storage}
                  loading="eager"
                />
                <button
                  type="button"
                  className="tg-note-staged-remove"
                  onClick={() => handleRemoveMedia(photo.id)}
                  aria-label={`移除照片 ${idx + 1}`}
                  data-testid={`${testId}-remove-media-${photo.id}`}
                >
                  <IconClose size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Offline voice recorder + staged audio list */}
      <div className="tg-field">
        <span className="tg-field-label">语音备忘（离线录制，即录即听）</span>
        <VoiceRecorderControl
          onRecorded={handleVoiceRecorded}
          disabled={saving}
          autoStart={autoStartVoice}
          onError={(msg) => onToast?.(msg)}
        />
        {audios.length > 0 && (
          <div className="tg-note-audio-list" data-testid={`${testId}-audios`}>
            {audios.map((audio) => (
              <AudioPlayer
                key={audio.id}
                attachment={audio}
                storage={storage}
                compact
                onRemove={() => handleRemoveMedia(audio.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Attribution panel: freeform vs existing place vs ad-hoc place */}
      <div className="tg-note-attach-panel">
        <span className="tg-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <IconLink size={13} />
          归属地点与天数
        </span>

        {!lockPlace && (
          <div className="tg-note-attach-tabs" role="group" aria-label="记录归属类型">
            <button
              type="button"
              className="tg-mood-chip"
              aria-pressed={attachMode === 'freeform'}
              onClick={() => setAttachMode('freeform')}
              data-testid={`${testId}-mode-freeform`}
            >
              独立自由随笔
            </button>
            <button
              type="button"
              className="tg-mood-chip"
              aria-pressed={attachMode === 'place'}
              onClick={() => setAttachMode('place')}
              data-testid={`${testId}-mode-place`}
            >
              关联已有地点
            </button>
            <button
              type="button"
              className="tg-mood-chip"
              aria-pressed={attachMode === 'adhoc'}
              onClick={() => setAttachMode('adhoc')}
              data-testid={`${testId}-mode-adhoc`}
            >
              临时新地点
            </button>
          </div>
        )}

        <div className="tg-form-row tg-form-row-2">
          <div className="tg-field">
            <label className="tg-field-label" htmlFor={`${testId}-day`}>
              所属天数（可选）
            </label>
            <select
              id={`${testId}-day`}
              className="tg-select"
              value={dayNumberStr}
              onChange={(e) => setDayNumberStr(e.target.value)}
              data-testid={`${testId}-day-select`}
            >
              <option value="">不指定天数</option>
              {days.map((d) => (
                <option key={d.dayNumber} value={String(d.dayNumber)}>
                  第 {d.dayNumber} 天 · {d.title}
                </option>
              ))}
            </select>
          </div>

          {attachMode === 'place' && (
            <div className="tg-field">
              <label className="tg-field-label" htmlFor={`${testId}-place`}>
                关联地点
              </label>
              <select
                id={`${testId}-place`}
                className="tg-select"
                value={placeId}
                disabled={lockPlace}
                onChange={(e) => setPlaceId(e.target.value)}
                data-testid={`${testId}-place-select`}
              >
                <option value="">请选择景点 / 餐厅…</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {attachMode === 'adhoc' && (
            <div className="tg-field">
              <label className="tg-field-label" htmlFor={`${testId}-adhoc`}>
                临时地点名称
              </label>
              <input
                id={`${testId}-adhoc`}
                type="text"
                className="tg-input"
                placeholder="例如：台伯河畔不知名的旧书摊"
                value={adHocPlaceName}
                onChange={(e) => setAdHocPlaceName(e.target.value)}
                data-testid={`${testId}-adhoc-input`}
              />
            </div>
          )}
        </div>

        {attachMode === 'place' && selectedPlace && placeHighlights.length > 0 && (
          <div className="tg-field">
            <label className="tg-field-label" htmlFor={`${testId}-highlight`}>
              关联馆内看点（可选）
            </label>
            <select
              id={`${testId}-highlight`}
              className="tg-select"
              value={highlightId}
              onChange={(e) => setHighlightId(e.target.value)}
              data-testid={`${testId}-highlight-select`}
            >
              <option value="">不限定具体看点</option>
              {placeHighlights.map((hl) => (
                <option key={hl.id} value={hl.id}>
                  {hl.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Optional coordinates for map display */}
        <details className="tg-note-coords-details" open={Boolean(latStr || lngStr)}>
          <summary className="tg-meta-note" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <IconMapPin size={12} />
            可选坐标（填写后会在地图上温柔标注）
          </summary>
          <div className="tg-form-row tg-form-row-2" style={{ marginTop: 8 }}>
            <div className="tg-field">
              <label className="tg-field-label" htmlFor={`${testId}-lat`}>
                纬度 lat
              </label>
              <input
                id={`${testId}-lat`}
                type="text"
                inputMode="decimal"
                className="tg-input"
                placeholder="41.8962"
                value={latStr}
                onChange={(e) => setLatStr(e.target.value)}
                data-testid={`${testId}-lat-input`}
              />
            </div>
            <div className="tg-field">
              <label className="tg-field-label" htmlFor={`${testId}-lng`}>
                经度 lng
              </label>
              <input
                id={`${testId}-lng`}
                type="text"
                inputMode="decimal"
                className="tg-input"
                placeholder="12.4694"
                value={lngStr}
                onChange={(e) => setLngStr(e.target.value)}
                data-testid={`${testId}-lng-input`}
              />
            </div>
          </div>
          {attachMode === 'place' && selectedPlace && (
            <button
              type="button"
              className="tg-btn tg-btn-sm tg-btn-ghost"
              style={{ marginTop: 6 }}
              onClick={handleFillPlaceCoordinates}
            >
              填入「{selectedPlace.name}」的坐标
            </button>
          )}
        </details>
      </div>

      {/* Mood quick chips */}
      <div className="tg-field">
        <label className="tg-field-label" htmlFor={`${testId}-mood`}>
          此刻心情（可选）
        </label>
        <div className="tg-note-mood-row">
          {MOOD_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="tg-mood-chip"
              aria-pressed={mood === preset}
              onClick={() => setMood((prev) => (prev === preset ? '' : preset))}
            >
              {preset}
            </button>
          ))}
        </div>
        <input
          id={`${testId}-mood`}
          type="text"
          className="tg-input"
          placeholder="或自定义两个词描述当下心情"
          value={mood}
          onChange={(e) => setMood(e.target.value)}
        />
      </div>

      {errorMsg && (
        <p className="tg-form-error" role="alert" data-testid={`${testId}-error`}>
          {errorMsg}
        </p>
      )}

      <div className="tg-form-actions">
        {showCancel && onCancel && (
          <button
            type="button"
            className="tg-btn"
            onClick={handleCancelClick}
            disabled={saving}
            data-testid={`${testId}-cancel-btn`}
          >
            取消
          </button>
        )}
        <button
          type="submit"
          className="tg-btn tg-btn-primary"
          disabled={saving || photoBusy}
          data-testid={`${testId}-submit-btn`}
        >
          <IconCheck size={16} />
          <span>{saving ? '保存中…' : submitLabel ?? (isEditing ? '保存修改' : '保存随手记')}</span>
        </button>
      </div>
    </form>
  );
}
