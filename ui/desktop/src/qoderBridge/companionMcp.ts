// S23.1: the Browser Companion session is restricted to the browser connector and web search.
// Ordinary chat sessions keep the full getSessionMcpServers list.
export const COMPANION_MCP_SERVERS = ['browser-connector', 'web-search'] as const;
export type CompanionMcpName = (typeof COMPANION_MCP_SERVERS)[number];

const ALLOWED = new Set<string>(COMPANION_MCP_SERVERS);

/** Goose adds global extensions even to sessions with an explicit MCP list.
 * Only prune when the requested connector is present and identifiable. */
export function extraCompanionKeys(entries: readonly { extensionKey: string; extension: { name: string } | { server: { name: string } } }[]): string[] {
  const names = entries.map(({ extensionKey, extension }) => ({
    key: extensionKey, name: 'server' in extension ? extension.server.name : extension.name,
  }));
  if (!names.some(e => e.key === 'browser-connector' || e.name === 'browser-connector')) return [];
  return names.filter(e => e.key && e.name && !ALLOWED.has(e.key) && !ALLOWED.has(e.name)).map(e => e.key);
}

/** Keeps only allowlisted companion MCP servers, in input order, with no duplicate names. */
export function filterCompanionMcpServers<T extends { name?: string }>(servers: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const server of servers) {
    const name = typeof server?.name === 'string' ? server.name.trim() : '';
    if (!name || !ALLOWED.has(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(server);
  }
  return out;
}

export function companionMcpNames(servers: readonly { name?: string }[]): CompanionMcpName[] {
  return filterCompanionMcpServers(servers).map((server) => server.name as CompanionMcpName);
}

/**
 * G7: ordinary sessions get browser-connector tools only when the bridge is enabled, listening,
 * and at least one browser is paired/connected. Unpaired sessions keep a clean tool list.
 */
export function shouldIncludeConnectorInSessions(input: {
  enabled: boolean;
  port: number | null;
  instances: number;
}): boolean {
  return Boolean(input.enabled) && input.port !== null && input.instances > 0;
}
