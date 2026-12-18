import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Quote, Sparkles } from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import { useSessionStore } from '../../store/sessionStore';

interface SelectionState {
  text: string;
  left: number;
  top: number;
}

export interface SelectionQuickActionsProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  sessionId?: string | null;
}

/** Floating quick-action pill above non-empty transcript text selection: Copy, Quote, Explain. */
export const SelectionQuickActions: React.FC<SelectionQuickActionsProps> = ({
  containerRef,
  sessionId,
}) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const sendMessageToTask = useSessionStore((s) => s.sendMessageToTask);
  const [sel, setSel] = useState<SelectionState | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const readSelection = useCallback(() => {
    const container = containerRef.current;
    const s = window.getSelection();
    if (!container || !s || s.isCollapsed || s.rangeCount === 0) {
      setSel(null);
      return;
    }
    const text = s.toString().trim();
    if (!text) {
      setSel(null);
      return;
    }
    const anchor = s.anchorNode;
    const focus = s.focusNode;
    if (!anchor || !focus || !container.contains(anchor) || !container.contains(focus)) {
      setSel(null);
      return;
    }
    const rect = s.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setSel(null);
      return;
    }
    const left = Math.max(16, Math.min(window.innerWidth - 260, rect.left + rect.width / 2 - 120));
    const top = Math.max(48, rect.top - 40);
    setSel({ text, left, top });
  }, [containerRef]);

  useEffect(() => {
    const handleUp = () => window.setTimeout(readSelection, 10);
    const handleScroll = () => setSel(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSel(null);
    };
    document.addEventListener('mouseup', handleUp);
    document.addEventListener('keyup', handleUp);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mouseup', handleUp);
      document.removeEventListener('keyup', handleUp);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('keydown', handleKey);
    };
  }, [readSelection]);

  if (!sel) return null;

  const clearSelection = () => {
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(sel.text);
      pushToast(t('s26.selection.copiedToast'), 'info');
    } catch {
      // ignore clipboard restriction
    }
    clearSelection();
  };

  const handleQuote = () => {
    const quoted = sel.text
      .split(/\r?\n/)
      .map((line) => `> ${line}`)
      .join('\n');
    window.dispatchEvent(
      new CustomEvent('skein:composer-insert', { detail: { text: `${quoted}\n\n`, focus: true } }),
    );
    clearSelection();
  };

  const handleExplain = () => {
    const excerpt = sel.text.slice(0, 1200);
    const prompt = `${t('s26.selection.explainPrefix')}\n\n> ${excerpt.replace(/\n/g, '\n> ')}`;
    if (sessionId) {
      void sendMessageToTask(sessionId, prompt);
    } else {
      window.dispatchEvent(
        new CustomEvent('skein:composer-insert', { detail: { text: prompt, focus: true } }),
      );
    }
    clearSelection();
  };

  const onBarKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      clearSelection();
      containerRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    const buttons = Array.from(barRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    if (buttons.length === 0) return;
    e.preventDefault();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : (at + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div
      ref={barRef}
      className="qv-selection-bar"
      data-testid="selection-quick-actions"
      role="toolbar"
      aria-label={t('s26.selection.toolbarLabel')}
      aria-orientation="horizontal"
      style={{ left: sel.left, top: sel.top }}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={onBarKeyDown}
    >
      <button type="button" data-testid="selection-action-copy" onClick={() => void handleCopy()}>
        <Copy size={12} aria-hidden="true" />
        <span>{t('s26.selection.copy')}</span>
      </button>
      <button type="button" data-testid="selection-action-quote" onClick={handleQuote}>
        <Quote size={12} aria-hidden="true" />
        <span>{t('s26.selection.quote')}</span>
      </button>
      <button type="button" data-testid="selection-action-explain" onClick={handleExplain}>
        <Sparkles size={12} aria-hidden="true" />
        <span>{t('s26.selection.explain')}</span>
      </button>
    </div>
  );
};
