# Tabs

- The side panel's active tab is the default target: page context is attached from it, and `chat/send` puts it
  into the green **Skein** tab group.
- Call `connector_list_tabs` before switching. It returns only readable `http(s)` tabs with their ids, titles,
  URLs and which one is active. `chrome://`, `file://` and the Web Store never appear.
- Pass `tabId` when a tool supports it (for example `connector_read_tab`) to inspect a tab without focusing it.
  Use `connector_switch_tab` only when the user should see that tab or the next action needs it active.
- `connector_navigate` with `newTab: true` opens an additional tab instead of replacing the current page. The new
  tab joins the Skein group. After it opens, re-read the page before clicking anything.
- Tabs opened by the companion stay in the group for later turns. Closing a tab with `connector_close_tab` removes
  it from the group; removing a chip in the panel only ungroups it and leaves the page open.
- If the user manually drags a tab out of the Skein group, treat it as out of scope. Ask before acting on it again.
