---
name: skein-commit
description: "Stage and commit the current changes with a Conventional Commits message that matches the repository's history. Use for /commit."
metadata:
  trigger: /commit
  pack: commands
---

# /commit

1. Run `git status` and `git diff` to see what changed; never commit secrets (.env, keys, tokens).
2. Read `git log --oneline -10` to match the repository's message style.
3. Write `type(scope): subject` (imperative, ≤72 chars) and a short body with the why.
4. Stage only the files that belong to this change and commit. Do not push.
5. Show the resulting commit hash and summary.
