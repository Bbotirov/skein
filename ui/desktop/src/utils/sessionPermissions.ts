import type { Session, WebContents } from 'electron';

type PermissionSession = Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>;

export const APP_WINDOW_PERMISSIONS: ReadonlySet<string> = new Set([
  'clipboard-sanitized-write',
  'fullscreen',
  'notifications',
]);

export const WEB_PAGE_PERMISSIONS: ReadonlySet<string> = new Set([
  'clipboard-sanitized-write',
  'fullscreen',
  'pointerLock',
]);

/**
 * Electron grants every permission (camera, microphone, geolocation, clipboard reads) to every page
 * of a session that has no handlers, so each session has to name what it really uses.
 */
export function restrictPermissions(target: PermissionSession, allowed: ReadonlySet<string>): void {
  target.setPermissionRequestHandler((_contents, permission, callback) => callback(allowed.has(permission)));
  target.setPermissionCheckHandler((_contents, permission) => allowed.has(permission));
}

/** Keeps a window whose preload exposes the app API on the document it was opened with. */
export function lockNavigationToAppPage(contents: Pick<WebContents, 'on'>, appUrl: URL): void {
  contents.on('will-navigate', (event, url) => {
    if (!isAppPage(url, appUrl)) event.preventDefault();
  });
}

export function isAppPage(candidate: string, appUrl: URL): boolean {
  try {
    const url = new URL(candidate);
    return (
      url.protocol === appUrl.protocol && url.host === appUrl.host && samePath(url.pathname, appUrl.pathname)
    );
  } catch {
    return false;
  }
}

function samePath(a: string, b: string): boolean {
  return decodeURIComponent(a).toLowerCase() === decodeURIComponent(b).toLowerCase();
}
