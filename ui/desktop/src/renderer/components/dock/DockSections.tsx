import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Feather, Globe, Plus, Sparkles, Wrench } from 'lucide-react';
import type { TranscriptMessage } from '../../../shared/chat';
import type { McpServerStatus } from '../../../shared/mcp';
import { recapSummaryLines, type TaskRecap } from '../../../shared/recap';
import { formatGoalProgress, type TaskGoal } from '../../../shared/goal';
import { DND_MIME_ARTIFACT_PATH } from '../../../shared/dnd';
import { isPreviewable } from '../../../shared/filePreview';
import { FileMoreButton, FileTypeTile } from '../files/FileCard';
import { EmptyState } from '../ui/EmptyState';
import { fileSurfaceProps, usePreviewStore } from '../../store/previewStore';
import { useAppStore } from '../../store/appStore';
import { useSessionStore } from '../../store/sessionStore';
import {
  collectArtifacts,
  collectFileSources,
  collectToolUsage,
  collectWebPages,
  groupPagesByDomain,
  type TaskFile,
} from './taskInsights';

const rowStyle = {
  minHeight: 26,
  padding: '3px 8px',
  borderRadius: 7,
  background: 'var(--bg-raised)',
  border: '1px solid var(--border-subtle)',
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  fontSize: 11.5,
  color: 'var(--text-secondary)',
  minWidth: 0,
} as const;

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } as const;

export function formatClock(iso: string | number): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

type HeaderProps = {
  title: string;
  count?: number;
  collapsed: boolean;
  onToggle: () => void;
  testId?: string;
  controlsId?: string;
};

