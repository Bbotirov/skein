/** S29-K2: the fallback model may only be persisted after settings and sessions hydrated. */
export function canAdoptFallbackModel(
  fallbackModelId: string | null,
  sessionHydrated: boolean,
  settingsLoaded: boolean,
): boolean {
  return Boolean(fallbackModelId && sessionHydrated && settingsLoaded);
}
