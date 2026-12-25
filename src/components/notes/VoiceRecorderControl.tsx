import { useEffect, useMemo, useRef, useState } from 'react';
import {
  OfflineAudioRecorder,
  describeRecorderCapability,
  formatMediaDuration
} from '../../utils/index.ts';
import type { AudioRecordingResult, RecorderState } from '../../utils/index.ts';
import { IconMic, IconSquare, IconTrash } from '../common/Icons.tsx';

export interface VoiceRecorderControlProps {
  onRecorded: (recording: AudioRecordingResult) => Promise<void> | void;
  disabled?: boolean;
  autoStart?: boolean;
  onError?: (message: string) => void;
}

/**
 * Offline voice recorder control powered by native MediaRecorder.
 * Shows clear Chinese guidance for unsupported browsers, non-HTTPS contexts,
 * or denied microphone permissions, and always releases mic tracks on unmount.
 */
export function VoiceRecorderControl({
  onRecorded,
  disabled = false,
  autoStart = false,
  onError
}: VoiceRecorderControlProps) {
  const capability = useMemo(() => describeRecorderCapability(), []);
  const recorderRef = useRef<OfflineAudioRecorder | null>(null);
  const autoStartedRef = useRef(false);
  const [state, setState] = useState<RecorderState>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const recorder = new OfflineAudioRecorder({
      onStateChange: (next) => setState(next),
      onTick: (sec) => setElapsedSec(sec),
      onError: (msg) => {
        setErrorMsg(msg);
        onError?.(msg);
      }
    });
    recorderRef.current = recorder;

    return () => {
      recorder.dispose();
      recorderRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleStart() {
    if (disabled || saving || !recorderRef.current) return;
    setErrorMsg(null);
    setElapsedSec(0);
    try {
      await recorderRef.current.start();
    } catch {
      // Friendly error message already dispatched via onError callback
    }
  }

  useEffect(() => {
    if (autoStart && !autoStartedRef.current && capability.supported && !disabled) {
      autoStartedRef.current = true;
      void handleStart();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, capability.supported, disabled]);

  async function handleStopAndSave() {
    if (!recorderRef.current) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const result = await recorderRef.current.stop();
      if (result) {
        await onRecorded(result);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '录音保存失败，请重试。';
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setSaving(false);
      setElapsedSec(0);
    }
  }

  function handleCancel() {
    recorderRef.current?.cancel();
    setElapsedSec(0);
    setErrorMsg(null);
  }

  const isActive = state === 'recording' || state === 'requesting' || state === 'stopping';

  return (
    <div className="tg-recorder-box" data-testid="voice-recorder-control" data-recorder-state={state}>
      {!isActive ? (
        <div className="tg-recorder-idle">
          <button
            type="button"
            className="tg-btn tg-btn-soft"
            onClick={() => void handleStart()}
            disabled={disabled || saving}
            data-testid="recorder-start-btn"
          >
            <IconMic size={16} />
            <span>{saving ? '保存录音中…' : errorMsg ? '重试录音' : '录一段语音'}</span>
          </button>
          <span className="tg-meta-note">离线保存原声，不做自动转写</span>
        </div>
      ) : (
        <div className="tg-recorder-active" role="status" aria-live="polite">
          <div className="tg-recorder-status">
            <span
              className={`tg-recorder-dot${state === 'recording' ? ' tg-recorder-dot-pulse' : ''}`}
              aria-hidden="true"
            />
            <span className="tg-recorder-label">
              {state === 'requesting'
                ? '正在请求麦克风权限…'
                : state === 'stopping'
                  ? '正在生成离线音频…'
                  : '正在录音'}
            </span>
            <span className="tg-recorder-timer" data-testid="recorder-timer">
              {formatMediaDuration(elapsedSec)}
            </span>
          </div>

          <div className="tg-recorder-actions">
            <button
              type="button"
              className="tg-btn tg-btn-primary tg-btn-sm"
              onClick={() => void handleStopAndSave()}
              disabled={state !== 'recording' || saving}
              data-testid="recorder-stop-btn"
            >
              <IconSquare size={14} />
              <span>停止并附上</span>
            </button>
            <button
              type="button"
              className="tg-btn tg-btn-ghost tg-btn-sm"
              onClick={handleCancel}
              aria-label="取消录音"
              data-testid="recorder-cancel-btn"
            >
              <IconTrash size={14} />
              <span>取消</span>
            </button>
          </div>
        </div>
      )}

      {(errorMsg || !capability.supported) && (
        <p className="tg-recorder-hint" role="alert" data-testid="recorder-hint">
          {errorMsg ?? capability.message}
        </p>
      )}
    </div>
  );
}
