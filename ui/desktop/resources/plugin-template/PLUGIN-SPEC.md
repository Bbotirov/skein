# Skein plugin specification (v1)

A plugin is a folder `<dataDir>/plugins/<id>/`. `<id>` is lowercase letters, digits and `-`, 2–48 characters.

```
<id>/
  plugin.json            required manifest
  skills/<skill>/SKILL.md optional, one folder per skill (YAML front matter: name, description)
  hooks/hooks.json       optional Goose hooks: {"hooks": {"<Event>": [{"matcher": ".*", "hooks": [{"type": "command", "command": "..."}]}]}}
  mcp/                   optional stdio MCP server (no network installs at runtime: ship plain .mjs or vendored deps)
  ui/index.html          optional UI (MCP App), opened sandboxed: no Node, no preload, no navigation out of the plugin folder
```

## plugin.json

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | Must equal the folder name `<id>`. |
| `version` | string | yes | Semver, e.g. `1.0.0`. |
| `description` | string | yes | One line. |
| `entrypoints` | array | no | `{ "kind": "global" \| "chat", "label", "action": "open-ui" \| "prompt", "prompt"?, "description"? }`. `global` shows a card in More tools; `chat` adds an item to the composer's `/` palette. `open-ui` needs `ui`. |
| `skills` | string[] | no | Skill folder names under `skills/`. Omitted: every `skills/*/SKILL.md`. Goose sees them as `<id>-<skill>`. |
| `commands` | array | no | `{ "name", "description"?, "prompt" }`. Shown in the `/` palette; picking one inserts its prompt. |
| `hooks` | string | no | Only `hooks/hooks.json`. Present file is picked up even without the field. |
| `mcp` | object | no | `{ "command": "node", "args": ["mcp/server.mjs"], "env"?: {} }`. `node` runs on Skein's bundled runtime. Relative args resolve inside the plugin. `${PLUGIN_ROOT}` is replaced with the plugin folder. The server joins new tasks as `plugin-<id>`, tools are `plugin-<id>__<tool>`. |
| `ui` | string | no | Relative `.html` path inside the plugin. |
| `mcpApp` | object | no | `{ "allowedTools": ["tool"], "uiResources": [{ "id": "main", "path": "ui/index.html", "title": "..." }] }`. Allows the sandboxed iframe UI (`window.skeinApp.callTool`) to invoke only allowlisted tools of this plugin's own MCP server via `postMessage`. |

Secrets never go into `plugin.json`: `mcp.env` keys that look like keys, tokens or passwords fail validation. Read them from the environment.

## Registry and enablement

- `<dataDir>/plugins/installed_plugins.json`: `{ "version": 1, "plugins": { "<id>": { "path": "<abs path>", "installedAt": "<ISO>", "source": "created" } } }`
- `<dataDir>/settings.json`: `{ "enabledPlugins": { "<id>": true } }` (keep other keys as they are)

A plugin is active when it is registered, enabled and its manifest validates. Extensions → Plugins shows validation errors and can turn any plugin off.

## Boundaries

Work only inside `<dataDir>/plugins/**`, `installed_plugins.json` and `<dataDir>/settings.json`. Do not touch `~/.agents`, `%APPDATA%\Block\goose`, `~/.config/goose`, the key vault or any API keys.

## Example

`resources/plugin-template/` in the Skein install: one skill (`echo-helper`), an echo MCP server (`mcp/server.mjs`) and a UI (`ui/index.html`).
