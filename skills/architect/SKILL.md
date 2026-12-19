---
name: architect
description: Design data shapes, module boundaries, and tradeoffs before coding cross-file changes. Use when a change spans >=2 files with multiple plausible shapes.
---

# Architect

Design before coding. Keep it short and falsifiable.

1. **Name the data shape.** Define the core types, state transitions, and invariants first.
2. **Map boundaries.** State what crosses module boundaries, what stays internal, and where validation lives.
3. **Compare 2–3 shapes.** Use a compact table (Option | Pros | Cons | Lines/Complexity). Prefer the smallest shape that avoids illegal states (*Laziness Protocol*).
4. **Pick one.** Name the winner and list any existing patterns it reuses or intentionally overrules.
