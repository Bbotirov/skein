// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPANION_MCP_SERVERS,
  companionMcpNames,
  extraCompanionKeys,
  filterCompanionMcpServers,
  shouldIncludeConnectorInSessions,
} from '../companionMcp';

describe('S23.1 companion MCP filter', () => {
  it('preserves both requested servers even with normalized extension keys', () => {
    const entry = (name: string, extensionKey = name) => ({ extensionKey, extension: { name } });
    const entries = [entry('developer'), entry('web-search', 'websearch'),
      { extensionKey: 'browserconnector', extension: { server: { name: 'browser-connector' } } }];
    expect(extraCompanionKeys(entries)).toEqual(['developer']);
    expect(extraCompanionKeys(entries.slice(0, 2))).toEqual([]);
    expect(extraCompanionKeys(entries.slice(1))).toEqual([]);
  });
  it('keeps only browser-connector and web-search from the full session MCP list', () => {
    const all = [
      { name: 'ask-user' },
      { name: 'code-index' },
      { name: 'grep' },
      { name: 'docs-reader' },
      { name: 'image-search' },
      { name: 'image-gen' },
      { name: 'bg-process' },
      { name: 'ppt' },
      { name: 'browser' },
      { name: 'ui' },
      { name: 'wiki' },
      { name: 'computer-use' },
      { name: 'record' },
      { name: 'playwright' },
      { name: 'plugin-echo' },
      { name: 'e2e-mock' },
      { name: 'browser-connector' },
      { name: 'web-search' },
    ];
    const filtered = filterCompanionMcpServers(all);
    expect(filtered.map((s) => s.name)).toEqual(['browser-connector', 'web-search']);
    expect(companionMcpNames(all)).toEqual([...COMPANION_MCP_SERVERS]);
    for (const forbidden of ['browser', 'playwright', 'computer-use', 'ask-user', 'record', 'plugin-echo', 'e2e-mock']) {
      expect(filtered.some((s) => s.name === forbidden)).toBe(false);
    }
  });

  it('returns an empty list when neither allowed server is present', () => {
    expect(filterCompanionMcpServers([{ name: 'browser' }, { name: 'playwright' }, { name: 'ask-user' }])).toEqual([]);
    expect(filterCompanionMcpServers([])).toEqual([]);
  });

  it('drops duplicates, blanks and near-matches; preserves order', () => {
    const filtered = filterCompanionMcpServers([
      { name: 'web-search' },
      { name: 'browser-connector' },
      { name: 'web-search' },
      { name: 'browser-connector' },
      { name: 'browser-connector-evil' },
      { name: ' web-search ' },
      { name: '' },
      {},
    ]);
    expect(filtered).toEqual([{ name: 'web-search' }, { name: 'browser-connector' }]);
  });

  it('keeps server config objects intact', () => {
    const connector = { name: 'browser-connector', command: 'node', args: ['mcp.mjs'], env: [{ name: 'SKEIN_CONNECTOR_PORT', value: '4123' }] };
    const web = { name: 'web-search', command: 'node', args: ['search.mjs'], env: [] };
    expect(filterCompanionMcpServers([connector, web])).toEqual([connector, web]);
  });

  it('ordinary sessions expose browser-connector only when enabled, listening and paired', () => {
    expect(shouldIncludeConnectorInSessions({ enabled: true, port: 4123, instances: 1 })).toBe(true);
    expect(shouldIncludeConnectorInSessions({ enabled: true, port: 4123, instances: 2 })).toBe(true);
    expect(shouldIncludeConnectorInSessions({ enabled: false, port: 4123, instances: 1 })).toBe(false);
    expect(shouldIncludeConnectorInSessions({ enabled: true, port: null, instances: 0 })).toBe(false);
    expect(shouldIncludeConnectorInSessions({ enabled: true, port: 4123, instances: 0 })).toBe(false);
  });

  it('ordinary session MCP list wires the connector through shouldIncludeConnectorInSessions', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'registerBridge.ts'), 'utf8');
    const sessionStart = source.indexOf('private async getSessionMcpServers');
    const sessionBody = source.slice(sessionStart, source.indexOf('private isSessionMcpEnabled', sessionStart));
    expect(sessionBody).toContain('shouldIncludeConnectorInSessions');
    expect(sessionBody).toContain("resolveResourcePath('mcp-servers', 'browser-connector', 'browser-connector-mcp.mjs')");
    expect(sessionBody).toContain('askUserServer.getMcpServerConfig');
  });

  it('the companion session uses getCompanionMcpServers, not the full session list', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'registerBridge.ts'), 'utf8');
    const start = source.indexOf('private async startCompanionTurn');
    expect(start).toBeGreaterThan(0);
    const body = source.slice(start, source.indexOf('private async stopCompanionTurn', start));
    expect(body).toContain('this.getCompanionMcpServers(cwd)');
    expect(body).not.toContain('this.getSessionMcpServers(cwd)');
    const helperStart = source.indexOf('private async getCompanionMcpServers');
    expect(helperStart).toBeGreaterThan(0);
    const helper = source.slice(helperStart, source.indexOf('private async getSessionMcpServers', helperStart));
    expect(helper).toContain('filterCompanionMcpServers');
    expect(helper).toContain("'browser-connector'");
    expect(helper).toContain("'web-search'");
    expect(helper).not.toContain('askUserServer');
    expect(helper).not.toContain('inAppBrowserServer');
    expect(helper).not.toContain('parseE2eMcpServers');
    expect(helper).not.toContain('activeMcpServers');
  });
});
