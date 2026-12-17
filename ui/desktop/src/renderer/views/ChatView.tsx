import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import { hasExternalFileTransfer } from '../../shared/dnd';
import { countOpenableSideTasks, resolveActiveSideTask, sideTasksOfParent, SIDE_TASK_MAX } from '../../shared/sideTasks';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { useSideTasksStore } from '../store/sideTasksStore';
import { ingestDroppedOrPickedFiles } from '../utils/dndFiles';
import { closeSideTaskTab, createSideTask } from '../utils/sideTaskActions';
import { TaskHeader } from '../components/TaskHeader';
import { RightDock } from '../components/RightDock';
import { Composer } from '../components/Composer';
import { SideTaskTabs } from '../components/SideTaskTabs';
import { BackgroundTasksPill } from '../components/BackgroundTasksPill';
import { SkillSuggestionCard } from '../components/SkillSuggestionCard';
import { StatusBar } from '../components/StatusBar';
import { useTaskContextActions } from '../components/useTaskContextActions';
import { ApprovalBanner } from '../components/ApprovalBanner';
import { TodoPlanPanel } from '../components/TodoPlanPanel';
import { PlanCard } from '../components/PlanCard';
import { ChangesPanel } from '../components/ChangesPanel';
import { LoadingState } from '../components/ui/LoadingState';
import { TranscriptView, type TranscriptViewHandle } from '../components/transcript/TranscriptView';

