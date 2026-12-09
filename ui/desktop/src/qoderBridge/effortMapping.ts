import { GOOSE_THINKING_EFFORTS, type ThinkingEffort } from '../shared/settings';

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
