import i18n from './i18n';
import { Toasts } from './components/ui/Toasts';
import { ConfirmDialogHost } from './components/ui/ConfirmDialog';
import React, { useEffect, useRef } from 'react';
import { useAppStore, type ModalId, type SettingsPageId } from './store/appStore';
import { useSettingsStore } from './store/settingsStore';
import { useSessionStore } from './store/sessionStore';
import type { TranscriptMessage } from '../shared/chat';
import { useGoalStore } from './store/goalStore';
import { useChangesStore } from './store/changesStore';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useAttentionSync } from './hooks/useAttentionBadge';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { HelpButton } from './components/HelpButton';
import { CoreModals } from './components/modals/CoreModals';
import { SitesModal } from './components/SitesModal';
import { RadialQuickMenu } from './components/RadialQuickMenu';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsHelpModal } from './components/ShortcutsHelpModal';
import { GlobalSearch } from './components/GlobalSearch';
import { CheckpointsModal } from './components/modals/CheckpointsModal';
import { AskUserModal } from './components/modals/AskUserModal';
import { NewTaskView } from './views/NewTaskView';
import { ChatView } from './views/ChatView';
import { AutomationsView } from './views/AutomationsView';
import { RepoWikiView } from './views/RepoWikiView';
import {
  ExtensionsView,
  MyAttentionView,
} from './views/SecondaryViews';
import { SettingsLayout } from './settings/SettingsLayout';
import { WorkspaceToolsButtons } from './components/WorkspaceToolsButtons';
import { WorkspaceFilesPanel } from './components/WorkspaceFilesPanel';
import { TerminalPanel } from './components/TerminalPanel';
import { createDeltaCoalescer } from '../shared/deltaCoalescer';
import { FileContextMenu } from './components/FileContextMenu';
import { PreviewModal, PreviewPanel } from './components/dock/PreviewPanel';
import { AttachmentLightbox } from './components/media/AttachmentLightbox';
import { PluginAppModal } from './components/mcpApps/PluginAppModal';
import { DockSurfaceSlot } from './components/RightDock';
import { usePreviewStore } from './store/previewStore';
import { useBrowserStore } from './store/browserStore';
import { subscribeRecordReplay } from './store/recordReplayStore';
import { RecordControlsBar } from './components/RecordControlsBar';
import { useFilesPanelKey, useWorkspaceCwd } from './hooks/useWorkspaceContext';

