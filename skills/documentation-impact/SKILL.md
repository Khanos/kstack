---
name: documentation-impact
description: Check whether a code change invalidates user, operator, or developer documentation before shipping.
---

# Documentation Impact

Run before shipping any change that alters CLI flags, APIs, config, or workflows.

1. Run `kstack blast-radius --base main` and check impacted `.md` files and `README.md`.
2. Update affected docs so examples, flags, and paths match the new behavior.
3. Lint updated docs with `kstack unslop`. If no docs are affected, explicitly state `Documentation impact: none`.
