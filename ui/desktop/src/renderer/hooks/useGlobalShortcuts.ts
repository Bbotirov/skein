import { useEffect } from 'react';
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';
import { FILES_PANEL_NO_TASK, useAppStore } from '../store/appStore';
import { isTaskBusy, useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { usePreviewStore } from '../store/previewStore';
import { useBrowserStore } from '../store/browserStore';
import { hasOpenModalLayer } from '../components/ui/Modal';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('.xterm')) return true;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }
  return Boolean((target as HTMLElement).isContentEditable || target.closest('[contenteditable="true"]'));
}

function normalizeEventKey(rawKey: string): string {
  if (rawKey === ' ') return 'space';
  if (rawKey === 'ArrowUp') return 'up';
  if (rawKey === 'ArrowDown') return 'down';
  if (rawKey === 'ArrowLeft') return 'left';
  if (rawKey === 'ArrowRight') return 'right';
  return rawKey.toLowerCase();
}

function eventMatchesCombo(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split('+').filter(Boolean);
  if (parts.length === 0) return false;
  const keyToken = parts[parts.length - 1].toLowerCase();
  const modifiers = new Set(parts.slice(0, -1).map((p) => p.toLowerCase()));

  const wantCtrl = modifiers.has('ctrl') || modifiers.has('cmd') || modifiers.has('meta');
  const wantAlt = modifiers.has('alt');
  const wantShift = modifiers.has('shift');

  if ((e.ctrlKey || e.metaKey) !== wantCtrl) return false;
  if (e.altKey !== wantAlt) return false;
  if (e.shiftKey !== wantShift) return false;

  if (normalizeEventKey(e.key) === keyToken) return true;
  // Ctrl+Alt is AltGr on Windows and non-Latin layouts change e.key; fall back to the physical key.
  return /^[a-z]$/.test(keyToken) && e.code === `Key${keyToken.toUpperCase()}`;
}

const SHORTCUT_DEFAULTS = new Map(DEFAULT_SHORTCUTS.map((d) => [d.id, d.defaultCombo]));

