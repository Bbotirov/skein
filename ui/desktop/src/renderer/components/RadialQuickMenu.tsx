import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  Bot,
  Brain,
  Copy,
  Cpu,
  Eye,
  FilePlus2,
  Folder,
  FolderTree,
  Minimize2,
  Plus,
  Settings,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  computeRadialPosition,
  getQuickActionsForContext,
  isEditableOrSelectionTarget,
  type QuickActionContext,
  type QuickActionDefinition,
  type QuickActionIconName,
} from '../../shared/quickActions';
import { useAppStore } from '../store/appStore';
import { isTaskBusy, useSessionStore } from '../store/sessionStore';
import { executeQuickAction } from '../utils/quickActionRunner';

// Nine Russian labels only stop overlapping from this radius up.
const RADIAL_RADIUS = 150;

function renderQuickIcon(icon: QuickActionIconName) {
  switch (icon) {
    case 'eye':
      return <Eye size={14} />;
    case 'copy':
      return <Copy size={14} />;
    case 'folder':
      return <Folder size={14} />;
    case 'filePlus':
      return <FilePlus2 size={14} />;
    case 'sparkles':
      return <Sparkles size={14} />;
    case 'plus':
      return <Plus size={14} />;
    case 'terminal':
      return <Terminal size={14} />;
    case 'folderTree':
      return <FolderTree size={14} />;
    case 'bot':
      return <Bot size={14} />;
    case 'cpu':
      return <Cpu size={14} />;
    case 'brain':
      return <Brain size={14} />;
    case 'settings':
      return <Settings size={14} />;
    case 'minimize':
      return <Minimize2 size={14} />;
  }
}

interface RadialState {
  cx: number;
  cy: number;
  ctx: QuickActionContext;
  items: QuickActionDefinition[];
}

