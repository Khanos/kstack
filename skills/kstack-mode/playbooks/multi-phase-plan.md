# Playbook: Multi-Phase Plan

Design a sequenced multi-phase plan with clear phase boundaries, invariants, and verifiable exit gates.

1. **Mapped.** Run `kstack repo-map` to ground the plan in real files and existing patterns.
2. **Phased.** Break the program into ordered phases where each phase ends in a green, shippable state (*Outcome-oriented execution*, *Sequence verifiable units*).
3. **Bounded.** For each phase, name: files touched, data shapes introduced, exit verification command, and explicit non-goals.
4. **Risk-checked.** Flag irreversible steps, shared-state contention, and dependencies between phases.

**Reply:** ordered phase table (Phase | Deliverable | Files | Verification Gate) and top risks.
