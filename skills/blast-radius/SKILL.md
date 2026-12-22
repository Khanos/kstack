---
name: blast-radius
description: Deterministically map callers, dependents, and impacted tests before shipping a change using `kstack blast-radius`.
---

# Blast Radius

Find what a change could break outside the diff before shipping.

1. Run `kstack blast-radius --base main` (or `--files a,b`).
2. Check scan completeness and possible references. Investigate unknown risk before shipping. Review every dependent caller listed for behavior assumptions, signature changes, or edge cases.
3. Run all `impactedTests` via `kstack verify`.
4. If `risk=HIGH`, split the change into smaller verifiable units or add a focused regression test.
