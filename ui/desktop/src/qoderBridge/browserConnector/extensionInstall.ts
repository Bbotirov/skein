// S23.2: Chrome/Edge extension installation via a loopback CRX update endpoint + HKCU ExtensionInstallForcelist policy.
// Chrome registry list policies read numbered values (1, 2, ...). Skein picks the first unused numeric value name
// under each policy key and never overwrites or deletes foreign values; only an entry carrying our extension id is ours.
// The update endpoint stays on a persisted loopback port; if that port is busy the next free port is used and
// Skein's own policy value is rewritten.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BROWSER_CONNECTOR_EXTENSION_ID, type BrowserConnectorExtensionInstallStatus } from '../../shared/browserConnector';
import { resolveResourcePath } from '../providerConfig';

export type PolicyBrowserTarget = 'chrome' | 'edge';
export type RegistryRunner = (args: string[]) => { ok: boolean; output: string };

export const EXTENSION_POLICY_VALUE_NAME = '1';
export const DEFAULT_UPDATE_BASE_PORT = 47821;
export const UPDATE_PORT_SPAN = 40;
const UPDATE_STATE_FILE = 'extension-update.json';

export interface ExtensionInstallManagerOptions {
  dataDir: string;
  extensionId?: string;
  crxPath?: string;
  manifestPath?: string;
  runner?: RegistryRunner;
  basePort?: number;
  now?: () => number;
}

export interface PolicyRegistryEntry {
  name: string;
  data: string;
}

export function policyRegistryKey(target: PolicyBrowserTarget): string {
  return target === 'edge'
    ? 'HKCU\\Software\\Policies\\Microsoft\\Edge\\ExtensionInstallForcelist'
    : 'HKCU\\Software\\Policies\\Google\\Chrome\\ExtensionInstallForcelist';
}

export function extensionPolicyValue(extensionId: string, updateUrl: string): string {
  return `${extensionId};${updateUrl}`;
}

export function buildUpdateXml(extensionId: string, crxUrl: string, version: string): string {
  return `<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'><app appid='${extensionId}'><updatecheck codebase='${crxUrl}' version='${version}' /></app></gupdate>`;
}

export function policyQueryArgs(target: PolicyBrowserTarget, valueName = EXTENSION_POLICY_VALUE_NAME): string[] {
  return ['query', policyRegistryKey(target), '/v', valueName];
}

export function policySetArgs(target: PolicyBrowserTarget, value: string, valueName = EXTENSION_POLICY_VALUE_NAME): string[] {
  return ['add', policyRegistryKey(target), '/v', valueName, '/t', 'REG_SZ', '/d', value, '/f'];
}

export function policyDeleteArgs(target: PolicyBrowserTarget, valueName = EXTENSION_POLICY_VALUE_NAME): string[] {
  return ['delete', policyRegistryKey(target), '/v', valueName, '/f'];
}

/** Parses `reg query KEY` output into its named REG_SZ values (skipping the default value). */
export function parsePolicyEntries(output: string): PolicyRegistryEntry[] {
  const entries: PolicyRegistryEntry[] = [];
  for (const line of String(output || '').replace(/\r/g, '').split('\n')) {
    const m = /^\s+(\S+)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/i.exec(line);
    if (!m) continue;
    const name = m[1].trim();
    if (!name || /^\(Default\)$/i.test(name)) continue;
    entries.push({ name, data: m[2].trim() });
  }
  return entries;
}

/** Picks the first positive integer value name not already used under this policy key. */
export function pickUniquePolicyValueName(entries: Array<Pick<PolicyRegistryEntry, 'name'>>, reserved: string[] = []): string {
  const used = new Set(entries.map((e) => e.name));
  for (const name of reserved) used.add(name);
  for (let i = 1; i < 10000; i += 1) {
    const candidate = String(i);
    if (!used.has(candidate)) return candidate;
  }
  throw new Error('No free ExtensionInstallForcelist value name');
}

/** Parses `reg query KEY /v NAME` output and returns the REG_SZ value for NAME, or null when absent. */
export function parsePolicyQueryOutput(output: string, valueName = EXTENSION_POLICY_VALUE_NAME): string | null {
  const entry = parsePolicyEntries(output).find((e) => e.name === valueName);
  return entry ? entry.data || null : null;
}

function defaultRegistryRunner(args: string[]): { ok: boolean; output: string } {
  try {
    const output = execFileSync('reg.exe', args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, output };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: `${e.stdout ?? ''}${e.stderr ?? ''}${e.message ?? ''}` };
  }
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function validPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 65536;
}

function listenErrorCode(err: unknown): string {
  return err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code || '') : '';
}

export class ExtensionInstallManager {
  private readonly dataDir: string;
  private readonly extensionId: string;
  private readonly crxPath: string;
  private readonly manifestPath: string;
  private readonly runner: RegistryRunner;
  private readonly basePort: number;
  private readonly now: () => number;
  private readonly stateFile: string;
  private server: http.Server | null = null;
  private updatePort: number | null = null;
  private ensurePromise: Promise<number> | null = null;
  private policies: Record<PolicyBrowserTarget, PolicyRegistryEntry | null> = { chrome: null, edge: null };
  private lastError = '';
  private readonly extensionVersion: string;

