---
name: skein-deps
description: "Review and update dependencies safely: list outdated and vulnerable packages, upgrade in small steps, re-test. Use for /deps."
metadata:
  trigger: /deps
  pack: commands
---

# /deps

1. List outdated and vulnerable dependencies with the ecosystem tool (npm outdated/audit, cargo outdated, pip list --outdated).
2. Propose upgrades grouped by risk (patch, minor, major) and ask before majors.
3. Upgrade one group at a time; run build and tests after each.
4. Report what was upgraded, what was held back and why.
