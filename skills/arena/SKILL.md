---
name: arena
description: Spawn 2-3 competing candidate implementations in isolation, compare them objectively, and adopt or graft the strongest parts.
---

# Arena

Use when materially different design shapes exist and guessing is expensive (*Exhaust the design space*).

1. Define 2–3 distinct candidate approaches and an objective scoring rubric (simplicity, correctness, perf, lines changed).
2. Run each candidate in an isolated workspace/branch with identical requirements and `kstack verify` checks.
3. Compare verified outputs side-by-side in a table, pick the winner (or graft the best ideas), and discard the losing branches.
