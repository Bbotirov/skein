// @vitest-environment node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExtensionInstallManager,
  buildUpdateXml,
  extensionPolicyValue,
  parsePolicyEntries,
  parsePolicyQueryOutput,
  pickUniquePolicyValueName,
  policyDeleteArgs,
  policyRegistryKey,
  policySetArgs,
  type RegistryRunner,
} from '../browserConnector/extensionInstall';

const EXT_ID = 'gogomfoklfffplkilfddhncghhlgmcln';
const chromeKey = policyRegistryKey('chrome');
const edgeKey = policyRegistryKey('edge');

function makeRegistryFake(initial: Record<string, Record<string, string>> = {}) {
  const keys = new Map<string, Map<string, string>>();
  for (const [key, values] of Object.entries(initial)) keys.set(key, new Map(Object.entries(values)));
  const calls: string[][] = [];
  const runner: RegistryRunner = (args) => {
    calls.push(args);
    const cmd = args[0];
    const key = args[1];
    const vIdx = args.indexOf('/v');
    const name = vIdx >= 0 ? args[vIdx + 1] : '';
    if (cmd === 'query') {
      const values = keys.get(key);
      if (!values) return { ok: false, output: '' };
      if (name) {
        if (!values.has(name)) return { ok: false, output: '' };
        return { ok: true, output: `\r\n${key}\r\n    ${name}    REG_SZ    ${values.get(name)}\r\n` };
      }
      const lines = [...values.entries()].map(([n, d]) => `    ${n}    REG_SZ    ${d}`);
      return { ok: true, output: `\r\n${key}\r\n${lines.join('\r\n')}\r\n` };
    }
    if (cmd === 'add') {
      const dIdx = args.indexOf('/d');
      if (!keys.has(key)) keys.set(key, new Map());
      keys.get(key)!.set(name, dIdx >= 0 ? args[dIdx + 1] : '');
      return { ok: true, output: '' };
    }
    if (cmd === 'delete') {
      const values = keys.get(key);
      if (!values || !values.has(name)) return { ok: false, output: '' };
      values.delete(name);
      return { ok: true, output: '' };
    }
    return { ok: false, output: '' };
  };
  const snapshot = () => Object.fromEntries([...keys.entries()].map(([k, v]) => [k, Object.fromEntries(v)]));
  return { runner, calls, snapshot };
}

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup.length = 0;
});

async function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-extinstall-'));
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const crxPath = path.join(dir, 'skein.crx');
  fs.writeFileSync(crxPath, Buffer.from('Cr24fake-crx-bytes'));
  const manifestPath = path.join(dir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify({ version: '1.2.3' }));
  const dataDir = path.join(dir, 'data');
  const basePort = 53000 + Math.floor(Math.random() * 900);
  return { dir, crxPath, manifestPath, dataDir, basePort };
}

