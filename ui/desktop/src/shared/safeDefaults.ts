/**
 * S24 safe defaults: new tasks start in "Ask every time" and computer use is off until the user turns it on.
 * The S16–S20 E2E suites were written against the older defaults (Full access, computer use on). They run with
 * QODER_E2E=1 and keep those defaults unless SKEIN_E2E_SAFE_DEFAULTS=1 (the S24 suite sets it). Production
 * builds never set QODER_E2E, so they always get the safe defaults.
 */
export function legacyE2eDefaults(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return env.QODER_E2E === '1' && env.SKEIN_E2E_SAFE_DEFAULTS !== '1';
}

/** Session MCP servers that stay off until the user enables them. */
export const OPT_IN_SESSION_MCP = ['computer-use'];
