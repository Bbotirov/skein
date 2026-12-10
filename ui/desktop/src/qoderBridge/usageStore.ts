import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  usageModelKey,
  type UsageAggregateRow,
  type UsageFilter,
  type UsagePrice,
  type UsageRecord,
  type UsageReport,
} from '../shared/usage';
import { writeUtf8NoBom } from './providerConfig';

export const MAX_USAGE_RECORDS = 20000;

interface UsageFile {
  version: 1;
  records: UsageRecord[];
  prices: Record<string, UsagePrice>;
}

function localDay(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function rangeStart(range: UsageFilter['range'], now: Date): number {
  if (!range || range === 'all') return Number.NEGATIVE_INFINITY;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === '7d') start.setDate(start.getDate() - 6);
  if (range === '30d') start.setDate(start.getDate() - 29);
  return start.getTime();
}

export class UsageStore {
  private readonly file: string;
  private state: UsageFile;

  constructor(
    dataDir: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.file = path.join(dataDir, 'usage', 'usage.json');
    this.state = this.load();
  }

  private load(): UsageFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<UsageFile>;
      return {
        version: 1,
        records: Array.isArray(raw.records) ? raw.records : [],
        prices: raw.prices && typeof raw.prices === 'object' ? raw.prices : {},
      };
    } catch {
      return { version: 1, records: [], prices: {} };
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeUtf8NoBom(tmp, `${JSON.stringify(this.state, null, 2)}\n`);
    fs.renameSync(tmp, this.file);
  }

  public getFilePath(): string {
    return this.file;
  }

  public record(input: Omit<UsageRecord, 'id' | 'at'> & { at?: string }): UsageRecord {
    const rec: UsageRecord = {
      ...input,
      id: `u_${crypto.randomBytes(6).toString('hex')}`,
      at: input.at ?? this.now().toISOString(),
      inputTokens: Math.max(0, Math.round(input.inputTokens || 0)),
      outputTokens: Math.max(0, Math.round(input.outputTokens || 0)),
      durationMs: Math.max(0, Math.round(input.durationMs || 0)),
    };
    this.state.records.push(rec);
    if (this.state.records.length > MAX_USAGE_RECORDS) {
      this.state.records.splice(0, this.state.records.length - MAX_USAGE_RECORDS);
    }
    this.save();
    return rec;
  }

  public setPrice(modelKey: string, price: UsagePrice | null): void {
    if (price === null) {
      delete this.state.prices[modelKey];
    } else {
      if (!(price.inputPerMTok >= 0 && price.outputPerMTok >= 0)) throw new Error('Prices must be non-negative numbers');
      this.state.prices[modelKey] = { inputPerMTok: price.inputPerMTok, outputPerMTok: price.outputPerMTok };
    }
    this.save();
  }

  private costOf(rec: UsageRecord): number | null {
    const price = this.state.prices[usageModelKey(rec.provider, rec.model)];
    if (!price) return null;
    return (rec.inputTokens * price.inputPerMTok + rec.outputTokens * price.outputPerMTok) / 1_000_000;
  }

  public report(filter: UsageFilter = {}): UsageReport {
    const from = rangeStart(filter.range, this.now());
    const records = this.state.records.filter(
      (r) =>
        new Date(r.at).getTime() >= from &&
        (!filter.model || usageModelKey(r.provider, r.model) === filter.model) &&
        (!filter.sessionId || r.sessionId === filter.sessionId),
    );

    const group = (keyOf: (r: UsageRecord) => string, labelOf: (r: UsageRecord) => string) => {
      const rows = new Map<string, UsageAggregateRow>();
      for (const r of records) {
        const key = keyOf(r);
        const row =
          rows.get(key) ??
          ({ key, label: labelOf(r), turns: 0, inputTokens: 0, outputTokens: 0, durationMs: 0, costUsd: null } as UsageAggregateRow);
        row.turns += 1;
        row.inputTokens += r.inputTokens;
        row.outputTokens += r.outputTokens;
        row.durationMs += r.durationMs;
        const cost = this.costOf(r);
        if (cost !== null) row.costUsd = (row.costUsd ?? 0) + cost;
        if (r.sessionTitle) row.label = labelOf(r);
        rows.set(key, row);
      }
      return [...rows.values()];
    };

    const totals = { turns: 0, inputTokens: 0, outputTokens: 0, durationMs: 0, costUsd: null as number | null, pricedTurns: 0 };
    for (const r of records) {
      totals.turns += 1;
      totals.inputTokens += r.inputTokens;
      totals.outputTokens += r.outputTokens;
      totals.durationMs += r.durationMs;
      const cost = this.costOf(r);
      if (cost !== null) {
        totals.costUsd = (totals.costUsd ?? 0) + cost;
        totals.pricedTurns += 1;
      }
    }

    const byTokens = (a: UsageAggregateRow, b: UsageAggregateRow) =>
      b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens);
    return {
      totals,
      byDay: group((r) => localDay(r.at), (r) => localDay(r.at)).sort((a, b) => b.key.localeCompare(a.key)),
      bySession: group((r) => r.sessionId, (r) => r.sessionTitle || r.sessionId).sort(byTokens),
      byModel: group((r) => usageModelKey(r.provider, r.model), (r) => usageModelKey(r.provider, r.model)).sort(byTokens),
      models: [...new Set(this.state.records.map((r) => usageModelKey(r.provider, r.model)))].sort(),
      prices: { ...this.state.prices },
      recordCount: records.length,
      filePath: this.file,
    };
  }
}
