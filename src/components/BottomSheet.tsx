import { useEffect, useRef, type ReactNode } from 'react';
import { pushBackOverlay } from '../utils/backNavigation.ts';
import { IconClose } from './Icons';

export type BottomSheetVariant = 'modal' | 'drawer';

const activeSheetStack: symbol[] = [];

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  id?: string;
  variant?: BottomSheetVariant;
}

export function BottomSheet({
  open,
  title,
  onClose,
  children,
  id,
  variant = 'modal',
}: BottomSheetProps) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const token = Symbol(id ?? title);
    activeSheetStack.push(token);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (activeSheetStack[activeSheetStack.length - 1] !== token) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const releaseBack = pushBackOverlay(id ?? title, () => {
      onCloseRef.current();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const idx = activeSheetStack.lastIndexOf(token);
      if (idx >= 0) activeSheetStack.splice(idx, 1);
      releaseBack();
    };
  }, [open, id, title]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  return (
    <div
      className={`sheet-backdrop${isDrawer ? ' is-drawer' : ''}`}
      role="dialog"
      aria-modal={isDrawer ? undefined : 'true'}
      aria-label={title}
      data-panel={isDrawer ? 'drawer' : 'modal'}
      id={id}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`sheet-panel${isDrawer ? ' is-drawer' : ''}`}>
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
