import { GOOSE_THINKING_EFFORTS, type AppSettings, type ThinkingEffort } from '../shared/settings';

export { GOOSE_THINKING_EFFORTS };

export interface ThinkingEffortExtraction {
  supported: boolean;
  values: ThinkingEffort[];
  current?: ThinkingEffort;
}

export function isGooseThinkingEffort(value: unknown): value is ThinkingEffort {
  return (
    typeof value === 'string' &&
    (GOOSE_THINKING_EFFORTS as readonly string[]).includes(value)
  );
}

function collectOptionValues(rawOptions: unknown): ThinkingEffort[] {
  if (!Array.isArray(rawOptions)) return [];
  const collected: ThinkingEffort[] = [];
  const seen = new Set<ThinkingEffort>();

  const pushIfValid = (val: unknown) => {
    if (isGooseThinkingEffort(val) && !seen.has(val)) {
      seen.add(val);
      collected.push(val);
    }
  };

  for (const item of rawOptions) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (Array.isArray(obj.options)) {
      for (const nested of obj.options) {
        if (nested && typeof nested === 'object') {
          pushIfValid((nested as Record<string, unknown>).value);
        }
      }
    } else {
      pushIfValid(obj.value);
    }
  }
  return collected;
}

/**
 * Extracts supported Goose thinking_effort values from ACP session configOptions.
 */
export function extractThinkingEffortOptions(configOptions?: unknown): ThinkingEffortExtraction {
  if (!Array.isArray(configOptions)) {
    return { supported: false, values: [] };
  }

  const target = configOptions.find((entry): entry is Record<string, unknown> => {
    if (!entry || typeof entry !== 'object') return false;
    const obj = entry as Record<string, unknown>;
    return obj.id === 'thinking_effort' || obj.category === 'thought_level';
  });

  if (!target || target.type !== 'select') {
    return { supported: false, values: [] };
  }

  const values = collectOptionValues(target.options);
  if (values.length === 0) {
    return { supported: false, values: [] };
  }

  const current =
    isGooseThinkingEffort(target.currentValue) && values.includes(target.currentValue)
      ? target.currentValue
      : undefined;

  return {
    supported: true,
    values,
    ...(current ? { current } : {}),
  };
}

/**
 * S29-K1: Goose masks thinking_effort to ['off'] for custom OpenAI-compatible providers even when
 * the model declares reasoning support. A model marked as thinking in Skein still offers the full
 * 1:1 effort list; the model proxy forwards the selected effort upstream.
 */
export function resolveAllowedEfforts(
  acpEfforts: readonly ThinkingEffort[] | null | undefined,
  supportsThinking: boolean,
): ThinkingEffort[] {
  if (!supportsThinking) return [];
  if (Array.isArray(acpEfforts) && acpEfforts.length > 0) {
    if (acpEfforts.length === 1 && acpEfforts[0] === 'off') return [...GOOSE_THINKING_EFFORTS];
    return [...acpEfforts];
  }
  return [...GOOSE_THINKING_EFFORTS];
}

/**
 * Maps UI ThinkingEffort strictly 1:1 to Goose ACP thinking_effort values.
 * Returns null if the value is invalid or unsupported by the active model.
 */
export function mapUiEffortToGooseValue(
  effort: unknown,
  available?: readonly ThinkingEffort[] | null,
): ThinkingEffort | null {
  if (!isGooseThinkingEffort(effort)) {
    return null;
  }
  if (Array.isArray(available)) {
    if (available.length === 0 || !available.includes(effort)) {
      return null;
    }
  }
  return effort;
}

/**
 * S24-K: Manage Models overrides reach goose. A model without reasoning, or with Thinking off,
 * runs with effort "off"; otherwise the composer value wins, then the model's saved effort.
 */
/** Proxy effort precedence: active turn request > saved session meta > model override > default setting. */
export function pickProxyEffort(args: {
  runEffort?: string | null;
  metaEffort?: string | null;
  overrideEffort?: string | null;
  defaultEffort?: string | null;
}): string | null {
  return args.runEffort || args.metaEffort || args.overrideEffort || args.defaultEffort || null;
}

/** Default draft effort for a model: model override first, then settings default, else medium. */
export function resolveDraftEffort(
  model: { defaultReasoningEffort?: unknown; overrides?: Record<string, { thinkingEffort?: unknown } | undefined> },
  modelId?: string,
): ThinkingEffort {
  const ov = modelId ? model.overrides?.[modelId]?.thinkingEffort : undefined;
  if (isGooseThinkingEffort(ov)) return ov;
  const def = model.defaultReasoningEffort;
  return isGooseThinkingEffort(def) ? def : 'medium';
}

export function effectiveEffort(
  modelId: string | undefined,
  requested: string | undefined,
  settings: Pick<AppSettings, 'model'>,
): string | undefined {
  if (!modelId) return requested;
  const cm = settings.model.customModels.find((m) => m.id === modelId);
  const ov = settings.model.overrides[modelId];
  if (cm && !cm.capabilities.includes('thinking')) return 'off';
  if (ov && ov.thinking === false) return 'off';
  return requested || ov?.thinkingEffort || undefined;
}
