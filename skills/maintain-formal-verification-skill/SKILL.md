---
name: maintain-formal-verification-skill
description: Re-align a project's formal model and verification skill after state-machine or protocol code changes.
---

# Maintain Formal Verification Skill

A formal model that diverges from code gives false confidence.

1. Compare changed state transitions in code against the formal model's actions and invariants.
2. Update the model to reflect new transitions or invariants, never weakening safety properties without explicit justification.
3. Re-run the model checker via `kstack verify` and confirm zero counterexamples.
