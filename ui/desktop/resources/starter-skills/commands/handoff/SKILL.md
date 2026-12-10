---
name: skein-handoff
description: "Write a handoff note so another person or session can continue the work without this conversation. Use for /handoff."
metadata:
  trigger: /handoff
  pack: commands
---

# /handoff

1. Collect: goal, current state, decisions made and why, open problems, exact commands to build/test, files touched.
2. Write `HANDOFF.md` in the workspace (UTF-8, no BOM): short sections, real paths and commands, no secrets.
3. List the first three things the next person should do.
4. Report the file path.
