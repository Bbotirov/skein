// S25: MCP secrets leave config.yaml for the vault; web-search gets provider + env_keys.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDefaultConfigYaml, isSecretEnvName, moveExtensionEnvSecrets, moveGooseSecretsFile, readExtensionEnvKeys, setExtensionEnv } from '../providerConfig';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function configWith(extra: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-cfg-'));
  dirs.push(dir);
  const file = path.join(dir, 'config.yaml');
  const base = buildDefaultConfigYaml(false);
  fs.writeFileSync(file, base.replace('extensions:\n', `extensions:\n${extra}`), 'utf8');
  return file;
}

const USER_EXT = [
  '  my-db:',
  '    enabled: true',
  '    type: stdio',
  '    name: my-db',
  '    cmd: node',
  '    args:',
  '      - server.js',
  '    envs:',
  '      DB_PASSWORD: "s3cr3t-value-123"',
  "      API_TOKEN: 'tok''en-xyz'",
  '      SKEIN_MODE: plain',
  '      PATH: C:\\tools',
  '    env_keys: []',
  '    timeout: 300',
  '',
].join('\n');

describe('config.yaml secrets (S25)', () => {
  it('reads goose-style (serde_yaml) unindented env_keys lists', () => {
    const file = configWith(USER_EXT.replace('    env_keys: []', '    env_keys:\n    - OLD_KEY'));
    expect(readExtensionEnvKeys(file)['my-db']).toEqual(['OLD_KEY']);
    moveExtensionEnvSecrets(file, () => undefined);
    expect(readExtensionEnvKeys(file)['my-db']).toEqual(['OLD_KEY', 'DB_PASSWORD', 'API_TOKEN']);
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/^ {4}- OLD_KEY$/m);
  });

  it('classifies env names', () => {
    expect(isSecretEnvName('BRAVE_API_KEY')).toBe(true);
    expect(isSecretEnvName('DB_PASSWORD')).toBe(true);
    expect(isSecretEnvName('PATH')).toBe(false);
    expect(isSecretEnvName('ELECTRON_RUN_AS_NODE')).toBe(false);
    expect(isSecretEnvName('SKEIN_WORKSPACE')).toBe(false);
    expect(isSecretEnvName('GOOSE_MODE')).toBe(false);
    expect(isSecretEnvName('bad name')).toBe(false);
  });

  it('moves secret env values to the store and keeps their names in env_keys', () => {
    const file = configWith(USER_EXT);
    const stored: Record<string, string> = {};
    const moved = moveExtensionEnvSecrets(file, (k, v) => {
      stored[k] = v;
    });
    expect(moved.sort()).toEqual(['API_TOKEN', 'DB_PASSWORD']);
    expect(stored).toEqual({ DB_PASSWORD: 's3cr3t-value-123', API_TOKEN: "tok'en-xyz" });
    const yaml = fs.readFileSync(file, 'utf8');
    expect(yaml).not.toContain('s3cr3t-value-123');
    expect(yaml).not.toContain('en-xyz');
    expect(yaml).toContain('      SKEIN_MODE: "plain"');
    expect(yaml).toContain('      - DB_PASSWORD');
    expect(readExtensionEnvKeys(file)['my-db']).toEqual(['DB_PASSWORD', 'API_TOKEN']);
    // The rest of the block and other extensions are untouched; a second pass changes nothing.
    expect(yaml).toContain('    timeout: 300\n  developer:');
    expect(moveExtensionEnvSecrets(file, () => undefined)).toEqual([]);
    expect(fs.readFileSync(file, 'utf8')).toBe(yaml);
  });

  it('sets web-search provider env and env_keys, keeping ELECTRON_RUN_AS_NODE', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-cfg-'));
    dirs.push(dir);
    const file = path.join(dir, 'config.yaml');
    fs.writeFileSync(file, buildDefaultConfigYaml(false).replace('    envs: {}', '    envs:\n      ELECTRON_RUN_AS_NODE: "1"'), 'utf8');
    expect(setExtensionEnv(file, 'web-search', { SKEIN_WEB_SEARCH_PROVIDER: 'brave' }, ['BRAVE_API_KEY'])).toBe(true);
    expect(readExtensionEnvKeys(file)['web-search']).toEqual(['BRAVE_API_KEY']);
    const yaml = fs.readFileSync(file, 'utf8');
    const block = yaml.slice(yaml.indexOf('  web-search:'), yaml.indexOf('  fetch:'));
    expect(block).toContain('ELECTRON_RUN_AS_NODE: "1"');
    expect(block).toContain('SKEIN_WEB_SEARCH_PROVIDER: "brave"');
    expect(setExtensionEnv(file, 'web-search', { SKEIN_WEB_SEARCH_PROVIDER: 'brave' }, ['BRAVE_API_KEY'])).toBe(false);
    expect(setExtensionEnv(file, 'web-search', {}, [])).toBe(true);
    expect(readExtensionEnvKeys(file)['web-search']).toEqual([]);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('SKEIN_WEB_SEARCH_PROVIDER');
  });

  it('moves secret-named entries of goose secrets.yaml to the store and keeps GOOSE_* settings', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-sec-'));
    dirs.push(dir);
    const file = path.join(dir, 'secrets.yaml');
    fs.writeFileSync(file, 'QODER_MCP_TOKEN_X: "tok-1"\nGOOSE_PROVIDER__API_KEY: keep\nDB_PASS: \'p\'\'w\'\n', 'utf8');
    const stored: Record<string, string> = {};
    expect(moveGooseSecretsFile(file, (k, v) => (stored[k] = v)).sort()).toEqual(['DB_PASS', 'QODER_MCP_TOKEN_X']);
    expect(stored).toEqual({ QODER_MCP_TOKEN_X: 'tok-1', DB_PASS: "p'w" });
    expect(fs.readFileSync(file, 'utf8')).toBe('GOOSE_PROVIDER__API_KEY: keep\n');
    expect(moveGooseSecretsFile(path.join(dir, 'missing.yaml'), () => undefined)).toEqual([]);
  });
});
