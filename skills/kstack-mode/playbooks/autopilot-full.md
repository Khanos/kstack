# Playbook: Autopilot Full

Run a queue of independent PRs from build through verification to merge with full autonomy.

1. **Queued.** Populate `.kstack/queue.json` using `kstack queue add "<title>" --mode full` for every independent PR.
   Run `kstack queue ready --json` before dispatch. Merged prerequisites unlock dependent tasks. Assign one owner per item.
2. **Dispatched.** Spawn one isolated owner subagent per disjoint PR (branch/worktree isolated, <=200-token return contract).
3. **Verified.** Before merging any PR, run `kstack pr-status`, `kstack blast-radius`, `kstack deslop`, and `kstack verify` independently.
4. **Landed.** Merge verified PRs bottom-up and mark each `merged` via `kstack queue update <id> merged --pr <url>`.
5. **Cleaned.** Run `kstack worktree audit` / `prune` once the queue completes.

**Reply:** final `kstack queue show` table with PR links and verification evidence.
