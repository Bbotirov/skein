import { describe, expect, it, vi } from 'vitest';
import {
  APP_WINDOW_PERMISSIONS,
  WEB_PAGE_PERMISSIONS,
  isAppPage,
  lockNavigationToAppPage,
  restrictPermissions,
} from './sessionPermissions';

type Restrictable = Parameters<typeof restrictPermissions>[0];

function decide(allowed: ReadonlySet<string>, permission: string): { requested: boolean; checked: boolean } {
  let request: (c: unknown, p: string, cb: (ok: boolean) => void) => void = () => undefined;
  let check: (c: unknown, p: string) => boolean = () => true;
  const target = {
    setPermissionRequestHandler: (h: typeof request) => (request = h),
    setPermissionCheckHandler: (h: typeof check) => (check = h),
  };
  restrictPermissions(target as unknown as Restrictable, allowed);
  let requested = true;
  request(null, permission, (ok) => (requested = ok));
  return { requested, checked: check(null, permission) };
}

describe('restrictPermissions', () => {
  it.each(['media', 'geolocation', 'clipboard-read', 'notifications', 'display-capture', 'hid', 'usb'])(
    'refuses %s to web pages',
    (permission) => {
      expect(decide(WEB_PAGE_PERMISSIONS, permission)).toEqual({ requested: false, checked: false });
    },
  );

  it.each(['fullscreen', 'clipboard-sanitized-write'])('keeps %s for web pages and the app', (permission) => {
    expect(decide(WEB_PAGE_PERMISSIONS, permission)).toEqual({ requested: true, checked: true });
    expect(decide(APP_WINDOW_PERMISSIONS, permission)).toEqual({ requested: true, checked: true });
  });
});

describe('app window navigation', () => {
  const packaged = new URL('file:///D:/Apps/Skein/resources/app.asar/.vite/renderer/main_window/index.html');

  it('allows the app page with any query or hash', () => {
    expect(isAppPage(`${packaged.href}?surface=pet#/chat`, packaged)).toBe(true);
    expect(isAppPage('http://localhost:5173/?a=1', new URL('http://localhost:5173/'))).toBe(true);
  });

  it.each(['https://example.com/', 'file:///C:/Users/x/Downloads/page.html', 'data:text/html,x', 'not a url'])(
    'blocks %s',
    (url) => {
      const preventDefault = vi.fn();
      let handler: (e: { preventDefault: () => void }, url: string) => void = () => undefined;
      const contents = { on: (_name: string, h: typeof handler) => (handler = h) };
      lockNavigationToAppPage(contents as unknown as Parameters<typeof lockNavigationToAppPage>[0], packaged);
      handler({ preventDefault }, url);
      expect(preventDefault).toHaveBeenCalledOnce();
    },
  );
});
