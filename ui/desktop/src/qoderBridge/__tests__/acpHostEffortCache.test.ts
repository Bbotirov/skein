// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AcpHostClient } from '../acpHost';

function makeHost(configOptions: unknown[], rejectEffort: boolean) {
  const calls: string[] = [];
  const host = new AcpHostClient('ws://127.0.0.1:1', {
    onSessionUpdate: () => undefined,
    onPermissionRequest: () => undefined,
  });
  (host as unknown as { client: unknown }).client = {
    connection: {
      agent: {
        request: async (method: string, params: Record<string, unknown>) => {
          calls.push(`${method}:${String(params.configId || '')}`);
          if (params.configId === 'thinking_effort' && rejectEffort) throw new Error('transient failure');
          return { configOptions };
        },
      },
    },
  };
  (host as unknown as { sessionConfigOptions: Map<string, unknown> }).sessionConfigOptions.set('s1', configOptions);
  return { host, calls };
}

const BASE_OPTS = [
  { id: 'provider', type: 'select', currentValue: 'prov' },
  { id: 'model', type: 'select', currentValue: 'model-x' },
];

describe('AcpHostClient thinking_effort failure caching scope', () => {
  it('retries thinking_effort next turn when non-masked provider setConfigOption failed transiently', async () => {
    const opts = [...BASE_OPTS, { id: 'thinking_effort', type: 'select', currentValue: 'medium', options: [{ value: 'low' }, { value: 'medium' }, { value: 'high' }] }];
    const { host, calls } = makeHost(opts, true);
    await host.setSessionProviderModel('s1', 'prov', 'model-x', 'high');
    await host.setSessionProviderModel('s1', 'prov', 'model-x', 'high');
    const effortCalls = calls.filter((c) => c === 'session/set_config_option:thinking_effort');
    expect(effortCalls).toHaveLength(2); // not cached on failure for non-masked model
  });

  it('caches wire-handled effort for Goose-masked custom provider (off-only option) so it does not repeat failing calls', async () => {
    const opts = [...BASE_OPTS, { id: 'thinking_effort', type: 'select', currentValue: 'off', options: [{ value: 'off' }] }];
    const { host, calls } = makeHost(opts, true);
    await host.setSessionProviderModel('s1', 'prov', 'model-x', 'max');
    await host.setSessionProviderModel('s1', 'prov', 'model-x', 'max');
    const effortCalls = calls.filter((c) => c === 'session/set_config_option:thinking_effort');
    expect(effortCalls).toHaveLength(1);
  });
});
