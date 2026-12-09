import React from 'react';

export const ComputerUseBannerSurface: React.FC = () => {
  return (
    <div
      data-testid="computer-use-banner"
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'transparent',
      }}
    >
      <div
        style={{
          padding: '8px 14px',
          borderRadius: 9999,
          background: 'linear-gradient(135deg, #22B55A 0%, #189E4C 100%)',
          color: '#FFFFFF',
          fontSize: 13,
          fontWeight: 600,
        }}
      >
        Qoder (vibe) is using your computer · Esc to cancel
      </div>
    </div>
  );
};
