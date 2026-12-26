# Playbook: Refactoring

Behavior-preserving structural change biased toward deletion (*Laziness Protocol*).

1. **Baselined.** Run `kstack verify` on relevant existing tests to confirm a green baseline before editing.
2. **Subtracted.** Delete dead code, unused abstractions, and one-caller wrappers first (*Subtract before you add*).
3. **Reshaped.** Apply the structural change in small, reversible steps. Check callers via `kstack blast-radius` and migrate + delete legacy APIs in one wave.
4. **Proven.** Re-run `kstack verify` to confirm zero regressions and preserved baseline assertions.
5. **Cleaned.** Run `kstack deslop` (add `--with-tier2` for dead-code/clone checks if installed) and `kstack crap` (if `oxlint` is installed) once before review/commit to confirm net simplification.

**Reply:** what was simplified/deleted, net line delta, and `kstack verify` proof.
