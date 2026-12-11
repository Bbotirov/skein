import fs from 'node:fs';
import path from 'node:path';
import { writeUtf8NoBom } from './providerConfig';

/** The OS cipher the vault relies on: Electron safeStorage (DPAPI on Windows) in the app, a fake in tests. */
export interface VaultCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface VaultFile {
  version: 1;
  entries: Record<string, string>;
}

/**
 * API keys for user-added models. Only ciphertext reaches the disk; plain keys exist in memory
 * of the main process while a request is proxied. Nothing here logs or returns a key except get().
 */
export class KeyVault {
  private readonly filePath: string;
  private readonly cipher: VaultCipher;
  private entries: Record<string, string> | undefined;

  constructor(filePath: string, cipher: VaultCipher) {
    this.filePath = path.resolve(filePath);
    this.cipher = cipher;
  }

  public isAvailable(): boolean {
    try {
      return this.cipher.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  public has(id: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.load(), id);
  }

  public get(id: string): string | undefined {
    const blob = this.load()[id];
    if (!blob || !this.isAvailable()) return undefined;
    try {
      return this.cipher.decryptString(Buffer.from(blob, 'base64'));
    } catch {
      return undefined;
    }
  }

  public set(id: string, key: string): void {
    if (!this.isAvailable()) {
      throw new Error('Secure key storage is not available on this system, so the key was not saved');
    }
    const value = key.trim();
    if (!value) throw new Error('API key is empty');
    const next = { ...this.load(), [id]: this.cipher.encryptString(value).toString('base64') };
    this.save(next);
  }

  public delete(id: string): boolean {
    const current = this.load();
    if (!Object.prototype.hasOwnProperty.call(current, id)) return false;
    const { [id]: _removed, ...rest } = current;
    this.save(rest);
    return true;
  }

  public ids(): string[] {
    return Object.keys(this.load());
  }

  private load(): Record<string, string> {
    if (this.entries) return this.entries;
    let entries: Record<string, string> = {};
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<VaultFile>;
      if (raw && raw.version === 1 && raw.entries && typeof raw.entries === 'object') {
        entries = Object.fromEntries(
          Object.entries(raw.entries).filter(([, v]) => typeof v === 'string' && v.length > 0),
        );
      }
    } catch {
      entries = {};
    }
    this.entries = entries;
    return entries;
  }

  private save(entries: Record<string, string>): void {
    const file: VaultFile = { version: 1, entries };
    const tmp = `${this.filePath}.tmp`;
    writeUtf8NoBom(tmp, `${JSON.stringify(file, null, 2)}\n`);
    fs.renameSync(tmp, this.filePath);
    this.entries = entries;
  }
}
