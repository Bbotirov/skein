import React, { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import type { TranscriptMessage } from '../../../shared/chat';
import { useAppStore } from '../../store/appStore';
import { UserMessage } from './UserMessage';
import { AssistantVideoArtifacts } from './AssistantVideoArtifacts';
import { AnnotatedImageArtifact } from './AnnotatedImageArtifact';
import { InteractiveUiArtifactCard } from './InteractiveUiArtifacts';
import { ToolGroup } from './ToolGroup';
import { ThinkingIndicator } from './ThinkingIndicator';
import { MarkdownContent } from './MarkdownContent';
import { SubagentCard } from './SubagentCard';
import { useSettingsStore } from '../../store/settingsStore';
import { splitToolsForSubagents } from './subagentGrouping';
import { pickSubagentColor, subagentColorsForMessages } from './subagentColors';
import { TurnHooks } from './TurnHooks';
import { matchHookTurn, useHooksStore } from '../../store/hooksStore';
import { SKEIN_HOOKS_PLUGIN_NAME } from '../../../shared/hooks';
import { MessageActions } from './MessageActions';
import { MessageContextMenu } from './MessageContextMenu';
import { InlineSources } from './InlineSources';
import { TurnSummary } from './TurnSummary';
import { SelectionQuickActions } from './SelectionQuickActions';
import { isTaskBusy, useSessionStore } from '../../store/sessionStore';
import { RESUME_AFTER_STOP_PROMPT, buildRetryToolPrompt } from '../../../shared/turnRecovery';

export interface TranscriptViewHandle {
  scrollToBottom: () => void;
}

export interface TranscriptViewProps {
  messages: TranscriptMessage[];
  sessionId?: string;
  modelId?: string;
  /** Called when the reader scrolls away from the newest message or comes back to it. */
  onAwayFromBottomChange?: (away: boolean) => void;
}

export const TranscriptView = React.forwardRef<TranscriptViewHandle, TranscriptViewProps>(
  ({ messages, sessionId, modelId, onAwayFromBottomChange }, ref) => {
    const { t } = useTranslation();
    const parentRef = useRef<HTMLDivElement>(null);
    const stickToBottomRef = useRef(true);
    const layoutWideSplit = useAppStore((s) => s.layoutWideSplit);
    const subagentsVisible = useSettingsStore(
      (s) => s.settings.taskRuntime.feed?.subagents?.visibility !== 'hidden',
    );

    const subagentColors = useMemo(() => subagentColorsForMessages(messages), [messages]);
    const hookTurns = useHooksStore((s) => (sessionId ? s.turnsBySession[sessionId] : undefined));
    const hooksSnapshot = useHooksStore((s) => s.snapshot);
    const loadHookTurns = useHooksStore((s) => s.loadTurns);
    const loadHooksSnapshot = useHooksStore((s) => s.loadSnapshot);
    const doneCount = messages.filter((m) => m.role === 'assistant' && m.status !== 'streaming').length;
    useEffect(() => {
      if (sessionId) void loadHookTurns(sessionId);
    }, [sessionId, doneCount, loadHookTurns]);
    useEffect(() => {
      if (!hooksSnapshot) void loadHooksSnapshot();
    }, [hooksSnapshot, loadHooksSnapshot]);
    const hookTurnByMessage = useMemo(() => {
      const out = new Map<string, ReturnType<typeof matchHookTurn>>();
      const seen = new Map<string, number>();
      let lastUser = '';
      let occurrence = 0;
      for (const m of messages) {
        if (m.role === 'user') {
          lastUser = m.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n').replace(/\s+/g, ' ').trim();
          occurrence = seen.get(lastUser) ?? 0;
          seen.set(lastUser, occurrence + 1);
        } else if (lastUser && m.status !== 'streaming') {
          out.set(m.id, matchHookTurn(hookTurns ?? [], lastUser, occurrence));
        }
      }
      return out;
    }, [messages, hookTurns]);
    const lastDoneAssistantId = [...messages].reverse().find((m) => m.role === 'assistant' && m.status !== 'streaming')?.id;
    const skeinHooks = hooksSnapshot?.plugins.find((p) => p.name === SKEIN_HOOKS_PLUGIN_NAME);
    const hooksEmptyNote = !hooksSnapshot
      ? undefined
      : !hooksSnapshot.available
        ? hooksSnapshot.unavailableReason
        : skeinHooks && !skeinHooks.enabled
          ? t('s24i.misc.hooksOff')
          : t('s24i.misc.hooksNone');

    const virtualizer = useVirtualizer({
      count: messages.length,
      getScrollElement: () => parentRef.current,
      estimateSize: () => 92,
      overscan: 10,
    });

    const scrollToBottom = () => {
      if (messages.length === 0) return;
      stickToBottomRef.current = true;
      onAwayFromBottomChange?.(false);
      virtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
      const el = parentRef.current;
      if (el) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    };

    useImperativeHandle(ref, () => ({ scrollToBottom }));

    const pushToast = useAppStore((s) => s.pushToast);
    const activeTask = useSessionStore((s) => (sessionId ? s.tasks.find((x) => x.id === sessionId) : undefined));
    const sendMessageToTask = useSessionStore((s) => s.sendMessageToTask);
    const turnBusy = !activeTask || isTaskBusy(activeTask);
    const retryTool = (tool: Parameters<typeof buildRetryToolPrompt>[0]) => {
      if (!sessionId || turnBusy) return;
      void sendMessageToTask(sessionId, buildRetryToolPrompt(tool)).catch((err: unknown) =>
        pushToast(err instanceof Error ? err.message : String(err), 'error'),
      );
    };
    const explainDiff = (diff: { filePath: string; before: string; after: string }) => {
      if (!sessionId || turnBusy) return;
      const prompt = `Explain the diff in "${diff.filePath}" clearly and concisely (intent, impact, edge cases).`;
      void sendMessageToTask(sessionId, prompt).catch((err: unknown) =>
        pushToast(err instanceof Error ? err.message : String(err), 'error'),
      );
    };
    const resumeStoppedTurn = () => {
      if (!sessionId || turnBusy) return;
      void sendMessageToTask(sessionId, RESUME_AFTER_STOP_PROMPT).catch((err: unknown) =>
        pushToast(err instanceof Error ? err.message : String(err), 'error'),
      );
    };

    const searchFocus = useSessionStore((s) => s.searchFocus);
    // The needle, not a message id: replaying a session after navigation gives messages new ids.
    const [flashNeedle, setFlashNeedle] = React.useState<string | null>(null);
    const [contextMenu, setContextMenu] = React.useState<{ index: number; left: number; top: number } | null>(null);
    const [flashing, setFlashing] = React.useState(false);
    const flashIdx = useMemo(() => {
      if (!flashNeedle) return -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        const text = messages[i].blocks.map((b) => ('text' in b && typeof b.text === 'string' ? b.text : '')).join('\n');
        if (text.toLowerCase().includes(flashNeedle)) return i;
      }
      return -1;
    }, [flashNeedle, messages]);
    const flashId = flashIdx >= 0 ? messages[flashIdx].id : null;
    useEffect(() => {
      setFlashNeedle(null);
    }, [sessionId]);
    useEffect(() => {
      if (!searchFocus || !sessionId || searchFocus.taskId !== sessionId) return;
      setFlashNeedle(searchFocus.text.toLowerCase());
      setFlashing(true);
      const timer = setTimeout(() => {
        setFlashing(false);
        const st = useSessionStore.getState();
        if (st.searchFocus?.nonce === searchFocus.nonce) st.setSearchFocus(null);
      }, 2400);
      return () => clearTimeout(timer);
    }, [searchFocus, sessionId]);
    useEffect(() => {
      if (flashIdx < 0 || !flashing) return;
      stickToBottomRef.current = false;
      requestAnimationFrame(() => virtualizer.scrollToIndex(flashIdx, { align: 'center' }));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flashIdx, flashing]);

    useEffect(() => {
      if (stickToBottomRef.current && messages.length > 0) {
        const el = parentRef.current;
        if (el) {
          requestAnimationFrame(() => {
            el.scrollTop = el.scrollHeight;
          });
        }
      }
    }, [messages]);

    // Late content (images through the proxy, hook rows) grows the list after the messages settle.
    const innerRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
      const inner = innerRef.current;
      const el = parentRef.current;
      if (!inner || !el || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
      });
      ro.observe(inner);
      return () => ro.disconnect();
    }, []);

    const handleScroll = () => {
      const el = parentRef.current;
      if (!el) return;
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const atBottom = distanceFromBottom < 80;
      if (atBottom !== stickToBottomRef.current) onAwayFromBottomChange?.(!atBottom);
      stickToBottomRef.current = atBottom;
    };

    return (
      <div
        ref={parentRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: '14px var(--chat-pad-x, 24px) 18px',
        }}
      >
        <div
          ref={innerRef}
          className="selectable-text"
          style={{
            maxWidth: layoutWideSplit ? '100%' : 'var(--content-max-width)',
            margin: '0 auto',
            position: 'relative',
            height: `${virtualizer.getTotalSize()}px`,
            fontFamily: 'var(--font-active)',
            fontSize: 'var(--chat-font-size)',
            lineHeight: 'var(--chat-line-height)',
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const msg = messages[virtualRow.index];
            return (
              <div
                key={msg.id}
                data-index={virtualRow.index}
                data-testid="transcript-message"
                data-role={msg.role}
                data-search-hit={flashId === msg.id ? 'true' : undefined}
                className={flashing && flashId === msg.id ? 'search-flash' : undefined}
                ref={virtualizer.measureElement}
                onContextMenu={(e) => {
                  if (!sessionId || msg.status === 'streaming') return;
                  const selection = window.getSelection()?.toString() ?? '';
                  if (selection.trim()) return;
                  e.preventDefault();
                  setContextMenu({
                    index: virtualRow.index,
                    left: Math.min(e.clientX, window.innerWidth - 270),
                    top: Math.min(e.clientY, window.innerHeight - 100),
                  });
                }}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                  paddingBottom: 16,
                }}
              >
                {msg.role === 'user' ? (
                  <UserMessage
                    text={msg.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n')}
                    attachments={msg.attachments}
                    sessionId={sessionId}
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {msg.blocks.map((block, bIdx) => {
                      if (block.type === 'thinking') {
                        return (
                          <ThinkingIndicator
                            key={`${msg.id}-th-${bIdx}`}
                            phrase={block.phrase}
                            text={block.text}
                            active={block.active}
                          />
                        );
                      }
                      if (block.type === 'tool_group') {
                        const { subagentTools, otherTools } = splitToolsForSubagents(
                          block.tools,
                          subagentsVisible && Boolean(sessionId),
                        );
                        if (subagentTools.length === 0) {
                          return (
                            <ToolGroup
                              key={block.id}
                              status={block.status}
                              startedAt={block.startedAt}
                              tools={block.tools}
                              sessionId={sessionId}
                              turnModel={msg.metrics?.modelId || modelId}
                              onRetryTool={sessionId ? retryTool : undefined}
                              onExplainDiff={sessionId ? explainDiff : undefined}
                              busy={turnBusy}
                            />
                          );
                        }
                        return (
                          <div key={block.id} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            {otherTools.length > 0 && (
                              <ToolGroup
                                status={otherTools.some((x) => x.status === 'running') ? 'running' : 'done'}
                                startedAt={block.startedAt}
                                tools={otherTools}
                                sessionId={sessionId}
                                turnModel={msg.metrics?.modelId || modelId}
                                onRetryTool={sessionId ? retryTool : undefined}
                                onExplainDiff={sessionId ? explainDiff : undefined}
                                busy={turnBusy}
                              />
                            )}
                            <div data-testid="subagents-inline" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                              {subagentTools.map((tool) => (
                                <SubagentCard
                                  key={tool.id}
                                  parentSessionId={sessionId as string}
                                  tool={tool}
                                  color={pickSubagentColor(subagentColors, tool).hex}
                                  colorTo={pickSubagentColor(subagentColors, tool).to}
                                  fallbackStartedAt={block.startedAt}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      }
                      if (block.type === 'notice') {
                        return (
                          <div
                            key={`${msg.id}-nt-${bIdx}`}
                            data-testid={`notice-${block.kind}`}
                            role="status"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              fontSize: 12,
                              color: 'var(--text-muted)',
                              padding: '4px 10px',
                              borderLeft: `2px solid ${block.kind === 'retry' ? 'var(--warning, #c9a227)' : 'var(--border-strong, #555)'}`,
                            }}
                          >
                            {block.text}
                          </div>
                        );
                      }
                      if (block.type === 'artifact') {
                        if (block.artifactKind === 'annotated-image') {
                          return (
                            <AnnotatedImageArtifact
                              key={block.id}
                              path={block.path}
                              name={block.name}
                              size={block.size}
                              annotationCount={block.annotationCount}
                              sessionId={sessionId}
                            />
                          );
                        }
                        if (block.artifactKind === 'interactive-ui') {
                          return (
                            <InteractiveUiArtifactCard
                              key={block.id}
                              artifact={{
                                id: block.id,
                                title: block.title ?? block.name,
                                path: block.path,
                              }}
                              sessionId={sessionId}
                            />
                          );
                        }
                        return null;
                      }
                      return <MarkdownContent key={`${msg.id}-tx-${bIdx}`} content={block.text} streaming={msg.status === 'streaming'} />;
                    })}

                    <AssistantVideoArtifacts message={msg} sessionId={sessionId} cwd={activeTask?.cwd} />
                    <InlineSources message={msg} />
                    <TurnSummary message={msg} />
                    {hookTurnByMessage.has(msg.id) && (
                      <TurnHooks
                        turn={hookTurnByMessage.get(msg.id) ?? null}
                        emptyNote={msg.id === lastDoneAssistantId ? hooksEmptyNote : undefined}
                      />
                    )}
                    {msg.status === 'aborted' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        <span>{t('s24i.misc.generationStopped')}</span>
                        {sessionId && (
                          <button
                            type="button"
                            className="qv-btn"
                            data-testid="turn-resume-btn"
                            disabled={turnBusy}
                            style={{ height: 24, padding: '0 8px', fontSize: 11.5, fontStyle: 'normal' }}
                            onClick={resumeStoppedTurn}
                          >
                            {t('s26.recovery.resume')}
                          </button>
                        )}
                      </div>
                    )}
                    {msg.status === 'error' && msg.errorMessage && (
                      <div
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          background: 'var(--danger-dim)',
                          color: 'var(--danger-soft)',
                          fontSize: 12.5,
                        }}
                      >
                        {msg.errorMessage}
                      </div>
                    )}
                  </div>
                )}
                <MessageActions messages={messages} index={virtualRow.index} sessionId={sessionId} />
              </div>
            );
          })}
        </div>
        {contextMenu && messages[contextMenu.index] && (
          <MessageContextMenu
            messages={messages}
            index={contextMenu.index}
            sessionId={sessionId}
            position={{ left: contextMenu.left, top: contextMenu.top }}
            onClose={() => setContextMenu(null)}
          />
        )}
        <SelectionQuickActions containerRef={parentRef} sessionId={sessionId} />
      </div>
    );
  },
);

TranscriptView.displayName = 'TranscriptView';
