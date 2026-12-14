import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  BROWSER_CONNECTOR_EXTENSION_ID,
  BROWSER_CONNECTOR_HOST_NAME,
  type BrowserConnectorNativeHostStatus,
} from '../../shared/browserConnector';
import { resolveResourcePath } from '../providerConfig';

export interface NativeHostPaths {
  dataDir: string;
  hostDir: string;
  clientsDir: string;
  manifestPath: string;
  wrapperPath: string;
  hostScriptPath: string;
}

export interface NativeHostInstallOptions {
  dataDir: string;
  extensionId?: string;
  executablePath?: string;
  now?: () => number;
}

export interface NativeHostManifest {
  name: string;
  description: string;
  path: string;
  type: 'stdio';
  allowed_origins: string[];
}

export type NativeHostBrowser = 'chrome' | 'edge';

export function nativeHostPaths(dataDir: string): NativeHostPaths {
  const hostDir = path.join(dataDir, 'browser-connector', 'hosts');
  return {
    dataDir,
    hostDir,
    clientsDir: path.join(dataDir, 'browser-connector', 'clients'),
    manifestPath: path.join(hostDir, `${BROWSER_CONNECTOR_HOST_NAME}.json`),
    wrapperPath: path.join(hostDir, 'skein-native-host.cmd'),
    hostScriptPath: resolveResourcePath('native-messaging-host', 'host.mjs'),
  };
}

export function nativeHostManifest(manifestPath: string, extensionId = BROWSER_CONNECTOR_EXTENSION_ID): NativeHostManifest {
  return {
    name: BROWSER_CONNECTOR_HOST_NAME,
    description: 'Skein Browser Connector native messaging host',
    path: manifestPath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${extensionId}/`],
  };
}

/** Chrome launches the .cmd through cmd.exe; ELECTRON_RUN_AS_NODE makes Skein.exe behave as Node. */
export function nativeHostWrapperScript(executablePath: string, hostScriptPath: string, clientsDir: string): string {
  return [
    '@echo off',
    'set "ELECTRON_RUN_AS_NODE=1"',
    `"${executablePath}" "${hostScriptPath}" --clients-dir "${clientsDir}"`,
    '',
  ].join('\r\n');
}

export function nativeHostRegistryKey(browser: NativeHostBrowser): string {
  return browser === 'edge'
    ? `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${BROWSER_CONNECTOR_HOST_NAME}`
    : `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${BROWSER_CONNECTOR_HOST_NAME}`;
}

export function registryAddArgs(browser: NativeHostBrowser, manifestPath: string): string[] {
  return ['add', nativeHostRegistryKey(browser), '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f'];
}

export function registryDeleteArgs(browser: NativeHostBrowser): string[] {
  return ['delete', nativeHostRegistryKey(browser), '/f'];
}

export function registryQueryArgs(browser: NativeHostBrowser): string[] {
  return ['query', nativeHostRegistryKey(browser), '/ve'];
}

function runReg(args: string[]): { ok: boolean; output: string } {
  try {
    const output = execFileSync('reg.exe', args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, output };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: `${e.stdout ?? ''}${e.stderr ?? ''}${e.message ?? ''}` };
  }
}

export class NativeHostManager {
  constructor(private readonly opts: NativeHostInstallOptions) {}

  private get paths(): NativeHostPaths {
    return nativeHostPaths(this.opts.dataDir);
  }

  public getPaths(): NativeHostPaths {
    return this.paths;
  }

  public install(): BrowserConnectorNativeHostStatus {
    if (process.platform !== 'win32') {
      return this.status('Native messaging host installation is implemented for Windows only.');
    }
    const paths = this.paths;
    const extensionId = this.opts.extensionId ?? BROWSER_CONNECTOR_EXTENSION_ID;
    const executable = this.opts.executablePath ?? process.execPath;
    fs.mkdirSync(paths.hostDir, { recursive: true });
    fs.mkdirSync(paths.clientsDir, { recursive: true });
    fs.writeFileSync(paths.wrapperPath, nativeHostWrapperScript(executable, paths.hostScriptPath, paths.clientsDir), 'utf8');
    fs.writeFileSync(
      paths.manifestPath,
      `${JSON.stringify(nativeHostManifest(paths.manifestPath, extensionId), null, 2)}\n`,
      'utf8',
    );
    const chrome = runReg(registryAddArgs('chrome', paths.manifestPath));
    const edge = runReg(registryAddArgs('edge', paths.manifestPath));
    return this.status(chrome.ok || edge.ok ? undefined : 'Could not write the native messaging registry keys.');
  }

  public uninstall(): BrowserConnectorNativeHostStatus {
    const paths = this.paths;
    if (process.platform === 'win32') {
      runReg(registryDeleteArgs('chrome'));
      runReg(registryDeleteArgs('edge'));
    }
    fs.rmSync(paths.manifestPath, { force: true });
    fs.rmSync(paths.wrapperPath, { force: true });
    return this.status();
  }

  public status(error?: string): BrowserConnectorNativeHostStatus {
    const paths = this.paths;
    let manifestInstalled: boolean;
    let registeredChrome = false;
    let registeredEdge = false;
    try {
      manifestInstalled = fs.existsSync(paths.manifestPath) && fs.existsSync(paths.wrapperPath);
    } catch {
      manifestInstalled = false;
    }
    if (process.platform === 'win32') {
      registeredChrome = runReg(registryQueryArgs('chrome')).ok;
      registeredEdge = runReg(registryQueryArgs('edge')).ok;
    }
    return {
      installed: manifestInstalled && (process.platform !== 'win32' || registeredChrome || registeredEdge),
      manifestPath: manifestInstalled ? paths.manifestPath : null,
      hostScriptPath: fs.existsSync(paths.hostScriptPath) ? paths.hostScriptPath : null,
      chromeRegistered: registeredChrome,
      edgeRegistered: registeredEdge,
      extensionId: this.opts.extensionId ?? BROWSER_CONNECTOR_EXTENSION_ID,
      extensionPath: resolveResourcePath('browser-companion', 'dist'),
      ...(error ? { error } : {}),
    };
  }
}
