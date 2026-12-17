import fs from 'node:fs';
import path from 'node:path';
import React, { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Menu, MenuItem, MenuSubmenu, type MenuCloseReason } from '../components/ui/Menu';
import { Sheet } from '../components/ui/Sheet';
import { ErrorState } from '../components/ui/ErrorState';
import { Toasts, effectiveToastDuration } from '../components/ui/Toasts';
import { Tooltip } from '../components/ui/Tooltip';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';
import { useAppStore } from '../store/appStore';
import '../i18n';

const h = React.createElement;
const picks: string[] = [];

function Harness({ onClose, onPick }: { onClose?: (reason?: MenuCloseReason) => void; onPick?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const close = (reason?: MenuCloseReason) => {
    onClose?.(reason);
    setOpen(false);
  };
  return h(
    'div',
    null,
    h('button', { ref: openerRef, type: 'button', onClick: () => setOpen(true) }, 'Open menu'),
    h('button', { type: 'button' }, 'Outside'),
    h(
      Menu,
      { open, onClose: close, label: 'Actions', returnFocusRef: openerRef, testId: 's28-test-menu' },
      h(MenuItem, { onSelect: () => { onPick?.('one'); close('select'); } }, 'One'),
      h(MenuItem, { disabledReason: 'Unavailable', onSelect: () => onPick?.('disabled') }, 'Disabled'),
      h(MenuSubmenu, {
        label: 'More',
        testId: 's28-test-submenu',
        children: [
          h(MenuItem, { key: 's1', onSelect: () => onPick?.('sub-one') }, 'Sub one'),
          h(MenuItem, { key: 's2', shortcut: 'Ctrl+2', onSelect: () => onPick?.('sub-two') }, 'Sub two'),
        ],
      }),
      h(MenuItem, { shortcut: 'Ctrl+E', onSelect: () => { onPick?.('last'); close('select'); } }, 'Last'),
    ),
  );
}

async function openMenu() {
  render(h(Harness, { onPick: (id: string) => picks.push(id) }));
  fireEvent.click(screen.getByText('Open menu'));
  await waitFor(() => expect(screen.getByRole('menu', { name: 'Actions' })).toBeTruthy());
  await waitFor(() => expect(document.activeElement?.textContent).toContain('One'));
}

afterEach(() => {
  cleanup();
  picks.length = 0;
  document.body.innerHTML = '';
});

describe('S28 W2a Menu / useMenuKeyboard primitive', () => {
  it('renders role=menu/menuitem with the popover layer class and focuses the first enabled item', async () => {
    await openMenu();
    const menu = screen.getByTestId('s28-test-menu');
    expect(menu.className).toContain('s28-menu');
    expect(screen.getAllByRole('menuitem').length).toBe(4);
    expect(screen.getByRole('menuitem', { name: 'Disabled' }).getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement?.textContent).toContain('One');
  });

  it('moves focus with ArrowDown/ArrowUp/Home/End, skips disabled items and wraps', async () => {
    await openMenu();
    const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k });
    key('ArrowDown');
    expect(document.activeElement?.textContent).toContain('More');
    key('ArrowDown');
    expect(document.activeElement?.textContent).toContain('Last');
    key('ArrowDown');
    expect(document.activeElement?.textContent).toContain('One');
    key('ArrowUp');
    expect(document.activeElement?.textContent).toContain('Last');
    key('Home');
    expect(document.activeElement?.textContent).toContain('One');
    key('End');
    expect(document.activeElement?.textContent).toContain('Last');
    expect(document.activeElement?.textContent).not.toContain('Disabled');
  });

  it('activates with Enter and Space, ignores disabled items and closes on selection', async () => {
    render(h(Harness, { onPick: (id: string) => picks.push(id) }));
    fireEvent.click(screen.getByText('Open menu'));
    await waitFor(() => expect(document.activeElement?.textContent).toContain('One'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('More');
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Last');
    fireEvent.keyDown(document.activeElement as Element, { key: ' ' });
    expect(picks).toEqual(['last']);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('Open menu')));
    fireEvent.click(screen.getByText('Open menu'));
    await waitFor(() => expect(document.activeElement?.textContent).toContain('One'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter' });
    expect(picks).toEqual(['last', 'one']);
  });

  it('ignores a click on a disabled item', async () => {
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Disabled' }));
    expect(picks).toEqual([]);
    expect(screen.getByRole('menu', { name: 'Actions' })).toBeTruthy();
  });

  it('Escape closes the menu and returns focus to the opener', async () => {
    const onClose = vi.fn();
    render(h(Harness, { onClose }));
    fireEvent.click(screen.getByText('Open menu'));
    await waitFor(() => expect(document.activeElement?.textContent).toContain('One'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith('escape');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(screen.getByText('Open menu'));
  });

  it('click outside closes the menu', async () => {
    const onClose = vi.fn();
    render(h(Harness, { onClose }));
    fireEvent.click(screen.getByText('Open menu'));
    await waitFor(() => expect(screen.getByRole('menu', { name: 'Actions' })).toBeTruthy());
    fireEvent.mouseDown(screen.getByText('Outside'));
    expect(onClose).toHaveBeenCalledWith('outside');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('opens a submenu with click and ArrowRight, navigates inside, and ArrowLeft returns to its trigger', async () => {
    await openMenu();
    const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k });
    key('ArrowDown');
    expect(document.activeElement?.textContent).toContain('More');
    key('ArrowRight');
    await waitFor(() => expect(document.activeElement?.textContent).toContain('Sub one'));
    expect(screen.getByRole('menu', { name: 'More' })).toBeTruthy();
    key('ArrowDown');
    expect(document.activeElement?.textContent).toContain('Sub two');
    key('ArrowLeft');
    await waitFor(() => expect(document.activeElement?.textContent).toContain('More'));
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'More' })).toBeNull());

    fireEvent.click(document.activeElement as Element);
    await waitFor(() => expect(screen.getByRole('menu', { name: 'More' })).toBeTruthy());
    fireEvent.click(screen.getByText('Sub one'));
    expect(picks).toEqual(['sub-one']);
  });
});

