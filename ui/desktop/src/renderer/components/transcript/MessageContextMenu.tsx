import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, GitBranchPlus, MessageSquarePlus } from 'lucide-react';
import { isTaskBusy, useSessionStore } from '../../store/sessionStore';
import { useAppStore } from '../../store/appStore';
import { createSideTask, rootTaskId } from '../../utils/sideTaskActions';
import { messageMarkdown } from '../../../shared/messageText';
import type { TranscriptMessage } from '../../../shared/chat';

/** Starts a branch task from a transcript message; shared by the hover action and the right-click menu. */
export function useBranchFromMessage(sessionId: string | undefined) {
  const { t } = useTranslation();
  const branchTask = useSessionStore((s) => s.branchTask);
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);
  const task = useSessionStore((s) => (sessionId ? s.tasks.find((x) => x.id === sessionId) : undefined));
  const busy = !task || isTaskBusy(task);
  const branch = async (index: number) => {
    if (!sessionId || busy) return;
    try {
      const id = await branchTask(sessionId, index);
      navigate('chat', { taskId: id });
      pushToast(t('branch.created'), 'success');
      setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-testid="composer-drop-zone"] textarea')?.focus(), 120);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };
  return { branch, busy };
}

type Props = {
  messages: TranscriptMessage[];
  index: number;
  sessionId?: string;
  position: { left: number; top: number };
  onClose: () => void;
};

export function MessageContextMenu({ messages, index, sessionId, position, onClose }: Props) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const { branch, busy } = useBranchFromMessage(sessionId);
  const msg = messages[index];
  const sourceTask = useSessionStore((s) => (sessionId ? s.tasks.find((x) => x.id === sessionId) : undefined));
  const sideParentId = rootTaskId(sourceTask) ?? sessionId ?? null;

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);

  const markdown = msg ? messageMarkdown(msg.blocks as Array<{ type: string; text?: string }>) : '';
  return (
    <div ref={ref} className="menu-popup" data-testid="message-context-menu" style={{ position: 'fixed', left: position.left, top: position.top, minWidth: 250, zIndex: 300 }}>
      {markdown && (
        <button
          type="button"
          className="menu-item"
          data-testid="message-context-copy"
          onClick={() => {
            void navigator.clipboard.writeText(markdown);
            onClose();
          }}
        >
          <span className="menu-item-left">
            <Copy size={14} />
            <span>{t('messageActions.copyMarkdown')}</span>
          </span>
        </button>
      )}
      <button
        type="button"
        className="menu-item"
        data-testid="message-context-branch"
        aria-disabled={busy}
        title={busy ? t('taskActions.stopFirst') : undefined}
        style={busy ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
        onClick={() => {
          if (busy) return;
          onClose();
          void branch(index);
        }}
      >
        <span className="menu-item-left">
          <GitBranchPlus size={14} />
          <span>{t('branch.fromHere')}</span>
        </span>
      </button>
      {markdown && (
        <button
          type="button"
          className="menu-item"
          data-testid="message-context-side-task"
          disabled={!sideParentId}
          title={t('s22a.sideTasks.askInSideHint')}
          onClick={() => {
            if (!sideParentId) return;
            onClose();
            void createSideTask(sideParentId, { selectedMessage: markdown });
          }}
        >
          <span className="menu-item-left">
            <MessageSquarePlus size={14} />
            <span>{t('s22a.sideTasks.askInSide')}</span>
          </span>
        </button>
      )}
    </div>
  );
}
