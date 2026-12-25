import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { TripStorage } from '../../storage/index.ts';
import type { MediaAttachment } from '../../types/index.ts';
import { formatByteSize, formatMediaDuration } from '../../utils/index.ts';
import { IconPause, IconPlay, IconTrash, IconVolume } from '../common/Icons.tsx';

// Module-level registry to enforce mutually exclusive audio playback across cards.
const activeAudioElements = new Set<HTMLAudioElement>();

function pauseOtherAudio(current: HTMLAudioElement): void {
  for (const audio of activeAudioElements) {
    if (audio !== current && !audio.paused) {
      audio.pause();
    }
  }
}

export interface AudioPlayerProps {
  attachment: MediaAttachment;
  storage: TripStorage;
  onRemove?: () => void;
  compact?: boolean;
  testId?: string;
}

/**
 * Offline voice note player reading binary audio Blobs directly from IndexedDB.
 * Manages Object URL creation/revocation and prevents overlapping multi-track playback.
 */
export function AudioPlayer({
  attachment,
  storage,
  onRemove,
  compact = false,
  testId
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rangeId = useId();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(attachment.durationSec ?? 0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    setLoadState('loading');
    setObjectUrl(null);
    setPlaybackError(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(attachment.durationSec ?? 0);

    async function loadAudio() {
      try {
        const record = await storage.getMedia(attachment.id);
        if (cancelled) return;
        if (!record || typeof URL.createObjectURL !== 'function') {
          setLoadState('error');
          return;
        }
        createdUrl = URL.createObjectURL(record.blob);
        setObjectUrl(createdUrl);
        setLoadState('ready');
      } catch {
        if (!cancelled) {
          setLoadState('error');
        }
      }
    }

    void loadAudio();

    return () => {
      cancelled = true;
      const el = audioRef.current;
      if (el) {
        el.pause();
        activeAudioElements.delete(el);
      }
      if (createdUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [attachment.id, attachment.durationSec, storage]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !objectUrl) return;
    activeAudioElements.add(el);
    return () => {
      el.pause();
      activeAudioElements.delete(el);
    };
  }, [objectUrl]);

  async function handleTogglePlay() {
    const el = audioRef.current;
    if (!el || loadState !== 'ready') return;
    setPlaybackError(null);
    if (!el.paused) {
      el.pause();
      return;
    }
    pauseOtherAudio(el);
    try {
      await el.play();
    } catch {
      setPlaybackError('无法播放此音频，可能格式不被当前浏览器支持。');
      setIsPlaying(false);
    }
  }

  function handleSeek(e: ChangeEvent<HTMLInputElement>) {
    const next = Number(e.target.value);
    if (!Number.isFinite(next)) return;
    setCurrentTime(next);
    const el = audioRef.current;
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      el.currentTime = Math.min(el.duration, Math.max(0, next));
    }
  }

  const effectiveDuration =
    Number.isFinite(duration) && duration > 0 ? duration : attachment.durationSec ?? 0;
  const maxSlider = effectiveDuration > 0 ? effectiveDuration : 1;
  const sizeLabel = formatByteSize(attachment.byteSize);

  return (
    <div
      className={`tg-audio-player${compact ? ' tg-audio-player-compact' : ''}`}
      data-testid={testId ?? `audio-player-${attachment.id}`}
      data-audio-state={loadState}
    >
      {objectUrl && (
        <audio
          ref={audioRef}
          src={objectUrl}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDuration(d);
            }
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            if (Number.isFinite(t)) {
              setCurrentTime(t);
            }
          }}
          onError={() => {
            setPlaybackError('离线音频解码失败');
            setIsPlaying(false);
          }}
        />
      )}

      <button
        type="button"
        className="tg-audio-play-btn"
        onClick={() => void handleTogglePlay()}
        disabled={loadState !== 'ready'}
        aria-label={isPlaying ? '暂停语音' : '播放语音'}
        data-testid={`audio-toggle-${attachment.id}`}
      >
        {isPlaying ? <IconPause size={18} /> : <IconPlay size={18} />}
      </button>

      <div className="tg-audio-body">
        <div className="tg-audio-top">
          <span className="tg-audio-label">
            <IconVolume size={13} />
            <span>{attachment.caption || '离线语音备忘'}</span>
          </span>
          <span className="tg-audio-time">
            {loadState === 'loading'
              ? '载入中…'
              : loadState === 'error'
                ? '不可用'
                : `${formatMediaDuration(currentTime)} / ${formatMediaDuration(effectiveDuration)}`}
          </span>
        </div>

        <label htmlFor={rangeId} className="sr-only">
          语音播放进度
        </label>
        <input
          id={rangeId}
          type="range"
          min={0}
          max={maxSlider}
          step={0.1}
          value={Math.min(currentTime, maxSlider)}
          onChange={handleSeek}
          disabled={loadState !== 'ready'}
          className="tg-audio-slider"
          aria-label="拖动调整播放进度"
        />

        {(playbackError || loadState === 'error' || sizeLabel) && (
          <div className="tg-audio-foot">
            {loadState === 'error' ? (
              <span className="tg-audio-error">离线语音文件缺失或无法读取</span>
            ) : playbackError ? (
              <span className="tg-audio-error">{playbackError}</span>
            ) : (
              <span className="tg-meta-note">
                {sizeLabel}
                {attachment.fileName ? ` · ${attachment.fileName}` : ''}
              </span>
            )}
          </div>
        )}
      </div>

      {onRemove && (
        <button
          type="button"
          className="tg-icon-btn tg-audio-remove-btn"
          onClick={onRemove}
          aria-label="移除该条语音"
          data-testid={`audio-remove-${attachment.id}`}
        >
          <IconTrash size={15} />
        </button>
      )}
    </div>
  );
}
