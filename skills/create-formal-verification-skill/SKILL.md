---
name: create-formal-verification-skill
description: Generate a project-local formal verification skill (TLA+, Lean 4, or property-based model) for high-consequence state machines or protocols.
---

# Create Formal Verification Skill

Use only where bugs are catastrophic (concurrency, distributed state, billing, auth invariants).

1. Identify the minimal state variables, transitions, and safety/liveness invariants to model.
2. Choose the lightest formal tool that fits (property-based tests, TLA+/TLC, or Lean 4) and wire a deterministic check command.
3. Write a concise `SKILL.md` documenting how to run the model checker via `kstack verify` and how model states map to source files.
