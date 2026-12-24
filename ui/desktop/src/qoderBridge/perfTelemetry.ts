import fs from 'node:fs';
import path from 'node:path';

export interface SseUsageMetrics {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
}

/**
 * Parses upstream Chat Completions SSE bytes just enough to report first-seen milestones,
 * model id, usage and [DONE]. Never inspects or stores prompt/reasoning text content.
 */
export class SsePerfObserver {
  private lineBuffer = '';
  private eventLines: string[] = [];
  private sawSse = false;
  private sawReasoning = false;
  private sawText = false;
  private sawModel = false;
  private sawDone = false;

  constructor(private readonly onEvent: (name: string, data?: Record<string, unknown>) => void) {}

  private flushEvent(): void {
    if (this.eventLines.length === 0) return;
    const dataLines = this.eventLines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, ''));
    this.eventLines = [];
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n');
    const trimmed = payload.trim();
    if (!this.sawSse) {
      this.sawSse = true;
      this.onEvent('firstSse');
    }
    if (trimmed === '[DONE]') {
      if (!this.sawDone) {
        this.sawDone = true;
        this.onEvent('done');
      }
      return;
    }
    if (!trimmed.startsWith('{')) return;
    // Cheap pre-filter before JSON.parse for the common high-frequency chunks
    const mayNeedParse =
      (!this.sawModel && trimmed.includes('"model"')) ||
      (!this.sawReasoning && trimmed.includes('reasoning')) ||
      (!this.sawText && trimmed.includes('"content"')) ||
      trimmed.includes('"usage"');
    if (!mayNeedParse) return;

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!obj || typeof obj !== 'object') return;

    if (!this.sawModel && typeof obj.model === 'string' && obj.model) {
      this.sawModel = true;
      this.onEvent('model', { model: obj.model });
    }

    const choices = Array.isArray(obj.choices) ? obj.choices : [];
    if (!this.sawReasoning || !this.sawText) {
      for (const raw of choices) {
        if (!raw || typeof raw !== 'object') continue;
        const delta = (raw as Record<string, unknown>).delta as Record<string, unknown> | undefined;
        if (!delta || typeof delta !== 'object') continue;
        if (!this.sawReasoning) {
          const r1 = typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
          const r2 = typeof delta.reasoning === 'string' ? delta.reasoning : '';
          if (r1.length > 0 || r2.length > 0) {
            this.sawReasoning = true;
            this.onEvent('firstReasoning');
          }
        }
        if (!this.sawText && typeof delta.content === 'string' && delta.content.length > 0) {
          this.sawText = true;
          this.onEvent('firstText');
        }
      }
    }

    const u = obj.usage as Record<string, unknown> | undefined;
    if (u && typeof u === 'object') {
      const ptd = u.prompt_tokens_details as Record<string, unknown> | undefined;
      const ctd = u.completion_tokens_details as Record<string, unknown> | undefined;
      const usage: SseUsageMetrics = {
        inputTokens: typeof u.prompt_tokens === 'number' ? u.prompt_tokens : 0,
        outputTokens: typeof u.completion_tokens === 'number' ? u.completion_tokens : 0,
        cachedTokens: ptd && typeof ptd.cached_tokens === 'number' ? ptd.cached_tokens : 0,
        reasoningTokens: ctd && typeof ctd.reasoning_tokens === 'number' ? ctd.reasoning_tokens : 0,
      };
      this.onEvent('usage', usage as unknown as Record<string, unknown>);
    }
  }

  push(chunk: string): void {
    this.lineBuffer += chunk;
    let nl = this.lineBuffer.indexOf('\n');
    while (nl !== -1) {
      const raw = this.lineBuffer.slice(0, nl);
      this.lineBuffer = this.lineBuffer.slice(nl + 1);
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      if (line === '') this.flushEvent();
      else this.eventLines.push(line);
      nl = this.lineBuffer.indexOf('\n');
    }
  }

  finish(): void {
    if (this.lineBuffer.length > 0) {
      this.eventLines.push(this.lineBuffer);
      this.lineBuffer = '';
    }
    this.flushEvent();
    if (!this.sawDone) {
      this.sawDone = true;
      this.onEvent('done');
    }
  }
}

let cachedDir: string | null = null;

