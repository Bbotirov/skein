---
name: skein-security-scan
description: "Scan the code for security problems: secrets, injection, unsafe deserialization, auth gaps and vulnerable dependencies. Use for /security-scan."
metadata:
  trigger: /security-scan
  pack: commands
---

# /security-scan

1. Search for hard-coded secrets and keys (never print their values; report file:line only).
2. Review input handling: SQL/command/path injection, XSS, SSRF, unsafe eval or deserialization.
3. Check auth and authorization on every external entry point.
4. Run the ecosystem audit tool (npm audit / pip-audit / cargo audit) and read real output.
5. Report findings by severity with concrete fixes.
