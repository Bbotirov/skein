import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Stack of open modals: only the top one handles Esc and Tab. */
const stack: string[] = [];

export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.closest('[inert]') && el.offsetParent !== null);
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** Accessible name (also shown as the heading when `title` is set). */
  label: string;
  title?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: 'sm' | 'md' | 'lg';
  testId?: string;
  /** Element to focus first; defaults to the first focusable inside the dialog. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  tone?: 'default' | 'danger';
  zLayer?: 'modal' | 'confirm';
};

/**
 * S24-J: the one modal primitive. Portal to <body>, role=dialog + aria-modal, focus trap, Esc, the app root made
 * inert while open, focus returned to the opener on close.
 */
export function Modal({ open, onClose, label, title, children, footer, width = 'md', testId, initialFocusRef, tone = 'default', zLayer = 'modal' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    stack.push(id);
    const root = document.getElementById('root');
    const wasInert = root?.hasAttribute('inert') ?? false;
    if (root && !wasInert) root.setAttribute('inert', '');
    const t = window.setTimeout(() => {
      const el = initialFocusRef?.current ?? (ref.current ? focusableIn(ref.current)[0] : null) ?? ref.current;
      el?.focus();
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id || !ref.current) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusableIn(ref.current);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !ref.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !ref.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
      const i = stack.lastIndexOf(id);
      if (i >= 0) stack.splice(i, 1);
      if (root && !wasInert && stack.length === 0) root.removeAttribute('inert');
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open, id, initialFocusRef]);

  if (!open) return null;
  const headingId = `${id}-title`;
  return createPortal(
    <div className="qv-modal-scrim" data-layer={zLayer} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title ? undefined : label}
        aria-labelledby={title ? headingId : undefined}
        tabIndex={-1}
        data-testid={testId}
        className="qv-modal"
        data-width={width}
        data-tone={tone}
      >
        {title && (
          <h2 id={headingId} className="qv-modal-title">
            {title}
          </h2>
        )}
        <div className="qv-modal-body">{children}</div>
        {footer && <div className="qv-modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