export const ChatView: React.FC = () => {
  const { t } = useTranslation();
  const transcriptRef = useRef<TranscriptViewHandle>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const chatDropDepthRef = useRef(0);
  const [chatDragOver, setChatDragOver] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const navigate = useAppStore((s) => s.navigate);
  const tasks = useSessionStore((s) => s.tasks);
  const hydrated = useSessionStore((s) => s.hydrated);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const bootSlow = useAppStore((s) => s.bootSlow);
  const activeSideByParent = useSideTasksStore((s) => s.activeSideTaskByParent);
  useEffect(() => setAwayFromBottom(false), [activeTaskId]);
  const createTask = useSessionStore((s) => s.createTask);
  const sendMessageToTask = useSessionStore((s) => s.sendMessageToTask);
  const stopTask = useSessionStore((s) => s.stopTask);
  const clearQueue = useSessionStore((s) => s.clearQueue);
  const removeQueued = useSessionStore((s) => s.removeQueued);

  // Expiry badges (24 h TTL) refresh without any user action.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [activeTaskId]);

  const task = tasks.find((x) => x.id === activeTaskId) ?? tasks.find((x) => !x.archived && !x.sideTask) ?? null;
  const sideTasks = useMemo(
    () => (task && !task.sideTask ? sideTasksOfParent(tasks, task.id) : []),
    [tasks, task],
  );
  const activeSideRaw = task ? (activeSideByParent[task.id] ?? null) : null;
  const activeSide = useMemo(
    () => resolveActiveSideTask(sideTasks, activeSideRaw, now),
    [sideTasks, activeSideRaw, now],
  );
  const openSideTabs = sideTasks.filter((s) => !s.sideClosed);
  const viewedTask = activeSide ?? task;
  const contextActions = useTaskContextActions(task && !activeSide ? task.id : undefined);

  useEffect(() => {
    if (activeSide && !activeSide.loaded) {
      void useSessionStore.getState().loadTask(activeSide.id).catch(() => undefined);
    }
  }, [activeSide]);

  useEffect(() => {
    const resetDrag = () => {
      chatDropDepthRef.current = 0;
      setChatDragOver(false);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('drop', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('drop', resetDrag);
    };
  }, []);

  const focusComposerTextarea = () => {
    const ta = document.querySelector<HTMLTextAreaElement>('[data-testid="composer-drop-zone"] textarea');
    ta?.focus();
  };

  const handleChatDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
    e.preventDefault();
    e.stopPropagation();
    chatDropDepthRef.current += 1;
    setChatDragOver(true);
  };

  const handleChatDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (!chatDragOver) setChatDragOver(true);
  };

  const handleChatDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
    e.preventDefault();
    e.stopPropagation();
    chatDropDepthRef.current = Math.max(0, chatDropDepthRef.current - 1);
    if (chatDropDepthRef.current === 0) {
      setChatDragOver(false);
    }
  };

  const handleChatDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    const files = e.dataTransfer?.files;
    if (!hasExternalFileTransfer(e.dataTransfer?.types) && (!files || files.length === 0)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    chatDropDepthRef.current = 0;
    setChatDragOver(false);
    if (!files || files.length === 0) return;
    const res = await ingestDroppedOrPickedFiles(files);
    if (!task && res.added.length > 0) {
      const created = await createTask(res.added[0].name, { skipSend: true });
      navigate('chat', { taskId: created.id });
    }
    focusComposerTextarea();
  };

  if (!task || !viewedTask) {
    return (
      <div
        data-testid="chat-drop-zone"
        data-drag-over={chatDragOver ? 'true' : 'false'}
        className="qv-drop-zone"
        onDragEnter={handleChatDragEnter}
        onDragOver={handleChatDragOver}
        onDragLeave={handleChatDragLeave}
        onDrop={(e) => void handleChatDrop(e)}
        style={{
          flex: 1,
          position: 'relative',
          display: 'grid',
          placeItems: 'center',
          color: 'var(--text-muted)',
        }}
      >
        {!hydrated ? (
          <LoadingState
            testId="chat-boot-loading"
            label={t('s21_2.loading.sessions')}
            hint={bootSlow ? t('s21_2.loading.slowBoot') : undefined}
            skeletonLines={3}
          />
        ) : (
          <span>{t('nav.noTasks')}</span>
        )}
        {chatDragOver && (
          <div data-testid="chat-drop-overlay" className="qv-drop-overlay">
            <Upload size={22} style={{ color: 'var(--accent)' }} />
            <span>{t('composer.dropChatHint')}</span>
          </div>
        )}
      </div>
    );
  }

  const canAddSideTask = countOpenableSideTasks(sideTasks, now) < SIDE_TASK_MAX;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {task && !task.sideTask && openSideTabs.length > 0 && (
        <SideTaskTabs
          tabs={openSideTabs}
          activeSideId={activeSide?.id ?? null}
          now={now}
          canAdd={canAddSideTask}
          onSelect={(sideId) => {
            if (sideId) useSideTasksStore.getState().openSideTask(task.id, sideId);
            else useSideTasksStore.getState().showMain(task.id);
          }}
          onClose={(side) => void closeSideTaskTab(task.id, side)}
          onAdd={() => void createSideTask(task.id)}
        />
      )}
      <TaskHeader task={viewedTask} />

      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            data-testid="chat-drop-zone"
            data-drag-over={chatDragOver ? 'true' : 'false'}
            className="qv-drop-zone"
            onDragEnter={handleChatDragEnter}
            onDragOver={handleChatDragOver}
            onDragLeave={handleChatDragLeave}
            onDrop={(e) => void handleChatDrop(e)}
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
            }}
          >
            {!viewedTask.loaded && viewedTask.messages.length === 0 ? (
              <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
                <LoadingState
                  testId="chat-task-loading"
                  label={t('s21_2.loading.conversation')}
                  hint={bootSlow ? t('s21_2.loading.slowBoot') : undefined}
                  skeletonLines={3}
                />
              </div>
            ) : (
              <TranscriptView
                ref={transcriptRef}
                messages={viewedTask.messages}
                sessionId={viewedTask.id}
                modelId={viewedTask.modelId}
                onAwayFromBottomChange={setAwayFromBottom}
              />
            )}
            {chatDragOver && (
              <div data-testid="chat-drop-overlay" className="qv-drop-overlay">
                <Upload size={22} style={{ color: 'var(--accent)' }} />
                <span>{t('composer.dropChatHint')}</span>
              </div>
            )}
          </div>

          <div className="s28-chat-bottom">
            <div className="s28-attention-slot" data-testid="s28-attention-slot">
              <ApprovalBanner taskId={viewedTask.id} />
              <PlanCard taskId={viewedTask.id} />
              <TodoPlanPanel taskId={viewedTask.id} />
              <ChangesPanel taskId={viewedTask.id} busy={viewedTask.status === 'running' || viewedTask.status === 'waiting'} />
              <BackgroundTasksPill />
              <SkillSuggestionCard task={viewedTask} />
            </div>
            <div className="s28-chat-composer">
              <Composer
                mode="chat"
                draftKey={viewedTask.id}
                isStreaming={viewedTask.status === 'running' || viewedTask.status === 'waiting'}
                contextPercent={viewedTask.contextPercent}
                permissionLocked={Boolean(viewedTask.sideTask)}
                lockedPermissionMode={viewedTask.permissionMode}
                onSend={(prompt, attachments) => sendMessageToTask(viewedTask.id, prompt, attachments)}
                onStop={() => stopTask(viewedTask.id)}
                queuedCount={viewedTask.queuedPrompts.length}
                onClearQueue={() => clearQueue(viewedTask.id)}
                queuedPrompts={viewedTask.queuedPrompts.map((q) => q.prompt)}
                onRemoveQueued={(index) => removeQueued(viewedTask.id, index)}
                onScrollToBottom={awayFromBottom ? () => transcriptRef.current?.scrollToBottom() : undefined}
                onCompact={() => {
                  if (viewedTask.sideTask) {
                    return useSessionStore
                      .getState()
                      .compactTask(viewedTask.id)
                      .then(() => true);
                  }
                  return contextActions.compact();
                }}
                onClear={viewedTask.sideTask ? undefined : () => void contextActions.clear()}
              />
            </div>
            <StatusBar task={viewedTask} />
          </div>
        </div>

        <RightDock />
      </div>
    </div>
  );
};
