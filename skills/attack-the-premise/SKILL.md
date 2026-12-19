---
name: attack-the-premise
description: Stop and test the underlying assumption directly when >=2 fixes sharing a premise have failed the same gate.
---

# Attack the Premise

Two failed fixes on the same premise means your mental model is probably wrong.

1. **Stop editing.** Do not write a third patch assuming the same cause.
2. **State the premise explicitly** in one falsifiable sentence (log it with `kstack state note`).
3. **Design a direct test** (probe, log, minimal repro, or command via `kstack verify`) that proves or refutes the premise itself.
4. **Pivot on evidence.** If refuted, revert speculative edits and trace from the real runtime state.
