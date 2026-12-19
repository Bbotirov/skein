import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/appStore';

function formatShortTime(iso: string | undefined, lang: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/** TitleBar notification center listing recent toasts with unread count and clear-all action. */
export const NotificationCenter: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const toastHistory = useAppStore((s) => s.toastHistory);
  const unread = useAppStore((s) => s.unreadNotifications);
  const markRead = useAppStore((s) => s.markNotificationsRead);
  const clearAll = useAppStore((s) => s.clearNotifications);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) markRead();
  };

  return (
    <div ref={wrapRef} className="titlebar-interactive qv-notif-wrap">
      <button
        type="button"
        className="titlebar-icon-btn qv-notif-btn"
        data-testid="notification-center-btn"
        title={t('s26.notifications.title')}
        aria-label={t('s26.notifications.title')}
        aria-expanded={open}
        onClick={toggleOpen}
      >
        <Bell size={14} />
        {unread > 0 && (
          <span className="qv-notif-badge" data-testid="notification-center-badge">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="menu-popup qv-notif-popover"
          data-testid="notification-center-popover"
          role="dialog"
          aria-label={t('s26.notifications.title')}
        >
          <div className="qv-notif-head">
            <span className="qv-notif-title">{t('s26.notifications.title')}</span>
            {toastHistory.length > 0 && (
              <button
                type="button"
                className="qv-link-btn qv-notif-clear"
                data-testid="notification-center-clear"
                onClick={clearAll}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>{t('common.clearAll')}</span>
              </button>
            )}
          </div>
          {toastHistory.length === 0 ? (
            <div className="qv-notif-empty">{t('s26.notifications.empty')}</div>
          ) : (
            <div className="qv-notif-list">
              {toastHistory.map((item) => (
                <div key={item.id} className="qv-notif-item" data-tone={item.tone}>
                  <div className="qv-notif-item-head">
                    <span className="qv-notif-tone">{t(`s28.toast.tone.${item.tone ?? 'info'}`)}</span>
                    <span className="qv-notif-time">{formatShortTime(item.createdAt, i18n.language)}</span>
                  </div>
                  <div className="qv-notif-msg">{item.message}</div>
                  {item.detail && <div className="qv-notif-detail">{item.detail}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
