import type { TFunction } from 'i18next';
import { worktreeErrorCode } from '../../shared/worktrees';

export function cleanBridgeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^WorktreeError:\s*/, '');
}

/** Maps bridge error codes (WORKTREE_*, gitError*) to localized explanations; detail is kept for git errors. */
export function worktreeErrorMessage(t: TFunction, err: unknown): string {
  const message = cleanBridgeError(err);
  const code = worktreeErrorCode(message);
  if (!code) return t('s22a.worktrees.errors.generic', { message });
  const detail = message.replace(/^[A-Za-z_]+:\s*/, '');
  return t(`s22a.worktrees.errors.${code}`, {
    message: detail,
    defaultValue: t('s22a.worktrees.errors.generic', { message }),
  });
}
