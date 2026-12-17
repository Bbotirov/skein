import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useAppStore, type ToastItem } from '../../store/appStore';

/** R-22: one source for toast lifetimes (ms); null = stays until the user closes it. */
export function effectiveToastDuration(toast: Pick<ToastItem, 'tone' | 'action' | 'detail' | 'durationMs'>): number | null {
  if (toast.durationMs !== undefined) return toast.durationMs;
  const isError = toast.tone === 'error';
  if (isError && (toast.action || toast.detail)) return null;
  if (isError) return 8000;
  if (toast.action) return 6000;
  return 4000;
}

function ToastCard({ toast }: { toast: ToastItem }) {
  const { t } = useTranslation();
  const dismiss = useAppStore((s) => s.dismissToast);
  const [paused, setPaused] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const duration = effectiveToastDuration(toast);
  const left = useRef<number | null>(duration);
  const started = useRef(Date.now());

  useEffect(() => {
    if (duration === null || paused || showDetail) return;
    started.current = Date.now();
    const timer = window.setTimeout(() => dismiss(toast.id), left.current ?? duration);
    return () => {
      window.clearTimeout(timer);
      if (left.current !== null) {
        left.current = Math.max(800, left.current - (Date.now() - started.current));
      }
    };
  }, [duration, paused, showDetail, dismiss, toast.id]);

  const Icon = toast.tone === 'error' ? AlertCircle : toast.tone === 'success' ? CheckCircle2 : Info;
  const isError = toast.tone === 'error';
  return (
    <div
      data-testid="toast-item"
      data-tone={toast.tone ?? 'info'}
      className="qv-toast"
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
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

/** S24-F / S28 W2b: bottom-right toast stack (max 3 visible + More); tones, actions, details and R-22 timings. */
export function Toasts() {
  const { t } = useTranslation();
  const toasts = useAppStore((s) => s.toasts);
  const visible = toasts.length > 3 ? toasts.slice(-3) : toasts;
  const openNotificationCenter = () => {
    document.querySelector<HTMLButtonElement>('[data-testid="notification-center-btn"]')?.click();
  };
  return (
    <div className="qv-toasts" aria-relevant="additions">
      {toasts.length > 3 && (
        <button type="button" className="qv-toast-btn qv-toasts-more" data-testid="s28-toast-more" onClick={openNotificationCenter}>
          {t('s28.toast.more')}
        </button>
      )}
      {visible.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
