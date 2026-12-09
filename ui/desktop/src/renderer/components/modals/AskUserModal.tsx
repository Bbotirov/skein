import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, HelpCircle, X } from 'lucide-react';
import { useSessionStore } from '../../store/sessionStore';

export const AskUserModal: React.FC = () => {
  const { t } = useTranslation();
  const pending = useSessionStore((s) => s.pendingAskUser);
  const respondAskUser = useSessionStore((s) => s.respondAskUser);

  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [customText, setCustomText] = useState('');

  useEffect(() => {
    setSelectedOptions([]);
    setCustomText('');
  }, [pending?.requestId]);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void respondAskUser({ cancelled: true, selectedOptions: [] });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending, respondAskUser]);

  if (!pending) return null;

  const isMulti = Boolean(pending.multiSelect);
  const allowCustom = pending.allowCustom !== false;
  const trimmedCustom = customText.trim();
  const canSubmit = selectedOptions.length > 0 || trimmedCustom.length > 0;

  const toggleOption = (label: string) => {
    if (isMulti) {
      setSelectedOptions((prev) =>
        prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label],
      );
    } else {
      setSelectedOptions((prev) => (prev.includes(label) ? [] : [label]));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    void respondAskUser({
      cancelled: false,
      selectedOptions,
      ...(trimmedCustom ? { customText: trimmedCustom } : {}),
    });
  };

  const handleCancel = () => {
    void respondAskUser({ cancelled: true, selectedOptions: [] });
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="ask-user-modal"
      role="dialog"
      aria-modal="true"
      aria-label={pending.header || t('dialogs.askUserTitle')}
    >
      <form
        className="modal-card"
        style={{ width: 520, maxWidth: '92vw', padding: 0 }}
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HelpCircle size={17} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
              {pending.header || t('dialogs.askUserTitle')}
            </span>
          </div>
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label={t('dialogs.askUserCancel')}
            onClick={handleCancel}
          >
            <X size={15} />
          </button>
        </div>

        <div
          style={{
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            overflowY: 'auto',
          }}
        >
          <div
            className="selectable-text"
            style={{
              fontSize: 13.5,
              lineHeight: 1.5,
              color: 'var(--text-primary)',
              whiteSpace: 'pre-wrap',
            }}
          >
            {pending.question}
          </div>

          {isMulti && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {t('dialogs.askUserMultiHint')}
            </div>
          )}

          {pending.options.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {pending.options.map((opt, idx) => {
                const selected = selectedOptions.includes(opt.label);
                return (
                  <button
                    key={`${opt.label}-${idx}`}
                    type="button"
                    data-testid={`ask-user-option-${idx}`}
                    data-selected={selected ? 'true' : 'false'}
                    onClick={() => toggleOption(opt.label)}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: 10,
                      textAlign: 'left',
                      background: selected ? 'var(--accent-dim)' : 'var(--bg-raised)',
                      border: selected
                        ? '1px solid var(--accent-border)'
                        : '1px solid var(--border-subtle)',
                      transition: 'background var(--transition-fast), border-color var(--transition-fast)',
                    }}
                  >
                    <span
                      style={{
                        marginTop: 2,
                        width: 16,
                        height: 16,
                        borderRadius: isMulti ? 4 : 9999,
                        border: selected
                          ? '1.5px solid var(--accent)'
                          : '1.5px solid var(--border-strong)',
                        background: selected ? 'var(--accent)' : 'transparent',
                        color: 'var(--on-accent)',
                        display: 'inline-grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {selected && <Check size={11} />}
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                        {opt.label}
                      </span>
                      {opt.description && (
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {opt.description}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {allowCustom && (
            <input
              type="text"
              data-testid="ask-user-custom-input"
              className="qv-input"
              style={{ width: '100%', height: 34 }}
              placeholder={t('dialogs.askUserCustomPlaceholder')}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
            />
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 16px',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-raised)',
          }}
        >
          <button
            type="button"
            data-testid="ask-user-cancel"
            className="qv-btn"
            onClick={handleCancel}
          >
            {t('dialogs.askUserCancel')}
          </button>
          <button
            type="submit"
            data-testid="ask-user-submit"
            className="qv-btn qv-btn-primary"
            disabled={!canSubmit}
          >
            {t('dialogs.askUserSubmit')}
          </button>
        </div>
      </form>
    </div>
  );
};
