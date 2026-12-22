import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InAppBrowserBridgeServer } from '../inAppBrowserServer';
import { InAppBrowserHost, snapshotScript } from '../inAppBrowserHost';
import { BROWSER_BLANK_URL } from '../../shared/inAppBrowser';
import { callBrowserBridge } from '../../../resources/mcp-servers/browser/browser-core.mjs';

vi.mock('electron', () => ({
  app: { isPackaged: false },
  dialog: { showMessageBox: vi.fn() },
  nativeImage: { createFromBuffer: vi.fn() },
  shell: { openExternal: vi.fn() },
  WebContentsView: vi.fn(),
  session: {
    fromPartition: vi.fn(() => ({
      on: vi.fn(),
      removeListener: vi.fn(),
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
      clearStorageData: vi.fn(async () => undefined),
      clearCache: vi.fn(async () => undefined),
    })),
  },
}));

const tempDirs: string[] = [];
const servers: InAppBrowserBridgeServer[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-browser-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeFakeHost(overrides: Partial<Record<string, unknown>> = {}): InAppBrowserHost {
  const baseState = {
    open: true,
    tabs: [
      {
        id: 'tab-1',
        url: 'http://127.0.0.1:4123/',
        title: 'Fixture Home',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        error: null,
        createdAt: 1,
        lastActiveAt: 1,
      },
    ],
    activeTabId: 'tab-1',
    agentBusy: false,
    lastAction: null,
    takeoverActive: false,
    allowAgent: true,
    useForLinks: true,
    allowDownloads: false,
  };
  return {
    navigate: vi.fn(async (url: string) => ({
      ok: true,
      snapshot: { ...baseState, tabs: [{ ...baseState.tabs[0], url }] },
    })),
    snapshot: vi.fn(async () => ({
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      generation: 1,
      elements: [{ ref: 'e1', tag: 'button', role: 'button', name: 'Go', text: 'Go' }],
      textPreview: 'Fixture body',
    })),
    read: vi.fn(async (format: 'text' | 'markdown') => ({
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      format,
      content: 'Fixture content',
    })),
    click: vi.fn(async () => ({
      ok: true,
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      message: 'Clicked Go',
    })),
    type: vi.fn(async () => ({
      ok: true,
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      message: 'Typed into e2',
    })),
    press: vi.fn(async () => ({
      ok: true,
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      message: 'Pressed Enter',
    })),
    scroll: vi.fn(async () => ({
      ok: true,
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      message: 'Scrolled to (0, 500)',
    })),
    back: vi.fn(async () => baseState),
    forward: vi.fn(async () => baseState),
    reload: vi.fn(async () => baseState),
    screenshot: vi.fn(async () => ({
      ok: true,
      tabId: 'tab-1',
      url: 'http://127.0.0.1:4123/',
      title: 'Fixture Home',
      path: 'C:\\workspace\\shot.png',
      name: 'shot.png',
      width: 800,
      height: 600,
    })),
    tabsAction: vi.fn(async () => ({
      ok: true,
      activeTabId: 'tab-1',
      tabs: baseState.tabs,
    })),
    closeTab: vi.fn(() => baseState),
    closePanel: vi.fn(() => ({ ...baseState, open: false })),
    ...overrides,
  } as unknown as InAppBrowserHost;
}

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()!.close().catch(() => undefined);
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('InAppBrowserBridgeServer & MCP bridge', () => {
  it('binds 127.0.0.1 random port, writes/cleans token file, and enforces Bearer auth', async () => {
    const dir = makeTempDir();
    const host = makeFakeHost();
    const srv = new InAppBrowserBridgeServer({
      host,
      getTokenRootDir: () => dir,
      isAgentAllowed: () => true,
    });
    servers.push(srv);

    const port = await srv.ensureStarted();
    expect(port).toBeGreaterThan(0);

    const tokenFile = path.join(dir, 'browser-bridge.json');
    expect(fs.existsSync(tokenFile)).toBe(true);
    const meta = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
    expect(meta.port).toBe(port);
    expect(meta.token).toBe(srv.getToken());

    const noAuth = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: 'browser_snapshot', args: {} }),
    });
    expect(noAuth.status).toBe(401);

    const badAuth = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
      body: JSON.stringify({ tool: 'browser_snapshot', args: {} }),
    });
    expect(badAuth.status).toBe(401);

    const result = await callBrowserBridge(
      'browser_snapshot',
      {},
      { env: { SKEIN_BROWSER_TOKEN_FILE: tokenFile } },
    );
    expect(result).toContain('[e1] button "Go"');

    await srv.close();
    expect(fs.existsSync(tokenFile)).toBe(false);
  });

  it('rejects expired token with 401 and disabled setting with 403', async () => {
    const dir = makeTempDir();
    let nowMs = 1_000_000;
    let allowed = false;
    const srv = new InAppBrowserBridgeServer({
      host: makeFakeHost(),
      getTokenRootDir: () => dir,
      isAgentAllowed: () => allowed,
      ttlMs: 5_000,
      now: () => nowMs,
    });
    servers.push(srv);
    const port = await srv.ensureStarted();

    const blocked = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${srv.getToken()}` },
      body: JSON.stringify({ tool: 'browser_navigate', args: { url: 'http://127.0.0.1:4123/' } }),
    });
    expect(blocked.status).toBe(403);
    const blockedJson = (await blocked.json()) as { ok: boolean; error: string };
    expect(blockedJson.ok).toBe(false);
    expect(blockedJson.error).toContain('Settings');

    allowed = true;
    nowMs = 1_010_000;
    const expired = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${srv.getToken()}` },
      body: JSON.stringify({ tool: 'browser_snapshot', args: {} }),
    });
    expect(expired.status).toBe(401);
  });

  it('handles closed page / missing tab errors cleanly without crashing', async () => {
    const dir = makeTempDir();
    const host = makeFakeHost({
      snapshot: vi.fn(async () => {
        throw new Error('Browser tab "tab-closed" is closed or does not exist.');
      }),
    });
    const srv = new InAppBrowserBridgeServer({
      host,
      getTokenRootDir: () => dir,
      isAgentAllowed: () => true,
    });
    servers.push(srv);
    const port = await srv.ensureStarted();

    await expect(
      callBrowserBridge(
        'browser_snapshot',
        { tab: 'tab-closed' },
        { env: { SKEIN_BROWSER_PORT: String(port), SKEIN_BROWSER_TOKEN: srv.getToken() } },
      ),
    ).rejects.toThrow(/closed or does not exist/i);
  });

  it('persists and restores blank "New tab" across host restart', async () => {
    const dir = makeTempDir();
    const makeHost = () =>
      new InAppBrowserHost({
        getMainWindow: () => null,
        getDataDir: () => dir,
        getSettings: () => ({ inAppBrowser: { allowAgent: true, useForLinks: true, allowDownloads: false } }) as never,
        getActiveSessionContext: () => ({ sessionId: null, cwd: null }),
        registerVisibleFile: vi.fn(),
        onStateChanged: vi.fn(),
        onEvent: vi.fn(),
      });

    const hostA = makeHost();
    const openRes = await hostA.openPanel();
    expect(openRes.ok).toBe(true);
    expect(openRes.snapshot.tabs).toHaveLength(1);
    expect(openRes.snapshot.tabs[0].url).toBe(BROWSER_BLANK_URL);
    expect(openRes.snapshot.tabs[0].title).toBe('New tab');
    hostA.dispose();

    const persistedFile = path.join(dir, 'browser-tabs.json');
    expect(fs.existsSync(persistedFile)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(persistedFile, 'utf8')) as { open: boolean; tabs: Array<{ url: string; title: string }> };
    expect(saved.open).toBe(true);
    expect(saved.tabs).toHaveLength(1);
    expect(saved.tabs[0].url).toBe(BROWSER_BLANK_URL);

    const hostB = makeHost();
    const restored = hostB.getSnapshot();
    expect(restored.open).toBe(true);
    expect(restored.tabs).toHaveLength(1);
    expect(restored.tabs[0].url).toBe(BROWSER_BLANK_URL);
    expect(restored.tabs[0].title).toBe('New tab');
    hostB.dispose();
  });
});

