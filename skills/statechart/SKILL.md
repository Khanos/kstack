---
name: statechart
description: Model stateful logic as an explicit statechart (Mermaid or formal spec), verify transitions/invariants, and eliminate impossible states.
---

# Statechart

Make complex state transitions explicit and verifiable (*Model the domain*).

1. List all states, events, guards, and forbidden transitions.
2. Render a concise `stateDiagram-v2` Mermaid chart showing valid paths and error/recovery edges.
3. If TLC or Lean 4 is present in the project, run the checker via `kstack verify` and report shortest counterexamples; otherwise verify every transition with behavior tests.
