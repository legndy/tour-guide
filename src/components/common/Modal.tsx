import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { useOverlayHistoryBack } from '../../utils/index.ts';
import { IconClose } from './Icons.tsx';

export interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

/** Accessible lightweight modal dialog (bottom sheet on mobile, centered card on desktop). */
export function Modal({ title, onClose, children, testId }: ModalProps) {
  useOverlayHistoryBack(onClose);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="tg-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
    >
      <div className="tg-modal-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="tg-modal-panel">
        <div className="tg-modal-header">
          <h2 className="tg-modal-title">{title}</h2>
          <button
            type="button"
            className="tg-icon-btn"
            onClick={onClose}
            aria-label="关闭弹窗"
          >
            <IconClose size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
