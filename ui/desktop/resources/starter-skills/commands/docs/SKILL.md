---
name: skein-docs
description: "Update project documentation to match the code: README, usage, configuration and changelog. Use for /docs."
metadata:
  trigger: /docs
  pack: commands
---

# /docs

1. Find docs that describe what changed (README, docs/, CHANGELOG, code comments of public APIs).
2. Compare them with the current code; list what is stale or missing.
3. Edit the docs: concrete commands and examples that actually work; no invented numbers.
4. Report which files changed and what was verified (e.g. commands from the docs were run).
