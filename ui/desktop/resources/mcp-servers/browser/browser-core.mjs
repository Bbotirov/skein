import fs from 'node:fs';

export function resolveBridgeEndpoint(env = process.env) {
  let port = Number(env.SKEIN_BROWSER_PORT || 0);
  let token = env.SKEIN_BROWSER_TOKEN || '';
  const tokenFile = env.SKEIN_BROWSER_TOKEN_FILE || '';
  if ((!port || !token) && tokenFile && fs.existsSync(tokenFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
      if (!port && parsed.port) port = Number(parsed.port);
      if (!token && parsed.token) token = String(parsed.token);
    } catch {
      // handled below as missing bridge credentials
    }
  }
  return {
    port,
    token,
    sessionId: env.SKEIN_SESSION_ID || '',
    cwd: env.SKEIN_WORKSPACE || '',
  };
}

export async function callBrowserBridge(tool, args = {}, { env = process.env, signal } = {}) {
  const { port, token, sessionId, cwd } = resolveBridgeEndpoint(env);
  if (!port || !token) {
    throw new Error('Built-in browser bridge is unavailable in this session.');
  }
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ tool, args, sessionId, cwd }),
      signal,
    });
  } catch (err) {
    throw new Error(`Built-in browser connection failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Built-in browser returned invalid response (HTTP ${res.status}).`);
  }

  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Built-in browser error (HTTP ${res.status})`);
  }
  return String(data.text ?? 'OK');
}
