---
name: skein-audit
description: "Audit the project for correctness, security and dead code, and return a prioritized findings list. Use for /audit."
metadata:
  trigger: /audit
  pack: commands
---

# /audit

1. Map the project: entry points, dependencies, config, tests.
2. Check: leaked secrets, injection sinks, unsafe shell/exec, missing input validation, outdated or vulnerable dependencies, dead code, broken settings or buttons.
3. Run available checkers (npm audit, cargo audit, linters) and read their real output.
4. Report findings by severity with file:line and a concrete remediation.