  constructor(opts: ExtensionInstallManagerOptions) {
    this.dataDir = opts.dataDir;
    this.extensionId = opts.extensionId ?? BROWSER_CONNECTOR_EXTENSION_ID;
    this.crxPath = opts.crxPath ?? resolveResourcePath('browser-companion', 'skein.crx');
    this.manifestPath = opts.manifestPath ?? resolveResourcePath('browser-companion', 'dist', 'manifest.json');
    this.runner = opts.runner ?? defaultRegistryRunner;
    this.basePort = opts.basePort ?? DEFAULT_UPDATE_BASE_PORT;
    this.now = opts.now ?? (() => Date.now());
    this.stateFile = path.join(this.dataDir, 'browser-connector', UPDATE_STATE_FILE);
    const manifest = readJson<{ version?: string }>(this.manifestPath, {});
    this.extensionVersion = typeof manifest.version === 'string' && manifest.version ? manifest.version : '1.0.0';
    this.refreshPolicies();
  }

  private listPolicyEntries(target: PolicyBrowserTarget): PolicyRegistryEntry[] {
    const res = this.runner(['query', policyRegistryKey(target)]);
    return res.ok ? parsePolicyEntries(res.output) : [];
  }

  private findOwnEntry(entries: PolicyRegistryEntry[]): PolicyRegistryEntry | null {
    return entries.find((entry) => entry.data.startsWith(`${this.extensionId};`)) ?? null;
  }

  private refreshPolicies(): void {
    for (const target of ['chrome', 'edge'] as const) {
      this.policies[target] = this.findOwnEntry(this.listPolicyEntries(target));
    }
  }

  private readPersistedPort(): number | null {
    const saved = readJson<{ port?: unknown }>(this.stateFile, {});
    return validPort(saved.port) ? saved.port : null;
  }

  private get updateUrl(): string | null {
    return this.updatePort !== null ? `http://127.0.0.1:${this.updatePort}/extension/update.xml` : null;
  }

  private get crxUrl(): string | null {
    return this.updatePort !== null ? `http://127.0.0.1:${this.updatePort}/extension/skein.crx` : null;
  }

  private get crxAvailable(): boolean {
    try {
      return fs.existsSync(this.crxPath) && fs.statSync(this.crxPath).isFile();
    } catch {
      return false;
    }
  }

  public recordError(err: unknown): void {
    this.lastError = err instanceof Error ? err.message : String(err);
  }

  public getStatus(): BrowserConnectorExtensionInstallStatus {
    const chromePolicy = this.policies.chrome;
    const edgePolicy = this.policies.edge;
    const installed = Boolean(chromePolicy || edgePolicy);
    return {
      installed,
      chromePolicy: Boolean(chromePolicy),
      edgePolicy: Boolean(edgePolicy),
      policyValue: chromePolicy?.data || edgePolicy?.data || null,
      updatePort: this.updatePort,
      updateUrl: this.updateUrl,
      extensionId: this.extensionId,
      crxAvailable: this.crxAvailable,
      crxPath: this.crxPath,
      extensionVersion: this.extensionVersion,
      ...(this.lastError ? { error: this.lastError } : {}),
    };
  }

