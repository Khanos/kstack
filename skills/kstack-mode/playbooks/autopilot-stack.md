# Playbook: Autopilot Stack

Build and verify a queue of PRs autonomously, then hand the green stack to the operator to merge.

1. **Queued.** Populate `.kstack/queue.json` with `--mode stack` via `kstack queue add`.
2. **Built & Verified.** Execute each queued item to `verified` status (`kstack verify`, `kstack deslop`, `kstack unslop`, open PR) without merging.
3. **Handed off.** Run `kstack queue show` and present the ordered stack ready for operator merge.

**Reply:** ordered stack table (ID | PR URL | Blast Radius | Verification) ready to land.
