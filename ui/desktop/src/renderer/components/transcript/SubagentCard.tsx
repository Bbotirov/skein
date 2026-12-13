import { confirmDialog } from '../ui/ConfirmDialog';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ChevronDown, ChevronRight, CircleSlash, Download, ExternalLink, Loader2, MessageSquareText, Square, Trash2, XCircle } from 'lucide-react';
import type { ToolCallItem } from '../../../shared/chat';
import type { SubagentActivityItem, SubagentStatus } from '../../../shared/subagents';
import {
  formatSubagentTranscriptMarkdown,
  resolveSubagentView,
  subagentDurationSec,
  useSubagentStore,
} from '../../store/subagentStore';
import { useAppStore } from '../../store/appStore';
import { MarkdownContent } from './MarkdownContent';
import { colorWithAlpha, SUBAGENT_PALETTE, subagentGradient } from './subagentColors';
import { SubagentModelBadge } from './SubagentModelBadge';
import { SubagentThumbnails } from './SubagentThumbnails';

export const SUBAGENT_PAGE_SIZE = 8;

const STATUS_COLOR: Record<SubagentStatus, string> = {
  running: 'var(--accent)',
  completed: 'var(--ok)',
  failed: 'var(--danger)',
  interrupted: 'var(--text-muted)',
};

export function subagentDisplayName(tool: ToolCallItem, adHocLabel: string): string {
  return tool.subagent?.source || adHocLabel;
}

export function subagentTaskTitle(tool: ToolCallItem, instructions?: string): string {
  const raw = tool.subagent?.instructions || instructions || tool.summary || '';
  const firstLine = raw.split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';
  return firstLine.length > 72 ? `${firstLine.slice(0, 71)}…` : firstLine;
}

/**
 * Follow mode shows the last page; once the user loads earlier activity the window end is frozen so
 * new steps do not shift the view, and "Load later activity" walks forward again.
 */
export function computeActivityWindow(
  total: number,
  state: { start: number | null; end: number | null },
  pageSize = SUBAGENT_PAGE_SIZE,
): { start: number; end: number; hasEarlier: boolean; hasLater: boolean } {
  const end = state.end === null ? total : Math.min(state.end, total);
  const start = state.start === null ? Math.max(0, end - pageSize) : Math.min(state.start, end);
  return { start, end, hasEarlier: start > 0, hasLater: end < total };
}

function StatusIcon({ status }: { status: SubagentStatus }) {
  if (status === 'running') return <Loader2 size={13} className="qv-spin" style={{ color: STATUS_COLOR.running }} />;
  if (status === 'completed') return <CheckCircle2 size={13} style={{ color: STATUS_COLOR.completed }} />;
  if (status === 'failed') return <XCircle size={13} style={{ color: STATUS_COLOR.failed }} />;
  return <CircleSlash size={13} style={{ color: STATUS_COLOR.interrupted }} />;
}