describe('S23.2 extension install (CRX update endpoint + HKCU policy)', () => {
  it('builds update2 XML, policy values, numbered HKCU args and parses numbered registry values', () => {
    expect(buildUpdateXml(EXT_ID, 'http://127.0.0.1:47821/extension/skein.crx', '1.0.0')).toBe(
      `<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'><app appid='${EXT_ID}'><updatecheck codebase='http://127.0.0.1:47821/extension/skein.crx' version='1.0.0' /></app></gupdate>`,
    );
    expect(extensionPolicyValue(EXT_ID, 'http://127.0.0.1:47821/extension/update.xml')).toBe(`${EXT_ID};http://127.0.0.1:47821/extension/update.xml`);
    expect(chromeKey).toBe('HKCU\\Software\\Policies\\Google\\Chrome\\ExtensionInstallForcelist');
    expect(edgeKey).toBe('HKCU\\Software\\Policies\\Microsoft\\Edge\\ExtensionInstallForcelist');
    expect(policySetArgs('edge', 'abc', '2')).toEqual(['add', edgeKey, '/v', '2', '/t', 'REG_SZ', '/d', 'abc', '/f']);
    expect(policyDeleteArgs('chrome', '1')).toEqual(['delete', chromeKey, '/v', '1', '/f']);
    for (const args of [policySetArgs('chrome', 'x', '7'), policyDeleteArgs('edge', '7')]) {
      expect(args).toContain('/v');
      expect(args[args.indexOf('/v') + 1]).toBe('7');
      expect(args).not.toContain('/ve');
    }
    const parsed = parsePolicyEntries(`\r\n${chromeKey}\r\n    1    REG_SZ    a;http://one\r\n    2    REG_SZ    b;http://two\r\n`);
    expect(parsed).toEqual([
      { name: '1', data: 'a;http://one' },
      { name: '2', data: 'b;http://two' },
    ]);
    expect(parsePolicyQueryOutput('    2    REG_SZ    id;http://127.0.0.1:47821/extension/update.xml\r\n', '2')).toBe(
      'id;http://127.0.0.1:47821/extension/update.xml',
    );
    expect(parsePolicyQueryOutput('other text')).toBeNull();
    expect(pickUniquePolicyValueName([])).toBe('1');
    expect(pickUniquePolicyValueName([{ name: '1' }, { name: '2' }, { name: 'SomeOther' }])).toBe('3');
    expect(pickUniquePolicyValueName([{ name: '1' }], ['2'])).toBe('3');
  });

  it('serves update.xml and skein.crx on the loopback port and reports status', async () => {
    const f = await fixture();
    const reg = makeRegistryFake();
    const mgr = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: f.crxPath, manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort });
    cleanup.push(() => mgr.close());
    const port = await mgr.ensureUpdateServer();
    expect(port).toBeGreaterThanOrEqual(f.basePort);
    const status = mgr.getStatus();
    expect(status).toMatchObject({
      installed: false,
      chromePolicy: false,
      edgePolicy: false,
      updatePort: port,
      updateUrl: `http://127.0.0.1:${port}/extension/update.xml`,
      extensionId: EXT_ID,
      crxAvailable: true,
      extensionVersion: '1.2.3',
    });
    expect(status.policyValue).toBeNull();
    const xmlResp = await fetch(`http://127.0.0.1:${port}/extension/update.xml`);
    expect(xmlResp.status).toBe(200);
    expect(await xmlResp.text()).toBe(buildUpdateXml(EXT_ID, `http://127.0.0.1:${port}/extension/skein.crx`, '1.2.3'));
    const crxResp = await fetch(`http://127.0.0.1:${port}/extension/skein.crx`);
    expect(crxResp.status).toBe(200);
    expect(crxResp.headers.get('content-type')).toBe('application/x-chrome-extension');
    expect(Buffer.from(await crxResp.arrayBuffer()).toString()).toBe('Cr24fake-crx-bytes');
    expect((await fetch(`http://127.0.0.1:${port}/nope`)).status).toBe(404);
    const state = JSON.parse(fs.readFileSync(path.join(f.dataDir, 'browser-connector', 'extension-update.json'), 'utf8')) as { port: number };
    expect(state.port).toBe(port);
  });

  it('reuses the persisted stable port after restart', async () => {
    const f = await fixture();
    const reg = makeRegistryFake();
    const mgr1 = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: f.crxPath, manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort });
    const port1 = await mgr1.ensureUpdateServer();
    await mgr1.close();
    const mgr2 = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: f.crxPath, manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort + 100 });
    cleanup.push(() => mgr2.close());
    const port2 = await mgr2.ensureUpdateServer();
    expect(port2).toBe(port1);
  });

  it('writes Chrome + Edge policy under the first free numeric names and removes only its own values', async () => {
    const f = await fixture();
    const reg = makeRegistryFake({
      [chromeKey]: { '1': 'foreign-ext;http://example.test/u.xml' },
      [edgeKey]: { '1': 'foreign-a;http://example.test/a.xml', '2': 'foreign-b;http://example.test/b.xml' },
    });
    const mgr = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: f.crxPath, manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort });
    cleanup.push(() => mgr.close());
    const status = await mgr.installPolicy();
    const port = status.updatePort!;
    const expected = `${EXT_ID};http://127.0.0.1:${port}/extension/update.xml`;
    expect(status).toMatchObject({ installed: true, chromePolicy: true, edgePolicy: true, policyValue: expected });
    const installed = reg.snapshot();
    expect(installed[chromeKey]).toEqual({ '1': 'foreign-ext;http://example.test/u.xml', '2': expected });
    expect(installed[edgeKey]).toEqual({ '1': 'foreign-a;http://example.test/a.xml', '2': 'foreign-b;http://example.test/b.xml', '3': expected });
    const addCalls = reg.calls.filter((c) => c[0] === 'add');
    expect(addCalls.map((c) => c[c.indexOf('/v') + 1])).toEqual(['2', '3']);
    expect(addCalls.every((c) => c.includes('/f') && !c.includes('/ve'))).toBe(true);
    const uninstalled = await mgr.uninstallPolicy();
    expect(uninstalled).toMatchObject({ installed: false, chromePolicy: false, edgePolicy: false, policyValue: null });
    const after = reg.snapshot();
    expect(after[chromeKey]).toEqual({ '1': 'foreign-ext;http://example.test/u.xml' });
    expect(after[edgeKey]).toEqual({ '1': 'foreign-a;http://example.test/a.xml', '2': 'foreign-b;http://example.test/b.xml' });
    const delCalls = reg.calls.filter((c) => c[0] === 'delete');
    expect(delCalls.map((c) => c[c.indexOf('/v') + 1])).toEqual(['2', '3']);
    expect(delCalls.every((c) => c.includes('/f') && !c.includes('/ve'))).toBe(true);
  });

  it('rewrites only its own value when the persisted port is busy, keeping foreign entries', async () => {
    const f = await fixture();
    const reg = makeRegistryFake({ [chromeKey]: { '1': 'foreign;http://example.test/u.xml' }, [edgeKey]: { '1': 'other;http://example.test/v.xml' } });
    const mgr1 = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: f.crxPath, manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort });
    const oldPort = await mgr1.installPolicy().then((s) => s.updatePort!);
    await mgr1.close();
    const before = reg.snapshot();
    expect(before[chromeKey]['2']).toContain(`http://127.0.0.1:${oldPort}/extension/update.xml`);
    const blocker = http.createServer((_req, res) => res.end('busy'));
    await new Promise<void>((resolve) => blocker.listen(oldPort, '127.0.0.1', () => resolve()));
    cleanup.push(async () => {
      try {
        blocker.closeAllConnections?.();
      } catch {
        // ignore
      }
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    });
    const mgr2 = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: f.crxPath, manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort });
    cleanup.push(() => mgr2.close());
    const newPort = await mgr2.ensureUpdateServer();
    expect(newPort).not.toBe(oldPort);
    const newValue = `${EXT_ID};http://127.0.0.1:${newPort}/extension/update.xml`;
    const after = reg.snapshot();
    expect(after[chromeKey]['1']).toBe('foreign;http://example.test/u.xml');
    expect(after[chromeKey]['2']).toBe(newValue);
    expect(after[edgeKey]['1']).toBe('other;http://example.test/v.xml');
    expect(after[edgeKey]['2']).toBe(newValue);
    expect(mgr2.getStatus().installed).toBe(true);
    expect(mgr2.getStatus().policyValue).toBe(newValue);
    const state = JSON.parse(fs.readFileSync(path.join(f.dataDir, 'browser-connector', 'extension-update.json'), 'utf8')) as { port: number };
    expect(state.port).toBe(newPort);
  });

  it('reports a missing CRX (404) and does not throw from status', async () => {
    const f = await fixture();
    const reg = makeRegistryFake();
    const mgr = new ExtensionInstallManager({ dataDir: f.dataDir, extensionId: EXT_ID, crxPath: path.join(f.dir, 'missing.crx'), manifestPath: f.manifestPath, runner: reg.runner, basePort: f.basePort });
    cleanup.push(() => mgr.close());
    const port = await mgr.ensureUpdateServer();
    expect(mgr.getStatus().crxAvailable).toBe(false);
    const resp = await fetch(`http://127.0.0.1:${port}/extension/skein.crx`);
    expect(resp.status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${port}/extension/update.xml`)).status).toBe(200);
  });
});
