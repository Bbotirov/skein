import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Terminal,
  Plus,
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

export const RightDock: React.FC = () => {
  const { t } = useTranslation();
  const rightDockOpen = useAppStore((s) => s.rightDockOpen);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const expandedProcessId = useAppStore((s) => s.rightDockExpandedProcessId);
  const setExpandedProcessId = useAppStore((s) => s.setRightDockExpandedProcessId);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);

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

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [skillNames, setSkillNames] = useState<string[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerStatus[]>([]);
  const taskRuntime = useSettingsStore((s) => s.settings.taskRuntime);
  const quickNoteExperiment = useSettingsStore((s) => s.settings.experiments.quickNote);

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

  if (!rightDockOpen || windowWidth < 1400 || taskRuntime.taskMonitor.mode === 'off') {
    return null;
  }

  const isSectionVisible = (key: FeedSectionKey): boolean =>
    taskRuntime.feed?.[key]?.visibility !== 'hidden';

  const toggleSection = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandedProcess = backgroundProcesses.find((p) => p.id === expandedProcessId);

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
                <span>{t('dock.pidLabel', { pid: expandedProcess.pid })}</span>
                <span
                  style={{
                    color:
                      expandedProcess.status === 'failed'
                        ? 'var(--danger-soft)'
                        : expandedProcess.status === 'running'
                          ? 'var(--ok)'
                          : 'var(--text-secondary)',
                  }}
                >
                  {expandedProcess.status === 'failed'
                    ? t('dock.failedBadge')
                    : expandedProcess.status === 'running'
                      ? t('dock.runningBadge')
                      : t('dock.exitedBadge')}
                </span>
              </div>
            </div>
            {expandedProcess.status === 'running' && (
              <button
                type="button"
                className="qv-btn"
                style={{ color: 'var(--danger-soft)', height: 26 }}
                onClick={() => killBackgroundProcess(expandedProcess.id)}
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
            {expandedProcess.output}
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
            {backgroundProcesses.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{t('dock.noProcesses')}</div>
            ) : (
              backgroundProcesses.map((proc) => (
                <div
                  key={proc.id}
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
                  {proc.status === 'running' ? (
                    <button
                      type="button"
                      title={t('dock.killProcess')}
                      onClick={(e) => {
                        e.stopPropagation();
                        killBackgroundProcess(proc.id);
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
                        background: proc.status === 'failed' ? 'var(--danger)' : 'var(--ok)',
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
          <button
            type="button"
            aria-label="Add artifact"
            onClick={() => pushToast('Artifact viewer ready in S5+')}
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={14} />
          </button>
        </div>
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
          <button
            type="button"
            aria-label="Add source"
            onClick={() => pushToast('Add workspace source file')}
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus size={14} />
          </button>
        </div>
        {!collapsed.source && (
          <div style={{ fontSize: 12, color: 'var(--text-faint)', paddingLeft: 2 }}>
            {sources.length === 0 ? t('dock.noSourceData') : `${sources.length} sources`}
          </div>
        )}
      </section>
      )}

      {/* Knowledge */}
      {isSectionVisible('knowledge') && (
      <section>
        <button
          type="button"
          onClick={() => toggleSection('knowledge')}
          style={{ width: '100%', textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginBottom: 4 }}
        >
          {t('dock.knowledge')}
        </button>
      </section>
      )}

      {/* Quick Notes */}
      {isSectionVisible('quickNotes') && quickNoteExperiment && (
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
