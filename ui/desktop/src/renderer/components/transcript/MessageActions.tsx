import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, FileText, GitBranchPlus, MessageSquarePlus, Pencil, RotateCcw } from 'lucide-react';
import { useBranchFromMessage } from './MessageContextMenu';
import { createSideTask, rootTaskId } from '../../utils/sideTaskActions';
import type { TranscriptMessage } from '../../../shared/chat';
import { findLastUserMessageIndex } from '../../../shared/turnRecovery';
import { markdownToPlainText, messageMarkdown, retrySourceIndex } from '../../../shared/messageText';
import { isTaskBusy, useSessionStore } from '../../store/sessionStore';
import { useAppStore } from '../../store/appStore';
import { useSettingsStore } from '../../store/settingsStore';
import { formatMessageTime, formatTurnTokens } from '../../../shared/messageText';

type Props = {
  messages: TranscriptMessage[];
  index: number;
  sessionId?: string;
};

/** Copy (markdown / plain text) and Retry under a finished message. */
export function MessageActions({ messages, index, sessionId }: Props) {
  const { t } = useTranslation();
  const msg = messages[index];
  const task = useSessionStore((s) => (sessionId ? s.tasks.find((x) => x.id === sessionId) : undefined));
  const sendMessageToTask = useSessionStore((s) => s.sendMessageToTask);
  const pushToast = useAppStore((s) => s.pushToast);
  const [copied, setCopied] = useState<'md' | 'text' | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const display = useSettingsStore((s) => s.settings.taskRuntime.conversationDisplay);
  const { branch } = useBranchFromMessage(sessionId);
  const markdown = messageMarkdown(msg.blocks as Array<{ type: string; text?: string }>);
  if (msg.status === 'streaming') return null;
  const time = display.showTimestamps ? formatMessageTime(msg.timestamp) : '';
  const tokens = display.showTokenUsage && msg.role === 'assistant' ? formatTurnTokens(msg.usage) : '';
  if (!markdown && !time && !tokens) return null;

  const copy = async (kind: 'md' | 'text') => {
    await navigator.clipboard.writeText(kind === 'md' ? markdown : markdownToPlainText(markdown));
    setCopied(kind);
    setTimeout(() => setCopied(null), 1400);
  };

  const sourceIdx = msg.role === 'assistant' ? retrySourceIndex(messages, index) : -1;
  const isLastUser = msg.role === 'user' && index === findLastUserMessageIndex(messages);
  const busy = !task || isTaskBusy(task);
  const retry = () => {
    if (!sessionId || sourceIdx < 0 || busy) return;
    const src = messages[sourceIdx];
    const prompt = messageMarkdown(src.blocks as Array<{ type: string; text?: string }>);
    void sendMessageToTask(sessionId, prompt, src.attachments ?? []).catch((err: unknown) =>
      pushToast(err instanceof Error ? err.message : String(err), 'error'),
    );
  };
  const submitEdit = () => {
    const trimmed = draftText.trim();
    if (!sessionId || busy || !trimmed) return;
    setEditing(false);
    void sendMessageToTask(sessionId, trimmed)
      .then(() => {
        pushToast(t('s26.recovery.editedSentToast'), 'success');
      })
      .catch((err: unknown) =>
        pushToast(err instanceof Error ? err.message : String(err), 'error'),
      );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="message-actions" data-testid="message-actions" data-role={msg.role}>
        {markdown && (<>
        <button type="button" className="message-action" data-testid="message-copy-md" title={t('messageActions.copyMarkdown')} aria-label={t('messageActions.copyMarkdown')} onClick={() => void copy('md')}>
          {copied === 'md' ? <Check size={13} /> : <Copy size={13} />}
        </button>
        <button type="button" className="message-action" data-testid="message-copy-text" title={t('messageActions.copyText')} aria-label={t('messageActions.copyText')} onClick={() => void copy('text')}>
          {copied === 'text' ? <Check size={13} /> : <FileText size={13} />}
        </button>
        {sessionId && (
          <button
            type="button"
            className="message-action"
            data-testid="message-side-task"
            title={t('s22a.sideTasks.askInSideHint')}
            aria-label={t('s22a.sideTasks.askInSide')}
            onClick={() => {
              const parentId = rootTaskId(task) ?? sessionId;
              void createSideTask(parentId, { selectedMessage: markdown });
            }}
          >
            <MessageSquarePlus size={13} />
          </button>
        )}
        {isLastUser && sessionId && (
          <button
            type="button"
            className="message-action"
            data-testid="message-edit-btn"
            disabled={busy}
            title={busy ? t('taskActions.stopFirst') : t('s26.recovery.editLast')}
            aria-label={t('s26.recovery.editLast')}
            onClick={() => {
              setDraftText(markdown);
              setEditing((prev) => !prev);
            }}
          >
            <Pencil size={13} />
          </button>
        )}
        {sourceIdx >= 0 && (
          <button
            type="button"
            className="message-action"
            data-testid="message-retry"
            disabled={busy}
            title={busy ? t('messageActions.retryBusy') : t('messageActions.retry')}
            aria-label={t('messageActions.retry')}
            onClick={retry}
          >
            <RotateCcw size={13} />
          </button>
        )}
        {msg.role === 'assistant' && sessionId && (
          <button
            type="button"
            className="message-action"
            data-testid="message-branch"
            disabled={busy}
            title={busy ? t('taskActions.stopFirst') : t('branch.fromHere')}
            aria-label={t('branch.fromHere')}
            onClick={() => void branch(index)}
          >
            <GitBranchPlus size={13} />
          </button>
        )}
        </>)}
        {time && <span className="message-meta" data-testid="message-time">{time}</span>}
        {tokens && <span className="message-meta" data-testid="message-tokens">{tokens}</span>}
      </div>

      {editing && (
        <div
          data-testid="message-edit-box"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: 8,
            borderRadius: 8,
            background: 'var(--bg-raised)',
            border: '1px solid var(--border-subtle)',
            maxWidth: 560,
            marginLeft: 'auto',
          }}
        >
          <textarea
            autoFocus
            className="qv-input"
            data-testid="message-edit-input"
            rows={3}
            style={{ height: 'auto', minHeight: 56, padding: '6px 8px', resize: 'vertical' }}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className="qv-btn"
              data-testid="message-edit-cancel"
              onClick={() => setEditing(false)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="qv-btn qv-btn-primary"
              data-testid="message-edit-send"
              disabled={!draftText.trim() || busy}
              onClick={submitEdit}
            >
              {t('s26.recovery.sendEdited')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