  private setPolicyValue(target: PolicyBrowserTarget, value: string): boolean {
    const entries = this.listPolicyEntries(target);
    const name = this.findOwnEntry(entries)?.name ?? pickUniquePolicyValueName(entries);
    const res = this.runner(policySetArgs(target, value, name));
    if (!res.ok) return false;
    this.policies[target] = { name, data: value };
    return true;
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.updatePort ?? 0}`);
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end('{"ok":false,"error":"Method not allowed"}');
      return;
    }
    if (url.pathname === '/extension/update.xml') {
      const crxUrl = this.crxUrl ?? `http://127.0.0.1:${this.updatePort}/extension/skein.crx`;
      const xml = buildUpdateXml(this.extensionId, crxUrl, this.extensionVersion);
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(xml);
      return;
    }
    if (url.pathname === '/extension/skein.crx') {
      if (!this.crxAvailable) {
        res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end('{"ok":false,"error":"skein.crx is not packed"}');
        return;
      }
      try {
        const stat = fs.statSync(this.crxPath);
        res.writeHead(200, {
          'Content-Type': 'application/x-chrome-extension',
          'Content-Length': stat.size,
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(this.crxPath).pipe(res);
      } catch {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end('{"ok":false,"error":"Could not read skein.crx"}');
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end('{"ok":false,"error":"Not found"}');
  }

  private tryListen(port: number): Promise<http.Server> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.handleRequest(req, res));
      const onError = (err: unknown) => {
        server.removeListener('listening', onListening);
        try {
          server.close();
        } catch {
          // ignore
        }
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve(server);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
  }

  /** Starts the loopback update endpoint on a persisted stable port (or the next free port, rewriting our policy). */
  public async ensureUpdateServer(): Promise<number> {
    if (this.server && this.updatePort !== null) return this.updatePort;
    if (this.ensurePromise) return this.ensurePromise;
    this.ensurePromise = (async () => {
      const savedPort = this.readPersistedPort();
      const candidates: number[] = [];
      if (savedPort !== null) candidates.push(savedPort);
      for (let i = 0; i <= UPDATE_PORT_SPAN; i += 1) {
        const port = this.basePort + i;
        if (port < 65536 && !candidates.includes(port)) candidates.push(port);
      }
      let bound: http.Server | null = null;
      let boundPort: number | null = null;
      let lastErr: unknown = null;
      for (const port of candidates) {
        try {
          bound = await this.tryListen(port);
          boundPort = port;
          break;
        } catch (err) {
          lastErr = err;
          const code = listenErrorCode(err);
          if (code !== 'EADDRINUSE' && code !== 'EACCES') break;
        }
      }
      if (!bound || boundPort === null) {
        this.recordError(lastErr ?? new Error('Could not bind the extension update endpoint'));
        throw lastErr instanceof Error ? lastErr : new Error(this.lastError || 'Could not bind the extension update endpoint');
      }
      this.server = bound;
      this.updatePort = boundPort;
      this.lastError = '';
      try {
        writeJson(this.stateFile, { port: boundPort, updatedAt: this.now() });
      } catch {
        // the endpoint still works for this run even if the state file could not be persisted
      }
      if (savedPort !== null && savedPort !== boundPort) {
        // Port occupied: rewrite our own policy values only (foreign values are never touched).
        const value = extensionPolicyValue(this.extensionId, this.updateUrl!);
        for (const target of ['chrome', 'edge'] as const) {
          if (this.policies[target] !== null && this.policies[target]?.data !== value) this.setPolicyValue(target, value);
        }
      }
      return boundPort;
    })();
    try {
      return await this.ensurePromise;
    } finally {
      this.ensurePromise = null;
    }
  }

  /** Writes our HKCU ExtensionInstallForcelist value for Chrome and Edge under a free numeric value name. */
  public async installPolicy(): Promise<BrowserConnectorExtensionInstallStatus> {
    const port = await this.ensureUpdateServer();
    const value = extensionPolicyValue(this.extensionId, `http://127.0.0.1:${port}/extension/update.xml`);
    const chromeOk = this.setPolicyValue('chrome', value);
    const edgeOk = this.setPolicyValue('edge', value);
    if (!chromeOk && !edgeOk) {
      this.lastError =
        'Could not write the ExtensionInstallForcelist policy keys. Windows protects HKCU\\Software\\Policies and needs administrator rights: run Skein as administrator, use the Chrome Web Store (unlisted) build, or Load unpacked in chrome://extensions.';
    } else {
      this.lastError = '';
    }
    return this.getStatus();
  }

  private isRegistryKeyEmpty(key: string): boolean {
    const res = this.runner(['query', key]);
    if (!res.ok) return false;
    const lines = String(res.output || '')
      .replace(/\r/g, '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const subkeys = lines.filter((l) => /^HKEY_/i.test(l)).length;
    const values = lines.filter((l) => /\sREG_[A-Z_]+\s/i.test(l)).length;
    return subkeys <= 1 && values === 0;
  }

  /** Removes the policy value key and empty parent keys created by the install, never foreign values. */
  private removeEmptyPolicyKeys(target: PolicyBrowserTarget): void {
    let key = policyRegistryKey(target);
    if (!this.isRegistryKeyEmpty(key)) return;
    if (!this.runner(['delete', key, '/f']).ok) return;
    let parent = key.slice(0, key.lastIndexOf('\\'));
    while (parent.toLowerCase().startsWith('hkcu\\software\\policies')) {
      if (!this.isRegistryKeyEmpty(parent)) break;
      if (!this.runner(['delete', parent, '/f']).ok) break;
      if (parent.toLowerCase() === 'hkcu\\software\\policies') break;
      parent = parent.slice(0, parent.lastIndexOf('\\'));
    }
  }

  /** Removes only Skein-owned ExtensionInstallForcelist values (data starts with our extension id). */
  public async uninstallPolicy(): Promise<BrowserConnectorExtensionInstallStatus> {
    for (const target of ['chrome', 'edge'] as const) {
      const own = this.listPolicyEntries(target).filter((entry) => entry.data.startsWith(`${this.extensionId};`));
      for (const entry of own) this.runner(policyDeleteArgs(target, entry.name));
      this.policies[target] = null;
      this.removeEmptyPolicyKeys(target);
    }
    this.refreshPolicies();
    this.lastError = '';
    return this.getStatus();
  }

  public async close(): Promise<void> {
    const srv = this.server;
    this.server = null;
    this.updatePort = null;
    if (!srv) return;
    try {
      srv.closeAllConnections?.();
    } catch {
      // ignore
    }
    await new Promise<void>((resolve) => {
      try {
        srv.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }
}
