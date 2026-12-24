// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as rb from '../registerBridge';
import { InAppBrowserBridgeServer } from '../inAppBrowserServer';

describe('session setup key stability across active-session changes (spare pool)', () => {
  it('browser session MCP config and setup key do not churn when lastActiveSessionId changes', () => {
    const RuntimeClass = (rb as unknown as { QoderBridgeRuntime?: unknown }).QoderBridgeRuntime as new () => unknown;
    expect(typeof RuntimeClass).toBe('function');
    const proto = RuntimeClass.prototype as unknown as {
      buildSessionMcpServer: (name: string, cwd: string) => unknown;
      sessionSetupKey: (cwd: string, servers: unknown[]) => string;
    };

    const fakeServer = {
      port: 31234,
      token: 'tok-test',
      tokenFilePath: undefined,
      getMcpServerConfig: InAppBrowserBridgeServer.prototype.getMcpServerConfig,
    };
    const stub = { inAppBrowserServer: fakeServer, lastActiveSessionId: 'sess-AAA', gooseConfigPath: null };

    const sA = proto.buildSessionMcpServer.call(stub, 'browser', 'C:/ws');
    const keyA = proto.sessionSetupKey.call(stub, 'C:/ws', [sA]);

    stub.lastActiveSessionId = 'sess-BBB';
    const sB = proto.buildSessionMcpServer.call(stub, 'browser', 'C:/ws');
    const keyB = proto.sessionSetupKey.call(stub, 'C:/ws', [sB]);

    stub.lastActiveSessionId = null as unknown as string;
    const sNone = proto.buildSessionMcpServer.call(stub, 'browser', 'C:/ws');
    const keyNone = proto.sessionSetupKey.call(stub, 'C:/ws', [sNone]);

    expect(keyB).toBe(keyA);
    expect(keyNone).toBe(keyA);
    expect(JSON.stringify(sA)).not.toContain('SKEIN_SESSION_ID');
    expect(sB).toEqual(sA);
  });
});
