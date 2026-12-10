---
name: skein-test
description: "Run the project's tests, diagnose failures and fix them; add missing tests for changed code. Use for /test."
metadata:
  trigger: /test
  pack: commands
---

# /test

1. Detect the test runner (package.json scripts, cargo test, pytest, go test) and run the narrowest relevant suite first.
2. For each failure: read the assertion and the code under test, find the root cause, fix code or test (say which and why).
3. Re-run until green; then run the full suite once.
4. Report pass/fail counts from the real output.
