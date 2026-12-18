import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Minimize2 } from 'lucide-react';
import type { TranscriptMessage } from '../../../shared/chat';
import { autoCompactAt, formatTokensShort } from '../../../shared/models';
import type { SkillDescriptor } from '../../../shared/knowledge';
import type { McpServerStatus } from '../../../shared/mcp';
import { skillNameOf, collectTaskTools } from '../dock/taskInsights';
import {
  computeContextBreakdown,
  formatTokens,
  messageChars,
  skillChars,
  toolSchemaChars,
  type ContextRowId,
} from './contextBreakdown';

type Props = {
  percent: number;
  windowTokens: number;
  messages: TranscriptMessage[];
  cwd?: string;
  systemPrompt?: string;
  isStreaming: boolean;
  onCompress: () => Promise<boolean>;
  onClose: () => void;
};

interface Sources {
  rulesChars: number;
  skills: SkillDescriptor[];
  servers: McpServerStatus[];
}

export function ContextPopover({ percent, windowTokens, messages, cwd, systemPrompt, isStreaming, onCompress, onClose }: Props) {
  const { t } = useTranslation();
  const [sources, setSources] = useState<Sources>({ rulesChars: 0, skills: [], servers: [] });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.qoder) return;
    let cancelled = false;
    void Promise.all([
      window.qoder.knowledge?.loadRules(cwd).catch(() => []) ?? Promise.resolve([]),
      window.qoder.knowledge?.listSkills(cwd).catch(() => []) ?? Promise.resolve([]),
      window.qoder.mcp?.list(cwd).catch(() => []) ?? Promise.resolve([]),
    ]).then(([rules, skills, servers]) => {
      if (cancelled) return;
      setSources({
        rulesChars: rules.reduce((sum, r) => sum + (r.content?.length ?? 0), 0),
        skills,
        servers,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [cwd]);

  const breakdown = useMemo(() => {
    const loaded = new Set<string>();
    for (const { tool } of collectTaskTools(messages)) {
      const name = skillNameOf(tool);
      if (name) loaded.add(name.toLowerCase());
    }
    return computeContextBreakdown({
      windowTokens,
      percent,
      systemPromptChars: sources.rulesChars + (systemPrompt?.length ?? 0),
      toolChars: toolSchemaChars(sources.servers),
      skills: skillChars(sources.skills, loaded),
      messageChars: messageChars(messages),
    });
  }, [windowTokens, percent, sources, systemPrompt, messages]);

  const label = (id: ContextRowId, count?: number) => (id === 'skills' ? t('contextPopover.rows.skills', { count: count ?? 0 }) : t(`contextPopover.rows.${id}`));

  return (
    <div
      data-testid="context-popover"
      role="dialog"
      aria-label={t('contextPopover.title')}
      className="menu-popup context-popover"
    >
      <div className="context-popover-head">
        <span className="context-popover-title">{t('contextPopover.title')}</span>
        <span data-testid="context-popover-percent" className="context-popover-title">
          {breakdown.percent}%
        </span>
      </div>
      <div className="context-popover-desc">{t('contextPopover.description')}</div>
      <div data-testid="context-popover-bar" className="context-popover-bar">
        {breakdown.rows.map((r) => (
          <div
            key={r.id}
            className="context-popover-seg"
            data-row={r.id}
            style={{ width: `${Math.min(100, r.percent)}%` }}
          />
        ))}
      </div>
      <div className="context-popover-rows">
        {breakdown.rows.map((r) => (
          <div key={r.id} data-testid="context-popover-row" data-row={r.id} className="context-popover-row">
            <span className="context-popover-dot" data-row={r.id} aria-hidden="true" />
            <span className="context-popover-row-label">{label(r.id, r.count)}</span>
            <span className="context-popover-row-tokens">~{formatTokens(r.tokens)}</span>
            <span className="context-popover-row-pct">{r.percent}%</span>
          </div>
        ))}
      </div>
      <div data-testid="context-popover-window" data-window={windowTokens} className="context-popover-window">
        {formatTokensShort(windowTokens)} · {t('contextPopover.autoCompact', { tokens: formatTokensShort(autoCompactAt(windowTokens)) })}
      </div>
      <div className="context-popover-footnote">
        {t('contextPopover.footnote', { used: formatTokens(breakdown.usedTokens), total: formatTokens(breakdown.windowTokens) })}
      </div>
      <button
        type="button"
        data-testid="context-popover-compress"
        className="qv-btn context-popover-compress"
        disabled={isStreaming || busy}
        title={isStreaming ? t('taskActions.stopFirst') : undefined}
        onClick={() => {
          setBusy(true);
          void onCompress().then((ok) => {
            setBusy(false);
            if (ok) onClose();
          });
        }}
      >
        <Minimize2 size={14} aria-hidden="true" />
        {isStreaming ? t('taskActions.stopFirst') : t('contextPopover.compress')}
      </button>
    </div>
  );
}