function ActivityRow({ item, parentSessionId }: { item: SubagentActivityItem; parentSessionId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (item.kind === 'final' || item.kind === 'message') {
    return (
      <div data-testid={`subagent-item-${item.kind}`} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <MessageSquareText size={14} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 3 }} />
        <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
          {item.kind === 'final' && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 2 }}>{t('subagents.answer')}</div>
          )}
          <MarkdownContent content={item.text ?? ''} />
        </div>
      </div>
    );
  }
  const isTool = item.kind === 'tool';
  const icon =
    isTool && item.toolStatus === 'running' ? (
      <Loader2 size={14} className="qv-spin" style={{ color: 'var(--accent)', flexShrink: 0 }} />
    ) : isTool && item.toolStatus === 'failed' ? (
      <XCircle size={14} style={{ color: 'var(--danger)', flexShrink: 0 }} />
    ) : (
      <CheckCircle2 size={14} style={{ color: 'var(--ok)', flexShrink: 0 }} />
    );
  const label = isTool ? t('s24i.misc.runTool', { name: item.toolName }) : t('subagents.thought');
  const detail = isTool ? item.summary : item.text?.replace(/\s+/g, ' ');
  return (
    <div data-testid={`subagent-item-${item.kind}`} data-tool-status={item.toolStatus} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, textAlign: 'left', minWidth: 0 }}
      >
        {icon}
        <span style={{ fontWeight: 500, color: 'var(--text-primary)', flexShrink: 0 }}>{label}</span>
        <span
          style={{
            color: 'var(--text-muted)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          · {detail}
        </span>
      </button>
      {isTool && <SubagentThumbnails item={item} parentSessionId={parentSessionId} />}
      {open && (
        <div
          className="selectable-text"
          style={{
            marginLeft: 22,
            padding: '8px 10px',
            borderRadius: 8,
            background: 'var(--bg-raised)',
            border: '1px solid var(--border-subtle)',
            fontFamily: isTool ? 'var(--font-mono)' : undefined,
            fontSize: 11.5,
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
            color: 'var(--text-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {isTool ? (
            <>
              <div style={{ color: 'var(--text-muted)' }}>{JSON.stringify(item.args ?? {})}</div>
              {item.result && <div>{item.result}</div>}
            </>
          ) : (
            item.text
          )}
        </div>
      )}
    </div>
  );
}

export interface SubagentCardProps {
  parentSessionId: string;
  tool: ToolCallItem;
  fallbackStartedAt?: number;
  /** Identity color (hex) from subagentColors; status icons stay semantic. */
  color?: string;
  /** Second stop of the soft gradient. */
  colorTo?: string;
}

