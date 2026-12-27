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
  IconMapPin,
  IconNavigation
} from '../common/Icons.tsx';
import { MediaImage } from '../common/MediaImage.tsx';
import { AudioPlayer } from './AudioPlayer.tsx';
import { VoiceRecorderControl } from './VoiceRecorderControl.tsx';

export type JournalAttachMode = 'freeform' | 'place' | 'adhoc';

type GeoLocateStatus = 'idle' | 'locating' | 'acquired' | 'denied' | 'unavailable' | 'timeout' | 'error';

const GPS_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 60000
};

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
  const geoReqGenRef = useRef(0);
  const coordsTouchedRef = useRef(Boolean(initialEntry?.coordinates));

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
  const [geoStatus, setGeoStatus] = useState<GeoLocateStatus>('idle');
  const [geoAccuracyM, setGeoAccuracyM] = useState<number | null>(null);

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

  function requestCurrentLocation(options: { silent?: boolean } = {}) {
    const { silent = false } = options;
    const geolocation =
      typeof navigator !== 'undefined' && 'geolocation' in navigator
        ? navigator.geolocation
        : undefined;

    if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
      setGeoStatus('unavailable');
      if (!silent) {
        onToast?.('当前浏览器不支持自动定位，可手动填写坐标');
      }
      return;
    }

    if (!silent) {
      coordsTouchedRef.current = false;
    }

    const myGen = ++geoReqGenRef.current;
    setGeoStatus('locating');

    geolocation.getCurrentPosition(
      (position) => {
        if (disposedRef.current || geoReqGenRef.current !== myGen) return;
        if (silent && coordsTouchedRef.current) return;

        const { latitude, longitude, accuracy } = position.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          setGeoStatus('error');
          return;
        }

        setLatStr(latitude.toFixed(6));
        setLngStr(longitude.toFixed(6));
        setGeoAccuracyM(
          typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0
            ? Math.round(accuracy)
            : null
        );
        setGeoStatus('acquired');
        if (!silent) {
          onToast?.('已获取当前 GPS 定位');
        }
      },
      (err) => {
        if (disposedRef.current || geoReqGenRef.current !== myGen) return;
        const code = err?.code;
        if (code === 1) {
          setGeoStatus('denied');
          if (!silent) {
            onToast?.('未获得位置权限，请在浏览器中允许定位后重试');
          }
        } else if (code === 2) {
          setGeoStatus('unavailable');
          if (!silent) {
            onToast?.('暂时无法获取 GPS 信号，可直接保存或稍后重试');
          }
        } else if (code === 3) {
          setGeoStatus('timeout');
          if (!silent) {
            onToast?.('获取 GPS 定位超时，可直接保存或在空旷处重试');
          }
        } else {
          setGeoStatus('error');
          if (!silent) {
            onToast?.('获取 GPS 定位失败，可直接保存或手动填写');
          }
        }
      },
      GPS_OPTIONS
    );
  }

  // Clean up any uncommitted newly captured/uploaded Blobs if unmounted without saving.
  useEffect(() => {
    disposedRef.current = false;
    const stagedSet = stagedMediaIdsRef.current;
    return () => {
      disposedRef.current = true;
      geoReqGenRef.current += 1;
      if (committedRef.current) return;
      for (const id of stagedSet) {
        void storage.deleteMedia(id).catch(() => undefined);
      }
      stagedSet.clear();
    };
  }, [storage]);

  // For newly created notes, automatically request current GPS by default
  // (triggers one-time browser permission prompt, then silently tags notes with field coordinates).
  useEffect(() => {
    if (isEditing || initialEntry?.coordinates) return;
    requestCurrentLocation({ silent: true });
    // Intentionally run once when opening a new note composer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    geoReqGenRef.current += 1;
    coordsTouchedRef.current = true;
    setLatStr(String(selectedPlace.coordinates.lat));
    setLngStr(String(selectedPlace.coordinates.lng));
    setGeoAccuracyM(null);
    setGeoStatus('idle');
  }

  function handleClearCoordinates() {
    geoReqGenRef.current += 1;
    coordsTouchedRef.current = true;
    setLatStr('');
    setLngStr('');
    setGeoAccuracyM(null);
    setGeoStatus('idle');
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

        {/* Auto GPS status bar + collapsible manual coordinate editor */}
        {(() => {
          const parsedLat = parseCoord(latStr);
          const parsedLng = parseCoord(lngStr);
          const hasValidCoords =
            parsedLat !== null &&
            parsedLng !== null &&
            parsedLat >= -90 &&
            parsedLat <= 90 &&
            parsedLng >= -180 &&
            parsedLng <= 180;

          let gpsStatusText = '未记录现场 GPS 坐标';
          if (geoStatus === 'locating') {
            gpsStatusText = '正在获取当前 GPS 定位…';
          } else if (hasValidCoords) {
            const accHint =
              geoStatus === 'acquired' && geoAccuracyM !== null ? ` (±${geoAccuracyM}m)` : '';
            gpsStatusText = `${geoStatus === 'acquired' ? '已自动记录当前 GPS' : '已设置坐标'}：${parsedLat.toFixed(4)}, ${parsedLng.toFixed(4)}${accHint}`;
          } else if (geoStatus === 'denied') {
            gpsStatusText = '未开启定位权限（允许浏览器位置权限即可默认记录 GPS）';
          } else if (geoStatus === 'timeout') {
            gpsStatusText = 'GPS 信号获取超时（不影响保存，可点右侧重试）';
          } else if (geoStatus === 'unavailable' || geoStatus === 'error') {
            gpsStatusText = '暂未获取到 GPS 定位（不影响保存，可手动填写）';
          }

          return (
            <div className="tg-note-gps-box" data-testid={`${testId}-gps-box`}>
              <div className="tg-note-gps-bar">
                <span className="tg-note-gps-status" data-testid={`${testId}-gps-status`}>
                  <IconNavigation size={13} />
                  <span>{gpsStatusText}</span>
                </span>
                <div className="tg-note-gps-actions">
                  <button
                    type="button"
                    className="tg-btn tg-btn-sm tg-btn-soft"
                    disabled={geoStatus === 'locating' || saving}
                    onClick={() => requestCurrentLocation({ silent: false })}
                    data-testid={`${testId}-gps-btn`}
                  >
                    {geoStatus === 'locating'
                      ? '定位中…'
                      : hasValidCoords
                        ? '重新定位'
                        : '获取当前 GPS'}
                  </button>
                  {(latStr || lngStr) && (
                    <button
                      type="button"
                      className="tg-btn tg-btn-sm tg-btn-ghost"
                      disabled={saving}
                      onClick={handleClearCoordinates}
                      data-testid={`${testId}-gps-clear-btn`}
                    >
                      清除
                    </button>
                  )}
                </div>
              </div>

              <details className="tg-note-coords-details">
                <summary
                  className="tg-meta-note"
                  style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <IconMapPin size={12} />
                  手动微调坐标或填入景点坐标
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
                      onChange={(e) => {
                        geoReqGenRef.current += 1;
                        coordsTouchedRef.current = true;
                        setGeoAccuracyM(null);
                        setGeoStatus('idle');
                        setLatStr(e.target.value);
                      }}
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
                      onChange={(e) => {
                        geoReqGenRef.current += 1;
                        coordsTouchedRef.current = true;
                        setGeoAccuracyM(null);
                        setGeoStatus('idle');
                        setLngStr(e.target.value);
                      }}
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
          );
        })()}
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
