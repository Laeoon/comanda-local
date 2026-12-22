import { useEffect, useRef, type ReactNode } from 'react';
import { pushBackOverlay } from '../utils/backNavigation.ts';
import { IconClose } from './Icons';

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  id?: string;
}

export function BottomSheet({ open, title, onClose, children, id }: BottomSheetProps) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const releaseBack = pushBackOverlay(id ?? title, () => {
      onCloseRef.current();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      releaseBack();
    };
  }, [open, id, title]);

  if (!open) return null;

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      id={id}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <h2 className="sheet-title">{title}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={`Cerrar ${title}`}
          >
            <IconClose size={20} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