/** Opt-in JSONL milestone sink; no-op unless SKEIN_PERF_TELEMETRY_FILE is set. */
export function appendPerfTelemetry(event: Record<string, unknown>): void {
  const file = process.env.SKEIN_PERF_TELEMETRY_FILE?.trim();
  if (!file) return;
  const mono = performance.now();
  const dir = path.dirname(file);
  if (cachedDir !== dir) {
    fs.mkdirSync(dir, { recursive: true });
    cachedDir = dir;
  }
  const line = `${JSON.stringify({ ...event, tsMono: mono, tsEpoch: performance.timeOrigin + mono })}\n`;
  try {
    fs.appendFileSync(file, line, { encoding: 'utf8' });
  } catch {
    try {
      cachedDir = null;
      fs.mkdirSync(dir, { recursive: true });
      cachedDir = dir;
      fs.appendFileSync(file, line, { encoding: 'utf8' });
    } catch {
      // Telemetry must never break a model turn
    }
  }
}

const turnMonoBySession = new Map<string, number>();
const streamStateBySession = new Map<string, { thinking: boolean; text: boolean }>();

export function markTurnStart(sessionId: string, atMono: number = performance.now()): void {
  if (!process.env.SKEIN_PERF_TELEMETRY_FILE) return;
  turnMonoBySession.set(sessionId, atMono);
  streamStateBySession.set(sessionId, { thinking: false, text: false });
}

export function turnElapsedMono(sessionId: string): number | null {
  const startMono = turnMonoBySession.get(sessionId);
  if (startMono === undefined) return null;
  return Math.round((performance.now() - startMono) * 100) / 100;
}

export function appendTurnStage(sessionId: string, stage: string, extra?: Record<string, unknown>): void {
  if (!process.env.SKEIN_PERF_TELEMETRY_FILE) return;
  const startMono = turnMonoBySession.get(sessionId);
  appendPerfTelemetry({
    kind: 'bridge_stage',
    sessionId,
    stage,
    ...(startMono !== undefined ? { turnElapsedMs: Math.round((performance.now() - startMono) * 100) / 100 } : {}),
    ...extra,
  });
}

interface StreamLikeEvent {
  type: string;
  sessionId?: string;
  delta?: string;
  error?: string;
  usage?: unknown;
  durationMs?: number;
}

export function recordStreamTelemetry(rawEv: StreamLikeEvent): void {
  if (!process.env.SKEIN_PERF_TELEMETRY_FILE) return;
  const sessionId = rawEv.sessionId || '';
  const startMono = turnMonoBySession.get(sessionId);
  const st = streamStateBySession.get(sessionId);
  if (!st || startMono === undefined) return;
  const turnElapsedMs = Math.round((performance.now() - startMono) * 100) / 100;

  if (rawEv.type === 'run_start') {
    appendPerfTelemetry({ kind: 'stream_ipc', sessionId, event: 'run_start_sent', turnElapsedMs });
  } else if (rawEv.type === 'thinking_delta' && !st.thinking && (rawEv.delta ?? '').length > 0) {
    st.thinking = true;
    appendPerfTelemetry({ kind: 'stream_ipc', sessionId, event: 'first_thinking_delta', turnElapsedMs });
  } else if (rawEv.type === 'text_delta' && !st.text && (rawEv.delta ?? '').trim().length > 0) {
    st.text = true;
    appendPerfTelemetry({ kind: 'stream_ipc', sessionId, event: 'first_text_delta', turnElapsedMs });
  } else if (rawEv.type === 'tool_start') {
    appendPerfTelemetry({ kind: 'stream_ipc', sessionId, event: 'tool_start', turnElapsedMs });
  } else if (rawEv.type === 'tool_end') {
    appendPerfTelemetry({ kind: 'stream_ipc', sessionId, event: 'tool_end', turnElapsedMs, durationMs: rawEv.durationMs });
  } else if (rawEv.type === 'done' || rawEv.type === 'aborted' || rawEv.type === 'error') {
    appendPerfTelemetry({
      kind: 'stream_ipc',
      sessionId,
      event: `turn_${rawEv.type}`,
      turnElapsedMs,
      ...(rawEv.usage ? { usage: rawEv.usage } : {}),
      ...(rawEv.error ? { error: rawEv.error.slice(0, 300) } : {}),
    });
    turnMonoBySession.delete(sessionId);
    streamStateBySession.delete(sessionId);
  }
}
