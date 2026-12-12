import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useAppStore, type ToastItem } from '../../store/appStore';

function ToastCard({ toast }: { toast: ToastItem }) {
  const { t } = useTranslation();
  const dismiss = useAppStore((s) => s.dismissToast);
  const [paused, setPaused] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const left = useRef(toast.durationMs ?? 3000);
  const started = useRef(Date.now());

  useEffect(() => {
    if (paused || showDetail) return;
    started.current = Date.now();
    const timer = window.setTimeout(() => dismiss(toast.id), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(800, left.current - (Date.now() - started.current));
    };
  }, [paused, showDetail, dismiss, toast.id]);

  const Icon = toast.tone === 'error' ? AlertCircle : toast.tone === 'success' ? CheckCircle2 : Info;
  return (
    <div
      data-testid="toast-item"
      data-tone={toast.tone ?? 'info'}
      className="qv-toast"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon className="qv-toast-icon" aria-hidden="true" />
      <div className="qv-toast-main">
        <div className="qv-toast-message">{toast.message}</div>
        {toast.detail && showDetail && <pre className="qv-toast-detail selectable-text">{toast.detail}</pre>}
      </div>
      {toast.detail && (
        <button type="button" className="qv-toast-btn" onClick={() => setShowDetail((v) => !v)}>
          {showDetail ? t('s24.toast.hideDetails') : t('s24.toast.details')}
        </button>
      )}
      {toast.action && (
        <button
          type="button"
          className="qv-toast-btn qv-toast-action"
          data-testid="toast-action"
          onClick={() => {
            toast.action?.run();
            dismiss(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="qv-toast-close" aria-label={t('s24.toast.close')} data-testid="toast-close" onClick={() => dismiss(toast.id)}>
        <X aria-hidden="true" />
      </button>
    </div>
  );
}

/** S24-F: bottom-right toast stack with tone icon, action, close, details and pause on hover. */
export function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  return (
    <div className="qv-toasts" role="status" aria-live="polite" aria-relevant="additions">
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
