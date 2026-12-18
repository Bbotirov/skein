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
  gap: 16,
  minHeight: 52,
  padding: '12px 16px',
  borderBottom: '1px solid var(--border-subtle)',
};

export const lastRowStyle: React.CSSProperties = {
  ...rowStyle,
  borderBottom: 'none',
};

export const sectionTitleStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 8,
  color: 'var(--text-primary)',
};

export const SettingRow: React.FC<{
  title: React.ReactNode;
  desc?: React.ReactNode;
  icon?: React.ReactNode;
  last?: boolean;
  testId?: string;
  children: React.ReactNode;
}> = ({ title, desc, icon, last, testId, children }) => {
  const titleId = useId();
  return (
    <div className="s28-setting-row" data-setting-row="" data-testid={testId} style={last ? lastRowStyle : rowStyle}>
      <div className="s28-setting-row-left">
        {icon && <span className="settings-icon-box">{icon}</span>}
        <div className="s28-setting-row-copy">
          <div id={titleId} className="s28-setting-row-title">
            {title}
          </div>
          {desc && <div className="s28-setting-row-desc">{desc}</div>}
        </div>
      </div>
      <div className="s28-setting-row-control">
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
    <div className={last ? 's28-expander s28-expander--last' : 's28-expander'}>
      <button
        type="button"
        className="s28-expander-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="s28-expander-copy">
          <div className="s28-setting-row-title">{title}</div>
          {desc && <div className="s28-setting-row-desc">{desc}</div>}
        </div>
        <div className="s28-expander-meta">
          {summary && <span>{summary}</span>}
          {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        </div>
      </button>
      {open && <div className="s28-expander-body">{children}</div>}
    </div>
  );
};