function SheetHarness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  return h(
    'div',
    null,
    h('button', { ref: openerRef, type: 'button', onClick: () => setOpen(true) }, 'Open sheet'),
    h(Sheet, {
      open,
      onClose: () => {
        onClose?.();
        setOpen(false);
      },
      label: 'Details panel',
      title: 'Details',
      testId: 's28-test-sheet',
      children: h('button', { type: 'button' }, 'Inside'),
    }),
  );
}

describe('S28 W2b Sheet, ErrorState, Toasts, Tooltip, Empty/Loading primitives', () => {
  beforeEach(() => {
    useAppStore.setState({ toasts: [], toastHistory: [], unreadNotifications: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    document.body.innerHTML = '';
    useAppStore.setState({ toasts: [], toastHistory: [], unreadNotifications: 0 });
  });

  it('Sheet renders a modal drawer at the drawer layer, traps focus, closes on Escape and returns focus', async () => {
    const onClose = vi.fn();
    render(h(SheetHarness, { onClose }));
    const opener = screen.getByText('Open sheet');
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Details panel' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.className).toContain('s28-sheet--right');
    const backdrop = document.querySelector('.modal-backdrop');
    expect(backdrop?.getAttribute('data-layer')).toBe('drawer');
    await waitFor(() => expect(document.activeElement?.getAttribute('data-testid')).toBe('s28-sheet-close'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('Open sheet')));
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles', 'global.css'), 'utf8');
    expect(css).toMatch(/\.modal-backdrop\[data-layer='drawer'\] \{[\s\S]*?z-index: var\(--z-drawer\);/);
  });

  it('ErrorState separates load/action/save titles and wires Retry', () => {
    const onRetry = vi.fn();
    render(h(ErrorState, { variant: 'load', detail: 'ENOENT', onRetry }));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Couldn’t load');
    expect(alert.textContent).toContain('ENOENT');
    fireEvent.click(screen.getByText('Retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    cleanup();
    render(h(ErrorState, { variant: 'action' }));
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    cleanup();
    render(h(ErrorState, { variant: 'save' }));
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t save');
  });

  it('Toast lifetimes follow R-22 (info/success 4s, action 6s, error 8s, error with action/details persistent)', () => {
    expect(effectiveToastDuration({ tone: 'info' })).toBe(4000);
    expect(effectiveToastDuration({ tone: 'success' })).toBe(4000);
    expect(effectiveToastDuration({ tone: 'info', action: { label: 'Undo', run: () => undefined } })).toBe(6000);
    expect(effectiveToastDuration({ tone: 'error' })).toBe(8000);
    expect(effectiveToastDuration({ tone: 'error', action: { label: 'Retry', run: () => undefined } })).toBeNull();
    expect(effectiveToastDuration({ tone: 'error', detail: 'stack' })).toBeNull();
  });

  it('Toasts render tones with alert/status roles and dismiss on their timers', () => {
    vi.useFakeTimers();
    useAppStore.getState().pushToast('Saved', 'success');
    render(h(Toasts));
    expect(screen.getByRole('status').textContent).toContain('Saved');
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByTestId('toast-item')).toBeNull();
    cleanup();

    act(() => {
      useAppStore.getState().pushToast('Oops', 'error');
    });
    render(h(Toasts));
    expect(screen.getByRole('alert').textContent).toContain('Oops');
    act(() => {
      vi.advanceTimersByTime(7999);
    });
    expect(screen.getByRole('alert')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('toast-item')).toBeNull();
  });

  it('Toasts keep an error with an action until closed, pause on hover and show max 3 + More', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    useAppStore.getState().pushToast('Failed', 'error', { action: { label: 'Retry', run } });
    render(h(Toasts));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Failed');
    act(() => {
      vi.advanceTimersByTime(60000);
    });
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByTestId('toast-action'));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('toast-item')).toBeNull();
    cleanup();

    act(() => {
      useAppStore.getState().pushToast('Info', 'info');
    });
    render(h(Toasts));
    const item = screen.getByTestId('toast-item');
    fireEvent.mouseEnter(item);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(screen.getByTestId('toast-item')).toBeTruthy();
    fireEvent.mouseLeave(item);
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByTestId('toast-item')).toBeNull();
    cleanup();

    act(() => {
      for (let i = 0; i < 5; i += 1) useAppStore.getState().pushToast('Note ' + i, 'info');
    });
    render(h(Toasts));
    expect(screen.getAllByTestId('toast-item').length).toBe(3);
    expect(screen.getByTestId('s28-toast-more').textContent).toBe('More');
  });

  it('Tooltip is inline-flex, exposes aria-describedby and closes on Escape', async () => {
    const { container } = render(
      h(Tooltip, { content: 'Helpful tip', delayMs: 0, placement: 'top', children: h('button', { type: 'button' }, 'Trigger') }),
    );
    const wrap = container.querySelector('.qv-tooltip-wrap') as HTMLElement;
    expect(wrap).toBeTruthy();
    fireEvent.mouseEnter(wrap);
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe('Helpful tip');
    expect(wrap.getAttribute('aria-describedby')).toBe(tip.id);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('EmptyState and LoadingState use accessible roles and tokenized typography classes', () => {
    render(
      h(
        EmptyState,
        {
          title: 'No tasks yet',
          description: 'Create one',
          testId: 's28-empty',
          action: h('button', { type: 'button' }, 'New task'),
        },
      ),
    );
    expect(screen.getByTestId('s28-empty').textContent).toContain('No tasks yet');
    cleanup();
    render(h(LoadingState, { label: 'Loading tasks', hint: 'Still loading', skeletonLines: 2, testId: 's28-loading' }));
    const loading = screen.getByTestId('s28-loading');
    expect(loading.getAttribute('role')).toBe('status');
    expect(loading.getAttribute('aria-busy')).toBe('true');
    expect(loading.textContent).toContain('Loading tasks');
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles', 'global.css'), 'utf8');
    for (const cls of ['.s28-text-xs', '.s28-text-sm', '.s28-text-md', '.s28-text-base', '.s28-text-lg', '.s28-text-xl', '.s28-text-2xl', '.s28-text-mono']) {
      expect(css).toContain(cls);
    }
    expect(css).toMatch(/\.s28-group-title \{[\s\S]*?font-size: var\(--text-sm\);[\s\S]*?color: var\(--text-muted\);[\s\S]*?text-transform: none;/);
  });
});
