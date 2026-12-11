---
name: echo-helper
description: How to use the plugin-template echo tool to check that a plugin's MCP server is reachable.
---

# Echo helper

1. Call the `echo` tool of the `plugin-<id>` MCP server with a short text.
2. The tool answers `PLUGIN_ECHO:<text>`. Report the answer verbatim.
3. If the tool is missing, the plugin is turned off in Extensions → Plugins.
