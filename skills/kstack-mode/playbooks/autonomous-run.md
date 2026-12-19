# Playbook: Autonomous Run

Drive a long-running task to completion without unnecessary stops while keeping checkpoints recoverable.

1. **Scoped.** Lock endpoint, budget, and verification command in `.kstack/state.json` via `kstack state note`.
2. **Executed.** Work in small verifiable units; update `kstack state step` after every unit and delegate bulk work to subagents (<=200-token contract).
3. **Self-healed.** After 2 failed attempts on the same premise, stop and run `attack-the-premise` before trying a third edit.
4. **Verified.** Gate completion on `kstack verify`, `kstack deslop`, and `kstack unslop`.
5. **Reported.** Summarize completed units, decisions, and verbatim verification output.

**Reply:** goal, units completed, decisions made autonomously, and final `kstack verify` proof.