export const App: React.FC = () => {
  const initSettings = useSettingsStore((s) => s.init);
  const activeView = useAppStore((s) => s.activeView);
  const previewOpen = usePreviewStore((s) => s.open);
  const browserOpen = useBrowserStore((s) => s.open);
  const previewModal = useSettingsStore((s) => s.settings.taskRuntime.defaultArtifactLocation === 'modal');
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const history = useAppStore((s) => s.history);
  const historyIndex = useAppStore((s) => s.historyIndex);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const toggleLeftSidebar = useAppStore((s) => s.toggleLeftSidebar);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const setWindowWidth = useAppStore((s) => s.setWindowWidth);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const pushToast = useAppStore((s) => s.pushToast);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const applyStreamEvent = useSessionStore((s) => s.applyStreamEvent);
  const setPendingApproval = useSessionStore((s) => s.setPendingApproval);
  const setPendingAskUser = useSessionStore((s) => s.setPendingAskUser);
  const setProcessesSnapshot = useSessionStore((s) => s.setProcessesSnapshot);
  const setSessionTodos = useSessionStore((s) => s.setSessionTodos);
  const enqueueComposerAttachment = useSessionStore((s) => s.enqueueComposerAttachment);

  const filesKey = useFilesPanelKey();
  const workspaceCwd = useWorkspaceCwd();
  const filesPanelOpen = useAppStore((s) => Boolean(s.filesPanelByTask[filesKey]));
  const setFilesPanelOpen = useAppStore((s) => s.setFilesPanelOpen);

  useGlobalShortcuts();
  useAttentionSync();

  // S25 parity: taskRuntime.taskMonitor.defaultVisibility decides whether the right dock starts open.
  const monitorStartApplied = useRef(false);
  useEffect(() => {
    if (!settingsLoaded || monitorStartApplied.current) return;
    monitorStartApplied.current = true;
    if (useSettingsStore.getState().settings.taskRuntime.taskMonitor.defaultVisibility === 'hidden') {
      useAppStore.getState().setRightDockOpen(false);
    }
  }, [settingsLoaded]);

  useEffect(() => {
    if (!window.qoder?.app?.isE2E) return;
    let savedSidebarSnapshot: {
      tasks: ReturnType<typeof useSessionStore.getState>['tasks'];
      activeTaskId: string | null;
      pendingApprovals: ReturnType<typeof useSessionStore.getState>['pendingApprovals'];
      pendingAskUser: ReturnType<typeof useSessionStore.getState>['pendingAskUser'];
    } | null = null;
    let savedLoadingSnapshot: {
      tasks: ReturnType<typeof useSessionStore.getState>['tasks'];
      activeTaskId: string | null;
      hydrated: boolean;
      activeView: ReturnType<typeof useAppStore.getState>['activeView'];
      bootSlow: boolean;
    } | null = null;
    (window as unknown as { __skeinTest?: unknown }).__skeinTest = {
      seedMessages: (taskId: string, messages: TranscriptMessage[]) => useSessionStore.getState().seedMessagesForTest(taskId, messages),
      seedDailyCounts: (counts: Record<string, number>) => useSessionStore.setState({ dailyCounts: counts }),
      seedQuietShell: () =>
        useSessionStore.setState((s) => ({
          backgroundProcesses: [],
          pendingApprovals: {},
          todosByTask: {},
          tasks: s.tasks.map((task) => ({ ...task, status: 'idle', unread: false })),
        })),
      seedVisualReference: (taskId?: string | null) => {
        const sid = taskId ?? useSessionStore.getState().activeTaskId;
        if (!sid) return;
        const now = Date.now();
        const messages: TranscriptMessage[] = [
          {
            id: 's28-ref-u1',
            role: 'user',
            blocks: [{ type: 'text', text: 'Review the session sidebar and make the active task state calmer.' }],
            timestamp: new Date(now - 120000).toISOString(),
            status: 'done',
          },
          {
            id: 's28-ref-a1',
            role: 'assistant',
            blocks: [
              {
                type: 'text',
                text: 'I reviewed the sidebar and the task header.\n\n- Group active work first\n- Keep one running indicator\n- Move secondary actions into the overflow menu',
              },
            ],
            timestamp: new Date(now - 80000).toISOString(),
            status: 'done',
          },
          {
            id: 's28-ref-u2',
            role: 'user',
            blocks: [{ type: 'text', text: 'Go ahead and implement the task grouping.' }],
            timestamp: new Date(now - 30000).toISOString(),
            status: 'done',
          },
          {
            id: 's28-ref-a2',
            role: 'assistant',
            blocks: [
              { type: 'thinking', phrase: 'Thinking', text: 'Planning the sidebar grouping and the shared Attention slot.', active: true },
              { type: 'text', text: 'I started with the sidebar structure and the shared **Attention** tray above the composer. The running task stays visible without adding another competing banner.' },
            ],
            timestamp: new Date(now - 5000).toISOString(),
            status: 'streaming',
          },
        ];
        useSessionStore.setState((s) => ({
          activeTaskId: sid,
          tasks: s.tasks.map((task) =>
            task.id === sid
              ? {
                  ...task,
                  title: 'Refactor session sidebar',
                  status: 'running',
                  loaded: true,
                  modelId: 'e2e-mock::e2e-mock-model',
                  effort: 'medium',
                  contextPercent: 38,
                  updatedAt: new Date(now).toISOString(),
                  messages,
                }
              : task,
          ),
          todosByTask: {
            ...s.todosByTask,
            [sid]: [
              { id: 's28-t1', content: 'Audit sidebar task rows', status: 'completed' },
              { id: 's28-t2', content: 'Group active tasks and add the Attention slot', status: 'in_progress' },
            ],
          },
          planByTask: {
            ...s.planByTask,
            [sid]: { status: 'drafting', text: '', blockedTools: [], updatedAt: new Date(now).toISOString() },
          },
          pendingApprovals: {
            ...s.pendingApprovals,
            [sid]: {
              approvalId: 's28-ref-approval',
              sessionId: sid,
              runId: 's28-ref-run',
              toolName: 'shell',
              summary: 'npm test -- --run',
              riskLevel: 'normal',
              reason: 'Run the workspace test suite',
              input: { command: 'npm test -- --run' },
              preview: 'npm test -- --run',
              createdAt: new Date(now).toISOString(),
            },
          },
          backgroundProcesses: [
            {
              id: 'bg-s28-ref',
              sessionId: sid,
              toolCallId: 'call-s28-ref',
              toolName: 'shell',
              command: 'npm run dev',
              cwd: '',
              pid: 4242,
              status: 'running',
              exitCode: null,
              output: '',
              startedAt: new Date(now - 4000).toISOString(),
              kind: 'background',
            },
          ],
        }));
        useChangesStore.setState((cs) => ({
          byTask: {
            ...cs.byTask,
            [sid]: {
              changes: {
                sessionId: sid,
                baseCheckpointId: null,
                baseLabel: null,
                files: [
                  { path: 'src/session/Sidebar.tsx', status: 'modified', additions: 18, deletions: 6, binary: false, large: false, mtimeMs: now },
                  { path: 'src/session/taskGrouping.ts', status: 'added', additions: 42, deletions: 0, binary: false, large: false, mtimeMs: now - 1000 },
                ],
              },
              reviewed: [],
              open: false,
              selected: null,
              diff: null,
              busy: false,
              error: null,
            },
          },
        }));
      },
      addWorkspace: (ws: { name: string; path: string; icon: string; color: string; indexed: boolean }) =>
        useSessionStore.getState().addWorkspace(ws),
      setActiveWorkspaceId: (id: string | null) => useSessionStore.getState().setActiveWorkspaceId(id),
      setActiveTaskId: (id: string | null) => {
        useSessionStore.getState().setActiveTaskId(id);
        if (id) useAppStore.getState().navigate('chat', { taskId: id });
      },
      getTasks: () =>
        useSessionStore.getState().tasks.map((t) => ({
          id: t.id,
          title: t.title,
          cwd: t.cwd,
          archived: t.archived,
          isSideTask: Boolean(t.isSideTask),
          sideTask: Boolean(t.sideTask),
          sideClosed: Boolean(t.sideClosed),
          sideContext: t.sideContext ?? null,
          parentSessionId: t.parentSessionId ?? null,
          permissionMode: t.permissionMode ?? null,
          fileAccess: t.fileAccess ?? 'workspace',
          worktreeId: t.worktreeId ?? null,
          worktreeBranch: t.worktreeBranch ?? null,
          worktreeRepoPath: t.worktreeRepoPath ?? null,
          status: t.status,
          loaded: Boolean(t.loaded),
          messages: t.messages.length,
        })),
      getActiveTaskId: () => useSessionStore.getState().activeTaskId,
      openModal: (id: ModalId) => useAppStore.getState().setOpenModal(id),
      taskStatus: (taskId: string) => useSessionStore.getState().tasks.find((t) => t.id === taskId)?.status ?? null,
      taskDebug: (taskId: string) => {
        const st = useSessionStore.getState();
        const t = st.tasks.find((x) => x.id === taskId);
        return { active: st.activeTaskId, known: Boolean(t), status: t?.status, loaded: t?.loaded, messages: t?.messages.length, tasks: st.tasks.length };
      },
      seedSidebarStates: (opts?: { includeAskModal?: boolean }) => {
        const st = useSessionStore.getState();
        if (!savedSidebarSnapshot) {
          savedSidebarSnapshot = {
            tasks: st.tasks,
            activeTaskId: st.activeTaskId,
            pendingApprovals: st.pendingApprovals,
            pendingAskUser: st.pendingAskUser,
          };
        }
        const baseTs = Date.now() + 3600_000;
        const seeded: ReturnType<typeof useSessionStore.getState>['tasks'] = [
          {
            id: 's212-st-question',
            title: 'Ask user clarification prompt',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date(baseTs).toISOString(),
            pinned: false,
            unread: false,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium',
            contextWindow: 128000,
            contextPercent: 10,
            status: 'waiting',
            messages: [],
            loaded: true,
            queuedPrompts: [],
          },
          {
            id: 's212-st-approval',
            title: 'Approve dangerous shell command',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date(baseTs - 1000).toISOString(),
            pinned: false,
            unread: false,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium',
            contextWindow: 128000,
            contextPercent: 10,
            status: 'waiting',
            messages: [],
            loaded: true,
            queuedPrompts: [],
          },
          {
            id: 's212-st-running',
            title: 'Build bundle in background',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date(baseTs - 2000).toISOString(),
            pinned: false,
            unread: false,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium',
            contextWindow: 128000,
            contextPercent: 10,
            status: 'running',
            messages: [],
            loaded: true,
            queuedPrompts: [],
          },
          {
            id: 's212-st-error',
            title: 'Deploy migration check failed',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date(baseTs - 3000).toISOString(),
            pinned: false,
            unread: false,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium',
            contextWindow: 128000,
            contextPercent: 10,
            status: 'failed',
            messages: [],
            loaded: true,
            queuedPrompts: [],
          },
          {
            id: 's212-st-unread',
            title: 'Completed refactor review ready',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date(baseTs - 4000).toISOString(),
            pinned: false,
            unread: true,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium',
            contextWindow: 128000,
            contextPercent: 10,
            status: 'idle',
            messages: [],
            loaded: true,
            queuedPrompts: [],
          },
          {
            id: 's212-st-idle',
            title: 'Quiet reference notes task',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date(baseTs - 5000).toISOString(),
            pinned: false,
            unread: false,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium',
            contextWindow: 128000,
            contextPercent: 10,
            status: 'idle',
            messages: [],
            loaded: true,
            queuedPrompts: [],
          },
        ];
        const filteredExisting = savedSidebarSnapshot.tasks.filter((x) => !x.id.startsWith('s212-st-'));
        useSessionStore.setState({
          tasks: [...seeded, ...filteredExisting],
          pendingApprovals: {
            ...savedSidebarSnapshot.pendingApprovals,
            's212-st-approval': {
              approvalId: 's212-appr-1',
              sessionId: 's212-st-approval',
              runId: 's212-run-1',
              toolName: 'bash',
              summary: 'rm -rf dist',
              riskLevel: 'dangerous',
              reason: 'Requires confirmation before deleting directory',
              input: { command: 'rm -rf dist' },
              createdAt: new Date(baseTs - 1000).toISOString(),
            },
          },
          pendingAskUser:
            opts?.includeAskModal === false
              ? null
              : {
                  requestId: 's212-ask-1',
                  sessionId: 's212-st-question',
                  question: 'Proceed with release packaging?',
                  options: [{ label: 'Continue' }],
                  allowCustom: false,
                },
        });
      },
      clearSidebarStates: () => {
        if (!savedSidebarSnapshot) return;
        useSessionStore.setState(savedSidebarSnapshot);
        savedSidebarSnapshot = null;
      },
      setLoadingPreviewForTest: (
        opts: { sidebarLoading?: boolean; chatLoading?: boolean; bootSlow?: boolean } | null,
      ) => {
        if (!opts) {
          if (!savedLoadingSnapshot) return;
          useSessionStore.setState({
            tasks: savedLoadingSnapshot.tasks,
            activeTaskId: savedLoadingSnapshot.activeTaskId,
            hydrated: savedLoadingSnapshot.hydrated,
          });
          useAppStore.getState().setBootSlow(savedLoadingSnapshot.bootSlow);
          useAppStore.getState().navigate(savedLoadingSnapshot.activeView, {
            taskId: savedLoadingSnapshot.activeTaskId,
          });
          savedLoadingSnapshot = null;
          return;
        }
        const sess = useSessionStore.getState();
        const appSt = useAppStore.getState();
        if (!savedLoadingSnapshot) {
          savedLoadingSnapshot = {
            tasks: sess.tasks,
            activeTaskId: sess.activeTaskId,
            hydrated: sess.hydrated,
            activeView: appSt.activeView,
            bootSlow: appSt.bootSlow,
          };
        }
        appSt.setBootSlow(Boolean(opts.bootSlow));
        if (opts.sidebarLoading) {
          useSessionStore.setState({ tasks: [], activeTaskId: null, hydrated: false });
          appSt.navigate('chat', { taskId: null });
          return;
        }
        if (opts.chatLoading) {
          const loadingTask = {
            id: 's212-loading-task',
            title: 'Loading session transcript…',
            workspaceId: null,
            cwd: '.',
            updatedAt: new Date().toISOString(),
            pinned: false,
            unread: false,
            archived: false,
            modelId: 'e2e-mock-model',
            effort: 'medium' as const,
            contextWindow: 128000,
            contextPercent: 0,
            status: 'idle' as const,
            messages: [],
            loaded: false,
            queuedPrompts: [],
          };
          useSessionStore.setState({
            tasks: [loadingTask, ...savedLoadingSnapshot.tasks.filter((x) => x.id !== loadingTask.id)],
            activeTaskId: loadingTask.id,
            hydrated: true,
          });
          appSt.navigate('chat', { taskId: loadingTask.id });
        }
      },
    };
  }, []);

  useEffect(() => {
    // S20-H: deltas are applied once per animation frame; other events flush them and apply at once.
    const frameCoalescer = createDeltaCoalescer(
      (ev) => {
        applyStreamEvent(ev);
        if (ev.type === 'done' || ev.type === 'aborted' || ev.type === 'error') {
          void useChangesStore.getState().refresh(ev.sessionId, { newTurn: true });
        }
      },
      (fn) => {
        // A hidden window gets no animation frames: the timer keeps text moving there.
        let done = false;
        const run = () => {
          if (done) return;
          done = true;
          cancelAnimationFrame(raf);
          window.clearTimeout(timer);
          fn();
        };
        const raf = requestAnimationFrame(run);
        const timer = window.setTimeout(run, 100);
        return () => {
          done = true;
          cancelAnimationFrame(raf);
          window.clearTimeout(timer);
        };
      },
    );
    const unsubStream = window.qoder.chat.onStreamEvent((ev) => frameCoalescer.push(ev));
    // S22a-B: the global AppShot shortcut/hook captures in main; the image goes into the composer.
    const unsubAppShot = window.qoder.computerUse?.onAppShotCaptured
      ? window.qoder.computerUse.onAppShotCaptured((payload) => {
          useSessionStore.getState().enqueueComposerAttachment(payload.attachment);
          pushToast(i18n.t('s22a.appshot.capturedToast', { title: payload.window.title || payload.window.app }), 'success');
          const view = useAppStore.getState().activeView;
          if (view !== 'new-task' && view !== 'chat') {
            useSessionStore.getState().setActiveTaskId(null);
            useAppStore.getState().navigate('new-task');
          }
        })
      : undefined;
    const unsubApproval = window.qoder.tools?.onApprovalRequest
      ? window.qoder.tools.onApprovalRequest((req) => setPendingApproval(req))
      : undefined;
    // S24-K: approvals still waiting in the bridge come back after a renderer reload.
    void window.qoder.tools?.pendingApprovals?.().then((list) => {
      for (const req of list) setPendingApproval(req);
    }).catch(() => undefined);
    const unsubAskUser = window.qoder.tools?.onAskUserRequest
      ? window.qoder.tools.onAskUserRequest((req) => setPendingAskUser(req))
      : undefined;
    const unsubProcs = window.qoder.processes?.onUpdate
      ? window.qoder.processes.onUpdate((list) => setProcessesSnapshot(list))
      : undefined;
    const unsubGoal = window.qoder.goal?.onUpdated
      ? window.qoder.goal.onUpdated(({ sessionId, goal }) => useGoalStore.getState().applyUpdate(sessionId, goal))
      : undefined;
    const unsubTodos = window.qoder.todos?.onUpdate
      ? window.qoder.todos.onUpdate(({ sessionId, todos }) => setSessionTodos(sessionId, todos))
      : undefined;
    // S25 supervisor: the engine state reaches every window; the active task reloads after a restart.
    let lastEngineState: string | undefined;
    const unsubEngine = window.qoder.engine?.onStateChanged
      ? window.qoder.engine.onStateChanged((st) => {
          const state = st.supervisor;
          if (state === 'restarting' && lastEngineState !== 'restarting') pushToast(i18n.t('s25.engine.restartingToast'), 'info');
          if (state === 'down' && lastEngineState !== 'down') pushToast(i18n.t('s25.engine.downToast', { error: st.lastError ?? '' }), 'error');
          if (st.reloadedSessionId !== undefined) {
            pushToast(i18n.t('s25.engine.restartedToast'), 'success');
            const sess = useSessionStore.getState();
            // Engine just restarted; the reload can fail transiently and must not surface as an unhandled rejection.
            if (sess.activeTaskId) void sess.loadTask(sess.activeTaskId).catch(() => undefined);
          }
          lastEngineState = state;
        })
      : undefined;
    // S25: tasks the app starts itself (automation runs) appear in the sidebar at once
    const unsubSessions = window.qoder.sessions?.onChanged
      ? window.qoder.sessions.onChanged(() => void useSessionStore.getState().syncTaskList())
      : undefined;
    const unsubDeepLink = window.qoder.app?.onDeepLink
      ? window.qoder.app.onDeepLink((dl) => {
          const appStore = useAppStore.getState();
          const sessStore = useSessionStore.getState();
          if (dl.kind === 'automations') {
            appStore.navigate('automations');
          } else if (dl.kind === 'settings') {
            appStore.navigate('settings', {
              settingsTab: (dl.settingsTab as SettingsPageId) || 'general',
            });
          } else if (dl.kind === 'session' && dl.sessionId) {
            sessStore.setActiveTaskId(dl.sessionId);
            appStore.navigate('chat', { taskId: dl.sessionId });
          } else if (dl.kind === 'new-task') {
            if (dl.prompt) {
              void sessStore.createTask(dl.prompt).then((task) => {
                appStore.navigate('chat', { taskId: task.id });
              });
            } else {
              sessStore.setActiveTaskId(null);
              appStore.navigate('new-task');
            }
          }
        })
      : undefined;
    const unsubFocusComposer = window.qoder.app?.onFocusComposer
      ? window.qoder.app.onFocusComposer(() => {
          const el = document.querySelector<HTMLTextAreaElement>('[data-testid="composer-drop-zone"] textarea');
          el?.focus();
        })
      : undefined;
    const unsubJumpParent = window.qoder.subagents?.onJumpParent
      ? window.qoder.subagents.onJumpParent(({ parentSessionId }) => {
          if (!parentSessionId) return;
          useSessionStore.getState().setActiveTaskId(parentSessionId);
          useAppStore.getState().navigate('chat', { taskId: parentSessionId });
        })
      : undefined;
    void useBrowserStore.getState().init();
    // S22c-H: when a recording ends (timer or bar button) the owning task resumes with the continuation message.
    const unsubRecordReplay = subscribeRecordReplay((payload) => {
      const sess = useSessionStore.getState();
      const task = sess.tasks.find((t) => t.id === payload.sessionId);
      if (!task) return;
      const app = useAppStore.getState();
      if (app.activeView !== 'chat' || sess.activeTaskId !== payload.sessionId) {
        sess.setActiveTaskId(payload.sessionId);
        app.navigate('chat', { taskId: payload.sessionId });
      }
      void useSessionStore.getState().sendMessageToTask(payload.sessionId, payload.message);
    });
    const unsubBrowserState = window.qoder.browser?.onStateChanged
      ? window.qoder.browser.onStateChanged((snap) => useBrowserStore.getState().applySnapshot(snap))
      : undefined;
    const unsubBrowserEvent = window.qoder.browser?.onEvent
      ? window.qoder.browser.onEvent((ev) => {
          if (ev.kind === 'download-blocked') {
            useBrowserStore.getState().recordDownload({
              filename: ev.filename,
              url: ev.url,
              status: 'blocked',
            });
            pushToast(i18n.t('browser.toast.downloadBlocked', { name: ev.filename }), 'info', {
              action: {
                label: i18n.t('browser.toast.openSettings'),
                run: () => useAppStore.getState().navigate('settings', { settingsTab: 'builtInBrowser' }),
              },
            });
          } else if (ev.kind === 'download-saved') {
            useBrowserStore.getState().recordDownload({
              filename: ev.filename,
              url: ev.url,
              path: ev.path,
              status: 'saved',
            });
            pushToast(i18n.t('browser.toast.downloadSaved', { name: ev.filename }), 'success');
          } else if (ev.kind === 'navigation-blocked') {
            pushToast(ev.reason, 'error');
          } else if (ev.kind === 'screenshot-saved') {
            useBrowserStore.getState().setLastScreenshot({ path: ev.path, name: ev.name, url: ev.url });
            pushToast(i18n.t('browser.toast.screenshotSaved', { name: ev.name }), 'success', {
              action: {
                label: i18n.t('browser.openInPreview'),
                run: () => void usePreviewStore.getState().openPreview(ev.path),
              },
            });
          }
        })
      : undefined;
    return () => {
      frameCoalescer.flushAll();
      unsubStream();
      unsubAppShot?.();
      unsubApproval?.();
      unsubAskUser?.();
      unsubProcs?.();
      unsubTodos?.();
      unsubGoal?.();
      unsubDeepLink?.();
      unsubFocusComposer?.();
      unsubJumpParent?.();
      unsubBrowserState?.();
      unsubBrowserEvent?.();
      unsubSessions?.();
      unsubEngine?.();
      unsubRecordReplay?.();
    };
  }, [applyStreamEvent, enqueueComposerAttachment, pushToast, setPendingApproval, setPendingAskUser, setProcessesSnapshot, setSessionTodos]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;

    const waitMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const waitPaint = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 260))),
      );

    window.__qoderCaptureScenario = async (stage: string) => {
      const appState = useAppStore.getState();

      const ensureDemoTask = async (title = 'Inspect Bee theme workspace shell') => {
        const existing = useSessionStore.getState().tasks.find((t) => !t.archived);
        if (existing) {
          useSessionStore.getState().setActiveTaskId(existing.id);
          await useSessionStore.getState().loadTask(existing.id);
          return existing;
        }
        return useSessionStore.getState().createTask(title, { skipSend: true });
      };

      if (stage === 'S0') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark' } });
        appState.navigate('new-task');
        await waitPaint();
        await window.qoder.app.capturePage('S0-bee-dark.png');

        await useSettingsStore.getState().update({ appearance: { theme: 'forest', themeMode: 'dark' } });
        await waitPaint();
        await window.qoder.app.capturePage('S0-forest-dark.png');
        return;
      }

      if (stage === 'S1') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const demo = await ensureDemoTask('Explore codebase structure');

        // 1. Chat shell
        useSessionStore.getState().setActiveTaskId(demo.id);
        appState.navigate('chat', { taskId: demo.id });
        await waitPaint();
        await window.qoder.app.capturePage('S1-chat-shell.png');

        // 2. New task view
        appState.navigate('new-task');
        await waitPaint();
        await window.qoder.app.capturePage('S1-new-task.png');

        // 3. Settings -> Appearance
        appState.navigate('settings', { settingsTab: 'appearance' });
        await waitPaint();
        await window.qoder.app.capturePage('S1-appearance.png');

        // 4. Global search modal over chat
        appState.navigate('chat', { taskId: demo.id });
        appState.setOpenModal('globalSearch');
        await waitPaint();
        await window.qoder.app.capturePage('S1-search.png');
        appState.setOpenModal('none');

        // 5. File menu open
        const fileBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.menubar-btn')).find(
          (b) => b.textContent?.trim() === 'File',
        );
        fileBtn?.click();
        await waitPaint();
        await window.qoder.app.capturePage('S1-menu-file.png');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

        // 6. Responsive 1180x768 check
        appState.setWindowWidth(1180);
        await waitPaint();
        await window.qoder.app.capturePage('S1-responsive-1180.png');
        appState.setWindowWidth(1445);
        return;
      }

      if (stage === 'S2') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });

        const t1 = await useSessionStore
          .getState()
          .createTask('Explain context meter math and code highlighting');
        appState.navigate('chat', { taskId: t1.id });

        // Wait until tools are actively running (~220ms) to capture live streaming + Stop button
        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S2-streaming-tools.png');

        // Wait for stream completion + Shiki render
        for (let i = 0; i < 40; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t1.id);
          if (cur?.status === 'idle') break;
          await waitMs(120);
        }

        // Now run a prompt that simulates 1 failed tool call
        const t2 = await useSessionStore.getState().createTask('Run failing verification check error');
        appState.navigate('chat', { taskId: t2.id });
        for (let i = 0; i < 40; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t2.id);
          if (cur?.status === 'idle') break;
          await waitMs(120);
        }
        await waitMs(250);
        const scroller = document.querySelector<HTMLElement>('.main-surface [style*="overflow-y: auto"]');
        if (scroller) scroller.scrollTop = 120;
        await waitPaint();
        await window.qoder.app.capturePage('S2-tool-failed.png');
        return;
      }

      if (stage === 'S3') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const demo = await ensureDemoTask('Inspect model picker and BYOK vault');
        appState.navigate('chat', { taskId: demo.id });
        await waitPaint();

        // 1. Model Picker open
        const modelBtn = document.querySelector<HTMLButtonElement>('[data-testid="composer-model-btn"]');
        modelBtn?.click();
        await waitPaint();
        await window.qoder.app.capturePage('S3-model-picker.png');

        // 2. Manage models modal open over chat
        const manageBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          b.textContent?.includes('Manage models'),
        );
        manageBtn?.click();
        await waitPaint();
        await window.qoder.app.capturePage('S3-manage-models.png');
        appState.setOpenModal('none');

        // 3. Settings -> Models
        appState.navigate('settings', { settingsTab: 'models' });
        await waitPaint();
        await window.qoder.app.capturePage('S3-settings-models.png');

        // 4. Add model dialog
        appState.setOpenModal('addModel');
        await waitPaint();
        await window.qoder.app.capturePage('S3-add-model.png');
        appState.setOpenModal('none');
        return;
      }

      if (stage === 'S4-phase1') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const s = useSessionStore.getState();
        const ws = await s.addWorkspace({
          name: 'demo-app',
          path: 'C:\\Projects\\demo-app',
          icon: 'FolderKanban',
          color: '#4584ff',
          indexed: true,
        });

        useSessionStore.getState().setSelectedModel('local-qwen4-max');
        useSessionStore.getState().setSelectedEffort('high');
        const tA = await useSessionStore.getState().createTask('Audit JSONL session persistence tree', {
          workspaceId: ws.id,
          skipSend: true,
        });

        useSessionStore.getState().setActiveTaskId(null);
        useSessionStore.getState().setSelectedModel('');
        useSessionStore.getState().setSelectedEffort('medium');
        const tB = await useSessionStore.getState().createTask('Check parallel runner isolation', {
          workspaceId: ws.id,
          skipSend: true,
        });

        // Focus tB so tA completes in background and gets marked unread
        useSessionStore.getState().setActiveTaskId(tB.id);
        appState.navigate('chat', { taskId: tB.id });

        void useSessionStore
          .getState()
          .sendMessageToTask(tA.id, 'Explain context meter math and code highlighting');
        void useSessionStore
          .getState()
          .sendMessageToTask(tB.id, 'Check parallel task isolation and status');

        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S4-parallel-tasks.png');

        // Wait for both parallel runs to persist cleanly to JSONL
        for (let i = 0; i < 60; i++) {
          const curTasks = useSessionStore.getState().tasks;
          const a = curTasks.find((x) => x.id === tA.id);
          const b = curTasks.find((x) => x.id === tB.id);
          if (a?.status === 'idle' && b?.status === 'idle') break;
          await waitMs(120);
        }
        await waitMs(350);
        return;
      }

      if (stage === 'S4-phase2') {
        const s = useSessionStore.getState();
        if (s.workspaces.length === 0) {
          throw new Error('Expected persisted workspace after restart');
        }
        const tA = s.tasks.find((x) => x.title.includes('Audit JSONL session persistence tree'));
        const tB = s.tasks.find((x) => x.title.includes('Check parallel runner isolation'));
        if (!tA || !tB) {
          throw new Error(`Expected both persisted tasks after restart, found ${s.tasks.length}`);
        }
        if (tA.modelId !== 'local-qwen4-max') {
          throw new Error(`Expected restored model local-qwen4-max for tA, got ${tA.modelId}`);
        }
        if (!tA.unread) {
          throw new Error('Expected background-completed tA to retain unread flag across restart');
        }

        // Load second task too to verify full JSONL chain reconstruction, then display tA
        await useSessionStore.getState().loadTask(tB.id);
        const reloadedB = useSessionStore.getState().tasks.find((x) => x.id === tB.id);
        if (!reloadedB || reloadedB.messages.length < 2) {
          throw new Error(`Expected restored transcript for tB, got ${reloadedB?.messages.length ?? 0}`);
        }

        useSessionStore.getState().setActiveTaskId(tA.id);
        await useSessionStore.getState().loadTask(tA.id);
        const reloadedA = useSessionStore.getState().tasks.find((x) => x.id === tA.id);
        if (!reloadedA || reloadedA.messages.length < 2) {
          throw new Error(`Expected restored transcript for tA, got ${reloadedA?.messages.length ?? 0}`);
        }

        appState.navigate('chat', { taskId: tA.id });
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S4-sessions-restored.png');
        return;
      }

      if (stage === 'S5') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const info = await window.qoder.app.getInfo();
        const wsPath = `${info.dataDir}\\s5-workspace`;

        const ws = await useSessionStore.getState().addWorkspace({
          name: 's5-workspace',
          path: wsPath,
          icon: 'FolderKanban',
          color: '#73CD94',
          indexed: true,
        });

        useSessionStore.getState().setPermissionMode('fullAccess');
        const t1 = await useSessionStore.getState().createTask('Run S5 workspace tools workflow', {
          workspaceId: ws.id,
          skipSend: true,
        });
        appState.navigate('chat', { taskId: t1.id });

        await useSessionStore.getState().sendMessageToTask(
          t1.id,
          [
            '/write notes.ts :: export const version = 1;\\nexport const mode = "s5";',
            '/edit notes.ts :: version = 1 :: version = 2',
            '/read notes.ts',
            '/todo Inspect diff;Verify shell output',
            '/bash Write-Output "S5_BASH_VERIFIED"',
          ].join('\n'),
        );

        for (let i = 0; i < 80; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t1.id);
          if (cur?.status === 'idle') break;
          await waitMs(120);
        }
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S5-tools-diff.png');

        // 2. Dangerous command even under Full access mode -> must show red ApprovalBanner
        useSessionStore.getState().setActiveTaskId(null);
        useSessionStore.getState().setPermissionMode('fullAccess');
        const t2 = await useSessionStore.getState().createTask('Test dangerous command confirmation', {
          workspaceId: ws.id,
          skipSend: true,
        });
        appState.navigate('chat', { taskId: t2.id });

        void useSessionStore.getState().sendMessageToTask(t2.id, '/bash rm -rf /tmp/danger-demo');

        for (let i = 0; i < 40; i++) {
          if (useSessionStore.getState().pendingApprovals[t2.id]) break;
          await waitMs(80);
        }
        const pending = useSessionStore.getState().pendingApprovals[t2.id];
        if (!pending || pending.riskLevel !== 'dangerous') {
          throw new Error('Expected dangerous approval banner even under fullAccess mode');
        }
        await waitPaint();
        await window.qoder.app.capturePage('S5-approval-dangerous.png');

        // Deny via UI button
        const denyBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) =>
          b.textContent?.includes('Deny'),
        );
        if (!denyBtn) throw new Error('Deny button not rendered in ApprovalBanner');
        denyBtn.click();

        for (let i = 0; i < 40; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t2.id);
          if (cur?.status === 'idle') break;
          await waitMs(100);
        }

        const finalTask2 = useSessionStore.getState().tasks.find((x) => x.id === t2.id);
        const toolBlocks = finalTask2?.messages
          .flatMap((m) => m.blocks)
          .filter((b): b is Extract<typeof b, { type: 'tool_group' }> => b.type === 'tool_group');
        const failedTool = toolBlocks?.flatMap((g) => g.tools).find((tool) => tool.status === 'failed');
        if (!failedTool || !failedTool.error?.includes('Permission denied')) {
          throw new Error('Expected denied dangerous tool to record Permission denied failure');
        }
        return;
      }

      if (stage === 'S6') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const info = await window.qoder.app.getInfo();
        const wsPath = `${info.dataDir}\\s6-workspace`;

        await window.qoder.knowledge.saveGlobalRules(
          '# Global Engineering Rules\n- Keep answers concise.\n- Verify typecheck and tests before completion.\n',
        );
        await window.qoder.knowledge.saveMemory({
          scope: 'global',
          title: 'agent-output-workspace',
          category: 'specification',
          summary: 'All generated apps and scripts belong in C:\\Projects',
          content: 'Save generated deliverables cleanly in workspace directories.',
        });
        await window.qoder.knowledge.createSkill({
          name: 'code-audit',
          description: 'Audit TypeScript strictness, atomic writes, and secret hygiene.',
          allowedTools: ['Read', 'Grep'],
          body: '1. Verify TypeScript strict mode.\n2. Confirm atomic file writes.\n3. Check secret redaction.',
        });

        const ws = await useSessionStore.getState().addWorkspace({
          name: 's6-workspace',
          path: wsPath,
          icon: 'FolderKanban',
          color: '#73CD94',
          indexed: true,
        });

        // 1. Settings -> Memory showing Memory Manager + AGENTS.md rules
        appState.navigate('settings', { settingsTab: 'memory' });
        await waitMs(350);
        await waitPaint();
        await window.qoder.app.capturePage('S6-memory-rules.png');

        // 2. Chat executing Memory Search + UseSkill + RunSubagent (with sidechain)
        useSessionStore.getState().setPermissionMode('fullAccess');
        const t = await useSessionStore.getState().createTask('Verify memory, skills, and subagent sidechain', {
          workspaceId: ws.id,
          skipSend: true,
        });
        appState.navigate('chat', { taskId: t.id });

        await useSessionStore.getState().sendMessageToTask(
          t.id,
          [
            '/memory search Agent-Workspace',
            '/skill code-audit',
            '/subagent reviewer :: Check module boundaries',
          ].join('\n'),
        );

        for (let i = 0; i < 80; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t.id);
          if (cur?.status === 'idle') break;
          await waitMs(120);
        }

        const loadedDetail = await window.qoder.sessions.load(t.id);
        if (!loadedDetail || loadedDetail.sidechainCount < 2) {
          throw new Error(`Expected >=2 sidechain JSONL records from subagent, got ${loadedDetail?.sidechainCount ?? 0}`);
        }

        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S6-skill-subagent.png');
        return;
      }

      if (stage === 'S7') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const info = await window.qoder.app.getInfo();
        const wsPath = `${info.dataDir}\\s7-workspace`;

        const statuses = await window.qoder.mcp.list(wsPath);
        const demoSrv = statuses.find((s) => s.name === 'demo-stdio');
        if (!demoSrv || demoSrv.state !== 'connected') {
          throw new Error(`Expected connected demo-stdio MCP server, got ${demoSrv?.state ?? 'missing'} ${demoSrv?.error ?? ''}`);
        }

        // 1. Extensions -> Connectors view
        appState.navigate('extensions');
        await waitPaint();
        const connBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          b.textContent?.trim() === 'Connectors',
        );
        connBtn?.click();
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S7-mcp-connectors.png');

        // 2. Chat executing real MCP stdio tool call
        const ws = await useSessionStore.getState().addWorkspace({
          name: 's7-workspace',
          path: wsPath,
          icon: 'FolderKanban',
          color: '#73CD94',
          indexed: true,
        });
        useSessionStore.getState().setPermissionMode('fullAccess');
        const t = await useSessionStore.getState().createTask('Call stdio MCP echo tool', {
          workspaceId: ws.id,
          skipSend: true,
        });
        appState.navigate('chat', { taskId: t.id });

        await useSessionStore.getState().sendMessageToTask(
          t.id,
          '/mcp demo-stdio echo :: {"text":"Hello from stdio MCP"}',
        );

        for (let i = 0; i < 60; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t.id);
          if (cur?.status === 'idle') break;
          await waitMs(120);
        }

        const loaded = useSessionStore.getState().tasks.find((x) => x.id === t.id);
        const assistantText = loaded?.messages
          .filter((m) => m.role === 'assistant')
          .flatMap((m) => m.blocks)
          .map((b) => (b.type === 'text' ? b.text : ''))
          .join('\n') ?? '';
        if (!assistantText.includes('Hello from stdio MCP')) {
          throw new Error(`Expected MCP echo response in assistant message, got: ${assistantText}`);
        }

        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S7-mcp-tool-call.png');
        return;
      }

      if (stage === 'S8') {
        await useSettingsStore.getState().update({
          appearance: { theme: 'bee', themeMode: 'dark', language: 'en' },
          desktopPet: { enabled: true, appearance: 'qoduck', sizePercent: 100, activityWidth: 380, dynamicIsland: false },
        });
        await window.qoder.pet.setEnabled(true);
        await window.qoder.pet.setDemoActivity({
          phase: 'running',
          title: 'Qoder Desktop Clone Plan',
          detail: 'Running · Tool call',
          activityOpen: true,
        });

        appState.navigate('settings', { settingsTab: 'desktopPet' });
        await waitMs(700);
        await waitPaint();
        await window.qoder.app.capturePage('S8-settings-pet.png');

        await window.qoder.pet.captureShots();
        await window.qoder.pet.setDemoActivity({ phase: 'idle', title: 'Skein', detail: 'Ready', activityOpen: false });
        return;
      }

      if (stage === 'S9') {
        await useSettingsStore.getState().update({
          appearance: { theme: 'bee', themeMode: 'dark', language: 'en' },
          computerUse: {
            enabled: true,
            browser: { connectorEnabled: false },
            appshot: { enabled: true, shortcut: 'shiftShift' },
          },
        });
        await waitMs(250);

        appState.navigate('settings', { settingsTab: 'computerUse' });
        await waitMs(300);
        await waitPaint();
        await window.qoder.app.capturePage('S9-settings-computer-use.png');

        const apps = await window.qoder.computerUse.listApps(false);
        const allWins = apps.flatMap((a) => a.windows);
        const selfWin =
          allWins.find((w) => (w.title ?? '').includes('Qoder') && (w.bounds?.width ?? 0) >= 400) ??
          allWins.find((w) => (w.bounds?.width ?? 0) >= 400 && (w.bounds?.height ?? 0) >= 300) ??
          allWins[0];
        if (!selfWin) {
          throw new Error(`Expected visible Electron window for S9 Computer Use test, found ${allWins.length} windows`);
        }

        await window.qoder.computerUse.captureAppShot({ allowSelf: true, emitEvent: true });
        await waitMs(150);
        const pendingAtts = [...useSessionStore.getState().pendingComposerAttachments];
        if (pendingAtts.length === 0) {
          throw new Error('Expected AppShot attachment in pendingComposerAttachments');
        }

        useSessionStore.getState().setPermissionMode('fullAccess');
        const t = await useSessionStore.getState().createTask('Inspect foreground AppShot & Computer Use controls', {
          skipSend: true,
        });
        appState.navigate('chat', { taskId: t.id });
        useSessionStore.getState().clearComposerAttachments();

        await useSessionStore.getState().sendMessageToTask(
          t.id,
          [
            '/computer list_apps',
            `/computer state ${selfWin.id} text`,
            '/computer key 0 :: Win+r',
          ].join('\n'),
          pendingAtts,
        );

        for (let i = 0; i < 90; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === t.id);
          if (cur?.status === 'idle') break;
          await waitMs(120);
        }

        const loaded = useSessionStore.getState().tasks.find((x) => x.id === t.id);
        const tools = loaded?.messages
          .flatMap((m) => m.blocks)
          .filter((b): b is Extract<typeof b, { type: 'tool_group' }> => b.type === 'tool_group')
          .flatMap((g) => g.tools) ?? [];
        const hasShotImg = tools.some((tl) => tl.status === 'done' && (tl.images?.length ?? 0) > 0);
        const hasWinKeyDeny = tools.some(
          (tl) => tl.status === 'failed' && (tl.error ?? '').includes('Windows/Meta key shortcuts are strictly prohibited'),
        );
        if (!hasShotImg) {
          throw new Error('Expected Computer Use screenshot image attached to tool_end in S9 transcript');
        }
        if (!hasWinKeyDeny) {
          throw new Error('Expected mandatory safety policy denial for Win+r shortcut in S9 transcript');
        }

        await waitMs(350);
        const shotImgEl = Array.from(document.querySelectorAll<HTMLImageElement>('.main-surface img')).pop();
        shotImgEl?.scrollIntoView({ block: 'center' });
        await waitPaint();
        await window.qoder.app.capturePage('S9-computer-use-appshot.png');
        return;
      }

      if (stage === 'S10') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const info = await window.qoder.app.getInfo();

        // 1. Settings -> Task Runtime (all 14 feed toggles)
        appState.navigate('settings', { settingsTab: 'taskRuntime' });
        await waitMs(350);
        await waitPaint();
        const feedToggles = document.querySelectorAll('[data-testid^="feed-toggle-"]');
        if (feedToggles.length !== 14) {
          throw new Error(`Expected 14 feed visibility toggles in TaskRuntimeSettingsPanel, got ${feedToggles.length}`);
        }
        await window.qoder.app.capturePage('S10-settings-task-runtime.png');

        // 2. Verify live RightDock effect (quickNotes visibility toggle)
        const s10Task = await useSessionStore.getState().createTask('Verify S10 live RightDock settings', {
          skipSend: true,
        });
        appState.navigate('chat', { taskId: s10Task.id });
        useAppStore.getState().setRightDockOpen(true);
        useAppStore.getState().setWindowWidth(window.innerWidth);
        await waitMs(250);
        await waitPaint();

        if (!document.querySelector('[data-testid="right-dock-quick-notes"]')) {
          throw new Error('Expected Quick Notes section in RightDock when quickNotes visibility is visible');
        }
        await useSettingsStore.getState().update({
          taskRuntime: { feed: { quickNotes: { visibility: 'hidden' } } },
        });
        await waitMs(150);
        await waitPaint();
        if (document.querySelector('[data-testid="right-dock-quick-notes"]')) {
          throw new Error('Expected Quick Notes section in RightDock to hide immediately when set to hidden');
        }
        await useSettingsStore.getState().update({
          taskRuntime: { feed: { quickNotes: { visibility: 'visible' } } },
        });
        await waitMs(150);
        await waitPaint();
        if (!document.querySelector('[data-testid="right-dock-quick-notes"]')) {
          throw new Error('Expected Quick Notes section in RightDock to reappear when restored to visible');
        }

        // 3. Settings -> Code Security (real workspace scan inside isolated dataDir)
        await useSessionStore.getState().addWorkspace({
          name: 's10-data',
          path: info.dataDir,
          icon: 'ShieldCheck',
          color: '#E6CE6A',
          indexed: true,
        });
        appState.navigate('settings', { settingsTab: 'codeSecurity' });
        await waitMs(250);
        await waitPaint();
        const scanBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          b.textContent?.includes('Run security scan'),
        );
        if (!scanBtn) {
          throw new Error('Expected Run security scan button on Code Security settings page');
        }
        scanBtn.click();
        await waitMs(450);
        await waitPaint();
        await window.qoder.app.capturePage('S10-settings-code-security.png');
        return;
      }

      if (stage === 'S11') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });

        // 2. Create and run a local cron automation, inspect view + modal
        const createdAuto = await window.qoder.automations.create({
          name: 'Daily Workspace Digest',
          prompt: '#Objective\nSummarize active branch and workspace health.\n#Steps\n1. Check git status.\n2. Produce brief summary.',
          scheduleType: 'daily',
          timeOfDay: '09:00',
          taskOutput: 'independent',
          executionAuthorized: false,
          enabled: true,
        });
        await window.qoder.automations.runNow(createdAuto.id);
        await useSessionStore.getState().initFromMain();
        appState.navigate('automations');
        await waitMs(350);
        await waitPaint();
        await window.qoder.app.capturePage('S11-automations.png');

        appState.setOpenModal('createAutomation');
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S11-create-automation.png');
        appState.setOpenModal('none');

        // 3. Themes parity shots: Mint Dark & Parchment Light
        appState.navigate('settings', { settingsTab: 'appearance' });
        await useSettingsStore.getState().update({ appearance: { theme: 'mint', themeMode: 'dark' } });
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S11-theme-mint-dark.png');

        await useSettingsStore.getState().update({ appearance: { theme: 'parchment', themeMode: 'light' } });
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S11-theme-parchment-light.png');

        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark' } });
        return;
      }

      if (stage === 'S12') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });

        // 1. Home / New Task parity shot
        appState.navigate('new-task');
        await waitMs(250);
        await waitPaint();
        await window.qoder.app.capturePage('S12-home-bee-dark.png');

        // 2. Smoke-audit active Settings pages for non-empty render without errors
        const allSettingsTabs: SettingsPageId[] = [
          'profile',
          'general',
          'myAttention',
          'keyboardShortcuts',
          'appearance',
          'desktopPet',
          'taskRuntime',
          'models',
          'memory',
          'computerUse',
          'permissions',
          'network',
          'extensionManagement',
          'agent',
          'hooks',
          'git',
          'worktrees',
          'workspaceIndex',
          'codeSecurity',
          'archived',
        ];
        for (const tab of allSettingsTabs) {
          appState.navigate('settings', { settingsTab: tab });
          await waitMs(45);
          await waitPaint();
          const contentLen = document.querySelector('main.main-surface')?.textContent?.trim().length ?? 0;
          if (contentLen === 0) {
            throw new Error(`Settings page "${tab}" rendered empty main content during S12 audit`);
          }
        }

        // 3. Settings -> Profile shot
        appState.navigate('settings', { settingsTab: 'profile' });
        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S12-settings-profile.png');

        // 4. My Attention shot
        appState.navigate('my-attention');
        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S12-my-attention.png');
        return;
      }

      if (stage === 'S13') {
        await useSettingsStore.getState().update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
        const info = await window.qoder.app.getInfo();
        const wsPath = `${info.dataDir}\\s13-workspace`;
        const ws = await useSessionStore.getState().addWorkspace({
          name: 'demo-app',
          path: wsPath,
          icon: 'FolderKanban',
          color: '#E5BF52',
          indexed: true,
        });

        useSessionStore.getState().setPermissionMode('fullAccess');
        const chatTask = await useSessionStore.getState().createTask('Verify UI parity and inspect workspace files', {
          workspaceId: ws.id,
          skipSend: true,
        });
        appState.navigate('chat', { taskId: chatTask.id });
        await useSessionStore.getState().sendMessageToTask(
          chatTask.id,
          [
            '/write parity.ts :: export const stage = "S13";\\nexport const theme = "bee";',
            '/edit parity.ts :: stage = "S13" :: stage = "S13-verified"',
            '/read parity.ts',
          ].join('\n'),
        );
        for (let i = 0; i < 60; i++) {
          const cur = useSessionStore.getState().tasks.find((x) => x.id === chatTask.id);
          if (cur?.status === 'idle') break;
          await waitMs(100);
        }
        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S13-main-chat.png');

        // Model picker popover (exclude sidebar "Automations" button!)
        const modelBtn = document.querySelector<HTMLButtonElement>('main [data-testid="composer-model-btn"]');
        modelBtn?.click();
        await waitMs(150);
        await waitPaint();
        await window.qoder.app.capturePage('S13-model-picker.png');

        // Manage models modal
        const manageBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          b.textContent?.includes('Manage models'),
        );
        if (manageBtn) {
          manageBtn.click();
        } else {
          appState.setOpenModal('manageModels');
        }
        await waitMs(180);
        await waitPaint();
        await window.qoder.app.capturePage('S13-manage-models.png');

        // Add model modal
        appState.setOpenModal('addModel');
        await waitMs(180);
        await waitPaint();
        await window.qoder.app.capturePage('S13-add-model.png');

        // Global search & New workspace modals
        appState.setOpenModal('globalSearch');
        await waitMs(180);
        await waitPaint();
        await window.qoder.app.capturePage('S13-search.png');

        appState.setOpenModal('newWorkspace');
        await waitMs(180);
        await waitPaint();
        await window.qoder.app.capturePage('S13-new-workspace.png');
        appState.setOpenModal('none');

        // File menu
        const fileBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.menubar-btn')).find(
          (b) => b.textContent?.trim() === 'File',
        );
        fileBtn?.click();
        await waitMs(150);
        await waitPaint();
        await window.qoder.app.capturePage('S13-menu-file.png');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

        // New Task view
        appState.navigate('new-task');
        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S13-new-task.png');

        // Automations & Create Automation modal
        appState.navigate('automations');
        await waitMs(220);
        await waitPaint();
        await window.qoder.app.capturePage('S13-automations.png');

        appState.setOpenModal('createAutomation');
        await waitMs(180);
        await waitPaint();
        await window.qoder.app.capturePage('S13-create-automation.png');
        appState.setOpenModal('none');

        // Priority Settings pages
        const s13SettingsShots: Array<[SettingsPageId, string]> = [
          ['general', 'S13-settings-general.png'],
          ['appearance', 'S13-settings-appearance.png'],
          ['desktopPet', 'S13-settings-pet.png'],
          ['models', 'S13-settings-models.png'],
          ['computerUse', 'S13-settings-computer-use.png'],
          ['memory', 'S13-settings-memory.png'],
          ['taskRuntime', 'S13-settings-task-runtime.png'],
          ['codeSecurity', 'S13-settings-code-security.png'],
        ];
        for (const [tab, file] of s13SettingsShots) {
          appState.navigate('settings', { settingsTab: tab });
          await waitMs(180);
          await waitPaint();
          await window.qoder.app.capturePage(file);
        }

        appState.navigate('my-attention');
        await waitMs(180);
        await waitPaint();
        await window.qoder.app.capturePage('S13-my-attention.png');

        // Companion & Pet overlays
        await useSettingsStore.getState().update({
          desktopPet: { enabled: true, appearance: 'qoduck', sizePercent: 100, activityWidth: 380, dynamicIsland: false },
        });
        await window.qoder.pet.setEnabled(true);
        await window.qoder.pet.setDemoActivity({
          phase: 'running',
          title: 'Qoder Desktop Clone Plan',
          detail: 'Running · Tool call',
          activityOpen: true,
        });
        await waitMs(650);
        await window.qoder.pet.captureShots();
        await window.qoder.pet.setDemoActivity({ phase: 'idle', title: 'Skein', detail: 'Ready', activityOpen: false });
        await window.qoder.pet.setEnabled(false);
        await useSettingsStore.getState().update({ desktopPet: { enabled: false } });
        return;
      }
    };

    let slowHintTimer: ReturnType<typeof setTimeout> | null = null;
    const readStoredLanguage = (): string | null => {
      try {
        return localStorage.getItem('skein.ui.language');
      } catch {
        return null;
      }
    };
    const storedLanguage = readStoredLanguage();
    const bootLanguage =
      storedLanguage === 'ru' || storedLanguage === 'en'
        ? storedLanguage
        : typeof navigator !== 'undefined' && /^ru\b/i.test(navigator.language || '')
          ? 'ru'
          : 'en';
    const bootT = i18n.getFixedT(bootLanguage);

    const boot = async () => {
      const bootStatusEl = document.getElementById('qoder-boot-status');
      if (bootStatusEl) {
        bootStatusEl.textContent = bootT('s28.boot.loading');
      }

      cleanup = await initSettings();
      if (cancelled) return;

      let launchCtx: { captureStage: string | null; sessionId: string | null } = {
        captureStage: null,
        sessionId: null,
      };
      try {
        launchCtx = await window.qoder.app.getLaunchContext();
        slowHintTimer = setTimeout(() => {
          if (cancelled) return;
          const splashEl = document.getElementById('qoder-boot-splash');
          const slowEl = document.getElementById('qoder-boot-slow');
          if (splashEl) splashEl.setAttribute('data-slow', 'true');
          if (slowEl) {
            slowEl.textContent = bootT('s28.boot.slow');
            slowEl.removeAttribute('hidden');
          }
        }, 3500);
        // The splash must never outlive a slow engine start: after 8 s the app shows with an explicit slow indicator until ready.
        const hydrate = useSessionStore.getState().initFromMain(launchCtx.sessionId);
        const slow = await Promise.race([hydrate.then(() => false), waitMs(8000).then(() => true)]);
        if (slowHintTimer) {
          clearTimeout(slowHintTimer);
          slowHintTimer = null;
        }
        if (slow) {
          console.warn('[boot] session list is slow; showing the app before it arrives');
          useAppStore.getState().setBootSlow(true);
          void hydrate
            .catch((err) => console.warn('[boot] session list failed:', err))
            .finally(() => {
              if (!cancelled) useAppStore.getState().setBootSlow(false);
            });
        }
      } catch {
        if (slowHintTimer) {
          clearTimeout(slowHintTimer);
          slowHintTimer = null;
        }
        // Fallback when running outside Electron preload
      }

      const splash = document.getElementById('qoder-boot-splash');
      if (splash) {
        splash.setAttribute('data-hidden', 'true');
        setTimeout(() => splash.remove(), 180);
      }

      if (launchCtx.captureStage && window.__qoderCaptureScenario) {
        await waitMs(220);
        try {
          await window.__qoderCaptureScenario(launchCtx.captureStage);
          await window.qoder.app.signalCaptureDone(true);
        } catch (err) {
          await window.qoder.app.signalCaptureDone(false, String(err));
        }
      } else {
        const restoredTaskId = useSessionStore.getState().activeTaskId;
        if (restoredTaskId) {
          useAppStore.getState().navigate('chat', { taskId: restoredTaskId });
        }
      }
    };

    void boot();

    const onResize = () => setWindowWidth(window.innerWidth);
    onResize();
    window.addEventListener('resize', onResize);

    const onWindowDragOver = (e: DragEvent) => {
      if (!e.defaultPrevented) {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'none';
        }
      }
    };
    const onWindowDrop = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', onWindowDragOver);
    window.addEventListener('drop', onWindowDrop);

    return () => {
      cancelled = true;
      if (slowHintTimer) {
        clearTimeout(slowHintTimer);
        slowHintTimer = null;
      }
      window.removeEventListener('resize', onResize);
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('drop', onWindowDrop);
      cleanup?.();
    };
  }, [initSettings, setWindowWidth]);

  const handleBack = () => {
    const entry = goBack();
    if (entry?.taskId) setActiveTaskId(entry.taskId);
  };

  const handleForward = () => {
    const entry = goForward();
    if (entry?.taskId) setActiveTaskId(entry.taskId);
  };

  const renderMainContent = () => {
    switch (activeView) {
      case 'new-task':
        return <NewTaskView />;
      case 'chat':
        return <ChatView />;
      case 'automations':
        return <AutomationsView />;
      case 'my-attention':
        return <MyAttentionView />;
      case 'extensions':
        return <ExtensionsView />;
      case 'repo-wiki':
        return <RepoWikiView />;
      default:
        return <NewTaskView />;
    }
  };

  const viewportTier =
    windowWidth >= 1400 ? 'wide' : windowWidth >= 1100 ? 'medium' : windowWidth >= 780 ? 'compact' : 'snap';

  return (
    <div className="app-shell" data-viewport={viewportTier}>
      <FileContextMenu />
      <PluginAppModal />
      {previewOpen && previewModal && <PreviewModal />}
      {previewOpen && !previewModal && activeView === 'settings' && <PreviewPanel floating />}
      <TitleBar
        canGoBack={historyIndex > 0}
        canGoForward={historyIndex < history.length - 1}
        onBack={handleBack}
        onForward={handleForward}
        onToggleSidebar={toggleLeftSidebar}
        onNewTask={() => {
          setActiveTaskId(null);
          navigate('new-task');
        }}
        onOpenSettings={() => navigate('settings', { settingsTab: 'general' })}
        onOpenAbout={() => setOpenModal('about')}
        canExportSession={Boolean(activeTaskId)}
        hideMenuBar={activeView === 'settings'}
        onExportMarkdown={async () => {
          if (!activeTaskId) return;
          const res = await window.qoder.sessions.exportHistory(activeTaskId, 'markdown');
          if (res.saved && res.path) {
            pushToast(i18n.t('s28.toast.exportedSession', { path: res.path }), 'success');
          }
        }}
        onNotify={(msg) => pushToast(msg)}
        rightSlot={activeView === 'settings' ? undefined : <WorkspaceToolsButtons />}
      />
      <RecordControlsBar />

      <div className="app-body">
        <Sidebar />

        {activeView === 'settings' ? (
          <SettingsLayout />
        ) : (
          <main className="main-surface">
            <div className="workspace-row">
              {filesPanelOpen && (
                <WorkspaceFilesPanel cwd={workspaceCwd} onClose={() => setFilesPanelOpen(filesKey, false)} />
              )}
              <div className="workspace-main">{renderMainContent()}</div>
              {/* Chat shows Preview/Browser inside the right dock; other views get it as a column, never over the composer. */}
              {((previewOpen && !previewModal) || browserOpen) && activeView !== 'chat' && <DockSurfaceSlot inline />}
            </div>
            <TerminalPanel cwd={workspaceCwd} />
          </main>
        )}
      </div>

      <CoreModals />
      <SitesModal />
      <RadialQuickMenu />
      <CommandPalette />
      <ShortcutsHelpModal />
      <GlobalSearch />
      <CheckpointsModal />
      <AskUserModal />
      <AttachmentLightbox />
      <HelpButton />

      <Toasts />
      <ConfirmDialogHost />
    </div>
  );
};

export default App;
