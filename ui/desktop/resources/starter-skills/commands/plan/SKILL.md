---
name: skein-plan
description: "Plan a change before writing code: read the relevant code, then write an ordered, file-level implementation plan with risks and a verification checklist. Use for /plan or when the user asks for a plan."
metadata:
  trigger: /plan
  pack: commands
---

# /plan

1. Restate the goal in one sentence and list explicit constraints and non-goals.
2. Read the code that the change touches (use tree/analyze/shell to find entry points). Do not edit files.
3. Write the plan as numbered steps; each step names the files it changes and what done looks like.
4. List risks (data loss, breaking APIs, migrations) and how each is mitigated.
5. End with a verification checklist: exact commands to run and what output proves success.
6. Ask the user to approve the plan before implementing anything.
