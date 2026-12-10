---
name: skein-pr
description: "Prepare a pull request: branch, commit, push and open the PR with a clear description. Use for /pr."
metadata:
  trigger: /pr
  pack: commands
---

# /pr

1. If on the default branch, create a feature branch first.
2. Make sure the work is committed (follow the commit procedure).
3. Ask the user before pushing; then push and open the PR with `gh pr create`.
4. PR body: what changed, why, how it was verified (real commands), risks.
5. Return the PR URL.
