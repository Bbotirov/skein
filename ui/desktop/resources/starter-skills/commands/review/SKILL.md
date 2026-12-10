---
name: skein-review
description: "Review the current diff (or a named branch/commit range) for bugs, security issues and maintainability, ranked by severity. Use for /review."
metadata:
  trigger: /review
  pack: commands
---

# /review

1. Get the diff: `git diff` plus `git diff --staged` (or the range the user names).
2. For each changed file read enough surrounding code to judge behaviour.
3. Report findings ranked: critical (bugs, data loss, security), important, nit. Each with file:line, the problem, a concrete failure scenario and a fix.
4. Do not rewrite code unless the user asks; say plainly when nothing serious was found.
