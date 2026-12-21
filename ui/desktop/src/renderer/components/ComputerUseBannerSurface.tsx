import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Monitor, X } from 'lucide-react';
import type { ComputerUseBannerState } from '../../shared/computerUse';

export const ComputerUseBannerSurface: React.FC = () => {
  const { t } = useTranslation();
  const [bannerState, setBannerState] = useState<ComputerUseBannerState>({
    active: true,
    sessionId: null,
    toolName: null,
  });
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    void window.qoder?.computerUse
      ?.getBannerState?.()
      .then((st) => {
        setBannerState(st);
        setCancelling(false);
      })
      .catch(() => undefined);

    const unsub = window.qoder?.computerUse?.onBannerStateChanged?.((st) => {
      setBannerState(st);
      setCancelling(false);
    });
    return () => {
      unsub?.();
    };
  }, []);

  const handleCancel = () => {
    if (cancelling) return;
    setCancelling(true);
    void window.qoder?.computerUse?.cancelActive?.();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div
      data-testid="computer-use-banner-root"
      data-active={bannerState.active ? 'true' : 'false'}
      style={{
        width: '100%',
        height: '100%',
        padding: 6,
        background: 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        data-testid="computer-use-banner"
        style={{
          height: 44,
          padding: '0 10px 0 14px',
          borderRadius: 9999,
          background: 'linear-gradient(135deg, #22B55A 0%, #189E4C 100%)',
          border: '1px solid rgba(255, 255, 255, 0.28)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.38)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          color: '#FFFFFF',
          fontFamily: "'Golos Text Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          fontSize: 13,
          fontWeight: 600,
          letterSpacing: '-0.01em',
          userSelect: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        <Monitor size={15} style={{ flexShrink: 0, opacity: 0.95 }} />
        <span>{t('s28.computerUse.banner')}</span>
        <button
          type="button"
          data-testid="computer-use-banner-cancel"
          disabled={cancelling}
          onClick={handleCancel}
          style={{
            height: 28,
            padding: '0 10px',
            borderRadius: 9999,
            background: 'rgba(255, 255, 255, 0.2)',
            border: '1px solid rgba(255, 255, 255, 0.3)',
            color: '#FFFFFF',
            fontSize: 12,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            cursor: 'pointer',
          }}
        >
          <X size={12} />
          <span>{cancelling ? t('s28.computerUse.cancelling') : t('common.cancel')}</span>
        </button>
      </div>
    </div>
  );
};
