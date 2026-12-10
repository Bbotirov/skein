---
name: skein-ship
description: "Ship a finished change: verify, commit, and run the project's release or deploy steps with confirmation. Use for /ship."
metadata:
  trigger: /ship
  pack: commands
---

# /ship

1. Run build, typecheck, lint and tests; stop on any failure.
2. Commit the change (commit procedure).
3. Show the exact release/deploy commands and ask the user to confirm before running them.
4. After running, check the result (version tag, deploy URL with a real request).
5. Report what shipped and where.
