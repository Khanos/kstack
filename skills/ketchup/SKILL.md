---
name: ketchup
description: Catch the user up on everything that changed since their last message in plain, concise language.
---

# Ketchup

Fast catch-up after autonomous or multi-step work.

1. Run `kstack state show` and `git diff --stat`.
2. Summarize in 4 compact sections: **Done**, **Verified with**, **Decisions made**, and **Needs your input** (or `None`).
3. Keep it scannable in under 30 seconds; run `kstack unslop` on long summaries.
