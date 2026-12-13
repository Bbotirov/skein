import type { Session } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { applyProxySetting, configureProxy, resolveProxySetting, validateProxyUrl } from './proxy';

function createMockSession() {
  const setProxy = vi.fn<Session['setProxy']>().mockResolvedValue(undefined);
  return {
    session: { setProxy } as Pick<Session, 'setProxy'>,
    setProxy,
  };
}

describe('proxy configuration', () => {
  it('applies the same proxy configuration to both Electron sessions', async () => {
    const defaultSession = createMockSession();
    const rendererSession = createMockSession();

    await configureProxy(defaultSession.session, rendererSession.session, {
      HTTPS_PROXY: 'https://proxy.example:8443',
      NO_PROXY: 'localhost,127.0.0.1',
    });

    expect(defaultSession.setProxy).toHaveBeenCalledOnce();
    expect(rendererSession.setProxy).toHaveBeenCalledOnce();
    expect(defaultSession.setProxy).toHaveBeenCalledWith({
      proxyRules: 'https://proxy.example:8443',
      proxyBypassRules: 'localhost,127.0.0.1',
    });
    expect(rendererSession.setProxy.mock.calls[0][0]).toBe(
      defaultSession.setProxy.mock.calls[0][0]
    );
  });

  it('falls back to HTTP_PROXY without changing the default bypass rules', async () => {
    const defaultSession = createMockSession();
    const rendererSession = createMockSession();

    await configureProxy(defaultSession.session, rendererSession.session, {
      HTTP_PROXY: 'http://proxy.example:8080',
    });

    expect(defaultSession.setProxy).toHaveBeenCalledWith({
      proxyRules: 'http://proxy.example:8080',
      proxyBypassRules: '',
    });
    expect(rendererSession.setProxy).toHaveBeenCalledWith({
      proxyRules: 'http://proxy.example:8080',
      proxyBypassRules: '',
    });
  });

  it('leaves both sessions unchanged when no proxy is configured', async () => {
    const defaultSession = createMockSession();
    const rendererSession = createMockSession();

    await configureProxy(defaultSession.session, rendererSession.session, {});

    expect(defaultSession.setProxy).not.toHaveBeenCalled();
    expect(rendererSession.setProxy).not.toHaveBeenCalled();
  });
});

describe('S25 M-P1 proxy setting is applied', () => {
  it('manual: fixed servers for Electron and proxy variables for the engine, localhost bypassed', () => {
    const r = resolveProxySetting({ mode: 'manual', url: 'http://proxy.local:8080' }, {});
    expect(r.error).toBeUndefined();
    expect(r.config).toEqual({ mode: 'fixed_servers', proxyRules: 'http://proxy.local:8080', proxyBypassRules: 'localhost,127.0.0.1,::1,<local>' });
    expect(r.engineEnv.HTTPS_PROXY).toBe('http://proxy.local:8080');
    expect(r.engineEnv.NO_PROXY).toBe('localhost,127.0.0.1,::1');
  });

  it('manual with a bad URL is not applied and says why', () => {
    const r = resolveProxySetting({ mode: 'manual', url: 'proxy:80' }, {});
    expect(r.error).toBeTruthy();
    expect(r.config).toEqual({ mode: 'system' });
    expect(r.engineEnv).toEqual({});
    expect(validateProxyUrl('')).toBeTruthy();
    expect(validateProxyUrl('socks5://127.0.0.1:1080')).toBeNull();
  });

  it('off: direct connections and inherited proxy variables removed from the engine', () => {
    const r = resolveProxySetting({ mode: 'off', url: '' }, { HTTPS_PROXY: 'http://corp:3128' });
    expect(r.config).toEqual({ mode: 'direct' });
    expect('HTTPS_PROXY' in r.engineEnv && r.engineEnv.HTTPS_PROXY === undefined).toBe(true);
  });

  it('system: keeps honouring HTTPS_PROXY from the environment, else the OS proxy', async () => {
    expect(resolveProxySetting({ mode: 'system', url: '' }, { HTTPS_PROXY: 'http://corp:3128', NO_PROXY: 'a' }).config).toEqual({ proxyRules: 'http://corp:3128', proxyBypassRules: 'a' });
    const s = createMockSession();
    await applyProxySetting([s.session], { mode: 'system', url: '' }, {});
    expect(s.setProxy).toHaveBeenCalledWith({ mode: 'system' });
  });
});
