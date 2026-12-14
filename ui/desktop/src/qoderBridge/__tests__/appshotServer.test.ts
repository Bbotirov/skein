import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShotTriggerServer, type AppShotTrigger } from '../appshotServer';
import { APPSHOT_FOREGROUND_PS1, APPSHOT_HELPER_PS1 } from '../appshotScripts';

function request(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += String(c)));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

describe('S22a AppShot loopback trigger server', () => {
  const servers: AppShotTriggerServer[] = [];
  afterEach(async () => {
    for (const s of servers.splice(0)) await s.close();
  });

  it('accepts only POST /appshot-trigger with the per-run token on 127.0.0.1', async () => {
    const triggers: AppShotTrigger[] = [];
    const server = new AppShotTriggerServer({ token: 'tok-abc-123', onTrigger: (t) => triggers.push(t) });
    servers.push(server);
    const { url, port } = await server.start();
    expect(url).toBe(`http://127.0.0.1:${port}`);
    expect(server.info).toEqual({ url, token: 'tok-abc-123' });
    expect(server.url).toBe(url);

    const noToken = await request(port, 'POST', '/appshot-trigger', {}, '{"modifier":"shiftShift"}');
    expect(noToken.status).toBe(403);
    const badToken = await request(port, 'POST', '/appshot-trigger', { 'X-Skein-Token': 'wrong' }, '{}');
    expect(badToken.status).toBe(403);
    const wrongPath = await request(port, 'POST', '/other', { 'X-Skein-Token': 'tok-abc-123' }, '{}');
    expect(wrongPath.status).toBe(404);
    const wrongMethod = await request(port, 'GET', '/appshot-trigger', { 'X-Skein-Token': 'tok-abc-123' });
    expect(wrongMethod.status).toBe(405);
    expect(triggers).toHaveLength(0);

    const ok = await request(port, 'POST', '/appshot-trigger', { 'X-Skein-Token': 'tok-abc-123' }, '{"modifier":"ctrlCtrl"}');
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ ok: true });
    expect(triggers).toHaveLength(1);
    expect(triggers[0]).toMatchObject({ modifier: 'ctrlCtrl', remote: '127.0.0.1' });
    expect(triggers[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('stops listening after close and gives a fresh port next time', async () => {
    const server = new AppShotTriggerServer({ token: 't', onTrigger: () => undefined });
    servers.push(server);
    const first = await server.start();
    await server.close();
    expect(server.url).toBeNull();
    expect(server.info).toBeNull();
    await expect(request(first.port, 'POST', '/appshot-trigger', { 'X-Skein-Token': 't' })).rejects.toThrow();
    const second = await server.start();
    expect(second.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('ships its own ASCII PowerShell helper scripts (no third-party hook library)', () => {
    for (const script of [APPSHOT_HELPER_PS1, APPSHOT_FOREGROUND_PS1]) {
      expect([...script].every((ch) => ch.charCodeAt(0) <= 0x7f)).toBe(true);
    }
    expect(APPSHOT_HELPER_PS1).toContain('WH_KEYBOARD_LL');
    expect(APPSHOT_HELPER_PS1).toContain('SetWindowsHookEx');
    expect(APPSHOT_HELPER_PS1).toContain('127.0.0.1');
    expect(APPSHOT_HELPER_PS1).toContain('X-Skein-Token');
    expect(APPSHOT_HELPER_PS1).toContain('TapMaxHoldMs = 400');
    expect(APPSHOT_HELPER_PS1).toContain('GapMs = 250');
    expect(APPSHOT_HELPER_PS1).toContain('CallNextHookEx');
    // Windows PowerShell 5.1 compiles with the .NET Framework compiler: no .NET Core-only APIs.
    expect(APPSHOT_HELPER_PS1).not.toContain('TickCount64');
    expect(APPSHOT_HELPER_PS1).toContain('Environment.TickCount');
    expect(APPSHOT_FOREGROUND_PS1).not.toContain('TickCount64');
    expect(APPSHOT_FOREGROUND_PS1).toContain('GetForegroundWindow');
    expect(APPSHOT_FOREGROUND_PS1).toContain('SetProcessDpiAwarenessContext');
    expect(APPSHOT_FOREGROUND_PS1).toContain('EnumWindows');
    expect(APPSHOT_FOREGROUND_PS1).toContain('No other visible window to capture');
  });
});
