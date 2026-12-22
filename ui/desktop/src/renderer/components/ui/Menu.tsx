import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { clampMenuPosition } from './menuPosition';

export type MenuCloseReason = 'escape' | 'outside' | 'tab' | 'select';

const ITEM_SELECTOR = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';
const INPUT_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

function enabledItems(menu: HTMLElement | null): HTMLElement[] {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)).filter((el) => {
    if (el.closest('[role="menu"]') !== menu) return false;
    if (el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled')) return false;
    if (el.hidden || el.closest('[hidden]')) return false;
    return true;
  });
}

function focusEdge(menu: HTMLElement | null, edge: 'first' | 'last'): boolean {
  const items = enabledItems(menu);
  if (items.length === 0) return false;
  items[edge === 'first' ? 0 : items.length - 1].focus();
  return true;
}

function findTrigger(root: HTMLElement, menuId: string): HTMLElement | null {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>('[aria-controls]'));
  return candidates.find((el) => el.getAttribute('aria-controls') === menuId) ?? null;
}

function menuById(id: string): HTMLElement | null {
  return document.getElementById(id);
}

export interface UseMenuKeyboardOptions {
  enabled?: boolean;
  onClose: (reason?: MenuCloseReason) => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** Selector for the trigger when the caller cannot hold a ref (clicks on it don't count as outside). */
  anchorSelector?: string;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  initialFocus?: 'first' | 'last';
  autoFocus?: boolean;
}

/**
 * Keyboard and dismissal behaviour shared by menu surfaces (W2a): roving focus with
 * ArrowUp/ArrowDown/Home/End, Enter/Space activates, Escape closes and returns focus,
 * ArrowRight opens/enters a submenu, ArrowLeft closes it and returns to its trigger,
 * outside mousedown closes. The menu markup only needs role=menu/menuitem and
 * aria-haspopup/aria-expanded/aria-controls for submenu triggers.
 */
export function useMenuKeyboard(
  ref: React.RefObject<HTMLElement | null>,
  options: UseMenuKeyboardOptions,
): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const openerRef = useRef<HTMLElement | null>(null);
  const skipRestoreRef = useRef(false);
  const menuElRef = useRef<HTMLElement | null>(null);
  const { enabled = true, initialFocus = 'first', autoFocus = true } = options;

