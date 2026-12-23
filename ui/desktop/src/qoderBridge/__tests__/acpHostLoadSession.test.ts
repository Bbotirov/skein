import { describe, expect, it } from 'vitest';
import { AcpHostClient } from '../acpHost';

type Update = Record<string, unknown>;

interface HostInternals {
  client: unknown;
  handleSessionNotification(n: { sessionId: string; update: Update }): Promise<void>;
}

/** Engine double: replays `history` as notifications and answers each session/load after a tick. */
function hostWithHistory(history: string[]) {
  const live: Update[] = [];
  const host = new AcpHostClient('ws://127.0.0.1:1', {
    onSessionUpdate: (_id, update) => void live.push(update),
    onPermissionRequest: () => undefined,
  });
  const internals = host as unknown as HostInternals;
  let loads = 0;
  internals.client = {
    connection: {
      agent: {
        request: async (_method: string, params: { sessionId: string }) => {
          loads += 1;
          for (const text of history) {
            await new Promise((resolve) => setTimeout(resolve, 2));
            await internals.handleSessionNotification({ sessionId: params.sessionId, update: { text } });
          }
          return {};
        },
      },
    },
  };
  return { host, live, loads: () => loads };
}

describe('AcpHostClient.loadSession', () => {
  it('two overlapping loads of one session both get the whole history once', async () => {
    const { host, live, loads } = hostWithHistory(['one', 'two', 'three']);
    const first = host.loadSession('s', 'C:/w');
    await new Promise((resolve) => setTimeout(resolve, 3));
    const [a, b] = await Promise.all([first, host.loadSession('s', 'C:/w')]);
    expect(a.replayUpdates.map((u) => u.text)).toEqual(['one', 'two', 'three']);
    expect(b.replayUpdates.map((u) => u.text)).toEqual(['one', 'two', 'three']);
    expect(live).toEqual([]);
    expect(loads()).toBe(1);
  });

  it('a later load asks the engine again', async () => {
    const { host, loads } = hostWithHistory(['one']);
    await host.loadSession('s', 'C:/w');
    expect((await host.loadSession('s', 'C:/w')).replayUpdates).toHaveLength(1);
    expect(loads()).toBe(2);
  });
});

describe('AcpHostClient.setSessionProviderModel', () => {
  it('only skips the provider and model when both match the current session', async () => {
    const { host, loads } = hostWithHistory([]);
    const internals = host as unknown as HostInternals;
    const confirm = () => internals.handleSessionNotification({
      sessionId: 'one',
      update: {
        sessionUpdate: 'config_option_update',
        configOptions: [
          { type: 'select', id: 'provider', currentValue: 'p' },
          { type: 'select', id: 'model', currentValue: 'm' },
        ],
      },
    });
    await confirm();
    await host.setSessionProviderModel('one', 'p', 'm');
    expect(loads()).toBe(0);
    await host.setSessionProviderModel('other', 'p', 'm');
    expect(loads()).toBe(2);
    await host.setSessionProviderModel('one', 'p', 'different');
    expect(loads()).toBe(4);
    await confirm();
    await host.loadSession('one', '.');
    await host.setSessionProviderModel('one', 'p', 'm');
    expect(loads()).toBe(7);
  });
});
