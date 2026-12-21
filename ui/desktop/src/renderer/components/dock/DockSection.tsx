import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';

export interface DockSectionProps {
  title: string;
  /** Shown after the title: a number of items, or a ready "done/total". */
  count?: number | string;
  collapsed: boolean;
  onToggle: () => void;
  bodyId: string;
  'data-testid'?: string;
  toggleTestId?: string;
  itemCount?: number;
  /** Set when there is nothing to list: the section shrinks to one line and this text explains it on hover. */
  emptyNote?: string;
  emptyTestId?: string;
  actions?: ReactNode;
  children?: ReactNode;
}

export function DockSection({
  title,
  count,
  collapsed,
  onToggle,
  bodyId,
  'data-testid': testId,
  toggleTestId,
  itemCount,
  emptyNote,
  emptyTestId,
  actions,
  children,
}: DockSectionProps) {
  const { t } = useTranslation();
  if (emptyNote !== undefined) {
    return (
      <section className="dock-section" data-testid={testId} data-count={itemCount} data-empty="true">
        <div className="dock-section-head" title={emptyNote}>
          <span className="dock-section-title">{title}</span>
          <span className="dock-section-none" data-testid={emptyTestId}>
            <span aria-hidden="true">{t('s31.dock.none')}</span>
            <span className="sr-only">{emptyNote}</span>
          </span>
          {actions}
        </div>
      </section>
    );
  }
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <section className="dock-section" data-testid={testId} data-count={itemCount}>
      <div className="dock-section-head">
        <button
          type="button"
          className="dock-section-toggle"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          data-testid={toggleTestId}
          onClick={onToggle}
        >
          <Chevron size={12} aria-hidden="true" />
          <span className="dock-section-title">
            {title}
            {count !== undefined && <span className="dock-section-count"> · {count}</span>}
          </span>
        </button>
        {actions}
      </div>
      <div id={bodyId} hidden={collapsed} className="dock-section-body">
        {children}
      </div>
    </section>
  );
}
