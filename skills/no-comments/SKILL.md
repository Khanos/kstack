---
name: no-comments
description: Audit added or modified comments, delete narrating/obvious comments, and encode invariants in types or code instead.
---

# No Comments

Code should explain *what*; comments earn their place only when explaining *why* (non-obvious invariants, external quirks, or workarounds).

1. Run `kstack deslop` to flag narrating comments and commented-out code automatically.
2. Inspect remaining added comments: delete any comment that restates the code or describes a temporary step.
3. Whenever a comment states a constraint ("must be non-empty", "call X before Y"), encode it in a type, assertion, or helper instead.
