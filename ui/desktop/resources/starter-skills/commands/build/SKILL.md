---
name: skein-build
description: "Implement the agreed change end to end: edit code in small steps, run the build and tests after each step, report what was verified. Use for /build."
metadata:
  trigger: /build
  pack: commands
---

# /build

1. If no plan exists, write a short one first (files + steps) and follow it.
2. Make the smallest coherent edit, then run the project's build/typecheck (detect it from package.json, Cargo.toml, pyproject.toml, Makefile).
3. Fix errors before moving on; never leave the tree broken between steps.
4. Run the relevant tests; add or update tests for new behaviour.
5. Report: files changed, commands run with their real results, anything not verified.
