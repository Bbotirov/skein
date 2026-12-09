import { afterEach, describe, expect, it } from 'vitest';
import type { AskUserRequest } from '../../shared/tools';
import { AskUserBridgeServer } from '../askUserServer';

describe('AskUserBridgeServer', () => {
  const servers: AskUserBridgeServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) await s.close();
    }
  });

  it('rejects unauthenticated requests and resolves matching requestId responses', async () => {
    const captured: AskUserRequest[] = [];
    const bridge = new AskUserBridgeServer({
      getSessionId: () => 'sess-123',
      onRequest: (req) => {
        captured.push(req);
        setTimeout(() => {
          bridge.respond(req.requestId, {
            cancelled: false,
            selectedOptions: ['Option Beta'],
          });
        }, 10);
      },
    });
    servers.push(bridge);

    const port = await bridge.ensureStarted();
    const cfg = bridge.getMcpServerConfig('/tmp/ask-user-mcp.mjs');
    expect('env' in cfg && cfg.env).toEqual(
      expect.arrayContaining([
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
        { name: 'QODER_ASK_USER_PORT', value: String(port) },
      ]),
    );

    const unauth = await fetch(`http://127.0.0.1:${port}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Pick?', options: [{ label: 'Option Alpha' }] }),
    });
    expect(unauth.status).toBe(401);

    const tokenEnv =
      'env' in cfg && Array.isArray(cfg.env)
        ? cfg.env.find((e) => e.name === 'QODER_ASK_USER_TOKEN')?.value ?? ''
        : '';

    const okResp = await fetch(`http://127.0.0.1:${port}/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenEnv}`,
      },
      body: JSON.stringify({
        header: 'Choice',
        question: 'Which option?',
        options: [{ label: 'Option Alpha' }, { label: 'Option Beta' }],
      }),
    });
    expect(okResp.status).toBe(200);
    const body = (await okResp.json()) as { cancelled: boolean; selectedOptions: string[] };
    expect(body).toEqual({
      cancelled: false,
      selectedOptions: ['Option Beta'],
    });
    expect(captured[0]?.sessionId).toBe('sess-123');
    expect(captured[0]?.options).toHaveLength(2);
  });
});
