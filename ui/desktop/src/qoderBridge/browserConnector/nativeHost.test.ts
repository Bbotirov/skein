import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  nativeHostManifest,
  nativeHostPaths,
  nativeHostRegistryKey,
  nativeHostWrapperScript,
  registryAddArgs,
  registryDeleteArgs,
  registryQueryArgs,
} from './nativeHost';

describe('S23 native messaging host registration helpers', () => {
  it('builds the manifest with only the Skein extension origin', () => {
    // S29-F020: Chrome launches manifest.path, so it must be the .cmd wrapper, never the manifest itself.
    const manifest = nativeHostManifest('C:\\data\\hosts\\skein-native-host.cmd');
    expect(manifest.name).toBe('com.skein.connector');
    expect(manifest.type).toBe('stdio');
    expect(manifest.path).toBe('C:\\data\\hosts\\skein-native-host.cmd');
    expect(manifest.allowed_origins).toEqual(['chrome-extension://gogomfoklfffplkilfddhncghhlgmcln/']);
  });

  it('writes a .cmd wrapper that runs the host script as Node through Skein.exe', () => {
    const script = nativeHostWrapperScript('C:\\Program Files\\Skein\\Skein.exe', 'C:\\res\\host.mjs', 'C:\\data\\clients');
    expect(script).toContain('set "ELECTRON_RUN_AS_NODE=1"');
    expect(script).toContain('"C:\\Program Files\\Skein\\Skein.exe" "C:\\res\\host.mjs" --clients-dir "C:\\data\\clients"');
    expect(script.endsWith('\r\n')).toBe(true);
  });

  it('targets HKCU Chrome and Edge native messaging keys without touching HKLM', () => {
    expect(nativeHostRegistryKey('chrome')).toBe('HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.skein.connector');
    expect(nativeHostRegistryKey('edge')).toBe('HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.skein.connector');
    expect(registryAddArgs('chrome', 'C:\\m.json')).toEqual([
      'add',
      'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.skein.connector',
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      'C:\\m.json',
      '/f',
    ]);
    expect(registryDeleteArgs('edge')).toEqual(['delete', nativeHostRegistryKey('edge'), '/f']);
    expect(registryQueryArgs('chrome')).toEqual(['query', nativeHostRegistryKey('chrome'), '/ve']);
  });

  it('keeps manifest, wrapper and clients under the Skein data folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-host-test-'));
    try {
      const paths = nativeHostPaths(dir);
      expect(paths.hostDir).toBe(path.join(dir, 'browser-connector', 'hosts'));
      expect(paths.clientsDir).toBe(path.join(dir, 'browser-connector', 'clients'));
      expect(paths.manifestPath).toBe(path.join(dir, 'browser-connector', 'hosts', 'com.skein.connector.json'));
      expect(paths.wrapperPath).toBe(path.join(dir, 'browser-connector', 'hosts', 'skein-native-host.cmd'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
