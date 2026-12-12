import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  body?: React.ReactNode;
  /** Bullet list of consequences shown under the body. */
  items?: readonly string[];
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Two-step: the user must type this word before the confirm button works. */
  typeToConfirm?: string;
  typeHint?: string;
  testId?: string;
}

interface ConfirmState {
  current: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  open: (opts: ConfirmOptions) => Promise<boolean>;
  settle: (ok: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  current: null,
  open: (opts) =>
    new Promise<boolean>((resolve) => {
      get().current?.resolve(false);
      set({ current: { ...opts, resolve } });
    }),
  settle: (ok) => {
    const cur = get().current;
    set({ current: null });
    cur?.resolve(ok);
  },
}));

/** S24-J: the replacement for window.confirm (lint forbids that one). */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return useConfirmStore.getState().open(opts);
}

export function ConfirmDialogHost() {
  const { t } = useTranslation();
  const current = useConfirmStore((s) => s.current);
  const settle = useConfirmStore((s) => s.settle);
  const [typed, setTyped] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  if (!current) return null;
  const needsWord = Boolean(current.typeToConfirm);
  const ready = !needsWord || typed.trim() === current.typeToConfirm;
  const close = (ok: boolean) => {
    setTyped('');
    settle(ok);
  };
  return (
    <Modal
      open
      onClose={() => close(false)}
      label={current.title}
      title={current.title}
      width="sm"
      tone={current.danger ? 'danger' : 'default'}
      zLayer="confirm"
      testId={current.testId ?? 'confirm-dialog'}
      initialFocusRef={needsWord ? inputRef : cancelRef}
      footer={
        <>
          <button ref={cancelRef} type="button" className="qv-btn" data-testid="confirm-cancel" onClick={() => close(false)}>
            {current.cancelLabel ?? t('s24.confirm.cancel')}
          </button>
          <button
            type="button"
            className={current.danger ? 'qv-btn qv-btn-danger' : 'qv-btn qv-btn-primary'}
            data-testid="confirm-ok"
            disabled={!ready}
            onClick={() => ready && close(true)}
          >
            {current.confirmLabel}
          </button>
        </>
      }
    >
      {current.body && <div className="qv-modal-text">{current.body}</div>}
      {current.items && current.items.length > 0 && (
        <ul className="qv-modal-list">
          {current.items.map((it) => (
            <li key={it}>{it}</li>
          ))}
        </ul>
      )}
      {needsWord && (
        <label className="qv-modal-field">
          <span>{current.typeHint}</span>
          <input
            ref={inputRef}
            data-testid="confirm-type-input"
            className="qv-input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready) close(true);
            }}
            spellCheck={false}
            autoComplete="off"
          />
        </label>
      )}
    </Modal>
  );
}
