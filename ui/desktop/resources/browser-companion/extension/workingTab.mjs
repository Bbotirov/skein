/**
 * The tab the desktop agent works in. It stays the target of calls without a tab id while the user
 * looks at another tab, and is dropped once the agent goes quiet, so a later request starts from
 * the tab in front again.
 */
export const WORKING_TAB_TTL_MS = 90000;

export function createWorkingTab({ ttlMs = WORKING_TAB_TTL_MS, now = () => Date.now() } = {}) {
  let tabId = 0;
  let usedAt = 0;
  return {
    current() {
      if (!tabId) return 0;
      if (now() - usedAt > ttlMs) {
        tabId = 0;
        return 0;
      }
      usedAt = now();
      return tabId;
    },
    use(id) {
      tabId = Number(id) || 0;
      usedAt = now();
    },
    forget(id) {
      if (id === undefined || Number(id) === tabId) tabId = 0;
    },
  };
}

/** The user follows the agent while its tab is in front; only then may it change what is in front. */
export function userIsWatching(workingTabId, frontTabId) {
  return !workingTabId || workingTabId === frontTabId;
}

/** What an action's outcome leaves out of a bare "ok", said in words for the model. */
export function actionNotes({ coveredBy, moved } = {}) {
  const notes = [];
  if (coveredBy) notes.push(`"${coveredBy}" lies over that element; the action went to the element underneath.`);
  if (moved === false) notes.push('Nothing moved: it is already at that end or cannot scroll.');
  return notes;
}
