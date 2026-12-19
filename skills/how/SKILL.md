---
name: how
description: Explain how a subsystem works with a concise, file-grounded walkthrough before modifying it.
---

# How

Trace the real code path; never guess from file names.

1. Run `kstack repo-map --symbols` to locate entrypoints.
2. Follow the execution path from input to side effect, citing exact `file:line` references and data shapes.
3. Highlight invariants, edge cases, and where new changes should live.
