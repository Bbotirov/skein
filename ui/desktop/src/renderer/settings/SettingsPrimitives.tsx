import React, { useId, useState } from 'react';
import { ToggleLabelContext } from '../components/Toggle';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AppSettings } from '../../shared/settings';

export interface SettingsPanelProps {
  settings: AppSettings;
  update: (patch: Record<string, unknown>) => Promise<unknown>;
}

export const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-settings-card)',
  overflow: 'hidden',
};

export const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 18,
  padding: '14px 18px',
  borderBottom: '1px dashed var(--border-subtle)',
};

export const lastRowStyle: React.CSSProperties = {
  ...rowStyle,
  borderBottom: 'none',
};

export const sectionTitleStyle: React.CSSProperties = {
  fontSize: 13.5,
  fontWeight: 600,
  marginBottom: 8,
  color: 'var(--text-primary)',
};

export const SettingRow: React.FC<{
  title: React.ReactNode;
  desc?: React.ReactNode;
  icon?: React.ReactNode;
  last?: boolean;
  children: React.ReactNode;
}> = ({ title, desc, icon, last, children }) => {
  const titleId = useId();
  return (
    <div data-setting-row="" style={last ? lastRowStyle : rowStyle}>
      <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: 12 }}>
        {icon && <span className="settings-icon-box">{icon}</span>}
        <div style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
          <div id={titleId} style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>
            {title}
          </div>
          {desc && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{desc}</div>}
        </div>
      </div>
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
        <ToggleLabelContext.Provider value={titleId}>{children}</ToggleLabelContext.Provider>
      </div>
    </div>
  );
};

export const ExpanderCard: React.FC<{
  title: string;
  desc?: string;
  summary?: string;
  defaultOpen?: boolean;
  last?: boolean;
  children: React.ReactNode;
}> = ({ title, desc, summary, defaultOpen = false, last, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ borderBottom: last ? 'none' : '1px dashed var(--border-subtle)' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          color: 'inherit',
          cursor: 'pointer',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          textAlign: 'left',
          gap: 16,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>{title}</div>
          {desc && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{desc}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 12.5 }}>
          {summary && <span>{summary}</span>}
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </div>
      </button>
      {open && (
        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            background: 'rgba(0, 0, 0, 0.14)',
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
};
