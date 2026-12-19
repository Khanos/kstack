# Playbook: Worktree Cleanup

Reclaim disk space by auditing and pruning merged or stale git worktrees safely.

1. **Audited.** Run `kstack worktree audit` to classify every worktree (`primary`, `safe-to-prune`, `stale-missing`, `dirty-keep`, `unmerged-active`).
2. **Dry-run.** Run `kstack worktree prune` (without `--apply`) and inspect the exact removal list. Never remove `dirty-keep` or `unmerged-active` without explicit user confirmation.
3. **Pruned.** Run `kstack worktree prune --apply` to remove only safe worktrees and prune stale git metadata.
4. **Verified.** Re-run `kstack worktree audit` to confirm only active/primary worktrees remain.

**Reply:** worktrees removed, worktrees preserved (with reasons), and remaining count.