describe('snapshotScript refs', () => {
  type SnapshotResult = { elements: Array<{ ref: string; name: string }> };

  const snapshot = (generation: number): Record<string, string> => {
    const result = window.eval(snapshotScript(generation)) as SnapshotResult;
    return Object.fromEntries(result.elements.map(({ name, ref }) => [name, ref]));
  };

  const addButton = (label: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.textContent = label;
    button.setAttribute('aria-label', label);
    document.body.append(button);
    return button;
  };

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('never gives a hidden or removed element\'s ref to another one', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10));
    addButton('Keep');
    const hidden = addButton('Hidden');
    const removed = addButton('Removed');
    const first = snapshot(1);

    hidden.style.display = 'none';
    removed.remove();
    addButton('New');
    const second = snapshot(1);

    expect(second.Keep).toBe(first.Keep);
    expect(Object.values(first)).not.toContain(second.New);

    hidden.style.display = '';
    expect(snapshot(1)).toEqual({ Keep: first.Keep, Hidden: first.Hidden, New: second.New });
  });

  it('does not recycle numbers when a single-page app changes the route', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10));
    const old = addButton('Old');
    const before = snapshot(1);
    old.remove();
    addButton('Next route');

    expect(Object.values(before)).not.toContain(snapshot(2)['Next route']);
  });
});
