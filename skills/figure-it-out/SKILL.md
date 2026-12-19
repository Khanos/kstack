---
name: figure-it-out
description: Design a custom auditable playbook when no bundled playbook fits (large migrations, overnight programs, multi-part initiatives).
---

# Figure It Out

When no standard playbook fits, build a custom verifiable plan before executing.

1. Run `kstack repo-map` and state the exact endpoint, budget, and stop conditions.
2. Decompose into ordered phases with explicit verification gates (`kstack verify`) and disjoint parallel slices (`kstack queue add`).
3. Persist the plan in `.kstack/state.json` (`kstack state init`) and execute phase by phase.
4. Keep every subagent under the <=200-token return contract.
