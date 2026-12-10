import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Terminal,
  ArrowUpRight,
  CircleX,
  Wrench,
  FileText,
  X,
} from 'lucide-react';
import type { McpServerStatus } from '../../shared/mcp';
import type { FeedSectionKey } from '../../shared/settings';
import { DND_MIME_ARTIFACT_PATH } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { resolveSubagentView, subagentDurationSec, useSubagentStore } from '../store/subagentStore';
import { collectSubagentTools } from './transcript/subagentGrouping';
import { pickSubagentColor, subagentColorsForMessages, type SubagentColor } from './transcript/subagentColors';
import { subagentDisplayName, subagentTaskTitle } from './transcript/SubagentCard';

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

export const RightDock: React.FC = () => {
  const { t } = useTranslation();
  const rightDockOpen = useAppStore((s) => s.rightDockOpen);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const expandedProcessId = useAppStore((s) => s.rightDockExpandedProcessId);
  const setExpandedProcessId = useAppStore((s) => s.setRightDockExpandedProcessId);
  const setOpenModal = useAppStore((s) => s.setOpenModal);

  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const backgroundProcesses = useSessionStore((s) => s.backgroundProcesses);
  const killBackgroundProcess = useSessionStore((s) => s.killBackgroundProcess);
  const artifacts = useSessionStore((s) => s.artifacts);
  const sources = useSessionStore((s) => s.sources);
  const todosByTask = useSessionStore((s) => s.todosByTask);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const activeCwd = workspaces.find((w) => w.id === activeWorkspaceId)?.path;
  const activeTodos = activeTaskId ? todosByTask[activeTaskId] ?? [] : [];
  const activeMessages = useSessionStore(
    (s) => s.tasks.find((task) => task.id === activeTaskId)?.messages,
  );
  const subagentEntries = useSubagentStore((s) => s.entries);
  const subagentTools = activeMessages ? collectSubagentTools(activeMessages) : [];
  const subagentColors = activeMessages ? subagentColorsForMessages(activeMessages) : new Map<string, SubagentColor>();

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [skillNames, setSkillNames] = useState<string[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerStatus[]>([]);
  const taskRuntime = useSettingsStore((s) => s.settings.taskRuntime);

  useEffect(() => {
    if (window.qoder?.knowledge) {
      void window.qoder.knowledge
        .listSkills(activeCwd)
        .then((list) => setSkillNames(list.filter((s) => s.enabled).map((s) => s.name)))
        .catch(() => undefined);
    }
    if (window.qoder?.mcp) {
      void window.qoder.mcp
        .list(activeCwd)
        .then((list) => setMcpServers(list))
        .catch(() => undefined);
      return window.qoder.mcp.onStatusChanged((list) => setMcpServers(list));
    }
    return undefined;
  }, [activeCwd, activeTaskId]);
  const taskProcesses = activeTaskId ? backgroundProcesses.filter((p) => p.sessionId === activeTaskId) : [];
  const now = useNow(
    taskProcesses.some((p) => p.status === 'running') ||
      subagentTools.some(({ tool }) => {
        const id = tool.subagent?.subagentSessionId;
        return resolveSubagentView(tool, id ? subagentEntries[id] : undefined).status === 'running';
      }),
  );

  if (!rightDockOpen || windowWidth < 1400 || taskRuntime.taskMonitor.mode === 'off') {
    return null;
  }

  const isSectionVisible = (key: FeedSectionKey): boolean =>
    taskRuntime.feed?.[key]?.visibility !== 'hidden';

  const toggleSection = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandedProcess = taskProcesses.find((p) => p.id === expandedProcessId);
  const durationOf = (p: (typeof backgroundProcesses)[number]) =>
    formatDuration(p.durationMs ?? Math.max(0, now - new Date(p.startedAt).getTime()));
  const statusLabel = (status: (typeof backgroundProcesses)[number]['status']) =>
    status === 'failed'
      ? t('dock.failedBadge')
      : status === 'running'
        ? t('dock.runningBadge')
        : status === 'cancelled'
          ? t('dock.cancelledBadge')
          : t('dock.exitedBadge');
  const stopProcess = (id: string, command: string) => {
    if (!window.confirm(t('dock.stopConfirm', { command }))) return;
    killBackgroundProcess(id);
  };

  if (expandedProcess) {
    return (
      <aside
        style={{
          width: 360,
          borderLeft: '1px solid var(--border-subtle)',
          background: 'var(--bg-container)',
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            height: 44,
            padding: '0 14px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600 }}>{t('dock.backgroundProcesses')}</span>
          <button
            type="button"
            className="titlebar-icon-btn"
            aria-label="Close process logs"
            onClick={() => setExpandedProcessId(null)}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {expandedProcess.command}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>{expandedProcess.toolName}</span>
                <span data-testid="process-detail-duration">{durationOf(expandedProcess)}</span>
                <span
                  data-testid="process-detail-status"
                  style={{
                    color:
                      expandedProcess.status === 'failed'
                        ? 'var(--danger-soft)'
                        : expandedProcess.status === 'running'
                          ? 'var(--ok)'
                          : 'var(--text-secondary)',
                  }}
                >
                  {statusLabel(expandedProcess.status)}
                </span>
              </div>
            </div>
            {expandedProcess.status === 'running' && (
              <button
                type="button"
                className="qv-btn"
                style={{ color: 'var(--danger-soft)', height: 26 }}
                data-testid="process-detail-stop"
                onClick={() => stopProcess(expandedProcess.id, expandedProcess.command)}
              >
                {t('dock.killProcess')}
              </button>
            )}
          </div>

          <pre
            className="selectable-text"
            style={{
              flex: 1,
              margin: 0,
              padding: 12,
              borderRadius: 8,
              background: 'var(--bg-code)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--text-secondary)',
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {expandedProcess.output || t('dock.noOutput')}
          </pre>
        </div>
      </aside>
    );
  }

  return (
    <aside
      data-testid="right-dock"
      data-monitor-mode={taskRuntime.taskMonitor.mode}
      style={{
        width: 234,
        boxShadow:
          taskRuntime.taskMonitor.mode === 'floating' ? '-8px 0 24px rgba(0, 0, 0, 0.28)' : undefined,
        padding: '10px 16px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        overflowY: 'auto',
        flexShrink: 0,
      }}
    >
      {/* Background processes */}
      {isSectionVisible('backgroundProcesses') && (
      <section>
        <button
          type="button"
          onClick={() => toggleSection('processes')}
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 6 }}
        >
          <span>{t('dock.backgroundProcesses')}</span>
        </button>
        {!collapsed.processes && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {taskProcesses.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('dock.noProcesses')}</div>
            ) : (
              taskProcesses.map((proc) => (
                <div
                  key={proc.id}
                  data-testid="process-item"
                  data-process-id={proc.id}
                  data-status={proc.status}
                  title={`${proc.command}\n${statusLabel(proc.status)} · ${durationOf(proc)}`}
                  onClick={() => setExpandedProcessId(proc.id)}
                  style={{
                    height: 30,
                    padding: '0 8px',
                    borderRadius: 8,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <Terminal size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    <span
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {proc.command}
                    </span>
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-faint)', flexShrink: 0 }}>{durationOf(proc)}</span>
                  {proc.status === 'running' ? (
                    <button
                      type="button"
                      title={t('dock.killProcess')}
                      aria-label={t('dock.killProcess')}
                      data-testid={`process-stop-${proc.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        stopProcess(proc.id, proc.command);
                      }}
                      style={{ color: 'var(--danger-soft)', display: 'grid', placeItems: 'center', flexShrink: 0 }}
                    >
                      <CircleX size={13} />
                    </button>
                  ) : (
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 9999,
                        background:
                          proc.status === 'failed'
                            ? 'var(--danger)'
                            : proc.status === 'cancelled'
                              ? 'var(--text-faint)'
                              : 'var(--ok)',
                        flexShrink: 0,
                      }}
                    />
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </section>
      )}

      {/* Subagents */}
      {isSectionVisible('subagents') && subagentTools.length > 0 && (
        <section data-testid="right-dock-subagents">
          <button
            type="button"
            onClick={() => toggleSection('subagents')}
            style={{ width: '100%', textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 6 }}
          >
            <span>{t('subagents.section')} ({subagentTools.length})</span>
          </button>
          {!collapsed.subagents && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {subagentTools.map(({ tool, startedAt }) => {
                const id = tool.subagent?.subagentSessionId;
                const view = resolveSubagentView(tool, id ? subagentEntries[id] : undefined);
                const sec = subagentDurationSec(view.activity, now, startedAt);
                const identity = pickSubagentColor(subagentColors, tool).hex;
                return (
                  <div
                    key={tool.id}
                    data-testid="right-dock-subagent"
                    data-status={view.status}
                    data-subagent-color={identity}
                    title={subagentTaskTitle(tool, view.activity?.instructions)}
                    style={{
                      padding: '5px 8px',
                      borderRadius: 8,
                      background: 'var(--bg-raised)',
                      border: '1px solid var(--border-subtle)',
                      borderLeft: `2px solid ${identity}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      minWidth: 0,
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span
                        data-testid="right-dock-subagent-identity"
                        aria-hidden
                        style={{ width: 8, height: 8, borderRadius: 9999, flexShrink: 0, background: identity }}
                      />
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {subagentTaskTitle(tool, view.activity?.instructions) || subagentDisplayName(tool, t('subagents.adHoc'))}
                      </span>
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-faint)', paddingLeft: 14, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span
                        aria-hidden
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 9999,
                          flexShrink: 0,
                          background:
                            view.status === 'running'
                              ? 'var(--accent)'
                              : view.status === 'completed'
                                ? 'var(--ok)'
                                : view.status === 'failed'
                                  ? 'var(--danger)'
                                  : 'var(--text-faint)',
                        }}
                      />
                      {t(`subagents.${view.status}`, { sec })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Plan / Todos */}
      {isSectionVisible('plan') && activeTodos.length > 0 && (
        <section data-testid="right-dock-todo-panel">
          <button
            type="button"
            onClick={() => toggleSection('todos')}
            style={{ width: '100%', textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 6 }}
          >
            <span>{t('dock.planTitle')} ({activeTodos.filter((x) => x.status === 'completed').length}/{activeTodos.length})</span>
          </button>
          {!collapsed.todos && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {activeTodos.map((item) => (
                <div
                  key={item.id}
                  style={{
                    fontSize: 12,
                    padding: '4px 8px',
                    borderRadius: 7,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    color: item.status === 'completed' ? 'var(--text-muted)' : 'var(--text-secondary)',
                    textDecoration: item.status === 'completed' ? 'line-through' : 'none',
                  }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 9999,
                      background:
                        item.status === 'completed'
                          ? 'var(--ok)'
                          : item.status === 'in_progress'
                            ? 'var(--accent)'
                            : 'var(--text-faint)',
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.content}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Skills & MCP */}
      {isSectionVisible('skillsAndMcp') && (
      <section>
        <button
          type="button"
          onClick={() => toggleSection('skills')}
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 6 }}
        >
          <span>{t('dock.skillsAndMcp')}</span>
        </button>
        {!collapsed.skills && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div
              style={{
                height: 28,
                padding: '0 8px',
                borderRadius: 7,
                background: 'var(--bg-raised)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 12,
                color: 'var(--text-muted)',
              }}
            >
              <Wrench size={12} />
              <span>local-workspace:fs</span>
            </div>
            {skillNames.map((sk) => (
              <div
                key={sk}
                style={{
                  height: 26,
                  padding: '0 8px',
                  borderRadius: 7,
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <span style={{ width: 6, height: 6, borderRadius: 9999, background: 'var(--accent)', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>skill:{sk}</span>
              </div>
            ))}
            {mcpServers
              .filter((s) => s.enabled && s.state === 'connected')
              .map((srv) => (
                <div
                  key={srv.name}
                  style={{
                    height: 26,
                    padding: '0 8px',
                    borderRadius: 7,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <span style={{ width: 6, height: 6, borderRadius: 9999, background: 'var(--ok)', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      mcp:{srv.name}
                    </span>
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-faint)', flexShrink: 0 }}>{srv.tools.length}</span>
                </div>
              ))}
          </div>
        )}
      </section>
      )}

      {/* Artifact */}
      {isSectionVisible('artifacts') && (
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <button
            type="button"
            onClick={() => toggleSection('artifact')}
            style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}
          >
            {t('dock.artifact')}
          </button>
        </div>
        {!collapsed.artifact && artifacts.length === 0 && (
          <div style={{ fontSize: 12, color: 'var(--text-faint)', paddingLeft: 2 }}>
            {t('dock.noArtifacts')}
          </div>
        )}
        {!collapsed.artifact && artifacts.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {artifacts.map((art) => (
              <div
                key={art.id}
                data-testid="right-dock-artifact-item"
                data-artifact-path={art.path}
                draggable
                title={`${art.path} (drag to Explorer)`}
                onDragStart={(e) => {
                  if (e.isTrusted) {
                    e.preventDefault();
                    window.qoder.dnd?.startFileDrag(art.path);
                    return;
                  }
                  if (e.dataTransfer) {
                    try {
                      e.dataTransfer.setData('text/plain', art.path);
                      e.dataTransfer.setData(DND_MIME_ARTIFACT_PATH, art.path);
                    } catch {
                      // Ignore synthetic read-only dataTransfer errors
                    }
                  }
                }}
                style={{
                  height: 28,
                  padding: '0 8px',
                  borderRadius: 7,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                  cursor: 'grab',
                }}
              >
                <FileText size={12} style={{ color: 'var(--accent)' }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {art.title}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Source */}
      {isSectionVisible('sources') && (
      <section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <button
            type="button"
            onClick={() => toggleSection('source')}
            style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}
          >
            {t('dock.source')}
          </button>
        </div>
        {!collapsed.source && (
          <div style={{ fontSize: 12, color: 'var(--text-faint)', paddingLeft: 2 }}>
            {sources.length === 0 ? t('dock.noSourceData') : `${sources.length} sources`}
          </div>
        )}
      </section>
      )}

      {/* Quick Notes */}
      {isSectionVisible('quickNotes') && (
        <section data-testid="right-dock-quick-notes">
          <button
            type="button"
            onClick={() => setOpenModal('quickNotes')}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 12,
              fontWeight: 500,
              color: 'var(--text-muted)',
            }}
          >
            <span>{t('dock.quickNotes')}</span>
            <ArrowUpRight size={14} style={{ color: 'var(--text-muted)' }} />
          </button>
        </section>
      )}
    </aside>
  );
};
