export function resolveBridgeEndpoint(env?: Record<string, string | undefined>): {
  port: number;
  token: string;
  sessionId: string;
  cwd: string;
};

export function callBrowserBridge(
  tool: string,
  args?: Record<string, unknown>,
  opts?: { env?: Record<string, string | undefined>; signal?: AbortSignal },
): Promise<string>;