export function SubagentCard({ parentSessionId, tool, fallbackStartedAt, color = SUBAGENT_PALETTE[0].hex, colorTo }: SubagentCardProps) {
  const gradientTo = colorTo ?? SUBAGENT_PALETTE.find((c) => c.hex === color)?.to ?? color;
  const { t } = useTranslation();
  const subId = tool.subagent?.subagentSessionId;
  const entry = useSubagentStore((s) => (subId ? s.entries[subId] : undefined));
  const dismissed = useSubagentStore((s) => Boolean(subId && s.dismissedIds[subId]));
  const track = useSubagentStore((s) => s.track);
  const refresh = useSubagentStore((s) => s.refresh);
  const dismiss = useSubagentStore((s) => s.dismiss);
  const pokeParent = useSubagentStore((s) => s.pokeParent);
  const pushToast = useAppStore((s) => s.pushToast);
  const view = resolveSubagentView(tool, entry);
  const [expanded, setExpanded] = useState(true);
  const [localDismissed, setLocalDismissed] = useState(false);
  const [windowState, setWindowState] = useState<{ start: number | null; end: number | null }>({ start: null, end: null });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (subId) track(parentSessionId, subId);
  }, [parentSessionId, subId, track]);

  useEffect(() => {
    if (view.status !== 'running') return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [view.status]);

  const activity = view.activity;
  const items = useMemo(() => activity?.items ?? [], [activity]);
  const win = computeActivityWindow(items.length, windowState);
  const seconds = subagentDurationSec(activity, now, fallbackStartedAt);
  const statusText = t(`subagents.${view.status}`, { sec: seconds });
  const name = subagentDisplayName(tool, t('subagents.adHoc'));
  const title = subagentTaskTitle(tool, activity?.instructions);
  const toolCalls = activity?.toolCallCount ?? 0;

  const stop = async () => {
    if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: <span style={{ whiteSpace: 'pre-wrap' }}>{t('subagents.stopConfirm')}</span>, confirmLabel: t('s24.confirm.actionStop'), danger: true }))) return;
    await window.qoder.subagents.stop(parentSessionId);
    pokeParent(parentSessionId);
  };

  const exportTranscript = () => {
    const md = formatSubagentTranscriptMarkdown(entry, tool);
    void navigator.clipboard?.writeText(md).catch(() => undefined);
    try {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `subagent-${subId || tool.id}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Clipboard copy already succeeded as fallback
    }
    pushToast(t('subagents.exportedToast'), 'success');
  };

  const clearCard = () => {
    if (subId) dismiss(subId);
    else setLocalDismissed(true);
    pushToast(t('subagents.clearedToast'), 'info');
  };

  if (dismissed || localDismissed) return null;

  return (
    <div
      data-testid="subagent-card"
      data-subagent-id={subId ?? ''}
      data-status={view.status}
      data-phase={view.phase}
      data-subagent-color={color}
      data-subagent-gradient={`${color} ${gradientTo}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        paddingLeft: 10,
        borderLeft: '3px solid transparent',
        borderImage: `${subagentGradient({ hex: color, to: gradientTo }, 'to bottom')} 1`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? t('subagents.collapse') : t('subagents.expand')}
          aria-expanded={expanded}
          data-testid="subagent-card-toggle"
          style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1, textAlign: 'left', fontSize: 13 }}
        >
          <span
            aria-hidden
            data-testid="subagent-identity"
            style={{
              width: 18,
              height: 18,
              borderRadius: 9999,
              flexShrink: 0,
              display: 'grid',
              placeItems: 'center',
              background: subagentGradient({ hex: color, to: gradientTo }),
              boxShadow: `0 0 0 1px rgba(255, 255, 255, 0.08) inset`,
            }}
          >
            {view.status === 'running' && <Loader2 size={11} className="qv-spin" style={{ color: 'rgba(16, 17, 14, 0.75)' }} />}
          </span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-primary)', minWidth: 0 }}>
            {name}
            {title ? ` · ${title}` : ''}
          </span>
          <span style={{ flexShrink: 0, whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>
            {'· '}
            <span data-testid="subagent-status-text" style={{ color: view.status === 'failed' ? 'var(--danger-soft)' : 'var(--text-primary)' }}>
              {statusText}
            </span>
          </span>
          {expanded ? <ChevronDown size={13} style={{ flexShrink: 0, color: 'var(--text-muted)' }} /> : <ChevronRight size={13} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />}
        </button>
        {view.status === 'running' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {subId && (
              <button
                type="button"
                className="qv-btn"
                data-testid="subagent-open-window-btn"
                title={t('s26.subagentWindow.openInWindow')}
                aria-label={t('s26.subagentWindow.openInWindow')}
                onClick={() => void window.qoder?.subagents?.openWindow?.(parentSessionId, subId, title || name)}
                style={{ height: 24, padding: '0 7px' }}
              >
                <ExternalLink size={12} />
              </button>
            )}
            <button
              type="button"
              className="qv-btn"
              data-testid="subagent-stop"
              onClick={() => void stop()}
              title={t('subagents.stop')}
              style={{ height: 24, padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--danger-soft)', fontSize: 12, flexShrink: 0 }}
            >
              <Square size={10} fill="currentColor" />
              {t('subagents.stop')}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {subId && (
              <button
                type="button"
                className="qv-btn"
                data-testid="subagent-open-window-btn"
                title={t('s26.subagentWindow.openInWindow')}
                aria-label={t('s26.subagentWindow.openInWindow')}
                onClick={() => void window.qoder?.subagents?.openWindow?.(parentSessionId, subId, title || name)}
                style={{ height: 24, padding: '0 7px' }}
              >
                <ExternalLink size={12} />
              </button>
            )}
            <button
              type="button"
              className="qv-btn"
              data-testid="subagent-export-btn"
              title={t('subagents.exportTranscript')}
              aria-label={t('subagents.exportTranscript')}
              onClick={exportTranscript}
              style={{ height: 24, padding: '0 7px' }}
            >
              <Download size={12} />
            </button>
            <button
              type="button"
              className="qv-btn"
              data-testid="subagent-clear-btn"
              title={t('subagents.clearSubagent')}
              aria-label={t('subagents.clearSubagent')}
              onClick={clearCard}
              style={{ height: 24, padding: '0 7px', color: 'var(--text-muted)' }}
            >
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>

      <div data-testid="subagent-meta" style={{ marginLeft: 26, fontSize: 11.5, color: 'var(--text-faint)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <span>{tool.subagent?.source ? t('subagents.sourceLocal') : t('subagents.adHoc')}</span>
        <span style={{ display: 'inline-flex', gap: 4 }}>
          ·{' '}
          <SubagentModelBadge parentSessionId={parentSessionId} actual={activity?.model} declared={tool.subagent?.model} history={entry?.modelHistory} />
        </span>
        <span data-testid="subagent-tool-count">· {t('subagents.toolCalls', { count: toolCalls })}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          · <StatusIcon status={view.status} /> {t(`subagents.badge${view.status[0].toUpperCase()}${view.status.slice(1)}`)}
        </span>
      </div>

      {expanded && (
        <div
          data-testid="subagent-transcript"
          style={{
            marginLeft: 8,
            paddingLeft: 18,
            borderLeft: `1px solid ${colorWithAlpha(color, 0.35)}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('subagents.processed')}</div>
          {win.hasEarlier && (
            <button
              type="button"
              className="qv-link"
              data-testid="subagent-load-earlier"
              onClick={() => setWindowState({ start: Math.max(0, win.start - 8), end: win.end })}
              style={{ fontSize: 12, color: 'var(--accent)', textAlign: 'left', width: 'fit-content' }}
            >
              {t('subagents.loadEarlier')}
            </button>
          )}
          {view.phase === 'loading' && items.length === 0 && (
            <div data-testid="subagent-loading" style={{ fontSize: 12, color: 'var(--text-faint)' }}>
              {t('subagents.loadingHistory')}
            </div>
          )}
          {items.slice(win.start, win.end).map((item) => (
            <ActivityRow key={item.id} item={item} parentSessionId={parentSessionId} />
          ))}
          {win.hasLater && (
            <button
              type="button"
              data-testid="subagent-load-later"
              onClick={() =>
                setWindowState((s) => {
                  const nextEnd = (s.end ?? items.length) + 8;
                  return nextEnd >= items.length ? { start: s.start, end: null } : { start: s.start, end: nextEnd };
                })
              }
              style={{ fontSize: 12, color: 'var(--accent)', textAlign: 'left', width: 'fit-content' }}
            >
              {t('subagents.loadLater')}
            </button>
          )}
          {view.status === 'running' && view.phase === 'live' && (
            <div data-testid="subagent-working" style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={12} className="qv-spin" /> {t('subagents.working')}
            </div>
          )}
          {view.phase === 'reconnecting' && (
            <div data-testid="subagent-reconnecting" style={{ fontSize: 12, color: 'var(--warning, #c9a227)' }}>
              {t('subagents.reconnecting')}
            </div>
          )}
          {view.phase === 'liveOff' && subId && (
            <div data-testid="subagent-live-off" style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 8, alignItems: 'center' }}>
              {t('subagents.liveOff')}
              <button type="button" data-testid="subagent-refresh" onClick={() => refresh(subId)} style={{ color: 'var(--accent)', fontSize: 12 }}>
                {t('subagents.refresh')}
              </button>
            </div>
          )}
          {view.phase === 'unavailable' && (
            <div data-testid="subagent-unavailable" style={{ fontSize: 12, color: 'var(--text-faint)' }}>
              {t('subagents.unavailable')}
            </div>
          )}
          {view.error && view.status === 'failed' && (
            <div style={{ fontSize: 12, color: 'var(--danger-soft)', whiteSpace: 'pre-wrap' }}>{view.error}</div>
          )}
          <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{t('subagents.engineLimitsNote')}</div>
        </div>
      )}
    </div>
  );
}
