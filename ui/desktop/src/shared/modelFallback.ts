export interface ModelFallbackConfig {
  autoSelect: boolean;
  fallbackChain: string[];
}

export const MODEL_FALLBACK_STORAGE_KEY = 'skein.modelFallback';

const DEFAULT_CONFIG: ModelFallbackConfig = {
  autoSelect: false,
  fallbackChain: [],
};

/** Loads persisted model fallback and auto-selection preferences from localStorage. */
export function loadFallbackConfig(): ModelFallbackConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_CONFIG };
    const raw = localStorage.getItem(MODEL_FALLBACK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ModelFallbackConfig>;
    return {
      autoSelect: Boolean(parsed.autoSelect),
      fallbackChain: Array.isArray(parsed.fallbackChain)
        ? parsed.fallbackChain.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [],
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/** Saves model fallback preferences to localStorage. */
export function saveFallbackConfig(config: ModelFallbackConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      MODEL_FALLBACK_STORAGE_KEY,
      JSON.stringify({
        autoSelect: Boolean(config.autoSelect),
        fallbackChain: config.fallbackChain.filter((id) => id.trim().length > 0),
      }),
    );
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

/** Picks the next untried fallback model when the active model fails a turn. */
export function selectNextFallbackModel(
  currentModelId: string,
  triedModelIds: string[],
  availableIds: string[],
  config: ModelFallbackConfig,
): string | null {
  const tried = new Set(triedModelIds);
  if (currentModelId) tried.add(currentModelId);
  const availSet = new Set(availableIds);

  for (const candidate of config.fallbackChain) {
    if (candidate && !tried.has(candidate) && availSet.has(candidate)) {
      return candidate;
    }
  }
  if (config.autoSelect) {
    for (const candidate of availableIds) {
      if (candidate && !tried.has(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}
