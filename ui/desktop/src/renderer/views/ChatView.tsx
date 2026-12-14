import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import { hasExternalFileTransfer } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { ingestDroppedOrPickedFiles } from '../utils/dndFiles';
import { TaskHeader } from '../components/TaskHeader';
import { RightDock } from '../components/RightDock';
import { Composer } from '../components/Composer';
import { BackgroundTasksPill } from '../components/BackgroundTasksPill';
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

  const navigate = useAppStore((s) => s.navigate);
  const tasks = useSessionStore((s) => s.tasks);
  const hydrated = useSessionStore((s) => s.hydrated);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const bootSlow = useAppStore((s) => s.bootSlow);
  useEffect(() => setAwayFromBottom(false), [activeTaskId]);
  const createTask = useSessionStore((s) => s.createTask);
  const sendMessageToTask = useSessionStore((s) => s.sendMessageToTask);
  const stopTask = useSessionStore((s) => s.stopTask);
  const clearQueue = useSessionStore((s) => s.clearQueue);
  const removeQueued = useSessionStore((s) => s.removeQueued);

  const task = tasks.find((x) => x.id === activeTaskId) ?? tasks.find((x) => !x.archived) ?? null;
  const contextActions = useTaskContextActions(task?.id);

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

  if (!task) {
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

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <TaskHeader task={task} />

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
            {!task.loaded && task.messages.length === 0 ? (
              <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
                <LoadingState
                  testId="chat-task-loading"
                  label={t('s21_2.loading.conversation')}
                  hint={bootSlow ? t('s21_2.loading.slowBoot') : undefined}
                  skeletonLines={3}
                />
              </div>
            ) : (
              <TranscriptView ref={transcriptRef} messages={task.messages} sessionId={task.id} modelId={task.modelId} onAwayFromBottomChange={setAwayFromBottom} />
            )}
            {chatDragOver && (
              <div data-testid="chat-drop-overlay" className="qv-drop-overlay">
                <Upload size={22} style={{ color: 'var(--accent)' }} />
                <span>{t('composer.dropChatHint')}</span>
              </div>
            )}
          </div>

          <div style={{ padding: '0 var(--chat-pad-x, 24px) 14px' }}>
            <TodoPlanPanel taskId={task.id} />
            <ChangesPanel taskId={task.id} busy={task.status === 'running' || task.status === 'waiting'} />
            <PlanCard taskId={task.id} />
            <ApprovalBanner taskId={task.id} />
            <BackgroundTasksPill />
            <Composer
              mode="chat"
              draftKey={task.id}
              isStreaming={task.status === 'running' || task.status === 'waiting'}
              contextPercent={task.contextPercent}
              onSend={(prompt, attachments) => sendMessageToTask(task.id, prompt, attachments)}
              onStop={() => stopTask(task.id)}
              queuedCount={task.queuedPrompts.length}
              onClearQueue={() => clearQueue(task.id)}
              queuedPrompts={task.queuedPrompts.map((q) => q.prompt)}
              onRemoveQueued={(index) => removeQueued(task.id, index)}
              onScrollToBottom={awayFromBottom ? () => transcriptRef.current?.scrollToBottom() : undefined}
              onCompact={() => contextActions.compact()}
              onClear={() => void contextActions.clear()}
            />
            <StatusBar task={task} />
          </div>
        </div>

        <RightDock />
      </div>
    </div>
  );
};
