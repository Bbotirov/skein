---
name: skein-checkpoint
description: "Record a checkpoint of the work: summarize state, commit or stash progress, and note next steps. Use for /checkpoint."
metadata:
  trigger: /checkpoint
  pack: commands
---

# /checkpoint

1. Summarize what is done, what is in progress and what is next (3 short lists).
2. Show `git status`; ask whether to commit the work in progress (never push).
3. Write the summary to `CHECKPOINT.md` in the workspace (UTF-8, no BOM) so work can resume cold.
4. Report the file path and commit hash if one was made.
