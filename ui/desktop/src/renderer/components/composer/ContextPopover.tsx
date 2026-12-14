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

const ROW_COLORS: Record<ContextRowId, string> = {
  systemPrompt: '#7CC4F2',
  systemTools: '#B69CF5',
  skills: '#F2C06B',
  messages: '#73CD94',
  other: '#89877A',
};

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
      className="menu-popup"
      style={{ position: 'absolute', right: 10, bottom: 72, width: 'min(340px, calc(100vw - 24px))', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>{t('contextPopover.title')}</span>
        <span data-testid="context-popover-percent" style={{ fontSize: 13.5, fontWeight: 600 }}>
          {breakdown.percent}%
        </span>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('contextPopover.description')}</div>
      <div
        data-testid="context-popover-bar"
        style={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', background: 'var(--bg-container)' }}
      >
        {breakdown.rows.map((r) => (
          <div key={r.id} style={{ width: `${Math.min(100, r.percent)}%`, background: ROW_COLORS[r.id] }} />
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {breakdown.rows.map((r) => (
          <div key={r.id} data-testid="context-popover-row" data-row={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: ROW_COLORS[r.id], flexShrink: 0 }} />
            <span style={{ flex: 1 }}>{label(r.id, r.count)}</span>
            <span style={{ color: 'var(--text-faint)', fontSize: 11.5 }}>~{formatTokens(r.tokens)}</span>
            <span style={{ minWidth: 42, textAlign: 'right', color: 'var(--text-muted)' }}>{r.percent}%</span>
          </div>
        ))}
      </div>
      <div data-testid="context-popover-window" data-window={windowTokens} style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
        {formatTokensShort(windowTokens)} · {t('contextPopover.autoCompact', { tokens: formatTokensShort(autoCompactAt(windowTokens)) })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
        {t('contextPopover.footnote', { used: formatTokens(breakdown.usedTokens), total: formatTokens(breakdown.windowTokens) })}
      </div>
      <button
        type="button"
        data-testid="context-popover-compress"
        className="qv-btn"
        disabled={isStreaming || busy}
        title={isStreaming ? t('taskActions.stopFirst') : undefined}
        onClick={() => {
          setBusy(true);
          void onCompress().then((ok) => {
            setBusy(false);
            if (ok) onClose();
          });
        }}
        style={{ width: '100%', justifyContent: 'center', display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        <Minimize2 size={14} />
        {isStreaming ? t('taskActions.stopFirst') : t('contextPopover.compress')}
      </button>
    </div>
  );
}
