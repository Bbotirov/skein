export interface DiagnosticsSnapshot {
  taskId: string;
  title: string;
  modelId: string;
  cwd?: string;
  contextPercent: number;
  turnsCount: number;
  totalTokens: number;
  lastTtfbMs?: number;
  avgToolLatencyMs?: number;
  toolNames: string[];
  recentNotes: string[];
}

const SECRET_PATTERNS: RegExp[] = [
  /\boc_sk_[A-Za-z0-9_-]{6,}\b/g,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{10,}\b/g,
  /\bAIza[A-Za-z0-9_-]{10,}\b/g,
  /\b(Bearer\s+)[A-Za-z0-9._-]{8,}/gi,
  /((?:x-api-key|authorization|api_key|apiKey|token)\s*[:=]\s*["']?)[A-Za-z0-9._-]{6,}/gi,
  /(https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/)[0-9a-f]{24,}(\/p\/)/gi,
];

export function redactSecrets(input: string, extraSecrets: readonly string[] = []): string {
  let out = input;
  for (const raw of extraSecrets) {
    const s = raw.trim();
    if (s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  out = out.replace(SECRET_PATTERNS[0], '[REDACTED]');
  out = out.replace(SECRET_PATTERNS[1], '[REDACTED]');
  out = out.replace(SECRET_PATTERNS[2], '[REDACTED]');
  out = out.replace(SECRET_PATTERNS[3], '[REDACTED]');
  out = out.replace(SECRET_PATTERNS[4], '$1[REDACTED]');
  out = out.replace(SECRET_PATTERNS[5], '$1[REDACTED]');
  out = out.replace(SECRET_PATTERNS[6], '$1[REDACTED]$2');
  return out;
}

export function buildRedactedDebugBundle(
  snapshot: DiagnosticsSnapshot,
  extraSecrets: readonly string[] = [],
): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    product: 'Skein',
    taskId: snapshot.taskId,
    title: redactSecrets(snapshot.title, extraSecrets),
    modelId: snapshot.modelId,
    cwd: snapshot.cwd ? redactSecrets(snapshot.cwd, extraSecrets) : undefined,
    contextPercent: snapshot.contextPercent,
    turnsCount: snapshot.turnsCount,
    totalTokens: snapshot.totalTokens,
    lastTtfbMs: snapshot.lastTtfbMs ?? null,
    avgToolLatencyMs: snapshot.avgToolLatencyMs ?? null,
    toolNames: snapshot.toolNames,
    recentNotes: snapshot.recentNotes.map((n) => redactSecrets(n, extraSecrets)),
  };
  return JSON.stringify(payload, null, 2);
}
