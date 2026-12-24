// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AcpHostClient } from '../acpHost';

describe('AcpHostClient sessionModes cache seeding', () => {
  it('skips session/set_mode when mode already matches configOptions from session/new', async () => {
    const requests: Array<{ method: string; params: Record<string, unknown> }> = [];
    const host = new AcpHostClient('ws://127.0.0.1:1', {
      onSessionUpdate: () => undefined,
      onPermissionRequest: () => undefined,
    });
    const internals = host as unknown as { client: unknown };
    internals.client = {
      connection: {
        agent: {
          request: async (method: string, params: Record<string, unknown>) => {
            requests.push({ method, params });
            if (method === 'session/new') {
              return {
                sessionId: 's1',
                configOptions: [
                  { id: 'mode', type: 'select', currentValue: 'approve' },
                  { id: 'provider', type: 'select', currentValue: 'prov' },
                  { id: 'model', type: 'select', currentValue: 'model-x' },
                ],
              };
            }
            return { configOptions: [] };
          },
        },
      },
    };

    await host.newSession('C:/ws', []);
    await host.setSessionMode('s1', 'approve');
    expect(requests.filter((r) => r.method === 'session/set_mode')).toHaveLength(0);

    // Different mode must still be set once and then cached
    await host.setSessionMode('s1', 'auto');
    await host.setSessionMode('s1', 'auto');
    expect(requests.filter((r) => r.method === 'session/set_mode')).toHaveLength(1);
  });
});