export function DockSectionHeader({ title, count, collapsed, onToggle, testId, controlsId }: HeaderProps) {
  return (
    <button
      type="button"
      className="dock-section-header s28-group-title"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-controls={controlsId}
      data-testid={testId}
    >
      {collapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
      <span>{title}</span>
      {count !== undefined && <span className="dock-section-count">({count})</span>}
    </button>
  );
}

type SectionProps = {
  collapsed: boolean;
  onToggle: () => void;
};

// ---------------------------------------------------------------- Recap (A)

export function useTaskRecap(taskId: string | null): TaskRecap | null {
  const [recap, setRecap] = useState<TaskRecap | null>(null);
  useEffect(() => {
    setRecap(null);
    if (!taskId || !window.qoder?.recap) return undefined;
    let alive = true;
    void window.qoder.recap.get(taskId).then((r) => alive && setRecap(r)).catch(() => undefined);
    const off = window.qoder.recap.onUpdated((r) => {
      if (r.sessionId === taskId) setRecap(r);
    });
    return () => {
      alive = false;
      off();
    };
  }, [taskId]);
  return recap;
}

export function GoalDockRow({ goal, onOpen }: { goal: TaskGoal; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="dock-goal-row" data-testid="right-dock-goal" data-status={goal.status} title={goal.text} onClick={onOpen}>
      <span style={{ color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {t('goal.row', { text: goal.text.split('\n')[0] })}
      </span>
      <span data-testid="right-dock-goal-progress" style={{ fontSize: 11, color: goal.status === 'limit_reached' ? 'var(--warn, #e8b04a)' : 'var(--text-faint)' }}>
        {formatGoalProgress(goal)}
        {goal.status === 'limit_reached' ? ` · ${t('goal.limitReached')}` : ''}
      </span>
    </button>
  );
}

export function RecapSection({ recap, goal, collapsed, onToggle }: SectionProps & { recap: TaskRecap; goal?: TaskGoal | null }) {
  const { t } = useTranslation();
  const summary = recapSummaryLines(recap);
  return (
    <section data-testid="right-dock-recap" data-recap-source={recap.source}>
      <DockSectionHeader title={t('dock.recap')} collapsed={collapsed} onToggle={onToggle} controlsId="dock-recap-body" />
      <div id="dock-recap-body" hidden={collapsed}>
        <RecapCard recap={recap} goal={goal} summary={summary} />
      </div>
    </section>
  );
}

export function RecapCard({ recap, goal, summary }: { recap: TaskRecap; goal?: TaskGoal | null; summary: string[] }) {
  const { t } = useTranslation();
  return (
    <div className="recap-card" title={recap.lines.join('\n')}>
      <span data-testid="right-dock-recap-time" style={{ fontSize: 11, color: 'var(--text-faint)', display: 'flex', alignItems: 'center', gap: 5 }}>
        <Feather size={11} style={{ color: 'var(--accent)' }} />
        {t('dock.recapUpdated', { time: formatClock(recap.updatedAt) })}
      </span>
      {goal && (
        <span data-testid="right-dock-recap-goal" style={{ lineHeight: 1.45, color: 'var(--text-primary)' }}>
          {t('goal.row', { text: goal.text.split('\n')[0] })} ({formatGoalProgress(goal)})
        </span>
      )}
      {summary.map((line, i) => (
        <span key={i} data-testid="right-dock-recap-line" style={{ lineHeight: 1.45, color: i === 0 ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
          {line}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Skills & MCP (B)

export function SkillsMcpSection({
  messages,
  skillNames,
  mcpServers,
  collapsed,
  onToggle,
}: SectionProps & { messages: TranscriptMessage[]; skillNames: string[]; mcpServers: McpServerStatus[] }) {
  const { t } = useTranslation();
  const used = useMemo(() => collectToolUsage(messages), [messages]);
  const connected = mcpServers.filter((s) => s.enabled && s.state === 'connected');
  const usedNames = new Set(used.map((u) => `${u.kind}:${u.name.toLowerCase()}`));
  const availableSkills = skillNames.filter((s) => !usedNames.has(`skill:${s.toLowerCase()}`));
  const availableMcp = connected.filter((s) => !usedNames.has(`mcp:${s.name.toLowerCase()}`));
  return (
    <section data-testid="right-dock-skills-mcp">
      <DockSectionHeader title={t('dock.skillsAndMcp')} collapsed={collapsed} onToggle={onToggle} controlsId="dock-skills-body" />
      <div id="dock-skills-body" hidden={collapsed} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {used.length > 0 && (
            <>
              <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>{t('dock.usedInTask')}</div>
              {used.map((u) => (
                <div
                  key={`${u.kind}:${u.name}`}
                  data-testid="right-dock-used-item"
                  data-kind={u.kind}
                  data-name={u.name}
                  data-count={u.count}
                  title={t('dock.lastUsed', { time: formatClock(u.lastUsedAt) })}
                  style={{ ...rowStyle, justifyContent: 'space-between' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    {u.kind === 'skill' ? <Sparkles size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} /> : <Wrench size={11} style={{ color: 'var(--ok)', flexShrink: 0 }} />}
                    <span style={ellipsis}>
                      {u.kind}:{u.name}
                    </span>
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-faint)', flexShrink: 0 }}>
                    ×{u.count} · {formatClock(u.lastUsedAt)}
                  </span>
                </div>
              ))}
            </>
          )}
          {(availableSkills.length > 0 || availableMcp.length > 0) && (
            <AvailableToolsPopover skills={availableSkills} mcp={availableMcp} spaced={used.length > 0} />
          )}
          {used.length === 0 && availableSkills.length === 0 && availableMcp.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('dock.noSkillsOrMcp')}</div>
          )}
      </div>
    </section>
  );
}

/** S25-J: the long "available" list is a counter; the names open in a popover with a filter. */
function AvailableToolsPopover({ skills, mcp, spaced }: { skills: string[]; mcp: McpServerStatus[]; spaced: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
  const q = filter.trim().toLowerCase();
  const shownSkills = q ? skills.filter((s) => s.toLowerCase().includes(q)) : skills;
  const shownMcp = q ? mcp.filter((s) => s.name.toLowerCase().includes(q)) : mcp;
  return (
    <div ref={wrapRef} style={{ position: 'relative', marginTop: spaced ? 4 : 0 }}>
      <button
        type="button"
        className="dock-available-btn"
        data-testid="right-dock-available-btn"
        data-skills={skills.length}
        data-mcp={mcp.length}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <span>{t('dock.available')}</span>
        <span className="dock-available-counts">
          {t('s25.dock.availableCounts', { skills: skills.length, mcp: mcp.length })}
        </span>
      </button>
      {open && (
        <div className="dock-available-pop" role="dialog" aria-label={t('dock.available')} data-testid="right-dock-available-pop">
          <input
            autoFocus
            className="qv-input"
            style={{ height: 26, fontSize: 12, width: '100%' }}
            placeholder={t('s25.dock.filter')}
            aria-label={t('s25.dock.filter')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, overflowY: 'auto', maxHeight: 280 }}>
            {shownSkills.map((sk) => (
              <div key={sk} data-testid="right-dock-available-skill" style={rowStyle}>
                <span style={{ width: 6, height: 6, borderRadius: 9999, background: 'var(--accent)', flexShrink: 0 }} />
                <span style={ellipsis}>skill:{sk}</span>
              </div>
            ))}
            {shownMcp.map((srv) => (
              <div key={srv.name} data-testid="right-dock-available-mcp" style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 9999, background: 'var(--ok)', flexShrink: 0 }} />
                  <span style={ellipsis}>mcp:{srv.name}</span>
                </span>
                <span style={{ fontSize: 10.5, color: 'var(--text-faint)', flexShrink: 0 }}>{srv.tools.length}</span>
              </div>
            ))}
            {shownSkills.length === 0 && shownMcp.length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-faint)', padding: '4px 2px' }}>{t('s25.dock.noMatch')}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Web reading (C)

export function WebReadingSection({ messages, collapsed, onToggle }: SectionProps & { messages: TranscriptMessage[] }) {
  const { t } = useTranslation();
  const pages = useMemo(() => collectWebPages(messages), [messages]);
  const groups = useMemo(() => groupPagesByDomain(pages), [pages]);
  const [closedDomains, setClosedDomains] = useState<Record<string, boolean>>({});
  return (
    <section data-testid="right-dock-web-reading">
      <DockSectionHeader title={t('dock.webReading')} count={pages.length} collapsed={collapsed} onToggle={onToggle} controlsId="dock-web-body" />
      <div id="dock-web-body" hidden={collapsed} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {groups.length === 0 && <EmptyState compact title={t('s28.dock.emptyWeb')} />}
          {groups.map((g) => (
            <div key={g.domain} data-testid="right-dock-web-domain" data-domain={g.domain} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <button
                type="button"
                onClick={() => setClosedDomains((s) => ({ ...s, [g.domain]: !s[g.domain] }))}
                aria-expanded={!closedDomains[g.domain]}
                style={{ ...rowStyle, cursor: 'pointer', textAlign: 'left' }}
              >
                {closedDomains[g.domain] ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                <Globe size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                <span style={{ ...ellipsis, flex: 1 }}>{g.domain}</span>
                <span style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>{g.pages.length}</span>
              </button>
              {!closedDomains[g.domain] &&
                g.pages.map((p) => (
                  <button
                    key={p.url}
                    type="button"
                    data-testid="right-dock-web-page"
                    data-url={p.url}
                    title={p.url}
                    onClick={() => void window.qoder.app.openExternal(p.url)}
                    style={{ marginLeft: 14, fontSize: 11.5, color: 'var(--text-secondary)', textAlign: 'left', ...ellipsis }}
                  >
                    {p.title}
                  </button>
                ))}
            </div>
          ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Source (C) and Artifact (D)

function FileRow({ file, testId, draggableArtifact, icon }: { file: TaskFile; testId: string; draggableArtifact?: boolean; icon: ReactNode }) {
  const { t } = useTranslation();
  const [missing, setMissing] = useState(false);
  const previewable = isPreviewable(file.name);
  return (
    <div className="file-row-wrap">
    <button
      type="button"
      data-testid={testId}
      data-artifact-path={draggableArtifact ? file.path : undefined}
      data-path={file.path}
      data-missing={missing ? 'true' : undefined}
      draggable={draggableArtifact}
      title={missing ? t('dock.fileMissing', { path: file.path }) : `${file.path}\n${previewable ? t('preview.preview') : t('dock.showInFolder')}`}
      onContextMenu={fileSurfaceProps(file.path, file.name).onContextMenu}
      onClick={() => {
        if (previewable) {
          void usePreviewStore.getState().openPreview(file.path).then((ok) => setMissing(!ok));
          return;
        }
        void window.qoder.app.showInFolder(file.path).then((ok) => setMissing(!ok));
      }}
      onDragStart={
        draggableArtifact
          ? (e) => {
              if (e.isTrusted) {
                e.preventDefault();
                window.qoder.dnd?.startFileDrag(file.path);
                return;
              }
              try {
                e.dataTransfer?.setData('text/plain', file.path);
                e.dataTransfer?.setData(DND_MIME_ARTIFACT_PATH, file.path);
              } catch {
                // Synthetic events carry a read-only dataTransfer
              }
            }
          : undefined
      }
      style={{ ...rowStyle, height: 28, fontSize: 12, cursor: draggableArtifact ? 'grab' : 'pointer', textAlign: 'left', opacity: missing ? 0.55 : 1 }}
    >
      {icon}
      <span style={{ ...ellipsis, flex: 1 }}>{file.name}</span>
      <span style={{ fontSize: 10.5, color: 'var(--text-faint)', flexShrink: 0 }}>{formatClock(file.at)}</span>
    </button>
    <FileMoreButton path={file.path} name={file.name} small />
    </div>
  );
}

export function SourcesSection({ messages, cwd, collapsed, onToggle }: SectionProps & { messages: TranscriptMessage[]; cwd?: string }) {
  const { t } = useTranslation();
  const files = useMemo(() => collectFileSources(messages, cwd), [messages, cwd]);
  return (
    <section data-testid="right-dock-sources">
      <DockSectionHeader title={t('dock.source')} count={files.length} collapsed={collapsed} onToggle={onToggle} controlsId="dock-sources-body" />
      <div id="dock-sources-body" hidden={collapsed} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {files.length === 0 ? (
          <EmptyState compact title={t('s28.dock.emptySources')} />
        ) : (
          files.map((f) => (
            <FileRow
              key={f.path}
              file={f}
              testId="right-dock-source-item"
              icon={<FileTypeTile name={f.name} size={20} />}
            />
          ))
        )}
      </div>
    </section>
  );
}

export function ArtifactsSection({
  messages,
  cwd,
  taskId,
  collapsed,
  onToggle,
}: SectionProps & { messages: TranscriptMessage[]; cwd?: string; taskId?: string | null }) {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const appendLocalArtifactCard = useSessionStore((s) => s.appendLocalArtifactCard);
  const [adding, setAdding] = useState(false);
  const files = useMemo(() => collectArtifacts(messages, cwd), [messages, cwd]);

  const handleAdd = async () => {
    if (!taskId || adding) return;
    setAdding(true);
    try {
      const res = await window.qoder.artifacts.add(taskId);
      if (!res.ok) {
        if (!res.canceled) pushToast(res.error || t('s22d.artifactPlus.notFile'), 'error');
        return;
      }
      if (!res.path || !res.name) return;
      const normalized = res.path.replace(/\\/g, '/').toLowerCase();
      if (files.some((f) => f.path.replace(/\\/g, '/').toLowerCase() === normalized)) {
        pushToast(t('s22d.artifactPlus.exists', { name: res.name }), 'info');
        return;
      }
      appendLocalArtifactCard(taskId, {
        type: 'artifact',
        artifactKind: 'manual-file',
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        path: res.path,
        name: res.name,
        size: res.size,
        createdAt: new Date().toISOString(),
      });
      pushToast(t('s22d.artifactPlus.added', { name: res.name }), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setAdding(false);
    }
  };

  return (
    <section data-testid="right-dock-artifacts">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 4 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <DockSectionHeader title={t('dock.artifact')} count={files.length || undefined} collapsed={collapsed} onToggle={onToggle} controlsId="dock-artifacts-body" />
        </div>
        {taskId && (
          <button
            type="button"
            className="right-dock-icon-btn"
            data-testid="artifact-add-btn"
            title={t('s22d.artifactPlus.buttonTitle')}
            aria-label={t('s22d.artifactPlus.buttonTitle')}
            disabled={adding}
            onClick={() => void handleAdd()}
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-muted)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-raised)',
              flex: 'none',
            }}
          >
            <Plus size={13} />
          </button>
        )}
      </div>
      <div id="dock-artifacts-body" hidden={collapsed}>
        {files.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-faint)', paddingLeft: 2 }} data-testid="artifacts-empty">
            {t('dock.noArtifacts')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {files.map((f) => (
              <FileRow key={f.path} file={f} testId="right-dock-artifact-item" draggableArtifact icon={<FileTypeTile name={f.name} size={20} />} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
