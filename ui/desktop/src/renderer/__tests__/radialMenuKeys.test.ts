import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { RadialQuickMenu } from '../components/RadialQuickMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const radialMenu = () => document.querySelector('[data-testid="radial-menu"]');

describe('radial quick menu keyboard ownership', () => {
  let root: Root;
  let banner: HTMLDivElement;
  const bannerKeyDown = vi.fn((e: KeyboardEvent) => e.stopPropagation());

  beforeEach(() => {
    const host = document.createElement('div');
    banner = document.createElement('div');
    banner.tabIndex = -1;
    banner.addEventListener('keydown', bannerKeyDown);
    document.body.append(host, banner);
    root = createRoot(host);
    act(() => root.render(createElement(RadialQuickMenu)));
    banner.focus();
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    bannerKeyDown.mockClear();
  });

  const press = (key: string) =>
    act(() => {
      banner.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });

  it('closes on Escape even when the focused layer swallows the key', () => {
    act(() => {
      document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 300 }));
    });
    expect(radialMenu()).not.toBeNull();

    press('Escape');

    expect(radialMenu()).toBeNull();
    expect(bannerKeyDown).not.toHaveBeenCalled();
  });

  it('leaves keys to the focused layer while closed', () => {
    press('Escape');
    expect(bannerKeyDown).toHaveBeenCalledTimes(1);
  });
});
