# Playbook: Refactoring

Behavior-preserving structural change biased toward deletion (*Laziness Protocol*).

1. **Baselined.** Run `kstack verify` on existing tests to confirm a green baseline before editing.
2. **Subtracted.** Delete dead code, unused abstractions, and one-caller wrappers first (*Subtract before you add*).
3. **Reshaped.** Apply the structural change in small, reversible steps. Migrate all callers and delete legacy APIs in one wave.
4. **Proven.** Re-run `kstack verify` to confirm zero behavior regressions.
5. **Cleaned.** Run `kstack deslop` to verify net simplification and zero leftover noise.

**Reply:** what was simplified/deleted, net line delta, and `kstack verify` proof.
