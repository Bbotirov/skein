import type { Session } from 'electron';

type ProxySession = Pick<Session, 'setProxy'>;
type ProxyEnvironment = Record<string, string | undefined>;

export async function configureProxy(
  defaultSession: ProxySession,
  rendererSession: ProxySession,
  environment: ProxyEnvironment = process.env
): Promise<void> {
  const httpsProxy = environment.HTTPS_PROXY || environment.https_proxy;
  const httpProxy = environment.HTTP_PROXY || environment.http_proxy;
  const proxyUrl = httpsProxy || httpProxy;

  if (!proxyUrl) {
    return;
  }

  console.log('[Main] Configuring proxy');
  const proxyConfig = {
    proxyRules: proxyUrl,
    proxyBypassRules: environment.NO_PROXY || environment.no_proxy || '',
  };

  await Promise.all([defaultSession.setProxy(proxyConfig), rendererSession.setProxy(proxyConfig)]);
  console.log('[Main] Proxy configured successfully');
}

export interface ProxySetting {
  mode: 'system' | 'manual' | 'off';
  url: string;
}

export interface ResolvedProxy {
  /** Electron session proxy. */
  config: { mode?: 'direct' | 'system' | 'fixed_servers'; proxyRules?: string; proxyBypassRules?: string };
  /** Variables for the goose engine and the MCP servers it starts; undefined removes an inherited one. */
  engineEnv: Record<string, string | undefined>;
  error?: string;
}

// Goose reaches Skein's local key proxy on 127.0.0.1; that hop must never go through a proxy.
const LOCAL_BYPASS = 'localhost,127.0.0.1,::1';
const PROXY_VARS = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'] as const;

export function validateProxyUrl(url: string): string | null {
  const value = url.trim();
  if (!value) return 'Enter a proxy URL';
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:', 'socks4:', 'socks5:', 'socks:'].includes(parsed.protocol)) return 'Use http://, https:// or socks5://';
    if (!parsed.hostname) return 'The proxy URL has no host';
    return null;
  } catch {
    return 'Not a valid URL (example: http://proxy.local:8080)';
  }
}

export function resolveProxySetting(setting: ProxySetting, environment: ProxyEnvironment = process.env): ResolvedProxy {
  const envProxy = environment.HTTPS_PROXY || environment.https_proxy || environment.HTTP_PROXY || environment.http_proxy;
  const envBypass = environment.NO_PROXY || environment.no_proxy || '';
  if (setting.mode === 'off') {
    return {
      config: { mode: 'direct' },
      engineEnv: Object.fromEntries([...PROXY_VARS, 'ALL_PROXY', 'all_proxy'].map((k) => [k, undefined])),
    };
  }
  if (setting.mode === 'manual') {
    const error = validateProxyUrl(setting.url);
    if (error) return { config: envProxy ? { proxyRules: envProxy, proxyBypassRules: envBypass } : { mode: 'system' }, engineEnv: {}, error };
    const url = setting.url.trim();
    const bypass = envBypass ? `${envBypass},${LOCAL_BYPASS}` : LOCAL_BYPASS;
    return {
      config: { mode: 'fixed_servers', proxyRules: url, proxyBypassRules: `${bypass},<local>` },
      engineEnv: { HTTPS_PROXY: url, HTTP_PROXY: url, https_proxy: url, http_proxy: url, NO_PROXY: bypass, no_proxy: bypass },
    };
  }
  return { config: envProxy ? { proxyRules: envProxy, proxyBypassRules: envBypass } : { mode: 'system' }, engineEnv: {} };
}

/** Applies Settings → Network → Proxy to the given Electron sessions; returns what was resolved. */
export async function applyProxySetting(sessions: ProxySession[], setting: ProxySetting, environment: ProxyEnvironment = process.env): Promise<ResolvedProxy> {
  const resolved = resolveProxySetting(setting, environment);
  await Promise.all(sessions.map((s) => s.setProxy(resolved.config)));
  return resolved;
}
