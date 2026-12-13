import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  guardAttachPaths,
  guardRevealPath,
  guardShareSavePath,
  guardShotPath,
  isBlockedSensitivePath,
  isUncPath,
} from '../pathGuards';

describe('pathGuards (L-P2)', () => {
  let tmpDir: string;
  let shotsDir: string;
  let dataDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-l2-'));
    shotsDir = path.join(tmpDir, 'shots');
    dataDir = path.join(tmpDir, 'data');
    fs.mkdirSync(shotsDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects UNC paths and credential directories', () => {
    expect(isUncPath('\\\\fileserver\\share\\a.txt')).toBe(true);
    expect(isUncPath('//server/share/file.png')).toBe(true);
    expect(isUncPath('bad\0path.png')).toBe(true);
    expect(isUncPath(path.join(tmpDir, 'ok.txt'))).toBe(false);

    expect(isBlockedSensitivePath(path.join(os.homedir(), '.ssh', 'id_ed25519'))).toBe(true);
    expect(isBlockedSensitivePath(path.join(os.homedir(), '.aws', 'credentials'))).toBe(true);
    expect(isBlockedSensitivePath(path.join(os.homedir(), '.config', 'goose', 'config.yaml'))).toBe(true);
    expect(isBlockedSensitivePath(tmpDir)).toBe(false);
  });

  it('guards screenshot paths (guardShotPath)', () => {
    const rel = guardShotPath('S26-demo.png', shotsDir, dataDir);
    expect(rel).toBe(path.join(shotsDir, 'S26-demo.png'));

    const insideData = guardShotPath(path.join(dataDir, 'sub', 'x.png'), shotsDir, dataDir);
    expect(insideData).toBe(path.join(dataDir, 'sub', 'x.png'));

    expect(() => guardShotPath('../escape.png', shotsDir, dataDir)).toThrow();
    expect(() => guardShotPath('\\\\evil\\share\\a.png', shotsDir, dataDir)).toThrow();
    expect(() => guardShotPath(path.join(tmpDir, 'outside.png'), shotsDir, dataDir)).toThrow();
    expect(() => guardShotPath(path.join(shotsDir, 'bad.exe'), shotsDir, dataDir)).toThrow();
  });

  it('guards reveal paths (guardRevealPath)', () => {
    const sampleFile = path.join(tmpDir, 'hello.txt');
    fs.writeFileSync(sampleFile, 'hi');
    expect(guardRevealPath(sampleFile)).toBe(fs.realpathSync(sampleFile));
    expect(guardRevealPath('relative.txt')).toBeNull();
    expect(guardRevealPath('\\\\server\\share\\file.txt')).toBeNull();
    expect(guardRevealPath(path.join(tmpDir, 'missing.txt'))).toBeNull();
    expect(guardRevealPath(path.join(os.homedir(), '.ssh', 'id_rsa'))).toBeNull();
  });

  it('guards share save and attach paths (guardShareSavePath, guardAttachPaths)', () => {
    const mdTarget = guardShareSavePath(tmpDir, 'chat-export.md');
    expect(mdTarget).toBe(path.join(tmpDir, 'chat-export.md'));
    expect(() => guardShareSavePath(tmpDir, 'payload.bat')).toThrow();
    expect(() => guardShareSavePath('\\\\nas\\exports', 'chat.md')).toThrow();

    const fileA = path.join(tmpDir, 'a.ts');
    fs.writeFileSync(fileA, 'export const a = 1;');
    expect(guardAttachPaths([fileA])).toEqual([fileA]);
    expect(() => guardAttachPaths(['relative/a.ts'])).toThrow();
    expect(() => guardAttachPaths([path.join(os.homedir(), '.aws', 'config')])).toThrow();
  });
});
