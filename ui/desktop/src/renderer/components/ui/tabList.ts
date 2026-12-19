import type React from 'react';

/**
 * S28 W25: roving-tabindex keyboard behaviour for role="tablist" containers.
 * ArrowLeft/ArrowRight wrap, Home/End jump to the edges, activation follows focus.
 */
export function onTabListKeyDown(e: React.KeyboardEvent<HTMLElement>): void {
  if (e.defaultPrevented) return;
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
  const tabs = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled]):not([aria-disabled="true"])'),
  );
  if (tabs.length === 0) return;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const current = active ? tabs.indexOf(active) : -1;
  const fallback = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
  const from = current >= 0 ? current : Math.max(0, fallback);
  const next =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? tabs.length - 1
        : (from + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  e.preventDefault();
  const target = tabs[next];
  target.focus();
  target.click();
}
