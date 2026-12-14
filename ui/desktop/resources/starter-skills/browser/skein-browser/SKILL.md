---
name: skein-browser
description: "Browse live http:// and https:// web pages visibly inside Skein's right dock using the built-in browser MCP tools (`browser_navigate`, `browser_snapshot`, `browser_read`, `browser_click`, `browser_type`, `browser_screenshot`, `browser_tabs`)."
metadata:
  pack: browser
---

# Built-in Browser (`browser_*`)

1. Use `browser_navigate` for `http://`, `https://`, and `http://localhost` / `127.0.0.1` URLs so the page opens visibly inside Skein's right dock. Never pass `file://` URLs — use `read` / `Preview` for local files.
2. Call `browser_snapshot` before clicking or typing to get numbered refs (`e1`, `e2`, …) and visible text. Refs stay valid until the next navigation; always re-snapshot after navigation or DOM changes.
3. Prefer `browser_click` and `browser_type` with `ref` (or CSS `selector` / `text` fallback). Use `browser_read` (`text` or `markdown`) when you need full page copy.
4. Use `browser_screenshot` whenever visual verification or evidence is helpful: it saves a PNG into the task folder and attaches a clickable artifact card in chat.
5. Respect user takeover: the user can interact directly with the page in the right dock at any time while your `browser_*` tools continue working on the live page.
6. If the user disabled the built-in browser in `Settings → Built-in browser`, explain clearly and do not attempt workarounds.
