import React, { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Menu, MenuItem, MenuSubmenu, type MenuCloseReason } from '../components/ui/Menu';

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
