import { describe, expect, it, vi } from 'vitest';
import {
  MCP_APP_BRIDGE_CHANNEL,
  MCP_APP_BRIDGE_VERSION,
  buildBridgeBootstrapScript,
  clampTimeout,
  createBridgeDispatcher,
  isToolAllowed,
  measureJsonBytes,
  validateBridgeMessage,
} from '../mcpAppBridge';

describe('shared/mcpAppBridge', () => {
  it('validates message envelopes, payload limits, and tool allowlists', () => {
    expect(validateBridgeMessage(null).ok).toBe(false);
    expect(validateBridgeMessage({ channel: 'wrong', version: 1, kind: 'request', id: '1', method: 'tools/call' }).ok).toBe(false);
    expect(validateBridgeMessage({ channel: MCP_APP_BRIDGE_CHANNEL, version: MCP_APP_BRIDGE_VERSION, kind: 'request', id: '', method: 'tools/call' }).ok).toBe(false);

    const big = {
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'req-1',
      method: 'tools/call',
      params: { name: 'echo', arguments: { text: 'x'.repeat(2000) } },
    };
    const bigRes = validateBridgeMessage(big, 512);
    expect(bigRes).toMatchObject({ ok: false, id: 'req-1', code: 'PAYLOAD_TOO_LARGE' });

    expect(isToolAllowed('echo', ['echo', 'ping'])).toBe(true);
    expect(isToolAllowed('other', ['echo', 'ping'])).toBe(false);
    expect(isToolAllowed('', ['echo'])).toBe(false);
    expect(clampTimeout(100)).toBe(500);
    expect(clampTimeout(99_999)).toBe(30_000);
    expect(measureJsonBytes({ a: 1 })).toBeGreaterThan(2);
  });

  it('dispatches allowlisted tools, rejects unauthorized tools, enforces timeouts and concurrency', async () => {
    const invokeTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'slow') {
        await new Promise((r) => setTimeout(r, 800));
        return { done: true };
      }
      return { echoed: args.text ?? null };
    });
    const saveState = vi.fn(async (s: unknown) => ({ saved: s }));
    const loadState = vi.fn(async () => ({ count: 3 }));
    const onResize = vi.fn();

    const dispatcher = createBridgeDispatcher({
      allowlist: ['echo', 'slow'],
      maxBytes: 4096,
      maxStateBytes: 512,
      maxConcurrent: 2,
      defaultTimeoutMs: 500,
      invokeTool,
      saveState,
      loadState,
      onResize,
    });

    // Allowed tool succeeds
    const okRes = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r1',
      method: 'tools/call',
      params: { name: 'echo', arguments: { text: 'hi' } },
    });
    expect(okRes).toMatchObject({ ok: true, id: 'r1', result: { echoed: 'hi' } });

    // Unauthorized tool fails cleanly
    const deniedRes = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r2',
      method: 'tools/call',
      params: { name: 'secret_tool', arguments: {} },
    });
    expect(deniedRes).toMatchObject({ ok: false, id: 'r2', error: { code: 'UNAUTHORIZED_TOOL' } });
    expect(invokeTool).toHaveBeenCalledTimes(1);

    // State save & load + oversized state rejection
    const saveRes = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r3',
      method: 'state/save',
      params: { state: { count: 4 } },
    });
    expect(saveRes).toMatchObject({ ok: true, id: 'r3' });

    const bigStateRes = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r4',
      method: 'state/save',
      params: { state: { blob: 'z'.repeat(1024) } },
    });
    expect(bigStateRes).toMatchObject({ ok: false, id: 'r4', error: { code: 'PAYLOAD_TOO_LARGE' } });

    const loadRes = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r5',
      method: 'state/load',
    });
    expect(loadRes).toMatchObject({ ok: true, id: 'r5', result: { count: 3 } });

    // Notify resize
    const resizeRes = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'notify',
      method: 'ui/resize',
      params: { height: 420 },
    });
    expect(resizeRes).toBeNull();
    expect(onResize).toHaveBeenCalledWith(420);

    // Timeout & concurrency limit (maxConcurrent = 2)
    const p1 = dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r6',
      method: 'tools/call',
      params: { name: 'slow', arguments: {} },
      timeoutMs: 500,
    });
    const p2 = dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r7',
      method: 'tools/call',
      params: { name: 'slow', arguments: {} },
      timeoutMs: 500,
    });
    const r8 = await dispatcher.dispatch({
      channel: MCP_APP_BRIDGE_CHANNEL,
      version: MCP_APP_BRIDGE_VERSION,
      kind: 'request',
      id: 'r8',
      method: 'tools/call',
      params: { name: 'echo', arguments: {} },
    });
    expect(r8).toMatchObject({ ok: false, id: 'r8', error: { code: 'RATE_LIMITED' } });

    const [r6, r7] = await Promise.all([p1, p2]);
    expect(r6).toMatchObject({ ok: false, id: 'r6', error: { code: 'TIMEOUT' } });
    expect(r7).toMatchObject({ ok: false, id: 'r7', error: { code: 'TIMEOUT' } });
  });

  it('builds bootstrap script exposing window.skeinApp over postMessage', () => {
    const script = buildBridgeBootstrapScript();
    expect(script).toContain('window.skeinApp');
    expect(script).toContain(MCP_APP_BRIDGE_CHANNEL);
    expect(script).toContain('window.parent.postMessage');
  });
});
