import fs from 'node:fs';
import path from 'node:path';
import type { PermissionAuditEntryDto } from '../shared/tools';
import { writeUtf8NoBom } from './providerConfig';

export type PermissionAuditEntry = PermissionAuditEntryDto;

/** S24-A: the permission audit log, a bounded JSON file in the data dir (no tool output, commands cut to 300 chars). */
export class PermissionAudit {
  private entries: PermissionAuditEntry[] | null = null;
  private readonly file: string;

  constructor(dataDir: string, private readonly limit: () => number) {
    this.file = path.join(dataDir, 'permissions-audit.json');
  }

  private load(): PermissionAuditEntry[] {
    if (this.entries) return this.entries;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown;
      this.entries = Array.isArray(raw) ? (raw as PermissionAuditEntry[]) : [];
    } catch {
      this.entries = [];
    }
    return this.entries;
  }

  public add(entry: Omit<PermissionAuditEntry, 'ts'>): void {
    const list = this.load();
    list.push({ ...entry, summary: entry.summary?.slice(0, 300), ts: new Date().toISOString() });
    const max = Math.max(50, this.limit());
    if (list.length > max) list.splice(0, list.length - max);
    this.save();
  }

  public list(): PermissionAuditEntry[] {
    return [...this.load()].reverse();
  }

  public clear(): void {
    this.entries = [];
    this.save();
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeUtf8NoBom(tmp, `${JSON.stringify(this.entries ?? [])}\n`);
      fs.renameSync(tmp, this.file);
    } catch {
      // Audit is best effort; the decision itself already happened.
    }
  }
}