  useEffect(() => {
    if (!enabled) return;
    const root = ref.current;
    if (!root) return;
    menuElRef.current = root;
    const activeBefore = document.activeElement as HTMLElement | null;
    openerRef.current = activeBefore && activeBefore !== document.body ? activeBefore : null;
    skipRestoreRef.current = false;

    let focusTimer: number | null = null;
    if (autoFocus) {
      focusTimer = window.setTimeout(() => {
        focusEdge(ref.current, initialFocus === 'last' ? 'last' : 'first');
      }, 0);
    }

    const restoreFocus = () => {
      const target = optionsRef.current.returnFocusRef?.current ?? openerRef.current;
      if (target && target.isConnected) target.focus();
    };

    const openSubmenuAndFocus = (trigger: HTMLElement) => {
      const targetId = trigger.getAttribute('aria-controls');
      if (!targetId) return;
      const expanded = trigger.getAttribute('aria-expanded') === 'true';
      if (expanded) {
        const target = menuById(targetId);
        if (target) focusEdge(target, 'first');
        return;
      }
      trigger.click();
      window.setTimeout(() => {
        const target = menuById(targetId);
        if (target) focusEdge(target, 'first');
      }, 0);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const currentRoot = ref.current;
      if (!currentRoot) return;
      const active = document.activeElement as HTMLElement | null;
      const inside = Boolean(active && currentRoot.contains(active));

      if (e.key === 'Escape') {
        if (!inside && active && active !== document.body) return;
        e.preventDefault();
        e.stopPropagation();
        const activeMenu = inside && active ? active.closest<HTMLElement>('[role="menu"]') : null;
        if (activeMenu && activeMenu !== currentRoot) {
          const trigger = findTrigger(currentRoot, activeMenu.id);
          if (trigger) {
            if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
            trigger.focus();
          }
          return;
        }
        optionsRef.current.onClose('escape');
        restoreFocus();
        return;
      }

      if (!inside || !active) return;
      if (active.matches(INPUT_SELECTOR)) return;

      const currentMenu = active.closest<HTMLElement>('[role="menu"]') ?? currentRoot;
      const items = enabledItems(currentMenu);
      const index = items.indexOf(active);

      if (e.key === 'Tab') {
        skipRestoreRef.current = true;
        optionsRef.current.onClose('tab');
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (e.key === 'ArrowDown' && active.getAttribute('aria-haspopup') === 'menu' && active.getAttribute('aria-expanded') === 'true') {
          const targetId = active.getAttribute('aria-controls');
          const target = targetId ? menuById(targetId) : null;
          if (target && focusEdge(target, 'first')) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }
        if (items.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const next = index < 0 ? (delta > 0 ? 0 : items.length - 1) : (index + delta + items.length) % items.length;
        items[next].focus();
        return;
      }

      if (e.key === 'Home' || e.key === 'End') {
        if (items.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        focusEdge(currentMenu, e.key === 'Home' ? 'first' : 'last');
        return;
      }

      if (e.key === 'ArrowRight') {
        if (active.getAttribute('aria-haspopup') === 'menu') {
          e.preventDefault();
          e.stopPropagation();
          openSubmenuAndFocus(active);
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        if (currentMenu !== currentRoot) {
          const trigger = findTrigger(currentRoot, currentMenu.id);
          if (trigger) {
            e.preventDefault();
            e.stopPropagation();
            if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
            trigger.focus();
          }
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        if (active.getAttribute('role') === 'menuitem') {
          if (active.getAttribute('aria-disabled') === 'true') return;
          e.preventDefault();
          e.stopPropagation();
          if (active.getAttribute('aria-haspopup') === 'menu') {
            const expanded = active.getAttribute('aria-expanded') === 'true';
            if (expanded) {
              active.click();
              active.focus();
            } else {
              openSubmenuAndFocus(active);
            }
          } else {
            active.click();
          }
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (ref.current?.contains(target)) return;
      const anchor =
        optionsRef.current.anchorRef?.current ??
        (optionsRef.current.anchorSelector ? document.querySelector<HTMLElement>(optionsRef.current.anchorSelector) : null);
      if (anchor && anchor.contains(target)) return;
      skipRestoreRef.current = true;
      optionsRef.current.onClose('outside');
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onMouseDown, true);
    return () => {
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onMouseDown, true);
      if (!skipRestoreRef.current) {
        const target = optionsRef.current.returnFocusRef?.current ?? openerRef.current;
        const active = document.activeElement;
        const menu = menuElRef.current;
        if (
          target &&
          target.isConnected &&
          (!active || active === document.body || !active.isConnected || (menu && menu.contains(active)))
        ) {
          target.focus();
        }
      }
    };
  }, [enabled, initialFocus, autoFocus, ref]);
}

export interface MenuProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'role' | 'onClose'> {
  open?: boolean;
  onClose: (reason?: MenuCloseReason) => void;
  label: string;
  anchorRef?: React.RefObject<HTMLElement | null>;
  anchorSelector?: string;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  initialFocus?: 'first' | 'last';
  autoFocus?: boolean;
  testId?: string;
}

export function Menu({
  open = true,
  onClose,
  label,
  anchorRef,
  anchorSelector,
  returnFocusRef,
  initialFocus = 'first',
  autoFocus = true,
  testId,
  className = '',
  children,
  ...rest
}: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuKeyboard(ref, { enabled: open, onClose, anchorRef, anchorSelector, returnFocusRef, initialFocus, autoFocus });
  const { left, top } = rest.style ?? {};
  useLayoutEffect(() => {
    const element = ref.current;
    if (!open || !element || typeof left !== 'number' || typeof top !== 'number') return;
    if (getComputedStyle(element).position !== 'fixed') return;
    const fitted = clampMenuPosition(
      { left, top },
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    element.style.left = `${fitted.left}px`;
    element.style.top = `${fitted.top}px`;
  }, [open, left, top]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-testid={testId}
      className={('menu-popup s28-menu ' + className).trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface MenuItemProps extends Omit<React.ComponentProps<'button'>, 'role' | 'onSelect'> {
  onSelect?: () => void;
  icon?: React.ReactNode;
  shortcut?: string;
  disabledReason?: string;
  checked?: boolean;
}

export function MenuItem({
  onSelect,
  icon,
  shortcut,
  disabledReason,
  checked,
  disabled,
  className = '',
  children,
  onClick,
  ...rest
}: MenuItemProps) {
  const isDisabled = Boolean(disabled || disabledReason);
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={isDisabled || undefined}
      title={disabledReason}
      data-checked={checked ? 'true' : undefined}
      className={('menu-item s28-menu-item ' + className).trim()}
      onClick={(e) => {
        if (isDisabled) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        onClick?.(e);
        onSelect?.();
      }}
      {...rest}
    >
      {icon && (
        <span className="menu-item-icon s28-menu-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="s28-menu-label">{children}</span>
      {shortcut && <span className="s28-menu-shortcut">{shortcut}</span>}
    </button>
  );
}

export interface MenuSubmenuProps {
  label: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  className?: string;
}

export function MenuSubmenu({ label, icon, children, testId, className = '' }: MenuSubmenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const labelText = typeof label === 'string' ? label : undefined;
  return (
    <div className="s28-submenu-wrap" role="none">
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        className={('menu-item s28-menu-item s28-submenu-trigger ' + className).trim()}
        onClick={() => setOpen((v) => !v)}
      >
        {icon && (
          <span className="menu-item-icon s28-menu-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="s28-menu-label">{label}</span>
        <ChevronRight size={14} className="s28-menu-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div id={id} role="menu" aria-label={labelText} className="menu-popup s28-submenu" data-testid={testId}>
          {children}
        </div>
      )}
    </div>
  );
}
