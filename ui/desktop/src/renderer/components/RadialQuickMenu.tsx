import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  getQuickActionsForContext,
  isEditableOrSelectionTarget,
  type QuickActionContext,
  type QuickActionDefinition,
  type QuickActionIconName,
} from '../../shared/quickActions';
import { useAppStore } from '../store/appStore';
import { isTaskBusy, useSessionStore } from '../store/sessionStore';
import { executeQuickAction } from '../utils/quickActionRunner';
import { clampMenuPosition, type MenuPosition } from './ui/menuPosition';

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

interface QuickMenuState {
  point: MenuPosition;
  ctx: QuickActionContext;
  subject: string;
  items: QuickActionDefinition[];
}

const KEYBOARD_ANCHOR_OFFSET = 28;

function describeTarget(element: Element | null) {
  if (!element) return null;
  return {
    tagName: element.tagName,
    isContentEditable: element instanceof HTMLElement && element.isContentEditable,
    closest: (selector: string) => element.closest(selector),
  };
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** Shift+F10 behaves like a right click on whatever holds focus, so rows open their own menus. */
function openContextMenuFromKeyboard(): void {
  const active = document.activeElement;
  const onElement = active instanceof HTMLElement && active !== document.body;
  const rect = onElement ? active.getBoundingClientRect() : null;
  const clientX = rect ? rect.left + Math.min(rect.width, KEYBOARD_ANCHOR_OFFSET) : window.innerWidth / 2;
  const clientY = rect ? rect.top + Math.min(rect.height, KEYBOARD_ANCHOR_OFFSET) : window.innerHeight / 2;
  (active ?? document.body).dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
  );
}

export function RadialQuickMenu() {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<QuickMenuState | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const tasks = useSessionStore((s) => s.tasks);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const openModal = useAppStore((s) => s.openModal);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || openModal !== 'none') return;
      const target = e.target instanceof Element ? e.target : null;
      const selection = window.getSelection()?.toString() ?? '';
      if (isEditableOrSelectionTarget(describeTarget(target), selection)) return;
      if (target?.closest('.menu-popup, .qv-modal, [role="menu"], [role="dialog"]')) return;
      e.preventDefault();

      const filePath = target?.closest('[data-radial-file]')?.getAttribute('data-radial-file') ?? undefined;
      const task = tasks.find((candidate) => candidate.id === activeTaskId);
      const workspace = workspaces.find((candidate) => candidate.id === activeWorkspaceId);
      const ctx: QuickActionContext = {
        kind: filePath ? 'file' : activeTaskId ? 'task' : 'workspace',
        filePath,
        cwd: workspace?.path ?? task?.cwd,
        taskId: activeTaskId,
        taskBusy: task ? isTaskBusy(task) : false,
      };
      const items = getQuickActionsForContext(ctx);
      if (items.length === 0) return;
      setActiveIndex(0);
      setMenu({
        point: { left: e.clientX, top: e.clientY },
        ctx,
        subject: filePath ? fileNameOf(filePath) : (task?.title ?? workspace?.name ?? ''),
        items,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (openModal !== 'none') return;
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        if (e.defaultPrevented) return;
        const selection = window.getSelection()?.toString() ?? '';
        if (isEditableOrSelectionTarget(describeTarget(document.activeElement), selection)) return;
        if (document.activeElement?.closest('[role="menu"], [role="dialog"]')) return;
        e.preventDefault();
        openContextMenuFromKeyboard();
      }
    };

    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeTaskId, tasks, workspaces, activeWorkspaceId, openModal]);

  useEffect(() => {
    if (!menu) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const step = (next: number) => setActiveIndex((next + menu.items.length) % menu.items.length);
      const keyActions: Record<string, () => void> = {
        Escape: () => setMenu(null),
        ArrowRight: () => step(activeIndex + 1),
        ArrowDown: () => step(activeIndex + 1),
        ArrowLeft: () => step(activeIndex - 1),
        ArrowUp: () => step(activeIndex - 1),
        Tab: () => step(activeIndex + (e.shiftKey ? -1 : 1)),
        Home: () => step(0),
        End: () => step(menu.items.length - 1),
        Enter: () => run(menu, menu.items[activeIndex]),
        ' ': () => run(menu, menu.items[activeIndex]),
      };
      const action = keyActions[e.key];
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      action();
    };
    // Capture: panels that hold focus (the approval banner, for one) stop Escape from bubbling.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [menu, activeIndex]);

  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!menu || !element) return undefined;
    const opener = document.activeElement;
    const { left, top } = clampMenuPosition(
      menu.point,
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    return () => {
      const active = document.activeElement;
      const focusIsLost = !active || active === document.body || element.contains(active);
      if (focusIsLost && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[activeIndex]?.focus();
  }, [menu, activeIndex]);

  const run = (source: QuickMenuState, item: QuickActionDefinition | undefined) => {
    setMenu(null);
    if (item) void executeQuickAction(item.id, source.ctx);
  };

  if (!menu) return null;

  return createPortal(
    <div data-testid="radial-menu-backdrop" className="radial-backdrop" onMouseDown={() => setMenu(null)}>
      <div
        ref={menuRef}
        role="menu"
        aria-label={t('s26.radial.ariaLabel')}
        data-testid="radial-menu"
        data-context={menu.ctx.kind}
        className="menu-popup quick-menu"
        style={{ left: menu.point.left, top: menu.point.top }}
        onMouseDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="quick-menu-subject" data-testid="radial-menu-hub" title={menu.ctx.filePath ?? menu.subject}>
          {menu.subject || t('s26.radial.hubTitle')}
        </div>
        {menu.items.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-testid={`radial-item-${item.id}`}
            data-selected={idx === activeIndex}
            className="menu-item quick-menu-item"
            onMouseEnter={() => setActiveIndex(idx)}
            onClick={() => run(menu, item)}
          >
            <span className="s28-menu-icon" aria-hidden="true">
              {renderQuickIcon(item.icon)}
            </span>
            <span className="s28-menu-label">{t(item.labelKey)}</span>
            {item.shortcut && <span className="s28-menu-shortcut">{item.shortcut}</span>}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
