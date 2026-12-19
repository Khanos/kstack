---
name: why
description: Explain why code was built a certain way or diagnose regressions using git history, PR context, and code evidence.
---

# Why

Answer "why does X work this way?" with historical evidence, not speculation.

1. Run `git log -S <symbol> --oneline -n 10` or `git blame -L` on the relevant lines.
2. Separate **confirmed rationale** (from commits/docs/tests) from **inferred rationale** (labeled explicitly).
3. Flag if the original constraint still holds or is now obsolete.
