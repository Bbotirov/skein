---
name: skein-debug
description: "Debug a failure systematically: reproduce, find the root cause with evidence, fix it, prove the fix. Use for /debug."
metadata:
  trigger: /debug
  pack: commands
---

# /debug

1. Reproduce the problem with a concrete command or input; capture the exact error.
2. Form hypotheses and test them one at a time (logs, minimal repro, bisect); do not guess-fix.
3. Name the root cause with file:line evidence.
4. Apply the smallest fix, add a regression test when possible.
5. Re-run the reproduction to prove the fix; report cause, fix and proof.
