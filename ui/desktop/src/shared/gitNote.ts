export interface GitPreferences {
  branchPrefix?: string;
  commitInstructions?: string;
}

/** System note carrying Settings → Git to the agent; empty when nothing is set. */
export function gitPreferencesNote(prefs: GitPreferences | undefined): string {
  const prefix = prefs?.branchPrefix?.trim() ?? '';
  const commit = prefs?.commitInstructions?.trim() ?? '';
  if (!prefix && !commit) return '';
  const lines = ['Skein git preferences (set by the user in Settings → Git):'];
  if (prefix) lines.push(`- When you create a git branch, start its name with "${prefix}".`);
  if (commit) lines.push(`- When you write a git commit message, follow these instructions:\n${commit}`);
  return lines.join('\n');
}
