import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ModalShell } from './Modal';

export interface SheetProps {
  open?: boolean;
  onClose: () => void;
  side?: 'left' | 'right';
  width?: number;
  label: string;
  title?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
  'data-testid'?: string;
  className?: string;
  /** Optional replacement for the default close button (keeps the drawer's focus/return behaviour). */
  customClose?: React.ReactNode;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}

/** S28 W2b: drawer surface built on ModalShell (focus trap, inert root, Esc, return focus) at the drawer layer. */
export function Sheet({
  open = true,
  onClose,
  side = 'right',
  width = 320,
  label,
  title,
  children,
  footer,
  testId,
  'data-testid': dataTestId,
  className = '',
  customClose,
  initialFocusRef,
}: SheetProps) {
  const { t } = useTranslation();
  const closeRef = useRef<HTMLButtonElement>(null);
  const style = { '--s28-sheet-width': width + 'px' } as React.CSSProperties;
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      label={label}
      testId={testId ?? dataTestId ?? 's28-sheet'}
      layer="drawer"
      className={('modal-card s28-sheet s28-sheet--' + side + ' ' + className).trim()}
      style={style}
      initialFocusRef={initialFocusRef ?? (customClose ? undefined : (closeRef as React.RefObject<HTMLElement | null>))}
    >
      <div className="s28-sheet-head">
        <div className="s28-sheet-title">{title ?? label}</div>
        {customClose ?? (
          <button
            ref={closeRef}
            type="button"
            className="titlebar-icon-btn s28-sheet-close"
            aria-label={t('common.close')}
            title={t('common.close')}
            data-testid="s28-sheet-close"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="s28-sheet-content">{children}</div>
      {footer && <div className="s28-sheet-footer">{footer}</div>}
    </ModalShell>
  );
}