export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useAppStore.getState();
      const session = useSessionStore.getState();
      const overrides = useSettingsStore.getState().settings.shortcuts ?? {};

      const matches = (id: string, fallback: string): boolean => {
        const activeCombo = overrides[id] || SHORTCUT_DEFAULTS.get(id) || fallback;
        return eventMatchesCombo(e, activeCombo);
      };

      // Behind a Modal/Sheet only the explicit exceptions still fire (Esc belongs to the layer).
      if (hasOpenModalLayer()) {
        if (matches('task.stop', 'Ctrl+Shift+X')) {
          const taskId = session.activeTaskId;
          const task = taskId ? session.tasks.find((t) => t.id === taskId) : undefined;
          if (taskId && task && isTaskBusy(task)) {
            e.preventDefault();
            session.stopTask(taskId);
          }
          return;
        }
        if (matches('system.close', 'Ctrl+W')) {
          e.preventDefault();
          void window.qoder.window.close();
          return;
        }
        if (e.key === 'F11') {
          e.preventDefault();
          void window.qoder.window.toggleFullscreen();
        }
        return;
      }

      if (e.key === 'Escape' && !e.defaultPrevented && store.openModal === 'none' && store.activeView === 'chat') {
        const taskId = session.activeTaskId;
        const task = taskId ? session.tasks.find((t) => t.id === taskId) : undefined;
        if (task && taskId && session.planByTask[taskId]?.status === 'drafting' && (task.status === 'running' || task.status === 'waiting')) {
          e.preventDefault();
          session.stopTask(taskId);
          return;
        }
      }
      if (matches('nav.settings', 'Ctrl+,')) {
        e.preventDefault();
        store.navigate('settings', { settingsTab: 'general' });
        return;
      }
      if (matches('task.new', 'Ctrl+N')) {
        e.preventDefault();
        store.navigate('new-task');
        return;
      }
      if (matches('nav.sidebar', 'Ctrl+B')) {
        e.preventDefault();
        store.toggleLeftSidebar();
        return;
      }
      if (matches('tools.files', 'Ctrl+Alt+E')) {
        e.preventDefault();
        if (store.activeView === 'settings') return;
        const sess = useSessionStore.getState();
        const key = store.activeView === 'chat' && sess.activeTaskId ? sess.activeTaskId : FILES_PANEL_NO_TASK;
        store.toggleFilesPanel(key);
        return;
      }
      if (matches('tools.terminal', 'Ctrl+Shift+J')) {
        e.preventDefault();
        if (store.activeView === 'settings') return;
        store.toggleTerminalPanel();
        return;
      }
      if (matches('nav.rightDock', 'Ctrl+Alt+B')) {
        e.preventDefault();
        store.toggleRightDock();
        return;
      }
      if (matches('task.search', 'Ctrl+Shift+F')) {
        e.preventDefault();
        store.setOpenModal('globalSearch');
        return;
      }
      if (matches('nav.back', 'Ctrl+[')) {
        e.preventDefault();
        store.goBack();
        return;
      }
      if (matches('nav.forward', 'Ctrl+]')) {
        e.preventDefault();
        store.goForward();
        return;
      }
      if (matches('nav.cycleView', 'Ctrl+Tab')) {
        e.preventDefault();
        const cycle = ['new-task', 'automations', 'my-attention', 'extensions'] as const;
        const idx = cycle.indexOf(store.activeView as (typeof cycle)[number]);
        const nextView = cycle[(idx + 1) % cycle.length];
        store.navigate(nextView);
        return;
      }
      if (matches('task.switchModel', 'Ctrl+/')) {
        e.preventDefault();
        store.setOpenModal('manageModels');
        return;
      }
      if (matches('system.quickNote', 'Ctrl+9')) {
        e.preventDefault();
        store.setOpenModal('quickNotes');
        return;
      }
      if (matches('system.close', 'Ctrl+W')) {
        e.preventDefault();
        void window.qoder.window.close();
        return;
      }
      if (matches('task.planMode', 'Shift+Tab')) {
        e.preventDefault();
        session.togglePlanMode();
        return;
      }
      if (matches('input.focus', 'Ctrl+L')) {
        e.preventDefault();
        if (store.activeView !== 'chat' && store.activeView !== 'new-task') {
          if (session.activeTaskId) store.navigate('chat', { taskId: session.activeTaskId });
          else store.navigate('new-task');
        }
        requestAnimationFrame(() => {
          document
            .querySelector<HTMLTextAreaElement>(
              '[data-testid="composer-drop-zone"] textarea, [data-testid="new-task-drop-zone"] textarea',
            )
            ?.focus();
        });
        return;
      }
      if (matches('tools.preview', 'Ctrl+Shift+V')) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        if (store.activeView === 'settings') return;
        const preview = usePreviewStore.getState();
        if (preview.open) preview.closePanel();
        else void preview.pickAndPreview();
        return;
      }
      if (matches('tools.browser', 'Ctrl+T') || eventMatchesCombo(e, 'Ctrl+Shift+B')) {
        e.preventDefault();
        if (store.activeView === 'settings') return;
        void useBrowserStore.getState().togglePanel();
        return;
      }
      if (matches('task.stop', 'Ctrl+Shift+X')) {
        const taskId = session.activeTaskId;
        const task = taskId ? session.tasks.find((t) => t.id === taskId) : undefined;
        if (taskId && task && isTaskBusy(task)) {
          e.preventDefault();
          session.stopTask(taskId);
        }
        return;
      }
      if (matches('task.compact', 'Ctrl+Shift+K')) {
        const taskId = session.activeTaskId;
        const task = taskId ? session.tasks.find((t) => t.id === taskId) : undefined;
        if (taskId && task && !isTaskBusy(task)) {
          e.preventDefault();
          void session.compactTask(taskId);
        }
        return;
      }
      if (
        e.key === '?' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !isEditableTarget(e.target) &&
        (store.openModal === 'none' || store.openModal === 'shortcutsHelp')
      ) {
        e.preventDefault();
        store.setOpenModal(store.openModal === 'shortcutsHelp' ? 'none' : 'shortcutsHelp');
        return;
      }
      if (e.key === 'F11') {
        e.preventDefault();
        void window.qoder.window.toggleFullscreen();
      }
    };

    // Capture phase so the palette opens from inside the terminal too; Ctrl+K stays the shell's
    // kill-line there, Ctrl+Shift+P works everywhere.
    const onPaletteKey = (e: KeyboardEvent) => {
      const overrides = useSettingsStore.getState().settings.shortcuts ?? {};
      const combo = overrides['nav.palette'] || SHORTCUT_DEFAULTS.get('nav.palette') || 'Ctrl+K';
      const inTerminal = e.target instanceof Element && Boolean(e.target.closest('.xterm'));
      if (!eventMatchesCombo(e, 'Ctrl+Shift+P') && !(eventMatchesCombo(e, combo) && !inTerminal)) return;
      const store = useAppStore.getState();
      const paletteOpen = store.openModal === 'commandPalette';
      if (!paletteOpen && (hasOpenModalLayer() || store.openModal !== 'none')) return;
      e.preventDefault();
      e.stopPropagation();
      store.setOpenModal(paletteOpen ? 'none' : 'commandPalette');
    };
    window.addEventListener('keydown', onPaletteKey, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onPaletteKey, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