export const RadialQuickMenu: React.FC = () => {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<RadialState | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openedViaKeyboardRef = useRef(false);

  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const tasks = useSessionStore((s) => s.tasks);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const openModal = useAppStore((s) => s.openModal);

  useEffect(() => {
    const buildContextFromElement = (target: EventTarget | null): QuickActionContext => {
      const el = target instanceof Element ? target : null;
      const fileEl = el?.closest?.('[data-radial-file]');
      const filePath = fileEl?.getAttribute('data-radial-file') ?? undefined;
      const task = activeTaskId ? tasks.find((tk) => tk.id === activeTaskId) : undefined;
      const wsPath = workspaces.find((w) => w.id === activeWorkspaceId)?.path;
      return {
        kind: filePath ? 'file' : activeTaskId ? 'task' : 'workspace',
        filePath,
        cwd: wsPath ?? task?.cwd,
        taskId: activeTaskId,
        taskBusy: task ? isTaskBusy(task) : false,
      };
    };

    const openAt = (x: number, y: number, target: EventTarget | null, viaKeyboard = false) => {
      openedViaKeyboardRef.current = viaKeyboard;
      openerRef.current =
        viaKeyboard && document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
      const ctx = buildContextFromElement(target);
      const items = getQuickActionsForContext(ctx);
      if (items.length === 0) return;
      const pos = computeRadialPosition(
        x,
        y,
        window.innerWidth,
        window.innerHeight,
        RADIAL_RADIUS + 46,
      );
      setActiveIndex(0);
      setMenu({ cx: pos.cx, cy: pos.cy, ctx, items });
    };

    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || openModal !== 'none') return;
      const sel = window.getSelection()?.toString() ?? '';
      const tgt =
        e.target instanceof Element
          ? {
              tagName: e.target.tagName,
              isContentEditable: (e.target as HTMLElement).isContentEditable,
              closest: (s: string) => (e.target as Element).closest(s),
            }
          : null;
      if (isEditableOrSelectionTarget(tgt, sel)) return;
      // Avoid intercepting inside popovers, dropdown menus, or sidebar item rows
      if (
        e.target instanceof Element &&
        e.target.closest('.menu-popup, .qv-modal, [role="menu"], [role="dialog"]')
      ) {
        return;
      }
      e.preventDefault();
      openAt(e.clientX, e.clientY, e.target);
    };

    const focusNode = (idx: number) => {
      const nodes = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      nodes?.[idx]?.focus();
    };

    const claimKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (menu) {
        if (e.key === 'Escape') {
          claimKey(e);
          setMenu(null);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          claimKey(e);
          const next = (activeIndex + 1) % menu.items.length;
          setActiveIndex(next);
          focusNode(next);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          claimKey(e);
          const prev = (activeIndex - 1 + menu.items.length) % menu.items.length;
          setActiveIndex(prev);
          focusNode(prev);
          return;
        }
        if (e.key === 'Tab') {
          claimKey(e);
          const next = (activeIndex + (e.shiftKey ? -1 : 1) + menu.items.length) % menu.items.length;
          setActiveIndex(next);
          focusNode(next);
          return;
        }
        if (e.key === 'Enter') {
          claimKey(e);
          const item = menu.items[activeIndex];
          const ctx = menu.ctx;
          setMenu(null);
          if (item) void executeQuickAction(item.id, ctx);
          return;
        }
        return;
      }

      if (openModal !== 'none') return;
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        if (e.defaultPrevented) return;
        const active = document.activeElement;
        const sel = window.getSelection()?.toString() ?? '';
        const tgt =
          active instanceof Element
            ? {
                tagName: active.tagName,
                isContentEditable: (active as HTMLElement).isContentEditable,
                closest: (s: string) => active.closest(s),
              }
            : null;
        if (isEditableOrSelectionTarget(tgt, sel)) return;
        e.preventDefault();
        openAt(window.innerWidth / 2, window.innerHeight / 2, active, true);
      }
    };

    window.addEventListener('contextmenu', onContextMenu);
    // An open menu owns the keyboard: a focused approval banner would otherwise swallow Escape.
    const capture = menu !== null;
    window.addEventListener('keydown', onKeyDown, capture);
    return () => {
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown, capture);
    };
  }, [menu, activeIndex, activeTaskId, tasks, workspaces, activeWorkspaceId, openModal]);

  useEffect(() => {
    if (!menu) return undefined;
    const menuEl = menuRef.current;
    const viaKeyboard = openedViaKeyboardRef.current;
    const timer = viaKeyboard
      ? window.setTimeout(() => {
          menuEl?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
        }, 0)
      : null;
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      if (!viaKeyboard) return;
      const active = document.activeElement;
      if (!active || active === document.body || (menuEl && menuEl.contains(active))) {
        openerRef.current?.focus();
      }
    };
  }, [menu]);

  if (!menu) return null;

  const activeItem = menu.items[activeIndex] ?? menu.items[0];
  const containerSize = (RADIAL_RADIUS + 54) * 2;
  const center = containerSize / 2;

  return createPortal(
    <div
      data-testid="radial-menu-backdrop"
      className="radial-backdrop"
      onMouseDown={() => setMenu(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={menuRef}
        role="menu"
        aria-label={t('s26.radial.ariaLabel')}
        data-testid="radial-menu"
        data-context={menu.ctx.kind}
        className="radial-menu-ring"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          left: menu.cx - center,
          top: menu.cy - center,
          width: containerSize,
          height: containerSize,
        }}
      >
        <div className="radial-menu-hub" data-testid="radial-menu-hub">
          {activeItem && renderQuickIcon(activeItem.icon)}
          <span className="radial-hub-label">
            {activeItem ? t(activeItem.labelKey) : t('s26.radial.hubTitle')}
          </span>
          {activeItem?.shortcut && (
            <span className="radial-hub-shortcut">{activeItem.shortcut}</span>
          )}
        </div>

        {menu.items.map((item, idx) => {
          const angle = (2 * Math.PI * idx) / menu.items.length - Math.PI / 2;
          const x = center + Math.cos(angle) * RADIAL_RADIUS;
          const y = center + Math.sin(angle) * RADIAL_RADIUS;
          const selected = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              data-testid={`radial-item-${item.id}`}
              data-selected={selected}
              className="radial-menu-node"
              title={item.shortcut ? `${t(item.labelKey)} (${item.shortcut})` : t(item.labelKey)}
              style={{
                left: x,
                top: y,
              }}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => {
                const ctx = menu.ctx;
                setMenu(null);
                void executeQuickAction(item.id, ctx);
              }}
            >
              {renderQuickIcon(item.icon)}
              <span className="radial-node-label">{t(item.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
};
